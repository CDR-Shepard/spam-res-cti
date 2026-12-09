import { useEffect, useRef, useState } from 'react';

/**
 * Plays one sound clip at a time. `toggle(id, url)` starts that clip, or stops it when it is the one playing.
 * `failed` is the clip that would not play, until another is started.
 */
export function useClipPlayer(): { playingId: string | null; failedId: string | null; toggle(id: string, url: string): void; stop(): void } {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  // The clip asked for last. A play() cut off by a switch or a stop rejects late; by then this names another clip
  // (or none), so that rejection is ignored.
  const wantedRef = useRef<string | null>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [failedId, setFailedId] = useState<string | null>(null);

  const stop = () => {
    wantedRef.current = null;
    audioRef.current?.pause();
    setPlayingId(null);
    setFailedId(null);
  };

  useEffect(() => () => { wantedRef.current = null; audioRef.current?.pause(); }, []);

  const toggle = (id: string, url: string) => {
    if (playingId === id) { stop(); return; }
    const audio = audioRef.current ?? new Audio();
    audioRef.current = audio;
    const fail = () => { if (wantedRef.current === id) { stop(); setFailedId(id); } };
    audio.onended = () => { if (wantedRef.current === id) stop(); };
    audio.onerror = fail;
    audio.src = url;
    wantedRef.current = id;
    setFailedId(null);
    setPlayingId(id);
    void audio.play().catch(fail);
  };

  return { playingId, failedId, toggle, stop };
}
