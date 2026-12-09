import { useEffect, useRef, type ReactNode } from 'react';
import { attachWisp, onWispFrame, setWispMode, setWispVoice, wispView, type WispMode } from '@/lib/wisp-engine';
import { cn } from '@/lib/utils';

/** What an element needs to carry the wisp: put it on the element, and `<Wisp />` inside it. */
export const WISP_HOST = 'wisp-host relative isolate overflow-hidden';

/**
 * The moving accent, filling its parent (which needs WISP_HOST). `seed` picks which patch of the picture shows, so
 * neighbours differ; `zoom` is how much of it (smaller is calmer, for small elements).
 */
export function Wisp({ seed = 0, zoom = 0.45, className }: { seed?: number; zoom?: number; className?: string }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => (ref.current ? attachWisp(ref.current, wispView(seed, zoom)) : undefined), [seed, zoom]);
  return <canvas ref={ref} aria-hidden className={cn('pointer-events-none absolute inset-0 -z-10 size-full', className)} />;
}

export type OrbState = 'idle' | 'listening' | 'talking';
const ORB_MODE: Record<OrbState, WispMode> = { idle: 'idle', listening: 'listen', talking: 'talk' };

/**
 * The voice of the call as a ball of the wisp: it rests, breathes while it listens, and swells while Alex talks. It
 * is decoration: say the same thing in words beside it.
 */
export function VoiceOrb({ state, level, className, children }: {
  state: OrbState;
  /** The real voice's loudness, when the call can give it: the orb then moves with the sound itself. */
  level?: () => number | null;
  className?: string;
  children?: ReactNode;
}) {
  const ref = useRef<HTMLSpanElement | null>(null);
  useEffect(() => {
    setWispMode(ORB_MODE[state]);
    return () => setWispMode('idle');
  }, [state]);
  useEffect(() => {
    if (!level) return undefined;
    setWispVoice(level);
    return () => setWispVoice(null);
  }, [level]);
  useEffect(() => onWispFrame((amp) => {
    const orb = ref.current;
    if (!orb) return;
    orb.style.transform = `scale(${(1 + 0.09 * amp).toFixed(3)})`;
    orb.style.boxShadow = `0 8px ${(28 + 40 * amp).toFixed(0)}px -8px rgb(192 38 211 / ${(0.45 + 0.4 * amp).toFixed(2)}), inset 0 0 0 1px rgb(255 255 255 / 0.5)`;
  }), []);
  return (
    <span ref={ref} aria-hidden data-orb={state} className={cn(WISP_HOST, 'voice-orb grid shrink-0 place-items-center rounded-full will-change-transform', className)}>
      <Wisp seed={1.35} zoom={0.95} />
      {children}
    </span>
  );
}
