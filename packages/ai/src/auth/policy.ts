import { logger } from "@swcstudio/continuum-utils";
import * as AIError from "../error";
import type {
	AuthAccountPolicies,
	AuthAccountPolicy,
	AuthAccountSelector,
	AuthCredential,
	OAuthAccountIdentity,
	OAuthCredential,
} from "./types";
import { DEFAULT_USAGE_RESERVE_PCT } from "./types";
import { type Break, BREAK, each, unfold } from "@swcstudio/continuum-kernel/unfold";

/** Whether every identity field set on `selector` matches `identity`. */
export function matchesAuthAccountSelector(selector: AuthAccountSelector, identity: OAuthAccountIdentity): boolean {
	return (
		(selector.email === undefined || selector.email === identity.email) &&
		(selector.accountId === undefined || selector.accountId === identity.accountId) &&
		(selector.projectId === undefined || selector.projectId === identity.projectId) &&
		(selector.orgId === undefined || selector.orgId === identity.orgId)
	);
}

/** Validated per-account routing policies (priority/reserve) plus the global reserve fallback. */
export class AccountPolicies {
	#accountPolicies: AuthAccountPolicies;
	#defaultReservePct: number;
	/** Indexes of policies already warned as unmatched; validation runs on every selection. */
	#warnedUnmatched = new Set<number>();

	constructor(policies: AuthAccountPolicies, defaultReservePct: number | undefined) {
		const effectiveDefaultReservePct =
			typeof defaultReservePct === "number" && Number.isFinite(defaultReservePct)
				? Math.max(0, Math.min(100, defaultReservePct))
				: DEFAULT_USAGE_RESERVE_PCT;
		AccountPolicies.#validateAccountPolicyConfiguration(policies, effectiveDefaultReservePct);
		this.#accountPolicies = policies;
		this.#defaultReservePct = effectiveDefaultReservePct;
	}

	/** Global usage reserve (0–100) for accounts without a per-account `reservePct`. */
	get defaultReservePct(): number {
		return this.#defaultReservePct;
	}

	/**
	 * Replace the policy set and global reserve in place (live settings change).
	 * Validates the configuration and every provider in `storedCredentials` before
	 * committing; on error the previous policies stay active.
	 */
	replace(
		policies: AuthAccountPolicies,
		defaultReservePct: number | undefined,
		storedCredentials: ReadonlyMap<string, readonly AuthCredential[]> = new Map(),
	): void {
		const next = new AccountPolicies(policies, defaultReservePct);
		each(storedCredentials, ([provider, credentials]) => {
			next.validateFor(provider, credentials);
		});
		this.#accountPolicies = next.#accountPolicies;
		this.#defaultReservePct = next.#defaultReservePct;
		this.#warnedUnmatched = next.#warnedUnmatched;
	}

	static #validateAccountPolicyConfiguration(accountPolicies: AuthAccountPolicies, defaultReservePct: number): void {
		{
			let cursor = 0;
			const spin = (index: number, budget: number): Break | undefined => {
				if (!(index < accountPolicies.length)) return BREAK;
				const policy = accountPolicies[index]!;
				const path = `auth.accountPolicies[${index}]`;
				if (
					typeof policy.provider !== "string" ||
					policy.provider.length === 0 ||
					policy.provider.trim() !== policy.provider
				) {
					throw new AIError.ConfigurationError(
						`${path}.provider must be a non-empty string without surrounding whitespace`,
					);
				}
				if (!policy.account || typeof policy.account !== "object") {
					throw new AIError.ConfigurationError(`${path}.account must be an object`);
				}
				const baseIdentities = [policy.account.email, policy.account.accountId, policy.account.projectId];
				if (!baseIdentities.some(value => typeof value === "string" && value.length > 0)) {
					throw new AIError.ConfigurationError(
						`${path}.account must include at least one of email, accountId, or projectId`,
					);
				}
				each(["email", "accountId", "projectId", "orgId"] as const, field => {
					const value = policy.account[field];
					if (value !== undefined && (typeof value !== "string" || value.length === 0)) {
						throw new AIError.ConfigurationError(`${path}.account.${field} must be a non-empty string`);
					}
				});
				if (policy.priority !== undefined && !Number.isFinite(policy.priority)) {
					throw new AIError.ConfigurationError(`${path}.priority must be a finite number`);
				}
				if (
					policy.reservePct !== undefined &&
					(!Number.isFinite(policy.reservePct) || policy.reservePct < 0 || policy.reservePct > 100)
				) {
					throw new AIError.ConfigurationError(`${path}.reservePct must be a finite number between 0 and 100`);
				}
				if (policy.reclaimAbovePct !== undefined) {
					const reservePct = policy.reservePct ?? defaultReservePct;
					if (
						!Number.isFinite(policy.reclaimAbovePct) ||
						policy.reclaimAbovePct <= reservePct ||
						policy.reclaimAbovePct > 100
					) {
						throw new AIError.ConfigurationError(
							`${path}.reclaimAbovePct must be a finite number above the account's reserve (${reservePct}%) and at most 100`,
						);
					}
				}

				if (budget === 0) {
					cursor = index + 1;
					return;
				}
				return spin(index + 1, budget - 1);
			};
			unfold(() => spin(cursor, 64));
		}
	}

	validateUsageCapability(provider: string, canFetchUsage: boolean): void {
		if (canFetchUsage) return;
		each(["reservePct", "reclaimAbovePct"] as const, field => {
			const policyIndex = this.#accountPolicies.findIndex(
				policy => policy.provider === provider && policy[field] !== undefined,
			);
			if (policyIndex !== -1) {
				throw new AIError.ConfigurationError(
					`auth.accountPolicies[${policyIndex}].${field} requires a usage provider for ${provider}`,
				);
			}
		});
	}

	/** Throw on ambiguous selectors for `provider`; a selector whose account is absent is inert and warns once. */
	validateFor(provider: string, credentials: readonly AuthCredential[]): void {
		const policies = this.#accountPolicies
			.map((policy, index) => ({ policy, index }))
			.filter(({ policy }) => policy.provider === provider);
		if (policies.length === 0) return;
		const oauthCredentials = credentials.filter(
			(credential): credential is OAuthCredential => credential.type === "oauth",
		);
		if (oauthCredentials.length === 0) return;

		const claimedCredentials = new Map<number, number>();
		each(policies, ({ policy, index }) => {
			const matches: number[] = [];
			{
				let cursor2 = 0;
				const spin2 = (credentialIndex: number, budget2: number): Break | undefined => {
					if (!(credentialIndex < oauthCredentials.length)) return BREAK;
					if (matchesAuthAccountSelector(policy.account, oauthCredentials[credentialIndex]!)) {
						matches.push(credentialIndex);
					}

					if (budget2 === 0) {
						cursor2 = credentialIndex + 1;
						return;
					}
					return spin2(credentialIndex + 1, budget2 - 1);
				};
				unfold(() => spin2(cursor2, 64));
			}
			const path = `auth.accountPolicies[${index}].account`;
			if (matches.length === 0) {
				if (!this.#warnedUnmatched.has(index)) {
					this.#warnedUnmatched.add(index);
					logger.warn("Account policy matches no stored OAuth account; ignoring it", { provider, path });
				}
				return;
			}
			if (matches.length > 1) {
				throw new AIError.ConfigurationError(
					`${path} matches ${matches.length} stored OAuth accounts for ${provider}; add another identity field`,
				);
			}
			const credentialIndex = matches[0]!;
			const previousPolicyIndex = claimedCredentials.get(credentialIndex);
			if (previousPolicyIndex !== undefined) {
				throw new AIError.ConfigurationError(
					`auth.accountPolicies[${previousPolicyIndex}] and auth.accountPolicies[${index}] match the same stored OAuth account for ${provider}`,
				);
			}
			claimedCredentials.set(credentialIndex, index);
		});
	}

	/**
	 * Return the configured account policy matching an OAuth identity.
	 *
	 * This is a read-only diagnostics surface: it performs the same conjunctive
	 * selector match as routing and never refreshes, ranks, or mutates credentials.
	 */
	find(provider: string, identity: OAuthAccountIdentity): AuthAccountPolicy | undefined {
		return this.#accountPolicies.find(
			policy => policy.provider === provider && matchesAuthAccountSelector(policy.account, identity),
		);
	}

	/** Return the configured policy for a stored OAuth credential. */
	forCredential(provider: string, credential: AuthCredential): AuthAccountPolicy | undefined {
		return credential.type === "oauth" ? this.find(provider, credential) : undefined;
	}
}
