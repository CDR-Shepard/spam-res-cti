import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { TEST_CALL_PROMPT_MAX, type BrowserCallLine, type TestSetup } from '@cti/contracts';
import { PageHeader } from '@/components/layout/page-header';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { ApiRequestError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { errorText } from '@/lib/outreach-words';
import { joinTestCall, type LiveCall } from '@/lib/test-call-session';
import { LOCKED_NOTICE, createTestCall, getTestCallLive, getTestCallSetup, TEST_CALLS_OPEN, testCallKeys } from '@/lib/test-calls';
import { chosenSetup, listTestSetups, testSetupKeys, updateTestSetup } from '@/lib/test-setups';
import { useVoicePicks } from '@/lib/use-voice-picks';
import { TestCallList } from './test-call-list';
import { TestCallPanel, type CallPhase } from './test-call-panel';
import { TestSetupBar } from './test-setup-bar';
import { LIVE_VOICE, VoiceDialog } from './voice-dialog';

/** How often the page asks for the words of a running call. Short, so they show almost as they are said. */
const LIVE_ASK_MS = 350;
const NO_LINES: readonly BrowserCallLine[] = [];
const NO_SETUPS: readonly TestSetup[] = [];
interface DraftChange { voiceId?: string | null; prompt?: string }
/** How long after the last keystroke the editor's changes are sent to the server. */
const DRAFT_SAVE_MS = 700;
const DRAFT_PROBLEM = 'Your last changes did not save. They are still in the box: check your connection, then type or save again.';

/**
 * Test calls: talk to Alex (the inbound agent) in the browser with a chosen voice and an edited prompt, instead of
 * changing the live agent and dialing its number. Every call is kept below with its recording, transcript and notes.
 */
export function TestCallsPage({ open: forcedOpen }: { open?: boolean }) {
  const auth = useAuth();
  const isAdmin = Boolean(auth.user?.isAdmin || auth.user?.isSuperAdmin);
  // Open to everyone signed in while TEST_CALLS_OPEN is true; when it is false, to admins only.
  const open = forcedOpen ?? (TEST_CALLS_OPEN || isAdmin);
  const qc = useQueryClient();
  const setup = useQuery({ queryKey: testCallKeys.setup, queryFn: getTestCallSetup, retry: false, staleTime: 60_000, enabled: open });
  const stars = useVoicePicks(open);
  const starred = stars.starred;
  const livePrompt = setup.data?.livePrompt ?? null;

  const [voiceId, setVoiceId] = useState(LIVE_VOICE);
  // null = the person has not typed: the box shows the live prompt once it arrives.
  const [edited, setEdited] = useState<string | null>(null);
  const prompt = edited ?? livePrompt ?? '';
  const [phase, setPhase] = useState<CallPhase>('idle');
  const [muted, setMuted] = useState(false);
  const [problem, setProblem] = useState('');
  const [watchId, setWatchId] = useState<string | null>(null);
  const liveRef = useRef<LiveCall | null>(null);

  // Saved setups. With one open, what is typed is sent to the server a moment after the typing stops, so a reload
  // (or another computer) opens the same working copy.
  const saved = useQuery({ queryKey: testSetupKeys.list, queryFn: listTestSetups, retry: false, enabled: open });
  const setups = saved.data ?? NO_SETUPS;
  const [setupId, setSetupId] = useState<string | null>(null);
  const current = setups.find((s) => s.id === setupId) ?? null;
  const [pendingEdits, setPendingEdits] = useState(false);
  const [draftProblem, setDraftProblem] = useState('');
  // Changes still to be sent, by setup: a failed save for one setup is not lost under typing in another.
  const waitingRef = useRef(new Map<string, DraftChange>());
  const timerRef = useRef<number | undefined>(undefined);
  const sendingRef = useRef<Promise<boolean>>(Promise.resolve(true));
  // True once the person has changed the voice or the prompt: from then on nothing is loaded over their work unasked.
  const touchedRef = useRef(false);
  /** Sends what is waiting. Resolves true when the server has everything that was typed. */
  const flush = useCallback((keepalive = false): Promise<boolean> => {
    window.clearTimeout(timerRef.current);
    const batch = [...waitingRef.current];
    waitingRef.current = new Map();
    for (const [id, change] of batch) {
      sendingRef.current = sendingRef.current.then(async (sofar) => {
        try {
          const setup = await updateTestSetup(id, change, keepalive);
          qc.setQueryData<TestSetup[]>(testSetupKeys.list, (old = []) => old.map((s) => (s.id === setup.id ? setup : s)));
          return sofar;
        } catch (err) {
          // A setup that is gone (or a change the server will never take) is dropped; anything else is kept, under
          // whatever was typed since, so the next save carries it.
          const refused = err instanceof ApiRequestError && err.status >= 400 && err.status < 500 && err.status !== 429;
          if (!refused) waitingRef.current.set(id, { ...change, ...waitingRef.current.get(id) });
          return refused ? sofar : false;
        }
      });
    }
    const done = sendingRef.current.then((ok) => {
      setPendingEdits(waitingRef.current.size > 0);
      setDraftProblem(ok ? '' : DRAFT_PROBLEM);
      return ok;
    });
    // The next save starts from a clean slate: one failure does not mark every later save as failed.
    sendingRef.current = done.then(() => true);
    return done;
  }, [qc]);
  const queue = (id: string, change: DraftChange) => {
    waitingRef.current.set(id, { ...waitingRef.current.get(id), ...change });
    setPendingEdits(true);
    window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => void flush(), DRAFT_SAVE_MS);
  };
  /**
   * Opens a setup in the editor, or (null) the live agent's prompt. `replaced` = the server has just replaced that
   * setup's working copy on purpose (an old version was put back, or it was deleted), so anything still waiting for
   * it is thrown away instead of sent over the top.
   */
  const load = useCallback((setup: TestSetup | null, replaced?: string) => {
    if (replaced) waitingRef.current.delete(replaced);
    void flush();
    setSetupId(setup?.id ?? null);
    chosenSetup.set(setup?.id ?? null);
    setVoiceId(setup?.voiceId ?? LIVE_VOICE);
    setEdited(setup ? setup.prompt : null);
    touchedRef.current = false;
  }, [flush]);
  // Once, when the setups arrive: open the one the person last worked in, unless they have already started typing.
  const reopenedRef = useRef(false);
  useEffect(() => {
    if (reopenedRef.current || !saved.isSuccess) return;
    reopenedRef.current = true;
    const last = saved.data.find((s) => s.id === chosenSetup.get());
    if (last && !touchedRef.current) load(last);
  }, [saved.isSuccess, saved.data, load]);
  // Leaving the page, or closing the tab, sends anything still waiting.
  useEffect(() => {
    const onHide = () => void flush(true);
    window.addEventListener('pagehide', onHide);
    return () => { window.removeEventListener('pagehide', onHide); void flush(); };
  }, [flush]);
  const changeVoice = (next: string) => {
    touchedRef.current = true;
    setVoiceId(next);
    if (setupId) queue(setupId, { voiceId: next === LIVE_VOICE ? null : next });
  };
  const changePrompt = (next: string) => {
    touchedRef.current = true;
    setEdited(next);
    if (setupId) queue(setupId, { prompt: next });
  };

  // Leaving the page hangs up: a call nobody is listening to would keep running until it timed out.
  const goneRef = useRef(false);
  useEffect(() => {
    goneRef.current = false;
    return () => { goneRef.current = true; void liveRef.current?.end(); };
  }, []);

  const refreshLists = () => void qc.invalidateQueries({ queryKey: ['test-calls', 'list'] });

  const start = useMutation({
    // The setup's working copy is sent first, so the server can tell whether the call ran on a saved version.
    mutationFn: async () => {
      await flush();
      return createTestCall({ voiceId: voiceId === LIVE_VOICE ? null : voiceId, prompt, setupId: setupId ?? undefined });
    },
    onMutate: () => { setProblem(''); setMuted(false); setWatchId(null); setPhase('starting'); },
    onError: (err) => { setPhase('idle'); setProblem(errorText(err)); },
    onSuccess: (call) => {
      // The page was left while the call was being saved: do not open a microphone nobody can hang up.
      if (goneRef.current) return;
      setWatchId(call.id);
      liveRef.current = joinTestCall(call.id, {
        onStatus: (status) => {
          setPhase(status);
          if (status === 'ended') {
            liveRef.current = null;
            refreshLists();
            void qc.invalidateQueries({ queryKey: testCallKeys.one(call.id) });
            // One last ask, for the words said just before the call ended.
            void qc.invalidateQueries({ queryKey: testCallKeys.live(call.id) });
          }
        },
        onError: (message) => setProblem(message),
      });
      refreshLists();
    },
  });

  // The words of the call, as they are said: the server listens to Retell and the page asks it about once a second.
  const heard = useQuery({
    queryKey: testCallKeys.live(watchId ?? 'none'),
    queryFn: () => getTestCallLive(watchId!),
    enabled: watchId !== null && phase !== 'idle' && phase !== 'starting',
    retry: false,
    refetchInterval: (query) => ((phase === 'connecting' || phase === 'live') && query.state.data?.ended !== true ? LIVE_ASK_MS : false),
  });
  const lines = watchId !== null ? heard.data?.lines ?? NO_LINES : NO_LINES;

  const onCall = phase === 'starting' || phase === 'connecting' || phase === 'live';
  const ready = open && setup.data?.ready === true;
  const hangUp = () => void liveRef.current?.end();
  const voiceLevel = useCallback(() => liveRef.current?.level() ?? null, []);
  const toggleMute = () => {
    if (!liveRef.current) return;
    if (muted) liveRef.current.unmute(); else liveRef.current.mute();
    setMuted(!muted);
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Test calls"
        description="Talk to Alex, the assistant that answers inbound calls, right here in your browser. Pick a voice, change the prompt if you want, and run a test. Each call is saved below with its recording, transcript and your notes."
      />
      {!open && <p role="status" className="rounded-xl border bg-card px-5 py-4 text-sm font-medium">{LOCKED_NOTICE}</p>}
      {open && setup.isPending && <p className="text-sm text-muted-foreground">Loading…</p>}
      {setup.isError && <p role="alert" className="text-sm font-medium text-destructive">Test calls could not be loaded. Reload the page.</p>}
      {setup.data && !setup.data.ready && <p role="alert" className="text-sm font-medium text-destructive">{setup.data.problem}</p>}
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <section aria-label="Voice and prompt" className="space-y-4 rounded-xl border bg-card p-5">
          {open && (
            <TestSetupBar
              setups={setups}
              current={current}
              pendingEdits={pendingEdits}
              editor={{ voiceId: voiceId === LIVE_VOICE ? null : voiceId, prompt }}
              disabled={onCall || !ready}
              flush={flush}
              onLoad={load}
            />
          )}
          {draftProblem && <p role="alert" className="text-[13px] font-medium text-destructive">{draftProblem}</p>}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <span className="text-sm font-medium">Voice</span>
            <VoiceDialog value={voiceId} onChange={changeVoice} starred={starred} onToggleStar={stars.ready ? stars.toggle : undefined} starNotice={stars.notice} disabled={onCall || !open} />
          </div>
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <Label htmlFor="test-call-prompt">Prompt</Label>
              {current === null && edited !== null && livePrompt !== null && edited !== livePrompt && (
                <Button variant="link" size="sm" className="h-auto p-0" onClick={() => setEdited(null)} disabled={onCall}>Back to the live prompt</Button>
              )}
            </div>
            <Textarea
              id="test-call-prompt"
              value={prompt}
              onChange={(e) => changePrompt(e.target.value)}
              disabled={onCall || !ready}
              maxLength={TEST_CALL_PROMPT_MAX}
              className="h-[calc(100vh-24rem)] max-h-[38rem] min-h-80 resize-y text-sm leading-6"
              aria-describedby="test-call-prompt-help"
            />
            <p id="test-call-prompt-help" className="text-[13px] text-muted-foreground">
              {current
                ? 'What you type is kept as you type. Save a version when you want a point to come back to. Nothing here changes the live agent or its phone number.'
                : 'This starts as the prompt the live agent uses today. Your changes apply to your next test call only, and are not kept: save them as a setup to keep them. Nothing here changes the live agent or its phone number.'}
            </p>
            {ready && prompt.trim() === '' && <p className="text-[13px] font-medium text-warning">Write a prompt to run a test: a call cannot start on an empty one.</p>}
          </div>
        </section>
        <TestCallPanel
          voiceLevel={voiceLevel}
          phase={phase}
          canStart={ready && prompt.trim() !== ''}
          muted={muted}
          lines={lines}
          wordsUnavailable={phase === 'live' && lines.length === 0 && (heard.isError || heard.data?.ended === true)}
          problem={problem}
          onStart={() => start.mutate()}
          onEnd={hangUp}
          onToggleMute={toggleMute}
        />
      </div>
      {open && <TestCallList isAdmin={isAdmin} watchId={watchId} />}
    </div>
  );
}
