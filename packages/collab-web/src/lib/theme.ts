import { createThemeStore } from "@swcstudio/continuum-stats/client/theme-store";

/** Persistence key the collab theme preference used before the W6 rename. */
const LEGACY_THEME_KEY = "omp-collab-theme";

// The theme store shed its Omp-derived persistence key in the W6 UI
// redesign; a guest's stored preference migrates to the Continuum key
// on first load, so the rename costs no one their chosen theme.
try {
	if (globalThis.localStorage.getItem("continuum-collab-theme") === null) {
		const legacy = globalThis.localStorage.getItem(LEGACY_THEME_KEY);
		if (legacy !== null) globalThis.localStorage.setItem("continuum-collab-theme", legacy);
	}
} catch {
	// Storage unavailable (private mode, non-browser): the store follows the system.
}

/** The collab guest client's single theme store, persisted separately from the stats dashboard. */
export const collabTheme = createThemeStore("continuum-collab-theme");
