/** The setup store kept in memory, for route tests: the same rules as the database one, without a database. */
import { randomUUID } from 'node:crypto';
import type { SetupOwner, TestSetupRow, TestSetupStore, TestSetupVersionRow } from './store.js';

interface Kept extends SetupOwner { id: string; name: string; voiceId: string | null; prompt: string; version: number; updatedAt: Date; archived: boolean; versions: TestSetupVersionRow[] }

export function memoryTestSetupStore(now: () => Date = () => new Date()): TestSetupStore {
  const kept: Kept[] = [];
  const find = (owner: SetupOwner, id: string) => kept.find((s) => s.id === id && s.orgId === owner.orgId && s.userId === owner.userId && !s.archived) ?? null;
  const toRow = (s: Kept): TestSetupRow => {
    const same = s.versions.filter((v) => v.prompt === s.prompt && v.voiceId === s.voiceId).map((v) => v.number);
    const matches = same.length > 0 ? Math.max(...same) : null;
    return { id: s.id, name: s.name, voiceId: s.voiceId, prompt: s.prompt, version: s.version, updatedAt: s.updatedAt, matches, unsaved: matches === null };
  };
  return {
    async list(owner) {
      return kept.filter((s) => s.orgId === owner.orgId && s.userId === owner.userId && !s.archived).sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime()).map(toRow);
    },
    async count(owner) { return (await this.list(owner)).length; },
    async byId(owner, id) { const s = find(owner, id); return s ? toRow(s) : null; },
    async create(owner, input) {
      const id = randomUUID();
      kept.push({ ...owner, ...input, id, version: 1, updatedAt: now(), archived: false, versions: [{ number: 1, voiceId: input.voiceId, prompt: input.prompt, createdAt: now() }] });
      return id;
    },
    async update(owner, id, draft) {
      const s = find(owner, id);
      if (!s) return false;
      Object.assign(s, draft, { updatedAt: now() });
      return true;
    },
    async saveVersion(owner, id) {
      const s = find(owner, id);
      if (!s) return false;
      if (toRow(s).matches === s.version) return true;
      s.version += 1;
      s.versions.push({ number: s.version, voiceId: s.voiceId, prompt: s.prompt, createdAt: now() });
      s.updatedAt = now();
      return true;
    },
    async versions(owner, id) { return [...(find(owner, id)?.versions ?? [])].sort((a, b) => b.number - a.number); },
    async restore(owner, id, number) {
      const s = find(owner, id);
      const version = s?.versions.find((v) => v.number === number);
      if (!s || !version) return false;
      Object.assign(s, { voiceId: version.voiceId, prompt: version.prompt, updatedAt: now() });
      return true;
    },
    async archive(owner, id) {
      const s = find(owner, id);
      if (!s) return false;
      s.archived = true;
      return true;
    },
  };
}
