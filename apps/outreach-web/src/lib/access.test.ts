import { describe, expect, it } from 'vitest';
import { hasFullAccess, pageGuard } from './access';

const user = (over: object = {}) => ({ isAdmin: false, isSuperAdmin: false, ...over });

describe('hasFullAccess', () => {
  it('is the owner and a super admin, and nobody who is signed out', () => {
    expect(hasFullAccess(user({ isOwner: true }))).toBe(true);
    expect(hasFullAccess(user({ isSuperAdmin: true, isOwner: false }))).toBe(true);
    expect(hasFullAccess(null)).toBe(false);
  });
  it('is not another admin once the server says who the owner is', () => {
    expect(hasFullAccess(user({ isAdmin: true, isOwner: false }))).toBe(false);
    expect(hasFullAccess(user({ isOwner: false }))).toBe(false);
  });
  it('falls back to admins when the server does not say', () => {
    expect(hasFullAccess(user({ isAdmin: true }))).toBe(true);
    expect(hasFullAccess(user())).toBe(false);
  });
});

describe('pageGuard', () => {
  it('sends the bare address to Test calls for everyone', () => {
    expect(pageGuard('/', true)).toEqual({ to: '/test-calls' });
    expect(pageGuard('/', false)).toEqual({ to: '/test-calls' });
  });
  it('lets everyone stay on Test calls, Voices and a seller link from Salesforce', () => {
    for (const path of ['/test-calls', '/voices', '/sellers/00Q5e00000AbCdE']) expect(pageGuard(path, false)).toBeNull();
  });
  it('sends anyone without full access away from every other page', () => {
    for (const path of ['/campaigns', '/campaigns/abc', '/review', '/team', '/settings/agent-prompt', '/settings/connections', '/test-record', '/testing', '/voices-admin']) {
      expect(pageGuard(path, false)).toEqual({ to: '/test-calls' });
    }
  });
  it('lets the owner stay anywhere', () => {
    for (const path of ['/campaigns/abc', '/team', '/settings/connections']) expect(pageGuard(path, true)).toBeNull();
  });
});
