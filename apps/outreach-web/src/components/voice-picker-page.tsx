import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { Pause, Play, Star } from 'lucide-react';
import { PageHeader } from '@/components/layout/page-header';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/lib/auth';
import { cn } from '@/lib/utils';
import { Wisp, WISP_HOST } from '@/components/wisp';
import { clipUrl, getMyPicks, knownPicks, MAX_PICKS, pickLabels, saveMyPicks, togglePick, voiceLabel, voicePicksKeys, VOICES, type Voice } from '@/lib/voice-picker';
import { EveryonesPicks } from './voice-picks-everyone';

const LIMIT_NOTICE = 'You can pick up to three. Remove one to add another.';
const PLAY_NOTICE = 'That clip would not play. Press play again.';
const SAVE_NOTICE = 'That star did not save. Try again.';
const LOAD_NOTICE = 'Your picks could not be loaded. Reload the page to star voices.';

/**
 * Voice picker: the same three Alex lines spoken by each voice Alex (the inbound phone agent) could use. A listener plays them and stars up
 * to three. Each star is saved to the server under the signed-in person as it is made, so an admin sees who picked which (the list at the
 * bottom of the page): nobody has to send anything.
 */
export function VoicePickerPage() {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const [notice, setNotice] = useState('');
  const auth = useAuth();
  const isAdmin = Boolean(auth.user?.isAdmin || auth.user?.isSuperAdmin);
  const qc = useQueryClient();
  const mine = useQuery({ queryKey: voicePicksKeys.mine, queryFn: getMyPicks, retry: false });
  const picks = knownPicks(mine.data ?? []);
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
      setNotice(SAVE_NOTICE);
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: voicePicksKeys.everyone }),
  });

  // The clip the listener asked for last. A play() that is cut off by a switch or a pause rejects late; by then this
  // names another clip (or none), so that rejection is ignored and never clears the new clip or shows an error.
  const wantedRef = useRef<string | null>(null);

  const stop = () => { wantedRef.current = null; setPlayingId(null); setProgress(0); };

  const onPlay = (id: string) => {
    const audio = audioRef.current;
    if (!audio) return;
    if (playingId === id) { audio.pause(); stop(); return; }
    setNotice('');
    setProgress(0);
    audio.src = clipUrl(id);
    wantedRef.current = id;
    setPlayingId(id);
    audio.play().catch(() => {
      if (wantedRef.current !== id) return;
      stop();
      setNotice(PLAY_NOTICE);
    });
  };

  const onPick = (id: string) => {
    const next = togglePick(picks, id);
    if (next === null) { setNotice(LIMIT_NOTICE); return; }
    setNotice('');
    save.mutate(next);
  };
  const saveWords = save.isPending ? 'Saving…' : save.isSuccess ? 'Saved' : picks.length > 0 ? 'Saved' : '';

  return (
    <div className="space-y-6">
      <PageHeader
        title="Voices"
        description="These are the most-used American women's voices we can put on Alex, the assistant that answers inbound calls. Every voice says the same three lines. Press play and star up to three you like. Your stars are saved as you go."
      />
      <audio
        ref={audioRef}
        preload="none"
        onTimeUpdate={(e) => { const a = e.currentTarget; if (a.duration) setProgress(a.currentTime / a.duration); }}
        onEnded={stop}
        onError={() => { if (playingId) { stop(); setNotice(PLAY_NOTICE); } }}
      />
      <section aria-label="Your picks" className="sticky top-2 z-10 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl border bg-card px-5 py-4">
        <span className="text-sm font-semibold">Your picks</span>
        <div className="flex min-w-0 flex-1 flex-wrap gap-1.5">
          {mine.isPending && <span className="text-sm text-muted-foreground">Loading…</span>}
          {mine.isSuccess && picks.length === 0 && <span className="text-sm text-muted-foreground">None yet</span>}
          {pickLabels(picks).map((label, i) => (
            <span key={label} className={cn(WISP_HOST, 'rounded-full px-2.5 py-0.5 text-[13px] font-semibold')}><Wisp seed={7 + i} zoom={0.3} />{label}</span>
          ))}
        </div>
        {saveWords && !mine.isError && <span aria-live="polite" className="text-[13px] text-muted-foreground">{saveWords}</span>}
        {mine.isError && <p role="alert" className="w-full text-sm font-medium text-destructive">{LOAD_NOTICE}</p>}
        {notice && <p role="status" className="w-full text-sm font-medium text-destructive">{notice}</p>}
      </section>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(270px,1fr))] gap-2.5">
        {VOICES.map((voice) => (
          <VoiceRow
            key={voice.id}
            voice={voice}
            playing={playingId === voice.id}
            progress={playingId === voice.id ? progress : 0}
            picked={picks.includes(voice.id)}
            onPlay={() => onPlay(voice.id)}
            onPick={() => onPick(voice.id)}
            canPick={mine.isSuccess}
          />
        ))}
      </div>
      <p className="max-w-2xl text-[13px] leading-5 text-muted-foreground">
        Every clip is the same greeting, a sympathetic reply and an appointment ask, so the only difference is the voice.
        A real phone call sounds a little rougher than these clips. You can pick up to {MAX_PICKS}.
      </p>
      {isAdmin && <EveryonesPicks />}
    </div>
  );
}

interface VoiceRowProps { voice: Voice; playing: boolean; progress: number; picked: boolean; canPick: boolean; onPlay: () => void; onPick: () => void }

function VoiceRow({ voice, playing, progress, picked, canPick, onPlay, onPick }: VoiceRowProps) {
  const label = voiceLabel(voice);
  return (
    <div className={cn('flex min-w-0 items-center gap-3 rounded-xl border bg-card px-3 py-2.5 transition-colors', playing && 'border-foreground/40 bg-muted', picked && 'border-foreground')}>
      <Button size="icon-lg" className="rounded-full" onClick={onPlay} aria-label={`${playing ? 'Pause' : 'Play'} ${label}`}>
        {playing ? <Pause aria-hidden fill="currentColor" /> : <Play aria-hidden fill="currentColor" />}
      </Button>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="truncate text-[15px] leading-5 font-semibold tracking-[-0.01em]">{voice.name}</span>
        <span className="text-[12.5px] leading-4 text-muted-foreground">{voice.style}</span>
        <span aria-hidden className="h-[3px] overflow-hidden rounded-full bg-border">
          <span className="block h-full bg-foreground" style={{ width: `${Math.round(progress * 100)}%` }} />
        </span>
      </div>
      <Button variant="outline" size="icon" onClick={onPick} disabled={!canPick} aria-pressed={picked} aria-label={`${picked ? 'Remove' : 'Pick'} ${label}`} className={cn(picked && WISP_HOST, picked && 'border-transparent')}>
        {picked && <Wisp seed={voice.name.length + voice.style.length * 0.7} zoom={0.3} />}
        <Star aria-hidden fill={picked ? 'currentColor' : 'none'} />
      </Button>
    </div>
  );
}
