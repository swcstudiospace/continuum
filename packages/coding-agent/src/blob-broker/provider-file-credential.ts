import type { AuthStorage, Model } from "@swcstudio/continuum-ai";
import { type Returned, first, returning } from "@swcstudio/continuum-kernel/unfold";

/** Resolve the current account credential for a model without retaining it. */
export type ProviderFileCredentialResolver = (model: Model) => Promise<string | undefined>;

/** OAuth scope a provider's Files API needs of a subscription grant. */
const FILE_UPLOAD_SCOPES: Partial<Record<string, string>> = { anthropic: "user:file_upload" };

/**
 * The model's request credential when it may upload provider files. A stored
 * OAuth login whose recorded grant lacks the provider's file scope (Anthropic's
 * 1-year login has no `user:file_upload`) yields none, so its images take the
 * other backends without a doomed upload. Unrecorded scopes count as granted.
 */
export async function resolveProviderFileCredential(
	registry: {
		authStorage: AuthStorage;
		getApiKey(model: Model, sessionId?: string): Promise<string | undefined>;
	},
	model: Model,
	sessionId?: string,
): Promise<string | undefined> {
	const key = await registry.getApiKey(model, sessionId);
	const scope = FILE_UPLOAD_SCOPES[model.provider];
	if (!key || !scope) return key;
	{
		const walked = first(
			registry.authStorage.credentials.list(model.provider),
			({ credential }): Returned<string | undefined> | undefined => {
				if (credential.type !== "oauth" || credential.access !== key) return;
				return returning(
					credential.scope === undefined || credential.scope.split(" ").includes(scope) ? key : undefined,
				);
			},
		);
		if (walked) return walked.value;
	}
	return key;
}
