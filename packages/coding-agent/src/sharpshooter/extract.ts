import { type } from "@swcstudio/continuum-schema";
import type { AgentMessage } from "@swcstudio/continuum-agent-core";
import { completeSimple, Effort, type Model, retryTransientCompletion } from "@swcstudio/continuum-ai";
import { clampThinkingLevelForModel } from "@swcstudio/continuum-catalog/model-thinking";
import { logger, prompt } from "@swcstudio/continuum-utils";
import { segmentGraphemes } from "@swcstudio/continuum-utils/graphemes";
import { cfgOffline } from "../config/auxiliary-model-policy";
import type { ModelRegistry } from "../config/model-registry";
import { getModelMatchPreferences, resolveModelRoleValue, resolveRoleSelection } from "../config/model-resolver";
import type { Settings } from "../config/settings";
import extractInputTemplate from "../prompts/memories/sharpshooter-extract-input.md" with { type: "text" };
import extractSystemTemplate from "../prompts/memories/sharpshooter-extract-system.md" with { type: "text" };
import type { AgentSession } from "../session/agent-session";
import { customMessageContentText } from "../session/checkpoint-entries";
import { journalCompletion } from "../session/model-usage-journal";
import { appendSharpshooterDelta } from "./queue";
import type { SharpshooterDelta, SharpshooterDeltaKind, SharpshooterDeltaSource, SharpshooterFriction } from "./types";

import { cfgSharpshooterMinPromptLength, cfgSharpshooterModel } from "./settings";
import { type Break, BREAK, first, firstAsync, returning, unfold } from "@swcstudio/continuum-kernel/unfold";

const SHARPSHOOTER_DELTA_KINDS = {
	architecture_decision: true,
	product_decision: true,
	style_decision: true,
	constraint: true,
	rejected_approach: true,
	correction: true,
} satisfies Record<SharpshooterDeltaKind, true>;
const SHARPSHOOTER_DELTA_SOURCES = {
	explicit_user: true,
	contextual_resolution: true,
} satisfies Record<SharpshooterDeltaSource, true>;

const deltaSchema = type({
	kind: "'architecture_decision' | 'product_decision' | 'style_decision' | 'constraint' | 'rejected_approach' | 'correction'",
	statement: "string",
	"rejectedAlternative?": "string",
	"rationale?": "string",
	source: "'explicit_user' | 'contextual_resolution'",
	evidence: "string",
	friction: {
		corrective: "boolean",
		regression: "boolean",
		subtle: "boolean",
	},
});

const recordDeltasTool = {
	name: "record_deltas",
	description: "Record every durable project-decision delta supported by the current user prompt.",
	parameters: type({ deltas: deltaSchema.array() }),
};

const kExtractionInFlight = Symbol("sharpshooter.extractionInFlight");

// Empty prompts never reach the length gate, so a floor of 1 filters nothing;
// 2 is the smallest floor that still drops one-character acks ("好", "y").
const MIN_PROMPT_LENGTH_FLOOR = 2;

interface ExtractionHost extends AgentSession {
	[kExtractionInFlight]?: Promise<void>;
}

/**
 * Await the session's in-flight extraction, bounded by `timeoutMs`. Called from
 * session disposal so short-lived processes (print mode) do not exit before a
 * just-fired extraction persists its deltas.
 */
export async function flushSharpshooterExtraction(session: AgentSession, timeoutMs = 5_000): Promise<void> {
	const pending = (session as ExtractionHost)[kExtractionInFlight];
	if (!pending) return;
	// A settled extraction must not leave the bound's timer holding the event loop open.
	const bound = Promise.withResolvers<void>();
	const timer = setTimeout(bound.resolve, Math.max(0, timeoutMs));
	try {
		await Promise.race([pending, bound.promise]);
	} finally {
		clearTimeout(timer);
	}
}

export interface SharpshooterEnvelope {
	prompt: string;
	previousHuman?: string;
	assistantContext?: string;
}

interface DeltaCandidate {
	kind?: unknown;
	statement?: unknown;
	rejectedAlternative?: unknown;
	rationale?: unknown;
	source?: unknown;
	evidence?: unknown;
	friction?: unknown;
}

function visibleMessageText(message: AgentMessage): string {
	const content = "content" in message ? message.content : undefined;
	if (typeof content === "string") return content;
	if (!Array.isArray(content)) return "";
	return customMessageContentText(content as Parameters<typeof customMessageContentText>[0]);
}

function cleanEnvelopeContext(text: string, maxChars: number): string | undefined {
	const cleaned = text
		.replace(/(```|~~~)[\s\S]*?\1/g, "[code omitted]")
		.replace(/\s+/g, " ")
		.trim();
	if (!cleaned) return undefined;
	return cleaned.slice(0, maxChars);
}

/** Build the extraction prompt and its bounded referent context from a transcript snapshot. */
export function buildSharpshooterEnvelope(
	messages: AgentMessage[],
	current?: AgentMessage,
): SharpshooterEnvelope | undefined {
	// The triggering message may not be in `messages` yet (message_start fires
	// before the session transcript appends), so scan strictly before it when
	// present and treat the whole snapshot as history otherwise.
	let currentUserIndex = messages.length;
	if (current) {
		const index = messages.lastIndexOf(current);
		if (index >= 0) currentUserIndex = index;
	} else {
		currentUserIndex = -1;
		{
			let cursor = messages.length - 1;
			const spin = (index: number, budget: number): Break | undefined => {
				if (!(index >= 0)) return BREAK;
				if (messages[index]?.role === "user") {
					currentUserIndex = index;
					return BREAK;
				}

				if (budget === 0) {
					cursor = index - 1;
					return;
				}
				return spin(index - 1, budget - 1);
			};
			unfold(() => spin(cursor, 64));
		}
		if (currentUserIndex < 0) return undefined;
	}

	const currentMessage = current ?? messages[currentUserIndex];
	if (currentMessage?.role !== "user") return undefined;
	const currentPrompt = visibleMessageText(currentMessage).trim();
	if (!currentPrompt) return undefined;

	let previousHuman: string | undefined;
	let assistantContext: string | undefined;
	let foundPreviousHuman = false;
	let foundAssistantContext = false;
	{
		let cursor2 = currentUserIndex - 1;
		const spin2 = (index: number, budget2: number): Break | undefined => {
			if (!(index >= 0)) return BREAK;
			const message = messages[index];
			if (!message) {
				if (budget2 === 0) {
					cursor2 = index - 1;
					return;
				}
				return spin2(index - 1, budget2 - 1);
			}
			if (!foundPreviousHuman && message.role === "user") {
				foundPreviousHuman = true;
				previousHuman = cleanEnvelopeContext(visibleMessageText(message), 400);
			}
			if (!foundAssistantContext && message.role === "assistant") {
				foundAssistantContext = true;
				assistantContext = cleanEnvelopeContext(visibleMessageText(message), 800);
			}
			if (foundPreviousHuman && foundAssistantContext) return BREAK;

			if (budget2 === 0) {
				cursor2 = index - 1;
				return;
			}
			return spin2(index - 1, budget2 - 1);
		};
		unfold(() => spin2(cursor2, 64));
	}

	return {
		prompt: currentPrompt,
		...(previousHuman ? { previousHuman } : {}),
		...(assistantContext ? { assistantContext } : {}),
	};
}

/** Resolve the configured extraction model, then fall back to the `smol` role. */
export async function resolveSharpshooterModel(
	settings: Settings,
	modelRegistry: ModelRegistry,
	provider?: string,
): Promise<Model | undefined> {
	const offline = cfgOffline.get(settings);
	if (offline && !provider) return undefined;
	const selector = cfgSharpshooterModel.get(settings);
	if (selector) {
		const models = offline
			? modelRegistry.getProviderModels(provider!, "chat").filter(model => model.provider === provider)
			: modelRegistry.getAll();
		const resolved = resolveModelRoleValue(selector, models, {
			settings,
			matchPreferences: getModelMatchPreferences(settings),
		});
		if (resolved.model) return resolved.model;
		logger.debug("Sharpshooter extraction model selector did not resolve", { selector });
	}

	const available = modelRegistry.getAvailable();
	const fallback = resolveRoleSelection(
		["smol"],
		settings,
		offline ? available.filter(model => model.provider === provider) : available,
	)?.model;
	if (!fallback) logger.debug("Sharpshooter extraction skipped: no model available");
	return fallback;
}

/** Start best-effort extraction for one committed user prompt without blocking the caller. */
export function maybeStartSharpshooterExtraction(options: {
	session: AgentSession;
	settings: Settings;
	modelRegistry: ModelRegistry;
	agentDir: string;
	/** The just-committed user message; falls back to the transcript's latest user message. */
	message?: AgentMessage;
}): void {
	try {
		const { session } = options;
		if (session.isDisposed || (session as ExtractionHost)[kExtractionInFlight]) return;
		const envelope = buildSharpshooterEnvelope(session.messages, options.message);
		if (!envelope) return;
		const trimmedPrompt = envelope.prompt.trim();
		if (trimmedPrompt.startsWith("/")) return;
		// Count user-perceived characters, not UTF-16 units: `.length` reports 2 for "👍".
		const minLength = Math.max(MIN_PROMPT_LENGTH_FLOOR, cfgSharpshooterMinPromptLength.get(options.settings));
		let characters = 0;
		first(segmentGraphemes(trimmedPrompt), _grapheme => {
			if (++characters >= minLength) return BREAK;
		});
		if (characters < minLength) return;

		const run = runSharpshooterExtraction(options, envelope)
			.catch(error => {
				logger.debug("Sharpshooter extraction failed", {
					error: String(error),
					providerSessionId: session.sessionId,
				});
			})
			.finally(() => {
				(session as ExtractionHost)[kExtractionInFlight] = undefined;
			});
		(session as ExtractionHost)[kExtractionInFlight] = run;
	} catch (error) {
		logger.debug("Sharpshooter extraction could not start", { error: String(error) });
	}
}

async function runSharpshooterExtraction(
	options: {
		session: AgentSession;
		settings: Settings;
		modelRegistry: ModelRegistry;
		agentDir: string;
	},
	envelope: SharpshooterEnvelope,
): Promise<void> {
	const { session, settings, modelRegistry, agentDir } = options;
	const model = await resolveSharpshooterModel(settings, modelRegistry, session.model?.provider);
	if (!model || session.isDisposed || (cfgOffline.get(settings) && session.model?.provider !== model.provider)) return;

	const input = prompt.render(extractInputTemplate, { ...envelope });
	const journal = journalCompletion(session.sessionManager, { purpose: "sharpshooter:extract" });
	const response = await retryTransientCompletion(
		() => {
			if (cfgOffline.get(settings) && session.model?.provider !== model.provider) {
				throw new Error("Sharpshooter model provider differs from the active session provider");
			}
			return completeSimple(
				model,
				{
					systemPrompt: [prompt.render(extractSystemTemplate)],
					messages: [{ role: "user", content: [{ type: "text", text: input }], timestamp: Date.now() }],
					tools: [recordDeltasTool],
				},
				{
					apiKey: modelRegistry.resolver(model, session.sessionId),
					sessionId: session.sessionId,
					maxTokens: 2048,
					reasoning: clampThinkingLevelForModel(model, Effort.Low),
					toolChoice: "required",
					oneOff: true,
				},
			);
		},
		{ provider: model.provider, onAttempt: message => journal?.(message, input) },
	);
	if (response.stopReason === "error") {
		throw new Error(response.errorMessage || "Sharpshooter extraction model error");
	}

	{
		const walked1 = await firstAsync(response.content, async block => {
			if (block.type !== "toolCall" || block.name !== recordDeltasTool.name) return;
			const args = block.arguments;
			if (!args || typeof args !== "object" || !("deltas" in args) || !Array.isArray(args.deltas)) {
				logger.debug("Sharpshooter extraction rejected malformed record_deltas call");
				return;
			}
			{
				const walked = await firstAsync(args.deltas, async candidate => {
					const delta = admitDelta(candidate, envelope.prompt, session.sessionId);
					if (!delta) return;
					if (session.isDisposed) return returning(undefined);
					await appendSharpshooterDelta(agentDir, session.sessionManager.getCwd(), delta);
				});
				if (walked) return walked;
			}
		});
		if (walked1) return walked1.value;
	}
}

function admitDelta(candidate: unknown, currentPrompt: string, sessionId: string): SharpshooterDelta | undefined {
	if (!candidate || typeof candidate !== "object") {
		logger.debug("Sharpshooter extraction rejected non-object delta");
		return undefined;
	}
	const raw = candidate as DeltaCandidate;
	if (typeof raw.statement !== "string" || !raw.statement.trim()) {
		logger.debug("Sharpshooter extraction rejected delta with empty statement");
		return undefined;
	}
	if (typeof raw.evidence !== "string" || !raw.evidence || !currentPrompt.includes(raw.evidence)) {
		logger.debug("Sharpshooter extraction rejected delta with unverifiable evidence", { evidence: raw.evidence });
		return undefined;
	}
	if (typeof raw.kind !== "string" || !Object.hasOwn(SHARPSHOOTER_DELTA_KINDS, raw.kind)) {
		logger.debug("Sharpshooter extraction rejected delta with invalid kind", { kind: raw.kind });
		return undefined;
	}
	if (typeof raw.source !== "string" || !Object.hasOwn(SHARPSHOOTER_DELTA_SOURCES, raw.source)) {
		logger.debug("Sharpshooter extraction rejected delta with invalid source", { source: raw.source });
		return undefined;
	}
	const friction = parseFriction(raw.friction);
	if (!friction) {
		logger.debug("Sharpshooter extraction rejected delta with invalid friction");
		return undefined;
	}

	return {
		v: 1,
		kind: raw.kind as SharpshooterDeltaKind,
		statement: raw.statement.trim(),
		...(typeof raw.rejectedAlternative === "string" && raw.rejectedAlternative.trim()
			? { rejectedAlternative: raw.rejectedAlternative.trim() }
			: {}),
		...(typeof raw.rationale === "string" && raw.rationale.trim() ? { rationale: raw.rationale.trim() } : {}),
		source: raw.source as SharpshooterDeltaSource,
		evidence: raw.evidence,
		friction,
		sessionId,
		ts: Date.now(),
	};
}

function parseFriction(value: unknown): SharpshooterFriction | undefined {
	if (!value || typeof value !== "object") return undefined;
	const friction = value as Record<string, unknown>;
	if (
		typeof friction.corrective !== "boolean" ||
		typeof friction.regression !== "boolean" ||
		typeof friction.subtle !== "boolean"
	) {
		return undefined;
	}
	return {
		corrective: friction.corrective,
		regression: friction.regression,
		subtle: friction.subtle,
	};
}
