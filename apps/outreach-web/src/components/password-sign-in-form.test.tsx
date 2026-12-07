import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '../test/render';
import { respond, stubApi } from '../test/stub-api';
import { PasswordSignInForm } from './password-sign-in-form';
import { SignInPage } from './sign-in-page';

const SIGN_IN = 'POST /api/auth/password/sign-in';
const CHANGE = 'POST /api/auth/password/change';

afterEach(() => vi.unstubAllGlobals());

function setup(routes: Record<string, unknown>, returnTo?: string) {
  const calls = stubApi(routes);
  const assign = vi.fn();
  vi.stubGlobal('location', { ...window.location, assign });
  renderWithProviders(<PasswordSignInForm returnTo={returnTo} />);
  return { calls, assign };
}

async function fillSignIn(email = 'erick@gg.co', password = 'Starter-2026') {
  await userEvent.type(screen.getByLabelText('Email'), email);
  await userEvent.type(screen.getByLabelText('Password'), password);
  await userEvent.click(screen.getByRole('button', { name: 'Sign in with email' }));
}

describe('PasswordSignInForm', () => {
  it('a right password goes on to the usual sign-in callback, keeping the page the person wanted', async () => {
    const { calls, assign } = setup({ [SIGN_IN]: { status: 'signed_in' } }, '/voices');
    await fillSignIn('erick@gg.co', 'my own password');
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/auth/callback?returnTo=%2Fvoices'));
    expect(calls).toEqual([{ url: '/api/auth/password/sign-in', method: 'POST', body: { email: 'erick@gg.co', password: 'my own password' } }]);
  });

  it('shows the server wording for a wrong password and stays on the form', async () => {
    const { assign } = setup({ [SIGN_IN]: respond(401, { error: 'Wrong email or password. After 5 wrong tries, sign-in pauses for 15 minutes.', code: 'INVALID_CREDENTIALS' }) });
    await fillSignIn();
    expect(await screen.findByRole('alert')).toHaveTextContent('Wrong email or password. After 5 wrong tries, sign-in pauses for 15 minutes.');
    expect(assign).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Sign in with email' })).toBeEnabled();
  });

  it('a server fault gets a plain message, not the raw error', async () => {
    setup({ [SIGN_IN]: respond(500, { error: 'relation "outreach_password_logins" does not exist', code: 'INTERNAL' }) });
    await fillSignIn();
    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong. Try again in a minute.');
  });

  it('a starter password leads to choosing a new one, and only that signs the person in', async () => {
    const { calls, assign } = setup({ [SIGN_IN]: { status: 'must_change' }, [CHANGE]: { status: 'signed_in' } });
    await fillSignIn();
    expect(await screen.findByText('That password was a starter. Choose your own to finish signing in.')).toBeInTheDocument();
    expect(assign).not.toHaveBeenCalled();
    await userEvent.type(screen.getByLabelText('New password'), 'a password of my own');
    await userEvent.type(screen.getByLabelText('New password again'), 'a password of my own');
    await userEvent.click(screen.getByRole('button', { name: 'Save password and sign in' }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/auth/callback'));
    expect(calls.at(-1)).toEqual({ url: '/api/auth/password/change', method: 'POST', body: { email: 'erick@gg.co', currentPassword: 'Starter-2026', newPassword: 'a password of my own' } });
  });

  it('catches a short or mistyped new password before asking the server', async () => {
    const { calls } = setup({ [SIGN_IN]: { status: 'must_change' } });
    await fillSignIn();
    await userEvent.type(await screen.findByLabelText('New password'), 'short');
    await userEvent.type(screen.getByLabelText('New password again'), 'short');
    await userEvent.click(screen.getByRole('button', { name: 'Save password and sign in' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Use at least 10 characters.');
    await userEvent.clear(screen.getByLabelText('New password'));
    await userEvent.type(screen.getByLabelText('New password'), 'a password of my own');
    await userEvent.click(screen.getByRole('button', { name: 'Save password and sign in' }));
    expect(screen.getByRole('alert')).toHaveTextContent('The two new passwords do not match.');
    expect(calls).toHaveLength(1);
  });
});

describe('SignInPage with password sign-in', () => {
  it('shows the form under the Salesforce button when the server offers it', async () => {
    stubApi({ 'GET /api/auth/providers': { salesforce: true, workos: false, password: true } });
    renderWithProviders(<SignInPage />);
    expect(await screen.findByLabelText('Password')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign in with Salesforce' })).toBeInTheDocument();
    expect(screen.getByText('Sign in with Salesforce, or with your email and password.')).toBeInTheDocument();
  });

  it('with only password sign-in on, shows the form and no "not configured" message', async () => {
    stubApi({ 'GET /api/auth/providers': { salesforce: false, workos: false, password: true } });
    renderWithProviders(<SignInPage />);
    expect(await screen.findByLabelText('Password')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Sign in with Salesforce' })).not.toBeInTheDocument();
  });

  it('an older server that does not mention password shows no form', async () => {
    stubApi({ 'GET /api/auth/providers': { salesforce: true, workos: false } });
    renderWithProviders(<SignInPage />);
    await screen.findByRole('button', { name: 'Sign in with Salesforce' });
    expect(screen.queryByLabelText('Password')).not.toBeInTheDocument();
  });
});
