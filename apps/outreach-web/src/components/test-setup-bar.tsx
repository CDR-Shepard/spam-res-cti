import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { TEST_SETUP_NAME_MAX, type TestSetup } from '@cti/contracts';
import { Check, ChevronDown, History, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, DialogTitle, SidePanelContent } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { errorText } from '@/lib/outreach-words';
import { createTestSetup, deleteTestSetup, listTestSetupVersions, restoreTestSetupVersion, saveTestSetupVersion, testSetupKeys, updateTestSetup, versionWords } from '@/lib/test-setups';
import { labelOfVoice } from '@/lib/voice-picker';

/** Saving a version (or going back to one) on top of changes the server never got would keep the wrong text. */
const NOT_SENT = 'Your last changes have not reached the server, so this was not done. Check your connection and try again.';
async function sent(flush: () => Promise<boolean>): Promise<void> {
  if (!(await flush())) throw new Error(NOT_SENT);
}

export const LIVE_SETUP_LABEL = 'The live agent’s prompt';
const NOT_SAVED_WORDS = 'Not saved: used for your next call only';
const whenWords = (iso: string): string => new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const voiceWords = (voiceId: string | null): string => (voiceId ? labelOfVoice(voiceId) : 'Live voice');

export interface TestSetupBarProps {
  setups: readonly TestSetup[];
  /** The setup open in the editor; null = the live agent's prompt, kept nowhere. */
  current: TestSetup | null;
  /** The editor has changes that are still on their way to the server. */
  pendingEdits: boolean;
  /** What is in the editor now: a new setup is made from it. */
  editor: { voiceId: string | null; prompt: string };
  disabled: boolean;
  /** Sends any changes still waiting; resolves true once the server has them all. */
  flush(): Promise<boolean>;
  /** Opens a setup (or null, the live prompt) in the editor. `replaced` names a setup whose waiting changes are now void. */
  onLoad(setup: TestSetup | null, replaced?: string): void;
}

/**
 * Above the voice and prompt: which saved setup is open, and saving it. A setup is a prompt and a voice kept under a
 * name. What is typed is kept as it is typed; "Save version" marks a point that can be gone back to from "Versions".
 */
export function TestSetupBar({ setups, current, pendingEdits, editor, disabled, flush, onLoad }: TestSetupBarProps) {
  const qc = useQueryClient();
  const [naming, setNaming] = useState(false);
  const [showVersions, setShowVersions] = useState(false);
  const keep = (setup: TestSetup) => qc.setQueryData<TestSetup[]>(testSetupKeys.list, (old = []) => (old.some((s) => s.id === setup.id) ? old.map((s) => (s.id === setup.id ? setup : s)) : [setup, ...old]));
  const save = useMutation({
    mutationFn: async () => { await sent(flush); return saveTestSetupVersion(current!.id); },
    onSuccess: (setup) => { keep(setup); void qc.invalidateQueries({ queryKey: testSetupKeys.versions(setup.id) }); },
  });
  const create = useMutation({
    mutationFn: (name: string) => createTestSetup({ name, voiceId: editor.voiceId, prompt: editor.prompt }),
    onSuccess: (setup) => { keep(setup); setNaming(false); onLoad(setup); },
  });
  const empty = editor.prompt.trim() === '';
  const nothingNew = current !== null && current.matches === current.version && !pendingEdits;
  return (
    <div className="space-y-1.5 border-b pb-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="text-sm font-medium">Setup</span>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" disabled={disabled} aria-label={`Setup: ${current?.name ?? LIVE_SETUP_LABEL}. Change setup`} className="flex h-9 max-w-full min-w-0 items-center gap-2 rounded-lg border border-input bg-card px-3 text-sm font-medium transition-colors hover:border-foreground/25 disabled:opacity-45">
              <span className="truncate">{current?.name ?? LIVE_SETUP_LABEL}</span>
              <ChevronDown aria-hidden className="size-4 shrink-0 text-muted-foreground" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="max-h-80 min-w-64 overflow-y-auto">
            <DropdownMenuItem onSelect={() => onLoad(null)}>
              <span className="truncate">{LIVE_SETUP_LABEL}</span>
              {current === null && <Check aria-hidden className="ml-auto size-4" />}
            </DropdownMenuItem>
            {setups.length > 0 && <DropdownMenuSeparator />}
            {setups.map((s) => (
              <DropdownMenuItem key={s.id} onSelect={() => onLoad(s)}>
                <span className="truncate">{s.name}</span>
                <span className="ml-auto shrink-0 pl-3 text-xs text-muted-foreground">v{s.version}</span>
                {s.id === current?.id && <Check aria-hidden className="size-4" />}
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
            <DropdownMenuItem disabled={empty} onSelect={() => { create.reset(); setNaming(true); }}>
              <Plus aria-hidden />
              Save what is here as a new setup
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <span role="status" aria-live="polite" className="text-[13px] text-muted-foreground">
          {save.isPending ? 'Saving…' : current ? versionWords(current, pendingEdits) : NOT_SAVED_WORDS}
        </span>
        <div className="ml-auto flex gap-2">
          {current
            ? (
              <>
                <Button size="sm" onClick={() => save.mutate()} disabled={disabled || empty || nothingNew || save.isPending}>Save version</Button>
                <Button size="sm" variant="outline" onClick={() => setShowVersions(true)} disabled={disabled}><History aria-hidden /> Versions</Button>
              </>
            )
            : <Button size="sm" onClick={() => { create.reset(); setNaming(true); }} disabled={disabled || empty}>Save as a setup</Button>}
        </div>
      </div>
      {save.isError && <p role="alert" className="text-[13px] font-medium text-destructive">{save.error instanceof Error && save.error.message === NOT_SENT ? NOT_SENT : errorText(save.error)}</p>}
      <Dialog open={naming} onOpenChange={setNaming}>
        {naming && <NameDialog busy={create.isPending} problem={create.isError ? errorText(create.error) : ''} onSave={(name) => create.mutate(name)} onCancel={() => setNaming(false)} />}
      </Dialog>
      <Dialog open={showVersions && current !== null} onOpenChange={setShowVersions}>
        {showVersions && current && (
          <VersionsPanel
            setup={current}
            pendingEdits={pendingEdits}
            onRestored={(setup) => { keep(setup); onLoad(setup, setup.id); setShowVersions(false); }}
            onRenamed={keep}
            onDeleted={() => { qc.setQueryData<TestSetup[]>(testSetupKeys.list, (old = []) => old.filter((s) => s.id !== current.id)); setShowVersions(false); onLoad(null, current.id); }}
            flush={flush}
          />
        )}
      </Dialog>
    </div>
  );
}

function NameDialog({ busy, problem, onSave, onCancel }: { busy: boolean; problem: string; onSave(name: string): void; onCancel(): void }) {
  const [name, setName] = useState('');
  const submit = (e: FormEvent) => { e.preventDefault(); if (name.trim()) onSave(name.trim()); };
  return (
    <DialogContent className="max-w-md">
      <form onSubmit={submit}>
        <DialogHeader><DialogTitle>Save as a setup</DialogTitle></DialogHeader>
        <DialogBody className="space-y-2">
          <Label htmlFor="test-setup-name">Name</Label>
          <Input id="test-setup-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={TEST_SETUP_NAME_MAX} autoFocus placeholder="For example: Warmer opening" />
          <p className="text-[13px] text-muted-foreground">Keeps the prompt and voice you have now as version 1. Only you see your setups.</p>
          {problem && <p role="alert" className="text-[13px] font-medium text-destructive">{problem}</p>}
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onCancel}>Cancel</Button>
          <Button type="submit" disabled={busy || name.trim() === ''}>Save setup</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}

interface VersionsPanelProps { setup: TestSetup; pendingEdits: boolean; onRestored(setup: TestSetup): void; onRenamed(setup: TestSetup): void; onDeleted(): void; flush(): Promise<boolean> }

/** A setup's saved versions, newest first, in the panel from the right; also where it is renamed or deleted. */
function VersionsPanel({ setup, pendingEdits, onRestored, onRenamed, onDeleted, flush }: VersionsPanelProps) {
  const versions = useQuery({ queryKey: testSetupKeys.versions(setup.id), queryFn: () => listTestSetupVersions(setup.id), retry: false });
  const [name, setName] = useState(setup.name);
  const [sure, setSure] = useState(false);
  const restore = useMutation({ mutationFn: async (number: number) => { await sent(flush); return restoreTestSetupVersion(setup.id, number); }, onSuccess: onRestored });
  const rename = useMutation({ mutationFn: () => updateTestSetup(setup.id, { name: name.trim() }), onSuccess: onRenamed });
  const remove = useMutation({ mutationFn: () => deleteTestSetup(setup.id), onSuccess: onDeleted });
  const unsaved = setup.matches === null || pendingEdits;
  const problem = [restore, rename, remove].find((m) => m.isError)?.error;
  return (
    <SidePanelContent closeLabel="Close versions">
      <DialogHeader>
        <DialogTitle>{setup.name}</DialogTitle>
        <p className="text-[13px] text-muted-foreground">{versionWords(setup, pendingEdits)}</p>
      </DialogHeader>
      <DialogBody className="space-y-6">
        {problem ? <p role="alert" className="text-sm font-medium text-destructive">{problem instanceof Error && problem.message === NOT_SENT ? NOT_SENT : errorText(problem)}</p> : null}
        <section aria-label="Versions" className="space-y-3">
          {unsaved && <p className="rounded-lg bg-warning-soft px-3 py-2 text-[13px] text-warning">The editor has changes that are not in a version yet. Using an older version replaces them, so save a version first if you want to keep them.</p>}
          {versions.isPending && <p className="text-sm text-muted-foreground">Loading…</p>}
          {versions.isError && <p role="alert" className="text-sm text-destructive">The versions could not be loaded. Close this and open it again.</p>}
          <ol className="space-y-3">
            {(versions.data ?? []).map((v) => {
              const inEditor = v.number === setup.matches && !pendingEdits;
              return (
                <li key={v.number} className="rounded-lg border p-3">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="text-sm font-semibold">Version {v.number}</span>
                    <span className="text-[13px] text-muted-foreground">{whenWords(v.createdAt)} · {voiceWords(v.voiceId)}</span>
                    {inEditor
                      ? <span className="ml-auto text-[13px] text-muted-foreground">In the editor now</span>
                      : <Button size="sm" variant="outline" className="ml-auto" disabled={restore.isPending} aria-label={`Use version ${v.number}`} onClick={() => restore.mutate(v.number)}>Use this version</Button>}
                  </div>
                  <details className="mt-2 text-sm">
                    <summary className="cursor-pointer text-[13px] font-medium">Prompt</summary>
                    <pre className="mt-2 max-h-72 overflow-auto rounded-lg bg-muted/60 p-3 font-mono text-[12.5px] leading-5 whitespace-pre-wrap">{v.prompt}</pre>
                  </details>
                </li>
              );
            })}
          </ol>
        </section>
        <form className="space-y-1.5" onSubmit={(e) => { e.preventDefault(); if (name.trim()) rename.mutate(); }}>
          <Label htmlFor="test-setup-rename">Name</Label>
          <div className="flex gap-2">
            <Input id="test-setup-rename" value={name} onChange={(e) => setName(e.target.value)} maxLength={TEST_SETUP_NAME_MAX} />
            <Button type="submit" variant="outline" disabled={rename.isPending || name.trim() === '' || name.trim() === setup.name}>Rename</Button>
          </div>
        </form>
        <div className="space-y-1.5">
          <p className="text-[13px] text-muted-foreground">Deleting a setup removes it and its versions from your list. Calls you made with it stay saved.</p>
          {sure
            ? (
              <div className="flex gap-2">
                <Button variant="destructive" size="sm" disabled={remove.isPending} onClick={() => remove.mutate()}>Yes, delete it</Button>
                <Button variant="outline" size="sm" onClick={() => setSure(false)}>Keep it</Button>
              </div>
            )
            : <Button variant="outline" size="sm" onClick={() => setSure(true)}>Delete setup</Button>}
        </div>
      </DialogBody>
    </SidePanelContent>
  );
}
