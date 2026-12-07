/** The database `PasswordLoginStore`: outreach_password_logins (migration 0063) beside the CTI's users. */
import { and, eq, ne, sql } from 'drizzle-orm';
import { schema, type Db } from '@cti/db';
import type { PasswordLogin, PasswordLoginStore } from './password-login.js';

export function dbPasswordLoginStore(db: Db): PasswordLoginStore {
  const logins = schema.outreachPasswordLogins;
  return {
    async findByEmail(email): Promise<PasswordLogin | null> {
      // Two rows at most are needed to know the address is not unique across tenants.
      const rows = await db
        .select({ userId: logins.userId, passwordHash: logins.passwordHash, mustChange: logins.mustChange, starterExpiresAt: logins.starterExpiresAt, lockedUntil: logins.lockedUntil })
        .from(logins)
        .innerJoin(schema.users, eq(schema.users.id, logins.userId))
        .innerJoin(schema.organizations, eq(schema.organizations.id, schema.users.orgId))
        .where(and(sql`lower(${schema.users.email}) = ${email}`, eq(schema.users.kind, 'human'), eq(schema.organizations.status, 'active')))
        .limit(2);
      return rows.length === 1 ? rows[0]! : null;
    },

    async recordFailure(userId, { maxAttempts, lockMs }): Promise<void> {
      // One statement, so two wrong guesses at once both count. A lock that has ended starts the count over:
      // otherwise one typo after the wait would lock the person straight back out.
      const count = sql`(CASE WHEN ${logins.lockedUntil} IS NOT NULL AND ${logins.lockedUntil} <= now() THEN 1 ELSE ${logins.failedAttempts} + 1 END)`;
      await db
        .update(logins)
        .set({
          failedAttempts: count,
          lockedUntil: sql`CASE WHEN ${count} >= ${maxAttempts} THEN now() + (${lockMs} * interval '1 millisecond') ELSE NULL END`,
          updatedAt: sql`now()`,
        })
        .where(eq(logins.userId, userId));
    },

    async recordSuccess(userId): Promise<void> {
      await db.update(logins).set({ failedAttempts: 0, lockedUntil: null, updatedAt: sql`now()` }).where(eq(logins.userId, userId));
    },

    async replacePassword(userId, passwordHash): Promise<void> {
      await db.update(logins).set({ passwordHash, mustChange: false, starterExpiresAt: null, failedAttempts: 0, lockedUntil: null, updatedAt: sql`now()` }).where(eq(logins.userId, userId));
    },

    async findMember(orgId, email) {
      // Any letter case and any kind: an address the CTI saved as "Bob@x.co", or the AI Agent's, must be found rather than added twice.
      const user = await db.query.users.findFirst({ where: and(eq(schema.users.orgId, orgId), sql`lower(${schema.users.email}) = ${email}`), columns: { id: true, isSuperAdmin: true, kind: true } });
      return user ? { userId: user.id, isSuperAdmin: user.isSuperAdmin, kind: user.kind } : null;
    },

    async loginExistsElsewhere(orgId, email): Promise<boolean> {
      const rows = await db
        .select({ userId: logins.userId })
        .from(logins)
        .innerJoin(schema.users, eq(schema.users.id, logins.userId))
        .where(and(sql`lower(${schema.users.email}) = ${email}`, ne(schema.users.orgId, orgId)))
        .limit(1);
      return rows.length > 0;
    },

    async addMember(orgId, email, displayName) {
      const [row] = await db.insert(schema.users).values({ orgId, email, displayName, kind: 'human', isAdmin: false }).returning({ id: schema.users.id });
      if (!row) throw new Error('Could not add the team member');
      return { userId: row.id };
    },

    async grant(userId, passwordHash, grantedBy, expiresAt): Promise<void> {
      const fresh = { passwordHash, mustChange: true, starterExpiresAt: expiresAt, failedAttempts: 0, lockedUntil: null, createdBy: grantedBy };
      await db.insert(logins).values({ userId, ...fresh }).onConflictDoUpdate({ target: logins.userId, set: { ...fresh, updatedAt: sql`now()` } });
    },
  };
}
