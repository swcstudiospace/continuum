import { Link } from "@tanstack/react-router";
import { ContinuumMark } from "./ContinuumMark";
import { InstallBlock } from "./InstallBlock";
import { WorksWith } from "./WorksWith";

/** Tagline, one-liner and install on the left; the mark on the right of wide screens. */
export function Hero() {
	return (
		<section id="top" className="relative flex-1 flex items-center pt-28 pb-16">
			<div className="mx-auto grid w-full max-w-[1280px] items-center gap-12 px-5 sm:px-8 lg:grid-cols-[minmax(0,640px)_minmax(0,1fr)]">
				<div className="min-w-0">
					<p className="mono-fig mb-5 text-[11px] uppercase tracking-[0.24em] text-[var(--accent-2)]">
						Graph Phase Continuum
					</p>
					<h1 className="display text-[clamp(2.4rem,1.2rem+3.8vw,4.4rem)] font-medium leading-[0.98]">
						Every step
						<br />
						<span className="text-gradient">a recorded transition.</span>
					</h1>

					<p className="mt-6 max-w-[52ch] text-[var(--fg-dim)] text-[clamp(0.98rem,0.92rem+0.3vw,1.08rem)] leading-relaxed">
						A terminal coding agent whose work advances by recorded transitions instead of loops. Wanda gates
						every tool call; Cosmo records it as a node in a phase graph.{" "}
						<Link to="/docs" className="link text-[var(--fg)]">
							Read the docs →
						</Link>
					</p>

					<InstallBlock className="mt-8" />
					<WorksWith className="mt-7" />
				</div>
				<ContinuumMark size="100%" pulse className="hidden h-auto max-w-[520px] justify-self-center lg:block" />
			</div>
		</section>
	);
}
