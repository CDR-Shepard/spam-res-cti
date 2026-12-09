import { createFileRoute, Link } from '@tanstack/react-router';
import { ArrowRight, AudioLines, Megaphone, PhoneCall, ScrollText, Users, type LucideIcon } from 'lucide-react';
import { PageHeader } from '@/components/layout/page-header';
import { useAuth } from '@/lib/auth';

export const Route = createFileRoute('/_authenticated/')({ component: Dashboard });

type HomePath = '/test-calls' | '/voices' | '/settings/agent-prompt' | '/campaigns' | '/team';
interface HomeLink { to: HomePath; title: string; words: string; icon: LucideIcon; adminOnly?: boolean }

/** Where people usually go from here, in the order of the sidebar. */
const HOME_LINKS: readonly HomeLink[] = [
  { to: '/test-calls', title: 'Test calls', words: 'Talk to Alex in your browser with a voice and prompt you choose. Every call is saved.', icon: PhoneCall },
  { to: '/voices', title: 'Voice picker', words: 'Listen to the voices Alex could use and star the ones you like.', icon: AudioLines },
  { to: '/settings/agent-prompt', title: 'Agent prompts', words: 'The instructions the AI follows on every call, and the voicemail it leaves.', icon: ScrollText, adminOnly: true },
  { to: '/campaigns', title: 'Campaigns', words: 'The lists of sellers the AI calls, and how each one is going.', icon: Megaphone },
  { to: '/team', title: 'Team', words: 'Who has access, and who is an admin.', icon: Users },
];

function Dashboard() {
  const auth = useAuth();
  const isAdmin = Boolean(auth.user?.isAdmin || auth.user?.isSuperAdmin);
  const links = HOME_LINKS.filter((link) => !link.adminOnly || isAdmin);
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Dashboard"
        title={auth.activeTenant?.name}
        description={<>Signed in as {auth.user?.email}{auth.user?.isAdmin ? ' (admin)' : ''}.</>}
      />
      <ul aria-label="Where to go" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {links.map(({ to, title, words, icon: Icon }) => (
          <li key={to}>
            <Link to={to} className="group flex h-full items-start gap-3.5 rounded-xl border bg-card px-5 py-4 transition-colors hover:border-foreground/25 hover:bg-foreground/[0.015]">
              <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-lg border bg-muted/60 text-foreground"><Icon className="size-4" /></span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5 text-sm font-semibold">{title}<ArrowRight aria-hidden className="size-3.5 text-muted-foreground transition-transform group-hover:translate-x-0.5" /></span>
                <span className="mt-0.5 block text-[13px] leading-5 text-muted-foreground">{words}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
