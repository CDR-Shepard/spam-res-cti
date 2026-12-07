import { z } from 'zod';
import { NewPassword } from './session.js';

export const ROLE_SLUGS = ['admin', 'member'] as const;
export const RoleSlug = z.enum(ROLE_SLUGS);
export type RoleSlug = z.infer<typeof RoleSlug>;

export const TeamMember = z.object({
  id: z.string(),
  email: z.string(),
  displayName: z.string().nullable(),
  isAdmin: z.boolean(),
  powerDialerEnabled: z.boolean(),
  /** True once the user has signed in to the product (WorkOS id linked). */
  signedIn: z.boolean(),
});
export type TeamMember = z.infer<typeof TeamMember>;

export const TeamResponse = z.object({ members: z.array(TeamMember) });
export type TeamResponse = z.infer<typeof TeamResponse>;

export const InviteRequest = z.object({
  email: z.string().trim().toLowerCase().email(),
  role: RoleSlug.default('member'),
});
export type InviteRequest = z.infer<typeof InviteRequest>;

export const Invite = z.object({
  id: z.string(),
  email: z.string(),
  role: RoleSlug.nullable(),
  state: z.enum(['pending', 'accepted', 'expired', 'revoked']),
  expiresAt: z.string(),
});
export type Invite = z.infer<typeof Invite>;

export const InvitesResponse = z.object({ invites: z.array(Invite) });
export type InvitesResponse = z.infer<typeof InvitesResponse>;

export const UpdateTeamMemberRequest = z.object({ isAdmin: z.boolean() });
export type UpdateTeamMemberRequest = z.infer<typeof UpdateTeamMemberRequest>;

/** How many people one POST /api/team/password-logins may cover. */
export const PASSWORD_LOGINS_MAX = 25;

/**
 * POST /api/team/password-logins (admins): give these people an email and password sign-in.
 * A person not on the team yet is added as a member. The password is a starter: each person
 * must replace it the first time they sign in.
 */
export const PasswordLoginsRequest = z.object({
  emails: z.array(z.string().trim().toLowerCase().email().max(320)).min(1).max(PASSWORD_LOGINS_MAX),
  password: NewPassword,
});
export type PasswordLoginsRequest = z.infer<typeof PasswordLoginsRequest>;

/**
 * `added`: a new team member. `updated`: someone already on the team. `refused`: an account an admin may
 * not set a password for (platform staff, the AI Agent). `taken`: the address already signs in to another
 * workspace with a password. `failed`: this one could not be saved; the others were.
 */
export const PASSWORD_LOGIN_OUTCOMES = ['added', 'updated', 'refused', 'taken', 'failed'] as const;
export const PasswordLoginResult = z.object({ email: z.string(), outcome: z.enum(PASSWORD_LOGIN_OUTCOMES) });
export type PasswordLoginResult = z.infer<typeof PasswordLoginResult>;

export const PasswordLoginsResponse = z.object({ results: z.array(PasswordLoginResult) });
export type PasswordLoginsResponse = z.infer<typeof PasswordLoginsResponse>;
