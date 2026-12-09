import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import type { BrowserCall, BrowserCallRating } from '@cti/contracts';
import { Meh, ThumbsDown, ThumbsUp, type LucideIcon } from 'lucide-react';
import { TEST_CALL_NOTES_MAX } from '@cti/contracts';
import { StatusBadge, type StatusTone } from '@/components/layout/status-badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogBody, DialogHeader, DialogTitle, SidePanelContent } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { NativeSelect } from '@/components/ui/native-select';
import { annotateTestCall, durationWords, endWords, getTestCall, listTestCalls, setupWords, testCallKeys } from '@/lib/test-calls';
import { cn } from '@/lib/utils';
import { labelOfVoice } from '@/lib/voice-picker';

const POLL_MS = 4_000;
const STATUS: Record<BrowserCall['status'], { words: string; tone: StatusTone }> = {
  created: { words: 'Not started', tone: 'neutral' },
  started: { words: 'In progress', tone: 'live' },
  ended: { words: 'Finished', tone: 'success' },
  failed: { words: 'Did not connect', tone: 'danger' },
};
const whenWords = (iso: string): string => new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const voiceWords = (voiceId: string | null): string => (voiceId ? labelOfVoice(voiceId) : 'Live voice');
type Scope = 'mine' | 'everyone';
/** The caller's quick verdict on a call, in the order the buttons show. */
export const RATINGS: ReadonlyArray<{ value: BrowserCallRating; words: string; icon: LucideIcon; tone: string }> = [
  { value: 'good', words: 'Good call', icon: ThumbsUp, tone: 'text-success' },
  { value: 'meh', words: 'Meh', icon: Meh, tone: 'text-warning' },
  { value: 'bad', words: 'Bad call', icon: ThumbsDown, tone: 'text-destructive' },
];
type RatingFilter = 'all' | BrowserCallRating | 'none';
const NO_SETUP = 'none';

/**
 * The saved test calls as a table, newest first: the person's own, or (admins) everyone's. A row opens that call in
 * a panel from the right with its recording, transcript, prompt and notes. `watchId` is the call just made on this
 * page: its row keeps asking the server until the recording and transcript have arrived.
 */
export function TestCallList({ isAdmin, watchId }: { isAdmin: boolean; watchId: string | null }) {
  const [scope, setScope] = useState<Scope>('mine');
  // The opened call itself is kept, not just its id: a list refresh that no longer includes it must not shut the
  // panel under someone who is typing notes.
  const [opened, setOpened] = useState<BrowserCall | null>(null);
  const list = useQuery({ queryKey: testCallKeys.list(scope), queryFn: () => listTestCalls(scope), retry: false });
  const all = list.data ?? [];
  // The filters work on the calls already listed (the 50 most recent).
  const [rated, setRated] = useState<RatingFilter>('all');
  const [setupFilter, setSetupFilter] = useState('all');
  const setupNames = [...new Map(all.flatMap((c) => (c.setup ? [[c.setup.id, c.setup.name] as const] : []))).entries()];
  const calls = all.filter((c) => (rated === 'all' || (rated === 'none' ? !c.rating : c.rating === rated))
    && (setupFilter === 'all' || (setupFilter === NO_SETUP ? !c.setup : c.setup?.id === setupFilter)));
  const filtered = calls.length !== all.length;
  const everyone = scope === 'everyone';
  return (
    <section aria-labelledby="saved-calls-title" className="overflow-hidden rounded-xl border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b px-5 py-3">
        <div className="min-w-0">
          <h2 id="saved-calls-title" className="text-sm font-semibold">{everyone ? 'Everyone’s test calls' : 'Your test calls'}</h2>
          <p className="text-[13px] text-muted-foreground">
            {everyone ? 'Only admins see this. The 50 most recent calls from the whole team.' : 'Your 50 most recent calls. Open one to listen, read it and add notes.'}
          </p>
        </div>
        {isAdmin && (
          <div role="group" aria-label="Whose calls" className="flex rounded-lg bg-muted p-0.5">
            {(['mine', 'everyone'] as const).map((s) => (
              <button key={s} type="button" aria-pressed={scope === s} onClick={() => { setScope(s); setOpened(null); setSetupFilter('all'); }} className={cn('h-8 rounded-md px-3 text-[13px] font-medium text-muted-foreground transition-colors', scope === s && 'bg-card text-foreground shadow-[0_1px_2px_rgb(24_24_27/0.08)]')}>
                {s === 'mine' ? 'Mine' : 'Everyone’s'}
              </button>
            ))}
          </div>
        )}
      </div>
      {all.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b px-5 py-2.5">
          <div role="group" aria-label="Show calls rated" className="flex items-center gap-1">
            <FilterChip pressed={rated === 'all'} onClick={() => setRated('all')}>All</FilterChip>
            {RATINGS.map(({ value, words, icon: Icon, tone }) => (
              <FilterChip key={value} pressed={rated === value} onClick={() => setRated(rated === value ? 'all' : value)} label={`Only ${words.toLowerCase()}s`}><Icon aria-hidden className={cn('size-4', tone)} /> {words}</FilterChip>
            ))}
            <FilterChip pressed={rated === 'none'} onClick={() => setRated(rated === 'none' ? 'all' : 'none')}>Not rated</FilterChip>
          </div>
          {setupNames.length > 0 && (
            <label className="flex items-center gap-2 text-[13px] text-muted-foreground">
              Setup
              <NativeSelect value={setupFilter} onChange={(e) => setSetupFilter(e.target.value)} className="h-8 text-[13px]">
                <option value="all">All setups</option>
                {setupNames.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
                <option value={NO_SETUP}>No setup</option>
              </NativeSelect>
            </label>
          )}
          {filtered && <span role="status" className="text-[13px] text-muted-foreground">Showing {calls.length} of {all.length}</span>}
        </div>
      )}
      {list.isPending && <p className="px-5 py-6 text-sm text-muted-foreground">Loading…</p>}
      {list.isError && <p role="alert" className="px-5 py-6 text-sm text-destructive">The calls could not be loaded. Reload the page.</p>}
      {list.isSuccess && all.length > 0 && calls.length === 0 && <p className="px-5 py-6 text-sm text-muted-foreground">No calls match these filters.</p>}
      {list.isSuccess && all.length === 0 && <p className="px-5 py-6 text-sm text-muted-foreground">{everyone ? 'Nobody has made a test call yet.' : 'You have not made a test call yet.'}</p>}
      {calls.length > 0 && (
        <Table aria-label="Test calls">
          <TableHeader>
            <TableRow>
              <TableHead className="pl-5">Time</TableHead>
              {everyone && <TableHead>By</TableHead>}
              <TableHead>Setup</TableHead>
              <TableHead>Voice</TableHead>
              <TableHead>Rating</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Length</TableHead>
              <TableHead>How it ended</TableHead>
              <TableHead className="pr-5 text-right"><span className="sr-only">Open</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {calls.map((call) => <CallRow key={call.id} listed={call} showWho={everyone} watched={call.id === watchId} selected={call.id === opened?.id} onOpen={() => setOpened(call)} />)}
          </TableBody>
        </Table>
      )}
      <Dialog open={opened !== null} onOpenChange={(next) => { if (!next) setOpened(null); }}>
        {opened && <CallPanel listed={opened} />}
      </Dialog>
    </section>
  );
}

function FilterChip({ pressed, onClick, label, children }: { pressed: boolean; onClick(): void; label?: string; children: React.ReactNode }) {
  return (
    <button type="button" aria-pressed={pressed} aria-label={label} onClick={onClick} className={cn('flex h-8 items-center gap-1.5 rounded-md border border-transparent px-2.5 text-[13px] font-medium text-muted-foreground transition-colors hover:text-foreground', pressed && 'border-border bg-muted text-foreground')}>
      {children}
    </button>
  );
}

function RatingMark({ rating }: { rating: BrowserCallRating | null }) {
  const found = RATINGS.find((r) => r.value === rating);
  if (!found) return <span className="text-muted-foreground">–</span>;
  const Icon = found.icon;
  return <span className="inline-flex items-center gap-1.5 text-[13px]"><Icon aria-hidden className={cn('size-4', found.tone)} /> {found.words}</span>;
}

interface CallRowProps { listed: BrowserCall; showWho: boolean; watched: boolean; selected: boolean; onOpen(): void }

function CallRow({ listed, showWho, watched, selected, onOpen }: CallRowProps) {
  // The call just made here is asked about until the server says nothing more is on the way.
  const one = useQuery({
    queryKey: testCallKeys.one(listed.id),
    queryFn: () => getTestCall(listed.id),
    enabled: watched && listed.pending,
    retry: false,
    refetchInterval: (query) => ((query.state.data ?? listed).pending ? POLL_MS : false),
  });
  const call = one.data ?? listed;
  const status = STATUS[call.status];
  return (
    <TableRow data-state={selected ? 'selected' : undefined} className="cursor-pointer" onClick={() => { if (!window.getSelection()?.toString()) onOpen(); }}>
      <TableCell className="pl-5 font-medium">{whenWords(call.createdAt)}</TableCell>
      {showWho && <TableCell>{call.by}</TableCell>}
      <TableCell className="max-w-56 truncate">{setupWords(call) || <span className="text-muted-foreground">–</span>}</TableCell>
      <TableCell className="max-w-64 truncate">{voiceWords(call.voiceId)}</TableCell>
      <TableCell><RatingMark rating={call.rating ?? null} /></TableCell>
      <TableCell><StatusBadge tone={status.tone}>{status.words}</StatusBadge></TableCell>
      <TableCell>{durationWords(call.durationMs) || '–'}</TableCell>
      <TableCell className="text-muted-foreground">{endWords(call.endReason) || '–'}</TableCell>
      <TableCell className="pr-5 text-right">
        <Button size="sm" variant="outline" aria-haspopup="dialog" aria-label={`Open the call from ${whenWords(call.createdAt)}${showWho ? ` by ${call.by}` : ''}`} onClick={(e) => { e.stopPropagation(); onOpen(); }}>Open</Button>
      </TableCell>
    </TableRow>
  );
}

/** One saved call, in the panel from the right. The server is asked again while more is on the way. */
function CallPanel({ listed }: { listed: BrowserCall }) {
  const one = useQuery({
    queryKey: testCallKeys.one(listed.id),
    queryFn: () => getTestCall(listed.id),
    retry: false,
    refetchInterval: (query) => ((query.state.data ?? listed).pending ? POLL_MS : false),
  });
  const call = one.data ?? listed;
  const waiting = call.pending;
  const status = STATUS[call.status];
  const facts = [call.mine ? '' : call.by, setupWords(call), voiceWords(call.voiceId), durationWords(call.durationMs), endWords(call.endReason)].filter(Boolean).join(' · ');
  return (
    <SidePanelContent closeLabel="Close call">
      <DialogHeader>
        <DialogTitle>Test call · {whenWords(call.createdAt)}</DialogTitle>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-muted-foreground">
          <StatusBadge tone={status.tone}>{status.words}</StatusBadge>
          <span>{facts}</span>
        </div>
      </DialogHeader>
      <DialogBody className="space-y-5">
        {call.recordingUrl
          ? <audio controls preload="none" src={call.recordingUrl} aria-label="Call recording" className="w-full" />
          : <p className="text-sm text-muted-foreground">{waiting ? 'The recording is on its way…' : call.status === 'ended' ? 'No recording came back for this call.' : 'No recording.'}</p>}
        {call.mine ? <RatingButtons call={call} /> : call.rating && <p className="text-sm"><span className="font-medium">{call.by}’s verdict: </span><RatingMark rating={call.rating} /></p>}
        {call.mine ? <NotesBox call={call} /> : call.notes && (
          <div className="space-y-1 text-sm">
            <p className="font-medium">{call.by}’s notes</p>
            <p className="whitespace-pre-wrap text-muted-foreground">{call.notes}</p>
          </div>
        )}
        <div className="space-y-2">
          <h3 className="text-sm font-semibold">Transcript</h3>
          <Transcript call={call} waiting={waiting} />
        </div>
        <details className="text-sm">
          <summary className="cursor-pointer font-medium">Prompt used</summary>
          <pre className="mt-2 max-h-80 overflow-auto rounded-lg bg-muted/60 p-3 font-mono text-[12.5px] leading-5 whitespace-pre-wrap">{call.prompt}</pre>
        </details>
      </DialogBody>
    </SidePanelContent>
  );
}

function Transcript({ call, waiting }: { call: BrowserCall; waiting: boolean }) {
  const turns = call.transcript ?? [];
  if (turns.length === 0) return <p className="text-sm text-muted-foreground">{waiting ? 'The transcript is on its way…' : 'No transcript.'}</p>;
  return (
    <ol aria-label="Transcript" className="space-y-1.5 rounded-lg bg-muted/60 p-3 text-sm leading-6">
      {turns.map((turn, i) => (
        // Lines can repeat word for word ("Yes."), so the index is the key.
        <li key={i} className="grid grid-cols-[3rem_1fr] gap-2">
          <span className="pt-0.5 text-[11px] font-medium tracking-[0.04em] text-muted-foreground uppercase">{turn.role === 'agent' ? 'Alex' : 'You'}</span>
          <span>{turn.content}</span>
        </li>
      ))}
    </ol>
  );
}

/** The caller's quick verdict, above the notes: one press saves it; pressing the chosen one again clears it. */
function RatingButtons({ call }: { call: BrowserCall }) {
  const qc = useQueryClient();
  const save = useMutation({
    mutationFn: (rating: BrowserCallRating | null) => annotateTestCall(call.id, { rating }),
    onSuccess: (saved) => {
      qc.setQueryData(testCallKeys.one(call.id), saved);
      void qc.invalidateQueries({ queryKey: ['test-calls', 'list'] });
    },
  });
  // Show the press at once; the server's answer replaces it.
  const chosen = save.isPending ? save.variables ?? null : call.rating ?? null;
  return (
    <div className="space-y-1.5">
      <p id={`test-call-rating-${call.id}`} className="text-sm font-medium">How was this call?</p>
      <div role="group" aria-labelledby={`test-call-rating-${call.id}`} className="flex flex-wrap gap-2">
        {RATINGS.map(({ value, words, icon: Icon, tone }) => (
          <Button key={value} variant="outline" size="sm" aria-pressed={chosen === value} onClick={() => save.mutate(chosen === value ? null : value)} className={cn(chosen === value && 'border-foreground bg-muted')}>
            <Icon aria-hidden className={tone} /> {words}
          </Button>
        ))}
      </div>
      {save.isError && <p role="alert" className="text-[13px] font-medium text-destructive">That did not save. Try again.</p>}
    </div>
  );
}

function NotesBox({ call }: { call: BrowserCall }) {
  const qc = useQueryClient();
  const [notes, setNotes] = useState(call.notes);
  const save = useMutation({
    mutationFn: () => annotateTestCall(call.id, { notes }),
    onSuccess: (saved) => {
      qc.setQueryData(testCallKeys.one(call.id), saved);
      void qc.invalidateQueries({ queryKey: ['test-calls', 'list'] });
    },
  });
  const id = `test-call-notes-${call.id}`;
  const dirty = notes !== call.notes;
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>Your notes</Label>
      <Textarea id={id} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={TEST_CALL_NOTES_MAX} rows={3} placeholder="What worked, what sounded off, what to change" />
      <div className="flex items-center gap-3">
        <Button size="sm" onClick={() => save.mutate()} disabled={!dirty || save.isPending}>Save notes</Button>
        <span role="status" aria-live="polite" className="text-[13px] text-muted-foreground">{save.isPending ? 'Saving…' : save.isError ? '' : !dirty && save.isSuccess ? 'Saved' : ''}</span>
        {save.isError && <span role="alert" className="text-[13px] font-medium text-destructive">The notes did not save. Try again.</span>}
      </div>
    </div>
  );
}
