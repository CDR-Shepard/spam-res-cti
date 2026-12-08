/** 0064_voice_picks.sql — pinned against the Drizzle table (no database in the unit suite). */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { outreachVoicePicks } from './schema-outreach-voice-picks.js';

const here = dirname(fileURLToPath(import.meta.url));
const raw = readFileSync(resolve(here, '../migrations/0064_voice_picks.sql'), 'utf8');
const sql = raw.split('\n').filter((l) => !l.trim().startsWith('--')).join(' ').replace(/\s+/g, ' ');

describe('migration 0064', () => {
  it('creates every column the Drizzle table declares, with the same primary key', () => {
    const { name, columns, primaryKeys } = getTableConfig(outreachVoicePicks);
    expect(sql).toContain(`CREATE TABLE IF NOT EXISTS "${name}"`);
    for (const c of columns) expect(sql).toContain(`"${c.name}" `);
    expect(columns.map((c) => c.name).sort()).toEqual(['created_at', 'position', 'user_id', 'voice_id']);
    expect(primaryKeys[0]!.columns.map((c) => c.name)).toEqual(['user_id', 'voice_id']);
    expect(sql).toContain('CONSTRAINT "outreach_voice_picks_pk" PRIMARY KEY ("user_id", "voice_id")');
  });

  it('removes picks with their user and fails fast on a lock', () => {
    expect(sql).toContain(`"user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE`);
    expect(sql).toContain(`SET LOCAL lock_timeout = '5s'`);
  });
});
