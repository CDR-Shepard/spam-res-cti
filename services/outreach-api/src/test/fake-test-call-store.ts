import type { TestCallPatch, TestCallRow, TestCallStore } from '../test-calls/store.js';

/** An in-memory TestCallStore for route and service tests. `people` names who ran a call. */
export class FakeTestCallStore implements TestCallStore {
  rows: TestCallRow[] = [];
  llms = new Map<string, string>();
  voices = new Map<string, string>();
  people = new Map<string, string>();
  clock = new Date('2026-12-08T12:00:00Z');
  private next = 1;

  /** Setup id → its name, as the real store reads it from the setups table. */
  setupNames = new Map<string, string>();

  async create({ setupId = null, setupVersion = null, ...input }: { orgId: string; userId: string; voiceId: string | null; prompt: string; setupId?: string | null; setupVersion?: number | null }) {
    const id = `00000000-0000-4000-8000-${String(this.next++).padStart(12, '0')}`;
    this.rows = [...this.rows, {
      id, ...input, by: this.people.get(input.userId) ?? input.userId, retellCallId: null, status: 'created', durationMs: null, transcript: null,
      recordingUrl: null, endReason: null, notes: '', rating: null, setupId, setupName: setupId ? this.setupNames.get(setupId) ?? null : null, setupVersion, createdAt: new Date(this.clock.getTime() + this.next), endedAt: null,
    }];
    return id;
  }
  async countSince(userId: string, since: Date) { return this.rows.filter((r) => r.userId === userId && r.createdAt >= since).length; }
  async byId(orgId: string, id: string) { return this.rows.find((r) => r.orgId === orgId && r.id === id) ?? null; }
  async list(orgId: string, userId?: string) {
    return this.rows.filter((r) => r.orgId === orgId && (!userId || r.userId === userId)).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  }
  async claim(id: string, userId: string) {
    const row = this.rows.find((r) => r.id === id && r.userId === userId && r.status === 'created' && !r.retellCallId);
    if (!row) return false;
    await this.update(id, { status: 'started' });
    return true;
  }
  async update(id: string, patch: TestCallPatch) { this.rows = this.rows.map((r) => (r.id === id ? { ...r, ...patch } : r)); }
  async annotate(orgId: string, id: string, userId: string, change: { notes?: string; rating?: TestCallRow['rating'] }) {
    const hit = this.rows.some((r) => r.orgId === orgId && r.id === id && r.userId === userId);
    if (hit) this.rows = this.rows.map((r) => (r.id === id ? { ...r, ...change } : r));
    return hit;
  }
  async savedLlm(base: string, hash: string) { return this.llms.get(`${base}:${hash}`) ?? null; }
  async saveLlm(base: string, hash: string, llmId: string) { this.llms.set(`${base}:${hash}`, llmId); }
  async savedVoice(voiceId: string) { return this.voices.get(voiceId) ?? null; }
  async saveVoice(voiceId: string, retellVoiceId: string) { this.voices.set(voiceId, retellVoiceId); }
}
