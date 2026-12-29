/** The `/omfg` sheet's terminal look: the shared titled sheet (see `./btw`). */
import { defineRolePainter } from "@swcstudio/continuum-tui/term/paint";
import { paintSheet } from "./btw";

defineRolePainter("col", "continuum.overlay.omfg", paintSheet);
