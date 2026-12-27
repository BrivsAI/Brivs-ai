import crypto from 'crypto';
import type { PaidPlanTier } from '../shared/plans.ts';

export interface StripeConfigStatus {
  configured: boolean;
  mode: 'test' | 'live' | 'unconfigured';
  webhookConfigured: boolean;
  pricesConfigured: Record<PaidPlanTier, boolean>;
}

export interface StripeWebhookEvent {
  id: string;
  type: string;
  created?: number;
  data?: {
    object?: Record<string, unknown>;
  };
}

export interface SubscriptionRecord {
  uid: string;
  email: string;
  stripeCustomerId?: string;
  stripeSubscriptionId?: string;
  plan: 'Free' | PaidPlanTier;
  status: 'trial' | 'active' | 'past_due' | 'canceled' | 'unpaid';
  currentPeriodEnd?: string;
  updatedAt: string;
}

export interface ReconciliationMismatch {
  uid: string;
  email: string;
  dbPlan: string;
  dbStatus: string;
  stripeStatus: string;
  reason: 'paid_missing_access' | 'access_without_active_subscription' | 'status_mismatch';
}

const STRIPE_API_BASE = 'https://api.stripe.com/v1';

export function getStripeConfigStatus(): StripeConfigStatus {
  const secret = process.env.STRIPE_SECRET_KEY?.trim() || '';
  const webhook = process.env.STRIPE_WEBHOOK_SECRET?.trim() || '';
  const mode: StripeConfigStatus['mode'] = secret.startsWith('sk_live_')
    ? 'live'
    : secret.startsWith('sk_test_')
    ? 'test'
    : 'unconfigured';
  return {
    configured: Boolean(
      secret &&
        (process.env.STRIPE_PRICE_STANDARD ||
          process.env.STRIPE_PRICE_PRO ||
          process.env.STRIPE_PRICE_ULTIMATE ||
          process.env.STRIPE_PRICE_TEAM)
    ),
    mode,
    webhookConfigured: Boolean(webhook),
    pricesConfigured: {
      Standard: Boolean(process.env.STRIPE_PRICE_STANDARD?.trim()),
      Pro: Boolean(process.env.STRIPE_PRICE_PRO?.trim()),
      Ultimate: Boolean(process.env.STRIPE_PRICE_ULTIMATE?.trim()),
      Team: Boolean(process.env.STRIPE_PRICE_TEAM?.trim()),
    },
  };
}

export function getStripePriceId(plan: PaidPlanTier): string | null {
  const envKey =
    plan === 'Standard'
      ? 'STRIPE_PRICE_STANDARD'
      : plan === 'Pro'
      ? 'STRIPE_PRICE_PRO'
      : plan === 'Team'
      ? 'STRIPE_PRICE_TEAM'
      : 'STRIPE_PRICE_ULTIMATE';
  const val = process.env[envKey]?.trim();
  return val || null;
}

export function mapStripePriceToPlan(priceId: string | undefined): PaidPlanTier | null {
  if (!priceId) return null;
  if (priceId === process.env.STRIPE_PRICE_STANDARD?.trim()) return 'Standard';
  if (priceId === process.env.STRIPE_PRICE_PRO?.trim()) return 'Pro';
  if (priceId === process.env.STRIPE_PRICE_ULTIMATE?.trim()) return 'Ultimate';
  if (priceId === process.env.STRIPE_PRICE_TEAM?.trim()) return 'Team';
  return null;
}

export function verifyStripeWebhookSignature(params: {
  rawBody: Buffer | string;
  signatureHeader: string | undefined;
  webhookSecret: string | undefined;
  toleranceSec?: number;
  nowSec?: number;
}): { valid: boolean; reason?: string } {
  const secret = params.webhookSecret?.trim();
  if (!secret) return { valid: false, reason: 'Webhook secret not configured.' };
  const header = params.signatureHeader?.trim();
  if (!header) return { valid: false, reason: 'Missing Stripe-Signature header.' };

  const parts = header.split(',').map((p) => p.trim());
  const tsPart = parts.find((p) => p.startsWith('t='));
  const v1Parts = parts.filter((p) => p.startsWith('v1=')).map((p) => p.slice(3));
  if (!tsPart || v1Parts.length === 0) {
    return { valid: false, reason: 'Malformed Stripe-Signature header.' };
  }
  const timestamp = Number(tsPart.slice(2));
  if (!Number.isFinite(timestamp)) {
    return { valid: false, reason: 'Invalid webhook timestamp.' };
  }

  const nowSec = params.nowSec ?? Math.floor(Date.now() / 1000);
  const tolerance = params.toleranceSec ?? 300;
  if (Math.abs(nowSec - timestamp) > tolerance) {
    return { valid: false, reason: 'Webhook timestamp outside tolerance window.' };
  }

  const bodyStr = Buffer.isBuffer(params.rawBody)
    ? params.rawBody.toString('utf8')
    : params.rawBody;
  const signedPayload = `${timestamp}.${bodyStr}`;
  const expectedHex = crypto.createHmac('sha256', secret).update(signedPayload, 'utf8').digest('hex');
  const expectedBuf = Buffer.from(expectedHex, 'hex');

  for (const sig of v1Parts) {
    try {
      const candidateBuf = Buffer.from(sig, 'hex');
      if (candidateBuf.length === expectedBuf.length && crypto.timingSafeEqual(candidateBuf, expectedBuf)) {
        return { valid: true };
      }
    } catch {
      // Try next signature candidate
    }
  }
  return { valid: false, reason: 'Webhook signature mismatch.' };
}

export class StripeBillingStore {
  private readonly processedEvents = new Map<string, number>();
  private readonly subscriptions = new Map<string, SubscriptionRecord>();
  private readonly webhookFailures: Array<{ at: string; eventId?: string; type?: string; error: string }> = [];
  private readonly maxEvents = 2000;

  markEventProcessed(eventId: string, now = Date.now()): boolean {
    if (this.processedEvents.has(eventId)) return false;
    if (this.processedEvents.size >= this.maxEvents) {
      const oldest = this.processedEvents.keys().next().value;
      if (oldest) this.processedEvents.delete(oldest);
    }
    this.processedEvents.set(eventId, now);
    return true;
  }

  upsertSubscription(rec: SubscriptionRecord): void {
    this.subscriptions.set(rec.uid, rec);
  }

  getSubscriptionByUid(uid: string): SubscriptionRecord | undefined {
    return this.subscriptions.get(uid);
  }

  getSubscriptionByCustomer(customerId: string): SubscriptionRecord | undefined {
    for (const rec of this.subscriptions.values()) {
      if (rec.stripeCustomerId === customerId) return rec;
    }
    return undefined;
  }

  getSubscriptionByEmail(email: string): SubscriptionRecord | undefined {
    const target = email.trim().toLowerCase();
    if (!target) return undefined;
    for (const rec of this.subscriptions.values()) {
      if (rec.email.toLowerCase() === target) return rec;
    }
    return undefined;
  }

  recordWebhookFailure(error: string, eventId?: string, type?: string): void {
    this.webhookFailures.unshift({
      at: new Date().toISOString(),
      eventId,
      type,
      error: error.slice(0, 220),
    });
    if (this.webhookFailures.length > 50) this.webhookFailures.pop();
  }

  getSummary() {
    let activeCount = 0;
    let pastDueCount = 0;
    for (const rec of this.subscriptions.values()) {
      if (rec.status === 'active') activeCount += 1;
      if (rec.status === 'past_due' || rec.status === 'unpaid') pastDueCount += 1;
    }
    return {
      trackedSubscriptions: this.subscriptions.size,
      activeCount,
      pastDueCount,
      processedEvents: this.processedEvents.size,
      recentWebhookFailures: this.webhookFailures.slice(0, 10),
    };
  }

  listAll(): SubscriptionRecord[] {
    return Array.from(this.subscriptions.values());
  }
}

export function reconcileSubscriptions(params: {
  dbUsers: Array<{ uid: string; email: string; plan: string; subscriptionStatus?: string }>;
  stripeSubs: Array<{ uid?: string; customerId: string; email?: string; status: string; plan?: string }>;
}): ReconciliationMismatch[] {
  const mismatches: ReconciliationMismatch[] = [];
  const stripeByUid = new Map<string, { status: string; plan?: string }>();
  const stripeByEmail = new Map<string, { status: string; plan?: string }>();

  for (const s of params.stripeSubs) {
    if (s.uid) stripeByUid.set(s.uid, s);
    if (s.email) stripeByEmail.set(s.email.toLowerCase(), s);
  }

  for (const u of params.dbUsers) {
    const dbStatus = u.subscriptionStatus || 'trial';
    const match = stripeByUid.get(u.uid) || stripeByEmail.get(u.email.toLowerCase());
    const dbHasPaid = u.plan !== 'Free' && dbStatus === 'active';
    const stripeActive = match?.status === 'active' || match?.status === 'trialing';

    if (stripeActive && !dbHasPaid) {
      mismatches.push({
        uid: u.uid,
        email: u.email,
        dbPlan: u.plan,
        dbStatus,
        stripeStatus: match?.status || 'active',
        reason: 'paid_missing_access',
      });
    } else if (dbHasPaid && match && !stripeActive) {
      mismatches.push({
        uid: u.uid,
        email: u.email,
        dbPlan: u.plan,
        dbStatus,
        stripeStatus: match.status,
        reason: 'access_without_active_subscription',
      });
    } else if (match && dbStatus === 'active' && match.plan && match.plan !== u.plan) {
      mismatches.push({
        uid: u.uid,
        email: u.email,
        dbPlan: u.plan,
        dbStatus,
        stripeStatus: `${match.status}:${match.plan}`,
        reason: 'status_mismatch',
      });
    }
  }
  return mismatches;
}

export async function createStripeCheckoutSession(params: {
  uid: string;
  email: string;
  plan: PaidPlanTier;
  baseUrl: string;
}): Promise<{ url: string; sessionId: string }> {
  const secret = process.env.STRIPE_SECRET_KEY?.trim();
  const priceId = getStripePriceId(params.plan);
  if (!secret || !priceId) {
    throw new Error('Hosted card checkout is not configured yet. Set STRIPE_SECRET_KEY and STRIPE_PRICE_* env vars.');
  }

  const form = new URLSearchParams();
  form.set('mode', 'subscription');
  form.set('customer_email', params.email);
  form.set('client_reference_id', params.uid);
  form.set('line_items[0][price]', priceId);
  form.set('line_items[0][quantity]', '1');
  form.set('metadata[uid]', params.uid);
  form.set('metadata[plan]', params.plan);
  form.set('subscription_data[metadata][uid]', params.uid);
  form.set('subscription_data[metadata][plan]', params.plan);
  form.set('success_url', `${params.baseUrl}/?view=plans&checkout=success`);
  form.set('cancel_url', `${params.baseUrl}/?view=plans&checkout=canceled`);

  const res = await fetch(`${STRIPE_API_BASE}/checkout/sessions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${secret}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: form.toString(),
    signal: AbortSignal.timeout(10_000),
  });

  const data = (await res.json()) as { id?: string; url?: string; error?: { message?: string } };
  if (!res.ok || !data.url || !data.id) {
    throw new Error(data.error?.message || `Stripe Checkout failed (${res.status}).`);
  }
  return { url: data.url, sessionId: data.id };
}

export async function createStripePortalSession(params: {
  customerId: string;
  baseUrl: string;
}): Promise<{ url: string }> {
  const secret = process.env.STRIPE_SECRET_KEY?.trim();
  if (!secret) {
    throw new Error('Billing portal is not configured yet.');
  }
  const form = new URLSearchParams();
  form.set('customer', params.customerId);
  form.set('return_url', `${params.baseUrl}/?view=plans`);

  const res = await fetch(`${STRIPE_API_BASE}/billing_portal/sessions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${secret}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: form.toString(),
    signal: AbortSignal.timeout(10_000),
  });
  const data = (await res.json()) as { url?: string; error?: { message?: string } };
  if (!res.ok || !data.url) {
    throw new Error(data.error?.message || `Stripe Portal failed (${res.status}).`);
  }
  return { url: data.url };
}

export async function fetchStripeActiveSubscriptions(): Promise<
  Array<{ uid?: string; customerId: string; email?: string; status: string; plan?: string }>
> {
  const secret = process.env.STRIPE_SECRET_KEY?.trim();
  if (!secret) return [];
  const res = await fetch(`${STRIPE_API_BASE}/subscriptions?limit=100&status=all`, {
    headers: { Authorization: `Bearer ${secret}` },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) {
    throw new Error(`Stripe subscriptions fetch failed (${res.status}).`);
  }
  const payload = (await res.json()) as {
    data?: Array<{
      customer?: string;
      status?: string;
      metadata?: { uid?: string; plan?: string };
      items?: { data?: Array<{ price?: { id?: string } }> };
    }>;
  };
  return (payload.data || []).map((sub) => {
    const priceId = sub.items?.data?.[0]?.price?.id;
    return {
      uid: sub.metadata?.uid,
      customerId: String(sub.customer || ''),
      status: String(sub.status || 'unknown'),
      plan: sub.metadata?.plan || mapStripePriceToPlan(priceId) || undefined,
    };
  });
}

export async function fetchStripeSubscriptionForUser(params: {
  uid: string;
  email: string;
}): Promise<SubscriptionRecord | null> {
  const secret = process.env.STRIPE_SECRET_KEY?.trim();
  const cleanEmail = params.email.trim().toLowerCase();
  if (!secret || !cleanEmail) return null;

  try {
    const custRes = await fetch(
      `${STRIPE_API_BASE}/customers?email=${encodeURIComponent(cleanEmail)}&limit=5`,
      {
        headers: { Authorization: `Bearer ${secret}` },
        signal: AbortSignal.timeout(6000),
      }
    );
    if (!custRes.ok) return null;
    const custPayload = (await custRes.json()) as {
      data?: Array<{ id?: string; email?: string }>;
    };
    const customers = custPayload.data || [];
    for (const cust of customers) {
      if (!cust.id) continue;
      const subRes = await fetch(
        `${STRIPE_API_BASE}/subscriptions?customer=${encodeURIComponent(cust.id)}&status=all&limit=5`,
        {
          headers: { Authorization: `Bearer ${secret}` },
          signal: AbortSignal.timeout(6000),
        }
      );
      if (!subRes.ok) continue;
      const subPayload = (await subRes.json()) as {
        data?: Array<{
          id?: string;
          status?: string;
          current_period_end?: number;
          metadata?: { uid?: string; plan?: string };
          items?: { data?: Array<{ price?: { id?: string } }> };
        }>;
      };
      const subs = subPayload.data || [];
      const activeSub =
        subs.find((s) => s.status === 'active' || s.status === 'trialing') || subs[0];
      if (!activeSub) continue;

      const priceId = activeSub.items?.data?.[0]?.price?.id;
      const metaPlan = activeSub.metadata?.plan;
      const plan: 'Free' | PaidPlanTier =
        metaPlan === 'Standard' || metaPlan === 'Pro' || metaPlan === 'Ultimate' || metaPlan === 'Team'
          ? metaPlan
          : mapStripePriceToPlan(priceId) || 'Free';
      const rawStatus = String(activeSub.status || 'canceled');
      const status: SubscriptionRecord['status'] =
        rawStatus === 'active' || rawStatus === 'trialing'
          ? 'active'
          : rawStatus === 'past_due'
          ? 'past_due'
          : rawStatus === 'unpaid'
          ? 'unpaid'
          : 'canceled';

      return {
        uid: activeSub.metadata?.uid || params.uid,
        email: cleanEmail,
        stripeCustomerId: cust.id,
        stripeSubscriptionId: activeSub.id,
        plan: status === 'active' ? plan : 'Free',
        status,
        currentPeriodEnd:
          typeof activeSub.current_period_end === 'number'
            ? new Date(activeSub.current_period_end * 1000).toISOString()
            : undefined,
        updatedAt: new Date().toISOString(),
      };
    }
    return null;
  } catch {
    return null;
  }
}
