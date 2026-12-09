import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { renderWithRouter } from '../test/render';
import { stubApi } from '../test/stub-api';
import userEvent from '@testing-library/user-event';
import { MainNav, SALESFORCE_DOWN_HINT, Wordmark, WorkspaceBlock } from './app-nav';

afterEach(() => vi.unstubAllGlobals());

describe('Wordmark', () => {
  it('is a link to the home page named Lead Specialist, marked with the money key, and never says Outreach', async () => {
    renderWithRouter(<Wordmark />);
    const link = await screen.findByRole('link', { name: 'Lead Specialist' });
    expect(link).toHaveAttribute('href', '/test-calls');
    expect(link.querySelector('svg[data-mark="money-key"]')).toBeInTheDocument();
    expect(link).not.toHaveTextContent(/outreach/i);
  });
});

describe('WorkspaceBlock', () => {
  it('names the workspace and opens a menu where adding another organization is not available yet', async () => {
    const user = userEvent.setup();
    renderWithRouter(<WorkspaceBlock />);
    await user.click(await screen.findByRole('button', { name: 'Workspace: GG Homes. Open workspace menu' }));
    const menu = await screen.findByRole('menu');
    expect(within(menu).getByRole('menuitem', { name: 'GG Homes' })).toBeInTheDocument();
    expect(within(menu).getByRole('menuitem', { name: /Add another organization/ })).toHaveAttribute('aria-disabled', 'true');
  });
});

const CONNECTION = 'GET /api/connections/salesforce';
const connection = (connected: boolean) => ({ configured: true, connected, status: connected ? 'connected' : 'broken', instanceUrl: null, username: null, connectedAt: null, lastError: null, fieldMap: null });
const linkNames = () => screen.getAllByRole('link').map((a) => a.textContent);

describe('MainNav', () => {
  it('gives the owner every page: Build, AI calls and Workspace', async () => {
    renderWithRouter(<MainNav />, { isAdmin: true, isOwner: true });
    await screen.findByRole('link', { name: 'Settings' });
    const group = (name: string) => within(screen.getByRole('group', { name })).getAllByRole('link').map((a) => a.textContent);
    expect(group('Build')).toEqual(['Test calls', 'Voices']);
    expect(group('AI calls')).toEqual(['Agent prompts', 'Campaigns', 'Needs review', 'Preview a call']);
    expect(group('Workspace')).toEqual(['Team', 'Settings']);
  });

  it('keeps each page on its address and icon', async () => {
    renderWithRouter(<MainNav />, { isAdmin: true });
    const expected: Array<[string, string, string]> = [
      ['Preview a call', '/test-record', 'svg.lucide-flask-conical'],
      ['Voices', '/voices', 'svg.lucide-audio-lines'],
      ['Agent prompts', '/settings/agent-prompt', 'svg.lucide-scroll-text'],
    ];
    for (const [name, href, icon] of expected) {
      const link = await screen.findByRole('link', { name });
      expect(link).toHaveAttribute('href', href);
      expect(link.querySelector(icon)).toBeInTheDocument();
    }
  });

  it('everyone else, other admins included, sees only Test calls and Voices, and no heading left empty', async () => {
    for (const opts of [{}, { isAdmin: true, isOwner: false }]) {
      const view = renderWithRouter(<MainNav />, opts);
      await screen.findByRole('link', { name: 'Voices' });
      expect(linkNames()).toEqual(['Test calls', 'Voices']);
      expect(screen.getAllByRole('group').map((g) => g.getAttribute('aria-label'))).toEqual(['Build']);
      view.unmount();
    }
  });

  it('an admin keeps every page while the server does not say who the owner is', async () => {
    renderWithRouter(<MainNav />, { isAdmin: true });
    await screen.findByRole('link', { name: 'Settings' });
    expect(linkNames()).toEqual(['Test calls', 'Voices', 'Agent prompts', 'Campaigns', 'Needs review', 'Preview a call', 'Team', 'Settings']);
  });

  it('the inbound test-calls page is not in the menu for anyone, for now', async () => {
    renderWithRouter(<MainNav />, { isAdmin: true });
    await screen.findByRole('link', { name: 'Settings' });
    expect(document.querySelector('a[href="/testing"]')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /testing/i })).not.toBeInTheDocument();
  });

  it('while the Salesforce connection is off, marks exactly the pages that run on it as moving to crm1', async () => {
    stubApi({ [CONNECTION]: connection(false) });
    renderWithRouter(<MainNav />, { isAdmin: true });
    const marks = await screen.findAllByRole('img', { name: SALESFORCE_DOWN_HINT });
    expect(marks.map((m) => m.closest('a')?.getAttribute('href'))).toEqual(['/campaigns', '/review', '/test-record']);
    expect(SALESFORCE_DOWN_HINT).toBe('Moving to our new CRM, crm1');
  });

  it('marks nothing while Salesforce works, and nothing when the status cannot be read', async () => {
    stubApi({ [CONNECTION]: connection(true) });
    const first = renderWithRouter(<MainNav />, { isAdmin: true });
    await screen.findByRole('link', { name: 'Settings' });
    await waitFor(() => expect(vi.mocked(fetch)).toHaveBeenCalled());
    expect(screen.queryByRole('img', { name: SALESFORCE_DOWN_HINT })).not.toBeInTheDocument();
    first.unmount();
    stubApi({});
    renderWithRouter(<MainNav />, { isAdmin: true });
    await screen.findByRole('link', { name: 'Settings' });
    await waitFor(() => expect(vi.mocked(fetch)).toHaveBeenCalled());
    expect(screen.queryByRole('img', { name: SALESFORCE_DOWN_HINT })).not.toBeInTheDocument();
  });
});
