import { useLocation } from '@tanstack/react-router';
import { ArrowRightLeft } from 'lucide-react';
import { needsSalesforce, useSalesforceDown } from '@/lib/salesforce-status';

/** The new CRM's name, written the way the team writes it: lowercase. */
export const NEW_CRM = 'crm1';
export const CRM_MOVE_WORDS = `We’re moving this connection over to our new CRM, ${NEW_CRM}.`;

/**
 * Above a page that runs on the Salesforce connection, while that connection is off: the team is moving it to the
 * new CRM. Worded as the move it is, never as something broken.
 */
export function SalesforceNotice() {
  const pathname = useLocation({ select: (location) => location.pathname });
  const down = useSalesforceDown();
  if (!down || !needsSalesforce(pathname)) return null;
  return (
    <div role="status" className="mb-6 flex items-start gap-2.5 rounded-lg border border-border bg-card px-3.5 py-3 text-sm text-foreground">
      <ArrowRightLeft aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      <p><span className="font-semibold">{CRM_MOVE_WORDS}</span> This page will pick back up once the move is done.</p>
    </div>
  );
}
