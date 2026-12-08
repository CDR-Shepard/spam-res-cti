import { VOICE_CATALOG, VOICE_PICKS_MAX, VoicePicksEveryoneResponse, VoicePicksResponse, type CatalogVoice, type VoicePicksPerson } from '@cti/contracts';
import { api, json } from './api';

/** A phone voice the inbound agent (Alex) can use; the list is shared with the server (Test calls imports a chosen voice into Retell). */
export type Voice = CatalogVoice;

export const VOICES: readonly Voice[] = VOICE_CATALOG;

/** Several voices share a first name, so buttons, picks and the message name a voice with its style. */
export const voiceLabel = (voice: Voice): string => `${voice.name} (${voice.style})`;

export const MAX_PICKS = VOICE_PICKS_MAX;

export const clipUrl = (id: string): string => `/voices/${id}.mp3`;

const KNOWN_IDS = new Set(VOICES.map((v) => v.id));

/** What the server holds, kept to voices this page still lists (a voice dropped from the page is not shown as a pick). */
export const knownPicks = (picks: readonly string[]): string[] => picks.filter((id) => KNOWN_IDS.has(id)).slice(0, MAX_PICKS);

export const voicePicksKeys = { mine: ['voice-picks', 'mine'] as const, everyone: ['voice-picks', 'everyone'] as const };

/** The signed-in person's own stars, kept on the server so an admin can see who picked which. */
export async function getMyPicks(): Promise<string[]> {
  return (await api('/api/voice-picks', VoicePicksResponse)).picks;
}

export async function saveMyPicks(picks: readonly string[]): Promise<string[]> {
  return (await api('/api/voice-picks', VoicePicksResponse, { method: 'PUT', body: json({ picks }) })).picks;
}

/** Admins: everyone who starred at least one voice. */
export async function getEveryonesPicks(): Promise<VoicePicksPerson[]> {
  return (await api('/api/voice-picks/everyone', VoicePicksEveryoneResponse)).people;
}

/** Adds the voice, or removes it when it is already picked. `null` means the limit is reached and nothing changed. */
export function togglePick(picks: readonly string[], id: string): string[] | null {
  if (picks.includes(id)) return picks.filter((p) => p !== id);
  if (picks.length >= MAX_PICKS) return null;
  return [...picks, id];
}

const labelOf = (id: string): string => { const voice = VOICES.find((v) => v.id === id); return voice ? voiceLabel(voice) : id; };

export const pickLabels = (picks: readonly string[]): string[] => picks.map((id, i) => `${i + 1}. ${labelOf(id)}`);

export const labelOfVoice = labelOf;

/** How many people starred each voice, most starred first (ties in the page's own order); voices nobody starred are left out. */
export function tallyPicks(people: readonly VoicePicksPerson[]): Array<{ id: string; label: string; count: number }> {
  const counts = new Map<string, number>();
  for (const person of people) for (const id of new Set(person.picks)) counts.set(id, (counts.get(id) ?? 0) + 1);
  const order = (id: string): number => { const i = VOICES.findIndex((v) => v.id === id); return i === -1 ? VOICES.length : i; };
  return [...counts.entries()]
    .map(([id, count]) => ({ id, label: labelOf(id), count }))
    .sort((a, b) => b.count - a.count || order(a.id) - order(b.id));
}
