import { useId } from "react";

/** Vertical offsets of the currents, in the 1440×900 view box. */
const LANES: ReadonlyArray<number> = [-150, -90, -40, 0, 36, 84, 150];

/**
 * Two bands of light flowing toward each other behind the page: the same wave
 * repeated down a few lanes, alternate lanes running in opposite directions.
 * Static under reduced motion. Place inside a positioned ancestor.
 */
export function Currents({ className = "" }: { className?: string }) {
	const id = useId();
	return (
		<svg
			aria-hidden
			viewBox="0 0 1440 900"
			preserveAspectRatio="xMidYMid slice"
			className={`pointer-events-none absolute inset-0 h-full w-full ${className}`}
			fill="none"
			strokeLinecap="round"
		>
			<defs>
				<linearGradient id={id} gradientUnits="userSpaceOnUse" x1="0" y1="200" x2="1440" y2="760">
					<stop offset="0" stopColor="var(--color-ember)" />
					<stop offset=".5" stopColor="var(--color-pulse)" />
					<stop offset="1" stopColor="var(--color-iris)" />
				</linearGradient>
			</defs>
			{LANES.map((offset, lane) => (
				<path
					key={offset}
					d={`M-80 ${600 + offset}C240 ${380 + offset} 480 ${380 + offset} 760 ${540 + offset}S1280 ${700 + offset} 1520 ${420 + offset}`}
					pathLength={100}
					stroke={`url(#${id})`}
					strokeWidth={lane === 3 ? 2.5 : 1.25}
					strokeOpacity={0.5 - Math.abs(lane - 3) * 0.1}
					className={lane % 2 === 0 ? "current" : "current current-reverse"}
				/>
			))}
		</svg>
	);
}
