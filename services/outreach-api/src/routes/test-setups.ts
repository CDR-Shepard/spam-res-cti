/**
 * Saved setups for test calls: a prompt and a voice a person keeps under a name, with numbered versions to go back
 * to. A setup is private to the person who made it. The working copy is saved as they type (PATCH); "Save version"
 * keeps a numbered copy (POST …/versions); restoring puts an old version back as the working copy.
 */
import type { FastifyInstance, FastifyReply } from 'fastify';
import { TEST_SETUPS_MAX, TestSetupCreateRequest, TestSetupRestoreRequest, TestSetupUpdateRequest, type TestSetup, type TestSetupListResponse, type TestSetupResponse, type TestSetupVersionsResponse } from '@cti/contracts';
import type { Db } from '@cti/db';
import { sendError } from '../http/errors.js';
import type { SetupOwner, TestSetupRow, TestSetupStore } from '../test-setups/store.js';
import { requireContext } from '../tenancy/scope.js';

/** The working copy is saved as the person types: a few a second at most, with room to spare. */
const DRAFT_RATE_LIMIT = { max: 240, timeWindow: '1 minute' };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const toDto = ({ updatedAt, ...row }: TestSetupRow): TestSetup => ({ ...row, updatedAt: updatedAt.toISOString() });

export async function registerTestSetupRoutes(app: FastifyInstance, deps: { db: Db; store: TestSetupStore }): Promise<void> {
  const { db, store } = deps;
  const notFound = (reply: FastifyReply) => sendError(reply, 404, 'NOT_FOUND', 'That setup was not found.');

  /** Who is asking, and (for routes on one setup) that the id is a real one. Null once a reply has been sent. */
  async function owner(req: Parameters<typeof requireContext>[1], reply: FastifyReply, id?: string): Promise<SetupOwner | null> {
    const ctx = await requireContext(db, req, reply);
    if (!ctx) return null;
    if (id !== undefined && !UUID.test(id)) { notFound(reply); return null; }
    return { orgId: ctx.orgId, userId: ctx.session.userId };
  }
  /** The setup as it stands now, or a 404. */
  async function send(reply: FastifyReply, who: SetupOwner, id: string, code = 200): Promise<FastifyReply> {
    const row = await store.byId(who, id);
    return row ? reply.code(code).send({ setup: toDto(row) } satisfies TestSetupResponse) : notFound(reply);
  }

  app.get('/test-setups', async (req, reply) => {
    const who = await owner(req, reply);
    if (!who) return;
    return { setups: (await store.list(who)).map(toDto) } satisfies TestSetupListResponse;
  });

  app.post('/test-setups', async (req, reply) => {
    const who = await owner(req, reply);
    if (!who) return;
    const body = TestSetupCreateRequest.safeParse(req.body);
    if (!body.success) return sendError(reply, 400, 'VALIDATION', 'A setup needs a name, a prompt, and a voice from the list.', body.error.flatten());
    if ((await store.count(who)) >= TEST_SETUPS_MAX) return sendError(reply, 409, 'TOO_MANY', `You can keep up to ${TEST_SETUPS_MAX} setups. Delete one to add another.`);
    return send(reply, who, await store.create(who, body.data), 201);
  });

  app.patch<{ Params: { id: string } }>('/test-setups/:id', { config: { rateLimit: DRAFT_RATE_LIMIT } }, async (req, reply) => {
    const who = await owner(req, reply, req.params.id);
    if (!who) return;
    const body = TestSetupUpdateRequest.safeParse(req.body);
    if (!body.success) return sendError(reply, 400, 'VALIDATION', 'That change could not be saved: check the name and the voice.', body.error.flatten());
    if (!(await store.update(who, req.params.id, body.data))) return notFound(reply);
    return send(reply, who, req.params.id);
  });

  app.delete<{ Params: { id: string } }>('/test-setups/:id', async (req, reply) => {
    const who = await owner(req, reply, req.params.id);
    if (!who) return;
    if (!(await store.archive(who, req.params.id))) return notFound(reply);
    return reply.code(204).send();
  });

  app.get<{ Params: { id: string } }>('/test-setups/:id/versions', async (req, reply) => {
    const who = await owner(req, reply, req.params.id);
    if (!who) return;
    if (!(await store.byId(who, req.params.id))) return notFound(reply);
    const versions = await store.versions(who, req.params.id);
    return { versions: versions.map(({ createdAt, ...v }) => ({ ...v, createdAt: createdAt.toISOString() })) } satisfies TestSetupVersionsResponse;
  });

  app.post<{ Params: { id: string } }>('/test-setups/:id/versions', async (req, reply) => {
    const who = await owner(req, reply, req.params.id);
    if (!who) return;
    const row = await store.byId(who, req.params.id);
    if (!row) return notFound(reply);
    if (row.prompt.trim() === '') return sendError(reply, 400, 'EMPTY_PROMPT', 'Write a prompt before saving a version.');
    await store.saveVersion(who, req.params.id);
    return send(reply, who, req.params.id);
  });

  app.post<{ Params: { id: string } }>('/test-setups/:id/restore', async (req, reply) => {
    const who = await owner(req, reply, req.params.id);
    if (!who) return;
    const body = TestSetupRestoreRequest.safeParse(req.body);
    if (!body.success || !(await store.restore(who, req.params.id, body.data.number))) return sendError(reply, 404, 'NOT_FOUND', 'That version was not found.');
    return send(reply, who, req.params.id);
  });
}
