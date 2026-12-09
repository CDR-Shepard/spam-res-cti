import 'dotenv/config';
import Anthropic from '@anthropic-ai/sdk';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { getDb, getPool } from '@cti/db';
import { AnthropicCallPlanModel } from './ai/call-plan-model.js';
import { AnthropicTriageModel, isPricedModel } from './ai/model.js';
import { buildApp } from './app.js';
import { currentBuild } from './build-info.js';
import { httpCtiClient } from './ai-calls/cti-client.js';
import { placeDueAiCalls } from './ai-calls/pace.js';
import { collectAiCallResults } from './ai-calls/results.js';
import { googleMaps } from './appointments/maps.js';
import { logEventsToSalesforce } from './conversations/sf-log.js';
import { processEmailEvents } from './email/events.js';
import { httpResendClient } from './email/resend-client.js';
import { sendDueEmails } from './email/send.js';
import { AnthropicEmailWriter } from './email/writer.js';
import { prepareDueCalls } from './call-plans/prepare.js';
import { WorkosIdentityProvider } from './auth/workos-provider.js';
import { loadConfig } from './config.js';
import { liveClientFactory } from './crm/client-factory.js';
import { MemberIdCache } from './campaigns/member-cache.js';
import { refreshDueCampaigns } from './campaigns/refresh.js';
import { createBoss, JobRunner, type JobHandler } from './jobs/boss.js';
import { QUEUES } from './jobs/queues.js';
import { SCHEDULES } from './jobs/schedules.js';
import { planTick } from './planner/run.js';
import { DescribeCache } from './research/describe.js';
import { registerAdminTenantRoutes } from './routes/admin-tenants.js';
import { registerAgentPromptRoutes } from './routes/agent-prompts.js';
import { registerTestingRoutes } from './routes/testing.js';
import { registerAiCallSettingsRoutes } from './routes/ai-call-settings.js';
import { registerAiCallRoutes } from './routes/ai-calls.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerSalesforceAuthRoutes } from './routes/auth-salesforce.js';
import { registerPasswordAuthRoutes } from './routes/auth-password.js';
import { registerVoicePickRoutes } from './routes/voice-picks.js';
import { registerTestCallRoutes } from './routes/test-calls.js';
import { registerTestSetupRoutes } from './routes/test-setups.js';
import { dbTestSetupStore } from './test-setups/store.js';
import { httpRetellApi } from './retell/client.js';
import { createLiveTranscripts, type LiveSocket } from './retell/live-transcript.js';
import { createTestCallService } from './test-calls/service.js';
import { dbTestCallStore } from './test-calls/store.js';
import { dbVoicePickStore } from './voice-picks/store.js';
import { dbPasswordLoginStore } from './auth/password-login-store.js';
import { registerCallPlanRoutes } from './routes/call-plans.js';
import { registerCampaignSelectionRoutes } from './routes/campaign-selection.js';
import { registerCampaignRoutes } from './routes/campaigns.js';
import { registerConnectionRoutes } from './routes/connections.js';
import { registerEmailUnsubscribeRoutes } from './routes/email-unsubscribe.js';
import { registerPracticeCallRoutes } from './routes/practice-calls.js';
import { registerRecordTestRoutes } from './routes/record-tests.js';
import { registerResendWebhookRoutes } from './routes/resend-webhook.js';
import { registerReviewRoutes } from './routes/review.js';
import { registerSamEmailSettingsRoutes } from './routes/sam-email-settings.js';
import { registerSellerRoutes } from './routes/sellers.js';
import { registerTeamRoutes } from './routes/team.js';
import { registerVersionRoutes } from './routes/version.js';
import { shutdown } from './shutdown.js';
import { triageDueRecords } from './triage/run.js';
import { ctiCommitReader } from './version/cti-version.js';
import { AnthropicMappingModel } from './writeback/mapping-model.js';
import { runWritebacks } from './writeback/run.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
/** Where vite drops the built outreach-web bundle (src/ and dist/ sit at the same depth). */
const SPA_DIST = resolve(__dirname, '../../../apps/outreach-web/dist');

async function dbOk(): Promise<boolean> {
  try {
    await getPool().query('select 1');
    return true;
  } catch {
    return false;
  }
}

async function main(): Promise<void> {
  const cfg = loadConfig();
  const db = getDb();
  const clients = liveClientFactory(db, cfg);
  // Member Ids per campaign for the lead picker; one replica, so a process-local cache is enough.
  const memberCache = new MemberIdCache();
  // Scheduled ticks (src/jobs/schedules.ts). A feature that is not configured gets no
  // worker, and JobRunner skips the schedule of a queue that has no worker.
  const triageModel =
    cfg.aiEnabled && cfg.ANTHROPIC_API_KEY
      ? new AnthropicTriageModel({ client: new Anthropic({ apiKey: cfg.ANTHROPIC_API_KEY, timeout: 60_000, maxRetries: 2 }) })
      : null;
  // AI call plans (plan 1C): Salesforce describes are cached per tenant and object for 10 minutes.
  const describes = new DescribeCache();
  const planModel =
    cfg.aiEnabled && cfg.ANTHROPIC_API_KEY
      ? new AnthropicCallPlanModel({ client: new Anthropic({ apiKey: cfg.ANTHROPIC_API_KEY, timeout: 120_000, maxRetries: 2 }), model: cfg.CALL_PLAN_MODEL })
      : null;
  // Plan 1D write-back: Claude maps the seller's answers to the org's values; only a priced model (spend is never silently zero).
  const mappingModel =
    cfg.aiEnabled && cfg.ANTHROPIC_API_KEY && isPricedModel(cfg.WRITEBACK_MODEL)
      ? new AnthropicMappingModel({ client: new Anthropic({ apiKey: cfg.ANTHROPIC_API_KEY, timeout: 60_000, maxRetries: 2 }), model: cfg.WRITEBACK_MODEL })
      : null;
  // The signed internal AI call trigger (plan 1C); null until CTI_INTERNAL_URL and OUTREACH_INTERNAL_SECRET are set.
  const cti = cfg.aiCallsEnabled ? httpCtiClient({ CTI_INTERNAL_URL: cfg.CTI_INTERNAL_URL!, OUTREACH_INTERNAL_SECRET: cfg.OUTREACH_INTERNAL_SECRET! }) : null;
  // Sam's email (plan 2026-10-19): her writer only on a priced model (spend is never silently zero; null = the seller
  // page says not_configured and replies go to a person), and Resend only when both its key and webhook secret are set.
  const emailWriter =
    cfg.aiEnabled && cfg.ANTHROPIC_API_KEY && isPricedModel(cfg.EMAIL_MODEL)
      ? new AnthropicEmailWriter({ client: new Anthropic({ apiKey: cfg.ANTHROPIC_API_KEY, timeout: 60_000, maxRetries: 2 }), model: cfg.EMAIL_MODEL })
      : null;
  const resend = cfg.emailEnabled && cfg.RESEND_API_KEY ? httpResendClient({ apiKey: cfg.RESEND_API_KEY }) : null;
  // Google Maps for the routed appointment offer, one client (and its caches) for the process; no key, no times offered.
  const maps = cfg.GOOGLE_MAPS_API_KEY ? googleMaps(cfg.GOOGLE_MAPS_API_KEY) : null;
  const handlers: Record<string, JobHandler> = {
    ...(cfg.salesforceEnabled
      ? {
          'campaign.refresh': async () => {
            await refreshDueCampaigns({ db, clients, now: new Date(), log: console, triage: triageModel !== null });
          },
        }
      : {}),
    ...(cfg.salesforceEnabled && triageModel
      ? {
          'record.triage': async () => {
            await triageDueRecords({ db, clients, model: triageModel, now: new Date(), log: console });
          },
        }
      : {}),
    ...(cfg.salesforceEnabled && planModel
      ? {
          'call.prepare': async () => {
            await prepareDueCalls({ db, clients, model: planModel, describes, now: new Date(), log: console });
          },
        }
      : {}),
    ...(cfg.salesforceEnabled && cti
      ? {
          'ai_call.place': async () => {
            await placeDueAiCalls({ db, clients, cti, now: new Date(), log: console, defaultSpecialists: cfg.AI_CALL_DEFAULT_SPECIALISTS, maps });
          },
        }
      : {}),
    // Finished AI calls feed their enrollments: hand-offs, exits and next-day retries (reads ai_calls only).
    ...(cti
      ? {
          'ai_call.results': async () => {
            await collectAiCallResults(db, new Date(), console);
          },
        }
      : {}),
    // Plan 1D: each counted AI call's result written to Salesforce once, step by step (the describe cache is call.prepare's).
    ...(cfg.salesforceEnabled && cti
      ? {
          'ai_call.writeback': async () => {
            await runWritebacks({
              db,
              clients,
              describes,
              model: mappingModel,
              appPublicUrl: cfg.APP_PUBLIC_URL,
              now: new Date(),
              log: console,
              defaultSpecialists: cfg.AI_CALL_DEFAULT_SPECIALISTS,
              maps,
            });
          },
        }
      : {}),
    // Sam's email: drain the outbox through Resend, then process the stored webhook events (deliveries, replies).
    // The send tick must not run inside a transaction: each row's compare-and-swap commits on its own (email/send.ts).
    ...(resend
      ? {
          'email.send': async () => {
            await sendDueEmails({ db, resend, cfg, now: new Date(), log: console });
          },
          'email.events': async () => {
            await processEmailEvents({ db, resend, writer: emailWriter, cfg, appPublicUrl: cfg.APP_PUBLIC_URL, now: new Date(), log: console });
          },
        }
      : {}),
    // Timeline events (emails, replies, opt-outs, flags) logged to Salesforce as Tasks on the seller's record.
    ...(cfg.salesforceEnabled
      ? {
          'conversation.sflog': async () => {
            await logEventsToSalesforce({ db, clients, appPublicUrl: cfg.APP_PUBLIC_URL, now: new Date(), log: console });
          },
        }
      : {}),
    // Plan due enrollments, then queue due rep calls of ACTIVE campaigns (src/planner/run.ts).
    'touch.plan': async () => {
      await planTick({ db, now: new Date(), log: console, waitForTriage: cfg.salesforceEnabled && cfg.aiEnabled });
    },
  };
  const runner = new JobRunner({ boss: createBoss(cfg), queues: QUEUES, log: console, handlers, schedules: SCHEDULES });
  await runner.start();
  const idp = cfg.workosEnabled
    ? new WorkosIdentityProvider({ apiKey: cfg.WORKOS_API_KEY!, clientId: cfg.WORKOS_CLIENT_ID!, redirectUri: cfg.WORKOS_REDIRECT_URI! })
    : null;
  const salesforceSignIn = cfg.salesforceSignInEnabled
    ? { clientId: cfg.SALESFORCE_CLIENT_ID!, redirectUri: cfg.SALESFORCE_SIGNIN_REDIRECT_URI!, loginUrl: cfg.SALESFORCE_LOGIN_URL, allowedOrgId: cfg.SALESFORCE_ALLOWED_ORG_ID ?? null }
    : null;
  // The sidebar's version tag: this process's commit and start time, and cti-api's commit read from its /healthz.
  const build = currentBuild();
  const ctiCommit = ctiCommitReader({ baseUrl: cfg.CTI_INTERNAL_URL });
  const passwords = { store: dbPasswordLoginStore(db) };
  // Test calls: browser calls to the inbound agent on Retell. Without the key and the agent id the page says it is not set up.
  const testCallStore = dbTestCallStore(db);
  const testSetupStore = dbTestSetupStore(db);
  const testCalls = cfg.RETELL_API_KEY && cfg.RETELL_AGENT_ID
    ? createTestCallService({ retell: httpRetellApi(cfg.RETELL_API_KEY), agentId: cfg.RETELL_AGENT_ID, store: testCallStore })
    : null;
  // The words of a running test call come from a Retell stream that needs the key, so this server listens to it.
  const liveTranscripts = cfg.RETELL_API_KEY
    ? createLiveTranscripts({ apiKey: cfg.RETELL_API_KEY, openSocket: (url, protocols) => new (globalThis as unknown as { WebSocket: new (url: string, protocols: string[]) => LiveSocket }).WebSocket(url, protocols) })
    : null;
  const app = await buildApp({
    cfg,
    build,
    spaDist: SPA_DIST,
    readiness: async () => ({ dbOk: await dbOk(), jobsOk: runner.isHealthy() }),
    apiRoutes: [
      (scope) => registerAuthRoutes(scope, { cfg, db, idp, passwordSignIn: true }),
      (scope) => registerSalesforceAuthRoutes(scope, { cfg, db, signIn: salesforceSignIn }),
      (scope) => registerPasswordAuthRoutes(scope, { cfg, passwords }),
      (scope) => registerAdminTenantRoutes(scope, { db, idp }),
      (scope) => registerTeamRoutes(scope, { db, idp, passwords }),
      (scope) => registerVoicePickRoutes(scope, { db, store: dbVoicePickStore(db) }),
      (scope) => registerTestCallRoutes(scope, { db, store: testCallStore, setups: testSetupStore, service: testCalls, live: testCalls ? liveTranscripts : null }),
      (scope) => registerTestSetupRoutes(scope, { db, store: testSetupStore }),
      (scope) => registerConnectionRoutes(scope, { db, cfg, clients }),
      (scope) => registerCampaignRoutes(scope, { db, clients }),
      (scope) => registerCampaignSelectionRoutes(scope, { db, clients, cache: memberCache }),
      (scope) => registerReviewRoutes(scope, { db }),
      (scope) => registerCallPlanRoutes(scope, { db }),
      (scope) => registerAiCallRoutes(scope, { db, cti }),
      (scope) => registerPracticeCallRoutes(scope, { db, clients, cti, defaultSpecialists: cfg.AI_CALL_DEFAULT_SPECIALISTS, maps }),
      (scope) => registerAiCallSettingsRoutes(scope, { db, clients, defaultSpecialists: cfg.AI_CALL_DEFAULT_SPECIALISTS, describes, maps }),
      // Editable agent prompts (admins): the AI agent's instructions and voicemail template, checked and rendered by cti-api.
      (scope) => registerAgentPromptRoutes(scope, { db, cti }),
      // Testing (admins): the test phones list and the inbound test calls (a listed phone calling an AI number gets the agent).
      (scope) => registerTestingRoutes(scope, { db }),
      (scope) => registerVersionRoutes(scope, { db, build, calls: ctiCommit }),
      // Sam's email. The webhook and the unsubscribe pages each replace Fastify's body parsers, so each is its own
      // entry: buildApp registers every entry in its own plugin scope, which keeps those parsers out of the JSON routes.
      // Both are public (signed webhook; the token is the capability). Unsubscribe is registered even without Resend, so
      // the links in emails already sent keep working.
      (scope) => registerResendWebhookRoutes(scope, { db, secret: cfg.RESEND_WEBHOOK_SECRET ?? null }),
      (scope) => registerEmailUnsubscribeRoutes(scope, { db, companyName: cfg.EMAIL_COMPANY_NAME }),
      (scope) => registerSellerRoutes(scope, { db, writer: emailWriter, cfg }),
      (scope) => registerSamEmailSettingsRoutes(scope, { db, cfg, writer: emailWriter }),
      // Plan 1E: Test a record (admins): preview how the AI would call any Lead or Opportunity, without a campaign.
      (scope) =>
        registerRecordTestRoutes(scope, {
          db, clients, cti, model: planModel, describes, defaultSpecialists: cfg.AI_CALL_DEFAULT_SPECIALISTS, maps, mappingModel, appPublicUrl: cfg.APP_PUBLIC_URL,
          email: { writer: emailWriter, companyName: cfg.EMAIL_COMPANY_NAME, postalAddress: cfg.EMAIL_POSTAL_ADDRESS },
        }),
    ],
  });
  const close = () => shutdown(runner, app);
  process.on('SIGTERM', close);
  process.on('SIGINT', close);
  await app.listen({ port: cfg.API_PORT, host: '0.0.0.0' });
  app.log.info({ url: cfg.API_PUBLIC_URL }, 'outreach-api listening');
}

process.on('unhandledRejection', (reason) => console.error('[fatal-guard] unhandledRejection (kept alive):', reason));
process.on('uncaughtException', (err) => console.error('[fatal-guard] uncaughtException (kept alive):', err));

main().catch((err) => {
  console.error('Fatal startup error:', err);
  process.exit(1);
});
