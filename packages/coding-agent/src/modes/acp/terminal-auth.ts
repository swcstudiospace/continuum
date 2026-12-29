import { type Break, BREAK, each, unfold } from "@swcstudio/continuum-kernel/unfold";

export const ACP_TERMINAL_AUTH_FLAG = "--acp-terminal-auth";

export interface AcpTerminalAuthArgs {
	args: string[];
	terminalAuth: boolean;
}

export function prepareAcpTerminalAuthArgs(rawArgs: readonly string[]): AcpTerminalAuthArgs {
	const withoutAuthFlag: string[] = [];
	let terminalAuth = false;
	each(rawArgs, arg => {
		if (arg === ACP_TERMINAL_AUTH_FLAG) {
			terminalAuth = true;
			return;
		}
		withoutAuthFlag.push(arg);
	});

	if (!terminalAuth) {
		return { args: withoutAuthFlag, terminalAuth: false };
	}

	const args: string[] = [];
	{
		let i = 0;
		const spin = (budget: number): Break | undefined => {
			if (!(i < withoutAuthFlag.length)) return BREAK;
			const arg = withoutAuthFlag[i];
			if (arg === "--mode") {
				i++;
				{
					i++;
					return budget === 0 ? undefined : spin(budget - 1);
				}
			}
			if (arg.startsWith("--mode=")) {
				{
					i++;
					return budget === 0 ? undefined : spin(budget - 1);
				}
			}
			args.push(arg);

			i++;
			return budget === 0 ? undefined : spin(budget - 1);
		};
		unfold(() => spin(64));
	}

	return { args, terminalAuth: true };
}
