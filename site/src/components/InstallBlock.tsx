import { useState } from "react";

/** From-source install, the only way to install Continuum. */
export const INSTALL_COMMANDS = `git clone https://github.com/swcstudiospace/continuum
cd continuum
# workspaces, the native addon (needs Rust),
# and the continuum command
bun setup
continuum`;

export function InstallBlock({ className = "" }: { className?: string }) {
	const [copied, setCopied] = useState(false);

	return (
		<div className={className}>
			<div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-[10px] uppercase tracking-[0.22em] mono-fig text-[var(--fg-faint)]">
				<span>install from source</span>
				<span>Bun ≥ 1.4.4 · Rust toolchain</span>
			</div>

			<div className="border hairline bg-[var(--bg-elev)]">
				<pre className="terminal m-0 overflow-x-auto px-3.5 py-3.5 text-[var(--fg)]">
					<code>{INSTALL_COMMANDS}</code>
				</pre>
				<button
					type="button"
					onClick={async () => {
						await navigator.clipboard.writeText(INSTALL_COMMANDS);
						setCopied(true);
						window.setTimeout(() => setCopied(false), 1400);
					}}
					className="w-full border-t hairline py-2 text-[11px] uppercase tracking-[0.22em] text-[var(--fg-dim)] hover:text-[var(--fg)] transition"
					aria-label="Copy install commands"
				>
					{copied ? <span className="text-[var(--accent-2)]">✓ copied</span> : "copy"}
				</button>
			</div>
			<p className="mt-2.5 text-[12px] text-[var(--fg-faint)]">
				Update with <code className="terminal text-[var(--fg-dim)]">git pull && bun setup</code>.
			</p>
		</div>
	);
}
