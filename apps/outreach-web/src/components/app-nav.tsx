import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { ArrowRightLeft, AudioLines, FlaskConical, Flag, Headset, LayoutDashboard, LogOut, Megaphone, PhoneCall, ScrollText, Settings, Users, type LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/lib/auth';
import { useSalesforceDown } from '@/lib/salesforce-status';
import { cn } from '@/lib/utils';
import { TenantSwitcher } from './tenant-switcher';

type NavPath = '/' | '/campaigns' | '/review' | '/team' | '/voices' | '/test-calls' | '/test-record' | '/settings/agent-prompt' | '/settings/connections';
interface NavItem { to: NavPath; label: string; icon: LucideIcon; exact?: boolean; adminOnly?: boolean; salesforce?: boolean }
interface NavGroup { heading: string | null; items: readonly NavItem[] }

/**
 * The main nav, grouped the way a builder's dashboard is: Build (shape and try the agent), Outbound (the calls that
 * go out), Workspace. "Preview a call" and "Agent prompts" are for admins. `salesforce` marks a page that runs on
 * the workspace's Salesforce connection, which is being moved to the new CRM (lib/salesforce-status.ts lists the same
 * paths). The inbound test-calls page (/testing) is left out on purpose for now: its route still exists.
 */
export const NAV_GROUPS: readonly NavGroup[] = [
  { heading: null, items: [{ to: '/', label: 'Dashboard', icon: LayoutDashboard, exact: true }] },
  {
    heading: 'Build',
    items: [
      { to: '/settings/agent-prompt', label: 'Agent prompts', icon: ScrollText, adminOnly: true },
      { to: '/voices', label: 'Voice picker', icon: AudioLines },
      { to: '/test-calls', label: 'Test calls', icon: PhoneCall },
    ],
  },
  {
    heading: 'Outbound',
    items: [
      { to: '/campaigns', label: 'Campaigns', icon: Megaphone, salesforce: true },
      { to: '/review', label: 'Needs review', icon: Flag, salesforce: true },
      { to: '/test-record', label: 'Preview a call', icon: FlaskConical, adminOnly: true, salesforce: true },
    ],
  },
  {
    heading: 'Workspace',
    items: [
      { to: '/team', label: 'Team', icon: Users },
      { to: '/settings/connections', label: 'Settings', icon: Settings },
    ],
  },
];

const ITEM_CLASS = cn(
  'group flex h-8 items-center gap-2 rounded-md px-2 text-[13.5px] font-medium text-muted-foreground transition-colors duration-150 ease-out',
  'hover:bg-foreground/[0.05] hover:text-foreground',
  'data-[status=active]:bg-sidebar-accent data-[status=active]:text-foreground',
);

export const SALESFORCE_DOWN_HINT = 'Moving to our new CRM, crm1';

/** `onNavigate` lets the mobile drawer close itself once a link is picked. */
export function MainNav({ onNavigate }: { onNavigate?: () => void }) {
  const auth = useAuth();
  const isAdmin = Boolean(auth.user?.isAdmin || auth.user?.isSuperAdmin);
  const salesforceDown = useSalesforceDown();
  const groups = NAV_GROUPS.map((g) => ({ ...g, items: g.items.filter((item) => !item.adminOnly || isAdmin) })).filter((g) => g.items.length > 0);
  return (
    <nav aria-label="Main" className="flex flex-col gap-4">
      {groups.map(({ heading, items }) => (
        <div key={heading ?? 'top'} role={heading ? 'group' : undefined} aria-label={heading ?? undefined} className="flex flex-col gap-0.5">
          {heading && <p aria-hidden className="px-2 pb-1 text-[11px] font-medium tracking-[0.06em] text-muted-foreground uppercase">{heading}</p>}
          {items.map(({ to, label, icon: Icon, exact, salesforce }) => (
            <Link key={to} to={to} activeOptions={exact ? { exact: true } : undefined} className={ITEM_CLASS} onClick={onNavigate}>
              <Icon aria-hidden className="size-4 shrink-0" strokeWidth={1.9} />
              {label}
              {salesforce && salesforceDown && (
                <ArrowRightLeft role="img" aria-label={SALESFORCE_DOWN_HINT} className="ml-auto size-3.5 shrink-0 text-muted-foreground/70">
                  <title>{SALESFORCE_DOWN_HINT}</title>
                </ArrowRightLeft>
              )}
            </Link>
          ))}
        </div>
      ))}
    </nav>
  );
}

/** The product's name as text, with a small lime headset mark. */
export function Wordmark({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <Link to="/" onClick={onNavigate} className="inline-flex items-center gap-2 rounded-md text-[17px] font-semibold tracking-[-0.025em] text-foreground">
      <span aria-hidden className="grid size-[22px] place-items-center rounded-[6px] bg-brand shadow-[inset_0_0_0_1px_rgb(15_15_14/0.08)]">
        <Headset className="size-[14px] text-brand-foreground" strokeWidth={2.2} />
      </span>
      Lead Specialist
    </Link>
  );
}

/** Top of the sidebar, under the wordmark: which workspace this is (super admins can switch it). */
export function WorkspaceBlock() {
  const auth = useAuth();
  const name = auth.activeTenant?.name ?? '';
  return (
    <div className="flex min-w-0 items-center gap-2.5 rounded-lg border bg-card px-2.5 py-2">
      <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-md bg-brand text-[13px] font-semibold text-brand-foreground uppercase">{name.slice(0, 1) || '·'}</span>
      <div className="min-w-0 flex-1">
        <p className="text-[11px] leading-4 text-muted-foreground">Workspace</p>
        <TenantSwitcher />
      </div>
    </div>
  );
}

/** Bottom of the sidebar: who is signed in, and Sign out, then `footer` (the version tag) when given. */
export function AccountPanel({ footer }: { footer?: ReactNode }) {
  const auth = useAuth();
  const email = auth.user?.email ?? '';
  const signOut = () => void auth.signOut().then(() => window.location.assign('/sign-in'));
  return (
    <div className="space-y-2 px-3 pt-2 pb-3">
      <div className="flex min-w-0 items-center gap-2.5 px-1">
        <span aria-hidden className="grid size-7 shrink-0 place-items-center rounded-full bg-foreground text-[11px] font-semibold text-background uppercase">
          {email.slice(0, 1) || '·'}
        </span>
        <span className="min-w-0 truncate text-[13px] text-muted-foreground" title={email}>{email}</span>
      </div>
      <Button variant="ghost" size="sm" className="w-full justify-start px-2 text-muted-foreground hover:text-foreground" onClick={signOut}>
        <LogOut aria-hidden />
        Sign out
      </Button>
      {footer}
    </div>
  );
}
