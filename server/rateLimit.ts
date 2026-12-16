export type EffectiveTier = 'Guest' | 'Free' | 'Starter' | 'Pro' | 'Ultimate' | 'Admin';
export type UsageKind = 'message' | 'analysis';

export interface TierLimits {
  maxPerMinute: number;
  monthlyMessages: number;
  monthlyAnalyses: number;
}

export const TIER_LIMITS: Record<EffectiveTier, TierLimits> = {
  Guest: { maxPerMinute: 4, monthlyMessages: 5, monthlyAnalyses: 2 },
  Free: { maxPerMinute: 10, monthlyMessages: 12, monthlyAnalyses: 4 },
  Starter: { maxPerMinute: 20, monthlyMessages: 250, monthlyAnalyses: 40 },
  Pro: { maxPerMinute: 35, monthlyMessages: 1200, monthlyAnalyses: 200 },
  Ultimate: { maxPerMinute: 60, monthlyMessages: 5000, monthlyAnalyses: 1000 },
  Admin: { maxPerMinute: 120, monthlyMessages: 999999, monthlyAnalyses: 999999 },
};

export const ADMIN_EMAIL = 'azelaicacid14@gmail.com';
export const PROVISIONAL_PASS_WINDOW_MS = 24 * 60 * 60 * 1000;

export function resolveEffectiveTier(params: {
  isAuthenticated: boolean;
  email?: string;
  emailVerified?: boolean;
  plan?: string;
  subscriptionStatus?: string;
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
  const isPaidPlan =
    params.plan === 'Starter' || params.plan === 'Pro' || params.plan === 'Ultimate';

  if (params.subscriptionStatus === 'active' && isPaidPlan) {
    return params.plan as EffectiveTier;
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
      return params.plan as EffectiveTier;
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
