/**
 * The voices each person starred on the Voice picker page, added by migration
 * 0064_voice_picks.sql. Re-exported from schema-outreach.ts.
 *
 * Same rule as schema-outreach.ts: this file imports NOTHING from schema.ts, so
 * the foreign key lives in the SQL migration only (user_id → users).
 */
import { integer, pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';

/** One row per (person, starred voice); at most three per person (enforced by outreach-api). */
export const outreachVoicePicks = pgTable(
  'outreach_voice_picks',
  {
    userId: uuid('user_id').notNull(),
    /** The voice's id on the Voice picker page, e.g. 'hope-2'. */
    voiceId: text('voice_id').notNull(),
    /** The order the person starred them in, 0 first. */
    position: integer('position').default(0).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => ({ pk: primaryKey({ name: 'outreach_voice_picks_pk', columns: [t.userId, t.voiceId] }) }),
);
