import { Link } from "@tanstack/react-router";
import { REPO } from "../seo";
import { ContinuumMark } from "./ContinuumMark";

/** Bottom lockup: the mark, license and source links, and the upstream attribution. */
export function Footer() {
	return (
		<footer className="relative border-t hairline">
			<div className="mx-auto flex w-full max-w-[1280px] flex-wrap items-center justify-between gap-x-8 gap-y-4 px-5 sm:px-8 py-6">
				<div className="flex items-center gap-2.5 text-[var(--fg)]">
					<ContinuumMark size={34} />
					<span className="font-brand text-[15px] font-semibold tracking-tight">Continuum</span>
				</div>

				<p className="text-[12px] text-[var(--fg-faint)]">
					Built on{" "}
					<a href="https://github.com/can1357/oh-my-pi" className="link text-[var(--fg-dim)]">
						Oh My Pi
					</a>{" "}
					by Can Bölük, itself a fork of{" "}
					<a href="https://github.com/badlogic/pi-mono" className="link text-[var(--fg-dim)]">
						Pi
					</a>{" "}
					by Mario Zechner.
				</p>

				<nav aria-label="Legal" className="mono-fig flex gap-4 text-[10px] uppercase tracking-[0.22em]">
					<a href={`${REPO}/blob/main/LICENSE`} className="text-[var(--fg-dim)] hover:text-[var(--fg)]">
						AGPL-3.0
					</a>
					<Link to="/docs/privacy" className="text-[var(--fg-dim)] hover:text-[var(--fg)]">
						Privacy
					</Link>
					<a href={REPO} className="text-[var(--fg-dim)] hover:text-[var(--fg)]">
						Source
					</a>
				</nav>

				<p className="w-full mono-fig text-[10px] uppercase tracking-[0.22em] text-[var(--fg-faint)]">
					© 2026 swcstudiospace and the Continuum contributors
				</p>
			</div>
		</footer>
	);
}
