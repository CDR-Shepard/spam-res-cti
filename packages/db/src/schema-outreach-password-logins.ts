/**
 * Email and password sign-in for Lead Specialist, added by migration
 * 0063_password_logins.sql.
 *
 * Re-exported from schema-outreach.ts (which schema.ts re-exports), so
 * `schema.outreachPasswordLogins` reaches every service through `@cti/db`.
 *
 * Same rule as schema-outreach.ts: this file imports NOTHING from schema.ts, so
 * the foreign keys live in the SQL migration only (user_id and created_by → users).
 */
import { boolean, integer, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

/** One row per user who may sign in with a password; no row means Salesforce only. */
export const outreachPasswordLogins = pgTable('outreach_password_logins', {
  userId: uuid('user_id').primaryKey(),
  /** `scrypt$N$r$p$<salt>$<hash>`; the password itself is never stored. */
  passwordHash: text('password_hash').notNull(),
  /** true while the password is one an admin handed out: no session until the person sets their own. */
  mustChange: boolean('must_change').default(true).notNull(),
  /** When a handed-out password stops working; null once the person has set their own. */
  starterExpiresAt: timestamp('starter_expires_at', { withTimezone: true }),
  failedAttempts: integer('failed_attempts').default(0).notNull(),
  lockedUntil: timestamp('locked_until', { withTimezone: true }),
  createdBy: uuid('created_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});
