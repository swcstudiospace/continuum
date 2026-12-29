#!/usr/bin/env bun
/* Builds the site and publishes dist/ to the repository's gh-pages branch,
   which GitHub Pages serves (`bun run deploy`). The branch holds only the
   latest build, so every deploy replaces it. */
import * as path from "node:path";
import { $ } from "bun";

const ROOT = path.resolve(import.meta.dir, "..");
const DIST = path.join(ROOT, "dist");
const REMOTE = "https://github.com/swcstudiospace/continuum.git";

await $`bun run build`.cwd(ROOT);
// Without it Pages runs Jekyll, which drops files starting with `_`.
await Bun.write(path.join(DIST, ".nojekyll"), "");
await $`git init -q -b gh-pages`.cwd(DIST);
await $`git add -A`.cwd(DIST);
await $`git commit -q -m "Deploy site"`.cwd(DIST);
await $`git push -f ${REMOTE} gh-pages`.cwd(DIST);
