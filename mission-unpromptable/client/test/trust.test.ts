// Origin: mission-unpromptable client (W4) — trust-gate tests.
// Run: pnpm test (tsx). isTrustedInstanceUrl is the Play screen's
// security gate; these cases pin every class its comment enumerates,
// so a refactor back to string matching cannot silently reintroduce
// the cross-origin bypass the gate exists to prevent.

import assert from 'node:assert/strict';
import { isTrustedInstanceUrl } from '../src/useFlueAgent.ts';

const MOUNT = '/api/agents/MissionAgent/mip-1';

function withLocation(href: string | undefined, run: () => void) {
	const original = (globalThis as { location?: unknown }).location;
	if (href === undefined) {
		delete (globalThis as { location?: unknown }).location;
	} else {
		(globalThis as { location?: unknown }).location = { href } as Location;
	}
	try {
		run();
	} finally {
		if (original === undefined) {
			delete (globalThis as { location?: unknown }).location;
		} else {
			(globalThis as { location?: unknown }).location = original;
		}
	}
}

withLocation('https://shell.example/app', () => {
	// Same-origin forms: trusted.
	assert.equal(isTrustedInstanceUrl(MOUNT), true, 'root-relative mount');
	assert.equal(isTrustedInstanceUrl(`https://shell.example${MOUNT}`), true, 'absolute same-origin');
	// Foreign hosts and parser tricks: refused.
	assert.equal(isTrustedInstanceUrl(`https://evil.example${MOUNT}`), false, 'foreign host');
	assert.equal(isTrustedInstanceUrl(`//evil.example${MOUNT}`), false, 'protocol-relative');
	assert.equal(isTrustedInstanceUrl(`\\\\evil.example${MOUNT}`), false, 'backslash protocol-relative');
	assert.equal(isTrustedInstanceUrl(` //evil.example${MOUNT}`), false, 'space-prefixed protocol-relative');
	assert.equal(isTrustedInstanceUrl(`\thttps://evil.example${MOUNT}`), false, 'control-prefixed absolute');
	// Loopback is not special-cased from a public shell.
	assert.equal(isTrustedInstanceUrl(`http://127.0.0.1:4100${MOUNT}`), false, 'loopback from public shell');
	assert.equal(isTrustedInstanceUrl(`http://localhost:4100${MOUNT}`), false, 'localhost from public shell');
	// Non-http(s) schemes: refused.
	assert.equal(isTrustedInstanceUrl('javascript:alert(1)'), false, 'javascript scheme');
	assert.equal(isTrustedInstanceUrl(`ftp://shell.example${MOUNT}`), false, 'ftp scheme');
	// Path must be an agent mount.
	assert.equal(isTrustedInstanceUrl('/api/agents/MissionAgent'), false, 'missing instance id');
	assert.equal(isTrustedInstanceUrl('/other/service'), false, 'non-agent path');
	assert.equal(isTrustedInstanceUrl('/'), false, 'root path');
	// Query and fragment would swallow the SDK's appended subpaths.
	assert.equal(isTrustedInstanceUrl(`${MOUNT}?token=abc`), false, 'query refused');
	assert.equal(isTrustedInstanceUrl(`${MOUNT}#frag`), false, 'fragment refused');
});

withLocation('http://127.0.0.1:5173/app', () => {
	// Same-origin means same port too: a loopback shell follows its own
	// origin's instance, and relative mounts resolve onto it.
	assert.equal(isTrustedInstanceUrl(`http://127.0.0.1:5173${MOUNT}`), true, 'same loopback origin');
	assert.equal(isTrustedInstanceUrl(MOUNT), true, 'relative from loopback shell');
	// A different loopback port is a different origin: refused, so a
	// link cannot reach a dev instance on another local port either.
	assert.equal(isTrustedInstanceUrl(`http://127.0.0.1:4100${MOUNT}`), false, 'other loopback port refused');
	assert.equal(isTrustedInstanceUrl(`https://evil.example${MOUNT}`), false, 'foreign from loopback shell');
});

withLocation(undefined, () => {
	// No location global (Lynx): the host supplies the instance through
	// its scoped link — absolute agent-mount URLs and root-relative
	// mounts are trusted as given.
	assert.equal(isTrustedInstanceUrl(`https://engine.example${MOUNT}`), true, 'absolute mount, no base');
	assert.equal(isTrustedInstanceUrl(MOUNT), true, 'root-relative mount, no base');
	assert.equal(isTrustedInstanceUrl('/other/service'), false, 'non-agent path, no base');
	assert.equal(isTrustedInstanceUrl('api/agents/MissionAgent/mip-1'), false, 'bare relative, no base');
	assert.equal(isTrustedInstanceUrl(`${MOUNT}?token=abc`), false, 'query refused, no base');
});

console.log('trust.test: all assertions passed');
