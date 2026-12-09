import { z } from 'zod';
import { VoiceId } from './voice-picks.js';

/** The longest prompt a test call takes, in characters. */
export const TEST_CALL_PROMPT_MAX = 60_000;
export const TEST_CALL_NOTES_MAX = 5_000;
/** How many calls one list request returns. */
export const TEST_CALLS_PAGE = 50;
/** How many test calls one person may start in 24 hours (each one costs Retell minutes). */
export const TEST_CALLS_PER_DAY = 60;

export const BrowserCallStatus = z.enum(['created', 'started', 'ended', 'failed']);
export type BrowserCallStatus = z.infer<typeof BrowserCallStatus>;

export const BrowserCallTurn = z.object({ role: z.enum(['agent', 'user']), content: z.string() });
export type BrowserCallTurn = z.infer<typeof BrowserCallTurn>;

/** GET /api/test-calls/setup: whether calls can run here, and the live agent's own prompt to start from. */
export const BrowserCallSetupResponse = z.object({
  ready: z.boolean(),
  /** Why calls cannot run (in plain words), when `ready` is false. */
  problem: z.string().nullable(),
  livePrompt: z.string().nullable(),
});
export type BrowserCallSetupResponse = z.infer<typeof BrowserCallSetupResponse>;

/** POST /api/test-calls: `voiceId` null = the agent's own live voice. */
export const BrowserCallCreateRequest = z.object({
  voiceId: VoiceId.nullable(),
  prompt: z.string().trim().min(1).max(TEST_CALL_PROMPT_MAX),
});
export type BrowserCallCreateRequest = z.infer<typeof BrowserCallCreateRequest>;

export const BrowserCall = z.object({
  id: z.string(),
  userId: z.string(),
  /** Who ran it: their name, or their email when they have none. */
  by: z.string(),
  mine: z.boolean(),
  voiceId: z.string().nullable(),
  prompt: z.string(),
  status: BrowserCallStatus,
  /** More may still come from Retell (the call is running, or its recording is on the way): worth asking again. */
  pending: z.boolean(),
  durationMs: z.number().nullable(),
  transcript: z.array(BrowserCallTurn).nullable(),
  recordingUrl: z.string().nullable(),
  endReason: z.string().nullable(),
  notes: z.string(),
  createdAt: z.string(),
});
export type BrowserCall = z.infer<typeof BrowserCall>;

export const BrowserCallResponse = z.object({ call: BrowserCall });
export type BrowserCallResponse = z.infer<typeof BrowserCallResponse>;

/** GET /api/test-calls?scope=mine|everyone (everyone: admins), newest first. */
export const BrowserCallListResponse = z.object({ calls: z.array(BrowserCall) });
export type BrowserCallListResponse = z.infer<typeof BrowserCallListResponse>;

/** One thing said on a call that is still going. */
export const BrowserCallLine = z.object({ role: z.enum(['agent', 'user']), content: z.string() });
export type BrowserCallLine = z.infer<typeof BrowserCallLine>;

/** GET /api/test-calls/:id/live: what has been said so far on a running call. `ended` = nothing more is coming. */
export const BrowserCallLiveResponse = z.object({ lines: z.array(BrowserCallLine), ended: z.boolean() });
export type BrowserCallLiveResponse = z.infer<typeof BrowserCallLiveResponse>;

/** PATCH /api/test-calls/:id: the caller's own notes. */
export const BrowserCallNotesRequest = z.object({ notes: z.string().max(TEST_CALL_NOTES_MAX) });
export type BrowserCallNotesRequest = z.infer<typeof BrowserCallNotesRequest>;
