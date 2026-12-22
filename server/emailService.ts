import crypto from 'crypto';
import { getAppBaseUrl } from './securityConfig.ts';

export interface EmailPreferences {
  email: string;
  welcomeSent: boolean;
  dailyBriefOptIn: boolean;
  watchlistAlertsOptIn: boolean;
  marketingOptIn: boolean;
  unsubscribedAll: boolean;
  updatedAt: string;
}

interface QueuedEmailJob {
  id: string;
  to: string;
  subject: string;
  text: string;
  category: 'transactional' | 'welcome' | 'brief' | 'marketing';
  appBaseUrl?: string;
  attempts: number;
  nextAttemptAt: number;
  lastError?: string;
}

const UNSUB_SECRET =
  process.env.EMAIL_UNSUBSCRIBE_SECRET?.trim() || crypto.randomBytes(32).toString('hex');

const prefsStore = new Map<string, EmailPreferences>();
const retryQueue: QueuedEmailJob[] = [];
const MAX_QUEUE_SIZE = 100;
const MAX_QUEUE_ATTEMPTS = 4;

export function signUnsubscribeToken(email: string): string {
  const normalized = email.trim().toLowerCase();
  const sig = crypto.createHmac('sha256', UNSUB_SECRET).update(normalized).digest('hex').slice(0, 24);
  return Buffer.from(`${normalized}|${sig}`, 'utf8').toString('base64url');
}

export function verifyUnsubscribeToken(token: string): string | null {
  try {
    const decoded = Buffer.from(token, 'base64url').toString('utf8');
    const [email, sig] = decoded.split('|');
    if (!email || !sig) return null;
    const expected = crypto
      .createHmac('sha256', UNSUB_SECRET)
      .update(email.trim().toLowerCase())
      .digest('hex')
      .slice(0, 24);
    const a = Buffer.from(sig, 'utf8');
    const b = Buffer.from(expected, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    return email.trim().toLowerCase();
  } catch {
    return null;
  }
}

export function getEmailPreferences(email: string): EmailPreferences {
  const key = email.trim().toLowerCase();
  const existing = prefsStore.get(key);
  if (existing) return existing;
  const fresh: EmailPreferences = {
    email: key,
    welcomeSent: false,
    dailyBriefOptIn: false,
    watchlistAlertsOptIn: false,
    marketingOptIn: false,
    unsubscribedAll: false,
    updatedAt: new Date().toISOString(),
  };
  prefsStore.set(key, fresh);
  return fresh;
}

export function updateEmailPreferences(
  email: string,
  patch: Partial<Pick<EmailPreferences, 'dailyBriefOptIn' | 'watchlistAlertsOptIn' | 'marketingOptIn' | 'unsubscribedAll' | 'welcomeSent'>>
): EmailPreferences {
  const current = getEmailPreferences(email);
  const next: EmailPreferences = {
    ...current,
    ...patch,
    updatedAt: new Date().toISOString(),
  };
  if (patch.unsubscribedAll === true) {
    next.dailyBriefOptIn = false;
    next.watchlistAlertsOptIn = false;
    next.marketingOptIn = false;
  }
  prefsStore.set(current.email, next);
  return next;
}

export function getResendFromAddress(): string {
  // Always configure RESEND_FROM_EMAIL with a verified custom sender domain in production.
  const configured = process.env.RESEND_FROM_EMAIL?.trim();
  if (configured) return configured;
  const base = getAppBaseUrl();
  if (base) {
    try {
      const host = new URL(base).hostname.replace(/^www\./, '');
      return `BRIVS AI <notifications@${host}>`;
    } catch {
      // Fallback below
    }
  }
  return 'BRIVS AI <onboarding@resend.dev>';
}

export function getEmailQueueStats() {
  return {
    pending: retryQueue.length,
    maxQueueSize: MAX_QUEUE_SIZE,
    nextDueAt: retryQueue.length > 0 ? new Date(Math.min(...retryQueue.map((j) => j.nextAttemptAt))).toISOString() : null,
  };
}

function enqueueRetryJob(job: Omit<QueuedEmailJob, 'id' | 'attempts' | 'nextAttemptAt'>, error: string): void {
  if (retryQueue.length >= MAX_QUEUE_SIZE) return;
  retryQueue.push({
    ...job,
    id: `em_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    attempts: 1,
    nextAttemptAt: Date.now() + 60_000,
    lastError: error.slice(0, 140),
  });
}

async function transmitResendEmail(params: {
  apiKey: string;
  to: string;
  subject: string;
  text: string;
  category: 'transactional' | 'welcome' | 'brief' | 'marketing';
  appBaseUrl?: string;
}): Promise<{ sent: boolean; retryable?: boolean; skipped?: string }> {
  const base = (params.appBaseUrl || getAppBaseUrl()).replace(/\/+$/, '');
  const unsubToken = signUnsubscribeToken(params.to);
  const unsubUrl = base ? `${base}/api/email/unsubscribe?token=${encodeURIComponent(unsubToken)}` : '';

  const textBody =
    params.category === 'transactional' || !unsubUrl
      ? params.text
      : `${params.text}\n\n---\nManage or unsubscribe in one click: ${unsubUrl}`;

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${params.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: getResendFromAddress(),
        to: [params.to],
        subject: params.subject.slice(0, 140),
        text: textBody,
        ...(unsubUrl
          ? {
              headers: {
                'List-Unsubscribe': `<${unsubUrl}>`,
                'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
              },
            }
          : {}),
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      const retryable = res.status === 429 || res.status >= 500;
      return { sent: false, retryable, skipped: `Resend HTTP ${res.status}: ${errText.slice(0, 120)}` };
    }
    return { sent: true };
  } catch (err) {
    return {
      sent: false,
      retryable: true,
      skipped: err instanceof Error ? err.message : 'Network error',
    };
  }
}

export async function processEmailRetryQueue(now = Date.now()): Promise<{ sent: number; remaining: number }> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!apiKey || retryQueue.length === 0) {
    return { sent: 0, remaining: retryQueue.length };
  }
  let sentCount = 0;
  for (let i = retryQueue.length - 1; i >= 0; i--) {
    const job = retryQueue[i];
    if (job.nextAttemptAt > now) continue;
    const result = await transmitResendEmail({
      apiKey,
      to: job.to,
      subject: job.subject,
      text: job.text,
      category: job.category,
      appBaseUrl: job.appBaseUrl,
    });
    if (result.sent) {
      retryQueue.splice(i, 1);
      sentCount += 1;
    } else if (!result.retryable || job.attempts >= MAX_QUEUE_ATTEMPTS) {
      retryQueue.splice(i, 1);
    } else {
      job.attempts += 1;
      job.nextAttemptAt = now + 60_000 * 2 ** (job.attempts - 1);
      job.lastError = result.skipped?.slice(0, 140);
    }
  }
  return { sent: sentCount, remaining: retryQueue.length };
}

export async function sendResendEmail(params: {
  to: string;
  subject: string;
  text: string;
  category: 'transactional' | 'welcome' | 'brief' | 'marketing';
  appBaseUrl?: string;
}): Promise<{ sent: boolean; queued?: boolean; skipped?: string }> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!apiKey) {
    return { sent: false, skipped: 'RESEND_API_KEY not configured' };
  }
  const to = params.to.trim().toLowerCase();
  if (!to || !to.includes('@')) {
    return { sent: false, skipped: 'Invalid recipient email' };
  }

  const prefs = getEmailPreferences(to);
  if (params.category === 'marketing' && (prefs.unsubscribedAll || !prefs.marketingOptIn)) {
    return { sent: false, skipped: 'Recipient opted out of marketing emails' };
  }
  if (params.category === 'brief' && (prefs.unsubscribedAll || !prefs.dailyBriefOptIn)) {
    return { sent: false, skipped: 'Recipient opted out of daily brief emails' };
  }

  const result = await transmitResendEmail({
    apiKey,
    to,
    subject: params.subject,
    text: params.text,
    category: params.category,
    appBaseUrl: params.appBaseUrl,
  });

  if (!result.sent && result.retryable) {
    enqueueRetryJob(
      {
        to,
        subject: params.subject,
        text: params.text,
        category: params.category,
        appBaseUrl: params.appBaseUrl,
      },
      result.skipped || 'Transient error'
    );
    return { sent: false, queued: true, skipped: result.skipped };
  }

  return { sent: result.sent, skipped: result.skipped };
}

export function buildWelcomeEmail(displayName: string, appUrl: string): { subject: string; text: string } {
  const base = (appUrl || getAppBaseUrl()).replace(/\/+$/, '');
  const name = displayName.trim() || 'there';
  const startLine = base ? `Open SPY now: ${base}/?start=spy` : 'Open SPY inside Market Workspace to begin.';
  return {
    subject: 'Welcome to BRIVS AI — start with SPY',
    text: [
      `Hi ${name},`,
      '',
      'Your BRIVS AI workspace is ready.',
      'Quickest way to test it: open SPY in Market Workspace and click "Explain this move" to get a grounded technical readout from real candles.',
      '',
      startLine,
      '',
      '— BRIVS AI',
    ].join('\n'),
  };
}

export function buildReceiptEmail(params: { plan: string; amountUsd: number; invoiceRef?: string; appUrl?: string }): {
  subject: string;
  text: string;
} {
  const base = (params.appUrl || getAppBaseUrl()).replace(/\/+$/, '');
  return {
    subject: `BRIVS AI receipt · ${params.plan} ($${params.amountUsd.toFixed(2)})`,
    text: [
      `Thank you — your ${params.plan} subscription payment of $${params.amountUsd.toFixed(2)} succeeded.`,
      params.invoiceRef ? `Reference: ${params.invoiceRef}` : '',
      base ? `Manage billing or cancel anytime: ${base}/?view=plans` : 'Manage billing anytime inside Plans & Usage.',
      '',
      '— BRIVS AI',
    ]
      .filter(Boolean)
      .join('\n'),
  };
}

export function buildPaymentFailedEmail(params: { plan: string; appUrl?: string }): {
  subject: string;
  text: string;
} {
  const base = (params.appUrl || getAppBaseUrl()).replace(/\/+$/, '');
  return {
    subject: `Action needed: BRIVS AI ${params.plan} payment failed`,
    text: [
      `We could not process your latest renewal payment for BRIVS AI (${params.plan}).`,
      'Your account will remain safe; please update your payment method in the billing portal to avoid losing access.',
      base ? `Update billing: ${base}/?view=plans` : 'Open Plans & Usage to update your payment method.',
      '',
      '— BRIVS AI',
    ].join('\n'),
  };
}

export function buildWatchlistBriefEmail(
  rows: Array<{ symbol: string; price: number | null; dayChangePct: number | null; rsi14: number | null }>,
  appUrl: string
): { subject: string; text: string } {
  const base = (appUrl || getAppBaseUrl()).replace(/\/+$/, '');
  const lines = rows.slice(0, 8).map((r) => {
    const px = r.price !== null ? `$${r.price.toFixed(2)}` : 'n/a';
    const chg =
      r.dayChangePct !== null
        ? `${r.dayChangePct >= 0 ? '+' : ''}${r.dayChangePct.toFixed(2)}%`
        : 'n/a';
    const rsi = r.rsi14 !== null ? `RSI ${r.rsi14.toFixed(1)}` : 'RSI n/a';
    return `- ${r.symbol}: ${px} (${chg}) · ${rsi}`;
  });
  return {
    subject: `Watchlist snapshot · ${rows[0]?.symbol || 'Market'}`,
    text: [
      'Your watchlist levels from the latest available market data:',
      '',
      ...(lines.length > 0 ? lines : ['- No symbols available right now.']),
      '',
      base ? `Open Market Workspace: ${base}/?view=trading` : 'Open Market Workspace to inspect live candles.',
      'Educational data summary, not financial advice.',
    ].join('\n'),
  };
}
