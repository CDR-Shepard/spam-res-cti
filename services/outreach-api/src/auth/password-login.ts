/**
 * Email and password sign-in for people who do not use Salesforce: checking a password,
 * replacing one, and an admin handing out starter passwords. Storage sits behind
 * `PasswordLoginStore` (password-login-store.ts is the database one), so the rules here
 * are tested without a database.
 */
import { hashPassword, verifyPassword } from './password-hash.js';

/** Wrong passwords in a row before sign-in is refused for `LOCK_MS`. */
export const MAX_FAILED_ATTEMPTS = 5;
export const LOCK_MS = 15 * 60 * 1000;
/** How long a handed-out password works before an admin has to hand out a new one. */
export const STARTER_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export interface PasswordLogin {
  userId: string;
  passwordHash: string;
  mustChange: boolean;
  /** When a starter password stops working; null for a password the person chose. */
  starterExpiresAt: Date | null;
  lockedUntil: Date | null;
}

export interface PasswordLoginStore {
  /** The login of the one human user with this (lowercased) email in an active tenant; null if none, or if two tenants share the address. */
  findByEmail(email: string): Promise<PasswordLogin | null>;
  /** One more wrong password; locks the login once `maxAttempts` is reached. A lock that has ended starts the count over. */
  recordFailure(userId: string, limits: { maxAttempts: number; lockMs: number }): Promise<void>;
  /** A right password: the failure count starts over. */
  recordSuccess(userId: string): Promise<void>;
  /** The person chose their own password: no longer a starter. */
  replacePassword(userId: string, passwordHash: string): Promise<void>;
  /** The tenant's user with this email, any letter case and any kind (the AI Agent's service user included). */
  findMember(orgId: string, email: string): Promise<{ userId: string; isSuperAdmin: boolean; kind: 'human' | 'service' } | null>;
  /** true when a user in ANOTHER tenant already has a password login under this email: a second one would make the address ambiguous and lock both out. */
  loginExistsElsewhere(orgId: string, email: string): Promise<boolean>;
  /** Add a human, non-admin member to the tenant. */
  addMember(orgId: string, email: string, displayName: string): Promise<{ userId: string }>;
  /** Create or replace the person's login with a starter password they must change before `expiresAt`. */
  grant(userId: string, passwordHash: string, grantedBy: string, expiresAt: Date): Promise<void>;
}

export interface PasswordDeps {
  store: PasswordLoginStore;
  now?: () => Date;
  hash?: (password: string) => Promise<string>;
  verify?: (password: string, stored: string) => Promise<boolean>;
}

export type PasswordCheck =
  | { ok: true; login: PasswordLogin }
  | { ok: false; reason: 'invalid' | 'locked' | 'expired' };

/** Checked when no login matches the email, so an unknown address takes as long as a wrong password. */
let decoy: Promise<string> | undefined;
const decoyHash = (hash: (p: string) => Promise<string>): Promise<string> => (decoy ??= hash('not a real password, only here to spend the same time'));

/** The shared first half of sign-in and change: is this the right password for this email? Counts failures and honors the lock. */
async function checkPassword(deps: PasswordDeps, email: string, password: string): Promise<PasswordCheck> {
  const verify = deps.verify ?? verifyPassword;
  const login = await deps.store.findByEmail(email);
  if (!login) {
    await verify(password, await decoyHash(deps.hash ?? hashPassword));
    return { ok: false, reason: 'invalid' };
  }
  const now = (deps.now ?? (() => new Date()))();
  // While locked the password's answer is never used: a guess during the lock tells an attacker nothing.
  // The decoy check keeps a locked login as slow as any other, so timing does not give the lock away either.
  if (login.lockedUntil && login.lockedUntil > now) {
    await verify(password, await decoyHash(deps.hash ?? hashPassword));
    return { ok: false, reason: 'locked' };
  }
  if (!(await verify(password, login.passwordHash))) {
    await deps.store.recordFailure(login.userId, { maxAttempts: MAX_FAILED_ATTEMPTS, lockMs: LOCK_MS });
    return { ok: false, reason: 'invalid' };
  }
  await deps.store.recordSuccess(login.userId);
  // Only someone who knows the starter password learns it has expired.
  if (login.mustChange && login.starterExpiresAt && login.starterExpiresAt <= now) return { ok: false, reason: 'expired' };
  return { ok: true, login };
}

export type SignInResult =
  | { status: 'signed_in'; userId: string }
  /** Right password, but one an admin handed out: no session until the person sets their own. */
  | { status: 'must_change' }
  | { status: 'invalid' | 'locked' | 'expired' };

export async function signInWithPassword(deps: PasswordDeps, email: string, password: string): Promise<SignInResult> {
  const check = await checkPassword(deps, email, password);
  if (!check.ok) return { status: check.reason };
  return check.login.mustChange ? { status: 'must_change' } : { status: 'signed_in', userId: check.login.userId };
}

/** `wasStarter`: the replaced password was a handed-out one, which never yielded a session of its own. */
export type ChangeResult = { status: 'signed_in'; userId: string; wasStarter: boolean } | { status: 'invalid' | 'locked' | 'expired' | 'same_password' };

export async function changePassword(deps: PasswordDeps, email: string, currentPassword: string, newPassword: string): Promise<ChangeResult> {
  const check = await checkPassword(deps, email, currentPassword);
  if (!check.ok) return { status: check.reason };
  if (newPassword.normalize('NFKC') === currentPassword.normalize('NFKC')) return { status: 'same_password' };
  await deps.store.replacePassword(check.login.userId, await (deps.hash ?? hashPassword)(newPassword));
  return { status: 'signed_in', userId: check.login.userId, wasStarter: check.login.mustChange };
}

export type GrantOutcome = 'added' | 'updated' | 'refused' | 'taken' | 'failed';

/** "erick.smith@x.co" → "Erick Smith": a new member needs some name on the team list. */
export function nameFromEmail(email: string): string {
  const local = email.split('@')[0] ?? '';
  const words = local.split(/[._+-]+/).filter(Boolean).map((w) => w.charAt(0).toUpperCase() + w.slice(1));
  return words.join(' ') || email;
}

/**
 * An admin hands out a starter password, good for `STARTER_TTL_MS`. A person not on the team
 * yet is added as a plain member. Refused: a platform super admin (unless a super admin asks:
 * a tenant admin must not be able to sign in as platform staff) and the AI Agent's service
 * user. One person failing does not stop the rest.
 */
export async function grantPasswordLogins(
  deps: PasswordDeps & { onError?: (email: string, err: unknown) => void },
  by: { userId: string; orgId: string; isSuperAdmin: boolean },
  emails: readonly string[],
  password: string,
): Promise<Array<{ email: string; outcome: GrantOutcome }>> {
  const hash = deps.hash ?? hashPassword;
  const expiresAt = new Date((deps.now ?? (() => new Date()))().getTime() + STARTER_TTL_MS);
  const grantOne = async (email: string): Promise<GrantOutcome> => {
    const member = await deps.store.findMember(by.orgId, email);
    if (member && (member.kind !== 'human' || (member.isSuperAdmin && !by.isSuperAdmin))) return 'refused';
    if (await deps.store.loginExistsElsewhere(by.orgId, email)) return 'taken';
    const userId = member?.userId ?? (await deps.store.addMember(by.orgId, email, nameFromEmail(email))).userId;
    // A hash per person (its own salt), so equal starter passwords do not show as equal rows.
    await deps.store.grant(userId, await hash(password), by.userId, expiresAt);
    return member ? 'updated' : 'added';
  };
  const results: Array<{ email: string; outcome: GrantOutcome }> = [];
  for (const email of [...new Set(emails)]) {
    try {
      results.push({ email, outcome: await grantOne(email) });
    } catch (err) {
      deps.onError?.(email, err);
      results.push({ email, outcome: 'failed' });
    }
  }
  return results;
}
