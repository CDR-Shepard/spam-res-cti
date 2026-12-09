/**
 * The Test calls page (browser calls to the inbound agent on Retell), added by
 * migration 0065_test_calls.sql. Re-exported from schema-outreach.ts.
 *
 * Same rule as schema-outreach.ts: this file imports NOTHING from schema.ts, so
 * the foreign keys live in the SQL migration only (org_id → organizations, user_id → users).
 */
import { index, integer, jsonb, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

export interface TestCallTurn { role: 'agent' | 'user'; content: string }

/** One row per test call: what it ran on, and what came back. */
export const outreachTestCalls = pgTable(
  'outreach_test_calls',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    orgId: uuid('org_id').notNull(),
    userId: uuid('user_id').notNull(),
    /** The Voice picker slug; NULL = the agent's own live voice. */
    voiceId: text('voice_id'),
    /** The exact prompt the call ran on. */
    prompt: text('prompt').notNull(),
    retellCallId: text('retell_call_id'),
    /** created → started → ended | failed. */
    status: text('status').default('created').notNull(),
    durationMs: integer('duration_ms'),
    transcript: jsonb('transcript').$type<TestCallTurn[]>(),
    recordingUrl: text('recording_url'),
    endReason: text('end_reason'),
    notes: text('notes').default('').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    endedAt: timestamp('ended_at', { withTimezone: true }),
    /** The saved setup the call ran on (migration 0066); NULL = none. */
    setupId: uuid('setup_id'),
    /** That setup's version; NULL = it ran on unsaved changes, or on no setup. */
    setupVersion: integer('setup_version'),
    /** The caller's quick verdict (migration 0066): good, meh or bad; NULL = not rated. */
    rating: text('rating'),
  },
  (t) => ({
    orgCreated: index('outreach_test_calls_org_created_idx').on(t.orgId, t.createdAt.desc()),
    userCreated: index('outreach_test_calls_user_created_idx').on(t.userId, t.createdAt.desc()),
    retellCall: uniqueIndex('outreach_test_calls_retell_call_idx').on(t.retellCallId).where(sql`${t.retellCallId} IS NOT NULL`),
  }),
);

/** A prompt saved to Retell as a copy of the live agent's settings, keyed by the prompt's hash. */
export const outreachRetellLlms = pgTable(
  'outreach_retell_llms',
  {
    baseLlmId: text('base_llm_id').notNull(),
    promptHash: text('prompt_hash').notNull(),
    llmId: text('llm_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => ({ pk: primaryKey({ name: 'outreach_retell_llms_pk', columns: [t.baseLlmId, t.promptHash] }) }),
);

/** A Voice picker voice imported into Retell: slug → Retell's voice id. */
export const outreachRetellVoices = pgTable('outreach_retell_voices', {
  voiceId: text('voice_id').primaryKey(),
  retellVoiceId: text('retell_voice_id').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

/** A saved setup for test calls (migration 0066): the row is the working copy; versions are the numbered copies. */
export const outreachTestSetups = pgTable(
  'outreach_test_setups',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    orgId: uuid('org_id').notNull(),
    userId: uuid('user_id').notNull(),
    name: text('name').notNull(),
    /** The Voice picker slug; NULL = the agent's own live voice. */
    voiceId: text('voice_id'),
    prompt: text('prompt').default('').notNull(),
    /** The newest saved version's number. */
    version: integer('version').default(0).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
  },
  (t) => ({ userUpdated: index('outreach_test_setups_user_updated_idx').on(t.userId, t.updatedAt.desc()) }),
);

export const outreachTestSetupVersions = pgTable(
  'outreach_test_setup_versions',
  {
    setupId: uuid('setup_id').notNull(),
    number: integer('number').notNull(),
    voiceId: text('voice_id'),
    prompt: text('prompt').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => ({ pk: primaryKey({ name: 'outreach_test_setup_versions_pk', columns: [t.setupId, t.number] }) }),
);
