/** The graph actor: it supervises one phase actor per live node. */
import { type Actor, createActor, type DoneActorEvent, setup, spawnChild, stopChild } from "xstate";
import { phaseMachine } from "../machine";

const graphMachine = setup({
	types: { events: {} as { readonly type: "OPEN"; readonly id: string } | DoneActorEvent },
	actors: { node: phaseMachine },
}).createMachine({
	id: "graph",
	on: {
		OPEN: { actions: spawnChild("node", { id: ({ event }) => (event as { id: string }).id }) },
		// A landed node is terminal, so the graph lets its actor go.
		"xstate.done.actor.*": { actions: stopChild(({ event }) => (event as DoneActorEvent).actorId) },
	},
});

export type NodeActor = Actor<typeof phaseMachine>;

export type GraphActor = Actor<typeof graphMachine>;

export function createGraphActor(): GraphActor {
	return createActor(graphMachine).start();
}

/** Starts a proposed node under the graph's supervision. */
export function openNodeActor(graph: GraphActor, id: string): NodeActor {
	graph.send({ type: "OPEN", id });
	return graph.getSnapshot().children[id] as NodeActor;
}
