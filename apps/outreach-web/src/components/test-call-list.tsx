import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import type { BrowserCall } from '@cti/contracts';
import { TEST_CALL_NOTES_MAX } from '@cti/contracts';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { durationWords, endWords, getTestCall, listTestCalls, saveTestCallNotes, testCallKeys } from '@/lib/test-calls';
import { labelOfVoice } from '@/lib/voice-picker';

const POLL_MS = 4_000;
const STATUS_WORDS: Record<BrowserCall['status'], string> = { created: 'Not started', started: 'In progress', ended: 'Finished', failed: 'Did not connect' };
const whenWords = (iso: string): string => new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const voiceWords = (voiceId: string | null): string => (voiceId ? labelOfVoice(voiceId) : 'Live voice');

/** The saved test calls, newest first: the person's own, or (admins) everyone's. `watchId` is the call just made on this page. */
export function TestCallList({ isAdmin, watchId }: { isAdmin: boolean; watchId: string | null }) {
  const [scope, setScope] = useState<'mine' | 'everyone'>('mine');
  const list = useQuery({ queryKey: testCallKeys.list(scope), queryFn: () => listTestCalls(scope), retry: false });
  const calls = list.data ?? [];
  return (
    <Card>
      <CardHeader>
        <CardTitle>{scope === 'everyone' ? 'Everyone’s test calls' : 'Your test calls'}</CardTitle>
        <CardDescription>
          {scope === 'everyone' ? 'Only admins see this. The 50 most recent calls from the whole team.' : 'Your 50 most recent calls. Open one to listen, read it and add notes.'}
        </CardDescription>
        {isAdmin && (
          <div role="group" aria-label="Whose calls" className="flex gap-2 pt-2">
            <Button size="sm" variant={scope === 'mine' ? 'default' : 'outline'} aria-pressed={scope === 'mine'} onClick={() => setScope('mine')}>Mine</Button>
            <Button size="sm" variant={scope === 'everyone' ? 'default' : 'outline'} aria-pressed={scope === 'everyone'} onClick={() => setScope('everyone')}>Everyone’s</Button>
          </div>
        )}
      </CardHeader>
      <CardContent>
        {list.isPending && <p className="text-sm text-muted-foreground">Loading…</p>}
        {list.isError && <p role="alert" className="text-sm text-destructive">The calls could not be loaded. Reload the page.</p>}
        {list.isSuccess && calls.length === 0 && <p className="text-sm text-muted-foreground">{scope === 'everyone' ? 'Nobody has made a test call yet.' : 'You have not made a test call yet.'}</p>}
        {calls.length > 0 && (
          <ul aria-label="Test calls" className="divide-y divide-border/70">
            {calls.map((call) => <TestCallItem key={call.id} listed={call} showWho={scope === 'everyone'} watched={call.id === watchId} />)}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function TestCallItem({ listed, showWho, watched }: { listed: BrowserCall; showWho: boolean; watched: boolean }) {
  const [open, setOpen] = useState(watched);
  // The list row is enough until the call is opened (or it is the one just made here): then the server is asked, and asked
  // again while it says more is on the way (it fetches the recording and transcript from Retell).
  const one = useQuery({
    queryKey: testCallKeys.one(listed.id),
    queryFn: () => getTestCall(listed.id),
    enabled: open || (watched && listed.pending),
    retry: false,
    refetchInterval: (query) => ((query.state.data ?? listed).pending ? POLL_MS : false),
  });
  const call = one.data ?? listed;
  const waiting = call.pending;
  const summary = [voiceWords(call.voiceId), STATUS_WORDS[call.status], durationWords(call.durationMs)].filter(Boolean).join(' · ');
  const panelId = `test-call-${call.id}`;
  return (
    <li className="py-3">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <div className="min-w-0">
          <p className="text-sm font-medium">{showWho ? `${call.by} · ` : ''}{whenWords(call.createdAt)}</p>
          <p className="text-[13px] text-muted-foreground">{summary}</p>
        </div>
        <Button size="sm" variant="outline" aria-expanded={open} aria-controls={panelId} onClick={() => setOpen(!open)}>{open ? 'Close' : 'Open'}</Button>
      </div>
      {open && (
        <div id={panelId} className="mt-3 space-y-4">
          {call.endReason && <p className="text-[13px] text-muted-foreground">{endWords(call.endReason)}</p>}
          {call.recordingUrl
            ? <audio controls preload="none" src={call.recordingUrl} aria-label="Call recording" className="w-full max-w-xl" />
            : <p className="text-sm text-muted-foreground">{waiting ? 'The recording is on its way…' : call.status === 'ended' ? 'No recording came back for this call.' : 'No recording.'}</p>}
          <Transcript call={call} waiting={waiting} />
          <details className="text-sm">
            <summary className="cursor-pointer font-medium">Prompt used</summary>
            <pre className="mt-2 max-h-80 overflow-auto rounded-lg bg-muted/60 p-3 font-mono text-[12.5px] leading-5 whitespace-pre-wrap">{call.prompt}</pre>
          </details>
          {call.mine ? <NotesBox call={call} /> : call.notes && (
            <div className="space-y-1 text-sm">
              <p className="font-medium">{call.by}’s notes</p>
              <p className="whitespace-pre-wrap text-muted-foreground">{call.notes}</p>
            </div>
          )}
        </div>
      )}
    </li>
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

function NotesBox({ call }: { call: BrowserCall }) {
  const qc = useQueryClient();
  const [notes, setNotes] = useState(call.notes);
  const save = useMutation({
    mutationFn: () => saveTestCallNotes(call.id, notes),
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
