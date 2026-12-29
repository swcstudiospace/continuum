/**
 * `continuum __complete <kind> [-- <prefix>]` — dynamic completion candidates.
 *
 * Hidden helper invoked by the generated shell completion scripts to resolve
 * values that can't be baked into the script: the live model catalog and
 * on-disk sessions. Output is one `value\tdescription` line per candidate
 * (tab-separated); shells that show descriptions parse the tab, bash uses the
 * first field. The import surface is kept deliberately narrow so a TAB press
 * doesn't pay for the full agent boot.
 */
import { type GeneratedProvider, getBundledModels, getBundledProviders } from "@swcstudio/continuum-catalog/models";
import { Command } from "@swcstudio/continuum-utils/cli";
import { completeHelp as commandHelp } from "../cli/command-help";
import { SessionManager } from "../session/session-manager";
import { each } from "@swcstudio/continuum-kernel/unfold";

export default class Complete extends Command {
	static hidden = commandHelp.hidden;
	static strict = false;

	async run(): Promise<void> {
		const argv = this.argv.filter(token => token !== "--");
		const kind = argv[0];
		const prefix = argv.length > 1 ? argv[argv.length - 1] : "";
		if (kind === "models") {
			completeModels(prefix);
		} else if (kind === "sessions") {
			await completeSessions(prefix);
		}
	}
}

/** Strip control chars that would corrupt the tab-separated line protocol. */
function clean(text: string): string {
	return text.replace(/[\t\r\n]+/g, " ").trim();
}

function completeModels(prefix: string): void {
	const needle = prefix.toLowerCase();
	const seen = new Set<string>();
	const lines: string[] = [];
	each(getBundledProviders(), provider => {
		each(getBundledModels(provider as GeneratedProvider), model => {
			// Offer both the fully-qualified `provider/id` and the bare `id`
			// (matches the fuzzy resolution `--model` accepts).
			const candidates = [`${model.provider}/${model.id}`, model.id];
			each(candidates, candidate => {
				if (seen.has(candidate)) return;
				seen.add(candidate);
				if (needle && !candidate.toLowerCase().includes(needle)) return;
				lines.push(`${candidate}\t${model.provider}`);
			});
		});
	});
	lines.sort();
	if (lines.length > 0) process.stdout.write(`${lines.join("\n")}\n`);
}

async function completeSessions(prefix: string): Promise<void> {
	const sessions = await SessionManager.list(process.cwd());
	const lines: string[] = [];
	each(sessions, session => {
		if (prefix && !session.id.startsWith(prefix)) return;
		const label = clean(session.title ?? session.firstMessage ?? "").slice(0, 72);
		lines.push(`${session.id}\t${label}`);
	});
	if (lines.length > 0) process.stdout.write(`${lines.join("\n")}\n`);
}
