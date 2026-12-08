/**
 * The few Retell API calls the Test calls page needs, behind an interface so the routes and the service are tested
 * without the network. Retell is where the inbound agent lives; a test call is that agent in the browser.
 */
const RETELL_API = 'https://api.retellai.com';
const TIMEOUT_MS = 15_000;

/** Retell answered with an error, or did not answer. `status` 0 = no answer. The message never carries the key. */
export class RetellError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
    this.name = 'RetellError';
  }
}

export interface RetellAgent { voiceId: string; llmId: string | null }
export interface RetellVoice { voiceId: string; voiceName: string }
export interface CommunityVoice { providerVoiceId: string; publicUserId: string | null; name: string }
export interface RetellTurn { role: string; content: string }
export interface RetellCall {
  status: string;
  transcript: RetellTurn[] | null;
  recordingUrl: string | null;
  durationMs: number | null;
  endReason: string | null;
}

export interface RetellApi {
  getAgent(agentId: string): Promise<RetellAgent>;
  /** The whole saved LLM, as Retell holds it (its `general_prompt` is the agent's prompt). */
  getLlm(llmId: string): Promise<Record<string, unknown>>;
  createLlm(body: Record<string, unknown>): Promise<string>;
  listVoices(): Promise<RetellVoice[]>;
  searchCommunityVoices(query: string): Promise<CommunityVoice[]>;
  addCommunityVoice(input: { providerVoiceId: string; publicUserId: string | null; voiceName: string }): Promise<string>;
  /** Returns Retell's own answer (call_id, access_token, …), handed to the browser as is. */
  createWebCall(body: Record<string, unknown>): Promise<Record<string, unknown>>;
  getCall(callId: string): Promise<RetellCall>;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);
/** A link we will hand to a browser's audio player: https only. */
const httpsUrl = (v: unknown): string | null => {
  const s = str(v);
  return s && URL.canParse(s) && new URL(s).protocol === 'https:' ? s : null;
};
const need = (v: unknown, what: string): string => {
  const s = str(v);
  if (!s) throw new RetellError(502, `Retell's answer had no ${what}`);
  return s;
};

export function httpRetellApi(apiKey: string, fetchImpl: typeof fetch = fetch): RetellApi {
  async function call(method: string, path: string, body?: unknown): Promise<unknown> {
    let res: Response;
    try {
      res = await fetchImpl(`${RETELL_API}${path}`, {
        method,
        headers: { Authorization: `Bearer ${apiKey}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw new RetellError(0, 'Retell did not answer');
    }
    const text = await res.text();
    let data: unknown = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = null; }
    if (!res.ok) {
      const detail = isRecord(data) ? str(data.message) ?? str(data.error_message) ?? str(data.error) : null;
      throw new RetellError(res.status, `Retell refused ${method} ${path.split('/')[1] ?? path} (${res.status})${detail ? `: ${detail.slice(0, 300)}` : ''}`);
    }
    return data;
  }
  const record = async (method: string, path: string, body?: unknown): Promise<Record<string, unknown>> => {
    const data = await call(method, path, body);
    if (!isRecord(data)) throw new RetellError(502, `Retell's answer to ${path.split('/')[1] ?? path} was not an object`);
    return data;
  };

  return {
    async getAgent(agentId) {
      const a = await record('GET', `/get-agent/${encodeURIComponent(agentId)}`);
      const engine = isRecord(a.response_engine) ? a.response_engine : {};
      return { voiceId: need(a.voice_id, 'voice'), llmId: engine.type === 'retell-llm' ? str(engine.llm_id) : null };
    },
    getLlm: (llmId) => record('GET', `/get-retell-llm/${encodeURIComponent(llmId)}`),
    async createLlm(body) {
      return need((await record('POST', '/create-retell-llm', body)).llm_id, 'llm_id');
    },
    async listVoices() {
      const data = await call('GET', '/list-voices');
      if (!Array.isArray(data)) return [];
      return data.filter(isRecord).flatMap((v) => (str(v.voice_id) && str(v.voice_name) ? [{ voiceId: v.voice_id as string, voiceName: v.voice_name as string }] : []));
    },
    async searchCommunityVoices(query) {
      const data = await record('POST', '/search-community-voice', { search_query: query, voice_provider: 'elevenlabs' });
      const voices = Array.isArray(data.voices) ? data.voices : [];
      return voices.filter(isRecord).flatMap((v) => (str(v.provider_voice_id) ? [{ providerVoiceId: v.provider_voice_id as string, publicUserId: str(v.public_user_id), name: str(v.name) ?? '' }] : []));
    },
    async addCommunityVoice({ providerVoiceId, publicUserId, voiceName }) {
      const body = { provider_voice_id: providerVoiceId, voice_name: voiceName, voice_provider: 'elevenlabs', ...(publicUserId ? { public_user_id: publicUserId } : {}) };
      return need((await record('POST', '/add-community-voice', body)).voice_id, 'voice_id');
    },
    createWebCall: (body) => record('POST', '/v3/create-web-call', body),
    async getCall(callId) {
      const c = await record('GET', `/v2/get-call/${encodeURIComponent(callId)}`);
      const turns = Array.isArray(c.transcript_object) ? c.transcript_object.filter(isRecord).flatMap((t) => (typeof t.role === 'string' && typeof t.content === 'string' ? [{ role: t.role, content: t.content }] : [])) : null;
      return {
        status: str(c.call_status) ?? 'registered',
        transcript: turns,
        recordingUrl: httpsUrl(c.recording_url),
        durationMs: typeof c.duration_ms === 'number' && Number.isFinite(c.duration_ms) ? Math.round(c.duration_ms) : null,
        endReason: str(c.disconnection_reason),
      };
    },
  };
}
