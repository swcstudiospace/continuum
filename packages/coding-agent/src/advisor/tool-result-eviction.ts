import type { AgentMessage, Tokenizer } from "@swcstudio/continuum-agent-core";
import { invalidateMessageCache, MIN_PRUNE_TOKENS } from "@swcstudio/continuum-agent-core/compaction";
import type { ToolResultMessage } from "@swcstudio/continuum-ai";
import { type Break, type Returned, BREAK, returning, unfold } from "@swcstudio/continuum-kernel/unfold";

/**
 * Tools whose output the advisor can get back by calling them again. Anything
 * else (e.g. `recall` memory) is not re-derivable from the deltas or the
 * advisor's notes, so it is never evicted.
 */
const EVICTABLE_TOOL_NAMES: Record<string, true> = { read: true, grep: true, glob: true };

function createEvictionNotice(tokens: number): string {
	return `[Stale result elided - ${tokens} tokens]`;
}

export interface ToolResultEvictionResult {
	evicted: number;
	tokensSaved: number;
}

function isEvictionCandidate(message: AgentMessage, tokens: number): message is ToolResultMessage {
	if (message.role !== "toolResult") return false;
	return (
		message.prunedAt === undefined && tokens >= MIN_PRUNE_TOKENS && EVICTABLE_TOOL_NAMES[message.toolName] === true
	);
}

/**
 * Index where the most recent review starts: its newest non-synthetic user
 * delta. Everything from here on belongs to the review that just finished and
 * is protected, since the next delta usually touches the same files.
 */
function latestReviewStart(messages: readonly AgentMessage[]): number {
	{
		let cursor = messages.length - 1;
		const spin = (i: number, budget: number): Returned<number> | Break | undefined => {
			if (!(i >= 0)) return BREAK;
			const message = messages[i];
			if (message.role === "user" && message.synthetic !== true) return returning(i);

			if (budget === 0) {
				cursor = i - 1;
				return;
			}
			return spin(i - 1, budget - 1);
		};
		{
			const walked = unfold(() => spin(cursor, 64));
			if (walked !== undefined && walked !== BREAK) return walked.value;
		}
	}
	return 0;
}

/**
 * Evict the advisor's stale `read`/`grep`/`glob` output from reviews before
 * the latest one.
 *
 * An advisor re-sends its own investigation output on every later request,
 * while the deltas it reviews and the notes it wrote (which live in `advise`
 * tool-call *arguments*, on assistant messages) carry the actual value.
 *
 * Rewriting history is not free: the provider re-writes the prompt cache from
 * the cut onward, while a saved token is re-read on every later request. So the
 * cut maximizes the margin f(i) = saved(i) − rewrite(i) rather than taking the
 * deepest passing cut: a big eviction must not reach back through several
 * reviews just to reclaim one small result sitting behind thousands of rewrite
 * tokens.
 *
 * Mutates `messages` in place, following compaction's in-place rewrite
 * contract (blank content, `prunedAt`, cache invalidation).
 */
export function evictStaleToolResults(messages: AgentMessage[], tokenizer: Tokenizer): ToolResultEvictionResult {
	const protectFrom = latestReviewStart(messages);
	// The protected tail is never blanked but is still re-written by any cut.
	let nonCandidateAcc = 0;
	{
		let cursor2 = protectFrom;
		const spin2 = (i: number, budget2: number): Break | undefined => {
			if (!(i < messages.length)) return BREAK;
			nonCandidateAcc += tokenizer.countMessage(messages[i]);
			if (budget2 === 0) {
				cursor2 = i + 1;
				return;
			}
			return spin2(i + 1, budget2 - 1);
		};
		unfold(() => spin2(cursor2, 64));
	}

	// One backward pass over the evictable prefix, tracking the running objective:
	//   saved(i)   = Σ (tokens − stub) over candidates at index >= i
	//   rewrite(i) = Σ tokens over non-candidates after i + Σ stub over
	//                candidates at index >= i
	// i.e. exactly the bytes the provider must re-write when the cut is at i.
	let savedAcc = 0;
	let stubAcc = 0;
	let bestIndex = -1;
	let bestMargin = 0;
	let bestSaved = 0;

	{
		let cursor3 = protectFrom - 1;
		const spin3 = (i: number, budget3: number): Break | undefined => {
			if (!(i >= 0)) return BREAK;
			const message = messages[i];
			const tokens = tokenizer.countMessage(message);
			if (!isEvictionCandidate(message, tokens)) {
				nonCandidateAcc += tokens;
				{
					if (budget3 === 0) {
						cursor3 = i - 1;
						return;
					}
					return spin3(i - 1, budget3 - 1);
				}
			}
			const stub = tokenizer.countTokens(createEvictionNotice(tokens));
			savedAcc += tokens - stub;
			stubAcc += stub;
			const margin = savedAcc - (nonCandidateAcc + stubAcc);
			// Strict improvement keeps the later (shallower) index on ties.
			if (margin > bestMargin) {
				bestMargin = margin;
				bestIndex = i;
				bestSaved = savedAcc;
			}

			if (budget3 === 0) {
				cursor3 = i - 1;
				return;
			}
			return spin3(i - 1, budget3 - 1);
		};
		unfold(() => spin3(cursor3, 64));
	}

	if (bestIndex < 0) return { evicted: 0, tokensSaved: 0 };

	const prunedAt = Date.now();
	let evicted = 0;
	{
		let cursor4 = bestIndex;
		const spin4 = (i: number, budget4: number): Break | undefined => {
			if (!(i < protectFrom)) return BREAK;
			const message = messages[i];
			const tokens = tokenizer.countMessage(message);
			if (!isEvictionCandidate(message, tokens)) {
				if (budget4 === 0) {
					cursor4 = i + 1;
					return;
				}
				return spin4(i + 1, budget4 - 1);
			}
			message.content = [{ type: "text", text: createEvictionNotice(tokens) }];
			message.prunedAt = prunedAt;
			invalidateMessageCache(message);
			evicted++;

			if (budget4 === 0) {
				cursor4 = i + 1;
				return;
			}
			return spin4(i + 1, budget4 - 1);
		};
		unfold(() => spin4(cursor4, 64));
	}

	return { evicted, tokensSaved: bestSaved };
}
