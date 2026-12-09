/**
 * Who the workspace's owner is. The owner sees every page of the app; everyone else, admins included, sees only the
 * pages for trying the agent (Test calls and Voices). Owners are named by email in OUTREACH_OWNER_EMAILS (comma
 * separated). Until that is set nobody has been singled out, so admins keep every page, as before.
 */
export function ownerEmails(raw: string | undefined): string[] {
  return (raw ?? '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);
}

export function isOwner(raw: string | undefined, user: { email: string; isAdmin: boolean; isSuperAdmin: boolean }): boolean {
  if (user.isSuperAdmin) return true;
  const owners = ownerEmails(raw);
  return owners.length === 0 ? user.isAdmin : owners.includes(user.email.trim().toLowerCase());
}
