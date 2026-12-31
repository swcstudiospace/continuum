import { type ConversationView, type SubmissionId } from '@earendil-works/pi-durable';
import { type SiClient } from './client.ts';
import { type ConversationMessage } from './messages.ts';
import type { DeliveredMessage, DeliveredMessageInput, DispatchReceipt, DispatchRequest, PendingCall } from './types.ts';
export type ConversationStatus = 'connecting' | 'idle' | 'sending' | 'running' | 'error';
/**
 * A message sent from this client that the transcript does not hold yet:
 * its request is in flight (`sending`), the instance admitted it but has
 * not placed it (`queued`), or the request was rejected (`failed`).
 */
export interface LocalUserMessage {
    type: 'local';
    id: string;
    message: DeliveredMessage;
    status: 'sending' | 'queued' | 'failed';
    submissionId?: SubmissionId;
    error?: Error;
}
/** A transcript message, or one of this client's sends the transcript does not hold yet. */
export type ConversationSnapshotMessage = ConversationMessage | LocalUserMessage;
export interface ConversationSnapshot {
    /**
     * Pi's view of the conversation: a window over its newest entries and its `pi.live`,
     * `pi.inbox`, `pi.agent`, and `pi.usage` documents. Absent while
     * connecting, and while the instance does not exist yet.
     */
    view: ConversationView | undefined;
    /**
     * The display messages ({@link conversationMessages}) of every entry this
     * store holds: the view's window, and the entries before it that it kept
     * as the window moved or loaded with `loadEarlier()`. This client's sends
     * the transcript does not hold yet follow them; a rejected send stays
     * here with status `failed`.
     */
    messages: ConversationSnapshotMessage[];
    /** The tool calls held until `answer()`: the view's `pi.live` `pending`. */
    pending: PendingCall[];
    /** Whether the conversation has entries before the oldest one held, which `loadEarlier()` loads. */
    hasEarlier: boolean;
    status: ConversationStatus;
    /** Why the view stream ended; cleared by the next send that reconnects. */
    error: Error | undefined;
}
/**
 * A live view of one agent instance's conversation: Pi's conversation view
 * as it changes, plus this client's own sends. It follows the view stream
 * while it has at least one subscriber. Methods are bound, so they can be
 * passed around on their own.
 */
export interface ConversationStore {
    /** Call `listener` after every change; returns the unsubscribe function. */
    subscribe(listener: () => void): () => void;
    /** The current state; the same object until the next change. */
    getSnapshot(): ConversationSnapshot;
    /** {@link SiClient.dispatch}, shown in `messages` at once as a local message. */
    send(request: DeliveredMessageInput | DispatchRequest): Promise<DispatchReceipt>;
    /** {@link SiClient.abort}. */
    abort(): Promise<{
        aborted: boolean;
    }>;
    /** {@link SiClient.answer}: the call leaves `pending` when the view shows it moved on. */
    answer: SiClient['answer'];
    /**
     * Load the page of entries before the oldest one held, through
     * {@link SiClient.entries}, and put its messages before the others.
     * Concurrent calls share one load. Resolves at once when there is
     * nothing earlier or no view yet.
     */
    loadEarlier(): Promise<void>;
    /** Stop following the view stream and drop every listener. */
    dispose(): void;
}
/** Follow one agent instance's conversation and send messages into it. */
export declare function createConversation(client: SiClient): ConversationStore;
