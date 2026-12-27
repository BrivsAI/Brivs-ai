import { PLAN_CONFIG } from '../shared/plans.ts';

export type EffectiveTier = 'Guest' | 'Free' | 'Standard' | 'Starter' | 'Pro' | 'Ultimate' | 'Team' | 'Admin';
export type UsageKind = 'message' | 'analysis';

export interface TierLimits {
  maxPerMinute: number;
  monthlyMessages: number;
  monthlyAnalyses: number;
}

export const TIER_LIMITS: Record<EffectiveTier, TierLimits> = {
  Guest: {
    maxPerMinute: PLAN_CONFIG.Guest.maxPerMinute,
    monthlyMessages: PLAN_CONFIG.Guest.monthlyMessages,
    monthlyAnalyses: PLAN_CONFIG.Guest.monthlyAnalyses,
  },
  Free: {
    maxPerMinute: PLAN_CONFIG.Free.maxPerMinute,
    monthlyMessages: PLAN_CONFIG.Free.monthlyMessages,
    monthlyAnalyses: PLAN_CONFIG.Free.monthlyAnalyses,
  },
  Standard: {
    maxPerMinute: PLAN_CONFIG.Standard.maxPerMinute,
    monthlyMessages: PLAN_CONFIG.Standard.monthlyMessages,
    monthlyAnalyses: PLAN_CONFIG.Standard.monthlyAnalyses,
  },
  Starter: {
    maxPerMinute: PLAN_CONFIG.Standard.maxPerMinute,
    monthlyMessages: PLAN_CONFIG.Standard.monthlyMessages,
    monthlyAnalyses: PLAN_CONFIG.Standard.monthlyAnalyses,
  },
  Pro: {
    maxPerMinute: PLAN_CONFIG.Pro.maxPerMinute,
    monthlyMessages: PLAN_CONFIG.Pro.monthlyMessages,
    monthlyAnalyses: PLAN_CONFIG.Pro.monthlyAnalyses,
  },
  Ultimate: {
    maxPerMinute: PLAN_CONFIG.Ultimate.maxPerMinute,
    monthlyMessages: PLAN_CONFIG.Ultimate.monthlyMessages,
    monthlyAnalyses: PLAN_CONFIG.Ultimate.monthlyAnalyses,
  },
  Team: {
    maxPerMinute: PLAN_CONFIG.Team.maxPerMinute,
    monthlyMessages: PLAN_CONFIG.Team.monthlyMessages,
    monthlyAnalyses: PLAN_CONFIG.Team.monthlyAnalyses,
  },
  Admin: {
    maxPerMinute: PLAN_CONFIG.Admin.maxPerMinute,
    monthlyMessages: PLAN_CONFIG.Admin.monthlyMessages,
    monthlyAnalyses: PLAN_CONFIG.Admin.monthlyAnalyses,
  },
};

export const ADMIN_EMAIL = 'azelaicacid14@gmail.com';
export const PROVISIONAL_PASS_WINDOW_MS = 24 * 60 * 60 * 1000;

export function resolveEffectiveTier(params: {
  isAuthenticated: boolean;
  email?: string;
  emailVerified?: boolean;
  plan?: string;
  subscriptionStatus?: string;
  stripePlan?: string;
  stripeStatus?: string;
  pendingRequestStatus?: string;
  pendingCreatedAtMs?: number;
  now?: number;
}): EffectiveTier {
  if (!params.isAuthenticated) {
    return 'Guest';
  }
  if (
    params.emailVerified &&
    params.email &&
    params.email.toLowerCase() === ADMIN_EMAIL
  ) {
    return 'Admin';
  }

  // Verified Stripe active subscription grants access immediately
  const normalizedStripePlan = params.stripePlan === 'Starter' ? 'Standard' : params.stripePlan;
  const isPaidStripePlan =
    normalizedStripePlan === 'Standard' ||
    normalizedStripePlan === 'Pro' ||
    normalizedStripePlan === 'Ultimate' ||
    normalizedStripePlan === 'Team';
  if (
    (params.stripeStatus === 'active' || params.stripeStatus === 'trialing') &&
    isPaidStripePlan
  ) {
    return normalizedStripePlan as EffectiveTier;
  }

  const normalizedPlan = params.plan === 'Starter' ? 'Standard' : params.plan;
  const isPaidPlan =
    normalizedPlan === 'Standard' ||
    normalizedPlan === 'Pro' ||
    normalizedPlan === 'Ultimate' ||
    normalizedPlan === 'Team';

  if (params.subscriptionStatus === 'active' && isPaidPlan) {
    return normalizedPlan as EffectiveTier;
  }

  if (
    params.subscriptionStatus === 'pending' &&
    params.pendingRequestStatus === 'pending' &&
    isPaidPlan &&
    typeof params.pendingCreatedAtMs === 'number' &&
    Number.isFinite(params.pendingCreatedAtMs)
  ) {
    const now = params.now ?? Date.now();
    const ageMs = now - params.pendingCreatedAtMs;
    if (ageMs >= -60_000 && ageMs <= PROVISIONAL_PASS_WINDOW_MS) {
      return normalizedPlan as EffectiveTier;
    }
  }

  return 'Free';
}

export interface RateCheckResult {
  allowed: boolean;
  status: number;
  error?: string;
}

export class UsageLimiter {
  private readonly minuteBuckets = new Map<string, number[]>();
  private readonly usageLedger = new Map<string, { messages: number; analyses: number; resetAt: number }>();

  checkAndConsumeBurst(key: string, maxPerMinute: number, now = Date.now()): RateCheckResult {
    const windowStart = now - 60_000;
    const recent = (this.minuteBuckets.get(key) ?? []).filter((ts) => ts > windowStart);
    if (recent.length >= maxPerMinute) {
      return {
        allowed: false,
        status: 429,
        error: 'Too many requests in a short window. Please wait a few seconds and try again.',
      };
    }
    recent.push(now);
    this.minuteBuckets.set(key, recent);
    return { allowed: true, status: 200 };
  }

  checkQuota(params: {
    key: string;
    tier: EffectiveTier;
    kind: UsageKind;
    persistedMessages?: number;
    persistedAnalyses?: number;
    now?: number;
  }): RateCheckResult {
    const now = params.now ?? Date.now();
    const limits = TIER_LIMITS[params.tier];
    const current = this.getLedger(params.key, now);

    const usedMessages = Math.max(current.messages, params.persistedMessages ?? 0);
    const usedAnalyses = Math.max(current.analyses, params.persistedAnalyses ?? 0);

    if (params.kind === 'message' && usedMessages >= limits.monthlyMessages) {
      return {
        allowed: false,
        status: params.tier === 'Guest' ? 401 : 402,
        error:
          params.tier === 'Guest'
            ? 'Free guest preview limit reached. Sign in with Google to continue or unlock a membership in Plans & Usage.'
            : `You reached the ${limits.monthlyMessages} messages limit for the ${params.tier} plan. Upgrade in Plans & Usage to keep going.`,
      };
    }

    if (params.kind === 'analysis' && usedAnalyses >= limits.monthlyAnalyses) {
      return {
        allowed: false,
        status: params.tier === 'Guest' ? 401 : 402,
        error:
          params.tier === 'Guest'
            ? 'Free guest preview limit reached. Sign in with Google to continue or unlock a membership in Plans & Usage.'
            : `You reached the ${limits.monthlyAnalyses} deep analyses limit for the ${params.tier} plan. Upgrade in Plans & Usage to keep going.`,
      };
    }

    return { allowed: true, status: 200 };
  }

  recordUsage(key: string, kind: UsageKind, now = Date.now()): void {
    const entry = this.getLedger(key, now);
    if (kind === 'message') {
      entry.messages += 1;
    } else {
      entry.analyses += 1;
    }
    this.usageLedger.set(key, entry);
  }

  private getLedger(key: string, now: number) {
    const existing = this.usageLedger.get(key);
    if (existing && existing.resetAt > now) {
      return existing;
    }
    const fresh = {
      messages: 0,
      analyses: 0,
      resetAt: now + 24 * 60 * 60 * 1000,
    };
    this.usageLedger.set(key, fresh);
    return fresh;
  }
}

export interface ServerAnalyticsSnapshot {
  startedAt: string;
  uptimeMinutes: number;
  totalAiRequests: number;
  totalMessages: number;
  totalAnalyses: number;
  totalFallbacks: number;
  totalErrors: number;
  providerHits: Record<'gemini' | 'groq' | 'openrouter', number>;
  topEndpoints: Array<{ endpoint: string; count: number }>;
  recentEvents: Array<{ at: string; tier: string; endpoint: string; provider: string }>;
}

export class ServerAnalyticsTracker {
  private readonly startedAtMs = Date.now();
  private totalAiRequests = 0;
  private totalMessages = 0;
  private totalAnalyses = 0;
  private totalFallbacks = 0;
  private totalErrors = 0;
  private readonly providerHits = { gemini: 0, groq: 0, openrouter: 0 };
  private readonly endpointCounts = new Map<string, number>();
  private readonly recentEvents: Array<{ at: string; tier: string; endpoint: string; provider: string }> = [];

  recordSuccess(params: {
    endpoint: string;
    tier: string;
    kind: UsageKind;
    provider: 'gemini' | 'groq' | 'openrouter';
    usedFallback?: boolean;
  }): void {
    this.totalAiRequests += 1;
    if (params.kind === 'message') this.totalMessages += 1;
    else this.totalAnalyses += 1;
    if (params.usedFallback) this.totalFallbacks += 1;
    this.providerHits[params.provider] += 1;
    this.endpointCounts.set(params.endpoint, (this.endpointCounts.get(params.endpoint) ?? 0) + 1);
    this.recentEvents.unshift({
      at: new Date().toISOString(),
      tier: params.tier,
      endpoint: params.endpoint,
      provider: params.provider,
    });
    if (this.recentEvents.length > 20) this.recentEvents.pop();
  }

  recordError(): void {
    this.totalErrors += 1;
  }

  snapshot(): ServerAnalyticsSnapshot {
    const topEndpoints = Array.from(this.endpointCounts.entries())
      .map(([endpoint, count]) => ({ endpoint, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 8);
    return {
      startedAt: new Date(this.startedAtMs).toISOString(),
      uptimeMinutes: Math.max(1, Math.round((Date.now() - this.startedAtMs) / 60_000)),
      totalAiRequests: this.totalAiRequests,
      totalMessages: this.totalMessages,
      totalAnalyses: this.totalAnalyses,
      totalFallbacks: this.totalFallbacks,
      totalErrors: this.totalErrors,
      providerHits: { ...this.providerHits },
      topEndpoints,
      recentEvents: [...this.recentEvents],
    };
  }
}
