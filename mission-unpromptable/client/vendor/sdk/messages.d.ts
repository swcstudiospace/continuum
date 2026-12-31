/**
 * Projects one conversation's Pi view into display messages: the active
 * transcript in entry order, Superintelligence's delivered messages and data parts among
 * Pi's own entries, the streaming assistant partial, and each tool call with
 * its live progress.
 */
import type { AssistantMessage, ToolResultMessage, UserMessage } from '@earendil-works/pi-ai';
import type { CompactionReason, ConversationView } from '@earendil-works/pi-durable';
import type { DeliveredMessage } from './types.ts';
/** One model-issued tool call: its arguments, live progress, and result. */
export interface ToolCallState {
    callId: string;
    name: string;
    args: Record<string, unknown>;
    /** Pi's tool slot status: `sleeping` or `waiting` while the call is parked; `done` once it has a result or its round ended. */
    status: 'pending' | 'running' | 'sleeping' | 'waiting' | 'done';
    /** Output the running tool published so far. */
    output?: string;
    /** The running tool's last `details()` value; its `data` holds the `useDataWriter` parts the call wrote. */
    details?: unknown;
    /** The tool result; absent while running, or when the tool task faulted or was aborted. */
    result?: ToolResultMessage;
}
/** A delivered message or signal (a `si.message` entry, shown once the agent receives it). */
export interface UserConversationMessage {
    type: 'user';
    id: string;
    entryId: number;
    message: DeliveredMessage;
    /** The request id it shares with the input submission the agent answers. */
    requestId: string;
}
/**
 * An assistant message: committed, or the in-flight partial while
 * `streaming`. A failed or stopped response shows here as Pi recorded it:
 * `message.stopReason` is `'error'` or `'aborted'`, with `errorMessage`.
 */
export interface AssistantConversationMessage {
    type: 'assistant';
    /** Stays the same from the first streamed partial through the committed message. */
    id: string;
    /** Absent while streaming. */
    entryId?: number;
    message: AssistantMessage;
    /** The message's tool calls, in content order. */
    tools: ToolCallState[];
    streaming: boolean;
    /**
     * Response metadata (`useResponseStart` and `useResponseFinish`), set on
     * an answer: the committed message that directly follows its
     * `si.response` entry.
     */
    metadata?: Record<string, unknown>;
}
/**
 * One `useDataWriter` part of a run, holding its latest value. The first
 * write to a name in a run places the part; later writes in the same run,
 * including those of a `useAgentFinish` continuation and of a message
 * steered into the run, update it in place. A tool call's writes arrive as
 * its `details.data`: on its running slot while it runs, and on its result.
 */
export interface DataConversationMessage {
    type: 'data';
    id: string;
    /**
     * The entry that placed the part: the `si.message` whose admission
     * wrote it, the `si.response` entry whose yield wrote it, or the
     * assistant message whose tool call wrote it.
     */
    entryId: number;
    name: string;
    data: unknown;
}
/**
 * A user message Pi placed itself (a `pi.user` entry), such as the signals a
 * `useAgentFinish` continuation appends.
 */
export interface PiUserConversationMessage {
    type: 'pi.user';
    id: string;
    entryId: number;
    message: UserMessage;
}
/**
 * A compaction summary (a `pi.compaction` entry), where it was written:
 * the model reads it in place of the entries before it.
 */
export interface CompactionConversationMessage {
    type: 'pi.compaction';
    id: string;
    entryId: number;
    /** The summary, as the model reads it. */
    message: UserMessage;
    reason: CompactionReason;
}
/**
 * A reset (a `pi.reset` entry), where it was written: the model reads
 * nothing before it but the handoff text, when a handoff wrote it.
 */
export interface ResetConversationMessage {
    type: 'pi.reset';
    id: string;
    entryId: number;
    /** The handoff text; absent for a plain reset. */
    message?: UserMessage;
}
export type ConversationMessage = UserConversationMessage | PiUserConversationMessage | AssistantConversationMessage | DataConversationMessage | CompactionConversationMessage | ResetConversationMessage;
/**
 * The display messages of a conversation view: the entries of its window
 * in order, head markers (compaction summaries and resets) where they were
 * written, then the in-flight assistant partial from `pi.live`. The same
 * view always projects to the same messages, ids included.
 */
export declare function conversationMessages(view: ConversationView): ConversationMessage[];
