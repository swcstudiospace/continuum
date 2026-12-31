/**
 * The Continuum Harness service entrypoint for the Cosmo Nomad estate.
 *
 * Startup resolves the data-plane config, connects the flow, ensures the
 * ledger, data-mesh and event-currents tables and the Harness stream, probes
 * the four boot connections once, then starts the HTTP service built by
 * `createHarnessService`. `/ready` probes the live Cosmo host connector on
 * every request; nothing is probed at boot. SIGTERM/SIGINT stop the server
 * and drain the flow.
 *
 * Not re-exported from `index.ts`: importing this module starts the service.
 */
import { BootConnections, bootConnectionsConfig } from "./boot-connections";
import { cosmoTransportConfig, liveHostProbe } from "./cosmo-core/transport";
import { DataMesh } from "./data-mesh";
import { dataPlaneConfig } from "./data-plane";
import { EventCurrents } from "./event-currents";
import { Flow } from "./flow";
import { Ledger } from "./ledger";
import { createHarnessService } from "./service";

async function main(): Promise<void> {
	const config = dataPlaneConfig();
	const ledger = new Ledger(config);
	const flow = await Flow.connect(config);
	try {
		const dataMesh = new DataMesh(ledger);
		const eventCurrents = new EventCurrents(ledger);
		await ledger.ensureTables();
		await dataMesh.ensureTables();
		await eventCurrents.ensureTables();
		await flow.ensureStream();
		const boot = new BootConnections(bootConnectionsConfig());
		await boot.boot();
		const cosmoHost = liveHostProbe(cosmoTransportConfig());
		const service = createHarnessService({ ledger, flow, boot, cosmoHost });
		const hostname = process.env.HARNESS_SERVICE_HOST ?? "127.0.0.1";
		const port = Number.parseInt(process.env.HARNESS_SERVICE_PORT ?? "0", 10);
		const server = Bun.serve({
			hostname,
			port,
			fetch: request => service.fetch(request),
		});
		let stopping = false;
		const stop = (): void => {
			if (stopping) return;
			stopping = true;
			server.stop();
			void flow.close().then(
				() => process.exit(0),
				() => process.exit(0),
			);
		};
		process.once("SIGTERM", stop);
		process.once("SIGINT", stop);
		console.log(`continuum-harness: listening on http://${hostname}:${server.port}`);
	} catch (error) {
		await flow.close().catch(() => undefined);
		throw error;
	}
}

await main();
