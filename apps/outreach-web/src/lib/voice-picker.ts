/** A phone voice the inbound agent (Alex) can use, with its sample clip under /voices. */
export interface Voice { id: string; name: string }

/** The American women's voices offered for Alex, A to Z. Each id is also the clip's file name: /voices/<id>.mp3. */
export const VOICES: readonly Voice[] = [
  'Anna', 'Brynne', 'Chloe', 'Cimo', 'Cleo', 'Della', 'Emily', 'Evie', 'Grace', 'Hailey',
  'Julia', 'Kate', 'Kathrine', 'Leland', 'Lily', 'Marissa', 'Merritt', 'Mia', 'Myra', 'Nia',
  'Nina', 'Nyla', 'Paola', 'Rita', 'Siren', 'Sloane', 'Susan', 'Tamsin', 'Victoria', 'Zuri',
].map((name) => ({ id: name.toLowerCase(), name }));

export const MAX_PICKS = 3;
export const PICKS_STORAGE_KEY = 'lead-specialist-voice-picks-v1';

export const clipUrl = (id: string): string => `/voices/${id}.mp3`;

const KNOWN_IDS = new Set(VOICES.map((v) => v.id));

/** What was saved on this device, kept to known voices and the pick limit. Anything unreadable counts as no picks. */
export function loadPicks(): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(PICKS_STORAGE_KEY) ?? '[]');
    if (!Array.isArray(saved)) return [];
    return saved.filter((id): id is string => typeof id === 'string' && KNOWN_IDS.has(id)).slice(0, MAX_PICKS);
  } catch {
    return [];
  }
}

/** Saving is a convenience; a browser that refuses storage still lets the listener pick and copy. */
export function savePicks(picks: readonly string[]): void {
  try {
    localStorage.setItem(PICKS_STORAGE_KEY, JSON.stringify(picks));
  } catch {
    // Storage is unavailable (private window, blocked site data): the picks stay on screen for this visit.
  }
}

/** Adds the voice, or removes it when it is already picked. `null` means the limit is reached and nothing changed. */
export function togglePick(picks: readonly string[], id: string): string[] | null {
  if (picks.includes(id)) return picks.filter((p) => p !== id);
  if (picks.length >= MAX_PICKS) return null;
  return [...picks, id];
}

const nameOf = (id: string): string => VOICES.find((v) => v.id === id)?.name ?? id;

export const pickLabels = (picks: readonly string[]): string[] => picks.map((id, i) => `${i + 1}. ${nameOf(id)}`);

/** The one line a listener sends back. */
export const picksMessage = (picks: readonly string[]): string => `My favorite voices for Alex: ${pickLabels(picks).join(', ')}`;
