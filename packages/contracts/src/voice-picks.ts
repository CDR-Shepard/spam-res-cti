import { z } from 'zod';

/** How many voices one person may star on the Voice picker page. */
export const VOICE_PICKS_MAX = 3;

/** A voice's id on the Voice picker page: a short lowercase slug such as `hope-2`. */
export const VoiceId = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(40);

const Picks = z.array(VoiceId).max(VOICE_PICKS_MAX).refine((ids) => new Set(ids).size === ids.length, 'A voice can only be picked once');

/** PUT /api/voice-picks: the person's whole list, in the order they starred them. */
export const VoicePicksRequest = z.object({ picks: Picks });
export type VoicePicksRequest = z.infer<typeof VoicePicksRequest>;

/** GET and PUT /api/voice-picks: the signed-in person's own stars. */
export const VoicePicksResponse = z.object({ picks: z.array(z.string()) });
export type VoicePicksResponse = z.infer<typeof VoicePicksResponse>;

export const VoicePicksPerson = z.object({ userId: z.string(), email: z.string(), displayName: z.string().nullable(), picks: z.array(z.string()) });
export type VoicePicksPerson = z.infer<typeof VoicePicksPerson>;

/** GET /api/voice-picks/everyone (admins): each person who starred at least one voice, and which. */
export const VoicePicksEveryoneResponse = z.object({ people: z.array(VoicePicksPerson) });
export type VoicePicksEveryoneResponse = z.infer<typeof VoicePicksEveryoneResponse>;
