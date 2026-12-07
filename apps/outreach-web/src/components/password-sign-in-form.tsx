import { useState, type FormEvent } from 'react';
import { PASSWORD_MIN_LENGTH, PasswordSignInResponse } from '@cti/contracts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { api, ApiRequestError, json } from '@/lib/api';

const GENERIC_ERROR = 'Something went wrong. Try again in a minute.';
const MISMATCH = 'The two new passwords do not match.';
const TOO_SHORT = `Use at least ${PASSWORD_MIN_LENGTH} characters.`;

/** The server words its refusals for the person (wrong password, locked, too many tries); anything else is ours to word. */
const errorText = (e: unknown): string => (e instanceof ApiRequestError && e.status < 500 && e.code !== 'UNKNOWN' ? e.message : GENERIC_ERROR);

/**
 * Email and password sign-in. A starter password (one an admin handed out) is not a
 * sign-in: the form moves to "choose your own password" and signs in only once that is saved.
 * On success the server has left the session handoff cookie, so the browser goes to
 * /auth/callback like after any other sign-in.
 */
export function PasswordSignInForm({ returnTo }: { returnTo?: string }) {
  const [step, setStep] = useState<'sign_in' | 'new_password'>('sign_in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const finish = () => window.location.assign(`/auth/callback${returnTo ? `?returnTo=${encodeURIComponent(returnTo)}` : ''}`);

  async function send(path: string, body: unknown): Promise<void> {
    setError(null);
    setPending(true);
    try {
      const res = await api(path, PasswordSignInResponse, { method: 'POST', body: json(body) });
      if (res.status === 'signed_in') return finish();
      setStep('new_password');
    } catch (e) {
      setError(errorText(e));
    } finally {
      setPending(false);
    }
  }

  function signIn(e: FormEvent) {
    e.preventDefault();
    void send('/api/auth/password/sign-in', { email, password });
  }

  function saveNewPassword(e: FormEvent) {
    e.preventDefault();
    if (newPassword.length < PASSWORD_MIN_LENGTH) return setError(TOO_SHORT);
    if (newPassword !== confirm) return setError(MISMATCH);
    void send('/api/auth/password/change', { email, currentPassword: password, newPassword });
  }

  const alert = error && <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-destructive">{error}</p>;

  if (step === 'new_password') {
    return (
      <form className="space-y-3" onSubmit={saveNewPassword} aria-label="Choose a new password">
        <p className="text-sm text-muted-foreground">That password was a starter. Choose your own to finish signing in.</p>
        <div className="grid gap-1.5">
          <Label htmlFor="new-password">New password</Label>
          <Input id="new-password" type="password" autoComplete="new-password" required autoFocus value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
          <p className="text-xs text-muted-foreground">At least {PASSWORD_MIN_LENGTH} characters.</p>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="confirm-password">New password again</Label>
          <Input id="confirm-password" type="password" autoComplete="new-password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        </div>
        {alert}
        <Button type="submit" className="h-10 w-full" disabled={pending}>Save password and sign in</Button>
      </form>
    );
  }

  return (
    <form className="space-y-3" onSubmit={signIn} aria-label="Sign in with email">
      <div className="grid gap-1.5">
        <Label htmlFor="sign-in-email">Email</Label>
        <Input id="sign-in-email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="sign-in-password">Password</Label>
        <Input id="sign-in-password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
      </div>
      {alert}
      <Button type="submit" variant="outline" className="h-10 w-full" disabled={pending}>Sign in with email</Button>
    </form>
  );
}
