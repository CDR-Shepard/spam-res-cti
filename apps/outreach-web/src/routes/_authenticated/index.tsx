import { createFileRoute, redirect } from '@tanstack/react-router';
import { HOME_PATH } from '@/lib/access';

// The bare address has no page of its own: everyone lands on Test calls.
export const Route = createFileRoute('/_authenticated/')({
  beforeLoad: () => { throw redirect({ to: HOME_PATH }); },
});
