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

/** The caller's quick verdict on a call. */
export const BrowserCallRating = z.enum(['good', 'meh', 'bad']);
export type BrowserCallRating = z.infer<typeof BrowserCallRating>;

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
  /** The saved setup this call runs on, if any (the server works out which version). */
  setupId: z.string().uuid().optional(),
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
  /** The caller's verdict; null or absent = not rated. */
  rating: BrowserCallRating.nullable().optional(),
  /** The saved setup it ran on. `version` null = it ran on unsaved changes. Absent or null = no setup. */
  setup: z.object({ id: z.string(), name: z.string(), version: z.number().nullable() }).nullable().optional(),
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

/** PATCH /api/test-calls/:id: the caller's own notes, their verdict (null clears it), or both. */
export const BrowserCallNotesRequest = z.object({ notes: z.string().max(TEST_CALL_NOTES_MAX).optional(), rating: BrowserCallRating.nullable().optional() })
  .refine((b) => b.notes !== undefined || b.rating !== undefined, 'Nothing to save');
export type BrowserCallNotesRequest = z.infer<typeof BrowserCallNotesRequest>;

/** How many saved setups one person may keep. */
export const TEST_SETUPS_MAX = 50;
export const TEST_SETUP_NAME_MAX = 80;

/**
 * A saved setup: a prompt and a voice kept under a name, private to its owner. `prompt` and `voiceId` are the working
 * copy, saved as the person types. `version` is the newest saved version's number, and `unsaved` says no saved
 * version holds the working copy.
 */
export const TestSetup = z.object({
  id: z.string(),
  name: z.string(),
  voiceId: z.string().nullable(),
  prompt: z.string(),
  version: z.number(),
  /** The saved version the working copy is word for word (after going back to an old one, that one); null = none. */
  matches: z.number().nullable(),
  unsaved: z.boolean(),
  updatedAt: z.string(),
});
export type TestSetup = z.infer<typeof TestSetup>;

export const TestSetupVersion = z.object({ number: z.number(), voiceId: z.string().nullable(), prompt: z.string(), createdAt: z.string() });
export type TestSetupVersion = z.infer<typeof TestSetupVersion>;

/** GET /api/test-setups: the person's own, most recently changed first. */
export const TestSetupListResponse = z.object({ setups: z.array(TestSetup) });
export type TestSetupListResponse = z.infer<typeof TestSetupListResponse>;
export const TestSetupResponse = z.object({ setup: TestSetup });
export type TestSetupResponse = z.infer<typeof TestSetupResponse>;
/** GET /api/test-setups/:id/versions, newest first. */
export const TestSetupVersionsResponse = z.object({ versions: z.array(TestSetupVersion) });
export type TestSetupVersionsResponse = z.infer<typeof TestSetupVersionsResponse>;

const SetupName = z.string().trim().min(1).max(TEST_SETUP_NAME_MAX);
/** POST /api/test-setups: saved at once as version 1. */
export const TestSetupCreateRequest = z.object({ name: SetupName, voiceId: VoiceId.nullable(), prompt: z.string().trim().min(1).max(TEST_CALL_PROMPT_MAX) });
export type TestSetupCreateRequest = z.infer<typeof TestSetupCreateRequest>;
/** PATCH /api/test-setups/:id: the working copy (or the name). The prompt may be empty while it is being written. */
export const TestSetupUpdateRequest = z.object({ name: SetupName.optional(), voiceId: VoiceId.nullable().optional(), prompt: z.string().max(TEST_CALL_PROMPT_MAX).optional() });
export type TestSetupUpdateRequest = z.infer<typeof TestSetupUpdateRequest>;
/** POST /api/test-setups/:id/restore: put a saved version back as the working copy. */
export const TestSetupRestoreRequest = z.object({ number: z.number().int().min(1) });
export type TestSetupRestoreRequest = z.infer<typeof TestSetupRestoreRequest>;
