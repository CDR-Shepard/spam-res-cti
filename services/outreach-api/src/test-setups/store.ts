/**
 * Saved setups for test calls (migration 0066), behind an interface so the routes are tested without a database.
 * Every read and write is scoped to the tenant and the owner: a setup is private to the person who made it.
 */
import { and, count, desc, eq, isNull, sql } from 'drizzle-orm';
import { schema, type Db } from '@cti/db';

export interface TestSetupRow {
  id: string;
  name: string;
  voiceId: string | null;
  prompt: string;
  /** The newest saved version's number. */
  version: number;
  /** The saved version the working copy is word for word (the newest such); null = it has changes no version holds. */
  matches: number | null;
  /** No saved version holds the working copy. */
  unsaved: boolean;
  updatedAt: Date;
}
export interface TestSetupVersionRow { number: number; voiceId: string | null; prompt: string; createdAt: Date }
export interface SetupOwner { orgId: string; userId: string }
export type SetupDraft = Partial<Pick<TestSetupRow, 'name' | 'voiceId' | 'prompt'>>;

export interface TestSetupStore {
  /** Most recently changed first; deleted ones left out. */
  list(owner: SetupOwner): Promise<TestSetupRow[]>;
  count(owner: SetupOwner): Promise<number>;
  byId(owner: SetupOwner, id: string): Promise<TestSetupRow | null>;
  /** A new setup, saved at once as version 1. */
  create(owner: SetupOwner, input: { name: string; voiceId: string | null; prompt: string }): Promise<string>;
  /** Changes the working copy or the name: false when the setup is not this person's. */
  update(owner: SetupOwner, id: string, draft: SetupDraft): Promise<boolean>;
  /** Keeps the working copy as the next version: false when the setup is not this person's. Nothing new is kept when it is already the newest version. */
  saveVersion(owner: SetupOwner, id: string): Promise<boolean>;
  /** Newest first; empty when the setup is not this person's. */
  versions(owner: SetupOwner, id: string): Promise<TestSetupVersionRow[]>;
  /** Puts version `number` back as the working copy: false when there is no such version. */
  restore(owner: SetupOwner, id: string, number: number): Promise<boolean>;
  /** Deletes the setup for its owner (calls made on it keep their record): false when it is not theirs. */
  archive(owner: SetupOwner, id: string): Promise<boolean>;
}

export function dbTestSetupStore(db: Db): TestSetupStore {
  const setups = schema.outreachTestSetups;
  const versions = schema.outreachTestSetupVersions;
  const mine = (owner: SetupOwner, id?: string) => and(eq(setups.orgId, owner.orgId), eq(setups.userId, owner.userId), isNull(setups.archivedAt), id ? eq(setups.id, id) : undefined);
  const columns = {
    id: setups.id, name: setups.name, voiceId: setups.voiceId, prompt: setups.prompt, version: setups.version, updatedAt: setups.updatedAt,
    // The outer table is named in full: a bare "prompt" inside the subquery would mean the version's own.
    matches: sql<number | null>`(SELECT max(v."number") FROM "outreach_test_setup_versions" v WHERE v."setup_id" = "outreach_test_setups"."id" AND v."prompt" = "outreach_test_setups"."prompt" AND v."voice_id" IS NOT DISTINCT FROM "outreach_test_setups"."voice_id")`,
  };
  const toRow = (r: { id: string; name: string; voiceId: string | null; prompt: string; version: number; updatedAt: Date; matches: number | string | null }): TestSetupRow => {
    const matches = r.matches === null ? null : Number(r.matches);
    return { ...r, matches, unsaved: matches === null };
  };
  const select = () => db.select(columns).from(setups);

  return {
    async list(owner) {
      return (await select().where(mine(owner)).orderBy(desc(setups.updatedAt), desc(setups.id))).map(toRow);
    },
    async count(owner) {
      const [row] = await db.select({ n: count() }).from(setups).where(mine(owner));
      return row?.n ?? 0;
    },
    async byId(owner, id) {
      const [row] = await select().where(mine(owner, id)).limit(1);
      return row ? toRow(row) : null;
    },
    async create(owner, input) {
      return db.transaction(async (tx) => {
        const [row] = await tx.insert(setups).values({ ...owner, ...input, version: 1 }).returning({ id: setups.id });
        await tx.insert(versions).values({ setupId: row!.id, number: 1, voiceId: input.voiceId, prompt: input.prompt });
        return row!.id;
      });
    },
    async update(owner, id, draft) {
      const rows = await db.update(setups).set({ ...draft, updatedAt: sql`now()` }).where(mine(owner, id)).returning({ id: setups.id });
      return rows.length === 1;
    },
    async saveVersion(owner, id) {
      return db.transaction(async (tx) => {
        const [setup] = await tx.select().from(setups).where(mine(owner, id)).limit(1).for('update');
        if (!setup) return false;
        const [latest] = await tx.select().from(versions).where(and(eq(versions.setupId, id), eq(versions.number, setup.version))).limit(1);
        if (latest && latest.prompt === setup.prompt && latest.voiceId === setup.voiceId) return true;
        const number = setup.version + 1;
        await tx.insert(versions).values({ setupId: id, number, voiceId: setup.voiceId, prompt: setup.prompt });
        await tx.update(setups).set({ version: number, updatedAt: sql`now()` }).where(eq(setups.id, id));
        return true;
      });
    },
    async versions(owner, id) {
      return db.select({ number: versions.number, voiceId: versions.voiceId, prompt: versions.prompt, createdAt: versions.createdAt })
        .from(versions).innerJoin(setups, eq(setups.id, versions.setupId)).where(mine(owner, id)).orderBy(desc(versions.number));
    },
    async restore(owner, id, number) {
      const [version] = await db.select({ voiceId: versions.voiceId, prompt: versions.prompt })
        .from(versions).innerJoin(setups, eq(setups.id, versions.setupId)).where(and(mine(owner, id), eq(versions.number, number))).limit(1);
      if (!version) return false;
      await db.update(setups).set({ voiceId: version.voiceId, prompt: version.prompt, updatedAt: sql`now()` }).where(mine(owner, id));
      return true;
    },
    async archive(owner, id) {
      const rows = await db.update(setups).set({ archivedAt: sql`now()` }).where(mine(owner, id)).returning({ id: setups.id });
      return rows.length === 1;
    },
  };
}
