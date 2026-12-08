import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Phone, PhoneOff } from 'lucide-react';
import { TEST_CALL_PROMPT_MAX } from '@cti/contracts';
import { PageHeader } from '@/components/layout/page-header';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/lib/auth';
import { errorText } from '@/lib/outreach-words';
import { joinTestCall, type LiveCall, type LiveStatus } from '@/lib/test-call-session';
import { BETA_NOTICE, createTestCall, getTestCallSetup, TEST_CALLS_OPEN, testCallKeys } from '@/lib/test-calls';
import { getMyPicks, knownPicks, voiceLabel, voicePicksKeys, VOICES } from '@/lib/voice-picker';
import { TestCallList } from './test-call-list';

const LIVE_VOICE = '';
type Phase = 'idle' | 'starting' | LiveStatus;
const PHASE_WORDS: Record<Phase, string> = {
  idle: '',
  starting: 'Getting the call ready…',
  connecting: 'Connecting. Allow the microphone if your browser asks.',
  live: 'You are on the call. Talk as a seller would.',
  ended: 'Call ended. The recording and transcript will show below in a moment.',
};

/**
 * Test calls: talk to Alex (the inbound agent) in the browser with a chosen voice and an edited prompt, instead of
 * changing the live agent and dialing its number. Every call is kept below with its recording, transcript and notes.
 */
export function TestCallsPage({ open = TEST_CALLS_OPEN }: { open?: boolean }) {
  const auth = useAuth();
  const isAdmin = Boolean(auth.user?.isAdmin || auth.user?.isSuperAdmin);
  const qc = useQueryClient();
  const setup = useQuery({ queryKey: testCallKeys.setup, queryFn: getTestCallSetup, retry: false, staleTime: 60_000, enabled: open });
  const mine = useQuery({ queryKey: voicePicksKeys.mine, queryFn: getMyPicks, retry: false, enabled: open });
  const starred = knownPicks(mine.data ?? []);
  const livePrompt = setup.data?.livePrompt ?? null;

  const [voiceId, setVoiceId] = useState(LIVE_VOICE);
  // null = the person has not typed: the box shows the live prompt once it arrives.
  const [edited, setEdited] = useState<string | null>(null);
  const prompt = edited ?? livePrompt ?? '';
  const [phase, setPhase] = useState<Phase>('idle');
  const [muted, setMuted] = useState(false);
  const [problem, setProblem] = useState('');
  const [watchId, setWatchId] = useState<string | null>(null);
  const liveRef = useRef<LiveCall | null>(null);

  // Leaving the page hangs up: a call nobody is listening to would keep running until it timed out.
  const goneRef = useRef(false);
  useEffect(() => {
    goneRef.current = false;
    return () => { goneRef.current = true; void liveRef.current?.end(); };
  }, []);

  const refreshLists = () => void qc.invalidateQueries({ queryKey: ['test-calls', 'list'] });

  const start = useMutation({
    mutationFn: () => createTestCall({ voiceId: voiceId === LIVE_VOICE ? null : voiceId, prompt }),
    onMutate: () => { setProblem(''); setMuted(false); setPhase('starting'); },
    onError: (err) => { setPhase('idle'); setProblem(errorText(err)); },
    onSuccess: (call) => {
      // The page was left while the call was being saved: do not open a microphone nobody can hang up.
      if (goneRef.current) return;
      setWatchId(call.id);
      liveRef.current = joinTestCall(call.id, {
        onStatus: (status) => {
          setPhase(status);
          if (status === 'ended') { liveRef.current = null; refreshLists(); void qc.invalidateQueries({ queryKey: testCallKeys.one(call.id) }); }
        },
        onError: (message) => setProblem(message),
      });
      refreshLists();
    },
  });

  const onCall = phase === 'starting' || phase === 'connecting' || phase === 'live';
  const ready = open && setup.data?.ready === true;
  const hangUp = () => void liveRef.current?.end();
  const toggleMute = () => {
    if (!liveRef.current) return;
    if (muted) liveRef.current.unmute(); else liveRef.current.mute();
    setMuted(!muted);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Test calls"
        description="Talk to Alex, the assistant that answers inbound calls, right here in your browser. Pick a voice, change the prompt if you want, and start. Each call is saved below with its recording, transcript and your notes."
      />
      <p role="status" className="rounded-xl border bg-card px-5 py-4 text-sm font-medium">{BETA_NOTICE}</p>
      <Card>
        <CardHeader>
          <CardTitle>New test call</CardTitle>
          <CardDescription>This uses your microphone and speakers. Nothing here changes the live agent or its phone number.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          {open && setup.isPending && <p className="text-sm text-muted-foreground">Loading…</p>}
          {setup.isError && <p role="alert" className="text-sm font-medium text-destructive">Test calls could not be loaded. Reload the page.</p>}
          {setup.data && !setup.data.ready && <p role="alert" className="text-sm font-medium text-destructive">{setup.data.problem}</p>}
          <div className="space-y-1.5">
            <Label htmlFor="test-call-voice">Voice</Label>
            <NativeSelect id="test-call-voice" value={voiceId} onChange={(e) => setVoiceId(e.target.value)} disabled={onCall || !open} className="max-w-md">
              <option value={LIVE_VOICE}>The live agent’s current voice</option>
              {starred.length > 0 && (
                <optgroup label="Your starred voices">
                  {VOICES.filter((v) => starred.includes(v.id)).map((v) => <option key={v.id} value={v.id}>{voiceLabel(v)}</option>)}
                </optgroup>
              )}
              <optgroup label={starred.length > 0 ? 'All other voices' : 'Voices'}>
                {VOICES.filter((v) => !starred.includes(v.id)).map((v) => <option key={v.id} value={v.id}>{voiceLabel(v)}</option>)}
              </optgroup>
            </NativeSelect>
          </div>
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <Label htmlFor="test-call-prompt">Prompt</Label>
              {edited !== null && livePrompt !== null && edited !== livePrompt && (
                <Button variant="link" size="sm" className="h-auto p-0" onClick={() => setEdited(null)} disabled={onCall}>Back to the live prompt</Button>
              )}
            </div>
            <Textarea
              id="test-call-prompt"
              value={prompt}
              onChange={(e) => setEdited(e.target.value)}
              disabled={onCall || !ready}
              maxLength={TEST_CALL_PROMPT_MAX}
              rows={14}
              className="font-mono text-[13px] leading-5"
              aria-describedby="test-call-prompt-help"
            />
            <p id="test-call-prompt-help" className="text-[13px] text-muted-foreground">
              This starts as the prompt the live agent uses today. Your changes apply to this test call only.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {!onCall && (
              <Button onClick={() => start.mutate()} disabled={!ready || prompt.trim() === ''}>
                <Phone aria-hidden /> Start call
              </Button>
            )}
            {onCall && (
              <>
                <Button variant="destructive" onClick={hangUp} disabled={phase === 'starting'}>
                  <PhoneOff aria-hidden /> End call
                </Button>
                <Button variant="outline" onClick={toggleMute} disabled={phase !== 'live'} aria-pressed={muted}>
                  {muted ? <MicOff aria-hidden /> : <Mic aria-hidden />} {muted ? 'Unmute' : 'Mute'}
                </Button>
              </>
            )}
            <span role="status" aria-live="polite" className="text-sm text-muted-foreground">{phase === 'ended' && problem ? '' : PHASE_WORDS[phase]}</span>
          </div>
          {problem && <p role="alert" className="text-sm font-medium text-destructive">{problem}</p>}
        </CardContent>
      </Card>
      {open && <TestCallList isAdmin={isAdmin} watchId={watchId} />}
    </div>
  );
}
