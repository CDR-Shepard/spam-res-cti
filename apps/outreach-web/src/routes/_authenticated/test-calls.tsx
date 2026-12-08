import { createFileRoute } from '@tanstack/react-router';
import { TestCallsPage } from '@/components/test-calls-page';

// Test calls (everyone signed in): pick a voice, edit the prompt and talk to the inbound agent in the browser; every call is kept.
export const Route = createFileRoute('/_authenticated/test-calls')({ component: TestCallsPage });
