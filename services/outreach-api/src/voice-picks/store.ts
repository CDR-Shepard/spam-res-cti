/** Where the Voice picker page's stars are kept: outreach_voice_picks (migration 0064), behind an interface so the routes are tested without a database. */
import { asc, eq } from 'drizzle-orm';
import { humanUsersInOrg } from '@cti/auth';
import { schema, type Db } from '@cti/db';

export interface PersonPicks { userId: string; email: string; displayName: string | null; picks: string[] }

export interface VoicePickStore {
  /** The person's stars, in the order they made them. */
  mine(userId: string): Promise<string[]>;
  /** Replace the person's whole list with `voiceIds`, in that order. */
  replace(userId: string, voiceIds: readonly string[]): Promise<void>;
  /** Every human in the tenant who starred at least one voice, by name then email. */
  everyone(orgId: string): Promise<PersonPicks[]>;
}

export function dbVoicePickStore(db: Db): VoicePickStore {
  const picks = schema.outreachVoicePicks;
  return {
    async mine(userId) {
      const rows = await db.select({ voiceId: picks.voiceId }).from(picks).where(eq(picks.userId, userId)).orderBy(asc(picks.position), asc(picks.voiceId));
      return rows.map((r) => r.voiceId);
    },

    async replace(userId, voiceIds) {
      // One transaction: a reader never sees the list half replaced.
      await db.transaction(async (tx) => {
        await tx.delete(picks).where(eq(picks.userId, userId));
        if (voiceIds.length > 0) await tx.insert(picks).values(voiceIds.map((voiceId, position) => ({ userId, voiceId, position })));
      });
    },

    async everyone(orgId) {
      const rows = await db
        .select({ userId: schema.users.id, email: schema.users.email, displayName: schema.users.displayName, voiceId: picks.voiceId })
        .from(picks)
        .innerJoin(schema.users, eq(schema.users.id, picks.userId))
        .where(humanUsersInOrg(orgId))
        .orderBy(asc(schema.users.displayName), asc(schema.users.email), asc(picks.position), asc(picks.voiceId));
      const people = new Map<string, PersonPicks>();
      for (const r of rows) {
        const person = people.get(r.userId) ?? { userId: r.userId, email: r.email, displayName: r.displayName, picks: [] };
        people.set(r.userId, { ...person, picks: [...person.picks, r.voiceId] });
      }
      return [...people.values()];
    },
  };
}
