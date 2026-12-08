/**
 * What a test call needs from Retell: the live agent's prompt to start from, the chosen voice imported, the edited
 * prompt saved (Retell cannot swap a prompt per call, only point a call at a saved one), the call itself, and its
 * results afterwards.
 */
import { createHash } from 'node:crypto';
import { catalogVoice, type BrowserCallTurn } from '@cti/contracts';
import { RetellError, type RetellApi } from '../retell/client.js';
import type { TestCallPatch, TestCallRow, TestCallStore } from './store.js';

/** How long the live agent's settings are reused before being read again. */
const LIVE_TTL_MS = 60_000;
/** A finished call's recording can arrive a little after the call; stop asking after this long. */
export const RESULTS_WAIT_MS = 10 * 60_000;
/** A call created at Retell that nobody joined is given up on after this long. */
export const NEVER_JOINED_MS = 3 * 60_000;
/** A call claimed here whose id never came back from Retell (a crash in between) is given up on after this long. */
export const NEVER_CREATED_MS = 2 * 60_000;
/** Fields of a saved Retell LLM that are Retell's own, not settings to copy. */
const LLM_OWN_FIELDS = ['llm_id', 'version', 'is_published', 'last_modification_timestamp'] as const;

/** The call cannot run for a reason the person can read. */
export class TestCallProblem extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TestCallProblem';
  }
}

export const NOT_PROMPT_AGENT = 'The Retell agent is not set up as a single-prompt agent, so its prompt cannot be changed from here.';

interface Live { agentVoiceId: string; llmId: string; llm: Record<string, unknown>; prompt: string }

export interface TestCallService {
  /** The live agent's own prompt. Throws TestCallProblem or RetellError. */
  livePrompt(): Promise<string>;
  /** Creates the call at Retell for `row` and returns Retell's answer for the browser. */
  start(row: TestCallRow): Promise<{ retellCallId: string; answer: Record<string, unknown> }>;
  /** What changed at Retell since `row` was saved; null when nothing did or the call is settled. */
  changes(row: TestCallRow): Promise<TestCallPatch | null>;
}

export const voiceNameAtRetell = (slug: string): string => `Lead Specialist ${slug}`;
export const promptHash = (text: string): string => createHash('sha256').update(text).digest('hex');

/** Nothing more will come from Retell for this call. */
export function isSettled(row: TestCallRow, now: Date): boolean {
  if (row.status === 'failed') return true;
  if (!row.retellCallId) return row.status !== 'started' || now.getTime() - row.createdAt.getTime() > NEVER_CREATED_MS;
  if (row.status !== 'ended') return false;
  return Boolean(row.recordingUrl) || now.getTime() - (row.endedAt ?? row.createdAt).getTime() > RESULTS_WAIT_MS;
}

export function createTestCallService(deps: { retell: RetellApi; agentId: string; store: TestCallStore; now?: () => Date }): TestCallService {
  const { retell, agentId, store } = deps;
  const now = deps.now ?? (() => new Date());
  let cached: { at: number; live: Live } | null = null;

  async function live(): Promise<Live> {
    if (cached && now().getTime() - cached.at < LIVE_TTL_MS) return cached.live;
    const agent = await retell.getAgent(agentId);
    if (!agent.llmId) throw new TestCallProblem(NOT_PROMPT_AGENT);
    const llm = await retell.getLlm(agent.llmId);
    const value: Live = { agentVoiceId: agent.voiceId, llmId: agent.llmId, llm, prompt: typeof llm.general_prompt === 'string' ? llm.general_prompt : '' };
    cached = { at: now().getTime(), live: value };
    return value;
  }

  /** Retell's id for a Voice picker voice, importing it from ElevenLabs' library the first time it is used. */
  async function retellVoice(slug: string): Promise<string> {
    const voice = catalogVoice(slug);
    if (!voice) throw new TestCallProblem('That voice is no longer on the list. Pick another one.');
    const saved = await store.savedVoice(slug);
    if (saved) return saved;
    const name = voiceNameAtRetell(slug);
    const existing = (await retell.listVoices()).find((v) => v.voiceName === name);
    let id = existing?.voiceId;
    if (!id) {
      const found = (await retell.searchCommunityVoices(voice.elevenLabsId)).find((v) => v.providerVoiceId === voice.elevenLabsId);
      if (!found) throw new TestCallProblem('Retell could not find that voice in the ElevenLabs library. Pick another one.');
      id = await retell.addCommunityVoice({ providerVoiceId: voice.elevenLabsId, publicUserId: found.publicUserId, voiceName: name });
    }
    await store.saveVoice(slug, id);
    return id;
  }

  /** The saved Retell LLM for an edited prompt: a copy of the live agent's settings with only the prompt changed. */
  async function llmFor(current: Live, prompt: string): Promise<string> {
    const copy = Object.fromEntries(Object.entries(current.llm).filter(([key]) => !(LLM_OWN_FIELDS as readonly string[]).includes(key)));
    const body = { ...copy, general_prompt: prompt };
    // Hashed with the copied settings: when the live agent's model or tools change, the same prompt gets a fresh copy.
    const hash = promptHash(JSON.stringify(body));
    const saved = await store.savedLlm(current.llmId, hash);
    if (saved) return saved;
    const llmId = await retell.createLlm(body);
    await store.saveLlm(current.llmId, hash, llmId);
    return llmId;
  }

  return {
    async livePrompt() {
      return (await live()).prompt;
    },

    async start(row) {
      const current = await live();
      const agent: Record<string, unknown> = {};
      if (row.voiceId) agent.voice_id = await retellVoice(row.voiceId);
      if (row.prompt.trim() !== current.prompt.trim()) agent.response_engine = { type: 'retell-llm', llm_id: await llmFor(current, row.prompt) };
      const answer = await retell.createWebCall({
        agent_id: agentId,
        // Only our own id: nothing about the person goes to Retell.
        metadata: { test_call_id: row.id },
        ...(Object.keys(agent).length > 0 ? { agent_override: { agent } } : {}),
      });
      const retellCallId = typeof answer.call_id === 'string' ? answer.call_id : '';
      if (!retellCallId) throw new RetellError(502, "Retell's answer had no call id");
      return { retellCallId, answer };
    },

    async changes(row) {
      const at = now();
      if (isSettled(row, at) || !row.retellCallId) return null;
      const call = await retell.getCall(row.retellCallId);
      if (call.status === 'ended') {
        const transcript: BrowserCallTurn[] | null = call.transcript ? call.transcript.filter((t): t is BrowserCallTurn => t.role === 'agent' || t.role === 'user') : row.transcript;
        return { status: 'ended', endedAt: row.endedAt ?? at, transcript, recordingUrl: call.recordingUrl, durationMs: call.durationMs, endReason: call.endReason };
      }
      if (call.status === 'error' || call.status === 'not_connected') return { status: 'failed', endedAt: at, endReason: call.endReason ?? call.status };
      if (call.status === 'registered' && at.getTime() - row.createdAt.getTime() > NEVER_JOINED_MS) return { status: 'failed', endedAt: at, endReason: 'never_joined' };
      return null;
    },
  };
}
