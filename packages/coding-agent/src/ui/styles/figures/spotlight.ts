/** The Spotlight notice (`text` role `continuum.tool.spotlight`) is native-only: the terminal draws nothing. */
import { defineRolePainter, EMPTY_BLOCK } from "@swcstudio/continuum-tui/term/paint";

defineRolePainter("text", "continuum.tool.spotlight", () => EMPTY_BLOCK);
