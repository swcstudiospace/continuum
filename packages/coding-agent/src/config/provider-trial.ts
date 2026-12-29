/**
 * How the auth broker and gateway pick the extension providers they register. They keep credentials for other hosts, so
 * a provider that breaks the model catalog must not stop them: each is first registered in a throwaway registry, which
 * then builds the whole catalog as the gateway does. Sessions do not run this.
 */
import { AuthStorage } from "@swcstudio/continuum-ai";
import { unregisterCustomApis } from "@swcstudio/continuum-ai/api-registry";
import { unregisterOAuthProvider } from "@swcstudio/continuum-ai/oauth";
import { setProviderHooks } from "@swcstudio/continuum-ai/provider-hooks";
import { buildModel } from "@swcstudio/continuum-catalog/build";
import { setRuntimeProviderRule } from "@swcstudio/continuum-catalog/compat/cascade";
import { logger } from "@swcstudio/continuum-utils";
import { ModelRegistry, type ProviderConfigInput } from "./model-registry";
import { isCommandConfigValue, resolveConfigValue } from "./resolve-config-value";
import type { Settings } from "./settings";
import { each, eachAsync } from "@swcstudio/continuum-kernel/unfold";

interface ProviderRegistration {
	name: string;
	config: ProviderConfigInput;
	sourceId: string;
}

/**
 * The registrations the services can run with, in order; the others are skipped with a warning. What a provider lists
 * later is not tried: discovery reports a listing it cannot build as failed.
 */
export async function usableProviderRegistrations(
	registrations: readonly ProviderRegistration[],
	settings: Settings,
): Promise<ProviderRegistration[]> {
	if (registrations.length === 0) return [];
	const storage = await AuthStorage.create(":memory:");
	const usable: ProviderRegistration[] = [];
	try {
		try {
			const all = registrations.map(withoutSparseFields);
			await tryRegistrations(all, storage, settings);
			usable.push(...all);
		} catch {
			// One of them is broken: add them one by one to find which.
			await eachAsync(registrations, async registration => {
				try {
					const candidate = withoutSparseFields(registration);
					await tryRegistrations([...usable, candidate], storage, settings);
					usable.push(candidate);
				} catch (error) {
					const { name, sourceId } = registration;
					logger.warn("Skipping invalid extension provider", {
						provider: name,
						path: sourceId,
						error: String(error),
					});
				}
			});
		}
	} finally {
		storage.close();
	}
	return usable;
}

/** @throws When a registration is rejected or the catalog cannot be built with all of them. Leaves nothing registered. */
async function tryRegistrations(
	registrations: readonly ProviderRegistration[],
	storage: AuthStorage,
	settings: Settings,
): Promise<void> {
	try {
		const registry = new ModelRegistry(storage, undefined, {
			ignoreLocalModelConfig: true,
			settings,
			fetch: () => Promise.reject(new Error("no requests in a trial")),
		});
		// The offline refresh reads the providers' keys, and a trial runs no `!command`.
		storage.keys.setResolver(async key => (isCommandConfigValue(key) ? "trial" : resolveConfigValue(key)));
		each(registrations, ({ name, config, sourceId }) => {
			// A credential source starts listing logins once registered.
			registry.registerProvider(
				name,
				{ ...config, credentials: undefined, models: trialModels(config.models) },
				sourceId,
			);
			if (config.rules || config.optionalRules) buildPricedRows(name);
		});
		// Adds the models an earlier run cached.
		await registry.refresh("offline");
		registry.getAll("all");
	} finally {
		dropRegistrations(registrations, storage);
	}
}

/** Undoes registrations without building the catalog, which `unregisterProvider` does first and a broken one prevents. */
export function dropRegistrations(
	registrations: readonly { name: string; sourceId?: string }[],
	storage: AuthStorage,
): void {
	each(registrations, ({ name, sourceId }) => {
		if (sourceId) unregisterCustomApis(sourceId);
		unregisterOAuthProvider(name);
		setProviderHooks(name, undefined);
		setRuntimeProviderRule(name, undefined);
		storage.keys.removeConfig(name);
		storage.usage.removeProvider(name);
		storage.credentials.removeSource(name);
	});
}

/**
 * Omits a declared model's null name and its thinking without efforts (`{ mode: "effort" }`). Both mean "not set", but
 * the registry cannot merge them over a row of the same id. Only the services do this: sessions register them as given.
 */
function withoutSparseFields(registration: ProviderRegistration): ProviderRegistration {
	const models = registration.config?.models;
	if (!Array.isArray(models)) return registration;
	const isSparse = (model: (typeof models)[number]) =>
		model?.name === null || (model?.thinking && model.thinking.efforts == null);
	if (!models.some(isSparse)) return registration;
	const filled = models.map(model =>
		isSparse(model)
			? {
					...model,
					name: model.name ?? undefined,
					thinking: model.thinking && model.thinking.efforts == null ? undefined : model.thinking,
				}
			: model,
	);
	return { ...registration, config: { ...registration.config, models: filled } };
}

/** Discovery may list a declared model too, so each is also built over a row of its own id. */
function trialModels(models: ProviderConfigInput["models"]): ProviderConfigInput["models"] {
	// An empty value of any type declares none.
	return models?.length ? [...models, ...models] : models;
}

/** Whether a rule's price cards conflict can depend on a row's price, and rows discovered later resolve it too. */
function buildPricedRows(provider: string): void {
	each([0, 1], rate => {
		buildModel({
			id: "trial",
			name: "trial",
			api: "openai-completions",
			provider,
			baseUrl: "",
			input: ["text"],
			cost: { input: rate, output: rate, cacheRead: rate, cacheWrite: rate },
			contextWindow: null,
			maxTokens: null,
		});
	});
}
