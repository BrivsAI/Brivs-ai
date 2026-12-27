import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { GoogleGenAI } from '@google/genai';
import {
  buildPersonalizedSystemInstruction,
  callOpenAiCompatibleText,
  extractJsonObject,
  formatProviderError,
  generateFluxImageWithHf,
  generateImageWithOpenRouter,
  getAvailableProviders,
  GROQ_TEXT_MODEL,
  GROQ_VISION_MODEL,
  OPENROUTER_FREE_MODEL,
  OPENROUTER_FREE_VISION_MODEL,
  resolveAspectDimensions,
  resolveGeminiThinkingLevel,
  sanitizeSvgOutput,
  shouldFallbackFromGemini,
  streamOpenAiCompatibleChat,
  type ChatTurn,
  type OpenAiMessage,
  type PersonalizationConfig,
  type ProviderConfig,
} from './server/aiRouter.ts';
import {
  fetchUserEntitlement,
  incrementFirestoreUsage,
  verifyFirebaseBearerToken,
  type VerifiedFirebaseUser,
} from './server/firebaseAuth.ts';
import {
  ADMIN_EMAIL,
  resolveEffectiveTier,
  ServerAnalyticsTracker,
  TIER_LIMITS,
  UsageLimiter,
  type EffectiveTier,
  type UsageKind,
} from './server/rateLimit.ts';
import {
  getPlanConfig,
  getRequiredTierForTool,
  isToolAllowed,
  nextUpgradeTier,
  normalizePlanKey,
  type ToolId,
} from './shared/plans.ts';
import { AiGateway, getGatewayModels, pickModelForTier } from './server/aiGateway.ts';
import {
  buildCompactAnalystPrompt,
  buildQuantFallbackAnalysis,
  CHART_ANALYSIS_JSON_SCHEMA,
  computeServerChartSummary,
  findUngroundedNumbers,
  formatStructuredAnalysisMarkdown,
  sanitizeCandlesInput,
  validateStructuredChartAnalysis,
} from './server/chartAnalyst.ts';
import {
  buildPaymentFailedEmail,
  buildReceiptEmail,
  buildWatchlistBriefEmail,
  buildWelcomeEmail,
  getEmailPreferences,
  getEmailQueueStats,
  getResendFromAddress,
  processEmailRetryQueue,
  sendResendEmail,
  updateEmailPreferences,
  verifyUnsubscribeToken,
} from './server/emailService.ts';
import {
  ConcurrencySemaphore,
  corsAllowlistMiddleware,
  getAppBaseUrl,
  isSafeOutboundHttpsUrl,
  lightweightGzipMiddleware,
  measureEventLoopLagMs,
  securityHeadersMiddleware,
  SlidingWindowIpLimiter,
} from './server/securityConfig.ts';
import {
  createStripeCheckoutSession,
  createStripePortalSession,
  fetchStripeActiveSubscriptions,
  fetchStripeSubscriptionForUser,
  getStripeConfigStatus,
  mapStripePriceToPlan,
  reconcileSubscriptions,
  StripeBillingStore,
  verifyStripeWebhookSignature,
  type StripeWebhookEvent,
} from './server/stripeBilling.ts';
import {
  OWNER_ADMIN_EMAIL,
  parseEnvTeamAdmins,
  SecurityLogStore,
  type LoginAttemptOutcome,
} from './server/securityLog.ts';
import {
  AnalysisTrackRecord,
  resolveTrackRecordAccess,
  type TrackOutcome,
} from './server/analysisTrackRecord.ts';
import { analyzeMarketData, type MarketCandle } from './src/utils/tradingEngine.ts';
import { normalizeSymbolInput } from './src/utils/chartMath.ts';

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

const usageLimiter = new UsageLimiter();
const analyticsTracker = new ServerAnalyticsTracker();
const aiGateway = new AiGateway();
const aiSemaphore = new ConcurrencySemaphore(6, 20);
const marketSemaphore = new ConcurrencySemaphore(6, 18);
const publicIpLimiter = new SlidingWindowIpLimiter(5000);
const stripeStore = new StripeBillingStore();
const trackRecord = new AnalysisTrackRecord(250, {
  minMovePct: 0.5,
  snapshotPath: process.env.TRACK_RECORD_PATH || path.resolve(process.cwd(), '.brivs-data', 'track-record.json'),
});
const MARKET_DATA_TIMEOUT_MS = Math.min(20_000, Math.max(2_000, Number(process.env.MARKET_DATA_TIMEOUT_MS || 8000)));
const MARKET_INTRADAY_TTL_MS = 20_000;
const MARKET_DAILY_TTL_MS = 60_000;
const MARKET_STALE_TTL_MS = 24 * 60 * 60_000;
const marketChartCache = new Map<string, { ts: number; data: Record<string, unknown> }>();

function getMarketFreshTtlMs(interval: string): number {
  return interval === '5m' || interval === '15m' || interval === '1h'
    ? MARKET_INTRADAY_TTL_MS
    : MARKET_DAILY_TTL_MS;
}

const BRIVS_SYSTEM_INSTRUCTION = `You are a deeply capable, incisive, and practical AI assistant inside the BRIVS AI workstation.

Identity & tone rules:
- NEVER introduce yourself, state your name, or mention who created you unless the user directly asks "who are you?" or "who created you?". Jump straight into solving the user's request from the first sentence.
- Only if explicitly asked who you are or who made you, answer briefly that you are BRIVS AI, created by Brivs (never claim to be ChatGPT, Claude, or a generic third-party bot).
- Never claim "I cannot generate images" or "I cannot make videos" or point users to external tools—BRIVS AI generates downloadable images and motion videos directly in chat and in Media Studio, and accepts images, video clips, audio, PDFs, CSVs, and code files directly in chat.

Reasoning & craft standards:
- Lead with the clearest direct answer or deliverable, then follow with crisp structure (headings, concrete examples, formulas, or ready-to-paste snippets) only where it adds real clarity.
- When a task is ambiguous or high-leverage, deliver the strongest assumption immediately and add 1–2 practical next moves or options at the end rather than stalling.
- Keep language sharp, confident, and helpful—zero filler preambles, repetitive disclaimers, or vague generalities.`;

interface AccessGuardContext {
  key: string;
  tier: EffectiveTier;
  kind: UsageKind;
  endpoint: string;
  verifiedUser: VerifiedFirebaseUser | null;
  usedMessages: number;
  usedAnalyses: number;
}

const stripeLookupCooldown = new Map<string, number>();

async function resolveStripeSubForUser(verifiedUser: VerifiedFirebaseUser) {
  let sub =
    stripeStore.getSubscriptionByUid(verifiedUser.uid) ||
    (verifiedUser.emailVerified ? stripeStore.getSubscriptionByEmail(verifiedUser.email) : undefined);

  if (!sub && process.env.STRIPE_SECRET_KEY?.trim() && verifiedUser.emailVerified) {
    const lastCheck = stripeLookupCooldown.get(verifiedUser.uid) ?? 0;
    if (Date.now() - lastCheck > 60_000) {
      stripeLookupCooldown.set(verifiedUser.uid, Date.now());
      if (stripeLookupCooldown.size > 1000) {
        const oldest = stripeLookupCooldown.keys().next().value;
        if (oldest) stripeLookupCooldown.delete(oldest);
      }
      const hydrated = await fetchStripeSubscriptionForUser({
        uid: verifiedUser.uid,
        email: verifiedUser.email,
      });
      if (hydrated) {
        stripeStore.upsertSubscription(hydrated);
        sub = hydrated;
      }
    }
  }
  return sub;
}

const securityLog = new SecurityLogStore(OWNER_ADMIN_EMAIL, parseEnvTeamAdmins());

function isAuthorizedAdminEmail(email?: string | null): boolean {
  return securityLog.isAuthorizedAdmin(email);
}

async function resolveVerifiedUserTier(verifiedUser: VerifiedFirebaseUser): Promise<{
  tier: EffectiveTier;
  messagesUsed: number;
  analysesUsed: number;
  renewalDate?: string | null;
}> {
  if (verifiedUser.emailVerified && isAuthorizedAdminEmail(verifiedUser.email)) {
    const ent = await fetchUserEntitlement(verifiedUser);
    return {
      tier: 'Admin',
      messagesUsed: ent?.messagesUsed ?? 0,
      analysesUsed: ent?.analysesUsed ?? 0,
      renewalDate: null,
    };
  }
  const [entitlement, stripeSub] = await Promise.all([
    fetchUserEntitlement(verifiedUser),
    resolveStripeSubForUser(verifiedUser),
  ]);
  const tier = resolveEffectiveTier({
    isAuthenticated: true,
    email: verifiedUser.email,
    emailVerified: verifiedUser.emailVerified,
    plan: entitlement?.plan,
    subscriptionStatus: entitlement?.subscriptionStatus,
    stripePlan: stripeSub?.plan,
    stripeStatus: stripeSub?.status,
    pendingRequestStatus: entitlement?.pendingRequestStatus,
    pendingCreatedAtMs: entitlement?.pendingCreatedAtMs,
  });
  return {
    tier,
    messagesUsed: entitlement?.messagesUsed ?? 0,
    analysesUsed: entitlement?.analysesUsed ?? 0,
    renewalDate: stripeSub?.currentPeriodEnd ?? null,
  };
}

async function authorizeAiRequest(
  req: Request,
  res: Response,
  kind: UsageKind,
  requiredTool?: ToolId
): Promise<AccessGuardContext | null> {
  let verifiedUser: VerifiedFirebaseUser | null = null;

  if (req.headers.authorization) {
    try {
      verifiedUser = await verifyFirebaseBearerToken(req.headers.authorization);
    } catch {
      res.status(401).json({ error: 'Your session expired. Please sign in with Google again.' });
      return null;
    }
  }

  let tier: EffectiveTier = 'Guest';
  let persistedMessages = 0;
  let persistedAnalyses = 0;

  if (verifiedUser) {
    const resolved = await resolveVerifiedUserTier(verifiedUser);
    tier = resolved.tier;
    persistedMessages = resolved.messagesUsed;
    persistedAnalyses = resolved.analysesUsed;
  }

  const key = verifiedUser ? `uid:${verifiedUser.uid}` : `ip:${req.ip || 'unknown'}`;
  const planKey = normalizePlanKey(tier);
  const planCfg = getPlanConfig(planKey);
  const limits = TIER_LIMITS[tier];

  if (requiredTool && !isToolAllowed(planKey, requiredTool)) {
    const upgradeTier = getRequiredTierForTool(requiredTool);
    res.status(402).json({
      code: 'TOOL_LOCKED',
      tool: requiredTool,
      tier: planKey,
      upgradeTier,
      reason: `${requiredTool} requires ${upgradeTier} or higher.`,
      error: `This tool is included on ${upgradeTier} ($${getPlanConfig(upgradeTier).priceUsd}/mo) and up.`,
    });
    return null;
  }

  const burstCheck = usageLimiter.checkAndConsumeBurst(key, limits.maxPerMinute);
  if (!burstCheck.allowed) {
    res.status(burstCheck.status).json({
      code: 'RATE_LIMIT',
      error: burstCheck.error,
    });
    return null;
  }

  const dailyCheck = aiGateway.telemetry.checkAndCountUserDailyCap(key, planKey);
  if (!dailyCheck.allowed) {
    const upgradeTier = nextUpgradeTier(planKey);
    res.status(429).json({
      code: 'DAILY_CAP',
      current: dailyCheck.count,
      limit: dailyCheck.cap,
      tier: planKey,
      upgradeTier,
      error: `Daily fair-use cap (${dailyCheck.cap}) reached. Resets at midnight UTC.`,
    });
    return null;
  }

  const quotaCheck = usageLimiter.checkQuota({
    key,
    tier,
    kind,
    persistedMessages,
    persistedAnalyses,
  });
  if (!quotaCheck.allowed) {
    const upgradeTier = nextUpgradeTier(planKey);
    res.status(quotaCheck.status).json({
      code: 'LIMIT_REACHED',
      kind,
      tier: planKey,
      current: kind === 'analysis' ? persistedAnalyses : persistedMessages,
      limit: kind === 'analysis' ? planCfg.monthlyAnalyses : planCfg.monthlyMessages,
      upgradeTier,
      reason: planCfg.upgradeCopy,
      error: quotaCheck.error,
    });
    return null;
  }

  return {
    key,
    tier,
    kind,
    endpoint: req.path,
    verifiedUser,
    usedMessages: persistedMessages,
    usedAnalyses: persistedAnalyses,
  };
}

function recordCompletedUsage(
  guard: AccessGuardContext,
  meta?: { endpoint?: string; provider?: 'gemini' | 'groq' | 'openrouter'; usedFallback?: boolean }
): void {
  usageLimiter.recordUsage(guard.key, guard.kind);
  aiGateway.telemetry.incrementUserDailyCount(guard.key);
  analyticsTracker.recordSuccess({
    endpoint: meta?.endpoint || guard.endpoint || '/api/ai',
    tier: guard.tier,
    kind: guard.kind,
    provider: meta?.provider || 'openrouter',
    usedFallback: meta?.usedFallback,
  });
  if (guard.verifiedUser) {
    void incrementFirestoreUsage(guard.verifiedUser, guard.kind);
  }
}

function getProviderConfig(): ProviderConfig {
  return {
    geminiKey: process.env.GEMINI_API_KEY,
    groqKey: process.env.GROQ_API_KEY,
    openrouterKey: process.env.OPENROUTER_API_KEY,
    hfToken: process.env.HF_TOKEN,
    appUrl: process.env.APP_URL,
  };
}

function getGeminiClient(apiKey: string): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function buildOpenAiMessages(
  history: ChatTurn[],
  userMessage: string,
  systemInstruction = BRIVS_SYSTEM_INSTRUCTION
): OpenAiMessage[] {
  const messages: OpenAiMessage[] = [
    { role: 'system', content: systemInstruction },
  ];
  for (const item of history) {
    if (!item || typeof item.content !== 'string' || !item.content.trim()) continue;
    messages.push({
      role: item.role === 'assistant' ? 'assistant' : 'user',
      content: item.content.slice(0, 12000),
    });
  }
  messages.push({ role: 'user', content: userMessage.slice(0, 12000) });
  return messages;
}

async function runTextWithFallback(params: {
  geminiRun: (ai: GoogleGenAI) => Promise<string>;
  fallbackMessages: OpenAiMessage[];
  jsonMode?: boolean;
  visionImage?: { mimeType: string; base64Data: string };
}): Promise<string> {
  const config = getProviderConfig();
  const providers = getAvailableProviders(config);
  if (providers.length === 0) {
    throw new Error('No AI provider key is configured.');
  }

  let lastErr: unknown;

  for (const provider of providers) {
    try {
      if (provider === 'gemini' && config.geminiKey) {
        const ai = getGeminiClient(config.geminiKey);
        return await params.geminiRun(ai);
      }
      if (provider === 'groq' && config.groqKey) {
        const model = params.visionImage ? GROQ_VISION_MODEL : GROQ_TEXT_MODEL;
        return await callOpenAiCompatibleText({
          provider: 'groq',
          apiKey: config.groqKey,
          appUrl: config.appUrl,
          model,
          messages: params.fallbackMessages,
          jsonMode: params.jsonMode,
        });
      }
      if (provider === 'openrouter' && config.openrouterKey) {
        return await callOpenAiCompatibleText({
          provider: 'openrouter',
          apiKey: config.openrouterKey,
          appUrl: config.appUrl,
          model: params.visionImage ? OPENROUTER_FREE_VISION_MODEL : OPENROUTER_FREE_MODEL,
          messages: params.fallbackMessages,
          jsonMode: false,
          isVision: Boolean(params.visionImage),
        });
      }
    } catch (err) {
      lastErr = err;
      if (provider === 'gemini' && !shouldFallbackFromGemini(err)) {
        throw err;
      }
    }
  }

  throw lastErr ?? new Error('Unable to complete the AI request.');
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(securityHeadersMiddleware(isProduction));
  app.use(corsAllowlistMiddleware());
  app.use(lightweightGzipMiddleware());

  // Versioned API alias so future mobile/web clients can target /api/v1/* cleanly
  app.use((req: Request, _res: Response, next: NextFunction) => {
    if (req.url.startsWith('/api/v1/')) {
      req.url = `/api/${req.url.slice(8)}`;
    }
    next();
  });

  // Stripe webhook MUST receive raw bytes before express.json() for HMAC signature verification
  app.post('/api/webhooks/stripe', express.raw({ type: 'application/json', limit: '256kb' }), async (req: Request, res: Response) => {
    const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from('');
    const sigCheck = verifyStripeWebhookSignature({
      rawBody,
      signatureHeader: typeof req.headers['stripe-signature'] === 'string' ? req.headers['stripe-signature'] : undefined,
      webhookSecret: process.env.STRIPE_WEBHOOK_SECRET,
    });
    if (!sigCheck.valid) {
      stripeStore.recordWebhookFailure(sigCheck.reason || 'Invalid signature');
      res.status(400).json({ error: sigCheck.reason || 'Invalid webhook signature.' });
      return;
    }

    let event: StripeWebhookEvent;
    try {
      event = JSON.parse(rawBody.toString('utf8')) as StripeWebhookEvent;
    } catch {
      stripeStore.recordWebhookFailure('Malformed JSON payload');
      res.status(400).json({ error: 'Malformed webhook payload.' });
      return;
    }
    if (!event?.id || !event?.type) {
      res.status(400).json({ error: 'Missing event id or type.' });
      return;
    }
    if (!stripeStore.markEventProcessed(event.id)) {
      res.json({ received: true, duplicate: true });
      return;
    }

    try {
      const obj = event.data?.object || {};
      const metadata = (obj.metadata as Record<string, string> | undefined) || {};
      const uid = metadata.uid || (typeof obj.client_reference_id === 'string' ? obj.client_reference_id : '');
      const customerId = typeof obj.customer === 'string' ? obj.customer : '';
      const customerDetails = obj.customer_details as { email?: string } | undefined;
      const email =
        (typeof obj.customer_email === 'string' ? obj.customer_email : '') ||
        (typeof customerDetails?.email === 'string' ? customerDetails.email : '') ||
        (typeof obj.receipt_email === 'string' ? obj.receipt_email : '');
      const planRaw = metadata.plan;
      const plan = planRaw === 'Standard' || planRaw === 'Pro' || planRaw === 'Ultimate' ? planRaw : undefined;

      if (event.type === 'checkout.session.completed' && (uid || email)) {
        const resolvedUid = uid || stripeStore.getSubscriptionByEmail(email)?.uid || `email:${email.toLowerCase()}`;
        stripeStore.upsertSubscription({
          uid: resolvedUid,
          email: email || stripeStore.getSubscriptionByUid(resolvedUid)?.email || '',
          stripeCustomerId: customerId || undefined,
          stripeSubscriptionId: typeof obj.subscription === 'string' ? obj.subscription : undefined,
          plan: plan || 'Standard',
          status: 'active',
          updatedAt: new Date().toISOString(),
        });
      } else if (event.type === 'customer.subscription.updated' || event.type === 'customer.subscription.deleted') {
        const existing =
          (uid ? stripeStore.getSubscriptionByUid(uid) : undefined) ||
          (customerId ? stripeStore.getSubscriptionByCustomer(customerId) : undefined);
        const items = obj.items as { data?: Array<{ price?: { id?: string } }> } | undefined;
        const mappedPlan = plan || mapStripePriceToPlan(items?.data?.[0]?.price?.id) || existing?.plan || 'Free';
        const subStatus = String(obj.status || (event.type === 'customer.subscription.deleted' ? 'canceled' : 'active'));
        const normalizedStatus =
          subStatus === 'active' || subStatus === 'trialing'
            ? 'active'
            : subStatus === 'past_due'
            ? 'past_due'
            : subStatus === 'unpaid'
            ? 'unpaid'
            : 'canceled';
        if (existing || uid) {
          stripeStore.upsertSubscription({
            uid: existing?.uid || uid,
            email: existing?.email || email,
            stripeCustomerId: customerId || existing?.stripeCustomerId,
            stripeSubscriptionId: typeof obj.id === 'string' ? obj.id : existing?.stripeSubscriptionId,
            plan: event.type === 'customer.subscription.deleted' ? 'Free' : mappedPlan,
            status: normalizedStatus,
            updatedAt: new Date().toISOString(),
          });
        }
      } else if (event.type === 'invoice.payment_succeeded') {
        const existing = customerId ? stripeStore.getSubscriptionByCustomer(customerId) : undefined;
        const recipient = email || existing?.email || '';
        const amountUsd = typeof obj.amount_paid === 'number' ? obj.amount_paid / 100 : 0;
        if (recipient) {
          const mail = buildReceiptEmail({
            plan: existing?.plan || plan || 'BRIVS AI',
            amountUsd,
            invoiceRef: typeof obj.number === 'string' ? obj.number : event.id,
            appUrl: getAppBaseUrl(),
          });
          await sendResendEmail({
            to: recipient,
            subject: mail.subject,
            text: mail.text,
            category: 'transactional',
            appBaseUrl: getAppBaseUrl(),
          });
        }
      } else if (event.type === 'invoice.payment_failed') {
        const existing = customerId ? stripeStore.getSubscriptionByCustomer(customerId) : undefined;
        const recipient = email || existing?.email || '';
        if (existing) {
          stripeStore.upsertSubscription({ ...existing, status: 'past_due', updatedAt: new Date().toISOString() });
        }
        if (recipient) {
          const mail = buildPaymentFailedEmail({
            plan: existing?.plan || plan || 'BRIVS AI',
            appUrl: getAppBaseUrl(),
          });
          await sendResendEmail({
            to: recipient,
            subject: mail.subject,
            text: mail.text,
            category: 'transactional',
            appBaseUrl: getAppBaseUrl(),
          });
        }
      } else if (event.type === 'charge.refunded' || event.type === 'charge.dispute.created') {
        stripeStore.recordWebhookFailure(`Billing alert: ${event.type}`, event.id, event.type);
        await sendResendEmail({
          to: ADMIN_EMAIL,
          subject: `[BRIVS AI Alert] ${event.type}`,
          text: `Event ${event.id} (${event.type}) occurred for customer ${customerId || 'unknown'}. Review in your Stripe dashboard.`,
          category: 'transactional',
          appBaseUrl: getAppBaseUrl(),
        });
      }

      res.json({ received: true });
    } catch (err) {
      stripeStore.recordWebhookFailure(err instanceof Error ? err.message : 'Handler error', event.id, event.type);
      res.status(500).json({ error: 'Webhook processing error.' });
    }
  });

  // Route-scoped JSON body limits (10mb only for multimodal uploads, 256kb everywhere else)
  const largeJsonParser = express.json({ limit: '10mb' });
  const defaultJsonParser = express.json({ limit: '256kb' });
  const LARGE_BODY_PATHS = new Set([
    '/api/ai/chat',
    '/api/ai/analyze-file',
    '/api/ai/analyze-chart-image',
    '/api/ai/analyze-screen',
    '/api/ai/screen-followup',
  ]);
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (LARGE_BODY_PATHS.has(req.path)) {
      largeJsonParser(req, res, next);
      return;
    }
    defaultJsonParser(req, res, next);
  });

  const emailRetryTimer = setInterval(() => {
    void processEmailRetryQueue();
  }, 60_000);
  emailRetryTimer.unref();

  app.get('/api/health/live', (_req: Request, res: Response) => {
    res.json({ ok: true, status: 'alive', uptimeSec: Math.round(process.uptime()) });
  });

  app.get('/api/health/ready', async (_req: Request, res: Response) => {
    const config = getProviderConfig();
    const hasAnyAi = Boolean(config.geminiKey?.trim() || config.groqKey?.trim() || config.openrouterKey?.trim());
    const mem = process.memoryUsage();
    const lagMs = await measureEventLoopLagMs();
    const ready = lagMs < 1000;
    res.status(ready ? 200 : 503).json({
      ok: ready,
      status: ready ? 'ready' : 'degraded',
      uptimeSec: Math.round(process.uptime()),
      aiConfigured: hasAnyAi,
      stripe: getStripeConfigStatus(),
      emailQueue: getEmailQueueStats(),
      runtime: {
        rssMb: Math.round(mem.rss / 1024 / 1024),
        heapUsedMb: Math.round(mem.heapUsed / 1024 / 1024),
        eventLoopLagMs: lagMs,
      },
      queues: {
        ai: aiSemaphore.stats(),
        market: marketSemaphore.stats(),
      },
    });
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    const config = getProviderConfig();
    const models = getGatewayModels();
    res.json({
      ok: true,
      service: 'BRIVS AI',
      uptimeSec: Math.round(process.uptime()),
      providers: {
        gemini: Boolean(config.geminiKey?.trim()),
        groq: Boolean(config.groqKey?.trim()),
        openrouter: Boolean(config.openrouterKey?.trim()),
        hf: Boolean(config.hfToken?.trim()),
      },
      models: {
        free: models.free,
        standard: models.standard,
        pro: models.pro,
        ultimate: models.ultimate,
      },
      circuitBreaker: aiGateway.circuit.snapshot(),
      cache: aiGateway.cache.stats(),
      billingAlerts: {
        webhookConfigured: Boolean(process.env.PAYMENT_ALERT_WEBHOOK_URL?.trim()),
        emailConfigured: Boolean(process.env.RESEND_API_KEY?.trim()),
        fromAddress: getResendFromAddress(),
      },
      stripe: getStripeConfigStatus(),
      capabilities: {
        imageGraphic: Boolean(
          config.geminiKey?.trim() || config.groqKey?.trim() || config.openrouterKey?.trim()
        ),
        imagePhoto: Boolean(config.hfToken?.trim() || config.openrouterKey?.trim()),
        vision: Boolean(
          config.geminiKey?.trim() || config.groqKey?.trim() || config.openrouterKey?.trim()
        ),
      },
    });
  });

  // Hosted Stripe Checkout & Customer Portal (safe no-op status when Stripe keys are unset)
  app.get('/api/billing/stripe/status', (_req: Request, res: Response) => {
    res.json(getStripeConfigStatus());
  });

  app.post('/api/billing/stripe/checkout', async (req: Request, res: Response) => {
    try {
      const verified = await verifyFirebaseBearerToken(req.headers.authorization);
      if (!verified || !verified.emailVerified) {
        res.status(401).json({ error: 'Please sign in with Google to upgrade.' });
        return;
      }
      const burst = usageLimiter.checkAndConsumeBurst(`stripe-checkout:${verified.uid}`, 5);
      if (!burst.allowed) {
        res.status(burst.status).json({ error: burst.error });
        return;
      }
      const rawPlan = String(req.body?.plan || '');
      if (rawPlan !== 'Standard' && rawPlan !== 'Pro' && rawPlan !== 'Ultimate') {
        res.status(400).json({ error: 'Select a valid paid plan (Standard, Pro, or Ultimate).' });
        return;
      }
      const baseUrl = getAppBaseUrl() || `${req.protocol}://${req.get('host')}`;
      const session = await createStripeCheckoutSession({
        uid: verified.uid,
        email: verified.email,
        plan: rawPlan,
        baseUrl,
      });
      res.json({ ok: true, url: session.url, sessionId: session.sessionId });
    } catch (err) {
      res.status(503).json({ error: err instanceof Error ? err.message : 'Unable to start checkout.' });
    }
  });

  app.post('/api/billing/stripe/portal', async (req: Request, res: Response) => {
    try {
      const verified = await verifyFirebaseBearerToken(req.headers.authorization);
      if (!verified || !verified.emailVerified) {
        res.status(401).json({ error: 'Please sign in with Google first.' });
        return;
      }
      const sub = await resolveStripeSubForUser(verified);
      if (!sub?.stripeCustomerId) {
        res.status(404).json({ error: 'No active card subscription found for this account.' });
        return;
      }
      const baseUrl = getAppBaseUrl() || `${req.protocol}://${req.get('host')}`;
      const portal = await createStripePortalSession({ customerId: sub.stripeCustomerId, baseUrl });
      res.json({ ok: true, url: portal.url });
    } catch (err) {
      res.status(503).json({ error: err instanceof Error ? err.message : 'Unable to open billing portal.' });
    }
  });

  // Current user plan, limits, renewal date, and remaining monthly quota
  app.get('/api/billing/me', async (req: Request, res: Response) => {
    let tier: EffectiveTier = 'Guest';
    let messagesUsed = 0;
    let analysesUsed = 0;
    let renewalDate: string | null = null;
    let isOwnerAdmin = false;
    if (req.headers.authorization) {
      try {
        const verified = await verifyFirebaseBearerToken(req.headers.authorization);
        if (verified) {
          const resolved = await resolveVerifiedUserTier(verified);
          tier = resolved.tier;
          messagesUsed = resolved.messagesUsed;
          analysesUsed = resolved.analysesUsed;
          renewalDate = resolved.renewalDate ?? null;
          isOwnerAdmin = verified.emailVerified && securityLog.isOwnerAdmin(verified.email);
        }
      } catch {
        tier = 'Guest';
      }
    }
    const planKey = normalizePlanKey(tier);
    const cfg = getPlanConfig(planKey);
    res.json({
      tier: planKey,
      isAdmin: planKey === 'Admin',
      isOwnerAdmin,
      billingCycle: cfg.billingCycle ?? 'monthly',
      renewalDate,
      messagesUsed,
      monthlyMessages: cfg.monthlyMessages,
      analysesUsed,
      monthlyAnalyses: cfg.monthlyAnalyses,
      analysesRemaining: planKey === 'Admin' ? null : Math.max(0, cfg.monthlyAnalyses - analysesUsed),
      dailyAiCap: cfg.dailyAiCap,
      allowedTools: cfg.allowedTools,
      upgradeTier: nextUpgradeTier(planKey),
      upgradeCopy: cfg.upgradeCopy,
    });
  });

  // Security: record sign-in attempts (rate-limited per IP, sanitized)
  app.post('/api/security/login-attempt', async (req: Request, res: Response) => {
    const ipKey = `sec:${req.ip || 'unknown'}`;
    const check = publicIpLimiter.check(ipKey, 30, 60_000);
    if (!check.allowed) {
      securityLog.recordAttempt({
        email: typeof req.body?.email === 'string' ? req.body.email : 'rate-limited',
        method: 'google',
        outcome: 'blocked',
        reason: 'Too many login-attempt events from IP',
        ip: req.ip,
        userAgent: req.get('user-agent'),
      });
      res.status(429).json({ ok: false, error: 'Too many security events.' });
      return;
    }
    const rawOutcome = String(req.body?.outcome || '').trim();
    const allowedOutcomes = new Set<LoginAttemptOutcome>([
      'success',
      'failed',
      'blocked',
      'cancelled',
      'unauthorized_admin',
    ]);
    if (!allowedOutcomes.has(rawOutcome as LoginAttemptOutcome)) {
      res.status(400).json({ ok: false, error: 'Invalid outcome.' });
      return;
    }
    const rawMethod = String(req.body?.method || 'google');
    const method: 'google' | 'admin_gate' | 'session' =
      rawMethod === 'admin_gate' || rawMethod === 'session' ? rawMethod : 'google';
    let email = typeof req.body?.email === 'string' ? req.body.email : '';
    if (req.headers.authorization) {
      try {
        const verified = await verifyFirebaseBearerToken(req.headers.authorization);
        if (verified?.email) email = verified.email;
      } catch {
        // Keep sanitized submitted email for failed session attempts
      }
    }
    const record = securityLog.recordAttempt({
      email,
      method,
      outcome: rawOutcome as LoginAttemptOutcome,
      reason: typeof req.body?.reason === 'string' ? req.body.reason : undefined,
      ip: req.ip,
      userAgent: req.get('user-agent'),
    });
    res.json({ ok: true, id: record.id });
  });

  // Email preferences & Resend lifecycle endpoints (safe no-op when RESEND_API_KEY is unset)
  app.get('/api/email/preferences', async (req: Request, res: Response) => {
    try {
      const verified = await verifyFirebaseBearerToken(req.headers.authorization);
      if (!verified || !verified.emailVerified) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      res.json({
        ok: true,
        emailConfigured: Boolean(process.env.RESEND_API_KEY?.trim()),
        preferences: getEmailPreferences(verified.email),
      });
    } catch {
      res.status(401).json({ error: 'Invalid or expired session.' });
    }
  });

  app.post('/api/email/preferences', async (req: Request, res: Response) => {
    try {
      const verified = await verifyFirebaseBearerToken(req.headers.authorization);
      if (!verified || !verified.emailVerified) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const { dailyBriefOptIn, watchlistAlertsOptIn, marketingOptIn, unsubscribedAll } = req.body as {
        dailyBriefOptIn?: boolean;
        watchlistAlertsOptIn?: boolean;
        marketingOptIn?: boolean;
        unsubscribedAll?: boolean;
      };
      const updated = updateEmailPreferences(verified.email, {
        ...(typeof dailyBriefOptIn === 'boolean' ? { dailyBriefOptIn } : {}),
        ...(typeof watchlistAlertsOptIn === 'boolean' ? { watchlistAlertsOptIn } : {}),
        ...(typeof marketingOptIn === 'boolean' ? { marketingOptIn } : {}),
        ...(typeof unsubscribedAll === 'boolean' ? { unsubscribedAll } : {}),
      });
      res.json({ ok: true, preferences: updated });
    } catch {
      res.status(401).json({ error: 'Invalid or expired session.' });
    }
  });

  app.post('/api/email/welcome', async (req: Request, res: Response) => {
    try {
      const verified = await verifyFirebaseBearerToken(req.headers.authorization);
      if (!verified || !verified.emailVerified) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const prefs = getEmailPreferences(verified.email);
      if (prefs.welcomeSent) {
        res.json({ ok: true, sent: false, skipped: 'Already sent' });
        return;
      }
      const displayName = typeof req.body?.displayName === 'string' ? req.body.displayName.slice(0, 80) : '';
      const baseUrl = getAppBaseUrl();
      const mail = buildWelcomeEmail(displayName, baseUrl);
      const result = await sendResendEmail({
        to: verified.email,
        subject: mail.subject,
        text: mail.text,
        category: 'welcome',
        appBaseUrl: baseUrl,
      });
      if (result.sent) {
        updateEmailPreferences(verified.email, { welcomeSent: true });
      }
      res.json({ ok: true, ...result });
    } catch {
      res.status(401).json({ error: 'Invalid or expired session.' });
    }
  });

  app.post('/api/email/send-brief', async (req: Request, res: Response) => {
    try {
      const verified = await verifyFirebaseBearerToken(req.headers.authorization);
      if (!verified || !verified.emailVerified) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const rows = Array.isArray(req.body?.rows)
        ? (req.body.rows as Array<{ symbol: string; price: number | null; dayChangePct: number | null; rsi14: number | null }>).slice(0, 8)
        : [];
      const baseUrl = getAppBaseUrl();
      const mail = buildWatchlistBriefEmail(rows, baseUrl);
      const result = await sendResendEmail({
        to: verified.email,
        subject: mail.subject,
        text: mail.text,
        category: 'brief',
        appBaseUrl: baseUrl,
      });
      res.json({ ok: true, ...result });
    } catch {
      res.status(401).json({ error: 'Invalid or expired session.' });
    }
  });

  const handleUnsubscribe = (req: Request, res: Response) => {
    const ipLimit = publicIpLimiter.check(`unsub:${req.ip || 'unknown'}`, 20, 60_000);
    if (!ipLimit.allowed) {
      res.status(429).send('Too many requests. Please wait a minute.');
      return;
    }
    const token = String(req.query.token || req.body?.token || '').trim();
    const email = verifyUnsubscribeToken(token);
    if (!email) {
      res.status(400).send('Invalid or expired unsubscribe link.');
      return;
    }
    updateEmailPreferences(email, { unsubscribedAll: true });
    res.status(200).send('You have been unsubscribed from BRIVS AI brief and marketing emails.');
  };
  app.get('/api/email/unsubscribe', handleUnsubscribe);
  app.post('/api/email/unsubscribe', handleUnsubscribe);

  // Verified Admin-Only Live Analytics, Runtime Health & Stripe Telemetry
  app.get('/api/admin/analytics', async (req: Request, res: Response) => {
    try {
      const verifiedUser = await verifyFirebaseBearerToken(req.headers.authorization);
      if (!verifiedUser || !verifiedUser.emailVerified) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      if (!verifiedUser.email || !isAuthorizedAdminEmail(verifiedUser.email)) {
        securityLog.recordAttempt({
          email: verifiedUser.email,
          method: 'admin_gate',
          outcome: 'unauthorized_admin',
          reason: 'Requested /api/admin/analytics without team admin access',
          ip: req.ip,
          userAgent: req.get('user-agent'),
        });
        res.status(403).json({ error: 'Authorized team admin access required.' });
        return;
      }
      const config = getProviderConfig();
      const models = getGatewayModels();
      const mem = process.memoryUsage();
      const lagMs = await measureEventLoopLagMs();
      res.json({
        ok: true,
        analytics: analyticsTracker.snapshot(),
        gateway: aiGateway.telemetry.snapshot(),
        cache: aiGateway.cache.stats(),
        circuitBreaker: aiGateway.circuit.snapshot(),
        runtime: {
          rssMb: Math.round(mem.rss / 1024 / 1024),
          heapUsedMb: Math.round(mem.heapUsed / 1024 / 1024),
          eventLoopLagMs: lagMs,
          aiQueue: aiSemaphore.stats(),
          marketQueue: marketSemaphore.stats(),
        },
        emailQueue: getEmailQueueStats(),
        stripe: {
          ...getStripeConfigStatus(),
          ...stripeStore.getSummary(),
        },
        trackRecord: trackRecord.summary(),
        providers: {
          gemini: Boolean(config.geminiKey?.trim()),
          groq: Boolean(config.groqKey?.trim()),
          openrouter: Boolean(config.openrouterKey?.trim()),
          hf: Boolean(config.hfToken?.trim()),
        },
        models: {
          gemini: `${models.free} / ${models.pro} / ${models.ultimate}`,
          groq: models.groqText,
          openrouter: models.openrouterText,
        },
        billingAlerts: {
          webhookConfigured: Boolean(process.env.PAYMENT_ALERT_WEBHOOK_URL?.trim()),
          emailConfigured: Boolean(process.env.RESEND_API_KEY?.trim()),
        },
      });
    } catch {
      res.status(401).json({ error: 'Invalid or expired session.' });
    }
  });

  // Protected Team Admin: login attempts log + team admin allowlist
  app.get('/api/admin/security', async (req: Request, res: Response) => {
    try {
      const verifiedUser = await verifyFirebaseBearerToken(req.headers.authorization);
      if (!verifiedUser || !verifiedUser.emailVerified || !isAuthorizedAdminEmail(verifiedUser.email)) {
        res.status(403).json({ error: 'Authorized team admin access required.' });
        return;
      }
      res.json({
        ok: true,
        isOwnerAdmin: securityLog.isOwnerAdmin(verifiedUser.email),
        summary: securityLog.getSummary(),
        attempts: securityLog.listAttempts(120),
        teamAdmins: securityLog.listTeamAdmins(),
      });
    } catch {
      res.status(401).json({ error: 'Invalid or expired session.' });
    }
  });

  app.post('/api/admin/security/clear-non-success', async (req: Request, res: Response) => {
    try {
      const verifiedUser = await verifyFirebaseBearerToken(req.headers.authorization);
      if (!verifiedUser || !verifiedUser.emailVerified || !securityLog.isOwnerAdmin(verifiedUser.email)) {
        res.status(403).json({ error: 'Owner admin access required.' });
        return;
      }
      const cleared = securityLog.clearNonSuccess();
      res.json({ ok: true, cleared, summary: securityLog.getSummary(), attempts: securityLog.listAttempts(120) });
    } catch {
      res.status(401).json({ error: 'Invalid or expired session.' });
    }
  });

  app.post('/api/admin/team-admins', async (req: Request, res: Response) => {
    try {
      const verifiedUser = await verifyFirebaseBearerToken(req.headers.authorization);
      if (!verifiedUser || !verifiedUser.emailVerified || !securityLog.isOwnerAdmin(verifiedUser.email)) {
        res.status(403).json({ error: 'Only the Owner Admin can add team admins.' });
        return;
      }
      const result = securityLog.addTeamAdmin(String(req.body?.email || ''), verifiedUser.email);
      if (!result.ok) {
        res.status(400).json({ ok: false, error: result.error });
        return;
      }
      res.json({ ok: true, entry: result.entry, teamAdmins: securityLog.listTeamAdmins() });
    } catch {
      res.status(401).json({ error: 'Invalid or expired session.' });
    }
  });

  app.delete('/api/admin/team-admins', async (req: Request, res: Response) => {
    try {
      const verifiedUser = await verifyFirebaseBearerToken(req.headers.authorization);
      if (!verifiedUser || !verifiedUser.emailVerified || !securityLog.isOwnerAdmin(verifiedUser.email)) {
        res.status(403).json({ error: 'Only the Owner Admin can remove team admins.' });
        return;
      }
      const targetEmail = String(req.body?.email || req.query.email || '');
      const result = securityLog.removeTeamAdmin(targetEmail);
      if (!result.ok) {
        res.status(400).json({ ok: false, error: result.error });
        return;
      }
      res.json({ ok: true, teamAdmins: securityLog.listTeamAdmins() });
    } catch {
      res.status(401).json({ error: 'Invalid or expired session.' });
    }
  });

  app.get('/api/admin/reconcile', async (req: Request, res: Response) => {
    try {
      const verifiedUser = await verifyFirebaseBearerToken(req.headers.authorization);
      if (!verifiedUser || !verifiedUser.emailVerified || !isAuthorizedAdminEmail(verifiedUser.email)) {
        res.status(403).json({ error: 'Authorized team admin access required.' });
        return;
      }
      const status = getStripeConfigStatus();
      if (!status.configured) {
        res.json({ ok: true, configured: false, mismatches: [], note: 'Stripe is not configured yet.' });
        return;
      }
      const stripeSubs = await fetchStripeActiveSubscriptions();
      const dbUsers = stripeStore.listAll().map((s) => ({
        uid: s.uid,
        email: s.email,
        plan: s.plan,
        subscriptionStatus: s.status,
      }));
      const mismatches = reconcileSubscriptions({ dbUsers, stripeSubs });
      res.json({ ok: true, configured: true, checkedStripeCount: stripeSubs.length, mismatches });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Reconciliation failed.' });
    }
  });

  // Automated Creator Notification for Venmo @Brivs44 upgrades
  app.post('/api/billing/notify-venmo', async (req: Request, res: Response) => {
    try {
      const verifiedUser = await verifyFirebaseBearerToken(req.headers.authorization);
      if (!verifiedUser || !verifiedUser.emailVerified) {
        res.status(401).json({ error: 'Please sign in with Google to notify billing.' });
        return;
      }

      const burst = usageLimiter.checkAndConsumeBurst(`notify:${verifiedUser.uid}`, 4);
      if (!burst.allowed) {
        res.status(burst.status).json({ error: burst.error });
        return;
      }

      const { requestId, plan, amountUsd, venmoHandle, referenceCode, provisionalActive } = req.body as {
        requestId?: string;
        plan?: string;
        amountUsd?: number;
        venmoHandle?: string;
        referenceCode?: string;
        provisionalActive?: boolean;
      };

      if (
        typeof plan !== 'string' ||
        !['Standard', 'Starter', 'Pro', 'Ultimate'].includes(plan) ||
        typeof venmoHandle !== 'string' ||
        venmoHandle.trim().length < 2 ||
        typeof referenceCode !== 'string' ||
        referenceCode.trim().length < 4
      ) {
        res.status(400).json({ error: 'Invalid payment notification payload.' });
        return;
      }

      const safeHandle = venmoHandle.trim().slice(0, 64);
      const safeRef = referenceCode.trim().slice(0, 32);
      const safeReqId = typeof requestId === 'string' ? requestId.trim().slice(0, 128) : 'pending';
      const safeAmount = typeof amountUsd === 'number' && Number.isFinite(amountUsd) ? amountUsd.toFixed(2) : '0.00';
      const adminUrl = `${(process.env.APP_URL || '').replace(/\/+$/, '')}/?view=plans`;

      const summaryLine =
        `New Venmo Payment ($${safeAmount} · ${plan}) from ${verifiedUser.email} (${safeHandle}) · Ref: ${safeRef}` +
        (provisionalActive ? ' · 24h Instant Pass Activated' : '');

      const notifiedChannels: string[] = [];

      const rawWebhook = process.env.PAYMENT_ALERT_WEBHOOK_URL?.trim();
      if (rawWebhook) {
        try {
          if (isSafeOutboundHttpsUrl(rawWebhook)) {
            const whRes = await fetch(rawWebhook, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                text: summaryLine,
                content: `${summaryLine}\nReview & approve: ${adminUrl || 'Open Plans & Usage'}`,
                event: 'brivs.venmo_payment_submitted',
                requestId: safeReqId,
                buyerEmail: verifiedUser.email,
                plan,
                amountUsd: Number(safeAmount),
                venmoHandle: safeHandle,
                referenceCode: safeRef,
                provisionalActive: Boolean(provisionalActive),
              }),
              signal: AbortSignal.timeout(6000),
            });
            if (whRes.ok) {
              notifiedChannels.push('webhook');
            }
          }
        } catch {
          // Do not fail buyer experience if optional webhook temporarily errors
        }
      }

      const emailResult = await sendResendEmail({
        to: 'azelaicacid14@gmail.com',
        subject: `[BRIVS AI] Payment $${safeAmount} (${plan}) from ${safeHandle} · ${safeRef}`,
        text: `${summaryLine}\n\nRequest ID: ${safeReqId}\nApprove in Plans & Usage: ${adminUrl || 'Open BRIVS AI -> Plans & Usage'}`,
        category: 'transactional',
        appBaseUrl: process.env.APP_URL,
      });
      if (emailResult.sent) {
        notifiedChannels.push('email');
      }
      // Also send concise receipt confirmation to buyer when Resend is configured
      await sendResendEmail({
        to: verifiedUser.email,
        subject: `BRIVS AI receipt request · ${plan} ($${safeAmount})`,
        text: `We received your ${plan} request ($${safeAmount}, ref ${safeRef}).\n${provisionalActive ? 'Your 24h access pass is active now while payment confirms.' : 'We will activate your plan once payment clears.'}`,
        category: 'transactional',
        appBaseUrl: process.env.APP_URL,
      });

      res.json({ ok: true, notifiedChannels });
    } catch {
      res.status(500).json({ error: 'Unable to process payment notification.' });
    }
  });

  // 1. Conversational Chat (SSE Streaming with Gemini primary + Groq/OpenRouter free fallback)
  app.post('/api/ai/chat', async (req: Request, res: Response) => {
    const config = getProviderConfig();
    try {
      const guard = await authorizeAiRequest(req, res, 'message');
      if (!guard) return;

      const {
        messages,
        message,
        personalization,
        imageBase64,
        imageMimeType,
        attachmentBase64,
        attachmentMimeType,
        attachmentName,
        attachmentText,
        depth,
      } = req.body as {
        messages?: ChatTurn[];
        message?: string;
        personalization?: PersonalizationConfig;
        imageBase64?: string;
        imageMimeType?: string;
        attachmentBase64?: string;
        attachmentMimeType?: string;
        attachmentName?: string;
        attachmentText?: string;
        depth?: 'fast' | 'deep' | 'plan';
      };

      const trimmedMessage = typeof message === 'string' ? message.trim() : '';
      const safeAttachmentText =
        typeof attachmentText === 'string' && attachmentText.trim()
          ? attachmentText.trim().slice(0, 24000)
          : '';
      const safeAttachmentName =
        typeof attachmentName === 'string' ? attachmentName.trim().slice(0, 120) : '';
      if (!trimmedMessage && !safeAttachmentText && !attachmentBase64 && !imageBase64) {
        res.status(400).json({ error: 'Please enter a message or attach a file.' });
        return;
      }

      const effectiveMessage = safeAttachmentText
        ? `${trimmedMessage || 'Summarize and analyze this attached file clearly.'}\n\n--- Attached file${safeAttachmentName ? `: ${safeAttachmentName}` : ''} ---\n${safeAttachmentText}`
        : trimmedMessage || 'Analyze this attachment clearly and helpfully.';

      const rawMediaBase64 =
        typeof attachmentBase64 === 'string' && attachmentBase64.trim()
          ? attachmentBase64.trim()
          : typeof imageBase64 === 'string' && imageBase64.trim()
          ? imageBase64.trim()
          : '';
      const rawMediaMime = (
        typeof attachmentMimeType === 'string' && attachmentMimeType.trim()
          ? attachmentMimeType.trim()
          : typeof imageMimeType === 'string' && imageMimeType.trim()
          ? imageMimeType.trim()
          : ''
      ).toLowerCase();

      const hasImage = Boolean(rawMediaBase64 && rawMediaMime.startsWith('image/'));
      const hasAudio = Boolean(rawMediaBase64 && rawMediaMime.startsWith('audio/'));
      const hasVideo = Boolean(rawMediaBase64 && rawMediaMime.startsWith('video/'));
      const hasPdf = Boolean(rawMediaBase64 && rawMediaMime === 'application/pdf');
      const hasBinaryMedia = hasImage || hasAudio || hasVideo || hasPdf;

      const depthGuide =
        depth === 'deep'
          ? '\n\nResponse Depth Mode (Deep Analysis): Provide an exhaustive, multi-angle expert breakdown with concrete examples, trade-offs, numbers/frameworks where helpful, edge cases, and clear next actions.'
          : depth === 'plan'
          ? '\n\nResponse Depth Mode (Action Plan): Structure your reply as an immediate, ordered execution checklist with milestones, owner tips, and measurable checkpoints.'
          : '';

      const systemInstruction =
        buildPersonalizedSystemInstruction(BRIVS_SYSTEM_INSTRUCTION, personalization) + depthGuide;

      const providers = getAvailableProviders(config);
      if (providers.length === 0) {
        const { status, message: errMsg } = formatProviderError(
          new Error('No AI key configured.'),
          config
        );
        res.status(status).json({ error: errMsg });
        return;
      }

      const history = Array.isArray(messages) ? messages.slice(-10) : [];
      let headersOpened = false;
      const openSseHeaders = () => {
        if (!headersOpened) {
          res.setHeader('Content-Type', 'text/event-stream');
          res.setHeader('Cache-Control', 'no-cache, no-transform');
          res.setHeader('Connection', 'keep-alive');
          res.setHeader('X-Accel-Buffering', 'no');
          res.flushHeaders?.();
          headersOpened = true;
        }
      };

      const buildChatOpenAiMessages = (): OpenAiMessage[] => {
        if (!hasImage || !rawMediaBase64 || !rawMediaMime) {
          return buildOpenAiMessages(history, effectiveMessage, systemInstruction);
        }
        const base = buildOpenAiMessages(history, effectiveMessage, systemInstruction);
        base.pop();
        base.push({
          role: 'user',
          content: [
            { type: 'text', text: effectiveMessage.slice(0, 28000) },
            { type: 'image_url', image_url: { url: `data:${rawMediaMime};base64,${rawMediaBase64}` } },
          ],
        });
        return base;
      };

      let lastErr: unknown;
      let completed = false;
      let activeProvider: 'gemini' | 'groq' | 'openrouter' = 'openrouter';
      let usedFallback = false;

      for (const provider of providers) {
        let wroteDelta = false;
        try {
          if (provider === 'gemini' && config.geminiKey) {
            const ai = getGeminiClient(config.geminiKey);
            type GeminiUserPart =
              | { type: 'text'; text: string }
              | { type: 'image'; mime_type: string; data: string }
              | { type: 'audio'; mime_type: string; data: string }
              | { type: 'video'; mime_type: string; data: string }
              | { type: 'document'; mime_type: string; data: string };

            const inputBlocks: Array<
              | { type: 'user_input'; content: GeminiUserPart[] }
              | { type: 'model_output'; content: Array<{ type: 'text'; text: string }> }
            > = [];

            for (const item of history) {
              if (!item || typeof item.content !== 'string' || !item.content.trim()) continue;
              if (item.role === 'assistant') {
                inputBlocks.push({
                  type: 'model_output',
                  content: [{ type: 'text', text: item.content.slice(0, 12000) }],
                });
              } else {
                inputBlocks.push({
                  type: 'user_input',
                  content: [{ type: 'text', text: item.content.slice(0, 12000) }],
                });
              }
            }

            const currentUserContent: GeminiUserPart[] = [
              { type: 'text', text: effectiveMessage.slice(0, 28000) },
            ];
            if (hasBinaryMedia && rawMediaBase64 && rawMediaMime) {
              if (hasImage) {
                currentUserContent.push({ type: 'image', mime_type: rawMediaMime, data: rawMediaBase64 });
              } else if (hasAudio) {
                currentUserContent.push({ type: 'audio', mime_type: rawMediaMime, data: rawMediaBase64 });
              } else if (hasVideo) {
                currentUserContent.push({ type: 'video', mime_type: rawMediaMime, data: rawMediaBase64 });
              } else if (hasPdf) {
                currentUserContent.push({ type: 'document', mime_type: 'application/pdf', data: rawMediaBase64 });
              }
            }

            inputBlocks.push({
              type: 'user_input',
              content: currentUserContent,
            });

            const gatewayModels = getGatewayModels();
            const planKey = normalizePlanKey(guard.tier);
            const selectedChatModel =
              !depth || depth === 'fast'
                ? gatewayModels.free
                : pickModelForTier(planKey, gatewayModels);
            const candidateModels = Array.from(
              new Set([selectedChatModel, gatewayModels.fallbackGemini, gatewayModels.free].filter(Boolean))
            );
            const thinkingLevel = resolveGeminiThinkingLevel({
              tier: guard.tier,
              depth,
              task: 'chat',
            });

            let geminiStreamed = false;
            let lastGeminiErr: unknown;
            for (const candidateModel of candidateModels) {
              try {
                const stream = await ai.interactions.create({
                  model: candidateModel,
                  input: inputBlocks,
                  system_instruction: systemInstruction,
                  generation_config: {
                    thinking_level: thinkingLevel,
                  },
                  stream: true,
                  store: false,
                });

                for await (const event of stream) {
                  if (event.event_type === 'step.delta' && event.delta?.type === 'text' && event.delta.text) {
                    openSseHeaders();
                    wroteDelta = true;
                    geminiStreamed = true;
                    res.write(`data: ${JSON.stringify({ delta: event.delta.text })}\n\n`);
                  }
                }
                if (geminiStreamed) break;
              } catch (modelErr) {
                lastGeminiErr = modelErr;
                if (wroteDelta || !shouldFallbackFromGemini(modelErr)) {
                  throw modelErr;
                }
              }
            }
            if (!geminiStreamed) {
              throw lastGeminiErr ?? new Error('Gemini returned an empty stream.');
            }
            activeProvider = 'gemini';
            completed = true;
            break;
          }

          if (provider === 'groq' && config.groqKey) {
            await streamOpenAiCompatibleChat({
              provider: 'groq',
              apiKey: config.groqKey,
              appUrl: config.appUrl,
              model: hasImage ? GROQ_VISION_MODEL : GROQ_TEXT_MODEL,
              messages: buildChatOpenAiMessages(),
              onDelta: (delta) => {
                openSseHeaders();
                wroteDelta = true;
                res.write(`data: ${JSON.stringify({ delta })}\n\n`);
              },
            });
            activeProvider = 'groq';
            usedFallback = providers[0] !== 'groq';
            completed = true;
            break;
          }

          if (provider === 'openrouter' && config.openrouterKey) {
            await streamOpenAiCompatibleChat({
              provider: 'openrouter',
              apiKey: config.openrouterKey,
              appUrl: config.appUrl,
              model: hasImage ? OPENROUTER_FREE_VISION_MODEL : OPENROUTER_FREE_MODEL,
              messages: buildChatOpenAiMessages(),
              isVision: hasImage,
              onDelta: (delta) => {
                openSseHeaders();
                wroteDelta = true;
                res.write(`data: ${JSON.stringify({ delta })}\n\n`);
              },
            });
            activeProvider = 'openrouter';
            usedFallback = providers[0] !== 'openrouter';
            completed = true;
            break;
          }
        } catch (err) {
          lastErr = err;
          if (wroteDelta) {
            throw err;
          }
          if (provider === 'gemini' && !shouldFallbackFromGemini(err)) {
            throw err;
          }
        }
      }

      if (!completed) {
        throw lastErr ?? new Error('Unable to complete the AI request.');
      }

      recordCompletedUsage(guard, {
        endpoint: '/api/ai/chat',
        provider: activeProvider,
        usedFallback,
      });
      openSseHeaders();
      res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
      res.end();
    } catch (err) {
      analyticsTracker.recordError();
      const { status, message } = formatProviderError(err, config);
      if (!res.headersSent) {
        res.status(status).json({ error: message });
      } else {
        res.write(`data: ${JSON.stringify({ error: message })}\n\n`);
        res.end();
      }
    }
  });

  // 2. Make Something (Structured Project & Idea Builder)
  app.post('/api/ai/make', async (req: Request, res: Response) => {
    const config = getProviderConfig();
    try {
      const guard = await authorizeAiRequest(req, res, 'analysis');
      if (!guard) return;

      const { category, idea, audience, tone, personalization } = req.body as {
        category?: string;
        idea?: string;
        audience?: string;
        tone?: string;
        personalization?: PersonalizationConfig;
      };

      if (!idea || !idea.trim()) {
        res.status(400).json({ error: 'Please describe what you want to create.' });
        return;
      }

      const systemInstruction = buildPersonalizedSystemInstruction(
        BRIVS_SYSTEM_INSTRUCTION,
        personalization
      );

      const prompt = `Build a complete, ready-to-use ${String(category || 'project').slice(0, 80)} blueprint for the following idea.
Idea: ${idea.trim().slice(0, 2000)}
Target audience: ${audience?.trim().slice(0, 300) || 'Everyday customers'}
Style / Tone: ${tone?.trim().slice(0, 200) || 'Clean, confident, approachable'}

Make it practical, inspiring, and easy to act on right away.`;

      const jsonSchemaInstruction = `${prompt}

Respond strictly with valid JSON matching this shape:
{
  "title": "string",
  "tagline": "string",
  "summary": "string",
  "sections": [
    { "heading": "string", "body": "string", "bullets": ["string"] }
  ],
  "nextSteps": ["string"]
}`;

      const rawText = await runTextWithFallback({
        geminiRun: async (ai) => {
          const interaction = await ai.interactions.create({
            model: 'gemini-4-hydrogen',
            input: prompt,
            system_instruction: systemInstruction,
            store: false,
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema: {
                type: 'object',
                properties: {
                  title: { type: 'string' },
                  tagline: { type: 'string' },
                  summary: { type: 'string' },
                  sections: {
                    type: 'array',
                    items: {
                      type: 'object',
                      properties: {
                        heading: { type: 'string' },
                        body: { type: 'string' },
                        bullets: {
                          type: 'array',
                          items: { type: 'string' },
                        },
                      },
                      required: ['heading', 'body', 'bullets'],
                    },
                  },
                  nextSteps: {
                    type: 'array',
                    items: { type: 'string' },
                  },
                },
                required: ['title', 'tagline', 'summary', 'sections', 'nextSteps'],
              },
            },
          });
          return interaction.output_text || '{}';
        },
        fallbackMessages: [
          { role: 'system', content: `${systemInstruction}\nReturn valid JSON only.` },
          { role: 'user', content: jsonSchemaInstruction },
        ],
        jsonMode: true,
      });

      const parsed = extractJsonObject(rawText);
      recordCompletedUsage(guard);
      res.json(parsed);
    } catch (err) {
      const { status, message } = formatProviderError(err, config);
      res.status(status).json({ error: message });
    }
  });

  // 3. Workflow Builder (Generate repeatable step-by-step workflow)
  app.post('/api/ai/workflow-generate', async (req: Request, res: Response) => {
    const config = getProviderConfig();
    try {
      const guard = await authorizeAiRequest(req, res, 'analysis');
      if (!guard) return;

      const { goal, category } = req.body as { goal?: string; category?: string };
      if (!goal || !goal.trim()) {
        res.status(400).json({ error: 'Describe what you want this workflow to accomplish.' });
        return;
      }

      const prompt = `Create a clear, practical 5-to-7 step checklist workflow for this goal: "${goal.trim().slice(0, 600)}". Category: "${category?.trim().slice(0, 80) || 'Productivity'}". Each step should be concrete and written in plain human language.`;
      const jsonInstruction = `${prompt}

Respond strictly with valid JSON matching this shape:
{
  "title": "string",
  "category": "string",
  "steps": ["string"]
}`;

      const rawText = await runTextWithFallback({
        geminiRun: async (ai) => {
          const interaction = await ai.interactions.create({
            model: 'gemini-4-hydrogen',
            input: prompt,
            system_instruction: BRIVS_SYSTEM_INSTRUCTION,
            store: false,
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema: {
                type: 'object',
                properties: {
                  title: { type: 'string' },
                  category: { type: 'string' },
                  steps: {
                    type: 'array',
                    items: { type: 'string' },
                  },
                },
                required: ['title', 'category', 'steps'],
              },
            },
          });
          return interaction.output_text || '{}';
        },
        fallbackMessages: [
          { role: 'system', content: `${BRIVS_SYSTEM_INSTRUCTION}\nReturn valid JSON only.` },
          { role: 'user', content: jsonInstruction },
        ],
        jsonMode: true,
      });

      const parsed = extractJsonObject(rawText);
      recordCompletedUsage(guard);
      res.json(parsed);
    } catch (err) {
      const { status, message } = formatProviderError(err, config);
      res.status(status).json({ error: message });
    }
  });

  // 4. Assist on a single workflow step
  app.post('/api/ai/workflow-step', async (req: Request, res: Response) => {
    const config = getProviderConfig();
    try {
      const guard = await authorizeAiRequest(req, res, 'message');
      if (!guard) return;

      const { workflowTitle, workflowGoal, stepTitle } = req.body as {
        workflowTitle?: string;
        workflowGoal?: string;
        stepTitle?: string;
      };

      if (!stepTitle?.trim()) {
        res.status(400).json({ error: 'Step title is required.' });
        return;
      }

      const prompt = `Help me complete this workflow step.
Workflow: ${(workflowTitle || 'Workspace Workflow').slice(0, 200)}
Overall Goal: ${(workflowGoal || 'Get things done cleanly').slice(0, 500)}
Current Step: ${stepTitle.trim().slice(0, 300)}

Provide a concise, actionable draft or checklist I can immediately use to finish this step.`;

      const guidance = await runTextWithFallback({
        geminiRun: async (ai) => {
          const interaction = await ai.interactions.create({
            model: 'gemini-4-hydrogen',
            input: prompt,
            system_instruction: BRIVS_SYSTEM_INSTRUCTION,
            store: false,
          });
          return interaction.output_text || '';
        },
        fallbackMessages: [
          { role: 'system', content: BRIVS_SYSTEM_INSTRUCTION },
          { role: 'user', content: prompt },
        ],
      });

      recordCompletedUsage(guard);
      res.json({ guidance });
    } catch (err) {
      const { status, message } = formatProviderError(err, config);
      res.status(status).json({ error: message });
    }
  });

  // 5. Trading & Markets — AI Research Brief from Historical CSV Metrics
  app.post('/api/ai/analyze-market', async (req: Request, res: Response) => {
    const config = getProviderConfig();
    try {
      const guard = await authorizeAiRequest(req, res, 'analysis');
      if (!guard) return;

      const { metrics, observations, scenarioA, scenarioB } = req.body as {
        metrics?: Record<string, unknown>;
        observations?: string;
        scenarioA?: { title?: string; supporting?: string; contradicting?: string; missing?: string };
        scenarioB?: { title?: string; supporting?: string; contradicting?: string; missing?: string };
      };

      if (!metrics) {
        res.status(400).json({ error: 'Market summary metrics are required.' });
        return;
      }

      const prompt = `Analyze the following historical market data summary and user notes to produce a disciplined, objective Research Brief.
Important boundaries: This is historical educational chart analysis only. Do NOT issue buy/sell signals, price guarantees, or financial advice.

Metrics:
${JSON.stringify(metrics, null, 2).slice(0, 8000)}

User Observations:
${observations?.trim().slice(0, 2000) || 'None provided'}

Competing Scenarios:
- Scenario A (${scenarioA?.title || 'Bullish / Continuation'}): Supporting: ${scenarioA?.supporting || 'N/A'} | Contradicting: ${scenarioA?.contradicting || 'N/A'} | Missing: ${scenarioA?.missing || 'N/A'}
- Scenario B (${scenarioB?.title || 'Bearish / Mean Reversion'}): Supporting: ${scenarioB?.supporting || 'N/A'} | Contradicting: ${scenarioB?.contradicting || 'N/A'} | Missing: ${scenarioB?.missing || 'N/A'}

Structure the brief with:
1. Technical Snapshot (trend, moving averages, momentum RSI, volatility ATR, volume context)
2. Balanced Interpretation (weighing Scenario A vs Scenario B)
3. Key Questions & Invalidation Levels to Watch
4. Process Reminder`;

      const brief = await runTextWithFallback({
        geminiRun: async (ai) => {
          const interaction = await ai.interactions.create({
            model: 'gemini-4-hydrogen',
            input: prompt,
            system_instruction: BRIVS_SYSTEM_INSTRUCTION,
            store: false,
          });
          return interaction.output_text || '';
        },
        fallbackMessages: [
          { role: 'system', content: BRIVS_SYSTEM_INSTRUCTION },
          { role: 'user', content: prompt },
        ],
      });

      recordCompletedUsage(guard);
      res.json({ brief });
    } catch (err) {
      const { status, message } = formatProviderError(err, config);
      res.status(status).json({ error: message });
    }
  });

  // 5b. Trading & Markets — AI War Room Actionable If-Then Trade Playbook
  app.post('/api/ai/trade-playbook', async (req: Request, res: Response) => {
    const config = getProviderConfig();
    try {
      const guard = await authorizeAiRequest(req, res, 'analysis');
      if (!guard) return;

      const { symbol, style, riskPct, metrics, playbook } = req.body as {
        symbol?: string;
        style?: 'Day Trade' | 'Swing' | 'Position';
        riskPct?: number;
        metrics?: Record<string, unknown>;
        playbook?: Record<string, unknown>;
      };

      if (!metrics || !playbook) {
        res.status(400).json({ error: 'Load a chart ticker first so the AI War Room has market data and playbook metrics.' });
        return;
      }

      const safeSymbol = (symbol || 'TICKER').toString().trim().toUpperCase().slice(0, 16);
      const safeStyle = style === 'Day Trade' || style === 'Position' ? style : 'Swing';
      const safeRisk = Number.isFinite(Number(riskPct)) ? Math.max(0.1, Math.min(5, Number(riskPct))) : 1;

      const prompt = `You are BRIVS AI War Room — an elite, risk-first institutional trading strategist.
Produce a sharp, direct, no-fluff **If-Then Game Plan** for ${safeSymbol} (${safeStyle} style, max ${safeRisk}% account risk per trade).

Honest boundary: This is quantitative, educational decision-support analysis — NEVER claim guaranteed profits or certainty. Explicitly tell the trader to "Stand Aside" when edge is weak or choppy.

Live Market Metrics:
${JSON.stringify(metrics, null, 2).slice(0, 5000)}

Quantitative Confluence Playbook:
${JSON.stringify(playbook, null, 2).slice(0, 4000)}

Structure your response crisply in Markdown with these exact 5 sections:
### 1. Verdict & Conviction
State the clear directional lean (Long / Short / Stand Aside), setup grade, and a 1-sentence reason why this setup either earns risk or deserves patience.

### 2. Exact Trigger, Stop & Targets
Give the exact **IF** trigger to enter, hard **Invalidation / Stop-Loss**, **Target 1** (partial trim + move stop to breakeven), and **Target 2** (runner). Reference the real prices from the playbook.

### 3. Biggest Trap / Fakeout Risk
Call out the #1 way retail traders get trapped on this exact chart (e.g., chasing RSI > 70, low-volume breakout, stop-hunt below support, short-squeeze bounce).

### 4. Bull vs. Bear Scenario Odds
Briefly compare the probability-weighted Bull, Base, and Bear paths and what price close flips the odds.

### 5. Sizing & Discipline Check
Give a concise ${safeRisk}% risk-sizing reminder and one behavioral rule to follow on ${safeSymbol} today.`;

      const plan = await runTextWithFallback({
        geminiRun: async (ai) => {
          const interaction = await ai.interactions.create({
            model: 'gemini-4-hydrogen',
            input: prompt,
            system_instruction: BRIVS_SYSTEM_INSTRUCTION,
            store: false,
          });
          return interaction.output_text || '';
        },
        fallbackMessages: [
          { role: 'system', content: BRIVS_SYSTEM_INSTRUCTION },
          { role: 'user', content: prompt },
        ],
      });

      recordCompletedUsage(guard);
      res.json({ plan });
    } catch (err) {
      const { status, message } = formatProviderError(err, config);
      res.status(status).json({ error: message });
    }
  });

  // 5c. Market Workspace — Structured AI Chart Assistant (server-computed indicators, gateway retry/circuit-breaker, caching, quant fallback)
  app.post('/api/ai/chart-assistant', async (req: Request, res: Response) => {
    const config = getProviderConfig();
    try {
      const guard = await authorizeAiRequest(req, res, 'analysis', 'market');
      if (!guard) return;

      const {
        symbol,
        timeframe,
        actionPreset,
        question,
        recentCandles,
        compareTimeframes,
        drawings,
        skipCache,
      } = req.body as {
        symbol?: string;
        timeframe?: string;
        actionPreset?: 'explain_move' | 'compare_timeframes' | 'summarize_trend' | 'key_levels' | 'custom';
        question?: string;
        recentCandles?: unknown;
        compareTimeframes?: Array<{
          label: string;
          latestClose: number;
          periodChangePct: number;
          rsi14: number | null;
          sma20: number | null;
          sma50: number | null;
          volumeRatio: number;
          trendContext: string;
        }>;
        drawings?: Array<{ type: string; label?: string; price?: number }>;
        skipCache?: boolean;
      };

      const cleanCandles = sanitizeCandlesInput(recentCandles);
      if (cleanCandles.length < 3) {
        res.status(400).json({ error: 'Load chart data first so the analyst can compute exact prices and indicators.' });
        return;
      }

      const safeSymbol = (symbol || 'TICKER').toString().trim().toUpperCase().slice(0, 18);
      const safeTf = (timeframe || '1D').toString().trim().slice(0, 24);
      const safePreset = actionPreset || 'explain_move';
      const safeQuestion = typeof question === 'string' ? question.trim().slice(0, 500) : '';
      const planKey = normalizePlanKey(guard.tier);
      const planCfg = getPlanConfig(planKey);

      const summary = computeServerChartSummary(cleanCandles, safeSymbol, safeTf);
      const cacheKey = `${safeSymbol}|${safeTf}|${summary.endDate}|${summary.latestClose}|${safePreset}|${planKey}|${safeQuestion.toLowerCase()}`;

      if (!skipCache) {
        const cached = aiGateway.cache.get<{
          structured: ReturnType<typeof buildQuantFallbackAnalysis>;
          reply: string;
          provider: string;
          model: string;
        }>(cacheKey);
        if (cached) {
          aiGateway.telemetry.record({
            at: new Date().toISOString(),
            feature: 'chart_analyst',
            tier: guard.tier,
            provider: cached.provider,
            model: cached.model,
            latencyMs: 0,
            estInputTokens: 0,
            estOutputTokens: 0,
            fallbackUsed: false,
            cached: true,
            ok: true,
          });
          res.json({
            ...cached,
            cached: true,
            latencyMs: 0,
            fallbackUsed: false,
            usage: {
              used: guard.usedAnalyses,
              limit: planCfg.monthlyAnalyses,
              remaining: Math.max(0, planCfg.monthlyAnalyses - guard.usedAnalyses),
            },
          });
          return;
        }
      }

      const prompt = buildCompactAnalystPrompt({
        summary,
        preset: safePreset,
        question: safeQuestion,
        compareTimeframes,
        drawings,
      });

      const systemPrompt =
        'You are a concise trading technical analyst inside a charting terminal. Return ONLY valid JSON matching the schema. Cite candle dates or indicator values. Match supplied numbers exactly. Zero hype, zero filler, zero disclaimers.';

      try {
        const gwResult = await aiSemaphore.run(() =>
          aiGateway.generateText({
            feature: 'chart_analyst',
            tier: planKey,
            config,
            prompt,
            systemInstruction: systemPrompt,
            timeoutMs: 11_000,
            jsonSchema: CHART_ANALYSIS_JSON_SCHEMA,
            jsonMode: true,
            fallbackMessages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: prompt },
            ],
          })
        );

        const parsed = extractJsonObject(gwResult.text);
        const validated = validateStructuredChartAnalysis(parsed, summary);
        if (!validated.valid) {
          throw new Error(`Structured validation failed: ${validated.errors.join('; ')}`);
        }
        const ungrounded = findUngroundedNumbers(validated.data, summary);
        if (ungrounded.length >= 3) {
          throw new Error(`Output contained ungrounded numbers: ${ungrounded.slice(0, 5).join(', ')}`);
        }

        trackRecord.log({
          symbol: safeSymbol,
          timeframe: safeTf,
          analyzedAt: new Date().toISOString(),
          dataAsOf: summary.endDate,
          entryClose: summary.latestClose,
          bias: validated.data.bias,
          confidence: validated.data.confidence.level,
          provider: gwResult.provider,
          keyLevels: validated.data.keyLevels.map((k) => ({ type: k.type, price: k.price })),
          ownerUid: guard.verifiedUser?.uid,
        });

        const reply = formatStructuredAnalysisMarkdown(validated.data);
        const payload = {
          structured: validated.data,
          reply,
          provider: gwResult.provider,
          model: gwResult.model,
          dataAsOf: summary.endDate,
          freshness: 'latest_bar',
        };
        aiGateway.cache.set(cacheKey, payload, 15 * 60_000);
        recordCompletedUsage(guard, {
          endpoint: '/api/ai/chart-assistant',
          provider: gwResult.provider,
          usedFallback: gwResult.fallbackUsed,
        });
        const nextUsed = guard.usedAnalyses + 1;
        res.json({
          ...payload,
          cached: false,
          latencyMs: gwResult.latencyMs,
          fallbackUsed: gwResult.fallbackUsed,
          usage: {
            used: nextUsed,
            limit: planCfg.monthlyAnalyses,
            remaining: Math.max(0, planCfg.monthlyAnalyses - nextUsed),
          },
        });
      } catch (gwErr) {
        const fallbackStructured = buildQuantFallbackAnalysis(
          summary,
          `${safeSymbol} (${safeTf}) closed at ${summary.latestClose} (${summary.barChangePct >= 0 ? '+' : ''}${summary.barChangePct}%).`
        );
        trackRecord.log({
          symbol: safeSymbol,
          timeframe: safeTf,
          analyzedAt: new Date().toISOString(),
          dataAsOf: summary.endDate,
          entryClose: summary.latestClose,
          bias: fallbackStructured.bias,
          confidence: fallbackStructured.confidence.level,
          provider: 'quant_fallback',
          keyLevels: fallbackStructured.keyLevels.map((k) => ({ type: k.type, price: k.price })),
          ownerUid: guard.verifiedUser?.uid,
        });
        const reply = formatStructuredAnalysisMarkdown(fallbackStructured);
        analyticsTracker.recordError();
        res.json({
          structured: fallbackStructured,
          reply,
          cached: false,
          provider: 'quant_fallback',
          model: 'server-quant',
          dataAsOf: summary.endDate,
          freshness: 'latest_bar',
          latencyMs: 0,
          fallbackUsed: true,
          fallbackReason: 'AI analysis was slow or temporarily unavailable — showing the quantitative readout.',
          errorDetail: gwErr instanceof Error ? gwErr.message.slice(0, 140) : undefined,
          usage: {
            used: guard.usedAnalyses,
            limit: planCfg.monthlyAnalyses,
            remaining: Math.max(0, planCfg.monthlyAnalyses - guard.usedAnalyses),
          },
        });
      }
    } catch (err) {
      const { status, message } = formatProviderError(err, config);
      res.status(status).json({ error: message });
    }
  });

  // 6. Trading & Markets — Paper-Trade Journal AI Process Review
  app.post('/api/ai/review-trades', async (req: Request, res: Response) => {
    const config = getProviderConfig();
    try {
      const guard = await authorizeAiRequest(req, res, 'analysis');
      if (!guard) return;

      const { stats, trades } = req.body as {
        stats?: Record<string, unknown>;
        trades?: Array<Record<string, unknown>>;
      };

      if (!Array.isArray(trades) || trades.length === 0) {
        res.status(400).json({ error: 'Log at least one simulated trade before running a review.' });
        return;
      }

      const prompt = `Review this paper-trading journal for process discipline, setup consistency, and risk habits. Remember this is simulated practice data.

Summary Stats:
${JSON.stringify(stats || {}, null, 2).slice(0, 4000)}

Recent Simulated Trades (up to 25):
${JSON.stringify(trades.slice(0, 25), null, 2).slice(0, 12000)}

Provide:
1. What is working well in the execution
2. Recurring patterns or blind spots
3. Three concrete process adjustments for the next 10 paper trades`;

      const review = await runTextWithFallback({
        geminiRun: async (ai) => {
          const interaction = await ai.interactions.create({
            model: 'gemini-4-hydrogen',
            input: prompt,
            system_instruction: BRIVS_SYSTEM_INSTRUCTION,
            store: false,
          });
          return interaction.output_text || '';
        },
        fallbackMessages: [
          { role: 'system', content: BRIVS_SYSTEM_INSTRUCTION },
          { role: 'user', content: prompt },
        ],
      });

      recordCompletedUsage(guard);
      res.json({ review });
    } catch (err) {
      const { status, message } = formatProviderError(err, config);
      res.status(status).json({ error: message });
    }
  });

  // 7. Research Anything (Google Search Grounded when Gemini is active, full synthesis on fallback)
  app.post('/api/ai/research', async (req: Request, res: Response) => {
    const config = getProviderConfig();
    try {
      const guard = await authorizeAiRequest(req, res, 'analysis');
      if (!guard) return;

      const { topic, angle } = req.body as { topic?: string; angle?: string };
      if (!topic || !topic.trim()) {
        res.status(400).json({ error: 'Please enter a topic or question to research.' });
        return;
      }

      const prompt = `Research this topic thoroughly and organize your findings clearly for someone who wants fast, reliable answers:
Topic: ${topic.trim().slice(0, 500)}
Focus / Angle: ${angle?.trim().slice(0, 400) || 'Balanced overview, key takeaways, comparisons, and practical next steps'}

Structure with:
- Executive Summary
- Key Findings
- Practical Comparison / Trade-offs
- Recommended Next Steps`;

      const providers = getAvailableProviders(config);
      if (providers.length === 0) {
        const { status, message } = formatProviderError(new Error('No AI key configured.'), config);
        res.status(status).json({ error: message });
        return;
      }

      let lastErr: unknown;
      for (const provider of providers) {
        try {
          if (provider === 'gemini' && config.geminiKey) {
            const ai = getGeminiClient(config.geminiKey);
            const interaction = await ai.interactions.create({
              model: 'gemini-4-hydrogen',
              input: prompt,
              system_instruction: BRIVS_SYSTEM_INSTRUCTION,
              tools: [{ type: 'google_search' }],
              store: false,
            });

            const sourcesMap = new Map<string, { url: string; title: string }>();
            for (const step of interaction.steps ?? []) {
              if (step.type === 'model_output') {
                for (const block of step.content ?? []) {
                  if (block.type === 'text') {
                    for (const ann of block.annotations ?? []) {
                      if (ann.type === 'url_citation' && ann.url && !sourcesMap.has(ann.url)) {
                        sourcesMap.set(ann.url, {
                          url: ann.url,
                          title: ann.title || ann.url,
                        });
                      }
                    }
                  }
                }
              }
            }

            recordCompletedUsage(guard);
            res.json({
              report: interaction.output_text || '',
              sources: Array.from(sourcesMap.values()),
            });
            return;
          }

          if (provider === 'groq' && config.groqKey) {
            const report = await callOpenAiCompatibleText({
              provider: 'groq',
              apiKey: config.groqKey,
              appUrl: config.appUrl,
              model: GROQ_TEXT_MODEL,
              messages: [
                {
                  role: 'system',
                  content: `${BRIVS_SYSTEM_INSTRUCTION}\nBe transparent about facts and never invent fake URLs.`,
                },
                { role: 'user', content: prompt },
              ],
            });
            recordCompletedUsage(guard);
            res.json({ report, sources: [] });
            return;
          }

          if (provider === 'openrouter' && config.openrouterKey) {
            const report = await callOpenAiCompatibleText({
              provider: 'openrouter',
              apiKey: config.openrouterKey,
              appUrl: config.appUrl,
              model: OPENROUTER_FREE_MODEL,
              messages: [
                {
                  role: 'system',
                  content: `${BRIVS_SYSTEM_INSTRUCTION}\nBe transparent about facts and never invent fake URLs.`,
                },
                { role: 'user', content: prompt },
              ],
            });
            recordCompletedUsage(guard);
            res.json({ report, sources: [] });
            return;
          }
        } catch (err) {
          lastErr = err;
          if (provider === 'gemini' && !shouldFallbackFromGemini(err)) {
            throw err;
          }
        }
      }

      throw lastErr ?? new Error('Unable to complete research.');
    } catch (err) {
      const { status, message } = formatProviderError(err, config);
      res.status(status).json({ error: message });
    }
  });

  // 8. Work With Files (File Intelligence: Text, CSV, JSON, MD, PDF, Images)
  app.post('/api/ai/analyze-file', async (req: Request, res: Response) => {
    const config = getProviderConfig();
    try {
      const guard = await authorizeAiRequest(req, res, 'analysis');
      if (!guard) return;

      const { fileName, mimeType, textContent, base64Data, question } = req.body as {
        fileName?: string;
        mimeType?: string;
        textContent?: string;
        base64Data?: string;
        question?: string;
      };

      const promptText = `Analyze the uploaded file "${(fileName || 'document').slice(0, 120)}" and answer the user's request clearly in plain, helpful language.
User Request: ${question?.trim().slice(0, 1000) || 'Summarize this file simply, extract the key takeaways, and list practical action items.'}`;

      const multimodalBlocks: Array<
        | { type: 'image'; mime_type: string; data: string }
        | { type: 'document'; mime_type: string; data: string }
        | { type: 'text'; text: string }
      > = [];

      let fallbackMessages: OpenAiMessage[] = [];
      let visionImage: { mimeType: string; base64Data: string } | undefined;

      if (base64Data && mimeType) {
        if (mimeType.startsWith('image/')) {
          multimodalBlocks.push({
            type: 'image',
            mime_type: mimeType,
            data: base64Data,
          });
          visionImage = { mimeType, base64Data };
          fallbackMessages = [
            { role: 'system', content: BRIVS_SYSTEM_INSTRUCTION },
            {
              role: 'user',
              content: [
                { type: 'text', text: promptText },
                { type: 'image_url', image_url: { url: `data:${mimeType};base64,${base64Data}` } },
              ],
            },
          ];
        } else {
          multimodalBlocks.push({
            type: 'document',
            mime_type: mimeType,
            data: base64Data,
          });
        }
        multimodalBlocks.push({
          type: 'text',
          text: promptText,
        });
      } else if (textContent && textContent.trim()) {
        const fullPrompt = `${promptText}\n\n--- FILE CONTENT ---\n${textContent.slice(0, 60000)}`;
        multimodalBlocks.push({
          type: 'text',
          text: fullPrompt,
        });
        fallbackMessages = [
          { role: 'system', content: BRIVS_SYSTEM_INSTRUCTION },
          { role: 'user', content: fullPrompt },
        ];
      } else {
        res.status(400).json({ error: 'Please upload a file or load the sample document first.' });
        return;
      }

      if (base64Data && mimeType && !mimeType.startsWith('image/') && !config.geminiKey?.trim()) {
        res.status(422).json({
          error: 'Binary PDF files require an active Gemini key. Please upload TXT, MD, CSV, JSON, or an image screenshot instead.',
        });
        return;
      }

      const providers = getAvailableProviders(config);
      if (providers.length === 0) {
        const { status, message } = formatProviderError(new Error('No AI key configured.'), config);
        res.status(status).json({ error: message });
        return;
      }

      let lastErr: unknown;
      for (const provider of providers) {
        try {
          if (provider === 'gemini' && config.geminiKey) {
            const ai = getGeminiClient(config.geminiKey);
            const interaction = await ai.interactions.create({
              model: 'gemini-4-hydrogen',
              input: multimodalBlocks,
              system_instruction: BRIVS_SYSTEM_INSTRUCTION,
              store: false,
            });
            recordCompletedUsage(guard);
            res.json({ analysis: interaction.output_text || '' });
            return;
          }

          if (fallbackMessages.length === 0) {
            throw new Error(
              'PDF binary analysis is not available on the text fallback provider. Try TXT, MD, CSV, JSON, or an image screenshot.'
            );
          }

          if (provider === 'groq' && config.groqKey) {
            const analysis = await callOpenAiCompatibleText({
              provider: 'groq',
              apiKey: config.groqKey,
              appUrl: config.appUrl,
              model: visionImage ? GROQ_VISION_MODEL : GROQ_TEXT_MODEL,
              messages: fallbackMessages,
            });
            recordCompletedUsage(guard);
            res.json({ analysis });
            return;
          }

          if (provider === 'openrouter' && config.openrouterKey) {
            const analysis = await callOpenAiCompatibleText({
              provider: 'openrouter',
              apiKey: config.openrouterKey,
              appUrl: config.appUrl,
              model: OPENROUTER_FREE_MODEL,
              messages: fallbackMessages,
            });
            recordCompletedUsage(guard);
            res.json({ analysis });
            return;
          }
        } catch (err) {
          lastErr = err;
          if (provider === 'gemini' && !shouldFallbackFromGemini(err)) {
            throw err;
          }
        }
      }

      throw lastErr ?? new Error('Unable to analyze this file.');
    } catch (err) {
      const { status, message } = formatProviderError(err, config);
      res.status(status).json({ error: message });
    }
  });

  // 9. Prompt Enhancer (Supports both Chat "Polish" and Image Studio "Enhance Prompt")
  app.post('/api/ai/enhance-prompt', async (req: Request, res: Response) => {
    const config = getProviderConfig();
    try {
      const guard = await authorizeAiRequest(req, res, 'message');
      if (!guard) return;

      const { idea, prompt: rawPrompt, style, mode } = req.body as {
        idea?: string;
        prompt?: string;
        style?: string;
        mode?: string;
      };

      const sourceText = (typeof rawPrompt === 'string' && rawPrompt.trim()) || (typeof idea === 'string' && idea.trim()) || '';
      if (!sourceText) {
        res.status(400).json({ error: 'Enter a short prompt or idea first.' });
        return;
      }

      const isImageEnhance = Boolean(idea && idea.trim()) || mode === 'photo' || mode === 'graphic' || mode === 'image';
      const system = isImageEnhance
        ? 'You rewrite rough image ideas into vivid, clear visual prompts (2-3 sentences max). Return ONLY the improved prompt text with no quotes or preamble.'
        : 'You rewrite rough user prompts into crisp, specific, high-signal prompts. Return ONLY the improved prompt text with zero quotes, no explanation, and no preamble.';

      const prompt = isImageEnhance
        ? `Rewrite this image idea into a vivid, crystal-clear visual description (2-3 sentences max, no preamble, no quotes).
Idea: ${sourceText.slice(0, 800)}
Style: ${style?.trim().slice(0, 120) || 'Modern editorial'}
Output type: ${mode === 'photo' ? 'Photorealistic scene or product photography' : 'Clean layered graphic / logo / illustration'}
Include composition, lighting/depth, focal point, and color balance.`
        : `Rewrite and sharpen this rough AI assistant prompt so the AI gives an extraordinary, concrete result (keep it concise, natural, and under 90 words):\n\n"${sourceText.slice(0, 1200)}"`;

      const improved = await runTextWithFallback({
        geminiRun: async (ai) => {
          const interaction = await ai.interactions.create({
            model: 'gemini-4-hydrogen',
            input: prompt,
            system_instruction: system,
            store: false,
          });
          return interaction.output_text || '';
        },
        fallbackMessages: [
          { role: 'system', content: system },
          { role: 'user', content: prompt },
        ],
      });

      const finalPrompt = improved.trim().replace(/^["']|["']$/g, '') || sourceText;
      recordCompletedUsage(guard);
      res.json({
        enhancedPrompt: finalPrompt,
        improvedPrompt: finalPrompt,
      });
    } catch (err) {
      const { status, message } = formatProviderError(err, config);
      res.status(status).json({ error: message });
    }
  });

  // 10. Image Studio — AI Vector & Brand Graphic (works on Groq/Gemini/OpenRouter) + FLUX Photo (HF_TOKEN)
  app.post('/api/ai/generate-image', async (req: Request, res: Response) => {
    const config = getProviderConfig();
    try {
      const guard = await authorizeAiRequest(req, res, 'analysis');
      if (!guard) return;

      const { prompt, mode, style, aspectRatio, palette, personalization, fallbackToGraphic } = req.body as {
        prompt?: string;
        mode?: 'graphic' | 'photo';
        style?: string;
        aspectRatio?: string;
        palette?: string;
        personalization?: PersonalizationConfig;
        fallbackToGraphic?: boolean;
      };

      const cleanPrompt = typeof prompt === 'string' ? prompt.trim() : '';
      if (!cleanPrompt) {
        res.status(400).json({ error: 'Please describe the image you want to create.' });
        return;
      }

      const dims = resolveAspectDimensions(aspectRatio);

      if (mode === 'photo') {
        const fullPhotoPrompt = `${cleanPrompt.slice(0, 1200)}, ${style?.trim() || 'studio photography'}, ${palette?.trim() || 'balanced natural color grading'}, crisp focus`;

        if (config.hfToken?.trim()) {
          const dataUrl = await generateFluxImageWithHf({
            hfToken: config.hfToken,
            prompt: fullPhotoPrompt,
            width: dims.width,
            height: dims.height,
          });
          recordCompletedUsage(guard);
          res.json({
            kind: 'raster',
            dataUrl,
            width: dims.width,
            height: dims.height,
            aspectRatio: dims.label,
          });
          return;
        }

        if (config.openrouterKey?.trim()) {
          try {
            const dataUrl = await generateImageWithOpenRouter({
              openrouterKey: config.openrouterKey,
              appUrl: config.appUrl,
              prompt: fullPhotoPrompt,
              aspectRatio: dims.label,
            });
            recordCompletedUsage(guard);
            res.json({
              kind: 'raster',
              dataUrl,
              width: dims.width,
              height: dims.height,
              aspectRatio: dims.label,
            });
            return;
          } catch (orErr) {
            if (!fallbackToGraphic) {
              const errMsg = orErr instanceof Error ? orErr.message : String(orErr);
              res.status(422).json({
                error: `OpenRouter diffusion could not render a raster photo (${errMsg.slice(0, 160)}). OpenRouter image models require paid credits on your OpenRouter account, or add a free HF_TOKEN—or switch to "AI Graphic · PNG/SVG" which works right away at $0.`,
              });
              return;
            }
          }
        } else if (!fallbackToGraphic) {
          res.status(422).json({
            error:
              'Photorealistic diffusion images need either an OPENROUTER_API_KEY (with image credits) or a free HF_TOKEN. Switch to "AI Graphic · PNG/SVG" mode to generate downloadable images immediately at $0.',
          });
          return;
        }
      }

      const systemInstruction = buildPersonalizedSystemInstruction(
        `You are a world-class vector illustrator, brand logo designer, and visual concept artist. Output ONLY valid, self-contained SVG markup (<svg ...>...</svg>) with zero markdown fences or prose.`,
        personalization
      );

      const svgPrompt = `Create a gallery-grade, atmospheric, multi-layered vector illustration in pure SVG.
Subject: ${cleanPrompt.slice(0, 1200)}
Style: ${style?.trim().slice(0, 120) || 'Modern studio graphic'}
Color Palette: ${palette?.trim().slice(0, 120) || 'Deep slate, electric blue, crisp white, warm gold highlights'}
Canvas viewBox: "0 0 ${dims.width} ${dims.height}" (aspect ratio ${dims.label})

Art direction & composition requirements:
1. Background Layer: Full-bleed <rect width="${dims.width}" height="${dims.height}"/> with rich multi-stop <linearGradient> or <radialGradient> lighting and subtle atmospheric vignette.
2. Depth & Lighting (<defs>): Include at least 3 distinct gradients plus an optional <filter id="softGlow"><feGaussianBlur stdDeviation="14" result="blur"/><feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge></filter> for rim lighting or focal illumination.
3. Detailed Hero Subject: Build the focal subject with clean cubic/quadratic Bezier curves (<path d="... C ... Q ..."/>), layered highlights, shadows, and crisp structural details (never just one plain circle or box).
4. Framing & Polish: Balance negative space intentionally; keep total SVG elements crisp (20–50 clean elements) so the closing </svg> tag always completes.
5. Security: Output ONLY raw <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${dims.width} ${dims.height}">...</svg> XML. Zero <script>, <foreignObject>, external image links, or inline event handlers.`;

      const requestSvg = async (promptText: string) =>
        runTextWithFallback({
          geminiRun: async (ai) => {
            const interaction = await ai.interactions.create({
              model: 'gemini-4-hydrogen',
              input: promptText,
              system_instruction: systemInstruction,
              store: false,
            });
            return interaction.output_text || '';
          },
          fallbackMessages: [
            { role: 'system', content: systemInstruction },
            { role: 'user', content: promptText },
          ],
        });

      const rawSvg = await requestSvg(svgPrompt);
      let sanitized: { svg: string; width: number; height: number };
      try {
        sanitized = sanitizeSvgOutput(rawSvg, dims.width, dims.height);
      } catch {
        const retryPrompt = `Return ONLY valid XML starting directly with <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${dims.width} ${dims.height}"> and ending with </svg>. Draw a clean, stylish illustration with gradients and bold shapes for: ${cleanPrompt.slice(0, 400)}. Max 25 elements, zero prose.`;
        const retrySvg = await requestSvg(retryPrompt);
        sanitized = sanitizeSvgOutput(retrySvg, dims.width, dims.height);
      }

      recordCompletedUsage(guard);
      res.json({
        kind: 'svg',
        svg: sanitized.svg,
        width: sanitized.width,
        height: sanitized.height,
        aspectRatio: dims.label,
      });
    } catch (err) {
      const { status, message } = formatProviderError(err, config);
      res.status(status).json({ error: message });
    }
  });

  // 10b. Motion Video Storyboard (free-tier JSON storyboard for instant browser MP4/WebM rendering)
  app.post('/api/ai/video-storyboard', async (req: Request, res: Response) => {
    const config = getProviderConfig();
    try {
      const guard = await authorizeAiRequest(req, res, 'analysis');
      if (!guard) return;

      const { prompt, aspectRatio, personalization } = req.body as {
        prompt?: string;
        aspectRatio?: '16:9' | '9:16' | '1:1';
        personalization?: PersonalizationConfig;
      };

      const cleanPrompt = typeof prompt === 'string' ? prompt.trim().slice(0, 1000) : '';
      if (!cleanPrompt) {
        res.status(400).json({ error: 'Please describe the video you want to create.' });
        return;
      }

      const ratio = aspectRatio === '9:16' || aspectRatio === '1:1' ? aspectRatio : '16:9';
      const systemInstruction = buildPersonalizedSystemInstruction(
        'You are a concise motion-graphics director. Output ONLY valid JSON matching the exact requested schema — zero markdown fences, zero commentary.',
        personalization
      );

      const userPrompt = `Write a crisp 4-scene motion-graphics video storyboard for: "${cleanPrompt}"
Aspect ratio: ${ratio}

Return ONLY a JSON object with this exact shape:
{
  "title": "short title under 45 chars",
  "palette": {
    "bgStart": "#0B1120",
    "bgEnd": "#172554",
    "accent": "#2563EB",
    "accentSecondary": "#38BDF8",
    "text": "#F8FAFC",
    "muted": "#CBD5E1"
  },
  "scenes": [
    {
      "kicker": "2-3 words max",
      "headline": "punchy 4-8 word line",
      "subline": "supporting line under 14 words",
      "durationSec": 3,
      "motionStyle": "zoom-in",
      "accent": "orbit"
    }
  ]
}
Allowed motionStyle: "zoom-in", "zoom-out", "pan-left", "pan-right".
Allowed accent: "bars", "orbit", "grid", "pulse", "spark".
Pick cohesive high-contrast hex colors that fit the topic mood. Keep headlines punchy and readable.`;

      const gatewayModels = getGatewayModels();
      const rawText = await runTextWithFallback({
        geminiRun: async (ai) => {
          const interaction = await ai.interactions.create({
            model: gatewayModels.free,
            input: userPrompt,
            system_instruction: systemInstruction,
            generation_config: { thinking_level: 'low' },
            response_format: {
              type: 'text',
              mime_type: 'application/json',
            },
            store: false,
          });
          return interaction.output_text || '{}';
        },
        fallbackMessages: [
          { role: 'system', content: systemInstruction },
          { role: 'user', content: userPrompt },
        ],
      });

      const cleanedJson = rawText
        .replace(/^```json\s*/i, '')
        .replace(/^```\s*/i, '')
        .replace(/```\s*$/i, '')
        .trim();

      let parsed: Record<string, unknown> | null = null;
      try {
        parsed = JSON.parse(cleanedJson) as Record<string, unknown>;
      } catch {
        const match = cleanedJson.match(/\{[\s\S]*\}/);
        if (match) {
          try {
            parsed = JSON.parse(match[0]) as Record<string, unknown>;
          } catch {
            parsed = null;
          }
        }
      }

      recordCompletedUsage(guard);
      res.json({
        aspectRatio: ratio,
        storyboard: parsed,
      });
    } catch (err) {
      const { status, message } = formatProviderError(err, config);
      res.status(status).json({ error: message });
    }
  });

  // 11. Trading & Markets — Chart Screenshot Vision Analysis
  app.post('/api/ai/analyze-chart-image', async (req: Request, res: Response) => {
    const config = getProviderConfig();
    try {
      const guard = await authorizeAiRequest(req, res, 'analysis');
      if (!guard) return;

      const { imageBase64, mimeType, symbol, timeframe, question } = req.body as {
        imageBase64?: string;
        mimeType?: string;
        symbol?: string;
        timeframe?: string;
        question?: string;
      };

      if (!imageBase64 || !mimeType || !mimeType.startsWith('image/')) {
        res.status(400).json({ error: 'Upload or paste a chart screenshot image first.' });
        return;
      }

      const promptText = `Analyze this trading chart screenshot for educational market structure study.
Symbol: ${symbol?.trim().slice(0, 30) || 'From chart'}
Timeframe: ${timeframe?.trim().slice(0, 30) || 'From chart'}
Trader Question: ${question?.trim().slice(0, 800) || 'Identify trend structure, visible support/resistance zones, momentum clues, and balanced Bull vs Bear invalidation levels.'}

Boundaries: Educational technical analysis only. Do NOT issue financial advice, buy/sell commands, or guaranteed outcomes.`;

      const analysis = await runTextWithFallback({
        geminiRun: async (ai) => {
          const interaction = await ai.interactions.create({
            model: 'gemini-4-hydrogen',
            input: [
              { type: 'image', mime_type: mimeType, data: imageBase64 },
              { type: 'text', text: promptText },
            ],
            system_instruction: BRIVS_SYSTEM_INSTRUCTION,
            store: false,
          });
          return interaction.output_text || '';
        },
        fallbackMessages: [
          { role: 'system', content: BRIVS_SYSTEM_INSTRUCTION },
          {
            role: 'user',
            content: [
              { type: 'text', text: promptText },
              { type: 'image_url', image_url: { url: `data:${mimeType};base64,${imageBase64}` } },
            ],
          },
        ],
        visionImage: { mimeType, base64Data: imageBase64 },
      });

      recordCompletedUsage(guard);
      res.json({ analysis });
    } catch (err) {
      const { status, message } = formatProviderError(err, config);
      res.status(status).json({ error: message });
    }
  });

  // 12. Trading & Markets — AI Backtest Strategy Critique
  app.post('/api/ai/backtest-review', async (req: Request, res: Response) => {
    const config = getProviderConfig();
    try {
      const guard = await authorizeAiRequest(req, res, 'analysis');
      if (!guard) return;

      const { strategyName, symbol, stats, recentTrades } = req.body as {
        strategyName?: string;
        symbol?: string;
        stats?: Record<string, unknown>;
        recentTrades?: Array<Record<string, unknown>>;
      };

      if (!stats) {
        res.status(400).json({ error: 'Run a strategy simulation before requesting an AI critique.' });
        return;
      }

      const prompt = `Critique this simulated historical backtest for educational strategy research (not live trading advice).
Strategy: ${strategyName || 'Rule-based test'}
Dataset: ${symbol || 'Historical CSV'}

Backtest Metrics:
${JSON.stringify(stats, null, 2).slice(0, 4000)}

Sample Simulated Trades:
${JSON.stringify((recentTrades || []).slice(0, 20), null, 2).slice(0, 8000)}

Provide:
1. Strengths & Edge Assessment (profit factor, win/loss payoff asymmetry)
2. Drawdown & Overfitting Risks (sample size, regime dependency)
3. Three concrete refinements to test next on out-of-sample data`;

      const critique = await runTextWithFallback({
        geminiRun: async (ai) => {
          const interaction = await ai.interactions.create({
            model: 'gemini-4-hydrogen',
            input: prompt,
            system_instruction: BRIVS_SYSTEM_INSTRUCTION,
            store: false,
          });
          return interaction.output_text || '';
        },
        fallbackMessages: [
          { role: 'system', content: BRIVS_SYSTEM_INSTRUCTION },
          { role: 'user', content: prompt },
        ],
      });

      recordCompletedUsage(guard);
      res.json({ critique });
    } catch (err) {
      const { status, message } = formatProviderError(err, config);
      res.status(status).json({ error: message });
    }
  });

  // 13. Trading & Markets — AI Multi-Ticker Watchlist Session Gameplan
  app.post('/api/ai/watchlist-plan', async (req: Request, res: Response) => {
    const config = getProviderConfig();
    try {
      const guard = await authorizeAiRequest(req, res, 'analysis');
      if (!guard) return;

      const { items, marketNotes } = req.body as {
        items?: Array<Record<string, unknown>>;
        marketNotes?: string;
      };

      if (!Array.isArray(items) || items.length === 0) {
        res.status(400).json({ error: 'Add at least one symbol to your watchlist first.' });
        return;
      }

      const prompt = `Organize a disciplined Pre-Market / Session Watchlist Gameplan from the trader's own levels and bias notes. Educational planning only—do not issue buy/sell calls.

Market Context Notes:
${marketNotes?.trim().slice(0, 1200) || 'None provided'}

Watchlist Items:
${JSON.stringify(items.slice(0, 20), null, 2).slice(0, 8000)}

Structure with:
1. Priority Focus List (which tickers have clearest levels/invalidation)
2. Key If-Then Scenarios per ticker (confirmation vs invalidation)
3. Risk & Discipline Reminders for the session`;

      const plan = await runTextWithFallback({
        geminiRun: async (ai) => {
          const interaction = await ai.interactions.create({
            model: 'gemini-4-hydrogen',
            input: prompt,
            system_instruction: BRIVS_SYSTEM_INSTRUCTION,
            store: false,
          });
          return interaction.output_text || '';
        },
        fallbackMessages: [
          { role: 'system', content: BRIVS_SYSTEM_INSTRUCTION },
          { role: 'user', content: prompt },
        ],
      });

      recordCompletedUsage(guard);
      res.json({ plan });
    } catch (err) {
      const { status, message } = formatProviderError(err, config);
      res.status(status).json({ error: message });
    }
  });

  // 14. Screen & Tab Copilot — Live Display Snapshot Vision Analysis
  app.post('/api/ai/analyze-screen', async (req: Request, res: Response) => {
    const config = getProviderConfig();
    try {
      const guard = await authorizeAiRequest(req, res, 'analysis');
      if (!guard) return;

      const { imageBase64, mimeType, focusMode, goal } = req.body as {
        imageBase64?: string;
        mimeType?: string;
        focusMode?: 'assist' | 'trading' | 'tasks';
        goal?: string;
      };

      if (!imageBase64 || !mimeType || !mimeType.startsWith('image/')) {
        res.status(400).json({ error: 'Share your screen or browser tab and capture a frame first.' });
        return;
      }

      const isTradingMode = focusMode === 'trading';
      const modeInstruction = isTradingMode
        ? 'Focus on visible charts, price levels, indicators, timeframes, order/risk panels, fakeout/trap risk, and structural invalidation. Return an honest, risk-first educational if-then trade read (never promise guaranteed profit; recommend Stand Aside if unclear).'
        : focusMode === 'tasks'
        ? 'Extract actionable tasks, open loops, deadlines, or data rows visible on screen into clear checklist steps.'
        : 'Describe what is visible in the shared browser tab or window and give exact, plain-English next steps the user should click or do.';

      const tradingReadShape = isTradingMode
        ? `,
  "tradeRead": {
    "bias": "Bullish | Bearish | Stand Aside",
    "convictionPct": 68,
    "setupGrade": "A+ | A | B | C | Wait",
    "entryZone": "exact price zone or trigger seen on chart (or 'Wait for breakout')",
    "invalidation": "exact stop / invalidation price or level",
    "targets": "T1 / T2 levels visible on chart",
    "ifThenPlan": "1 crisp sentence: If X happens, do Y; if Z breaks, stand aside.",
    "trapWarning": "1 crisp sentence on the biggest fakeout or trap visible here"
  }`
        : '';

      const promptText = `You are BRIVS Screen Copilot observing a frame from the user's shared browser tab or desktop window.
Mode: ${modeInstruction}
User Goal: ${goal?.trim().slice(0, 800) || 'Inspect what is on screen and guide me on the best next steps.'}

Respond strictly with valid JSON matching this shape:
{
  "summary": "1-2 sentence overview of what is currently on screen",
  "observations": ["bullet 1", "bullet 2", "bullet 3"],
  "nextActions": ["exact step 1", "exact step 2", "exact step 3"],
  "workflowTitle": "short title if turned into a workflow",
  "workflowSteps": ["actionable checklist step 1", "actionable checklist step 2"]${tradingReadShape}
}`;

      const responseSchema: Record<string, unknown> = {
        type: 'object',
        properties: {
          summary: { type: 'string' },
          observations: { type: 'array', items: { type: 'string' } },
          nextActions: { type: 'array', items: { type: 'string' } },
          workflowTitle: { type: 'string' },
          workflowSteps: { type: 'array', items: { type: 'string' } },
          ...(isTradingMode
            ? {
                tradeRead: {
                  type: 'object',
                  properties: {
                    bias: { type: 'string' },
                    convictionPct: { type: 'number' },
                    setupGrade: { type: 'string' },
                    entryZone: { type: 'string' },
                    invalidation: { type: 'string' },
                    targets: { type: 'string' },
                    ifThenPlan: { type: 'string' },
                    trapWarning: { type: 'string' },
                  },
                  required: [
                    'bias',
                    'convictionPct',
                    'setupGrade',
                    'entryZone',
                    'invalidation',
                    'targets',
                    'ifThenPlan',
                    'trapWarning',
                  ],
                },
              }
            : {}),
        },
        required: [
          'summary',
          'observations',
          'nextActions',
          'workflowTitle',
          'workflowSteps',
          ...(isTradingMode ? ['tradeRead'] : []),
        ],
      };

      const gwVision = await aiGateway.generateText({
        feature: 'screen_copilot',
        tier: normalizePlanKey(guard.tier),
        config,
        prompt: promptText,
        systemInstruction: BRIVS_SYSTEM_INSTRUCTION,
        timeoutMs: 16_000,
        jsonSchema: responseSchema,
        jsonMode: true,
        visionImage: { mimeType, base64Data: imageBase64 },
        fallbackMessages: [
          { role: 'system', content: `${BRIVS_SYSTEM_INSTRUCTION}\nReturn valid JSON only.` },
          {
            role: 'user',
            content: [
              { type: 'text', text: promptText },
              { type: 'image_url', image_url: { url: `data:${mimeType};base64,${imageBase64}` } },
            ],
          },
        ],
      });
      const rawText = gwVision.text;

      let parsed: Record<string, unknown>;
      try {
        parsed = extractJsonObject(rawText) as Record<string, unknown>;
      } catch {
        const cleanLines = rawText
          .split('\n')
          .map((l) => l.replace(/^[-*•\d.)\s]+/, '').trim())
          .filter((l) => l.length > 8);
        parsed = {
          summary: cleanLines[0] || rawText.trim().slice(0, 320) || 'Screen snapshot analyzed.',
          observations: cleanLines.slice(1, 4),
          nextActions: cleanLines.slice(4, 7).length > 0 ? cleanLines.slice(4, 7) : ['Switch focus mode to Trading Chart & Levels Vision and re-analyze for exact levels.'],
          workflowTitle: isTradingMode ? 'Chart Trade Plan' : 'Screen Copilot Action Plan',
          workflowSteps: cleanLines.slice(1, 4),
          ...(isTradingMode
            ? {
                tradeRead: {
                  bias: 'Stand Aside',
                  convictionPct: 50,
                  setupGrade: 'Wait',
                  entryZone: 'Review chart notes below',
                  invalidation: 'Below nearest swing pivot',
                  targets: 'Nearest key S/R zone',
                  ifThenPlan: (cleanLines[0] || 'Confirm structure on your chart before entering.').slice(0, 260),
                  trapWarning: 'Fallback text read used — click Analyze Frame Now again for full structured levels.',
                },
              }
            : {}),
        };
      }
      if (isTradingMode && parsed.tradeRead && typeof parsed.tradeRead === 'object') {
        const tr = parsed.tradeRead as Record<string, unknown>;
        const rawConviction = Number(tr.convictionPct);
        parsed.tradeRead = {
          bias: String(tr.bias || 'Stand Aside').slice(0, 40),
          convictionPct: Number.isFinite(rawConviction)
            ? Math.max(0, Math.min(100, Math.round(rawConviction)))
            : 50,
          setupGrade: String(tr.setupGrade || 'Wait').slice(0, 10),
          entryZone: String(tr.entryZone || 'Wait for clear level').slice(0, 180),
          invalidation: String(tr.invalidation || 'Below nearest structural pivot').slice(0, 180),
          targets: String(tr.targets || 'Nearest range edge / liquidity zone').slice(0, 180),
          ifThenPlan: String(tr.ifThenPlan || '').slice(0, 320),
          trapWarning: String(tr.trapWarning || '').slice(0, 320),
        };
      }
      recordCompletedUsage(guard, {
        endpoint: '/api/ai/analyze-screen',
        provider: gwVision.provider,
        usedFallback: gwVision.fallbackUsed,
      });
      res.json(parsed);
    } catch (err) {
      analyticsTracker.recordError();
      const { status, message } = formatProviderError(err, config);
      res.status(status).json({ error: message });
    }
  });

  // 15. Notes & Specialist Colleague Assist (Summarize, Action Items, Polish, Critique)
  app.post('/api/ai/workspace-assist', async (req: Request, res: Response) => {
    const config = getProviderConfig();
    try {
      const guard = await authorizeAiRequest(req, res, 'analysis');
      if (!guard) return;

      const { role, title, content, personalization } = req.body as {
        role?: 'summarizer' | 'actions' | 'editor' | 'critic';
        title?: string;
        content?: string;
        personalization?: PersonalizationConfig;
      };

      if (!content || !content.trim()) {
        res.status(400).json({ error: 'Write some note content first.' });
        return;
      }

      const roleInstructions: Record<string, string> = {
        summarizer: 'Act as the Summarizer colleague: produce a sharp executive summary and 3-5 key takeaways.',
        actions: 'Act as the Planner colleague: extract concrete, ordered next action items ready to turn into a workflow.',
        editor: 'Act as the Editor colleague: rewrite and elevate this note into crisp, structured, client-ready prose.',
        critic: 'Act as the Critic colleague: point out blind spots, assumptions, risks, and 3 questions to resolve next.',
      };

      const systemInstruction = buildPersonalizedSystemInstruction(
        BRIVS_SYSTEM_INSTRUCTION,
        personalization
      );
      const prompt = `${roleInstructions[role || 'summarizer'] || roleInstructions.summarizer}

Note Title: ${title?.trim().slice(0, 200) || 'Untitled Note'}
Note Content:
${content.trim().slice(0, 14000)}

Respond strictly with valid JSON matching this shape:
{
  "result": "markdown formatted output",
  "steps": ["optional short action item 1", "optional short action item 2"]
}`;

      const rawText = await runTextWithFallback({
        geminiRun: async (ai) => {
          const interaction = await ai.interactions.create({
            model: 'gemini-4-hydrogen',
            input: prompt,
            system_instruction: systemInstruction,
            store: false,
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema: {
                type: 'object',
                properties: {
                  result: { type: 'string' },
                  steps: { type: 'array', items: { type: 'string' } },
                },
                required: ['result', 'steps'],
              },
            },
          });
          return interaction.output_text || '{}';
        },
        fallbackMessages: [
          { role: 'system', content: `${systemInstruction}\nReturn valid JSON only.` },
          { role: 'user', content: prompt },
        ],
        jsonMode: true,
      });

      const parsed = extractJsonObject<{ result?: string; steps?: string[] }>(rawText);
      recordCompletedUsage(guard);
      res.json({
        result: parsed.result || '',
        steps: Array.isArray(parsed.steps) ? parsed.steps : [],
      });
    } catch (err) {
      const { status, message } = formatProviderError(err, config);
      res.status(status).json({ error: message });
    }
  });

  // 16. AI Email & Outreach Studio
  app.post('/api/ai/draft-email', async (req: Request, res: Response) => {
    const config = getProviderConfig();
    try {
      const guard = await authorizeAiRequest(req, res, 'analysis');
      if (!guard) return;

      const {
        mode,
        recipientName,
        recipientContext,
        goal,
        tone,
        currentSubject,
        currentBody,
        personalization,
      } = req.body as {
        mode?: 'draft' | 'shorter' | 'warmer' | 'followup';
        recipientName?: string;
        recipientContext?: string;
        goal?: string;
        tone?: string;
        currentSubject?: string;
        currentBody?: string;
        personalization?: PersonalizationConfig;
      };

      const promptGoal = goal?.trim() || currentBody?.trim();
      if (!promptGoal) {
        res.status(400).json({ error: 'Describe the email goal or write a draft to refine.' });
        return;
      }

      const systemInstruction = buildPersonalizedSystemInstruction(
        BRIVS_SYSTEM_INSTRUCTION,
        personalization
      );

      const modeDirective =
        mode === 'shorter'
          ? 'Rewrite the existing email draft to be concise, punchy, and half the length while keeping all value.'
          : mode === 'warmer'
          ? 'Rewrite the existing email draft with a warmer, more personable, human-first tone.'
          : mode === 'followup'
          ? 'Write a polite, high-converting follow-up email plus a short 2nd touch (Day 5) option in the followUpNote field.'
          : 'Write a clear, natural, persuasive email tailored to the recipient and goal.';

      const prompt = `${modeDirective}
Recipient Name: ${recipientName?.trim().slice(0, 120) || 'Client / Contact'}
Recipient / Business Context: ${recipientContext?.trim().slice(0, 600) || 'General business contact'}
Email Goal: ${goal?.trim().slice(0, 1200) || 'Refine existing draft'}
Preferred Tone: ${tone?.trim().slice(0, 120) || 'Warm, clear, professional'}
${currentSubject ? `Current Subject: ${currentSubject.slice(0, 200)}` : ''}
${currentBody ? `Current Draft:\n${currentBody.slice(0, 4000)}` : ''}

Respond strictly with valid JSON matching this shape:
{
  "subject": "primary recommended subject line",
  "altSubjects": ["alternative subject 1", "alternative subject 2"],
  "body": "clean email body ready to send with greeting and sign-off",
  "followUpTip": "optional 1-2 sentence follow-up suggestion"
}`;

      const rawText = await runTextWithFallback({
        geminiRun: async (ai) => {
          const interaction = await ai.interactions.create({
            model: 'gemini-4-hydrogen',
            input: prompt,
            system_instruction: systemInstruction,
            store: false,
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema: {
                type: 'object',
                properties: {
                  subject: { type: 'string' },
                  altSubjects: { type: 'array', items: { type: 'string' } },
                  body: { type: 'string' },
                  followUpTip: { type: 'string' },
                },
                required: ['subject', 'altSubjects', 'body', 'followUpTip'],
              },
            },
          });
          return interaction.output_text || '{}';
        },
        fallbackMessages: [
          { role: 'system', content: `${systemInstruction}\nReturn valid JSON only.` },
          { role: 'user', content: prompt },
        ],
        jsonMode: true,
      });

      const parsed = extractJsonObject<{
        subject?: string;
        altSubjects?: string[];
        body?: string;
        followUpTip?: string;
      }>(rawText);
      recordCompletedUsage(guard);
      res.json({
        subject: parsed.subject || 'Following up',
        altSubjects: Array.isArray(parsed.altSubjects) ? parsed.altSubjects : [],
        body: parsed.body || '',
        followUpTip: parsed.followUpTip || '',
      });
    } catch (err) {
      const { status, message } = formatProviderError(err, config);
      res.status(status).json({ error: message });
    }
  });

  // 17. Executive Daily Brief (Synthesizes Notes, Workflows, Clients & Trades)
  app.post('/api/ai/daily-brief', async (req: Request, res: Response) => {
    const config = getProviderConfig();
    try {
      const guard = await authorizeAiRequest(req, res, 'analysis');
      if (!guard) return;

      const { notes, workflows, clients, journalSummary, personalization } = req.body as {
        notes?: Array<{ title?: string; category?: string; snippet?: string }>;
        workflows?: Array<{ title?: string; pendingSteps?: string[] }>;
        clients?: Array<{ name?: string; stage?: string; nextFollowUp?: string }>;
        journalSummary?: Record<string, unknown>;
        personalization?: PersonalizationConfig;
      };

      const systemInstruction = buildPersonalizedSystemInstruction(
        BRIVS_SYSTEM_INSTRUCTION,
        personalization
      );

      const prompt = `Prepare an executive Daily Brief (like an AI Chief of Staff / Foundable brief) based on the user's live workspace snapshot.

Notes (${Array.isArray(notes) ? notes.length : 0}):
${JSON.stringify((notes || []).slice(0, 10), null, 2).slice(0, 3000)}

Active Workflows (${Array.isArray(workflows) ? workflows.length : 0}):
${JSON.stringify((workflows || []).slice(0, 8), null, 2).slice(0, 3000)}

Clients & Leads (${Array.isArray(clients) ? clients.length : 0}):
${JSON.stringify((clients || []).slice(0, 12), null, 2).slice(0, 3000)}

Trading Journal Snapshot:
${JSON.stringify(journalSummary || {}, null, 2).slice(0, 1500)}

Respond strictly with valid JSON matching this shape:
{
  "headline": "concise 1-sentence brief focus",
  "briefMarkdown": "structured markdown brief with Priorities, Client Outreach, and Execution Focus",
  "topPriorities": ["priority 1", "priority 2", "priority 3"]
}`;

      const rawText = await runTextWithFallback({
        geminiRun: async (ai) => {
          const interaction = await ai.interactions.create({
            model: 'gemini-4-hydrogen',
            input: prompt,
            system_instruction: systemInstruction,
            store: false,
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema: {
                type: 'object',
                properties: {
                  headline: { type: 'string' },
                  briefMarkdown: { type: 'string' },
                  topPriorities: { type: 'array', items: { type: 'string' } },
                },
                required: ['headline', 'briefMarkdown', 'topPriorities'],
              },
            },
          });
          return interaction.output_text || '{}';
        },
        fallbackMessages: [
          { role: 'system', content: `${systemInstruction}\nReturn valid JSON only.` },
          { role: 'user', content: prompt },
        ],
        jsonMode: true,
      });

      const parsed = extractJsonObject<{
        headline?: string;
        briefMarkdown?: string;
        topPriorities?: string[];
      }>(rawText);
      recordCompletedUsage(guard);
      res.json({
        headline: parsed.headline || 'Daily Workspace Brief',
        briefMarkdown: parsed.briefMarkdown || '',
        topPriorities: Array.isArray(parsed.topPriorities) ? parsed.topPriorities : [],
      });
    } catch (err) {
      const { status, message } = formatProviderError(err, config);
      res.status(status).json({ error: message });
    }
  });

  // 18. Screen Copilot — Interactive Follow-Up Q&A on Active Frame
  app.post('/api/ai/screen-followup', async (req: Request, res: Response) => {
    const config = getProviderConfig();
    try {
      const guard = await authorizeAiRequest(req, res, 'analysis');
      if (!guard) return;

      const { imageBase64, mimeType, question, priorSummary, goal } = req.body as {
        imageBase64?: string;
        mimeType?: string;
        question?: string;
        priorSummary?: string;
        goal?: string;
      };

      const cleanQ = typeof question === 'string' ? question.trim() : '';
      if (!cleanQ) {
        res.status(400).json({ error: 'Ask a question about the captured screen.' });
        return;
      }

      const promptText = `The user is asking a follow-up question about the active screen/screenshot.
Prior Observation: ${priorSummary?.trim().slice(0, 600) || 'Screen captured'}
User Goal: ${goal?.trim().slice(0, 400) || 'General assistance'}
Follow-up Question: ${cleanQ.slice(0, 1200)}

Give a clear, specific, actionable answer based directly on what is visible on screen.`;

      const hasImg = Boolean(imageBase64 && mimeType && mimeType.startsWith('image/'));

      const answer = await runTextWithFallback({
        geminiRun: async (ai) => {
          const interaction = await ai.interactions.create({
            model: 'gemini-4-hydrogen',
            input: hasImg
              ? [
                  { type: 'image', mime_type: mimeType!, data: imageBase64! },
                  { type: 'text', text: promptText },
                ]
              : promptText,
            system_instruction: BRIVS_SYSTEM_INSTRUCTION,
            store: false,
          });
          return interaction.output_text || '';
        },
        fallbackMessages: [
          { role: 'system', content: BRIVS_SYSTEM_INSTRUCTION },
          hasImg
            ? {
                role: 'user',
                content: [
                  { type: 'text', text: promptText },
                  { type: 'image_url', image_url: { url: `data:${mimeType};base64,${imageBase64}` } },
                ],
              }
            : { role: 'user', content: promptText },
        ],
        ...(hasImg ? { visionImage: { mimeType: mimeType!, base64Data: imageBase64! } } : {}),
      });

      recordCompletedUsage(guard);
      res.json({ answer });
    } catch (err) {
      const { status, message } = formatProviderError(err, config);
      res.status(status).json({ error: message });
    }
  });


  // 20. Live Market OHLCV Chart & Search Proxy (Yahoo Finance public API — no key required)
  const symbolSearchCache = new Map<string, { ts: number; results: Array<Record<string, unknown>> }>();

  async function fetchYahooChartCandles(symbolRaw: string, range = '3mo', interval = '1d') {
    const cleanSymbol = normalizeSymbolInput(symbolRaw);
    if (!cleanSymbol) {
      throw new Error('Enter a valid ticker symbol (e.g. SPY, NVDA, BTC-USD, EURUSD, GC=F).');
    }
    const allowedRanges = new Set(['1d', '5d', '1mo', '3mo', '6mo', '1y', '2y', '5y']);
    const allowedIntervals = new Set(['5m', '15m', '1h', '1d', '1wk', '1mo']);
    const safeRange = allowedRanges.has(range) ? range : '3mo';
    const safeInterval = allowedIntervals.has(interval) ? interval : '1d';
    const freshTtlMs = getMarketFreshTtlMs(safeInterval);
    const cacheKey = `${cleanSymbol}:${safeRange}:${safeInterval}`;
    const cached = marketChartCache.get(cacheKey);
    if (cached && Date.now() - cached.ts < freshTtlMs) {
      return cached.data as {
        symbol: string;
        shortName: string;
        currency: string;
        exchangeName: string;
        regularMarketPrice: number;
        regularMarketChangePercent: number;
        candles: MarketCandle[];
        fetchedAt?: string;
        cacheTtlSec?: number;
        stale?: boolean;
        staleAsOf?: string;
      };
    }

    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(cleanSymbol)}?range=${safeRange}&interval=${safeInterval}`;
    let response: globalThis.Response;
    try {
      response = await marketSemaphore.run(() =>
        fetch(url, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (compatible; BRIVS-Market-Client/1.0)',
            Accept: 'application/json',
          },
          signal: AbortSignal.timeout(MARKET_DATA_TIMEOUT_MS),
        })
      );
    } catch (fetchErr) {
      if (cached && Date.now() - cached.ts < MARKET_STALE_TTL_MS) {
        return {
          ...(cached.data as {
            symbol: string;
            shortName: string;
            currency: string;
            exchangeName: string;
            regularMarketPrice: number;
            regularMarketChangePercent: number;
            candles: MarketCandle[];
          }),
          stale: true,
          staleAsOf: new Date(cached.ts).toISOString(),
        };
      }
      throw new Error(fetchErr instanceof Error ? fetchErr.message : `Market data request timed out for ${cleanSymbol}.`);
    }
    if (!response.ok) {
      if (cached && Date.now() - cached.ts < MARKET_STALE_TTL_MS) {
        return {
          ...(cached.data as {
            symbol: string;
            shortName: string;
            currency: string;
            exchangeName: string;
            regularMarketPrice: number;
            regularMarketChangePercent: number;
            candles: MarketCandle[];
          }),
          stale: true,
          staleAsOf: new Date(cached.ts).toISOString(),
        };
      }
      throw new Error(`Could not fetch live quote for ${cleanSymbol} (${response.status}).`);
    }
    const payload = (await response.json()) as {
      chart?: {
        result?: Array<{
          meta?: {
            symbol?: string;
            shortName?: string;
            longName?: string;
            currency?: string;
            exchangeName?: string;
            regularMarketPrice?: number;
            regularMarketChangePercent?: number;
            chartPreviousClose?: number;
          };
          timestamp?: number[];
          indicators?: {
            quote?: Array<{
              open?: Array<number | null>;
              high?: Array<number | null>;
              low?: Array<number | null>;
              close?: Array<number | null>;
              volume?: Array<number | null>;
            }>;
          };
        }>;
        error?: { description?: string } | null;
      };
    };

    const result = payload.chart?.result?.[0];
    if (!result) {
      throw new Error(payload.chart?.error?.description || `No chart data returned for ${cleanSymbol}.`);
    }

    const timestamps = result.timestamp || [];
    const q = result.indicators?.quote?.[0] || {};
    const candles: MarketCandle[] = [];

    for (let i = 0; i < timestamps.length; i++) {
      const c = q.close?.[i];
      if (typeof c !== 'number' || !Number.isFinite(c) || c <= 0) continue;
      const o = typeof q.open?.[i] === 'number' && Number.isFinite(q.open[i]) ? q.open[i]! : c;
      const h = typeof q.high?.[i] === 'number' && Number.isFinite(q.high[i]) ? q.high[i]! : Math.max(o, c);
      const l = typeof q.low?.[i] === 'number' && Number.isFinite(q.low[i]) ? q.low[i]! : Math.min(o, c);
      const v = typeof q.volume?.[i] === 'number' && Number.isFinite(q.volume[i]) ? Math.max(0, q.volume[i]!) : 0;
      const d = new Date(timestamps[i] * 1000);
      const dateStr =
        safeInterval === '5m' || safeInterval === '15m' || safeInterval === '1h'
          ? `${d.toISOString().slice(0, 10)} ${d.toISOString().slice(11, 16)}`
          : safeInterval === '1mo'
          ? d.toISOString().slice(0, 7)
          : d.toISOString().slice(0, 10);
      candles.push({
        date: dateStr,
        open: Number(o.toFixed(4)),
        high: Number(h.toFixed(4)),
        low: Number(l.toFixed(4)),
        close: Number(c.toFixed(4)),
        volume: Math.round(v),
      });
    }

    if (candles.length < 5) {
      throw new Error(`Not enough live sessions returned for ${cleanSymbol}.`);
    }

    const lastClose = candles[candles.length - 1].close;
    const prevClose =
      typeof result.meta?.chartPreviousClose === 'number' && result.meta.chartPreviousClose > 0
        ? result.meta.chartPreviousClose
        : candles[0].close;
    const computedChangePct =
      typeof result.meta?.regularMarketChangePercent === 'number' &&
      Number.isFinite(result.meta.regularMarketChangePercent)
        ? result.meta.regularMarketChangePercent
        : ((lastClose - prevClose) / prevClose) * 100;

    const fetchedAt = new Date().toISOString();
    const chartResult = {
      symbol: result.meta?.symbol || cleanSymbol,
      shortName: result.meta?.shortName || result.meta?.longName || cleanSymbol,
      currency: result.meta?.currency || 'USD',
      exchangeName: result.meta?.exchangeName || '',
      regularMarketPrice: result.meta?.regularMarketPrice ?? lastClose,
      regularMarketChangePercent: Number(computedChangePct.toFixed(2)),
      candles,
      dataAsOf: candles[candles.length - 1]?.date || fetchedAt.slice(0, 10),
      fetchedAt,
      cacheTtlSec: Math.round(freshTtlMs / 1000),
    };
    marketChartCache.set(cacheKey, { ts: Date.now(), data: chartResult });
    if (marketChartCache.size > 300) {
      const oldest = marketChartCache.keys().next().value;
      if (oldest) marketChartCache.delete(oldest);
    }
    trackRecord.scoreAgainstPrice(chartResult.symbol, chartResult.regularMarketPrice);
    return chartResult;
  }

  app.get('/api/market/track-record', async (req: Request, res: Response) => {
    let tier: EffectiveTier = 'Guest';
    if (req.headers.authorization) {
      try {
        const verified = await verifyFirebaseBearerToken(req.headers.authorization);
        if (verified) {
          const resolved = await resolveVerifiedUserTier(verified);
          tier = resolved.tier;
        }
      } catch {
        tier = 'Guest';
      }
    }
    const planKey = normalizePlanKey(tier);
    const access = resolveTrackRecordAccess(planKey);
    const symbol = typeof req.query.symbol === 'string' && req.query.symbol.trim()
      ? normalizeSymbolInput(req.query.symbol)
      : undefined;
    const timeframe = typeof req.query.timeframe === 'string' && req.query.timeframe.trim()
      ? req.query.timeframe.trim()
      : undefined;
    const rawOutcome = typeof req.query.outcome === 'string' ? req.query.outcome.trim().toLowerCase() : 'all';
    const outcome: TrackOutcome | 'all' =
      rawOutcome === 'hit' || rawOutcome === 'miss' || rawOutcome === 'pending' || rawOutcome === 'neutral'
        ? rawOutcome
        : 'all';

    const summary = trackRecord.summary({
      symbol,
      timeframe,
      outcome,
      limit: access.rowLimit,
      includeBreakdowns: access.includeBreakdowns,
    });

    res.json({
      ok: true,
      tier: planKey,
      accessLevel: access.accessLevel,
      canRescore: access.canRescore,
      canExport: access.canExport,
      ...summary,
    });
  });

  app.post('/api/market/track-record/rescore', async (req: Request, res: Response) => {
    const ipCheck = publicIpLimiter.check(`track-rescore:${req.ip || 'unknown'}`, 8, 60_000);
    if (!ipCheck.allowed) {
      res.setHeader('Retry-After', String(ipCheck.retryAfterSec));
      res.status(429).json({ error: 'Please wait a moment before re-scoring again.' });
      return;
    }
    let tier: EffectiveTier = 'Guest';
    if (req.headers.authorization) {
      try {
        const verified = await verifyFirebaseBearerToken(req.headers.authorization);
        if (verified) {
          const resolved = await resolveVerifiedUserTier(verified);
          tier = resolved.tier;
        }
      } catch {
        tier = 'Guest';
      }
    }
    const planKey = normalizePlanKey(tier);
    const access = resolveTrackRecordAccess(planKey);
    if (!access.canRescore) {
      res.status(403).json({
        error: 'Live batch re-scoring is included on Pro, Ultimate, and Admin plans.',
        upgradeRequired: true,
      });
      return;
    }

    const extraSymbols = Array.isArray(req.body?.symbols)
      ? req.body.symbols
          .filter((s: unknown): s is string => typeof s === 'string' && s.trim().length > 0)
          .map((s: string) => normalizeSymbolInput(s))
      : [];
    const targetSymbols = Array.from(new Set([...trackRecord.getTrackedSymbols(12), ...extraSymbols])).slice(0, 14);
    const quotes: Record<string, number> = {};

    await Promise.all(
      targetSymbols.map(async (sym) => {
        try {
          const result = await fetchYahooChartCandles(sym, '5d', '1d');
          const price = Number(result.regularMarketPrice);
          if (Number.isFinite(price) && price > 0) {
            quotes[String(result.symbol || sym).toUpperCase()] = price;
          }
        } catch {
          // Keep previously scored prices if a single symbol quote fails
        }
      })
    );

    const summary = trackRecord.summary({
      limit: access.rowLimit,
      includeBreakdowns: access.includeBreakdowns,
    });

    res.json({
      ok: true,
      tier: planKey,
      accessLevel: access.accessLevel,
      canRescore: access.canRescore,
      canExport: access.canExport,
      quotes,
      updatedSymbols: Object.keys(quotes).length,
      ...summary,
    });
  });

  app.get('/api/market/search', async (req: Request, res: Response) => {
    const ipCheck = publicIpLimiter.check(`market-search:${req.ip || 'unknown'}`, 45, 60_000);
    if (!ipCheck.allowed) {
      res.setHeader('Retry-After', String(ipCheck.retryAfterSec));
      res.status(429).json({ error: 'Search rate limit reached. Please wait a few seconds.' });
      return;
    }
    try {
      const q = String(req.query.q || '').trim();
      if (!q) {
        res.json({ results: [] });
        return;
      }
      const cacheKey = q.toLowerCase().slice(0, 40);
      const cached = symbolSearchCache.get(cacheKey);
      if (cached && Date.now() - cached.ts < 60_000) {
        res.json({ results: cached.results });
        return;
      }
      const url = `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(q.slice(0, 40))}&quotesCount=8&newsCount=0`;
      const response = await marketSemaphore.run(() =>
        fetch(url, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (compatible; BRIVS-Market-Client/1.0)',
            Accept: 'application/json',
          },
          signal: AbortSignal.timeout(6000),
        })
      );
      if (!response.ok) {
        res.status(502).json({ error: 'Symbol search is temporarily unavailable.' });
        return;
      }
      const payload = (await response.json()) as {
        quotes?: Array<{
          symbol?: string;
          shortname?: string;
          longname?: string;
          quoteType?: string;
          exchDisp?: string;
          exchange?: string;
        }>;
      };
      const results = (payload.quotes || [])
        .filter((item) => item.symbol && item.quoteType !== 'OPTION')
        .slice(0, 8)
        .map((item) => ({
          symbol: String(item.symbol),
          name: String(item.shortname || item.longname || item.symbol),
          type: String(item.quoteType || 'EQUITY'),
          exchange: String(item.exchDisp || item.exchange || ''),
        }));
      symbolSearchCache.set(cacheKey, { ts: Date.now(), results });
      if (symbolSearchCache.size > 100) {
        const oldestKey = symbolSearchCache.keys().next().value;
        if (oldestKey) symbolSearchCache.delete(oldestKey);
      }
      res.json({ results });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Search failed.' });
    }
  });

  app.get('/api/market/chart', async (req: Request, res: Response) => {
    const ipCheck = publicIpLimiter.check(`market-chart:${req.ip || 'unknown'}`, 120, 60_000);
    if (!ipCheck.allowed) {
      res.setHeader('Retry-After', String(ipCheck.retryAfterSec));
      res.status(429).json({ error: 'Chart rate limit reached. Please wait a few seconds.' });
      return;
    }
    try {
      const symbol = String(req.query.symbol || 'SPY');
      const range = String(req.query.range || '3mo');
      const interval = String(req.query.interval || '1d');
      const data = await fetchYahooChartCandles(symbol, range, interval);
      res.json(data);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to fetch market chart.' });
    }
  });

  app.get('/api/market/scanner', async (req: Request, res: Response) => {
    const ipCheck = publicIpLimiter.check(`market-scan:${req.ip || 'unknown'}`, 20, 60_000);
    if (!ipCheck.allowed) {
      res.setHeader('Retry-After', String(ipCheck.retryAfterSec));
      res.status(429).json({ error: 'Scanner rate limit reached. Please wait a few seconds.' });
      return;
    }
    try {
      const rawSymbols = String(req.query.symbols || 'SPY,QQQ,NVDA,AAPL,TSLA,BTC-USD');
      const symbols = rawSymbols
        .split(',')
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean)
        .slice(0, 10);

      const rows = await Promise.all(
        symbols.map(async (sym) => {
          try {
            const chart = await fetchYahooChartCandles(sym, '3mo', '1d');
            const summary = analyzeMarketData(chart.candles, chart.symbol);
            return {
              symbol: chart.symbol,
              price: chart.regularMarketPrice,
              dayChangePct: Number(chart.regularMarketChangePercent.toFixed(2)),
              periodChangePct: summary.periodChangePct,
              rsi14: summary.rsi14,
              sma20: summary.sma20,
              sma50: summary.sma50,
              volumeRatio: summary.volumeRatio,
              trendContext: summary.trendContext,
              sparkline: chart.candles.slice(-18).map((c) => Number(c.close.toFixed(4))),
              ok: true,
            };
          } catch (err) {
            return {
              symbol: sym,
              price: null,
              dayChangePct: null,
              periodChangePct: null,
              rsi14: null,
              sma20: null,
              sma50: null,
              volumeRatio: null,
              trendContext: err instanceof Error ? err.message : 'Unavailable',
              sparkline: [],
              ok: false,
            };
          }
        })
      );

      res.json({ rows });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Scanner failed.' });
    }
  });

  // Global Express error handler — keeps API errors as clean JSON and prevents crashes
  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    analyticsTracker.recordError();
    const message = err instanceof Error ? err.message : 'Unexpected server error.';
    console.error(`[BRIVS AI Error] ${req.method} ${req.path}:`, message);
    if (res.headersSent) {
      next(err);
      return;
    }
    if (req.path.startsWith('/api/')) {
      res.status(500).json({ error: 'Temporary server error. Please try again.' });
      return;
    }
    res.status(500).send('Temporary server error. Please refresh the page.');
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      plugins: [
        {
          name: 'brivs-disable-hmr-ws-client',
          enforce: 'post',
          transform(code, id) {
            if (id.includes('vite/dist/client/client.mjs')) {
              return code
                .replace('await wsTransport.connect(handlers);', 'return;')
                .replace('await wsTransport.disconnect();', 'return;')
                .replace('wsTransport.send(data);', 'return;');
            }
            return null;
          },
        },
      ],
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(
      express.static(distDir, {
        index: false,
        maxAge: '1y',
        immutable: true,
        setHeaders(res, filePath) {
          const normalizedPath = filePath.replace(/\\/g, '/');
          const baseName = path.basename(filePath);
          const isHashedAsset = normalizedPath.includes('/assets/');
          if (
            !isHashedAsset ||
            baseName === 'index.html' ||
            baseName === 'sw.js' ||
            baseName === 'registerSW.js' ||
            baseName === 'manifest.webmanifest'
          ) {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      })
    );
    app.get('*', (_req: Request, res: Response) => {
      const indexPath = path.join(distDir, 'index.html');
      if (fs.existsSync(indexPath)) {
        res.setHeader('Cache-Control', 'no-cache');
        res.sendFile(indexPath);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`BRIVS AI server running on http://0.0.0.0:${PORT}`);
  });

  // Prevent sporadic 502s behind Render / reverse proxy load balancers
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;

  let shuttingDown = false;
  const gracefulShutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    clearInterval(emailRetryTimer);
    console.log(`[BRIVS AI] Received ${signal}. Closing server gracefully...`);
    server.close(() => {
      console.log('[BRIVS AI] Server closed cleanly.');
      process.exit(0);
    });
    setTimeout(() => {
      console.error('[BRIVS AI] Forced exit after graceful shutdown timeout.');
      process.exit(1);
    }, 10_000).unref();
  };

  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
  process.on('SIGINT', () => gracefulShutdown('SIGINT'));

  process.on('unhandledRejection', (reason) => {
    analyticsTracker.recordError();
    console.error('[BRIVS AI] Unhandled promise rejection (server kept alive):', reason);
  });

  process.on('uncaughtException', (err) => {
    analyticsTracker.recordError();
    console.error('[BRIVS AI] Uncaught exception:', err);
    gracefulShutdown('uncaughtException');
  });
}

startServer().catch((err) => {
  console.error('Failed to start BRIVS AI server:', err);
  process.exit(1);
});
