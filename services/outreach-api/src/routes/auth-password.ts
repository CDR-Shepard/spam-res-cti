/**
 * Email and password sign-in, for people who do not use Salesforce. Both routes answer JSON
 * (the sign-in page posts to them) and, on success, leave the same short-lived handoff
 * cookie every other provider leaves: the page then goes to /auth/callback as usual.
 * A starter password (one an admin handed out) never yields a session: the person must
 * replace it through /auth/password/change first.
 */
import type { FastifyInstance, FastifyReply } from 'fastify';
import { ServiceUserSessionError, SuspendedTenantError, revokeAllSessionsForUser } from '@cti/auth';
import { PasswordChangeRequest, PasswordSignInRequest, type PasswordSignInResponse } from '@cti/contracts';
import { setHandoffCookie } from '../auth/handoff.js';
import { LOCK_MS, MAX_FAILED_ATTEMPTS, changePassword, signInWithPassword, type PasswordDeps } from '../auth/password-login.js';
import type { AppConfig } from '../config.js';
import { sendError } from '../http/errors.js';

export interface PasswordAuthDeps {
  cfg: AppConfig;
  passwords: PasswordDeps;
}

/** Per address, on top of the per-login lock: slows guessing across many emails from one place. */
const PASSWORD_RATE_LIMIT = { max: 10, timeWindow: '1 minute' };
const LOCK_MINUTES = Math.round(LOCK_MS / 60_000);

/** Said for a wrong password, an unknown email AND a locked login alike, so the answer never tells which emails have a login. */
const INVALID = `Wrong email or password. After ${MAX_FAILED_ATTEMPTS} wrong tries, sign-in pauses for ${LOCK_MINUTES} minutes.`;
const REFUSALS = {
  invalid: [401, 'INVALID_CREDENTIALS', INVALID],
  locked: [401, 'INVALID_CREDENTIALS', INVALID],
  expired: [401, 'STARTER_EXPIRED', 'That starter password has expired. Ask an admin for a new one.'],
  same_password: [400, 'SAME_PASSWORD', 'Choose a password different from the one you were given.'],
} as const;

function refuse(reply: FastifyReply, reason: keyof typeof REFUSALS): FastifyReply {
  const [status, code, message] = REFUSALS[reason];
  return sendError(reply, status, code, message);
}

async function handOff(reply: FastifyReply, cfg: AppConfig, userId: string): Promise<FastifyReply> {
  try {
    await setHandoffCookie(reply, cfg, userId);
  } catch (err) {
    if (err instanceof SuspendedTenantError) return sendError(reply, 403, 'TENANT_SUSPENDED', 'This workspace is suspended. Contact support.');
    if (err instanceof ServiceUserSessionError) return sendError(reply, 403, 'FORBIDDEN', 'This account cannot sign in.');
    throw err;
  }
  return reply.send({ status: 'signed_in' } satisfies PasswordSignInResponse);
}

export async function registerPasswordAuthRoutes(app: FastifyInstance, deps: PasswordAuthDeps): Promise<void> {
  const { cfg, passwords } = deps;

  app.post('/auth/password/sign-in', { config: { rateLimit: PASSWORD_RATE_LIMIT } }, async (req, reply) => {
    const body = PasswordSignInRequest.safeParse(req.body);
    // A malformed email can match nobody: the same answer as a wrong password, not a hint about the form.
    if (!body.success) return refuse(reply, 'invalid');
    const result = await signInWithPassword(passwords, body.data.email, body.data.password);
    if (result.status === 'must_change') return reply.send({ status: 'must_change' } satisfies PasswordSignInResponse);
    if (result.status !== 'signed_in') {
      req.log.info({ outcome: result.status }, 'password sign-in refused');
      return refuse(reply, result.status);
    }
    return handOff(reply, cfg, result.userId);
  });

  app.post('/auth/password/change', { config: { rateLimit: PASSWORD_RATE_LIMIT } }, async (req, reply) => {
    const body = PasswordChangeRequest.safeParse(req.body);
    if (!body.success) {
      const newPasswordIssue = body.error.issues.some((i) => i.path[0] === 'newPassword');
      if (newPasswordIssue) return sendError(reply, 400, 'WEAK_PASSWORD', 'Use at least 10 characters for the new password.');
      return refuse(reply, 'invalid');
    }
    const result = await changePassword(passwords, body.data.email, body.data.currentPassword, body.data.newPassword);
    if (result.status !== 'signed_in') {
      req.log.info({ outcome: result.status }, 'password change refused');
      return refuse(reply, result.status);
    }
    // Whoever was signed in under the old password is signed out. A starter password never yielded a session, so replacing
    // one revokes nothing: the person's Salesforce sessions (the softphone shares the table) must not be cut off.
    if (!result.wasStarter) await revokeAllSessionsForUser(result.userId);
    return handOff(reply, cfg, result.userId);
  });
}
