/** Where test calls are kept (migration 0065), behind an interface so the routes and the service are tested without a database. */
import { and, count, desc, eq, gte, isNull, sql } from 'drizzle-orm';
import type { BrowserCallRating, BrowserCallStatus, BrowserCallTurn } from '@cti/contracts';
import { TEST_CALLS_PAGE } from '@cti/contracts';
import { schema, type Db } from '@cti/db';

export interface TestCallRow {
  id: string;
  orgId: string;
  userId: string;
  /** Who ran it: their name, or their email when they have none. */
  by: string;
  voiceId: string | null;
  prompt: string;
  retellCallId: string | null;
  status: BrowserCallStatus;
  durationMs: number | null;
  transcript: BrowserCallTurn[] | null;
  recordingUrl: string | null;
  endReason: string | null;
  notes: string;
  rating: BrowserCallRating | null;
  /** The saved setup it ran on, with the setup's name as it is now. */
  setupId: string | null;
  setupName: string | null;
  /** That setup's version; null = it ran on unsaved changes, or on no setup. */
  setupVersion: number | null;
  createdAt: Date;
  endedAt: Date | null;
}

export type TestCallPatch = Partial<Pick<TestCallRow, 'retellCallId' | 'status' | 'durationMs' | 'transcript' | 'recordingUrl' | 'endReason' | 'endedAt'>>;

export interface TestCallStore {
  create(input: { orgId: string; userId: string; voiceId: string | null; prompt: string; setupId?: string | null; setupVersion?: number | null }): Promise<string>;
  /** How many calls this person has made since `since`. */
  countSince(userId: string, since: Date): Promise<number>;
  byId(orgId: string, id: string): Promise<TestCallRow | null>;
  /** Newest first; one person's calls when `userId` is given, the tenant's otherwise. */
  list(orgId: string, userId?: string): Promise<TestCallRow[]>;
  /** created → started, once: false when the call was already started (or is not this person's). */
  claim(id: string, userId: string): Promise<boolean>;
  update(id: string, patch: TestCallPatch): Promise<void>;
  /** The caller's own notes and verdict: false when the call is not theirs. */
  annotate(orgId: string, id: string, userId: string, change: { notes?: string; rating?: BrowserCallRating | null }): Promise<boolean>;
  savedLlm(baseLlmId: string, promptHash: string): Promise<string | null>;
  saveLlm(baseLlmId: string, promptHash: string, llmId: string): Promise<void>;
  savedVoice(voiceId: string): Promise<string | null>;
  saveVoice(voiceId: string, retellVoiceId: string): Promise<void>;
}

export function dbTestCallStore(db: Db): TestCallStore {
  const calls = schema.outreachTestCalls;
  const users = schema.users;
  const setups = schema.outreachTestSetups;
  const columns = {
    id: calls.id, orgId: calls.orgId, userId: calls.userId, displayName: users.displayName, email: users.email, voiceId: calls.voiceId, prompt: calls.prompt,
    retellCallId: calls.retellCallId, status: calls.status, durationMs: calls.durationMs, transcript: calls.transcript, recordingUrl: calls.recordingUrl,
    endReason: calls.endReason, notes: calls.notes, createdAt: calls.createdAt, endedAt: calls.endedAt,
    setupId: calls.setupId, setupName: setups.name, setupVersion: calls.setupVersion, rating: calls.rating,
  };
  type Selected = { [K in keyof typeof columns]: (typeof columns)[K]['_']['data'] | (K extends 'displayName' | 'voiceId' | 'setupId' | 'setupName' | 'setupVersion' | 'rating' | 'retellCallId' | 'durationMs' | 'transcript' | 'recordingUrl' | 'endReason' | 'endedAt' ? null : never) };
  const toRow = ({ displayName, email, status, rating, ...r }: Selected): TestCallRow => ({ ...r, status: status as BrowserCallStatus, rating: rating as BrowserCallRating | null, by: displayName?.trim() || email });
  const select = () => db.select(columns).from(calls).innerJoin(users, eq(users.id, calls.userId)).leftJoin(setups, eq(setups.id, calls.setupId));

  return {
    async create(input) {
      const [row] = await db.insert(calls).values(input).returning({ id: calls.id });
      return row!.id;
    },
    async countSince(userId, since) {
      const [row] = await db.select({ n: count() }).from(calls).where(and(eq(calls.userId, userId), gte(calls.createdAt, since)));
      return row?.n ?? 0;
    },
    async byId(orgId, id) {
      const [row] = await select().where(and(eq(calls.orgId, orgId), eq(calls.id, id))).limit(1);
      return row ? toRow(row as Selected) : null;
    },
    async list(orgId, userId) {
      const where = userId ? and(eq(calls.orgId, orgId), eq(calls.userId, userId)) : eq(calls.orgId, orgId);
      const rows = await select().where(where).orderBy(desc(calls.createdAt), desc(calls.id)).limit(TEST_CALLS_PAGE);
      return rows.map((r) => toRow(r as Selected));
    },
    async claim(id, userId) {
      const rows = await db.update(calls).set({ status: 'started' }).where(and(eq(calls.id, id), eq(calls.userId, userId), eq(calls.status, 'created'), isNull(calls.retellCallId))).returning({ id: calls.id });
      return rows.length === 1;
    },
    async update(id, patch) {
      if (Object.keys(patch).length > 0) await db.update(calls).set(patch).where(eq(calls.id, id));
    },
    async annotate(orgId, id, userId, change) {
      const rows = await db.update(calls).set(change).where(and(eq(calls.orgId, orgId), eq(calls.id, id), eq(calls.userId, userId))).returning({ id: calls.id });
      return rows.length === 1;
    },
    async savedLlm(baseLlmId, promptHash) {
      const t = schema.outreachRetellLlms;
      const [row] = await db.select({ llmId: t.llmId }).from(t).where(and(eq(t.baseLlmId, baseLlmId), eq(t.promptHash, promptHash))).limit(1);
      return row?.llmId ?? null;
    },
    async saveLlm(baseLlmId, promptHash, llmId) {
      const t = schema.outreachRetellLlms;
      await db.insert(t).values({ baseLlmId, promptHash, llmId }).onConflictDoUpdate({ target: [t.baseLlmId, t.promptHash], set: { llmId, createdAt: sql`now()` } });
    },
    async savedVoice(voiceId) {
      const t = schema.outreachRetellVoices;
      const [row] = await db.select({ id: t.retellVoiceId }).from(t).where(eq(t.voiceId, voiceId)).limit(1);
      return row?.id ?? null;
    },
    async saveVoice(voiceId, retellVoiceId) {
      const t = schema.outreachRetellVoices;
      await db.insert(t).values({ voiceId, retellVoiceId }).onConflictDoUpdate({ target: t.voiceId, set: { retellVoiceId } });
    },
  };
}
