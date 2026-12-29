import { messageEstimateVersion } from "@swcstudio/continuum-agent-core/compaction/message-cache";
import type { Message } from "@swcstudio/continuum-ai";
import { messageTexts } from "../context";
import type { CallContext, ShapedTool } from "../types";
import { identifiers, norm, pairKey, WITNESS_CHARS, words } from "./lines";
import { type Break, BREAK, each, unfold } from "@swcstudio/continuum-kernel/unfold";

/** What of the model's context a result's lines are checked against before they collapse as shown before. */
export interface Seen {
	/** Normalised lines (≥ {@link WITNESS_CHARS} chars). */
	lines: Set<string>;
	/**
	 * Each normalised line paired with the next of the same text ({@link pairKey}), short and blank lines included: a
	 * run collapses only in the order the context holds it, so a dropped, moved or changed line splits it.
	 */
	pairs: Set<string>;
}

/** Keys of one text (or several) for a {@link Seen}. */
interface SeenKeys {
	lines: string[];
	pairs: string[];
}

const emptySeen = (): Seen => ({ lines: new Set(), pairs: new Set() });

interface SeenMessage extends SeenKeys {
	message: Message;
	version: number;
}

/** Keys from the projected context, independent of provisional keys noted while sibling calls are running. */
interface SeenContext extends Seen {
	messages: SeenMessage[];
	calls: Set<string>;
	results: Set<string>;
}

const emptyContext = (): SeenContext => ({
	...emptySeen(),
	messages: [],
	calls: new Set(),
	results: new Set(),
});

/**
 * Per-session shaping state. Every result is decided once, at arrival; this is what later results read:
 * what the agent has already seen, what cuts hid, which code spans were folded.
 */
export interface ShapeState {
	/** What the model's current message history contains, updated by {@link syncSeen}. */
	context: SeenContext;
	/** What calls have shown since their results were last projected into the context. */
	provisional: Seen;
	/**
	 * Keys noted per call whose result is not in the context yet (a sibling call of the same turn): they stay seen
	 * across a {@link syncSeen} until the call's result lands there or the call leaves the context.
	 */
	pending: Map<string, SeenKeys>;
	/** Identifiers of the conversation (task, what the agent said, intents, commands): bodies it names stay open. */
	names: Set<string>;
	/** Lowercase words of the conversation, for the window's lexical score. */
	words: Set<string>;
	/** Normalised lines a window or valve cut hid: a later result holding enough of them is a re-ask, shown whole. */
	hidden: Set<string>;
	/** Meaningful lines the most recent call actually collapsed; a mutation breaks the retry chain. */
	lastCollapsed?: Set<string>;
	/** Folded code spans (1-based, inclusive) per absolute path: a later read overlapping one is shown whole. */
	folded: Map<string, [number, number][]>;
	/** The task text last recorded, so it is added once. */
	task: string;
	/** The `said` text last recorded, so a turn with several calls adds it once. */
	said: string;
	/** Shaped results so far. */
	calls: number;
}

export function newShapeState(): ShapeState {
	return {
		context: emptyContext(),
		provisional: emptySeen(),
		pending: new Map(),
		names: new Set(),
		words: new Set(),
		hidden: new Set(),
		folded: new Map(),
		task: "",
		said: "",
		calls: 0,
	};
}

// A non-enumerable tag stays off projected replacements; an in-place prune/shake bumps the owner's version.
const kSeenKeys = Symbol("spotlight.seenKeys");
type KeyedMessage = Message & { [kSeenKeys]?: SeenMessage };

function seenKeys(text: string, out: SeenKeys = { lines: [], pairs: [] }): SeenKeys {
	let prev: string | undefined;
	each(text.split("\n"), line => {
		const key = norm(line);
		if (key.length >= WITNESS_CHARS) out.lines.push(key);
		if (prev !== undefined) out.pairs.push(pairKey(prev, key));
		prev = key;
	});
	return out;
}

function addKeys(seen: Seen, keys: SeenKeys): void {
	each(keys.lines, key => {
		seen.lines.add(key);
	});
	each(keys.pairs, pair => {
		seen.pairs.add(pair);
	});
}

/** Extend the seen index on append. A shortened or rewritten prefix invalidates the index, even in the same array. */
export function syncSeen(state: ShapeState, messages: readonly Message[]): void {
	let context = state.context;
	if (
		context.messages.length > messages.length ||
		context.messages.some(
			({ message, version }, i) => message !== messages[i] || version !== messageEstimateVersion(message),
		)
	) {
		context = state.context = emptyContext();
	}
	{
		let cursor = context.messages.length;
		const spin = (i: number, budget: number): Break | undefined => {
			if (!(i < messages.length)) return BREAK;
			const message: KeyedMessage = messages[i];
			const version = messageEstimateVersion(message);
			let keys = message[kSeenKeys];
			if (!keys || keys.version !== version) {
				keys = { message, version, lines: [], pairs: [] };
				each(messageTexts(message), text => {
					seenKeys(text, keys);
				});
				if (Object.isExtensible(message))
					Object.defineProperty(message, kSeenKeys, { value: keys, configurable: true });
			}
			context.messages.push(keys);
			addKeys(context, keys);
			if (message.role === "toolResult") context.results.add(message.toolCallId);
			else if (message.role === "assistant") {
				each(message.content, block => {
					if (block.type === "toolCall") context.calls.add(block.id);
				});
			}

			if (budget === 0) {
				cursor = i + 1;
				return;
			}
			return spin(i + 1, budget - 1);
		};
		unfold(() => spin(cursor, 64));
	}

	state.provisional.lines.clear();
	state.provisional.pairs.clear();
	each(state.pending, ([id, keys]) => {
		if (context.results.has(id) || !context.calls.has(id)) state.pending.delete(id);
		else addKeys(state.provisional, keys);
	});
}

function addSeen(state: ShapeState, text: string, toolCallId: string | undefined): SeenKeys {
	const keys = seenKeys(text);
	addKeys(state.provisional, keys);
	if (toolCallId === undefined || (keys.lines.length === 0 && keys.pairs.length === 0)) return keys;
	const pending = state.pending.get(toolCallId);
	if (!pending) state.pending.set(toolCallId, keys);
	else {
		each(keys.lines, key => {
			pending.lines.push(key);
		});
		each(keys.pairs, pair => {
			pending.pairs.push(pair);
		});
	}
	return keys;
}

function addConversation(state: ShapeState, text: string): void {
	each(identifiers(text), id => {
		state.names.add(id);
	});
	each(words(text), w => {
		state.words.add(w);
	});
}

/**
 * What a call's blocks share: the lines the previous call collapsed, this call's set (only applied cuts populate it),
 * and what the call itself wrote.
 */
export interface CallCuts {
	previous?: ReadonlySet<string>;
	current?: Set<string>;
	/**
	 * The call's own text: a heredoc it wrote, a patch it applied, the code it ran with eval. Seen by this call's blocks
	 * only, so an edit's echo of its rows collapses, while a later view of the file checks what landed there and is
	 * shown whole.
	 */
	wrote: Seen;
}

/**
 * Records what the agent has said up to and including this call: the task and its last words count as seen; its
 * intent and commands only feed names and words, and what this call wrote is seen by its own blocks alone
 * ({@link CallCuts.wrote}). What it notes for call `toolCallId` stays seen until its result is in the context
 * ({@link syncSeen}).
 */
export function noteCall(
	state: ShapeState,
	ctx: CallContext,
	tool: ShapedTool,
	command: string,
	toolCallId?: string,
): CallCuts {
	state.calls++;
	if (ctx.task && ctx.task !== state.task) {
		state.task = ctx.task;
		addSeen(state, ctx.task, toolCallId);
		addConversation(state, ctx.task);
	}
	if (ctx.said && ctx.said !== state.said) {
		state.said = ctx.said;
		addSeen(state, ctx.said, toolCallId);
		addConversation(state, ctx.said);
	}
	if (ctx.intent) addConversation(state, ctx.intent);
	each(ctx.commands, c => {
		addConversation(state, c);
	});
	const source = command || ctx.source;
	addConversation(state, source);
	const wrote = emptySeen();
	if (tool !== "read") addKeys(wrote, seenKeys(source.replace(/\\n/g, "\n")));

	const previous = state.lastCollapsed;
	if (tool === "edit" || tool === "write" || tool === "ast_edit") {
		state.lastCollapsed = undefined;
		return { wrote };
	}
	const current = new Set<string>();
	state.lastCollapsed = current;
	return { previous, current, wrote };
}

/** Records a result of call `toolCallId` as the agent is shown it. */
export function noteShown(state: ShapeState, text: string, toolCallId?: string): void {
	const shown = addSeen(state, text, toolCallId);
	if (state.hidden.size)
		each(shown.lines, key => {
			state.hidden.delete(key);
		});
}
