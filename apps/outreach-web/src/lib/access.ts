import type { SessionUser } from '@cti/contracts';

/**
 * Who sees what. The workspace's owner (and a super admin) sees every page. Everyone else, admins included, sees
 * only the pages for trying the agent. A server that does not say who the owner is (an older one) leaves admins
 * with every page, as before.
 */
export function hasFullAccess(user: Pick<SessionUser, 'isAdmin' | 'isSuperAdmin' | 'isOwner'> | null | undefined): boolean {
  if (!user) return false;
  return user.isSuperAdmin || (user.isOwner ?? user.isAdmin);
}

/** The page everyone lands on. */
export const HOME_PATH = '/test-calls';
/**
 * The pages open to everyone who is signed in. A seller's conversation (/sellers/<id>) is not in the menu: it is
 * what a link on a Salesforce Task opens, so it stays reachable for whoever follows one.
 */
const OPEN_PATHS: readonly string[] = [HOME_PATH, '/voices', '/sellers'];

const isUnder = (pathname: string, base: string): boolean => pathname === base || pathname.startsWith(`${base}/`);

/**
 * Pure guard for the signed-in layout: where to send someone who opened a page that is not theirs, or null when
 * they may stay. The bare address always goes to the home page.
 */
export function pageGuard(pathname: string, fullAccess: boolean): { to: typeof HOME_PATH } | null {
  if (pathname === '/' || pathname === '') return { to: HOME_PATH };
  if (fullAccess || OPEN_PATHS.some((base) => isUnder(pathname, base))) return null;
  return { to: HOME_PATH };
}
