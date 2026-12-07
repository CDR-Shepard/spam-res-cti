import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '../test/render';
import { respond, stubApi } from '../test/stub-api';
import { PasswordLoginsCard, parseEmails } from './password-logins-card';
import { TeamPage } from './team-page';

const GRANT = 'POST /api/team/password-logins';
afterEach(() => vi.unstubAllGlobals());

async function fill(emails: string, password: string) {
  if (emails) await userEvent.type(screen.getByLabelText('Email addresses'), emails);
  if (password) await userEvent.type(screen.getByLabelText('Starter password'), password);
  await userEvent.click(screen.getByRole('button', { name: 'Set up sign-in' }));
}

describe('parseEmails', () => {
  it('takes lines, commas and spaces, lowercases, and drops repeats', () => {
    expect(parseEmails(' Erick@GG.co\nscott@gg.co, mark@gg.co  erick@gg.co;\n')).toEqual(['erick@gg.co', 'scott@gg.co', 'mark@gg.co']);
    expect(parseEmails('  \n ')).toEqual([]);
  });
});

describe('PasswordLoginsCard', () => {
  it('sends the people and the starter password once, says what happened to each, and clears the form', async () => {
    const calls = stubApi({ [GRANT]: { results: [{ email: 'erick@gg.co', outcome: 'updated' }, { email: 'phil@gg.co', outcome: 'added' }] } });
    renderWithProviders(<PasswordLoginsCard />, { isAdmin: true });
    await fill('Erick@gg.co{enter}phil@gg.co', 'Starter-2026');
    const result = await screen.findByRole('list', { name: 'Result' });
    expect(result).toHaveTextContent('erick@gg.coAlready on the team. Can sign in with this password now.');
    expect(result).toHaveTextContent('phil@gg.coAdded to the team. Can sign in now.');
    expect(calls).toEqual([{ url: '/api/team/password-logins', method: 'POST', body: { emails: ['erick@gg.co', 'phil@gg.co'], password: 'Starter-2026' } }]);
    await waitFor(() => expect(screen.getByLabelText('Starter password')).toHaveValue(''));
    expect(screen.getByLabelText('Email addresses')).toHaveValue('');
  });

  it('catches no emails, a bad address and a short password before asking the server', async () => {
    const calls = stubApi({});
    renderWithProviders(<PasswordLoginsCard />, { isAdmin: true });
    await fill('', 'Starter-2026');
    expect(screen.getByRole('alert')).toHaveTextContent('Enter at least one email address.');
    await fill('erick@', '');
    expect(screen.getByRole('alert')).toHaveTextContent('Not an email address: erick@');
    await userEvent.clear(screen.getByLabelText('Email addresses'));
    await userEvent.clear(screen.getByLabelText('Starter password'));
    await fill('erick@gg.co', 'short');
    expect(screen.getByRole('alert')).toHaveTextContent('The starter password needs at least 10 characters.');
    expect(calls).toHaveLength(0);
  });

  it('shows the server refusal and keeps what was typed', async () => {
    stubApi({ [GRANT]: respond(403, { error: 'Admin access required', code: 'ADMIN_ONLY' }) });
    renderWithProviders(<PasswordLoginsCard />, { isAdmin: true });
    await fill('erick@gg.co', 'Starter-2026');
    expect(await screen.findByRole('alert')).toHaveTextContent('Admin access required');
    expect(screen.getByLabelText('Email addresses')).toHaveValue('erick@gg.co');
  });
});

describe('TeamPage', () => {
  const routes = { 'GET /api/team': { members: [] }, 'GET /api/team/invites': { invites: [] } };
  it('shows the card to admins only', async () => {
    stubApi(routes);
    const admin = renderWithProviders(<TeamPage />, { isAdmin: true });
    expect(await screen.findByText('Email and password sign-in')).toBeInTheDocument();
    admin.unmount();
    renderWithProviders(<TeamPage />, { isAdmin: false });
    await screen.findByText('Members');
    expect(screen.queryByText('Email and password sign-in')).not.toBeInTheDocument();
  });
});
