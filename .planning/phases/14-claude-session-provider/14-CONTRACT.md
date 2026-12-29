# Phase 14 — Provider Contract Record (PR-1 Discovery)

Read from the superintelligence repo at `origin/main` `cfb955dd52` (Merge PR #35)
on 2026-12-30. Every claim cites a file + symbol. Signatures are quoted, not
paraphrased. This record is what PR-2 codes against.

## 0. Headline finding — there is no single "Provider interface" class

The Harness has **no** `interface Provider` with start/run/complete/fail/cancel
methods. The Provider contract is a composite of five surfaces, and a new
Provider is plugged in by touching all of them:

1. the **stream function** type — `StreamFunction<TApi>` (`packages/ai/src/types.ts`)
2. the **API id union** — `KnownApi` (`packages/catalog/src/types.ts`)
3. the **dispatch switch** — `streamDispatch` (`packages/ai/src/stream.ts`)
4. the **auth/registry definition** — `ProviderDefinition`, built from a KDL
   auth rule (`packages/ai/src/registry/types.ts`, `registry.ts`, `build.ts`)
5. the **catalog factory** — one entry in `MODEL_MANAGER_FACTORIES`
   (`packages/catalog/src/provider-models/descriptors.ts`) backed by a
   `ModelManagerOptions<TApi>` factory (reference:
   `devinModelManagerOptions`, `packages/catalog/src/provider-models/special.ts`)

Two alternative plug-in points exist and are recorded in §7 (extension
`registerProvider` / `registerCustomApi`, and `ProviderHooks`). They are not
the built-in path PR-2 should use for a first-class selectable provider.

**Name-collision warning:** a provider id `muse-code` already exists —
`packages/catalog/src/compat/rules/auth/muse-code.kdl` ("Muse Code
(Subscription)", device-code login against `auth.meta.com`) with transport
`museCodeTransport` (`packages/ai/src/registry/muse-code.ts`). That is a
model-API credential provider for Muse subscription models. It is **not**
the Muse Session Provider apparatus (the kanbanos-bridge store-and-forward
queue, see 14-APPARATUS.md). PR-2 must pick a distinct provider id and api id.

## 1. The stream contract (the "Provider interface")

`packages/ai/src/types.ts`, symbol `StreamFunction` (line ~1254):

```ts
export type StreamFunction<TApi extends Api> = (
	model: Model<TApi>,
	context: Context,
	options: OptionsForApi<TApi>,
) => AssistantMessageEventStream;
```

`packages/ai/src/types.ts`, symbol `ApiOptionsMap` (line ~88) — one options
type per api id, with a compile-time exhaustiveness check
(`_CheckExhaustive`, same file) that fails the build if a `KnownApi` has no
entry:

```ts
export interface ApiOptionsMap {
	"anthropic-messages": AnthropicOptions;
	// …
	"cursor-agent": CursorOptions;
	"gitlab-duo-agent": GitLabDuoWorkflowOptions;
	"devin-agent": DevinOptions;
	"antigravity-acp": AntigravityCliOptions;
	"apple-foundation-models": AppleFoundationModelsOptions;
}
export type OptionsForApi<TApi extends Api> =
	| StreamOptions
	| (TApi extends keyof ApiOptionsMap ? ApiOptionsMap[TApi] : never);
```

`packages/catalog/src/types.ts`, symbol `KnownApi` (line ~8):

```ts
export type KnownApi =
	| "openai-completions"
	| "openai-responses"
	| "openrouter"
	| "openai-codex-responses"
	| "azure-openai-responses"
	| "anthropic-messages"
	| "bedrock-converse-stream"
	| "google-generative-ai"
	| "google-vertex"
	| "google-interactions"
	| "kiro-api"
	| "ollama-chat"
	| "cursor-agent"
	| "gitlab-duo-agent"
	| "devin-agent"
	| "antigravity-acp"
	| "apple-foundation-models";
export type Api = KnownApi | (string & {});
```

The model a provider serves is `Model<TApi>` (`packages/catalog/src/types.ts`,
symbol `Model`): key fields quoted — `id: string`, `name: string`,
`api: TApi`, `provider: Provider`, `baseUrl: string`, `reasoning: boolean`,
`identity: ModelIdentity` ("Structured model identity resolved by the compat
engine"), plus `cost`, `contextWindow`, `maxTokens`, `input` and optional
compat/capability flags.

Per-provider options extend `StreamOptions` (`packages/ai/src/types.ts`,
symbol `StreamOptions`): the shared bag carries `signal?: AbortSignal`,
`apiKey`, `maxTokens`, sampling fields, and provider-specific bags are added
by the per-api options interface (§2).

## 2. Reference implementation — Devin (external agent-session provider)

Devin is the closest existing analogue: an external agent product fronted as
an api provider (`"devin-agent"`), exactly the shape a Muse Session Provider
takes (a session behind the stream contract, not a raw token API). Cursor
(`"cursor-agent"`, `packages/ai/src/providers/cursor.ts`, symbol
`streamCursor`) is the second analogue.

`packages/ai/src/providers/devin.ts`, symbols `DevinOptions` (line ~89) and
`streamDevin` (line ~184):

```ts
export interface DevinOptions extends StreamOptions {
	/** Cascade conversation id; reused as `cascade_id` so the server threads turns. */
	conversationId?: string;
	/** Falls back to `cascade_id` when no `conversationId` is supplied. */
	sessionId?: string;
	/** Wire model uid selected after thinking-effort routing. */
	chatModelUid?: string;
	serviceTier?: ServiceTier;
}

export const streamDevin: StreamFunction<"devin-agent"> = (
	model: Model<"devin-agent">,
	context: Context,
	options?: DevinOptions,
): AssistantMessageEventStream => { … }
```

`streamDevin` constructs an `AssistantMessage` with
`api: "devin-agent"`, `provider: model.provider`, `model: model.id`, zeroed
`usage`, `stopReason: "stop"`, pushes events onto a new
`AssistantMessageEventStream` (`packages/ai/src/utils/event-stream.ts`), and
finishes via `finishStream` / `failStream`
(`packages/ai/src/providers/assistant-stream.ts`).

## 3. Registry / factory — the exact registration an existing provider makes

There are three registration acts for a built-in provider. All three are
quoted for Devin.

### 3a. Catalog factory (model roster)

`packages/catalog/src/provider-models/descriptors.ts`, symbol
`MODEL_MANAGER_FACTORIES` (line ~110):

```ts
devin: config => devinModelManagerOptions(config),
```

backed by `packages/catalog/src/provider-models/special.ts`, symbol
`devinModelManagerOptions` (line ~401):

```ts
export function devinModelManagerOptions(config: DevinModelManagerConfig = {}): ModelManagerOptions<"devin-agent"> {
	const { apiKey, baseUrl, fetch } = config;
	const staticModels = seedModels<"devin-agent">("devin");
	return {
		providerId: "devin",
		cacheProviderId: resolveModelCacheProviderId("devin"),
		staticModels: /* seed models, re-based when a custom baseUrl is configured */,
		...(apiKey ? { dynamicModelsAuthoritative: true } : undefined),
		...(apiKey ? { fetchDynamicModels: async () => { … fetchDevinModels({ apiKey, baseUrl, fetch }) } } : undefined),
	};
}
```

Seed rows come from the bundled catalog (`seedModels<"devin-agent">("devin")`,
backed by `packages/catalog/src/models.json`).

### 3b. Auth/registry definition (login, env keys, enablement)

`packages/ai/src/registry/types.ts` header (quoted): "Adding a provider is
one new `auth/<id>.kdl`." The registry itself is derived —
`packages/ai/src/registry/registry.ts`, symbols `PROVIDER_REGISTRY` /
`getProviderDefinition`:

```ts
export const PROVIDER_REGISTRY: readonly ProviderDefinition[] = authProviders().map(policy =>
	buildProviderDefinition(policy, TRANSPORTS[policy.id]),
);
export function getProviderDefinition(id: string): ProviderDefinition | undefined {
	return BY_ID[id];
}
```

Devin's rule is `packages/catalog/src/compat/rules/auth/devin.kdl`:

```kdl
auth "devin" {
	name "Devin"
	org-scoped-identity #true
	login "oauth-code" { … callback port=59653 … }
	refresh "none"
}
```

`ProviderDefinition` (`packages/ai/src/registry/types.ts`) — all fields
optional except `id`/`name`; the load-bearing members for PR-2:

```ts
export interface ProviderDefinition {
	readonly id: string;
	readonly name: string;
	readonly available?: boolean;
	readonly showInLoginList?: boolean;
	readonly envKeys?: KeyResolver;
	readonly allowsMissingApiKey?: boolean;
	readonly prepareModel?: ProviderModelPreparer;
	readonly prepareRequest?: ProviderRequestPreparer;
	readonly mapSimpleOptions?: ProviderSimpleOptionsMapper;
	readonly prepareModelDiscovery?: ProviderModelDiscoveryPreparer;
	readonly login?: (callbacks: OAuthController) => Promise<OAuthCredentials | string>;
	readonly refreshToken?: (credentials: OAuthCredentials, signal?: AbortSignal, reason?: OAuthRefreshReason) => Promise<OAuthCredentials>;
	readonly getApiKey?: (credentials: OAuthCredentials) => string;
	readonly signOut?: SignOutHook;
	readonly storeCredentialsAs?: string;
	readonly callbackPort?: number;
	readonly pasteCodeFlow?: boolean;
}
```

Optional TypeScript transports are keyed by provider id in
`TRANSPORTS: Record<string, ProviderTransport>` (same `registry.ts` file;
existing entries: `amazon-bedrock`, `bedrock-mantle`,
`cloudflare-ai-gateway`, `kiro`, `muse-code`, `snowflake`).

Enablement is enforced at dispatch: `packages/ai/src/stream.ts`,
`streamDispatch` calls `assertProviderEnabled(model.provider)` first —
"A provider turned off in its auth rules is never called, even with a key
passed in directly."

### 3c. Dispatch registration (the stream switch)

Built-in streams are lazy wrappers in
`packages/ai/src/providers/register-builtins.ts`, symbol
`createLazyProviderStream` — e.g. quoted:

```ts
export const streamBedrock = createLazyProviderStream(
	() => import("./amazon-bedrock"),
	(builtin): ProviderStream<"bedrock-converse-stream"> =>
		(model, context, options) =>
			(bedrockStreamOverride ?? builtin.streamBedrock)(model, context, options),
);
```

and are dispatched from `packages/ai/src/stream.ts`, symbol `streamDispatch`,
by `model.api` switch — the Devin case quoted verbatim:

```ts
case "devin-agent":
	return streamDevin(providerModel as Model<"devin-agent">, context, providerOptions as DevinOptions);
```

The api id must also be listed in `BUILTIN_API_IDS`
(`packages/ai/src/api-registry.ts`), whose type check
(`_CheckBuiltinApis`) fails compilation if a `KnownApi` is missing there.
Before the switch, `streamDispatch` runs, in order:
`assertProviderEnabled(model.provider)` → provider hooks
(`getProviderHooks(model.provider)`, §7) → custom-api registry
(`getCustomApi(model.api)`, §7) → `prepareProviderRequest` (the definition's
`prepareModel`/`prepareRequest`) → api-key resolution
(`preparedOptions.apiKey || getEnvApiKey(providerModel.provider)`, throwing
`AIError.MissingApiKeyError` when absent) → the api switch.

## 4. Selection surface

A provider is selectable exactly when a `Model` with its provider id is in
the available set:

- `packages/coding-agent/src/config/model-registry.ts`, symbol
  `ModelRegistry` (line ~655) — holds the catalog snapshot, custom/runtime
  providers, and per-provider API keys; `ModelRegistry.registerProvider(name, config, sourceId)`
  is the runtime registration the extension runner calls (see §7).
- `packages/coding-agent/src/session/model-controls.ts`, symbol
  `ModelControls.getAvailableModels` (line ~582) — the session's available
  model list, resolved through model roles (`settings.getModelRole(role)`,
  `resolveModelRoleValue`).
- `packages/coding-agent/src/config/model-resolver.ts`, symbol
  `disabledProviderIds` (line ~2058) — provider ids turned off through the
  `disabledProviders` setting (`packages/coding-agent/src/config/model-settings.ts`,
  setting id `"disabledProviders"`, line ~176) are filtered out of selection;
  selecting one directly errors: `Provider "<id>" is disabled. Remove "<id>" from disabledProviders to use …`.
- The session's active model is `AgentSession.model` (`model.provider` is
  "the session provider" throughout, e.g.
  `packages/coding-agent/src/session/side-request.ts`, `getSessionProvider`).

**"Registered disabled in selection" (14-PLAN PR-2) therefore has a concrete
repo-native meaning:** ship the provider's catalog/auth registration with the
provider id present in the default `disabledProviders` set (or
`ProviderDefinition.available` false in its KDL-derived definition), and
enablement in PR-3 is removing that one entry — no code change to dispatch.

## 5. Task-start call path (a "task" = a prompt turn under a selected model)

Quoted chain, in call order:

1. `packages/coding-agent/src/session/agent-session.ts`, symbol
   `AgentSession.prompt` (line ~12145):
   `async prompt(text: string, options?: PromptOptions): Promise<boolean>`
   → `#admitSubmission(() => this.#prompt(text, options))` →
   `#promptWithMessage(message, …)` (line ~13236), which validates the model
   (`this.model`, else `PromptPreflightError` "No model selected…"),
   resolves the key (`this.#modelRegistry.getApiKey(model, this.sessionId)`),
   and dispatches via
   `this.#recovery.promptAgentWithIdleRetry(messages, agentPromptOptions, …)`
   → `agent.prompt(…)`.
2. `packages/agent/src/agent.ts`, symbol `Agent.prompt` (line ~2107) → the
   agent loop, `packages/agent/src/agent-loop.ts`, symbol
   `streamAssistantResponse` (line ~2480):
   `const streamFunction = streamFn || streamSimple;` — i.e. an injected
   `StreamFn` wins, otherwise the ai package's `streamSimple`.
3. `packages/ai/src/stream.ts`, symbols `streamSimple` → `stream` (line ~557):
   ```ts
   export function stream<TApi extends Api>(
   	model: Model<TApi>,
   	context: Context,
   	options?: OptionsForApi<TApi>,
   ): AssistantMessageEventStream
   ```
   → `streamUnguarded` → `streamWire` → `streamDispatch` (§3c) → the
   provider's `StreamFunction` (§1/§2).
4. `complete` (same file) is `finalMessage(stream(...))`:
   ```ts
   export async function complete<TApi extends Api>(
   	model: Model<TApi>,
   	context: Context,
   	options?: OptionsForApi<TApi>,
   ): Promise<AssistantMessage>
   ```

There is **no separate task-start hook in the ai package**: the first call
into a provider for a turn is its `StreamFunction` invocation inside
`streamDispatch`. A start hook for the Muse Session Provider therefore
lives **inside its own stream function** (the PROVISION → CREATE_SPACE_TASK →
BIND → CONFIRM stages of 14-PLAN PR-2 run at the head of that function,
before the first event is pushed), or in a `ProviderHooks.stream` /
`prepareRequest` — see §7 for why the built-in stream function is the
recorded choice.

## 6. Lifecycle — as it actually exists

No start/run/complete/fail/cancel methods exist on any provider type. The
lifecycle is the event stream plus the abort signal:

- **Start / run:** the provider pushes `AssistantMessageEvent`s
  (`packages/ai/src/types.ts`, symbol `AssistantMessageEvent`, line ~2458),
  quoted:
  ```ts
  export type AssistantMessageEvent =
  	| { type: "start"; contentIndex?: undefined; partial: AssistantMessage }
  	| { type: "text_start"; contentIndex: number; partial: AssistantMessage }
  	| { type: "text_delta"; contentIndex: number; delta: string; partial: AssistantMessage }
  	| { type: "text_end"; contentIndex: number; content: string; partial: AssistantMessage }
  	| { type: "thinking_start"; contentIndex: number; partial: AssistantMessage }
  	| { type: "thinking_delta"; contentIndex: number; delta: string; partial: AssistantMessage }
  	| { type: "thinking_end"; contentIndex: number; content: string; partial: AssistantMessage }
  	| { type: "image_end"; contentIndex: number; content: ImageContent; partial: AssistantMessage }
  	| { type: "toolcall_start"; contentIndex: number; partial: AssistantMessage }
  	| { type: "toolcall_delta"; contentIndex: number; delta: string; partial: AssistantMessage }
  	| { type: "toolcall_end"; contentIndex: number; toolCall: ToolCall; partial: AssistantMessage }
  	| { type: "done"; contentIndex?: undefined; reason: Extract<StopReason, "stop" | "length" | "toolUse">; message: AssistantMessage }
  	| { type: "error"; contentIndex?: undefined; reason: Extract<StopReason, "aborted" | "error">; error: AssistantMessage };
  ```
  Every provider yields a synthetic `start` event first (the shared wrapper
  in `register-builtins.ts` treats `start` as a non-progress item for its
  idle watchdog).
- **Complete:** the `done` event + `AssistantMessageEventStream.result()`;
  the shared `forwardStream` wrapper ends the outer stream with
  `source.result()` when the provider stream exposes one.
- **Fail:** the `error` event with `reason: "error"`; the shared wrapper
  (`forwardStream` / `createProviderStreamError` in `register-builtins.ts`)
  converts a thrown provider error into that event with
  `stopReason: "error"` on the final `AssistantMessage`.
- **Cancel:** there is no cancel method. Cancellation is the caller's
  `AbortSignal` (`StreamOptions.signal`), wrapped by
  `createAbortSourceTracker` in `register-builtins.ts`; an abort surfaces as
  the `error` event with `reason: "aborted"` / `stopReason: "aborted"`. At
  the session layer, `packages/agent/src/agent.ts`, symbol `Agent.abort`
  (line ~2052): `abort(reason?: unknown, options?: { detachTools?: boolean })`.
- **Session/agent lifecycle events** (for mirroring, not provider hooks):
  `packages/agent/src/types.ts`, symbol `AgentEvent` (line ~1342) —
  `agent_start`, `agent_end`, `turn_start`, `turn_end`, `message_start`,
  `message_update`, `message_end`, `tool_execution_start/update/end`.
  Extension-facing equivalents: `packages/coding-agent/src/extensibility/extensions/types.ts`
  — `on(event: "session_start", …)`, `on(event: "before_agent_start", …)`,
  `on(event: "agent_start", …)`.

## 7. Alternative plug-in points (recorded, not chosen for PR-2)

- **Extension provider:** `packages/coding-agent/src/extensibility/extensions/types.ts`,
  symbol `ExtensionAPI.registerProvider(name: string, config: ProviderConfig): void`
  (line ~2642), with `ProviderConfig.streamSimple?: (model: Model<Api>, context: Context, options?: SimpleStreamOptions) => AssistantMessageEventStream`
  and `ProviderConfig.models?: ProviderModelConfig[]`. The runner forwards it
  to `ModelRegistry.registerProvider` (`extensions/runner.ts`, line ~1162).
- **Custom api:** `packages/ai/src/api-registry.ts`, symbol
  `registerCustomApi(api: string, streamSimple: CustomStreamSimpleFn, sourceId?: string, stream?: CustomStreamFn): void`
  — built-in api names are reserved (`assertCustomApiName`); dispatch checks
  this registry before the built-in switch (§3c).
- **Provider hooks:** `packages/ai/src/provider-hooks.ts`, symbols
  `ProviderHooks` / `setProviderHooks(provider: string, hooks: ProviderHooks | undefined): void`:
  ```ts
  export interface ProviderHooks {
  	stream?(model: Model<Api>, context: Context, options: StreamOptions): AssistantMessageEventStream;
  	generateImage?(model: Model<Api>, request: ImageGenerationRequest, options: ImageGenerationOptions): Promise<ImageGenerationResult>;
  }
  ```
  A hooked provider keeps its models' `api`; only the wire call changes.

## 8. The two explicit answers

### 8a. Is the task record durable before the start hook fires?

**Yes — at the session layer, and the provider stream function is not the
first thing that runs.** Evidence:

- The session file is materialized at session creation, before any prompt:
  `packages/coding-agent/src/session/session-manager.ts`, symbol
  `SessionManager.newSession` (line ~3606) calls `await this.ensureOnDisk()`
  unless `options?.drop === true`.
- The input messages of a run are emitted (and thereby persisted) before the
  provider is invoked: `packages/agent/src/agent-loop.ts`, symbol
  `emitInputMessages` (line ~1386) pushes `message_start` + `message_end`
  for the run's input messages ahead of `streamAssistantResponse`;
  `AgentSession`'s event subscription persists message ends via
  `SessionManager.appendMessage` (symbol `#appendSessionMessage`,
  `agent-session.ts` line ~6159; `SessionManager.appendMessage`,
  `session-manager.ts` line ~5019).
- Caveat, recorded honestly: the provider stream function itself receives
  only `(model, context, options)` — it has no handle to the session record.
  Durability-before-start is a property of the layers above it. If PR-2's
  staged transaction needs the Harness-side task identity, that identity
  must reach the stream function through its options bag (the per-api
  options interface, §2 pattern: cf. `DevinOptions.sessionId`) — there is no
  ambient session/task id on `Context`.

### 8b. Where would a new provider's per-task data (a binding) live, by the repo's own conventions?

Two repo-native homes, in order of fit:

1. **A `custom` entry on the session record** —
   `packages/coding-agent/src/session/session-manager.ts`, symbol
   `SessionManager.appendCustomEntry(customType: string, data?: unknown): string`
   (line ~5246), which records `{ type: "custom", customType, data, … }` and
   returns the entry id. This is the established pattern for per-session
   foreign data: e.g. `packages/coding-agent/src/task/steps.ts` line ~129
   (`appendCustomEntry(TASK_STEPS_ENTRY, …)`),
   `packages/coding-agent/src/continuum/journal.ts` line ~31,
   `packages/coding-agent/src/memory-backend/recall-entry.ts` line ~170.
   A binding such as `{ spaceTaskId, dispatchId, correlationId }` under a
   customType like `"claude-session-provider-binding"` is durable, travels
   with the session file, and is read back through the session's entry list.
2. **Per-session provider state** — `ProviderSessionState`
   (`packages/ai/src/types.ts`; lifecycle audited in
   `packages/ai/src/provider-session-state.ts`): a retained
   `Map<string, ProviderSessionState>` keyed per provider, owned by the
   host/session. This is the convention for what a provider *learns* about
   an endpoint/account across turns of one conversation (cf. Devin's
   `options.sessionId` threading, §2). It is in-memory host state, not a
   durable record — suitable for caching a dispatch/session id within a
   conversation, **not** as the binding's durable home.

Recorded conclusion for PR-2: the durable binding lives in (1); (2) may
cache it in-flight. The Space Task id is confirmed by read-back from the
session entry (14-PLAN's BIND → CONFIRM stages map to: append entry → re-read
entry list → compare ids).

## 9. Perf bound for PR-2 (recorded for 14-PLAN PR-2's perf box)

14-PLAN's PR-2 perf box references the bound recorded in 14-CONTRACT.md.
Recorded here, explicitly: **no numeric end-to-end added-latency bound can
be set in PR-1**, because the dominant term — the Space creation call — has
no transport from the Harness host today (14-BASELINE.md probe (a): the
action surface is unreachable; its latency is N/A, not zero). Setting a
number now would be inventing it. The interim, measurable bound PR-2 codes
against until the owner Decision supplies a transport is therefore split:

- Harness-side overhead (dispatch path + provider stream-function work,
  excluding external calls): must stay within 10x the measured warm
  dispatch floor — 14-BASELINE.md: warm median 1.49 ms, so <= 15 ms median
  over 5 timed starts.
- External calls: each call's latency is bounded by its own measured
  baseline where one exists (apparatus, VM-local: 5.6 ms raw / 148.2 ms
  via the Python client process, medians in 14-BASELINE.md) and must be
  re-measured for the Space call once a transport exists; the end-to-end
  bound is then recorded as a CONTRACT amendment in PR-2 itself, before
  its perf box is judged.
