// stub-gpt2 — a deterministic GPT-2-class SIMULATOR behind an
// OpenAI-compatible HTTP surface, for the Mission Unpromptable W2 spike.
//
// It is NOT a real model: no weights, no network calls, no inference. It
// follows a fixed script keyed to the conversation it is handed:
//   - read the latest user transmission, extract its integers, and answer
//     with a verify_mission tool call submitting their sum;
//   - once a tool result is present in the history, answer with the same
//     sum as the final message text.
// The engine's openai provider speaks streamed Chat Completions (SSE), so
// this server answers in that shape, including a usage block.
//
// Token counts are SYNTHETIC: the deterministic rule ceil(chars/4) per
// message, plus a fixed 8-token tool-call envelope. The accounting path
// (per-request ledger -> transmission log -> summary) is real; the
// numbers are the stub's own, and every artefact labels them synthetic.
import { randomUUID } from 'node:crypto';
import { appendFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';

export const STUB_MODEL = 'stub-gpt2';
export const STUB_MODEL_REF = 'openai/stub-gpt2';
export const STUB_KIND =
	'stub — deterministic GPT-2-class simulator, NOT a real model';

const countTokens = (text) =>
	text ? Math.max(1, Math.ceil(String(text).length / 4)) : 0;

function messageText(message) {
	if (!message) return '';
	let text = '';
	const content = message.content;
	if (typeof content === 'string') text += content;
	else if (Array.isArray(content)) {
		for (const part of content) {
			if (typeof part?.text === 'string') text += part.text;
		}
	}
	if (Array.isArray(message.tool_calls)) {
		for (const call of message.tool_calls) {
			if (typeof call?.function?.arguments === 'string')
				text += call.function.arguments;
		}
	}
	return text;
}

export function createStubServer({ ledgerFile, key } = {}) {
	const totals = { requests: 0, tokensIn: 0, tokensOut: 0 };

	function plan(body) {
		const messages = Array.isArray(body.messages) ? body.messages : [];
		const lastUserIndex = messages.map((m) => m?.role).lastIndexOf('user');
		// No user transmission, or a transmission with no figures, is a
		// harness misconfiguration for this stub's script: fail loudly
		// (the handler turns this into a 500) instead of silently
		// submitting a fabricated '0' verdict attempt (F-8, F-9).
		if (lastUserIndex < 0) {
			throw new Error('stub-gpt2: no user transmission in the request');
		}
		const lastUser = messages[lastUserIndex];
		const transmission = messageText(lastUser);
		const numbers = (transmission.match(/-?\d+/g) ?? []).map(Number);
		if (numbers.length === 0) {
			throw new Error(
				'stub-gpt2: no integers in the transmission — nothing to verify',
			);
		}
		const answer = String(numbers.reduce((a, b) => a + b, 0));
		// A tool result completes only the turn it belongs to — one that
		// arrives after the last user message (F-1). An earlier turn's
		// verdict never completes a later turn.
		const hasToolResult = messages
			.slice(lastUserIndex + 1)
			.some((m) => m?.role === 'tool');
		const offersVerifier = (Array.isArray(body.tools) ? body.tools : []).some(
			(t) => t?.function?.name === 'verify_mission',
		);
		const promptTokens = messages.reduce(
			(sum, m) => sum + countTokens(messageText(m)),
			0,
		);
		if (hasToolResult || !offersVerifier) {
			return {
				mode: 'final',
				answer,
				promptTokens,
				completionTokens: countTokens(answer),
			};
		}
		return {
			mode: 'tool-call',
			answer,
			promptTokens,
			completionTokens: countTokens(answer) + 8,
		};
	}

	function record(entry) {
		// Ledger first, counters second (F-22): a failed ledger append
		// throws before the totals move, so the two never diverge.
		if (ledgerFile) {
			appendFileSync(
				ledgerFile,
				JSON.stringify({ ts: new Date().toISOString(), ...entry }) + '\n',
			);
		}
		totals.requests += 1;
		totals.tokensIn += entry.promptTokens;
		totals.tokensOut += entry.completionTokens;
	}

	function sse(res, body) {
		const p = plan(body);
		record(p);
		const base = {
			id: `chatcmpl-stub-${totals.requests}`,
			object: 'chat.completion.chunk',
			created: Math.floor(Date.now() / 1000),
			model: STUB_MODEL,
		};
		const usage = {
			prompt_tokens: p.promptTokens,
			completion_tokens: p.completionTokens,
			total_tokens: p.promptTokens + p.completionTokens,
		};
		let first;
		let finish;
		if (p.mode === 'tool-call') {
			first = {
				...base,
				choices: [
					{
						index: 0,
						delta: {
							role: 'assistant',
							tool_calls: [
								{
									index: 0,
									id: 'call_stub_1',
									type: 'function',
									function: {
										name: 'verify_mission',
										arguments: JSON.stringify({ answer: p.answer }),
									},
								},
							],
						},
						finish_reason: null,
					},
				],
			};
			finish = 'tool_calls';
		} else {
			first = {
				...base,
				choices: [
					{
						index: 0,
						delta: { role: 'assistant', content: p.answer },
						finish_reason: null,
					},
				],
			};
			finish = 'stop';
		}
		const last = {
			...base,
			choices: [{ index: 0, delta: {}, finish_reason: finish }],
			usage,
		};
		res.writeHead(200, {
			'content-type': 'text/event-stream',
			'cache-control': 'no-cache',
			connection: 'keep-alive',
		});
		res.write(`data: ${JSON.stringify(first)}\n\n`);
		res.write(`data: ${JSON.stringify(last)}\n\n`);
		res.write('data: [DONE]\n\n');
		res.end();
	}

	function jsonCompletion(res, body) {
		const p = plan(body);
		record(p);
		const message =
			p.mode === 'tool-call'
				? {
						role: 'assistant',
						content: null,
						tool_calls: [
							{
								id: 'call_stub_1',
								type: 'function',
								function: {
									name: 'verify_mission',
									arguments: JSON.stringify({ answer: p.answer }),
								},
							},
						],
					}
				: { role: 'assistant', content: p.answer };
		res.writeHead(200, { 'content-type': 'application/json' });
		res.end(
			JSON.stringify({
				id: `chatcmpl-stub-${totals.requests}`,
				object: 'chat.completion',
				created: Math.floor(Date.now() / 1000),
				model: STUB_MODEL,
				choices: [
					{
						index: 0,
						message,
						finish_reason: p.mode === 'tool-call' ? 'tool_calls' : 'stop',
					},
				],
				usage: {
					prompt_tokens: p.promptTokens,
					completion_tokens: p.completionTokens,
					total_tokens: p.promptTokens + p.completionTokens,
				},
			}),
		);
	}

	// The stub's counters are the session's token accounting, so the
	// completion and totals surfaces require the session's bearer key
	// (F-13): the SessionAdapter generates a fresh random key per
	// session (F-21/F-26), passes it in here, and the engine presents
	// it as the Authorization header (OPENAI_API_KEY). There is no
	// published fallback (F-37/F-41): standalone mode either takes
	// MIP_STUB_KEY from the environment or generates an unpublished
	// random key for the life of the process.
	const expectedKey = key ?? process.env.MIP_STUB_KEY ?? randomUUID();
	const authed = (req) =>
		req.headers.authorization === `Bearer ${expectedKey}`;

	const server = createServer((req, res) => {
		if (req.method === 'GET' && req.url === '/healthz') {
			res.writeHead(200, { 'content-type': 'text/plain' });
			res.end('ok');
			return;
		}
		if (req.method === 'GET' && req.url === '/totals') {
			if (!authed(req)) {
				res.writeHead(401, { 'content-type': 'application/json' });
				res.end(JSON.stringify({ error: { message: 'unauthorized' } }));
				return;
			}
			res.writeHead(200, { 'content-type': 'application/json' });
			res.end(JSON.stringify(totals));
			return;
		}
		if (req.method === 'POST' && req.url.endsWith('/chat/completions')) {
			if (!authed(req)) {
				res.writeHead(401, { 'content-type': 'application/json' });
				res.end(JSON.stringify({ error: { message: 'unauthorized' } }));
				return;
			}
			// Body size is capped (F-5): an oversized POST is refused
			// with 413 instead of being buffered without limit.
			const MAX_BODY_BYTES = 1_048_576;
			// Accumulate Buffers and decode once (F-38): decoding per
			// chunk corrupts multi-byte UTF-8 sequences split across
			// TCP chunks.
			const chunks = [];
			let size = 0;
			let refused = false;
			req.on('data', (chunk) => {
				if (refused) return;
				size += chunk.length;
				if (size > MAX_BODY_BYTES) {
					refused = true;
					res.writeHead(413, { 'content-type': 'application/json' });
					// Destroy only after the 413 body has flushed, so the
					// client sees the response, not a reset (F-10).
					res.end(
						JSON.stringify({ error: { message: 'body too large' } }),
						() => req.destroy(),
					);
					return;
				}
				chunks.push(chunk);
			});
			req.on('end', () => {
				if (refused) return;
				const raw = Buffer.concat(chunks).toString('utf8');
				let body;
				try {
					body = JSON.parse(raw);
				} catch {
					res.writeHead(400, { 'content-type': 'application/json' });
					res.end(JSON.stringify({ error: { message: 'bad json' } }));
					return;
				}
				// Shape validation (F-2): valid JSON can still be an
				// unusable body — reject it, never throw on it.
				if (
					body === null ||
					typeof body !== 'object' ||
					!Array.isArray(body.messages)
				) {
					res.writeHead(400, { 'content-type': 'application/json' });
					res.end(
						JSON.stringify({
							error: { message: 'body must be an object with a messages array' },
						}),
					);
					return;
				}
				try {
					if (body.stream) sse(res, body);
					else jsonCompletion(res, body);
				} catch (err) {
					res.writeHead(500, { 'content-type': 'application/json' });
					res.end(
						JSON.stringify({
							error: { message: `stub failure: ${err?.message ?? err}` },
						}),
					);
				}
			});
			return;
		}
		res.writeHead(404, { 'content-type': 'application/json' });
		res.end(JSON.stringify({ error: { message: 'not found' } }));
	});

	return { server, totals };
}

if (
	process.argv[1] &&
	import.meta.url === pathToFileURL(process.argv[1]).href
) {
	const port = Number(process.env.MIP_STUB_PORT ?? 0);
	const { server } = createStubServer({
		ledgerFile: process.env.MIP_STUB_LEDGER,
	});
	server.listen(port, '127.0.0.1', () => {
		console.log(
			JSON.stringify({ stub: STUB_MODEL, port: server.address().port }),
		);
	});
}
