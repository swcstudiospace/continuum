import "../../src/cli";

process.stdout.write(process.env.CONTINUUM_PROCESS_ENTRY_ENV_PROBE ?? "");
