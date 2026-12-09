/**
 * Test calls (everyone signed in): pick a voice, edit the prompt, talk to the inbound agent in the browser. Each call
 * is kept with its prompt, recording, transcript and the caller's notes. A person sees their own calls; admins see the
 * tenant's. The Retell key stays on this server: the browser's Retell library asks this route to create the call.
 */
import type { FastifyInstance, FastifyReply } from 'fastify';
import { TEST_CALLS_PER_DAY, BrowserCallCreateRequest, BrowserCallNotesRequest, type BrowserCall, type BrowserCallListResponse, type BrowserCallLiveResponse, type BrowserCallResponse, type BrowserCallSetupResponse } from '@cti/contracts';
import type { Db } from '@cti/db';
import { sendError } from '../http/errors.js';
import { RetellError } from '../retell/client.js';
import type { LiveTranscripts } from '../retell/live-transcript.js';
import { isSettled, TestCallProblem, type TestCallService } from '../test-calls/service.js';
import type { TestCallRow, TestCallStore } from '../test-calls/store.js';
import type { TestSetupStore } from '../test-setups/store.js';
import { requireAdmin, requireContext, type RequestContext } from '../tenancy/scope.js';

export interface TestCallRouteDeps {
  db: Db;
  store: TestCallStore;
  /** Saved setups, to record which one (and which version) a call ran on. */
  setups: TestSetupStore;
  /** null = Retell is not configured (no key or agent id). */
  service: TestCallService | null;
  /** Listens to running calls for what is being said. null = not available (no key). */
  live: LiveTranscripts | null;
}

/** Calls cost Retell minutes: a person starts at most this many a minute. */
const START_RATE_LIMIT = { max: 12, timeWindow: '1 minute' };
/** The page asks for the live words about three times a second while a call runs. */
const LIVE_RATE_LIMIT = { max: 1200, timeWindow: '1 minute' };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const NOT_SET_UP = 'Test calls are not set up yet: the Retell key has not been added.';
const RETELL_DOWN = 'Retell did not go through with that. Try again shortly.';

function toDto(row: TestCallRow, ctx: RequestContext): BrowserCall {
  const { orgId: _orgId, retellCallId: _retellCallId, endedAt: _endedAt, setupId, setupName, setupVersion, createdAt, ...rest } = row;
  const setup = setupId && setupName !== null ? { id: setupId, name: setupName, version: setupVersion } : null;
  return { ...rest, setup, pending: !isSettled(row, new Date()), mine: row.userId === ctx.session.userId, createdAt: createdAt.toISOString() };
}

const isAdmin = (ctx: RequestContext): boolean => Boolean(ctx.session.isAdmin || ctx.session.isSuperAdmin);

export async function registerTestCallRoutes(app: FastifyInstance, deps: TestCallRouteDeps): Promise<void> {
  const { db, store, setups, service, live } = deps;

  /** A Retell failure in words the person can use; the detail goes to the log only. */
  function retellFailure(reply: FastifyReply, err: unknown): FastifyReply {
    if (err instanceof TestCallProblem) return sendError(reply, 409, 'TEST_CALL_PROBLEM', err.message);
    if (err instanceof RetellError) {
      reply.request.log.warn({ status: err.status, err: err.message }, 'retell request failed');
      const rejectedKey = err.status === 401 || err.status === 403;
      return sendError(reply, 502, 'RETELL_FAILED', rejectedKey ? 'Retell did not accept the key it was given. Ask an admin to check it.' : RETELL_DOWN);
    }
    throw err;
  }

  /** The call, if this person may see it: their own, or any of the tenant's for an admin. */
  async function visible(ctx: RequestContext, id: string, reply: FastifyReply): Promise<TestCallRow | null> {
    const row = UUID.test(id) ? await store.byId(ctx.orgId, id) : null;
    if (row && (row.userId === ctx.session.userId || isAdmin(ctx))) return row;
    sendError(reply, 404, 'NOT_FOUND', 'That test call was not found.');
    return null;
  }

  app.get('/test-calls/setup', async (req, reply) => {
    const ctx = await requireContext(db, req, reply);
    if (!ctx) return;
    if (!service) return { ready: false, problem: NOT_SET_UP, livePrompt: null } satisfies BrowserCallSetupResponse;
    try {
      return { ready: true, problem: null, livePrompt: await service.livePrompt() } satisfies BrowserCallSetupResponse;
    } catch (err) {
      if (err instanceof TestCallProblem) return { ready: false, problem: err.message, livePrompt: null } satisfies BrowserCallSetupResponse;
      if (!(err instanceof RetellError)) throw err;
      req.log.warn({ status: err.status, err: err.message }, 'retell setup read failed');
      return { ready: false, problem: 'Retell could not be reached just now. Reload the page shortly.', livePrompt: null } satisfies BrowserCallSetupResponse;
    }
  });

  app.get<{ Querystring: { scope?: string } }>('/test-calls', async (req, reply) => {
    const ctx = await requireContext(db, req, reply);
    if (!ctx) return;
    const everyone = req.query.scope === 'everyone';
    if (everyone && !requireAdmin(ctx, reply)) return;
    const rows = await store.list(ctx.orgId, everyone ? undefined : ctx.session.userId);
    return { calls: rows.map((r) => toDto(r, ctx)) } satisfies BrowserCallListResponse;
  });

  app.post('/test-calls', { config: { rateLimit: START_RATE_LIMIT } }, async (req, reply) => {
    const ctx = await requireContext(db, req, reply);
    if (!ctx) return;
    if (!service) return sendError(reply, 503, 'NOT_SET_UP', NOT_SET_UP);
    const body = BrowserCallCreateRequest.safeParse(req.body);
    if (!body.success) return sendError(reply, 400, 'VALIDATION', 'A test call needs a prompt, and a voice from the list.', body.error.flatten());
    if ((await store.countSince(ctx.session.userId, new Date(Date.now() - 24 * 60 * 60_000))) >= TEST_CALLS_PER_DAY) {
      return sendError(reply, 429, 'DAILY_LIMIT', `You have reached today's limit of ${TEST_CALLS_PER_DAY} test calls. Try again tomorrow.`);
    }
    const { voiceId, prompt, setupId } = body.data;
    let setupVersion: number | null = null;
    if (setupId) {
      const setup = await setups.byId({ orgId: ctx.orgId, userId: ctx.session.userId }, setupId);
      if (!setup) return sendError(reply, 404, 'NOT_FOUND', 'That setup was not found.');
      // A call on exactly what a saved version holds carries that version's number; anything else ran on unsaved changes.
      if (setup.prompt.trim() === prompt && setup.voiceId === voiceId) setupVersion = setup.matches;
    }
    const id = await store.create({ orgId: ctx.orgId, userId: ctx.session.userId, voiceId, prompt, setupId: setupId ?? null, setupVersion });
    const row = await store.byId(ctx.orgId, id);
    return reply.code(201).send({ call: toDto(row!, ctx) } satisfies BrowserCallResponse);
  });

  /**
   * What the browser's Retell library calls in place of Retell's own create-web-call. Whatever body it sends is
   * ignored: the voice and prompt come from the saved call, which only its owner can start, once.
   */
  app.post<{ Params: { id: string } }>('/test-calls/:id/web-call', { config: { rateLimit: START_RATE_LIMIT } }, async (req, reply) => {
    const ctx = await requireContext(db, req, reply);
    if (!ctx) return;
    if (!service) return sendError(reply, 503, 'NOT_SET_UP', NOT_SET_UP);
    const row = UUID.test(req.params.id) ? await store.byId(ctx.orgId, req.params.id) : null;
    if (!row || row.userId !== ctx.session.userId) return sendError(reply, 404, 'NOT_FOUND', 'That test call was not found.');
    if (!(await store.claim(row.id, ctx.session.userId))) return sendError(reply, 409, 'ALREADY_STARTED', 'That test call was already started. Start a new one.');
    try {
      const { retellCallId, answer } = await service.start(row);
      await store.update(row.id, { retellCallId });
      live?.watch(row.id, retellCallId);
      return answer;
    } catch (err) {
      await store.update(row.id, { status: 'failed', endedAt: new Date(), endReason: err instanceof TestCallProblem ? 'could_not_start' : 'retell_error' });
      return retellFailure(reply, err);
    }
  });

  app.get<{ Params: { id: string } }>('/test-calls/:id', async (req, reply) => {
    const ctx = await requireContext(db, req, reply);
    if (!ctx) return;
    const row = await visible(ctx, req.params.id, reply);
    if (!row) return;
    let current = row;
    if (service) {
      try {
        const patch = await service.changes(row);
        if (patch) {
          await store.update(row.id, patch);
          current = { ...row, ...patch };
        }
      } catch (err) {
        // The saved call is still worth showing; the next read asks Retell again.
        if (!(err instanceof RetellError)) throw err;
        req.log.warn({ status: err.status, err: err.message }, 'retell call read failed');
      }
    }
    return { call: toDto(current, ctx) } satisfies BrowserCallResponse;
  });

  /** What has been said so far on a call that is still going. The page asks again and again while the person talks. */
  app.get<{ Params: { id: string } }>('/test-calls/:id/live', { config: { rateLimit: LIVE_RATE_LIMIT } }, async (req, reply) => {
    const ctx = await requireContext(db, req, reply);
    if (!ctx) return;
    const row = await visible(ctx, req.params.id, reply);
    if (!row) return;
    const running = row.status === 'started' && row.retellCallId !== null;
    // Another process may have started the call (or this one restarted): start listening here.
    if (running && live) live.watch(row.id, row.retellCallId!);
    const heard = live?.read(row.id) ?? null;
    return (heard ?? { lines: [], ended: !running || !live }) satisfies BrowserCallLiveResponse;
  });

  app.patch<{ Params: { id: string } }>('/test-calls/:id', async (req, reply) => {
    const ctx = await requireContext(db, req, reply);
    if (!ctx) return;
    const body = BrowserCallNotesRequest.safeParse(req.body);
    if (!body.success) return sendError(reply, 400, 'VALIDATION', 'That could not be saved: notes can be up to 5,000 characters, and a call is rated good, meh or bad.', body.error.flatten());
    if (!UUID.test(req.params.id) || !(await store.annotate(ctx.orgId, req.params.id, ctx.session.userId, body.data))) {
      return sendError(reply, 404, 'NOT_FOUND', 'That test call was not found.');
    }
    const row = await store.byId(ctx.orgId, req.params.id);
    return { call: toDto(row!, ctx) } satisfies BrowserCallResponse;
  });
}
