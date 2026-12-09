import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { TenantsResponse } from '@cti/contracts';
import { ArrowRightLeft, AudioLines, Check, ChevronsUpDown, FlaskConical, Flag, LogOut, Megaphone, PhoneCall, Plus, ScrollText, Settings, Users, type LucideIcon } from 'lucide-react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { hasFullAccess, HOME_PATH } from '@/lib/access';
import { useAuth } from '@/lib/auth';
import { useSalesforceDown } from '@/lib/salesforce-status';
import { cn } from '@/lib/utils';
import { Wisp, WISP_HOST } from '@/components/wisp';

type NavPath = '/campaigns' | '/review' | '/team' | '/voices' | '/test-calls' | '/test-record' | '/settings/agent-prompt' | '/settings/connections';
interface NavItem { to: NavPath; label: string; icon: LucideIcon; ownerOnly?: boolean; salesforce?: boolean }
interface NavGroup { heading: string; items: readonly NavItem[] }

/**
 * The main nav. "Build" is for trying the agent and is open to everyone: Test calls (where everyone lands) and
 * Voices. "AI calls" (the prompts and the outbound campaigns) and "Workspace" are the owner's alone
 * (lib/access.ts). `salesforce` marks a page that runs on the workspace's Salesforce connection, which is being
 * moved to the new CRM (lib/salesforce-status.ts lists the same paths). The inbound test-calls page (/testing) is
 * left out on purpose for now: its route still exists.
 */
export const NAV_GROUPS: readonly NavGroup[] = [
  {
    heading: 'Build',
    items: [
      { to: '/test-calls', label: 'Test calls', icon: PhoneCall },
      { to: '/voices', label: 'Voices', icon: AudioLines },
    ],
  },
  {
    heading: 'AI calls',
    items: [
      { to: '/settings/agent-prompt', label: 'Agent prompts', icon: ScrollText, ownerOnly: true },
      { to: '/campaigns', label: 'Campaigns', icon: Megaphone, ownerOnly: true, salesforce: true },
      { to: '/review', label: 'Needs review', icon: Flag, ownerOnly: true, salesforce: true },
      { to: '/test-record', label: 'Preview a call', icon: FlaskConical, ownerOnly: true, salesforce: true },
    ],
  },
  {
    heading: 'Workspace',
    items: [
      { to: '/team', label: 'Team', icon: Users, ownerOnly: true },
      { to: '/settings/connections', label: 'Settings', icon: Settings, ownerOnly: true },
    ],
  },
];

const ITEM_CLASS = cn(
  'group relative flex h-8 items-center gap-2 rounded-md px-2 text-[13.5px] font-medium text-muted-foreground transition-colors duration-150 ease-out',
  'hover:bg-foreground/[0.05] hover:text-foreground',
  'data-[status=active]:bg-sidebar-accent data-[status=active]:text-foreground',
);

export const SALESFORCE_DOWN_HINT = 'Moving to our new CRM, crm1';

/** `onNavigate` lets the mobile drawer close itself once a link is picked. */
export function MainNav({ onNavigate }: { onNavigate?: () => void }) {
  const auth = useAuth();
  const fullAccess = hasFullAccess(auth.user);
  const salesforceDown = useSalesforceDown();
  const groups = NAV_GROUPS.map((g) => ({ ...g, items: g.items.filter((item) => !item.ownerOnly || fullAccess) })).filter((g) => g.items.length > 0);
  return (
    <nav aria-label="Main" className="flex flex-col gap-4">
      {groups.map(({ heading, items }) => (
        <div key={heading} role="group" aria-label={heading} className="flex flex-col gap-0.5">
          <p aria-hidden className="px-2 pb-1 text-[11px] font-medium tracking-[0.06em] text-muted-foreground uppercase">{heading}</p>
          {items.map(({ to, label, icon: Icon, salesforce }) => (
            <Link key={to} to={to} className={ITEM_CLASS} onClick={onNavigate}>
              <span aria-hidden className={cn(WISP_HOST, 'absolute top-1.5 bottom-1.5 -left-3 hidden w-[3px] rounded-r-sm group-data-[status=active]:block')}><Wisp seed={2.2} zoom={0.3} /></span>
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

/**
 * The mark: a keyboard key with a dollar sign on it. The cap carries the wisp and sits on a darker base, so it reads
 * as a key that can be pressed.
 */
export function MoneyKey({ className }: { className?: string }) {
  return (
    <span aria-hidden data-mark="money-key" className={cn('relative inline-block', className)}>
      <span className="absolute inset-x-0 top-[14%] bottom-0 rounded-[26%] bg-[#2a1245]" />
      <span className={cn(WISP_HOST, 'absolute inset-x-0 top-0 bottom-[14%] grid place-items-center rounded-[26%]')}>
        <Wisp seed={0.4} zoom={0.35} />
        <svg viewBox="6 4 12 12.5" className="size-[70%]">
          <path d="M12 5.2v10.1M14.9 7.6c-.5-.9-1.6-1.4-2.9-1.4-1.700 0-3 .8-3 2.100 0 1.300 1.100 1.800 3 2.100 1.900.3 3 .9 3 2.200 0 1.300-1.300 2.100-3 2.100-1.400 0-2.500-.5-3-1.500" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
    </span>
  );
}

/** The product's name in the display face, beside the money key. It goes to the page everyone lands on. */
export function Wordmark({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <Link to={HOME_PATH} onClick={onNavigate} className="inline-flex items-center gap-2 rounded-md font-display text-[17px] font-bold tracking-[-0.03em] text-foreground">
      <MoneyKey className="size-[26px] shrink-0" />
      Lead Specialist
    </Link>
  );
}

/**
 * Top of the sidebar, under the wordmark: which workspace this is. It opens a small menu: the workspaces a super
 * admin can switch to, and "Add another organization", which is not available yet.
 */
export function WorkspaceBlock() {
  const auth = useAuth();
  const name = auth.activeTenant?.name ?? '';
  const tenants = useQuery({ queryKey: ['admin', 'tenants'], queryFn: () => api('/api/admin/tenants', TenantsResponse), enabled: auth.user?.isSuperAdmin === true });
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" aria-label={`Workspace: ${name}. Open workspace menu`} className="flex w-full min-w-0 items-center gap-2.5 rounded-lg border bg-card px-2.5 py-2 text-left transition-colors hover:border-foreground/25">
          <span aria-hidden className={cn(WISP_HOST, 'grid size-8 shrink-0 place-items-center rounded-md text-[13px] font-semibold uppercase')}><Wisp seed={3.1} zoom={0.35} />{name.slice(0, 1) || '·'}</span>
          <span className="min-w-0 flex-1">
            <span className="block text-[11px] leading-4 text-muted-foreground">Workspace</span>
            <span className="block truncate text-[13px] leading-5 font-semibold">{name}</span>
          </span>
          <ChevronsUpDown aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-(--radix-dropdown-menu-trigger-width) min-w-64">
        {(tenants.data?.tenants ?? [{ id: auth.activeTenant?.id ?? 'current', name, slug: '' }]).map((t) => (
          <DropdownMenuItem key={t.id} disabled={!auth.user?.isSuperAdmin} onSelect={() => { if ('status' in t) auth.switchTenant(t); }} className="data-[disabled]:opacity-100">
            <span className="truncate">{t.name}</span>
            {t.id === auth.activeTenant?.id && <Check aria-hidden className="ml-auto size-4" />}
          </DropdownMenuItem>
        ))}
        {/* Not available yet: it cannot be chosen, and the pointer shows the "not allowed" sign over it. */}
        <DropdownMenuItem disabled className="data-[disabled]:pointer-events-auto data-[disabled]:cursor-not-allowed">
          <Plus aria-hidden />
          <span className="whitespace-nowrap">Add another organization</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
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
