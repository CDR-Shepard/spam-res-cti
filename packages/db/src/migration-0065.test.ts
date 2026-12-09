/** 0065_test_calls.sql — pinned against the Drizzle tables (no database in the unit suite). */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { outreachRetellLlms, outreachRetellVoices, outreachTestCalls } from './schema-outreach-test-calls.js';

const here = dirname(fileURLToPath(import.meta.url));
const raw = readFileSync(resolve(here, '../migrations/0065_test_calls.sql'), 'utf8');
const sql = raw.split('\n').filter((l) => !l.trim().startsWith('--')).join(' ').replace(/\s+/g, ' ');

describe('migration 0065', () => {
  it('creates every column and index the Drizzle tables declare', () => {
    for (const table of [outreachTestCalls, outreachRetellLlms, outreachRetellVoices]) {
      const { name, columns, indexes } = getTableConfig(table);
      const body = sql.slice(sql.indexOf(`CREATE TABLE IF NOT EXISTS "${name}"`));
      expect(body.startsWith('CREATE TABLE')).toBe(true);
      // setup_id, setup_version and rating were added to the calls table later, by 0066.
      for (const c of columns.filter((c) => !c.name.startsWith('setup_') && c.name !== 'rating')) expect(body.slice(0, body.indexOf(');'))).toContain(`"${c.name}" `);
      for (const i of indexes) expect(sql).toContain(`"${i.config.name}"`);
    }
    expect(sql).toContain('CONSTRAINT "outreach_retell_llms_pk" PRIMARY KEY ("base_llm_id", "prompt_hash")');
  });

  it('removes calls with their user and tenant, limits the status, and fails fast on a lock', () => {
    expect(sql).toContain(`"org_id" uuid NOT NULL REFERENCES "organizations"("id") ON DELETE CASCADE`);
    expect(sql).toContain(`"user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE`);
    expect(sql).toContain(`CHECK ("status" IN ('created', 'started', 'ended', 'failed'))`);
    expect(sql).toContain(`SET LOCAL lock_timeout = '5s'`);
  });
});
