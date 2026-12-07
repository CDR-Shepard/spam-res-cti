import { afterEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from '@tanstack/react-router';
import { render, screen, waitFor } from '@testing-library/react';
import { AuthContext, type AuthContextValue } from '../lib/auth';
import { needsSalesforce } from '../lib/salesforce-status';
import { stubApi } from '../test/stub-api';
import { SalesforceNotice } from './salesforce-notice';

const CONNECTION = 'GET /api/connections/salesforce';
const connection = (connected: boolean) => ({ configured: true, connected, status: connected ? 'connected' : 'broken', instanceUrl: null, username: null, connectedAt: null, lastError: null, fieldMap: null });
const NOTICE = 'This page won’t work right now.';

afterEach(() => vi.unstubAllGlobals());

function renderAt(path: string, isAdmin = false) {
  const tenant = { id: 'O1', name: 'GG Homes', slug: 'gg-homes', timezone: 'America/Los_Angeles', status: 'active' as const };
  const auth: AuthContextValue = {
    user: { userId: 'U1', orgId: 'O1', email: 'rep@gg.co', displayName: 'Rep', isAdmin, isSuperAdmin: false, kind: 'human' },
    tenant, activeTenant: tenant, isAuthenticated: true, restoring: false,
    startSignIn: () => {}, completeHandoff: async () => true, signOut: async () => {}, switchTenant: () => {},
  };
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createRouter({
    routeTree: createRootRoute({ component: () => <><SalesforceNotice /><p>page</p></>, notFoundComponent: () => <><SalesforceNotice /><p>page</p></> }),
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  return render(<QueryClientProvider client={qc}><AuthContext.Provider value={auth}><RouterProvider router={router} /></AuthContext.Provider></QueryClientProvider>);
}

describe('needsSalesforce', () => {
  it('is true for the pages that read or act on Salesforce, and their sub-pages, and nothing else', () => {
    for (const path of ['/campaigns', '/campaigns/new', '/campaigns/abc', '/review', '/sellers/006xx', '/test-record']) expect(needsSalesforce(path)).toBe(true);
    for (const path of ['/', '/team', '/voices', '/settings/connections', '/settings/agent-prompt', '/testing', '/reviews', '/campaignsx']) expect(needsSalesforce(path)).toBe(false);
  });
});

describe('SalesforceNotice', () => {
  it('on a Salesforce page while the connection is down, says the page will not work and that an admin has to reconnect', async () => {
    stubApi({ [CONNECTION]: connection(false) });
    renderAt('/campaigns');
    const notice = await screen.findByRole('status');
    expect(notice).toHaveTextContent(`${NOTICE} It needs Salesforce, and the Salesforce connection is down. An admin has to reconnect it in Settings.`);
    expect(screen.queryByRole('link', { name: 'Settings' })).not.toBeInTheDocument();
  });

  it('gives an admin the link to Settings', async () => {
    stubApi({ [CONNECTION]: connection(false) });
    renderAt('/test-record', true);
    expect(await screen.findByRole('link', { name: 'Settings' })).toHaveAttribute('href', '/settings/connections');
  });

  it('says nothing on a page that does not need Salesforce', async () => {
    const calls = stubApi({ [CONNECTION]: connection(false) });
    renderAt('/voices');
    await screen.findByText('page');
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('says nothing while Salesforce works, or when the status cannot be read', async () => {
    const working = stubApi({ [CONNECTION]: connection(true) });
    const first = renderAt('/campaigns');
    await waitFor(() => expect(working).toHaveLength(1));
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    first.unmount();
    const failing = stubApi({});
    renderAt('/campaigns');
    await waitFor(() => expect(failing).toHaveLength(1));
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
});
