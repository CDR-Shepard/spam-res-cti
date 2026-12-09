import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { getMyPicks, knownPicks, MAX_PICKS, saveMyPicks, togglePick, voicePicksKeys } from './voice-picker';

export const STAR_LIMIT_NOTICE = `You can star up to ${MAX_PICKS} voices. Remove a star to add another.`;
export const STAR_SAVE_NOTICE = 'That star did not save. Try again.';

export interface VoicePicks {
  /** The voices this person has starred, in the order they starred them. */
  starred: string[];
  /** False until the stars have loaded: starring is off until then. */
  ready: boolean;
  /** Why the last star did not take (the limit, or a failed save); empty otherwise. */
  notice: string;
  toggle(voiceId: string): void;
}

/**
 * The signed-in person's starred voices, and starring from wherever a voice is listed. A star shows at once and is
 * saved to the server; a save that fails is undone. `enabled` false asks the server for nothing.
 */
export function useVoicePicks(enabled = true): VoicePicks {
  const qc = useQueryClient();
  const [notice, setNotice] = useState('');
  const mine = useQuery({ queryKey: voicePicksKeys.mine, queryFn: getMyPicks, retry: false, enabled });
  const starred = knownPicks(mine.data ?? []);
  // `scope` sends the saves one at a time, in the order the stars were pressed: the last press is what the server ends up with.
  const save = useMutation({
    scope: { id: 'voice-picks' },
    mutationFn: saveMyPicks,
    onMutate: (next: string[]) => {
      const before = qc.getQueryData<string[]>(voicePicksKeys.mine);
      qc.setQueryData(voicePicksKeys.mine, next);
      return { before };
    },
    onError: (_err, _next, context) => {
      qc.setQueryData(voicePicksKeys.mine, context?.before);
      setNotice(STAR_SAVE_NOTICE);
    },
    // Re-read this person's own stars too: after a failed save, the undo above can be older than a later star.
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: voicePicksKeys.mine });
      void qc.invalidateQueries({ queryKey: voicePicksKeys.everyone });
    },
  });
  const toggle = (voiceId: string) => {
    if (!mine.isSuccess) return;
    const next = togglePick(starred, voiceId);
    if (next === null) { setNotice(STAR_LIMIT_NOTICE); return; }
    setNotice('');
    save.mutate(next);
  };
  return { starred, ready: mine.isSuccess, notice, toggle };
}
