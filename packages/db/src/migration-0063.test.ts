/** 0063_password_logins.sql — pinned against the Drizzle table (no database in the unit suite). */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { outreachPasswordLogins } from './schema-outreach-password-logins.js';

const here = dirname(fileURLToPath(import.meta.url));
const raw = readFileSync(resolve(here, '../migrations/0063_password_logins.sql'), 'utf8');
const sql = raw.split('\n').filter((l) => !l.trim().startsWith('--')).join(' ').replace(/\s+/g, ' ');

describe('migration 0063', () => {
  it('creates every column the Drizzle table declares, under the same name', () => {
    const { name, columns } = getTableConfig(outreachPasswordLogins);
    expect(sql).toContain(`CREATE TABLE IF NOT EXISTS "${name}"`);
    for (const c of columns) expect(sql).toContain(`"${c.name}" `);
    expect(columns.map((c) => c.name).sort()).toEqual(['created_at', 'created_by', 'failed_attempts', 'locked_until', 'must_change', 'password_hash', 'starter_expires_at', 'updated_at', 'user_id']);
  });

  it('removes a login with its user, keeps it when the admin who made it goes, and fails fast on a lock', () => {
    expect(sql).toContain(`"user_id" uuid PRIMARY KEY REFERENCES "users"("id") ON DELETE CASCADE`);
    expect(sql).toContain(`"created_by" uuid REFERENCES "users"("id") ON DELETE SET NULL`);
    expect(sql).toContain(`"must_change" boolean NOT NULL DEFAULT true`);
    expect(sql).toContain(`SET LOCAL lock_timeout = '5s'`);
  });
});
