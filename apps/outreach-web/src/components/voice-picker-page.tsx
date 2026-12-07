import { useRef, useState } from 'react';
import { Pause, Play, Star } from 'lucide-react';
import { PageHeader } from '@/components/layout/page-header';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { clipUrl, loadPicks, MAX_PICKS, pickLabels, picksMessage, savePicks, togglePick, voiceLabel, VOICES, type Voice } from '@/lib/voice-picker';

type CopyState = 'idle' | 'copied' | 'manual';

const LIMIT_NOTICE = 'You can pick up to three. Remove one to add another.';
const PLAY_NOTICE = 'That clip would not play. Press play again.';

/**
 * Voice picker: the same three Alex lines spoken by each voice Alex (the inbound phone agent) could use. A listener plays them, stars up to
 * three, and copies the picks as one line to send back. Picks are remembered on this device only.
 */
export function VoicePickerPage() {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const [picks, setPicks] = useState<string[]>(loadPicks);
  const [notice, setNotice] = useState('');
  const [copyState, setCopyState] = useState<CopyState>('idle');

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
    setCopyState('idle');
    setPicks(next);
    savePicks(next);
  };

  const onCopy = () => {
    navigator.clipboard.writeText(picksMessage(picks)).then(() => setCopyState('copied'), () => setCopyState('manual'));
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Voice picker"
        description="These are the most-used American women's voices we can put on Alex, the assistant that answers inbound calls. Every voice says the same three lines. Press play, star up to three you like, then copy your picks and send them over."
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
          {picks.length === 0 && <span className="text-sm text-muted-foreground">None yet</span>}
          {pickLabels(picks).map((label) => (
            <span key={label} className="rounded-full bg-brand px-2.5 py-0.5 text-[13px] font-semibold text-brand-foreground">{label}</span>
          ))}
        </div>
        <Button onClick={onCopy} disabled={picks.length === 0}>Copy my picks</Button>
        {notice && <p role="status" className="w-full text-sm font-medium text-destructive">{notice}</p>}
        {copyState !== 'idle' && (
          <div className="flex w-full flex-col gap-1.5">
            <textarea
              readOnly
              aria-label="Your picks as a message"
              value={picksMessage(picks)}
              onFocus={(e) => e.currentTarget.select()}
              className="min-h-14 w-full rounded-lg border bg-background px-3 py-2 text-sm"
            />
            <p className="text-[13px] text-muted-foreground">
              {copyState === 'copied' ? 'Copied. Paste it in a text or chat to send your picks.' : 'Select the text above, copy it, and send it over.'}
            </p>
          </div>
        )}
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
          />
        ))}
      </div>
      <p className="max-w-2xl text-[13px] leading-5 text-muted-foreground">
        Every clip is the same greeting, a sympathetic reply and an appointment ask, so the only difference is the voice.
        A real phone call sounds a little rougher than these clips. You can pick up to {MAX_PICKS}.
      </p>
    </div>
  );
}

interface VoiceRowProps { voice: Voice; playing: boolean; progress: number; picked: boolean; onPlay: () => void; onPick: () => void }

function VoiceRow({ voice, playing, progress, picked, onPlay, onPick }: VoiceRowProps) {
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
      <Button variant="outline" size="icon" onClick={onPick} aria-pressed={picked} aria-label={`${picked ? 'Remove' : 'Pick'} ${label}`} className={cn(picked && 'border-foreground bg-brand text-brand-foreground hover:bg-brand')}>
        <Star aria-hidden fill={picked ? 'currentColor' : 'none'} />
      </Button>
    </div>
  );
}
