/**
 * Hook runner - executes hooks and manages their lifecycle.
 */
import { type AgentMessage, isNonBlankContext, joinAdditionalContext } from "@swcstudio/continuum-agent-core";
import type { Model } from "@swcstudio/continuum-ai";
import type { ModelRegistry } from "../../config/model-registry";
import type { SessionManager } from "../../session/session-manager";
import { createNoOpUIContext } from "../utils";
import {
	accumulateToolCallResult,
	buildAggregatedToolCallResult,
	dropMalformedContextMessages,
} from "../shared-events";
import type {
	AppendEntryHandler,
	BranchHandler,
	LoadedHook,
	NavigateTreeHandler,
	NewSessionHandler,
	SendMessageHandler,
} from "./loader";
import type {
	BeforeAgentStartEvent,
	BeforeAgentStartEventResult,
	ContextEvent,
	ContextEventResult,
	HookCommandContext,
	HookContext,
	HookError,
	HookEvent,
	HookMessageRenderer,
	HookUIContext,
	RegisteredCommand,
	SessionBeforeCompactResult,
	SessionBeforeTreeResult,
	SessionCompactingResult,
	ToolCallEvent,
	ToolCallEventResult,
	ToolResultEventResult,
} from "./types";
import { type Returned, each, eachAsync, first, firstAsync, returning } from "@swcstudio/continuum-kernel/unfold";

/**
 * Listener for hook errors.
 */
export type HookErrorListener = (error: HookError) => void;

// Re-export execCommand for backward compatibility
export { execCommand } from "../../exec/exec";

/**
 * HookRunner executes hooks and manages event emission.
 */
export class HookRunner {
	#uiContext: HookUIContext;
	#hasUI: boolean;
	#errorListeners: Set<HookErrorListener> = new Set();
	#getModel: () => Model | undefined = () => undefined;
	#isIdleFn: () => boolean = () => true;
	#waitForIdleFn: () => Promise<void> = async () => {};
	#abortFn: () => void = () => {};
	#hasQueuedMessagesFn: () => boolean = () => false;
	#newSessionHandler: NewSessionHandler = async () => ({ cancelled: false });
	#branchHandler: BranchHandler = async () => ({ cancelled: false });
	#navigateTreeHandler: NavigateTreeHandler = async () => ({ cancelled: false });

	constructor(
		private readonly hooks: LoadedHook[],
		private readonly cwd: string,
		private readonly sessionManager: SessionManager,
		private readonly modelRegistry: ModelRegistry,
	) {
		this.#uiContext = createNoOpUIContext();
		this.#hasUI = false;
	}

	/**
	 * Initialize HookRunner with all required context.
	 * Modes call this once the agent session is fully set up.
	 */
	initialize(options: {
		/** Function to get the current model */
		getModel: () => Model | undefined;
		/** Handler for hooks to send messages */
		sendMessageHandler: SendMessageHandler;
		/** Handler for hooks to append entries */
		appendEntryHandler: AppendEntryHandler;
		/** Handler for creating new sessions (for HookCommandContext) */
		newSessionHandler?: NewSessionHandler;
		/** Handler for branching sessions (for HookCommandContext) */
		branchHandler?: BranchHandler;
		/** Handler for navigating session tree (for HookCommandContext) */
		navigateTreeHandler?: NavigateTreeHandler;
		/** Function to check if agent is idle */
		isIdle?: () => boolean;
		/** Function to wait for agent to be idle */
		waitForIdle?: () => Promise<void>;
		/** Function to abort current operation (fire-and-forget) */
		abort?: () => void;
		/** Function to check if there are queued messages */
		hasQueuedMessages?: () => boolean;
		/** UI context for interactive prompts */
		uiContext?: HookUIContext;
		/** Whether UI is available */
		hasUI?: boolean;
	}): void {
		this.#getModel = options.getModel;
		this.#isIdleFn = options.isIdle ?? (() => true);
		this.#waitForIdleFn = options.waitForIdle ?? (async () => {});
		this.#abortFn = options.abort ?? (() => {});
		this.#hasQueuedMessagesFn = options.hasQueuedMessages ?? (() => false);
		// Store session handlers for HookCommandContext
		if (options.newSessionHandler) {
			this.#newSessionHandler = options.newSessionHandler;
		}
		if (options.branchHandler) {
			this.#branchHandler = options.branchHandler;
		}
		if (options.navigateTreeHandler) {
			this.#navigateTreeHandler = options.navigateTreeHandler;
		}
		// Set per-hook handlers for pi.sendMessage() and pi.appendEntry()
		each(this.hooks, hook => {
			hook.setSendMessageHandler(options.sendMessageHandler);
			hook.setAppendEntryHandler(options.appendEntryHandler);
		});
		this.#uiContext = options.uiContext ?? createNoOpUIContext();
		this.#hasUI = options.hasUI ?? false;
	}

	/**
	 * Get the UI context (set by mode).
	 */
	getUIContext(): HookUIContext | null {
		return this.#uiContext;
	}

	/**
	 * Get whether UI is available.
	 */
	getHasUI(): boolean {
		return this.#hasUI;
	}

	/**
	 * Get the paths of all loaded hooks.
	 */
	getHookPaths(): string[] {
		return this.hooks.map(h => h.path);
	}

	/**
	 * Subscribe to hook errors.
	 * @returns Unsubscribe function
	 */
	onError(listener: HookErrorListener): () => void {
		this.#errorListeners.add(listener);
		return () => this.#errorListeners.delete(listener);
	}

	/**
	 * Emit an error to all listeners.
	 */
	/**
	 * Emit an error to all error listeners.
	 */
	emitError(error: HookError): void {
		each(this.#errorListeners, listener => {
			listener(error);
		});
	}

	/**
	 * Check if any hooks have handlers for the given event type.
	 */
	hasHandlers(eventType: string): boolean {
		{
			const walked = first(this.hooks, (hook): Returned<boolean> | undefined => {
				const handlers = hook.handlers.get(eventType);
				if (handlers && handlers.length > 0) {
					return returning(true);
				}
			});
			if (walked) return walked.value;
		}
		return false;
	}

	/**
	 * Get a message renderer for the given customType.
	 * Returns the first renderer found across all hooks, or undefined if none.
	 */
	getMessageRenderer(customType: string): HookMessageRenderer | undefined {
		{
			const walked1 = first(this.hooks, (hook): Returned<HookMessageRenderer | undefined> | undefined => {
				const renderer = hook.messageRenderers.get(customType);
				if (renderer) {
					return returning(renderer);
				}
			});
			if (walked1) return walked1.value;
		}
		return undefined;
	}

	/**
	 * Get all registered commands from all hooks.
	 */
	getRegisteredCommands(): RegisteredCommand[] {
		const commands: RegisteredCommand[] = [];
		each(this.hooks, hook => {
			each(hook.commands.values(), command => {
				commands.push(command);
			});
		});
		return commands;
	}

	/**
	 * Get a registered command by name.
	 * Returns the first command found across all hooks, or undefined if none.
	 */
	getCommand(name: string): RegisteredCommand | undefined {
		{
			const walked2 = first(this.hooks, (hook): Returned<RegisteredCommand | undefined> | undefined => {
				const command = hook.commands.get(name);
				if (command) {
					return returning(command);
				}
			});
			if (walked2) return walked2.value;
		}
		return undefined;
	}

	/**
	 * Create the event context for handlers.
	 */
	#createContext(): HookContext {
		return {
			ui: this.#uiContext,
			hasUI: this.#hasUI,
			cwd: this.cwd,
			sessionManager: this.sessionManager,
			modelRegistry: this.modelRegistry,
			model: this.#getModel(),
			isIdle: () => this.#isIdleFn(),
			abort: () => this.#abortFn(),
			hasQueuedMessages: () => this.#hasQueuedMessagesFn(),
		};
	}

	/**
	 * Create the command context for slash command handlers.
	 * Extends HookContext with session control methods that are only safe in commands.
	 */
	createCommandContext(): HookCommandContext {
		return {
			...this.#createContext(),
			waitForIdle: () => this.#waitForIdleFn(),
			newSession: options => this.#newSessionHandler(options),
			branch: entryId => this.#branchHandler(entryId),
			navigateTree: (targetId, options) => this.#navigateTreeHandler(targetId, options),
		};
	}

	/**
	 * Check if event type is a session "before_*" event that can be cancelled.
	 */
	#isSessionBeforeEvent(
		type: string,
	): type is "session_before_switch" | "session_before_branch" | "session_before_compact" | "session_before_tree" {
		return (
			type === "session_before_switch" ||
			type === "session_before_branch" ||
			type === "session_before_compact" ||
			type === "session_before_tree"
		);
	}

	/**
	 * Emit an event to all hooks.
	 * Returns the result from session before_* / tool_result events (if any handler returns one).
	 */
	async emit(
		event: HookEvent,
	): Promise<
		SessionBeforeCompactResult | SessionBeforeTreeResult | SessionCompactingResult | ToolResultEventResult | undefined
	> {
		const ctx = this.#createContext();
		let result:
			| SessionBeforeCompactResult
			| SessionBeforeTreeResult
			| SessionCompactingResult
			| ToolResultEventResult
			| undefined;
		const toolResultContexts: string[] = [];

		{
			const walked4 = await firstAsync(
				this.hooks,
				async (
					hook,
				): Promise<
					| Returned<
							| SessionBeforeCompactResult
							| SessionBeforeTreeResult
							| SessionCompactingResult
							| ToolResultEventResult
							| undefined
					  >
					| undefined
				> => {
					const handlers = hook.handlers.get(event.type);
					if (!handlers || handlers.length === 0) return;

					{
						const walked3 = await firstAsync(
							handlers,
							async (
								handler,
							): Promise<
								| Returned<
										| SessionBeforeCompactResult
										| SessionBeforeTreeResult
										| SessionCompactingResult
										| ToolResultEventResult
										| undefined
								  >
								| undefined
							> => {
								try {
									const handlerResult = await handler(event, ctx);

									// For session before_* events, capture the result (for cancellation)
									if (this.#isSessionBeforeEvent(event.type) && handlerResult) {
										result = handlerResult as SessionBeforeCompactResult | SessionBeforeTreeResult;
										// If cancelled, stop processing further hooks
										if (result.cancel) {
											return returning(result);
										}
									}

									// For tool_result events, merge overrides per field (a later handler's defined
									// field wins; undefined leaves earlier patches intact, as in ExtensionRunner) and
									// keep every handler's passive context in registration order. A details-only,
									// isError-only or context-only return must not erase an earlier content redaction.
									if (event.type === "tool_result" && handlerResult) {
										const toolResult = handlerResult as ToolResultEventResult;
										const patch: ToolResultEventResult = { ...(result as ToolResultEventResult | undefined) };
										if (toolResult.content !== undefined) patch.content = toolResult.content;
										if (toolResult.details !== undefined) patch.details = toolResult.details;
										if (toolResult.isError !== undefined) patch.isError = toolResult.isError;
										if (Object.keys(patch).length > 0) result = patch;
										if (isNonBlankContext(toolResult.additionalContext))
											toolResultContexts.push(toolResult.additionalContext);
									}
									if (event.type === "session.compacting" && handlerResult) {
										result = handlerResult as SessionCompactingResult;
									}
								} catch (err) {
									const message = err instanceof Error ? err.message : String(err);
									this.emitError({
										hookPath: hook.path,
										event: event.type,
										error: message,
									});
								}
							},
						);
						if (walked3) return walked3;
					}
				},
			);
			if (walked4) return walked4.value;
		}

		const additionalContext = joinAdditionalContext(toolResultContexts);
		if (additionalContext !== undefined) return { ...result, additionalContext };
		return result;
	}

	/**
	 * Emit a tool_call event to all hooks.
	 * No timeout - user prompts can take as long as needed.
	 * Errors are thrown (not swallowed) so caller can block on failure.
	 */
	async emitToolCall(event: ToolCallEvent): Promise<ToolCallEventResult | undefined> {
		const ctx = this.#createContext();
		let result: ToolCallEventResult | undefined;
		const aggregated = { input: undefined as ToolCallEventResult["input"], additionalContext: [] as string[] };

		{
			const walked6 = await firstAsync(
				this.hooks,
				async (hook): Promise<Returned<ToolCallEventResult | undefined> | undefined> => {
					const handlers = hook.handlers.get("tool_call");
					if (!handlers || handlers.length === 0) return;

					{
						const walked5 = await firstAsync(
							handlers,
							async (handler): Promise<Returned<ToolCallEventResult | undefined> | undefined> => {
								// No timeout - let user take their time
								const handlerResult = (await handler(event, ctx)) as ToolCallEventResult | undefined;

								if (!handlerResult) return;
								if (handlerResult.block) {
									return returning(handlerResult);
								}
								const { additionalContext: _context, input: _input, ...controlResult } = handlerResult;
								accumulateToolCallResult(aggregated, handlerResult);
								result = controlResult;
							},
						);
						if (walked5) return walked5;
					}
				},
			);
			if (walked6) return walked6.value;
		}

		return buildAggregatedToolCallResult(result, aggregated);
	}

	/**
	 * Emit a context event to all hooks.
	 * Handlers are chained - each gets the previous handler's output (if any).
	 * Returns the final modified messages, or the original if no modifications.
	 *
	 * Note: Messages are already deep-copied by the caller (pi-ai preprocessor).
	 */
	async emitContext(messages: AgentMessage[]): Promise<AgentMessage[]> {
		const ctx = this.#createContext();
		let currentMessages = messages;

		await eachAsync(this.hooks, async hook => {
			const handlers = hook.handlers.get("context");
			if (!handlers || handlers.length === 0) return;

			await eachAsync(handlers, async handler => {
				try {
					const event: ContextEvent = { type: "context", messages: currentMessages };
					const handlerResult = await handler(event, ctx);

					if (handlerResult && (handlerResult as ContextEventResult).messages) {
						currentMessages = dropMalformedContextMessages(
							(handlerResult as ContextEventResult).messages!,
							count =>
								this.emitError({
									hookPath: hook.path,
									event: "context",
									error: `context handler returned ${count} message(s) without valid content; they were not sent`,
								}),
						);
					}
				} catch (err) {
					const message = err instanceof Error ? err.message : String(err);
					this.emitError({
						hookPath: hook.path,
						event: "context",
						error: message,
					});
				}
			});
		});

		return currentMessages;
	}

	/**
	 * Emit before_agent_start event to all hooks.
	 * Returns the first message to inject (if any handler returns one).
	 */
	async emitBeforeAgentStart(
		prompt: string,
		images?: import("@swcstudio/continuum-ai").ImageContent[],
	): Promise<BeforeAgentStartEventResult | undefined> {
		const ctx = this.#createContext();
		let result: BeforeAgentStartEventResult | undefined;

		await eachAsync(this.hooks, async hook => {
			const handlers = hook.handlers.get("before_agent_start");
			if (!handlers || handlers.length === 0) return;

			await eachAsync(handlers, async handler => {
				try {
					const event: BeforeAgentStartEvent = { type: "before_agent_start", prompt, images };
					const handlerResult = await handler(event, ctx);

					// Take the first message returned
					if (handlerResult && (handlerResult as BeforeAgentStartEventResult).message && !result) {
						result = handlerResult as BeforeAgentStartEventResult;
					}
				} catch (err) {
					const message = err instanceof Error ? err.message : String(err);
					this.emitError({
						hookPath: hook.path,
						event: "before_agent_start",
						error: message,
					});
				}
			});
		});

		return result;
	}
}
