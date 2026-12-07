import { describe, expect, it } from 'vitest';
import { AuthProviders, PasswordChangeRequest, PasswordSignInRequest } from './session.js';

describe('AuthProviders', () => {
  it('round-trips the sign-in flags; an older server that does not send `password` means off', () => {
    expect(AuthProviders.parse({ salesforce: true, workos: false, password: true })).toEqual({ salesforce: true, workos: false, password: true });
    expect(AuthProviders.parse({ salesforce: true, workos: false })).toEqual({ salesforce: true, workos: false, password: false });
  });
  it('rejects a missing or non-boolean flag', () => {
    expect(AuthProviders.safeParse({ salesforce: true }).success).toBe(false);
    expect(AuthProviders.safeParse({ salesforce: 'yes', workos: false }).success).toBe(false);
  });
});

describe('password sign-in requests', () => {
  it('lowercases and trims the email, and takes any non-empty password to check', () => {
    expect(PasswordSignInRequest.parse({ email: '  Erick@GGHomes.co ', password: 'x' })).toEqual({ email: 'erick@gghomes.co', password: 'x' });
    expect(PasswordSignInRequest.safeParse({ email: 'nope', password: 'x' }).success).toBe(false);
    expect(PasswordSignInRequest.safeParse({ email: 'a@b.co', password: '' }).success).toBe(false);
  });
  it('a new password must be at least ten characters and no longer than two hundred', () => {
    const base = { email: 'a@b.co', currentPassword: 'old' };
    expect(PasswordChangeRequest.safeParse({ ...base, newPassword: 'ninechars' }).success).toBe(false);
    expect(PasswordChangeRequest.safeParse({ ...base, newPassword: 'tencharsok' }).success).toBe(true);
    expect(PasswordChangeRequest.safeParse({ ...base, newPassword: 'x'.repeat(201) }).success).toBe(false);
  });
});
