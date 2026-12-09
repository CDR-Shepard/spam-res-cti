/**
 * The wisp: the app's one accent, a smoke-like surface of purple, pink and orange that never stops moving. One
 * hidden WebGL surface paints it; every element that carries the accent shows its own patch of that picture, so any
 * number of them cost one painting a frame. While a test call runs it stirs with the voice (see `setWispMode`).
 *
 * It moves even when the device asks for reduced motion. That is the owner's decision (2026-12-09): the movement is
 * the accent. Where WebGL is missing nothing is drawn and the still gradient under each element (`.wisp-host`) shows.
 */
export type WispMode = 'idle' | 'listen' | 'talk';
/** Which patch of the picture an element shows: where (0 to 1 each way) and how much of its height. */
export interface WispView { ox: number; oy: number; zoom: number }

const SRC_W = 640;
const SRC_H = 400;
/** How often an element's size is re-read, in frames. */
const RESIZE_EVERY = 30;
const MAX_PIXEL_RATIO = 2;

/** How loud the voice is at `seconds`, 0 to 1. Talking comes in phrases of syllables; listening is a slow breath. */
export function voiceLevel(mode: WispMode, seconds: number): number {
  if (mode === 'idle') return 0.05;
  if (mode === 'listen') return 0.16 + 0.08 * Math.sin(seconds * 1.6);
  const phrase = Math.sin(seconds * 0.9) > -0.55 ? 1 : 0.08;
  return phrase * (0.45 + 0.55 * Math.abs(Math.sin(seconds * 9.1) * Math.sin(seconds * 5.3 + 1.2)));
}

/** A different patch for each `seed`, so two accents side by side do not show the same swirl. */
export function wispView(seed: number, zoom: number): WispView {
  return { ox: (seed * 0.37) % 1, oy: (seed * 0.61) % 1, zoom };
}

/** The part of the picture that fills a `w` by `h` element without stretching it. */
export function cropRect(w: number, h: number, view: WispView): { sx: number; sy: number; sw: number; sh: number } {
  const sh = SRC_H * Math.min(1, Math.max(0.05, view.zoom));
  const sw = Math.min(SRC_W, sh * (w / Math.max(1, h)));
  return { sx: (SRC_W - sw) * view.ox, sy: (SRC_H - sh) * view.oy, sw, sh };
}

const VERTEX = 'attribute vec2 p; void main(){ gl_Position = vec4(p,0.,1.); }';
const FRAGMENT = `precision highp float;
uniform vec2 r; uniform float t; uniform float amp;
float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
float fbm(vec2 p){ float v=0., a=.5; mat2 m=mat2(.8,.6,-.6,.8);
  for(int i=0;i<5;i++){ v+=a*n(p); p=m*p*2.03+11.; a*=.5; } return v; }
void main(){
  vec2 uv = gl_FragCoord.xy / r;
  vec2 p = (uv - .5) * vec2(r.x / r.y, 1.) * 2.4;
  vec2 q = vec2(fbm(p + t*.9), fbm(p + vec2(5.2,1.3) - t*.7));
  vec2 w = vec2(fbm(p + 3.2*q + vec2(1.7,9.2) + t*1.3), fbm(p + 3.2*q + vec2(8.3,2.8) - t));
  float f = fbm(p + (2.6 + 1.6*amp) * w);
  vec3 violet = vec3(.36,.13,.78), magenta = vec3(.80,.16,.80), rose = vec3(.96,.27,.42),
       orange = vec3(.99,.58,.24), cream = vec3(1.,.93,.78);
  vec3 c = mix(violet, magenta, smoothstep(.25,.62,f));
  c = mix(c, rose, smoothstep(.40,.80,w.x));
  c = mix(c, orange, smoothstep(.48,.86,w.y) * smoothstep(.3,.7,f));
  float wisp = pow(smoothstep(.50,.92, f + .35*q.x), 3.);
  c = mix(c, cream, wisp * (.55 + .35*amp));
  c += .10 * amp * cream * smoothstep(.6,1.,w.x*w.y*3.);
  gl_FragColor = vec4(c, 1.);
}`;

interface Target { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D | null; view: WispView }
interface Painter { source: HTMLCanvasElement; paint(clock: number, amp: number): void }

const targets = new Set<Target>();
const listeners = new Set<(amp: number) => void>();
let painter: Painter | null | undefined;
let mode: WispMode = 'idle';
let voice: (() => number | null) | null = null;
let amp = 0;
let clock = 0;
let last = 0;
let frames = 0;
let running = false;

function makePainter(): Painter | null {
  if (typeof document === 'undefined' || typeof WebGLRenderingContext === 'undefined') return null;
  const source = document.createElement('canvas');
  source.width = SRC_W;
  source.height = SRC_H;
  const gl = source.getContext('webgl', { preserveDrawingBuffer: true, antialias: false });
  if (!gl) return null;
  const program = gl.createProgram();
  for (const [type, text] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(type);
    if (!shader || !program) return null;
    gl.shaderSource(shader, text);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  if (!program) return null;
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const at = gl.getAttribLocation(program, 'p');
  gl.enableVertexAttribArray(at);
  gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
  gl.uniform2f(gl.getUniformLocation(program, 'r'), SRC_W, SRC_H);
  const uT = gl.getUniformLocation(program, 't');
  const uA = gl.getUniformLocation(program, 'amp');
  return {
    source,
    paint: (c, a) => { gl.uniform1f(uT, c); gl.uniform1f(uA, a); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); },
  };
}

function fit(target: Target): void {
  const ratio = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO);
  const w = Math.max(2, Math.round(target.canvas.clientWidth * ratio));
  const h = Math.max(2, Math.round(target.canvas.clientHeight * ratio));
  if (target.canvas.width !== w || target.canvas.height !== h) { target.canvas.width = w; target.canvas.height = h; }
}

function frame(now: number): void {
  if (!painter || (targets.size === 0 && listeners.size === 0)) { running = false; return; }
  const dt = Math.max(0, Math.min(0.05, (now - last) / 1000));
  last = now;
  const heard = voice ? voice() : null;
  // A real voice is followed closely; the made-up one is eased so it does not flicker.
  const target = heard === null ? voiceLevel(mode, now / 1000) : 0.12 + 0.88 * heard;
  amp += (target - amp) * Math.min(1, dt * (heard === null ? 9 : 16));
  clock += dt * (0.1 + 0.3 * amp);
  painter.paint(clock, amp);
  const refit = frames++ % RESIZE_EVERY === 0;
  for (const target of targets) {
    if (refit) fit(target);
    if (!target.ctx) continue;
    const { sx, sy, sw, sh } = cropRect(target.canvas.width, target.canvas.height, target.view);
    target.ctx.drawImage(painter.source, sx, sy, sw, sh, 0, 0, target.canvas.width, target.canvas.height);
  }
  for (const listener of listeners) listener(amp);
  requestAnimationFrame(frame);
}

function start(): boolean {
  if (painter === undefined) painter = makePainter();
  if (!painter) return false;
  if (!running) { running = true; last = performance.now(); frames = 0; requestAnimationFrame(frame); }
  return true;
}

/** Shows the wisp on `canvas` until the returned function is called. Does nothing where WebGL is missing. */
export function attachWisp(canvas: HTMLCanvasElement, view: WispView): () => void {
  if (painter === null || (painter === undefined && typeof WebGLRenderingContext === 'undefined')) return () => {};
  const target: Target = { canvas, ctx: canvas.getContext('2d'), view };
  targets.add(target);
  if (!start()) { targets.delete(target); return () => {}; }
  fit(target);
  return () => { targets.delete(target); };
}

/** Calls `listener` every frame with how loud the voice is (0 to 1), until the returned function is called. */
export function onWispFrame(listener: (amp: number) => void): () => void {
  listeners.add(listener);
  if (!start()) { listeners.delete(listener); return () => {}; }
  return () => { listeners.delete(listener); };
}

/** Whether the wisp is resting, listening or stirring with speech. Every accent on the page follows it. */
export function setWispMode(next: WispMode): void { mode = next; }

/**
 * Has the wisp follow a real voice: `read` gives its loudness now, 0 to 1, or null when it cannot tell (the wisp then
 * goes by `setWispMode`). Pass null to stop.
 */
export function setWispVoice(read: (() => number | null) | null): void { voice = read; }
