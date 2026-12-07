import { createFileRoute } from '@tanstack/react-router';
import { VoicePickerPage } from '@/components/voice-picker-page';

// Voice picker (everyone signed in): sample clips of the voices the inbound agent could use, to shortlist favorites.
export const Route = createFileRoute('/_authenticated/voices')({ component: VoicePickerPage });
