import { type ReactNode, useId } from "react";
import { MARK_BOX, MARK_PATH, MARK_STROKE } from "./continuum-mark";

const VIEW_BOX = `${MARK_BOX.x} ${MARK_BOX.y} ${MARK_BOX.width} ${MARK_BOX.height}`;

/** The Continuum lemniscate, filled with the brand gradient. `size` is its width; the height follows the curve. */
export function ContinuumMark({ size = 32 }: { size?: number }): ReactNode {
	const gradient = `continuum-mark-${useId().replace(/:/g, "")}`;
	return (
		<svg
			className="sh-mark"
			viewBox={VIEW_BOX}
			width={size}
			height={(size * MARK_BOX.height) / MARK_BOX.width}
			fill="none"
			strokeLinecap="round"
			strokeLinejoin="round"
			aria-hidden="true"
		>
			<defs>
				<linearGradient
					id={gradient}
					gradientUnits="userSpaceOnUse"
					x1={MARK_BOX.x}
					y1={MARK_BOX.y}
					x2={MARK_BOX.x + MARK_BOX.width}
					y2={MARK_BOX.y + MARK_BOX.height}
				>
					<stop offset="0" style={{ stopColor: "var(--mark-a)" }} />
					<stop offset=".5" style={{ stopColor: "var(--mark-b)" }} />
					<stop offset="1" style={{ stopColor: "var(--mark-c)" }} />
				</linearGradient>
			</defs>
			<path stroke={`url(#${gradient})`} strokeWidth={MARK_STROKE} d={MARK_PATH} />
		</svg>
	);
}
