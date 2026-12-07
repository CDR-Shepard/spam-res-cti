import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { PASSWORD_LOGINS_MAX, PASSWORD_MIN_LENGTH, PasswordLoginsResponse, type PasswordLoginResult } from '@cti/contracts';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { api, ApiRequestError, json } from '@/lib/api';

const OUTCOME_TEXT: Record<PasswordLoginResult['outcome'], string> = {
  added: 'Added to the team. Can sign in now.',
  updated: 'Already on the team. Can sign in with this password now.',
  refused: 'Not changed: this account’s password cannot be set here.',
  taken: 'Not changed: this address already signs in to another workspace.',
  failed: 'Could not be saved. Try this one again.',
};

/** One address per line, or separated by commas or spaces; lowercased, no repeats. */
export function parseEmails(text: string): string[] {
  return [...new Set(text.split(/[\s,;]+/).map((e) => e.trim().toLowerCase()).filter(Boolean))];
}

const looksLikeEmail = (e: string): boolean => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e);

/** Admins: give people who do not use Salesforce an email and password sign-in. */
export function PasswordLoginsCard() {
  const qc = useQueryClient();
  const [emailsText, setEmailsText] = useState('');
  const [password, setPassword] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const grant = useMutation({
    mutationFn: (emails: string[]) => api('/api/team/password-logins', PasswordLoginsResponse, { method: 'POST', body: json({ emails, password }) }),
    onSuccess: () => { setEmailsText(''); setPassword(''); void qc.invalidateQueries({ queryKey: ['team'] }); },
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    grant.reset();
    const emails = parseEmails(emailsText);
    const bad = emails.filter((x) => !looksLikeEmail(x));
    if (emails.length === 0) return setProblem('Enter at least one email address.');
    if (bad.length > 0) return setProblem(`Not an email address: ${bad.join(', ')}`);
    if (emails.length > PASSWORD_LOGINS_MAX) return setProblem(`At most ${PASSWORD_LOGINS_MAX} people at a time.`);
    if (password.length < PASSWORD_MIN_LENGTH) return setProblem(`The starter password needs at least ${PASSWORD_MIN_LENGTH} characters.`);
    setProblem(null);
    grant.mutate(emails);
  }

  const failure = problem ?? (grant.error ? (grant.error instanceof ApiRequestError && grant.error.status < 500 ? grant.error.message : 'Something went wrong. Nothing may have been saved; try again.') : null);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Email and password sign-in</CardTitle>
        <CardDescription>For people who do not sign in with Salesforce. Anyone not on the team yet is added as a member. Each person must choose their own password the first time they sign in.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <form className="grid gap-3 sm:max-w-md" onSubmit={submit}>
          <div className="grid gap-1.5">
            <Label htmlFor="password-login-emails">Email addresses</Label>
            <Textarea id="password-login-emails" rows={4} value={emailsText} onChange={(e) => setEmailsText(e.target.value)} placeholder={'one@company.com\ntwo@company.com'} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="password-login-starter">Starter password</Label>
            <Input id="password-login-starter" type="text" autoComplete="off" spellCheck={false} value={password} onChange={(e) => setPassword(e.target.value)} />
            <p className="text-xs text-muted-foreground">At least {PASSWORD_MIN_LENGTH} characters. It is good for 7 days and works once: signing in with it asks for a new one.</p>
          </div>
          <div><Button type="submit" disabled={grant.isPending}>Set up sign-in</Button></div>
        </form>
        {failure && <p role="alert" className="text-sm text-destructive">{failure}</p>}
        {grant.data && (
          <ul className="space-y-1 text-sm" aria-label="Result">
            {grant.data.results.map((r) => (
              <li key={r.email} className="flex flex-wrap gap-x-2"><span className="font-medium">{r.email}</span><span className="text-muted-foreground">{OUTCOME_TEXT[r.outcome]}</span></li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
