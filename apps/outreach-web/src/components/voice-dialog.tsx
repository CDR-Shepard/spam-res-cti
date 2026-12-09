import { useMemo, useState } from 'react';
import { Check, ChevronDown, Pause, Play, Search, Star } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useClipPlayer } from '@/lib/use-clip-player';
import { cn } from '@/lib/utils';
import { Wisp, WISP_HOST } from '@/components/wisp';
import { clipUrl, voiceLabel, VOICES, type Voice } from '@/lib/voice-picker';

/** The choice that is not one of the listed voices: whatever voice the live agent uses today. */
export const LIVE_VOICE = '';
const LIVE_VOICE_LABEL = 'The live agent’s current voice';
type Filter = 'all' | 'starred';

/** "Natural, Clear and Calm" → its separate words, shown as small tags. */
const traits = (style: string): string[] => style.split(/,| and /i).map((t) => t.trim()).filter(Boolean);
/** Name with style, for spoken button names (several voices share a first name); one voice has no style. */
const spokenName = (voice: Voice): string => (voice.style ? voiceLabel(voice) : voice.name);
const matches = (voice: Voice, query: string): boolean => `${voice.name} ${voice.style}`.toLowerCase().includes(query.trim().toLowerCase());

export interface VoiceDialogProps {
  /** The chosen voice's id, or LIVE_VOICE. */
  value: string;
  onChange(voiceId: string): void;
  /** Voices this person has starred, shown first and under "Starred". */
  starred: readonly string[];
  /** Star or unstar a voice from the list. Absent = stars cannot be changed here. */
  onToggleStar?: (voiceId: string) => void;
  /** Why the last star did not take (the limit, or a failed save). */
  starNotice?: string;
  disabled?: boolean;
}

/**
 * The voice for a test call, chosen by ear: the button shows the current voice and opens a list where every voice
 * has a play button. Nothing changes until "Use this voice".
 */
export function VoiceDialog({ value, onChange, starred, onToggleStar, starNotice, disabled }: VoiceDialogProps) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  // The stars as they were when the list opened decide the order, so a row does not jump away as it is starred.
  const [starredAtOpen, setStarredAtOpen] = useState<readonly string[]>(starred);
  const player = useClipPlayer();

  const current = VOICES.find((v) => v.id === value);
  const shown = useMemo(() => {
    const starredFirst = [...VOICES.filter((v) => starredAtOpen.includes(v.id)), ...VOICES.filter((v) => !starredAtOpen.includes(v.id))];
    return starredFirst.filter((v) => (filter === 'all' || starred.includes(v.id)) && matches(v, query));
  }, [starred, starredAtOpen, filter, query]);
  const draftVoice = VOICES.find((v) => v.id === draft);

  const onOpenChange = (next: boolean) => {
    if (next) { setDraft(value); setQuery(''); setFilter('all'); setStarredAtOpen(starred); } else player.stop();
    setOpen(next);
  };
  const save = () => { onChange(draft); onOpenChange(false); };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>
        <Button variant="outline" disabled={disabled} aria-label={`Voice: ${current ? spokenName(current) : LIVE_VOICE_LABEL}. Change voice`} className="h-9 max-w-full justify-between gap-2 font-medium">
          <span className="truncate">{current ? current.name : LIVE_VOICE_LABEL}</span>
          {current?.style && <span className="hidden truncate font-normal text-muted-foreground sm:inline">{current.style}</span>}
          <ChevronDown aria-hidden className="text-muted-foreground" />
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Select voice</DialogTitle>
          <div className="flex flex-wrap items-center gap-2 pt-2">
            <div className="relative min-w-48 flex-1">
              <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input type="search" aria-label="Search voices" placeholder="Search by name or style" value={query} onChange={(e) => { player.stop(); setQuery(e.target.value); }} className="pl-8" />
            </div>
            <div role="group" aria-label="Which voices" className="flex rounded-lg bg-muted p-0.5">
              {(['all', 'starred'] as const).map((f) => (
                <button key={f} type="button" aria-pressed={filter === f} onClick={() => { player.stop(); setFilter(f); }} className={cn('h-8 rounded-md px-3 text-[13px] font-medium text-muted-foreground transition-colors', filter === f && 'bg-card text-foreground shadow-[0_1px_2px_rgb(24_24_27/0.08)]')}>
                  {f === 'all' ? 'All voices' : `Starred (${starred.length})`}
                </button>
              ))}
            </div>
          </div>
        </DialogHeader>
        <DialogBody className="p-0">
          <ul aria-label="Voices" className="divide-y">
            {filter === 'all' && query.trim() === '' && (
              <VoiceRow label={LIVE_VOICE_LABEL} detail={['What callers hear today']} selected={draft === LIVE_VOICE} onSelect={() => setDraft(LIVE_VOICE)} />
            )}
            {shown.map((voice) => (
              <VoiceRow
                key={voice.id}
                label={voice.name}
                fullLabel={spokenName(voice)}
                detail={traits(voice.style)}
                starred={starred.includes(voice.id)}
                selected={draft === voice.id}
                playing={player.playingId === voice.id}
                failed={player.failedId === voice.id}
                onPlay={() => player.toggle(voice.id, clipUrl(voice.id))}
                onStar={onToggleStar ? () => onToggleStar(voice.id) : undefined}
                onSelect={() => setDraft(voice.id)}
              />
            ))}
          </ul>
          {shown.length === 0 && (filter === 'starred' || query.trim() !== '') && (
            <p className="px-5 py-8 text-center text-sm text-muted-foreground">
              {filter === 'starred' && query.trim() === '' ? 'You have not starred a voice yet. Press the star beside a voice under All voices.' : 'No voice matches that search.'}
            </p>
          )}
        </DialogBody>
        {starNotice && <p role="status" className="shrink-0 border-t px-5 py-2 text-[13px] font-medium text-destructive">{starNotice}</p>}
        <DialogFooter className="justify-between">
          <p className="min-w-0 truncate text-[13px] text-muted-foreground">
            <span className="font-medium text-foreground">{draftVoice ? draftVoice.name : LIVE_VOICE_LABEL}</span>
            {draftVoice?.style ? ` · ${draftVoice.style}` : ''}
          </p>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button onClick={save}>Use this voice</Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

interface VoiceRowProps {
  label: string;
  /** Name with style, for the buttons' spoken names (several voices share a first name). */
  fullLabel?: string;
  detail: string[];
  starred?: boolean;
  selected: boolean;
  playing?: boolean;
  failed?: boolean;
  /** Absent for a voice with no sample clip. */
  onPlay?: () => void;
  /** Absent when this row cannot be starred. */
  onStar?: () => void;
  onSelect(): void;
}

function VoiceRow({ label, fullLabel = label, detail, starred, selected, playing, failed, onPlay, onStar, onSelect }: VoiceRowProps) {
  return (
    <li className={cn('flex items-center gap-3 px-5 py-2.5 transition-colors hover:bg-foreground/[0.025]', selected && 'bg-foreground/[0.04]')}>
      {onPlay
        ? (
          <Button variant="outline" size="icon" className="shrink-0 rounded-full" onClick={onPlay} aria-label={`${playing ? 'Pause' : 'Play'} ${fullLabel}`}>
            {playing ? <Pause aria-hidden fill="currentColor" /> : <Play aria-hidden fill="currentColor" />}
          </Button>
        )
        : <span aria-hidden className="size-9 shrink-0" />}
      <button type="button" onClick={onSelect} aria-pressed={selected} aria-label={`Choose ${fullLabel}${starred ? ', starred' : ''}`} className="flex min-w-0 flex-1 items-center gap-3 rounded-md py-1 text-left">
        <span className="flex w-40 shrink-0 items-center gap-1.5 truncate text-sm font-medium sm:w-48">
          <span className="truncate">{label}</span>
          {starred && !onStar && (
            <span aria-hidden className={cn(WISP_HOST, 'grid size-[18px] shrink-0 place-items-center rounded-full')}><Wisp seed={label.length * 0.9} zoom={0.3} /><Star className="size-2.5" fill="currentColor" /></span>
          )}
        </span>
        <span className="flex min-w-0 flex-1 flex-wrap gap-1.5">
          {!failed && detail.map((d) => <span key={d} className="rounded-md border bg-card px-2 py-0.5 text-[12px] text-muted-foreground">{d}</span>)}
        </span>
        <Check aria-hidden className={cn('size-4 shrink-0', selected ? 'opacity-100' : 'opacity-0')} />
      </button>
      {onStar && (
        <Button variant="outline" size="icon" onClick={onStar} aria-pressed={Boolean(starred)} aria-label={`${starred ? 'Remove star from' : 'Star'} ${fullLabel}`} className={cn('shrink-0', starred && WISP_HOST, starred && 'border-transparent')}>
          {starred && <Wisp seed={label.length * 0.9} zoom={0.3} />}
          <Star aria-hidden fill={starred ? 'currentColor' : 'none'} />
        </Button>
      )}
      {failed && <span role="alert" className="shrink-0 text-[13px] font-medium text-destructive">That clip would not play. Press play again.</span>}
    </li>
  );
}
