import type { CommunityVoice, RetellApi, RetellCall, RetellVoice } from '../retell/client.js';

/** An in-memory Retell for tests: records what was asked, answers from its fields. */
export class FakeRetell implements RetellApi {
  agent = { voiceId: 'retell-Live', llmId: 'llm_live' as string | null };
  llm: Record<string, unknown> = { llm_id: 'llm_live', version: 3, is_published: true, last_modification_timestamp: 1, general_prompt: 'You are Alex.', begin_message: 'Hi, this is Alex.', start_speaker: 'agent', model_config: { primary: 'gpt-x' }, general_tools: [{ type: 'end_call', name: 'end_call' }] };
  voices: RetellVoice[] = [];
  community: CommunityVoice[] = [];
  calls = new Map<string, RetellCall>();
  createdLlms: Array<Record<string, unknown>> = [];
  addedVoices: Array<{ providerVoiceId: string; publicUserId: string | null; voiceName: string }> = [];
  webCalls: Array<Record<string, unknown>> = [];
  agentReads = 0;
  failWith: Error | null = null;

  private check() { if (this.failWith) throw this.failWith; }
  async getAgent() { this.check(); this.agentReads += 1; return { voiceId: this.agent.voiceId, llmId: this.agent.llmId }; }
  async getLlm() { this.check(); return this.llm; }
  async createLlm(body: Record<string, unknown>) { this.check(); this.createdLlms.push(body); return `llm_new_${this.createdLlms.length}`; }
  async listVoices() { this.check(); return this.voices; }
  async searchCommunityVoices() { this.check(); return this.community; }
  async addCommunityVoice(input: { providerVoiceId: string; publicUserId: string | null; voiceName: string }) { this.check(); this.addedVoices.push(input); return `custom-${input.providerVoiceId}`; }
  async createWebCall(body: Record<string, unknown>) {
    this.check();
    this.webCalls.push(body);
    return { call_id: `call_${this.webCalls.length}`, access_token: 'tok', transport: 'gateway', ice_servers: [], expires_at: 1 };
  }
  async getCall(callId: string) {
    this.check();
    return this.calls.get(callId) ?? { status: 'registered', transcript: null, recordingUrl: null, durationMs: null, endReason: null };
  }
}
