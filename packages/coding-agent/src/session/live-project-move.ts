import { agentPauseGate } from "@swcstudio/continuum-agent-core";
import { getProjectDir, logger, setProjectDir } from "@swcstudio/continuum-utils";
import { localAgentSessions } from "../thread/session-directory";
import type { Settings } from "../config/settings";
import { AgentRegistry } from "../registry/agent-registry";
import type { AgentSession } from "./agent-session";
import type { ArtifactManagerApi } from "./artifacts";
import { rescopeSessionToCwd } from "./cwd-rescope";
import { type MoveControl, remapMovePath } from "./move-control";
import { SessionManager } from "./session-manager";
import { each, eachAsync } from "@swcstudio/continuum-kernel/unfold";

type MovableArtifacts = Required<Pick<ArtifactManagerApi, "projectMoveWriter" | "adoptProjectPaths">>;

interface FrozenRealm {
	token: string;
	projectDir: string;
	releasePause: () => void;
	journals: Set<SessionManager>;
	artifacts: Set<MovableArtifacts>;
	sessions: Set<AgentSession>;
	settings: Set<Settings>;
	/** Resources already rebound by a (possibly only partially successful) moved delivery. */
	rebound: Set<object>;
	rescoped: Set<AgentSession>;
	committed: boolean;
	adopted: boolean;
}

let realm: FrozenRealm | undefined;
let controlTail = Promise.resolve();

/** Control notifications are ordered, independent of chat, and acknowledged only after the operation settles. */
export function applyMoveControl(control: MoveControl): Promise<void> {
	const result = controlTail.then(() => apply(control));
	controlTail = result.catch(() => {});
	return result;
}

async function apply(control: MoveControl): Promise<void> {
	if (realm && realm.token !== control.token) throw new Error("This runtime is still frozen for a different move");
	if (control.phase === "freeze") {
		if (realm?.committed) throw new Error("Cannot add writers to a committed move");
		const journals = new Set(SessionManager.projectMoveManagers(new Set(control.ids)));
		const files = new Set(Array.from(journals, journal => journal.getSessionFile()));
		const roots = new Set(Array.from(journals, journal => journal.getArtifactsDir()));
		const sessions: AgentSession[] = [];
		each(localAgentSessions(), session => {
			const journal = session.sessionManager;
			if (session.isDisposed) {
				if (journals.has(journal)) throw new Error(`Cannot freeze session ${session.sessionId} during disposal`);
				return;
			}
			const parent = journal.getHeader()?.parentSession;
			const root = journal.getArtifactsDir();
			if (journals.has(journal) || (parent && files.has(parent)) || (root && roots.has(root))) {
				journals.add(journal);
				sessions.push(session);
			}
		});

		const transaction = (realm ??= {
			token: control.token,
			projectDir: getProjectDir(),
			releasePause: agentPauseGate.hold(),
			journals: new Set(),
			artifacts: new Set(),
			sessions: new Set(),
			settings: new Set(),
			rebound: new Set(),
			rescoped: new Set(),
			committed: false,
			adopted: false,
		});
		each(sessions, session => {
			if (transaction.sessions.has(session)) return;
			session.holdProjectMoveInput();
			transaction.sessions.add(session);
		});
		// Check each runtime after all loops have been told to park. No descriptor is taken away
		// from a tool or provider still finishing its current call.
		const cancel = new AbortController();
		const signal = AbortSignal.any([cancel.signal, AbortSignal.timeout(20_000)]);
		try {
			await Promise.all(sessions.map(session => session.awaitProjectMoveSafePoint(signal)));
		} finally {
			cancel.abort();
		}
		await eachAsync(sessions, async session => {
			if (transaction.settings.has(session.settings)) return;
			await session.settings.freezeProjectWrites();
			transaction.settings.add(session.settings);
		});
		await eachAsync(journals, async journal => {
			if (transaction.journals.has(journal)) return;
			const artifacts = journal.getArtifactManager();
			if (!artifacts.projectMoveWriter || !artifacts.adoptProjectPaths) {
				throw new Error(`Session ${journal.getSessionId()} has an uncooperative artifact writer`);
			}
			const movable = artifacts as MovableArtifacts;
			if (!transaction.artifacts.has(movable)) {
				movable.projectMoveWriter.freeze();
				transaction.artifacts.add(movable);
			}
			await journal.freezeProjectJournal();
			transaction.journals.add(journal);
		});
		return;
	}

	if (!realm) {
		if (control.phase === "thaw") return; // Freeze was refused before any hold was acquired.
		throw new Error("Cannot adopt moved paths without frozen writers");
	}
	if (control.phase === "moved") {
		if (realm.adopted) return;
		realm.committed = true;
		// Validate all persisted journals before changing a single manager's expectation or reopening anything.
		each(realm.journals, journal => {
			journal.verifyProjectJournal(realm!.rebound.has(journal) ? [] : control.paths);
		});
		each(realm.artifacts, artifacts => {
			if (realm!.rebound.has(artifacts)) return;
			artifacts.adoptProjectPaths(control.paths);
			realm!.rebound.add(artifacts);
		});
		each(realm.journals, journal => {
			if (realm!.rebound.has(journal)) return;
			journal.adoptProjectJournal(control.paths);
			realm!.rebound.add(journal);
		});
		AgentRegistry.global().adoptProjectPaths(control.token, control.paths);
		const project = remapMovePath(realm.projectDir, control.paths);
		if (project !== realm.projectDir) setProjectDir(project);
		await eachAsync(realm.sessions, async session => {
			if (realm!.rescoped.has(session)) return;
			if (!realm!.rebound.has(session)) {
				session.adoptProjectReferences(control.paths);
				realm!.rebound.add(session);
			}
			const cwd = session.sessionManager.getCwd();
			const warning = await rescopeSessionToCwd(session, session.settings, cwd);
			if (warning) logger.warn(warning, { cwd, session: session.sessionId });
			realm!.rescoped.add(session);
		});
		realm.adopted = true;
		return;
	}

	if (realm.committed && !realm.adopted) throw new Error("Committed paths were not adopted; writers remain frozen");
	each(realm.journals, journal => {
		journal.verifyProjectJournal([], !realm!.committed);
	});
	each(realm.journals, journal => {
		journal.thawProjectJournal();
	});
	each(realm.artifacts, artifacts => {
		artifacts.projectMoveWriter.thaw();
	});
	each(realm.settings, settings => {
		settings.thawProjectWrites();
	});
	each(realm.sessions, session => {
		session.releaseProjectMoveInput();
	});
	realm.releasePause();
	realm = undefined;
}
