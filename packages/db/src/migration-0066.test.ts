/** 0066_test_setups.sql — pinned against the Drizzle tables (no database in the unit suite). */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { outreachTestCalls, outreachTestSetups, outreachTestSetupVersions } from './schema-outreach-test-calls.js';

const here = dirname(fileURLToPath(import.meta.url));
const raw = readFileSync(resolve(here, '../migrations/0066_test_setups.sql'), 'utf8');
const sql = raw.split('\n').filter((l) => !l.trim().startsWith('--')).join(' ').replace(/\s+/g, ' ');

describe('migration 0066', () => {
  it('creates every column and index the Drizzle tables declare', () => {
    for (const table of [outreachTestSetups, outreachTestSetupVersions]) {
      const { name, columns, indexes } = getTableConfig(table);
      const body = sql.slice(sql.indexOf(`CREATE TABLE IF NOT EXISTS "${name}"`));
      expect(body.startsWith('CREATE TABLE')).toBe(true);
      for (const c of columns) expect(body.slice(0, body.indexOf(');'))).toContain(`"${c.name}" `);
      for (const i of indexes) expect(sql).toContain(`"${i.config.name}"`);
    }
    expect(sql).toContain('CONSTRAINT "outreach_test_setup_versions_pk" PRIMARY KEY ("setup_id", "number")');
  });

  it('adds the setup a call ran on to the calls table, and keeps the call when the setup goes', () => {
    const names = getTableConfig(outreachTestCalls).columns.map((c) => c.name);
    expect(names).toEqual(expect.arrayContaining(['setup_id', 'setup_version', 'rating']));
    expect(sql).toContain(`ALTER TABLE "outreach_test_calls" ADD COLUMN IF NOT EXISTS "setup_id" uuid REFERENCES "outreach_test_setups"("id") ON DELETE SET NULL`);
    expect(sql).toContain(`ALTER TABLE "outreach_test_calls" ADD COLUMN IF NOT EXISTS "setup_version" integer`);
    expect(sql).toContain(`ALTER TABLE "outreach_test_calls" ADD COLUMN IF NOT EXISTS "rating" text`);
    expect(sql).toContain(`CHECK ("rating" IS NULL OR "rating" IN ('good', 'meh', 'bad'))`);
  });

  it('removes setups with their user and tenant, versions with their setup, and fails fast on a lock', () => {
    expect(sql).toContain(`"org_id" uuid NOT NULL REFERENCES "organizations"("id") ON DELETE CASCADE`);
    expect(sql).toContain(`"user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE`);
    expect(sql).toContain(`"setup_id" uuid NOT NULL REFERENCES "outreach_test_setups"("id") ON DELETE CASCADE`);
    expect(sql).toContain(`SET LOCAL lock_timeout = '5s'`);
  });
});
