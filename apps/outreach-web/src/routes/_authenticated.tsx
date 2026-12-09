import { createFileRoute, Outlet, redirect } from '@tanstack/react-router';
import { AppShell } from '@/components/app-shell';
import { VersionTag } from '@/components/version-tag';
import { hasFullAccess, pageGuard } from '@/lib/access';
import { authGuard } from '@/lib/guard';

export const Route = createFileRoute('/_authenticated')({
  beforeLoad: ({ context, location }) => {
    const target = authGuard(context.auth.isAuthenticated, location.href);
    if (target) throw redirect(target);
    // The bare address lands on Test calls; a page that is only the owner's sends everyone else there too.
    const elsewhere = pageGuard(location.pathname, hasFullAccess(context.auth.user));
    if (elsewhere) throw redirect(elsewhere);
  },
  component: () => <AppShell sidebarFooter={<VersionTag />}><Outlet /></AppShell>,
});
