/** One thing said on a call that is still going. */
export interface LiveLine { role: 'agent' | 'user'; content: string }

const isSpoken = (raw: unknown): raw is LiveLine => {
  if (typeof raw !== 'object' || raw === null) return false;
  const { role, content } = raw as { role?: unknown; content?: unknown };
  return (role === 'agent' || role === 'user') && typeof content === 'string' && content.trim() !== '';
};

/** What Alex and the caller said, out of whatever the call sent (it also sends tool lines, which are not speech). */
export function spokenLines(raw: unknown): LiveLine[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(isSpoken).map((line) => ({ role: line.role, content: line.content }));
}

const sameWords = (a: string, b: string): boolean => a.startsWith(b) || b.startsWith(a);

/**
 * Can `update` be laid over the transcript starting at line `from`? The speakers must line up all the way, and at
 * least one line must be the same words (or the same words still growing). Not every line has to match: Retell
 * rewrites an earlier line when it hears it better or when Alex is cut off.
 */
function laysOver(lines: readonly LiveLine[], update: readonly LiveLine[], from: number): boolean {
  let anySame = false;
  for (let j = 0; from + j < lines.length; j += 1) {
    const had = lines[from + j];
    const now = update[j];
    if (!had || !now || had.role !== now.role) return false;
    if (sameWords(had.content, now.content)) anySame = true;
  }
  return anySame;
}

/**
 * The transcript so far, with one update from the call folded in. An update is either the whole transcript or only
 * its last few lines, and its lines can change (the last one grows while that person is still talking), so the
 * update replaces the end of what is already known rather than being added after it. Returns a new list; `lines`
 * is not changed.
 */
export function mergeLiveLines(lines: readonly LiveLine[], update: readonly LiveLine[]): readonly LiveLine[] {
  if (update.length === 0) return lines;
  // As long as what is known: it is the whole transcript (a "last few lines" window that long covers everything).
  if (update.length >= lines.length) return update;
  for (let from = lines.length - update.length; from < lines.length; from += 1) {
    if (laysOver(lines, update, from)) return [...lines.slice(0, from), ...update];
  }
  return [...lines, ...update];
}
