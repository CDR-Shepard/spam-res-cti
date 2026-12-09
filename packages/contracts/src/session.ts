import { z } from 'zod';
import { Tenant } from './tenant.js';

/** The session bearer's identity as the product sees it. Service users never appear here. */
export const SessionUser = z.object({
  userId: z.string(),
  orgId: z.string(),
  email: z.string(),
  displayName: z.string().nullable(),
  isAdmin: z.boolean(),
  isSuperAdmin: z.boolean(),
  /** The workspace's owner: sees every page. Everyone else sees only the pages for trying the agent. Absent = not known (older server). */
  isOwner: z.boolean().optional(),
  kind: z.literal('human'),
});
export type SessionUser = z.infer<typeof SessionUser>;

export const SessionResponse = z.object({
  token: z.string(),
  expiresAt: z.string().datetime(),
  user: SessionUser,
  tenant: Tenant,
});
export type SessionResponse = z.infer<typeof SessionResponse>;

export const MeResponse = z.object({ user: SessionUser, tenant: Tenant });
export type MeResponse = z.infer<typeof MeResponse>;

/** GET /api/auth/providers — which sign-in buttons the web shows. */
export const AuthProviders = z.object({ salesforce: z.boolean(), workos: z.boolean(), password: z.boolean().default(false) });
export type AuthProviders = z.infer<typeof AuthProviders>;

/** A password a person may choose for themselves: long enough, and short enough to hash safely. */
export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 200;
export const NewPassword = z.string().min(PASSWORD_MIN_LENGTH).max(PASSWORD_MAX_LENGTH);

const SignInEmail = z.string().trim().toLowerCase().email().max(320);

/** POST /api/auth/password/sign-in. */
export const PasswordSignInRequest = z.object({ email: SignInEmail, password: z.string().min(1).max(PASSWORD_MAX_LENGTH) });
export type PasswordSignInRequest = z.infer<typeof PasswordSignInRequest>;

/** POST /api/auth/password/change: also how a person replaces the password an admin handed out. */
export const PasswordChangeRequest = z.object({ email: SignInEmail, currentPassword: z.string().min(1).max(PASSWORD_MAX_LENGTH), newPassword: NewPassword });
export type PasswordChangeRequest = z.infer<typeof PasswordChangeRequest>;

/**
 * Both password routes answer with this. `signed_in`: the session handoff cookie is set, so
 * the browser goes to /auth/callback. `must_change`: the password is right but was handed
 * out by an admin, so no session exists until the person has chosen their own.
 */
export const PasswordSignInResponse = z.object({ status: z.enum(['signed_in', 'must_change']) });
export type PasswordSignInResponse = z.infer<typeof PasswordSignInResponse>;
