import { TestSetupListResponse, TestSetupResponse, TestSetupVersionsResponse, type TestSetup, type TestSetupVersion } from '@cti/contracts';
import { api, apiEmpty, json } from './api';

export const testSetupKeys = {
  list: ['test-setups', 'list'] as const,
  versions: (id: string) => ['test-setups', 'versions', id] as const,
};

export async function listTestSetups(): Promise<TestSetup[]> {
  return (await api('/api/test-setups', TestSetupListResponse)).setups;
}
const one = async (path: string, method: string, body?: unknown, keepalive = false): Promise<TestSetup> =>
  (await api(path, TestSetupResponse, { method, body: body === undefined ? undefined : json(body), keepalive })).setup;

/** A new setup, saved at once as version 1. */
export const createTestSetup = (input: { name: string; voiceId: string | null; prompt: string }) => one('/api/test-setups', 'POST', input);
/** Saves the working copy (what is in the editor), or the name. `keepalive` lets the request finish after the tab closes. */
export const updateTestSetup = (id: string, change: { name?: string; voiceId?: string | null; prompt?: string }, keepalive = false) => one(`/api/test-setups/${id}`, 'PATCH', change, keepalive);
/** Keeps the working copy as the next numbered version. */
export const saveTestSetupVersion = (id: string) => one(`/api/test-setups/${id}/versions`, 'POST', {});
/** Puts an old version back as the working copy. */
export const restoreTestSetupVersion = (id: string, number: number) => one(`/api/test-setups/${id}/restore`, 'POST', { number });
export const deleteTestSetup = (id: string) => apiEmpty(`/api/test-setups/${id}`, { method: 'DELETE' });
export async function listTestSetupVersions(id: string): Promise<TestSetupVersion[]> {
  return (await api(`/api/test-setups/${id}/versions`, TestSetupVersionsResponse)).versions;
}

const CHOSEN_KEY = 'lead-specialist.test-calls.setup';
/** The setup the person last worked in, so a reload opens it again. */
export const chosenSetup = {
  get: (): string | null => { try { return window.localStorage.getItem(CHOSEN_KEY); } catch { return null; } },
  set: (id: string | null): void => {
    try { if (id) window.localStorage.setItem(CHOSEN_KEY, id); else window.localStorage.removeItem(CHOSEN_KEY); } catch { /* private mode: the choice just is not kept */ }
  },
};

/**
 * Where the editor stands: "Version 3" when it is the newest saved version word for word, "Version 1 of 3" after
 * going back to an older one, and "unsaved changes" when no version holds what is in it.
 */
export function versionWords(setup: Pick<TestSetup, 'version' | 'matches'>, pending = false): string {
  if (pending || setup.matches === null) return `Version ${setup.version} · unsaved changes`;
  return setup.matches === setup.version ? `Version ${setup.version}` : `Version ${setup.matches} of ${setup.version}`;
}
