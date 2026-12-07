import type { PasswordLogin, PasswordLoginStore } from '../auth/password-login.js';

interface Row extends PasswordLogin { failedAttempts: number; grantedBy: string | null }
interface Member { userId: string; orgId: string; email: string; displayName: string; isSuperAdmin: boolean; kind: 'human' | 'service' }

/** In-memory `PasswordLoginStore`: one tenant-agnostic list of members and their logins. */
export class FakePasswordStore implements PasswordLoginStore {
  members: Member[] = [];
  logins = new Map<string, Row>();
  now: () => Date = () => new Date();
  private seq = 0;

  seedMember(m: Partial<Member> & { email: string }): Member {
    const member = { userId: m.userId ?? `U${++this.seq}`, orgId: m.orgId ?? 'O1', email: m.email, displayName: m.displayName ?? m.email, isSuperAdmin: m.isSuperAdmin ?? false, kind: m.kind ?? 'human' as const };
    this.members.push(member);
    return member;
  }
  seedLogin(userId: string, passwordHash: string, over: Partial<Row> = {}): void {
    this.logins.set(userId, { userId, passwordHash, mustChange: false, starterExpiresAt: null, lockedUntil: null, failedAttempts: 0, grantedBy: null, ...over });
  }

  async findByEmail(email: string): Promise<PasswordLogin | null> {
    const hits = this.members.filter((m) => m.email.toLowerCase() === email && m.kind === 'human' && this.logins.has(m.userId));
    if (hits.length !== 1) return null;
    const row = this.logins.get(hits[0]!.userId)!;
    return { userId: row.userId, passwordHash: row.passwordHash, mustChange: row.mustChange, starterExpiresAt: row.starterExpiresAt, lockedUntil: row.lockedUntil };
  }
  async recordFailure(userId: string, limits: { maxAttempts: number; lockMs: number }): Promise<void> {
    const row = this.logins.get(userId)!;
    const lockEnded = row.lockedUntil !== null && row.lockedUntil <= this.now();
    row.failedAttempts = lockEnded ? 1 : row.failedAttempts + 1;
    row.lockedUntil = row.failedAttempts >= limits.maxAttempts ? new Date(this.now().getTime() + limits.lockMs) : null;
  }
  async recordSuccess(userId: string): Promise<void> {
    const row = this.logins.get(userId)!;
    row.failedAttempts = 0;
    row.lockedUntil = null;
  }
  async replacePassword(userId: string, passwordHash: string): Promise<void> {
    Object.assign(this.logins.get(userId)!, { passwordHash, mustChange: false, starterExpiresAt: null, failedAttempts: 0, lockedUntil: null });
  }
  failAddFor: string | null = null;
  async findMember(orgId: string, email: string): Promise<{ userId: string; isSuperAdmin: boolean; kind: 'human' | 'service' } | null> {
    const m = this.members.find((x) => x.orgId === orgId && x.email.toLowerCase() === email);
    return m ? { userId: m.userId, isSuperAdmin: m.isSuperAdmin, kind: m.kind } : null;
  }
  async loginExistsElsewhere(orgId: string, email: string): Promise<boolean> {
    return this.members.some((m) => m.orgId !== orgId && m.email.toLowerCase() === email && this.logins.has(m.userId));
  }
  async addMember(orgId: string, email: string, displayName: string): Promise<{ userId: string }> {
    if (this.failAddFor === email) throw new Error('duplicate key value violates unique constraint');
    return { userId: this.seedMember({ orgId, email, displayName }).userId };
  }
  async grant(userId: string, passwordHash: string, grantedBy: string, expiresAt: Date): Promise<void> {
    this.seedLogin(userId, passwordHash, { mustChange: true, starterExpiresAt: expiresAt, grantedBy });
  }
}

/** Instant stand-ins for scrypt: `h:<password>` verifies exactly that password. */
export const fakeHash = async (password: string): Promise<string> => `h:${password}`;
export const fakeVerify = async (password: string, stored: string): Promise<boolean> => stored === `h:${password}`;
