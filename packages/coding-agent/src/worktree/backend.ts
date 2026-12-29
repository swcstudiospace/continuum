/** Identity and provenance of a recorded ovnfs session checkout. */
export interface OvnfsCheckout {
	command: string;
	checkout: string;
	created: string;
}

/** A checkout's location and the original working directory it was forked from. */
export interface WorktreeLocation {
	root: string;
	source: string;
	/** The daemon is unavailable; a missing mount does not mean the checkout was removed. */
	offline?: boolean;
	/** A removed checkout still has a session bucket, but no longer owns its path. */
	removed?: boolean;
}
