import { runNativeHost } from "@swcstudio/continuum-coding-agent/tools/browser/relay/native-host";

await runNativeHost(Number(process.argv[2]));
