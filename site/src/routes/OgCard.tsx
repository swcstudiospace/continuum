import { ContinuumMark } from "../components/ContinuumMark";
import { Currents } from "../components/Currents";

/** Dev-only 1200×630 social card preview at `/og`, in the landing page's grammar. */
export function OgCard() {
	return (
		<div id="og-card" className="relative overflow-hidden bg-[var(--bg)]" style={{ width: 1200, height: 630 }}>
			<Currents />
			<div className="absolute inset-0 flex flex-col justify-between px-16 py-12">
				<div className="flex items-center gap-3 text-[var(--fg)]">
					<ContinuumMark size={56} />
					<span className="font-brand text-[24px] font-bold tracking-tight">Continuum</span>
				</div>

				<div>
					<h1 className="display text-[86px] font-medium leading-[0.98]">
						Every step
						<br />
						<span className="text-gradient">a recorded transition.</span>
					</h1>
					<p className="mt-6 max-w-[52ch] text-[22px] leading-relaxed text-[var(--fg-dim)]">
						A terminal coding agent whose work advances by recorded transitions instead of loops.
					</p>
				</div>

				<code className="terminal w-fit border hairline bg-[var(--bg-elev)] px-4 py-3.5 text-[16px] text-[var(--fg)]">
					git clone https://github.com/swcstudiospace/continuum
				</code>
			</div>
		</div>
	);
}
