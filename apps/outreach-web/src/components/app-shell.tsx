import { useState, type ReactNode } from 'react';
import { Menu } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { AccountPanel, MainNav, Wordmark, WorkspaceBlock } from './app-nav';
import { SalesforceNotice } from './salesforce-notice';

const SIDEBAR_WIDTH = 'md:pl-[232px]';

/**
 * The signed-in frame. Desktop: a fixed 232px sidebar on the grey canvas (wordmark, workspace, main nav, account at
 * the bottom) and, beside it, one white panel that holds the page and fills the rest of the window. Below 768px: a
 * top bar whose menu button opens the same nav in a drawer (Escape or the close button shuts it; a link closes it).
 * A page is laid out up to 1120px wide unless its root carries `data-page="wide"`, which gives it the whole panel.
 * `sidebarFooter` (the version tag) sits under the account block in both; the route supplies it so the frame itself asks the server for nothing.
 */
export function AppShell({ children, sidebarFooter }: { children: ReactNode; sidebarFooter?: ReactNode }) {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <a href="#main" className="sr-only z-[60] rounded-lg bg-primary px-3 py-2 text-sm font-medium text-primary-foreground focus:not-sr-only focus:fixed focus:top-3 focus:left-3">
        Skip to content
      </a>
      <div className="fixed inset-y-0 left-0 z-30 hidden w-[232px] flex-col bg-sidebar md:flex">
        <div className="flex h-14 shrink-0 items-center px-4"><Wordmark /></div>
        <div className="px-3 pb-3"><WorkspaceBlock /></div>
        <div className="flex-1 overflow-y-auto px-3 pt-1 pb-4"><MainNav /></div>
        <AccountPanel footer={sidebarFooter} />
      </div>
      <MobileBar sidebarFooter={sidebarFooter} />
      <main id="main" tabIndex={-1} className={`min-w-0 outline-none md:py-2 md:pr-2 ${SIDEBAR_WIDTH}`}>
        <div className="min-h-[calc(100vh-3.5rem)] bg-card md:min-h-[calc(100vh-1rem)] md:rounded-xl md:border">
          <div className="w-full max-w-[1120px] px-4 pt-5 pb-16 has-[[data-page=wide]]:max-w-none sm:px-6 md:pt-6"><SalesforceNotice />{children}</div>
        </div>
      </main>
    </div>
  );
}

function MobileBar({ sidebarFooter }: { sidebarFooter?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return (
    <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b bg-background/85 px-4 backdrop-blur-md md:hidden">
      <Wordmark />
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetTrigger asChild>
          <Button variant="ghost" size="icon" aria-label="Open menu"><Menu aria-hidden /></Button>
        </SheetTrigger>
        <SheetContent>
          <SheetTitle>Menu</SheetTitle>
          <div className="flex h-14 shrink-0 items-center px-4"><Wordmark onNavigate={close} /></div>
          <div className="px-3 pb-3"><WorkspaceBlock /></div>
          <div className="flex-1 overflow-y-auto px-3 pt-1 pb-4"><MainNav onNavigate={close} /></div>
          <AccountPanel footer={sidebarFooter} />
        </SheetContent>
      </Sheet>
    </header>
  );
}
