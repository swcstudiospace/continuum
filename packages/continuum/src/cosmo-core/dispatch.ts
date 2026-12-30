/**
 * Cosmo core dispatch (W5, Cosmo Core Integration phase 15): the one
 * callable surface for the ported core.
 *
 * `call(name, args)` resolves the tool in the registry, enforces the
 * host's approval gate Harness-side (an approval-required tool
 * refuses without `approved: true` in its args, with the host's own
 * refusal wording, and nothing is executed), then routes:
 *
 * - `native` — a handler in this package (the ported pack, the
 *   Harness's own gates, desk reads over Harness state);
 * - `connection` — a W3 connection's own surface (the Ultrathink MCP;
 *   generic MCP calls over the ultrathink/substrate connections);
 * - `host` — the live Cosmo host surface, consumed as served (the
 *   HOST-BOUND vessels and the host application's state stay
 *   host-side by census design).
 *
 * No fallback across routes: a route's failure is reported as that
 * route's failure. When a ledger is configured, every call is
 * recorded in the W2 ledger's `continuum_receipts` (the store
 * `lead_receipt_check` reads) — receipt failure never fails a call.
 */
import { randomUUID } from "node:crypto";
import { defaultTransports } from "../boot-connections";
import { Ledger, literal } from "../ledger";
import { CosmoRefusal, NATIVE_HANDLERS, type NativeContext, defaultNativeContext } from "./native";
import { CosmoRegistry, type CosmoRoute } from "./registry";
import { type CosmoTransports, cosmoTransportConfig, liveTransports } from "./transport";

export type CosmoCallResult =
	| { readonly ok: true; readonly tool: string; readonly route: CosmoRoute; readonly value: unknown }
	| {
			readonly ok: false;
			readonly tool: string;
			readonly route?: CosmoRoute;
			readonly code: "unknown_tool" | "approval_required" | "refused" | "transport_failed" | "native_failed";
			readonly error: string;
	  };

export interface CosmoCore {
	readonly registry: CosmoRegistry;
	call(name: string, args?: Readonly<Record<string, unknown>>): Promise<CosmoCallResult>;
}

export interface CosmoCoreOptions {
	readonly registry?: CosmoRegistry;
	readonly transports?: CosmoTransports;
	readonly nativeContext?: NativeContext;
	/** Ledger for receipt recording (defaults to the native context's). */
	readonly ledger?: Ledger;
	/** Caller label written into receipts. */
	readonly caller?: string;
}

/** The host's own approval-refusal wording (KeptTools, frozen baseline). */
export function approvalRefusal(name: string): string {
	return `approval_required: ${name} requires approval — re-run with "approved" => true once the operator has approved; nothing was done`;
}

export function createCosmoCore(options: CosmoCoreOptions = {}): CosmoCore {
	const registry = options.registry ?? new CosmoRegistry();
	const transports = options.transports ?? liveTransports(cosmoTransportConfig(), defaultTransports);
	const nativeContext =
		options.nativeContext ?? defaultNativeContext(registry, defaultTransports.exec, { ledger: options.ledger });
	const ledger = options.ledger ?? nativeContext.ledger;
	const caller = options.caller ?? "cosmo-core";

	async function record(result: CosmoCallResult, correlationId: string): Promise<void> {
		if (!ledger) return;
		try {
			const detail = result.ok ? `route=${result.route}` : `${result.code}: ${result.error}`.slice(0, 500);
			await ledger.query(
				`INSERT INTO continuum_receipts (receipt_id, ts, correlation_id, caller, tool, outcome, detail) VALUES (${literal(randomUUID())}, ${literal(new Date().toISOString())}, ${literal(correlationId)}, ${literal(caller)}, ${literal(result.tool)}, ${literal(result.ok ? "ok" : "error")}, ${literal(detail)})`,
			);
		} catch {
			// Receipt recording is best-effort by design (see module doc).
		}
	}

	async function route(
		name: string,
		entry: NonNullable<ReturnType<CosmoRegistry["tool"]>>,
		args: Readonly<Record<string, unknown>>,
	): Promise<CosmoCallResult> {
		if (entry.route === "native") {
			const handler = NATIVE_HANDLERS.get(name);
			if (!handler)
				return {
					ok: false,
					tool: name,
					route: "native",
					code: "native_failed",
					error: `no native handler for ${name}`,
				};
			try {
				return { ok: true, tool: name, route: "native", value: await handler(args, nativeContext) };
			} catch (error) {
				if (error instanceof CosmoRefusal)
					return { ok: false, tool: name, route: "native", code: "refused", error: error.message };
				return {
					ok: false,
					tool: name,
					route: "native",
					code: "native_failed",
					error: error instanceof Error ? error.message : String(error),
				};
			}
		}
		if (entry.route === "connection") {
			if (name === "ult_sessions_list") {
				const outcome = await transports.ultrathinkCall("ultrathink_sessions", args);
				return outcome.ok
					? { ok: true, tool: name, route: "connection", value: outcome.value }
					: { ok: false, tool: name, route: "connection", code: "transport_failed", error: outcome.error };
			}
			// mcp_call / mcp_tools ride the named connection's MCP surface.
			const connection = typeof args.connection === "string" ? args.connection : "";
			const pick = connection === "ultrathink" ? "ultrathink" : connection === "substrate" ? "substrate" : undefined;
			if (!pick)
				return {
					ok: false,
					tool: name,
					route: "connection",
					code: "transport_failed",
					error: `${name}: connection "${connection || "(missing)"}" has no MCP tools surface in the Harness (admitted: ultrathink, substrate)`,
				};
			if (name === "mcp_tools") {
				const outcome =
					pick === "ultrathink" ? await transports.ultrathinkList() : await transports.substrateList();
				return outcome.ok
					? { ok: true, tool: name, route: "connection", value: outcome.value }
					: { ok: false, tool: name, route: "connection", code: "transport_failed", error: outcome.error };
			}
			const tool = typeof args.tool === "string" ? args.tool : "";
			if (!tool)
				return {
					ok: false,
					tool: name,
					route: "connection",
					code: "transport_failed",
					error: "mcp_call: missing tool argument",
				};
			const innerArgs =
				typeof args.args === "object" && args.args !== null ? (args.args as Record<string, unknown>) : {};
			const outcome =
				pick === "ultrathink"
					? await transports.ultrathinkCall(tool, innerArgs)
					: await transports.substrateCall(tool, innerArgs);
			return outcome.ok
				? { ok: true, tool: name, route: "connection", value: outcome.value }
				: { ok: false, tool: name, route: "connection", code: "transport_failed", error: outcome.error };
		}
		const outcome = await transports.hostCall(name, args);
		return outcome.ok
			? { ok: true, tool: name, route: "host", value: outcome.value }
			: { ok: false, tool: name, route: "host", code: "transport_failed", error: outcome.error };
	}

	return {
		registry,
		async call(name, args = {}) {
			const entry = registry.tool(name);
			if (!entry)
				return {
					ok: false,
					tool: name,
					code: "unknown_tool",
					error: `tool ${name} is not a tool this port presents (frozen roster: ${registry.tools().length} tools, baseline ${registry.frozenBaseline})`,
				};
			if (entry.approvalRequired && args.approved !== true) {
				const refusal: CosmoCallResult = {
					ok: false,
					tool: name,
					route: entry.route,
					code: "approval_required",
					error: approvalRefusal(name),
				};
				await record(refusal, typeof args.correlation_id === "string" ? args.correlation_id : name);
				return refusal;
			}
			const result = await route(name, entry, args);
			await record(result, typeof args.correlation_id === "string" ? args.correlation_id : name);
			return result;
		},
	};
}
