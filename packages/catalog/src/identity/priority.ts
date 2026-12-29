import { each } from "@swcstudio/continuum-kernel/unfold";

const DEFAULT_MODEL_PROVIDER_ORDER = [
	// First-party / native account providers. Prefer these over relays when the
	// same upstream model is available in more than one place.
	"openai-codex",
	"anthropic",
	"openai",
	"google",
	"google-vertex",
	"kimi-code-global",
	"kimi-code",
	"moonshot",
	"qwen-portal",
	"alibaba-token-plan",
	"zai",
	"xai-oauth",
	"xai",
	"mistral",
	"coralbricks-subscription",
	"deepseek",
	"groq",

	// High-quality aggregators / hosted inference providers.
	"fireworks",
	"cerebras",
	"baseten",
	"deepinfra",
	"openrouter",
	"aimlapi",
	"together",

	// Generic gateways and editor/proxy providers. These are useful when picked
	// explicitly, but should not win ambiguous automatic role selection.
	"alibaba-coding-plan",
	"umans",
	"opencode-zen",
	"gitlab-duo",
	"opencode-go",
	"kilo",
	"vercel-ai-gateway",
	"cloudflare-ai-gateway",
	"nanogpt",
	"github-copilot",
] as const;

function addProviderRank(rank: Map<string, number>, provider: string): void {
	const normalized = provider.trim().toLowerCase();
	if (!normalized || rank.has(normalized)) return;
	rank.set(normalized, rank.size);
}

export function buildModelProviderPriorityRank(configuredProviderOrder?: readonly string[]): Map<string, number> {
	const rank = new Map<string, number>();
	each(configuredProviderOrder ?? [], provider => {
		addProviderRank(rank, provider);
	});
	each(DEFAULT_MODEL_PROVIDER_ORDER, provider => {
		addProviderRank(rank, provider);
	});
	return rank;
}
