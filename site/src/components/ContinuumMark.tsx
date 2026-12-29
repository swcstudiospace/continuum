import { useId } from "react";

/** The Continuum lemniscate, in a 120×60 box. */
const MARK_PATH =
	"M60 30C72 14 81 10 91 10C103 10 112 19 112 30S103 50 91 50C81 50 72 46 60 30C48 14 39 10 29 10C17 10 8 19 8 30S17 50 29 50C39 50 48 46 60 30Z";

type Props = {
	/** Rendered width in px; the height is half of it. */
	size?: number | string;
	title?: string;
	/** A bright pulse travelling along the loop; it holds still under reduced motion. */
	pulse?: boolean;
	className?: string;
};

/** Brand mark: the lemniscate in the Ember → Pulse → Iris gradient. */
export function ContinuumMark({ size = 32, title, pulse = false, className }: Props) {
	const id = useId();
	return (
		<svg
			viewBox="0 0 120 60"
			width={size}
			height={typeof size === "number" ? size / 2 : undefined}
			className={className}
			fill="none"
			strokeLinecap="round"
			strokeLinejoin="round"
			role={title ? "img" : undefined}
			aria-hidden={title ? undefined : true}
			aria-labelledby={title ? `${id}-title` : undefined}
		>
			{title && <title id={`${id}-title`}>{title}</title>}
			<defs>
				<linearGradient id={`${id}-grad`} x1="0" y1="0" x2="1" y2="1">
					<stop offset="0" stopColor="var(--color-ember)" />
					<stop offset=".5" stopColor="var(--color-pulse)" />
					<stop offset="1" stopColor="var(--color-iris)" />
				</linearGradient>
			</defs>
			<path d={MARK_PATH} stroke={`url(#${id}-grad)`} strokeWidth="11" />
			{pulse && (
				<path
					d={MARK_PATH}
					pathLength={100}
					strokeDasharray="7 93"
					stroke="var(--color-paper)"
					strokeOpacity="0.85"
					strokeWidth="4"
					className="mark-pulse"
				/>
			)}
		</svg>
	);
}
