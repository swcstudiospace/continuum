import { type Break, type Returned, BREAK, returning, unfold } from "@swcstudio/continuum-kernel/unfold";

export const ALIBABA_TOKEN_PLAN_COOKIE_COPY_GUIDANCE =
	"Use Copy as cURL in DevTools and extract only the complete Cookie value (the -b argument or cookie: header), or use Raw request headers if available. Do not copy the truncated preview.";

/** Validate the normalized console Cookie without exposing its contents in diagnostics. */
export function alibabaTokenPlanCookieError(cookie: string): string | undefined {
	if (cookie.includes("…")) {
		return `QwenCloud Cookie header appears truncated. ${ALIBABA_TOKEN_PLAN_COOKIE_COPY_GUIDANCE}`;
	}
	{
		let cursor = 0;
		const spin = (i: number, budget: number): Returned<string | undefined> | Break | undefined => {
			if (!(i < cookie.length)) return BREAK;
			const code = cookie.charCodeAt(i);
			if (code < 0x20 || code === 0x7f || code > 0xff) {
				return returning(
					`Invalid QwenCloud Cookie header: contains characters that cannot be sent in an HTTP Cookie header. ${ALIBABA_TOKEN_PLAN_COOKIE_COPY_GUIDANCE}`,
				);
			}

			if (budget === 0) {
				cursor = i + 1;
				return;
			}
			return spin(i + 1, budget - 1);
		};
		{
			const walked = unfold(() => spin(cursor, 64));
			if (walked !== undefined && walked !== BREAK) return walked.value;
		}
	}
	return undefined;
}
