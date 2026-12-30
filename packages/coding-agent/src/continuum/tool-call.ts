/**
 * One tool call as a continuum node: Wanda judges it and Cosmo records its
 * phases (proposed → active → [gated →] landed, or held).
 */
import type { AgentTool, AgentToolResult } from "@swcstudio/continuum-agent-core";
import type { CosmoNode } from "@swcstudio/continuum-kernel/cosmo/cosmo";
import { digest, type Effect, type Policy, type Receipt, type Verdict } from "@swcstudio/continuum-kernel/wanda/index";
import { sanitizeText } from "@swcstudio/continuum-utils";
import type { Settings } from "../config/settings";
import type { ToolTier } from "../tools/approval";
import { type ContinuumJournal, sessionCosmo } from "./journal";
import { wandaPolicy, wandaVerdict } from "./policy";
import { cfgContinuumInterface, cfgContinuumRecord } from "./settings";

export class ContinuumToolCall {
	readonly #policy: Policy | undefined;
	readonly #node: CosmoNode | undefined;
	#judged: { decision: Verdict["decision"]; effect: Effect; argumentsSha256: string } | undefined;
	#approval: Receipt["approval"];
	#ran = false;

	constructor(policy: Policy | undefined, node: CosmoNode | undefined) {
		this.#policy = policy;
		this.#node = node;
	}

	/** Wanda's verdict on the arguments that are about to run. */
	judge(tool: Pick<AgentTool, "name" | "effect">, args: unknown, tier: ToolTier): Verdict {
		const verdict = wandaVerdict(this.#policy, tool, tier);
		if (this.#node) {
			this.#judged = { decision: verdict.decision, effect: verdict.effect, argumentsSha256: digest(args) };
		}
		return verdict;
	}

	/** The call waits for an approval answer. */
	gate(reason: string | undefined): void {
		this.#node?.advance("GATE", { ...this.#judgement(), ...(reason && { reason: sanitizeText(reason) }) });
	}

	answer(approved: boolean, by: string): void {
		this.#approval = { approved, by };
		this.#node?.advance(
			approved ? "GATE_APPROVE" : "GATE_REJECT",
			approved ? undefined : { reason: `denied by ${by}` },
		);
	}

	/** The tool itself is about to run. */
	execute(): void {
		this.#ran = true;
	}

	settle(result: AgentToolResult<unknown>): void {
		if (!this.#node || !this.#judged) return;
		const receipt: Receipt = {
			...this.#judged,
			resultSha256: digest({ content: result.content, isError: result.isError === true }),
			...(this.#approval && { approval: this.#approval }),
		};
		const data = { ...this.#judgement(), receipt };
		if (result.isError) this.#node.advance("HOLD", { ...data, reason: "the tool reported an error" });
		else this.#node.advance("LAND", data, receipt);
	}

	/** The call threw: blocked before the tool ran, held after. `redact` masks secrets in the recorded reason. */
	fail(error: unknown, redact?: (text: string) => string): void {
		if (!this.#node || this.#node.phase === "held" || this.#node.phase === "landed") return;
		const reason = error instanceof Error ? error.message : String(error);
		this.#node.advance(this.#ran ? "HOLD" : "BLOCK", {
			...this.#judgement(),
			reason: sanitizeText(redact?.(reason) ?? reason),
		});
	}

	#judgement(): { decision?: Verdict["decision"]; effect?: Effect } {
		return this.#judged ? { decision: this.#judged.decision, effect: this.#judged.effect } : {};
	}
}

/**
 * The continuum of one dispatch, or `undefined` when no Wanda rule is configured
 * and transitions are not recorded, which leaves the call exactly as it was.
 */
export function openToolCall(call: {
	settings: Settings | undefined;
	/** Where transitions are recorded; `undefined` leaves the call judged but unrecorded. */
	journal: () => ContinuumJournal | undefined;
	toolName: string;
	toolCallId: string;
	parentToolCallId?: string;
}): ContinuumToolCall | undefined {
	const { settings } = call;
	if (!settings) return undefined;
	const policy = wandaPolicy(settings);
	// The interface draws the recorded graph, so it records too.
	const record = cfgContinuumRecord.get(settings) || cfgContinuumInterface.get(settings);
	if (!policy && !record) return undefined;
	const journal = record ? call.journal() : undefined;
	const node = journal ? sessionCosmo(journal).open(`call:${call.toolCallId}`) : undefined;
	node?.advance("ACTIVATE", {
		tool: call.toolName,
		...(call.parentToolCallId !== undefined && { parent: `call:${call.parentToolCallId}` }),
	});
	return new ContinuumToolCall(policy, node);
}
