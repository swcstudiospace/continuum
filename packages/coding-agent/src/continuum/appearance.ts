/**
 * What `continuum.interface` changes about the input box and the status line:
 * Continuum's own look stands in for the defaults. A shape or preset the user
 * set themselves still wins.
 */
import type { Settings } from "../config/settings";
import type { StatusLinePreset } from "../config/status-line-schema";
import { cfgComposerShape, cfgStatusLinePreset } from "../modes/settings";
import { cfgContinuumInterface } from "./settings";

/** Id of Continuum's composer shape and status line preset. */
export const CONTINUUM_LOOK = "continuum";

export function composerShapeFor(settings: Settings): string {
	return cfgContinuumInterface.get(settings) && !cfgComposerShape.isConfigured(settings)
		? CONTINUUM_LOOK
		: cfgComposerShape.get(settings);
}

export function statusLinePresetFor(settings: Settings): StatusLinePreset {
	return cfgContinuumInterface.get(settings) && !cfgStatusLinePreset.isConfigured(settings)
		? CONTINUUM_LOOK
		: cfgStatusLinePreset.get(settings);
}
