import { isBunTestRuntime } from "@swcstudio/continuum-utils/env";

process.stdout.write(JSON.stringify(isBunTestRuntime()));
