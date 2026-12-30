/**
 * The Harness flow: a NATS JetStream binding on Cosmo's frozen-baseline
 * pattern (`CosmoHost.Continuum.Flow`, Cosmo `14fe4039`), adapted to the
 * Harness-owned stream `CONTINUUM_HARNESS` over `harness.continuum.>`.
 *
 * JetStream is pub/sub flow only — never a synchronous row store.
 * Following the flow taxonomy: a ledger transition is published only
 * after its ledger commit (publish-after-commit), a publish that is
 * not acked fails loudly to the caller, and consumers dedupe on the
 * message id. The plane token is read from its file at connect time
 * and never logged or returned.
 */
import * as fs from "node:fs";
import {
	AckPolicy,
	connect,
	StringCodec,
	type JetStreamClient,
	type JetStreamManager,
	type NatsConnection,
} from "nats";
import {
	DataPlaneError,
	HARNESS_STREAM,
	HARNESS_SUBJECT_PREFIX,
	HARNESS_SUBJECTS,
	type DataPlaneConfig,
} from "./data-plane";

const codec = StringCodec();

/** Whether `subject` sits inside the Harness subject space. */
export function isHarnessSubject(subject: string): boolean {
	return subject === HARNESS_SUBJECT_PREFIX || subject.startsWith(`${HARNESS_SUBJECT_PREFIX}.`);
}

export interface FlowMessage {
	readonly subject: string;
	readonly seq: number;
	readonly data: unknown;
	ack(): Promise<void>;
}

/** Whether an error from adding a consumer is the idempotent duplicate-consumer case. */
function isDuplicateConsumerError(error: unknown): boolean {
	if (!(error instanceof Error)) return false;
	const message = error.message;
	return (
		/consumer.*already exists/i.test(message) ||
		/consumer.*already in use/i.test(message) ||
		/already exists.*consumer/i.test(message) ||
		/duplicate consumer/i.test(message) ||
		/^\s*already exists\s*$/i.test(message)
	);
}

export class Flow {
	readonly config: DataPlaneConfig;
	readonly #connection: NatsConnection;
	readonly jetstream: JetStreamClient;
	readonly #manager: JetStreamManager;

	private constructor(config: DataPlaneConfig, connection: NatsConnection, manager: JetStreamManager) {
		this.config = config;
		this.#connection = connection;
		this.jetstream = connection.jetstream();
		this.#manager = manager;
	}

	/** Connect to the plane, reading the token from its file at connect time. */
	static async connect(config: DataPlaneConfig): Promise<Flow> {
		let token: string;
		try {
			token = fs.readFileSync(config.natsTokenPath, "utf8").trim();
		} catch {
			throw new DataPlaneError("token_read_failed", `cannot read the NATS token file at ${config.natsTokenPath}`);
		}
		const connection = await connect({ servers: config.natsUrl, token });
		const manager = await connection.jetstreamManager();
		return new Flow(config, connection, manager);
	}

	async close(): Promise<void> {
		await this.#connection.drain();
	}

	/** Create the Harness stream if absent (idempotent on an identical definition). */
	async ensureStream(): Promise<void> {
		const definition = { name: HARNESS_STREAM, subjects: [HARNESS_SUBJECTS] };
		try {
			await this.#manager.streams.add(definition);
		} catch (error) {
			const info = await this.#manager.streams.info(HARNESS_STREAM).catch(() => undefined);
			if (!info) throw error;
			const subjects = info.config.subjects ?? [];
			if (subjects.length !== 1 || subjects[0] !== HARNESS_SUBJECTS) {
				throw new DataPlaneError("stream_conflict", `stream ${HARNESS_STREAM} exists with different subjects`);
			}
		}
	}

	/** Stream state: message count and the subject space it carries. */
	async streamInfo(): Promise<{ readonly messages: number; readonly subjects: readonly string[] }> {
		const info = await this.#manager.streams.info(HARNESS_STREAM);
		return { messages: info.state.messages, subjects: info.config.subjects ?? [] };
	}

	/**
	 * Publish one event to a subject in the Harness space and wait for
	 * the JetStream ack. `msgId` is sent as the JetStream message id,
	 * so a repeat inside the duplicate window is dropped by the plane.
	 * Returns the stream sequence the plane assigned.
	 */
	async publish(subject: string, payload: unknown, msgId?: string): Promise<number> {
		if (!isHarnessSubject(subject)) {
			throw new DataPlaneError("subject_outside_namespace", subject);
		}
		const ack = await this.jetstream.publish(subject, codec.encode(JSON.stringify(payload)), {
			msgID: msgId,
		});
		return ack.seq;
	}

	/**
	 * Consume up to `maxMessages` messages for `durable` on `subject`,
	 * in stream order. The caller acks each message (via its `ack()`)
	 * once the message is durably recorded — the checkpoint discipline
	 * lives in the event-currents registry, not in consumer state.
	 */
	async consume(durable: string, subject: string, maxMessages: number): Promise<FlowMessage[]> {
		if (!isHarnessSubject(subject)) {
			throw new DataPlaneError("subject_outside_namespace", subject);
		}
		try {
			await this.#manager.consumers.add(HARNESS_STREAM, {
				durable_name: durable,
				filter_subject: subject,
				ack_policy: AckPolicy.Explicit,
			});
		} catch (error) {
			if (!isDuplicateConsumerError(error)) throw error;
		}
		const consumer = await this.jetstream.consumers.get(HARNESS_STREAM, durable);
		const fetched = await consumer.fetch({ max_messages: maxMessages, expires: 5_000 });
		const iterator = fetched[Symbol.asyncIterator]();
		const take = async (taken: FlowMessage[]): Promise<FlowMessage[]> => {
			if (taken.length >= maxMessages) return taken;
			const next = await iterator.next();
			if (next.done === true) return taken;
			const message = next.value;
			return take([
				...taken,
				{
					subject: message.subject,
					seq: message.seq,
					data: JSON.parse(codec.decode(message.data)) as unknown,
					ack: async () => {
						message.ack();
					},
				},
			]);
		};
		return take([]);
	}
}
