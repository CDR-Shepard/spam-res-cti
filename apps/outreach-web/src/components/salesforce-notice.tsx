import { Link, useLocation } from '@tanstack/react-router';
import { TriangleAlert } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { needsSalesforce, useSalesforceDown } from '@/lib/salesforce-status';

/** Above a Salesforce page while the workspace's connection is down: says the page will not work, and who can fix it. */
export function SalesforceNotice() {
  const auth = useAuth();
  const pathname = useLocation({ select: (location) => location.pathname });
  const down = useSalesforceDown();
  if (!down || !needsSalesforce(pathname)) return null;
  const isAdmin = Boolean(auth.user?.isAdmin || auth.user?.isSuperAdmin);
  return (
    <div role="status" className="mb-6 flex items-start gap-2.5 rounded-lg border border-amber-300/70 bg-amber-50 px-3.5 py-3 text-sm text-amber-950">
      <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-amber-600" />
      <p>
        <span className="font-semibold">This page won’t work right now.</span>{' '}
        It needs Salesforce, and the Salesforce connection is down.{' '}
        {isAdmin
          ? <>Reconnect it in <Link to="/settings/connections" className="font-medium underline underline-offset-2">Settings</Link>.</>
          : 'An admin has to reconnect it in Settings.'}
      </p>
    </div>
  );
}
