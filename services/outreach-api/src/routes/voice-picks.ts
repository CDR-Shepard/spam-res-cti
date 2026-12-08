/**
 * The Voice picker page's stars. Everyone signed in keeps their own list (up to three voices);
 * admins can read who starred which, for their tenant.
 */
import type { FastifyInstance } from 'fastify';
import { VoicePicksRequest, type VoicePicksEveryoneResponse, type VoicePicksResponse } from '@cti/contracts';
import type { Db } from '@cti/db';
import { sendError } from '../http/errors.js';
import { requireAdmin, requireContext } from '../tenancy/scope.js';
import type { VoicePickStore } from '../voice-picks/store.js';

export interface VoicePickRouteDeps {
  db: Db;
  store: VoicePickStore;
}

export async function registerVoicePickRoutes(app: FastifyInstance, deps: VoicePickRouteDeps): Promise<void> {
  const { db, store } = deps;

  app.get('/voice-picks', async (req, reply) => {
    const ctx = await requireContext(db, req, reply);
    if (!ctx) return;
    return { picks: await store.mine(ctx.session.userId) } satisfies VoicePicksResponse;
  });

  app.put('/voice-picks', async (req, reply) => {
    const ctx = await requireContext(db, req, reply);
    if (!ctx) return;
    const body = VoicePicksRequest.safeParse(req.body);
    if (!body.success) return sendError(reply, 400, 'VALIDATION', 'Pick up to three different voices.', body.error.flatten());
    await store.replace(ctx.session.userId, body.data.picks);
    return { picks: body.data.picks } satisfies VoicePicksResponse;
  });

  app.get('/voice-picks/everyone', async (req, reply) => {
    const ctx = await requireContext(db, req, reply);
    if (!ctx || !requireAdmin(ctx, reply)) return;
    return { people: await store.everyone(ctx.orgId) } satisfies VoicePicksEveryoneResponse;
  });
}
