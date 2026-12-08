import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { renderWithRouter } from '../test/render';
import { stubApi } from '../test/stub-api';
import { MainNav, SALESFORCE_DOWN_HINT, Wordmark } from './app-nav';

afterEach(() => vi.unstubAllGlobals());

describe('Wordmark', () => {
  it('is a link to the dashboard named Lead Specialist, marked with a headset, and never says Outreach', async () => {
    renderWithRouter(<Wordmark />);
    const link = await screen.findByRole('link', { name: 'Lead Specialist' });
    expect(link).toHaveAttribute('href', '/');
    expect(link.querySelector('svg.lucide-headset')).toBeInTheDocument();
    expect(link).not.toHaveTextContent(/outreach/i);
  });
});

const CONNECTION = 'GET /api/connections/salesforce';
const connection = (connected: boolean) => ({ configured: true, connected, status: connected ? 'connected' : 'broken', instanceUrl: null, username: null, connectedAt: null, lastError: null, fieldMap: null });
const linkNames = () => screen.getAllByRole('link').map((a) => a.textContent);

describe('MainNav', () => {
  it('groups an admin\'s pages by which calls they are about, under plain headings', async () => {
    renderWithRouter(<MainNav />, { isAdmin: true });
    await screen.findByRole('link', { name: 'Settings' });
    const group = (name: string) => within(screen.getByRole('group', { name })).getAllByRole('link').map((a) => a.textContent);
    expect(group('Outbound calls')).toEqual(['Campaigns', 'Needs review', 'Preview a call']);
    expect(group('Inbound calls')).toEqual(['Voice picker', 'Test calls']);
    expect(group('Inbound & outbound')).toEqual(['Agent prompts']);
    expect(group('Workspace')).toEqual(['Team', 'Settings']);
    expect(linkNames()).toEqual(['Dashboard', 'Campaigns', 'Needs review', 'Preview a call', 'Voice picker', 'Test calls', 'Agent prompts', 'Team', 'Settings']);
  });

  it('keeps each page on its address and icon', async () => {
    renderWithRouter(<MainNav />, { isAdmin: true });
    const expected: Array<[string, string, string]> = [
      ['Preview a call', '/test-record', 'svg.lucide-flask-conical'],
      ['Voice picker', '/voices', 'svg.lucide-audio-lines'],
      ['Agent prompts', '/settings/agent-prompt', 'svg.lucide-scroll-text'],
    ];
    for (const [name, href, icon] of expected) {
      const link = await screen.findByRole('link', { name });
      expect(link).toHaveAttribute('href', href);
      expect(link.querySelector(icon)).toBeInTheDocument();
    }
  });

  it('someone who is not an admin sees no admin page, and no heading left empty', async () => {
    renderWithRouter(<MainNav />);
    await screen.findByRole('link', { name: 'Settings' });
    expect(linkNames()).toEqual(['Dashboard', 'Campaigns', 'Needs review', 'Voice picker', 'Test calls', 'Team', 'Settings']);
    expect(screen.queryByRole('group', { name: 'Inbound & outbound' })).not.toBeInTheDocument();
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
