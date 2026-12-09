import { describe, expect, it } from 'vitest';
import { isOwner, ownerEmails } from './owner.js';

const member = { email: 'rep@gg.co', isAdmin: false, isSuperAdmin: false };
const admin = { email: 'Boss@GG.co', isAdmin: true, isSuperAdmin: false };

describe('workspace owner', () => {
  it('reads the list of owner emails, ignoring spaces, case and empty entries', () => {
    expect(ownerEmails(' Boss@gg.co, ,other@gg.co ')).toEqual(['boss@gg.co', 'other@gg.co']);
    expect(ownerEmails(undefined)).toEqual([]);
  });
  it('until an owner is named, every admin keeps every page and members do not', () => {
    expect(isOwner(undefined, admin)).toBe(true);
    expect(isOwner('', admin)).toBe(true);
    expect(isOwner(undefined, member)).toBe(false);
  });
  it('once an owner is named, only that person is the owner, whatever their case', () => {
    expect(isOwner('boss@gg.co', admin)).toBe(true);
    expect(isOwner('boss@gg.co', { ...admin, email: 'other-admin@gg.co' })).toBe(false);
    expect(isOwner('boss@gg.co', member)).toBe(false);
  });
  it('a super admin always sees everything', () => {
    expect(isOwner('boss@gg.co', { ...member, isSuperAdmin: true })).toBe(true);
  });
});
