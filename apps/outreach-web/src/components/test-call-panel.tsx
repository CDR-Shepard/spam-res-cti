import { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, PhoneOff } from 'lucide-react';
import { VoiceOrb, type OrbState } from '@/components/wisp';
import { Button } from '@/components/ui/button';
import type { BrowserCallLine } from '@cti/contracts';
import type { LiveStatus } from '@/lib/test-call-session';

export type CallPhase = 'idle' | 'starting' | LiveStatus;

const PHASE_WORDS: Record<CallPhase, string> = {
  idle: '',
  starting: 'Getting the call ready…',
  connecting: 'Connecting. Allow the microphone if your browser asks.',
  live: 'You are on the call. Talk as a seller would.',
  ended: 'Call ended. The recording and full transcript are saved below.',
};

export interface TestCallPanelProps {
  phase: CallPhase;
  /** Run test can be pressed: test calls are set up and there is a prompt. */
  canStart: boolean;
  muted: boolean;
  lines: readonly BrowserCallLine[];
  /** The server could not get the words for this call while it runs (they are still saved afterwards). */
  wordsUnavailable: boolean;
  problem: string;
  /** How loud Alex is right now (0 to 1), or null when the call cannot say. Keep it the same function between renders. */
  voiceLevel?: () => number | null;
  onStart(): void;
  onEnd(): void;
  onToggleMute(): void;
}

/** The right-hand side of Test calls: start a call, watch what is said as it is said, mute and hang up. */
export function TestCallPanel({ phase, canStart, muted, lines, wordsUnavailable, problem, voiceLevel, onStart, onEnd, onToggleMute }: TestCallPanelProps) {
  const onCall = phase === 'starting' || phase === 'connecting' || phase === 'live';
  const showLines = onCall || lines.length > 0;
  const orb = useOrbState(phase, lines, voiceLevel);
  return (
    <section aria-labelledby="test-call-panel-title" className="flex min-h-[26rem] flex-col rounded-xl border bg-card lg:sticky lg:top-4 lg:h-[calc(100vh-11rem)] lg:max-h-[46rem]">
      <h2 id="test-call-panel-title" className="border-b px-5 py-3 text-sm font-semibold">Test call</h2>
      <div className="flex min-h-0 flex-1 flex-col">
        {onCall && (
          <div className="flex items-center gap-3 border-b px-5 py-3">
            <VoiceOrb state={orb} level={phase === 'live' ? voiceLevel : undefined} className="size-11" />
            <p className="text-[13px] font-medium">{ORB_WORDS[phase === 'live' ? orb : 'idle']}</p>
          </div>
        )}
        {showLines
          ? <LiveTranscript lines={lines} waiting={onCall} unavailable={wordsUnavailable} />
          : (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 px-5 text-center">
              <VoiceOrb state="idle" className="mb-2 size-20" />
              <p className="text-sm font-medium">Start a voice call</p>
              <p className="max-w-[16rem] text-[13px] text-muted-foreground">Uses your microphone and speakers. What is said shows here while you talk.</p>
            </div>
          )}
      </div>
      <div className="space-y-3 border-t px-5 py-4">
        {!onCall && <Button variant="brand" className="w-full" onClick={onStart} disabled={!canStart}>{lines.length > 0 ? 'Run another test' : 'Run test'}</Button>}
        {onCall && (
          <div className="flex gap-2">
            <Button variant="outline" className="flex-1" onClick={onToggleMute} disabled={phase !== 'live'} aria-pressed={muted}>
              {muted ? <MicOff aria-hidden /> : <Mic aria-hidden />} {muted ? 'Unmute' : 'Mute'}
            </Button>
            <Button variant="destructive" className="flex-1" onClick={onEnd} disabled={phase === 'starting'}>
              <PhoneOff aria-hidden /> End call
            </Button>
          </div>
        )}
        <p role="status" aria-live="polite" className="min-h-5 text-[13px] text-muted-foreground">{phase === 'ended' && problem ? '' : PHASE_WORDS[phase]}</p>
        {problem && <p role="alert" className="text-sm font-medium text-destructive">{problem}</p>}
      </div>
    </section>
  );
}

const ORB_WORDS: Record<OrbState, string> = { idle: 'Connecting…', listening: 'Listening', talking: 'Alex is talking' };
/** How long after Alex's last new words the orb keeps stirring, when it has only the words to go by. */
const TALK_HOLD_MS = 1600;
/** How often the call's sound is checked for the "Alex is talking" label, in milliseconds. */
const LISTEN_EVERY_MS = 80;
/** Loudness (0 to 1) above which Alex counts as talking. */
const TALK_LEVEL = 0.12;
/** How long it must stay quiet before the label goes back to Listening: the gaps between words are shorter. */
const QUIET_MS = 450;

/**
 * What the orb shows. It goes by the sound of the call itself where that can be read (`voiceLevel`), which is as
 * fast as the voice. Otherwise it goes by the words, which arrive a little late: Alex is talking while her newest
 * line is still growing.
 */
function useOrbState(phase: CallPhase, lines: readonly BrowserCallLine[], voiceLevel?: () => number | null): OrbState {
  const [heard, setHeard] = useState<boolean | null>(null);
  useEffect(() => {
    if (phase !== 'live' || !voiceLevel) { setHeard(null); return undefined; }
    let quietSince = 0;
    const timer = setInterval(() => {
      const level = voiceLevel();
      if (level === null) { setHeard(null); return; }
      if (level > TALK_LEVEL) { quietSince = 0; setHeard(true); return; }
      if (quietSince === 0) quietSince = Date.now();
      if (Date.now() - quietSince >= QUIET_MS) setHeard(false);
    }, LISTEN_EVERY_MS);
    return () => clearInterval(timer);
  }, [phase, voiceLevel]);

  const last = lines[lines.length - 1];
  const newest = last ? `${lines.length}:${last.role}:${last.content.length}` : '';
  const agentLast = last?.role === 'agent';
  const [wordsGrowing, setWordsGrowing] = useState(false);
  useEffect(() => {
    if (phase !== 'live' || !agentLast) { setWordsGrowing(false); return undefined; }
    setWordsGrowing(true);
    const timer = setTimeout(() => setWordsGrowing(false), TALK_HOLD_MS);
    return () => clearTimeout(timer);
  }, [phase, agentLast, newest]);

  if (phase !== 'live') return 'idle';
  return (heard ?? wordsGrowing) ? 'talking' : 'listening';
}

/** How close to the bottom still counts as "following along", in pixels. */
const NEAR_BOTTOM_PX = 48;

function LiveTranscript({ lines, waiting, unavailable }: { lines: readonly BrowserCallLine[]; waiting: boolean; unavailable: boolean }) {
  // Keep the newest line in view, as a chat does, unless the person has scrolled up to read. Only this box is
  // scrolled, never the page.
  const boxRef = useRef<HTMLDivElement | null>(null);
  const followRef = useRef(true);
  const last = lines[lines.length - 1]?.content ?? '';
  useEffect(() => {
    const box = boxRef.current;
    if (box && followRef.current) box.scrollTop = box.scrollHeight;
  }, [lines.length, last]);
  const onScroll = () => {
    const box = boxRef.current;
    if (box) followRef.current = box.scrollHeight - box.scrollTop - box.clientHeight <= NEAR_BOTTOM_PX;
  };
  return (
    <div ref={boxRef} onScroll={onScroll} tabIndex={0} role="log" aria-label="Live transcript" className="flex-1 overflow-y-auto px-5 py-4 text-sm leading-6 outline-none focus-visible:ring-2 focus-visible:ring-ring/50">
      {lines.length === 0 && waiting && (
        <p className="text-muted-foreground">
          {unavailable ? 'The words are not coming through live on this call. The full transcript is saved when it ends.' : 'Waiting for the first words…'}
        </p>
      )}
      <ol className="space-y-3">
        {lines.map((line, i) => (
          // Lines can repeat word for word ("Yes."), so the index is the key.
          <li key={i} className={line.role === 'agent' ? 'pr-6' : 'pl-6'}>
            <p className="text-[11px] font-medium tracking-[0.04em] text-muted-foreground uppercase">{line.role === 'agent' ? 'Alex' : 'You'}</p>
            <p className={line.role === 'agent' ? 'rounded-lg bg-muted/60 px-3 py-2' : 'rounded-lg border px-3 py-2'}>{line.content}</p>
          </li>
        ))}
      </ol>
    </div>
  );
}
