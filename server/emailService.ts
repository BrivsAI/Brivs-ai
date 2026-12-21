import crypto from 'crypto';

export interface EmailPreferences {
  email: string;
  welcomeSent: boolean;
  dailyBriefOptIn: boolean;
  watchlistAlertsOptIn: boolean;
  marketingOptIn: boolean;
  unsubscribedAll: boolean;
  updatedAt: string;
}

const UNSUB_SECRET =
  process.env.EMAIL_UNSUBSCRIBE_SECRET?.trim() || crypto.randomBytes(32).toString('hex');

const prefsStore = new Map<string, EmailPreferences>();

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
  // Always use a verified domain sender configured in RESEND_FROM_EMAIL in production.
  return process.env.RESEND_FROM_EMAIL?.trim() || 'BRIVS AI <notifications@brivs-ai.onrender.com>';
}

export async function sendResendEmail(params: {
  to: string;
  subject: string;
  text: string;
  category: 'transactional' | 'welcome' | 'brief' | 'marketing';
  appBaseUrl?: string;
}): Promise<{ sent: boolean; skipped?: string }> {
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

  const base = (params.appBaseUrl || process.env.APP_URL || '').replace(/\/+$/, '');
  const unsubToken = signUnsubscribeToken(to);
  const unsubUrl = base ? `${base}/api/email/unsubscribe?token=${encodeURIComponent(unsubToken)}` : '';

  const textBody =
    params.category === 'transactional' || !unsubUrl
      ? params.text
      : `${params.text}\n\n---\nManage or unsubscribe in one click: ${unsubUrl}`;

  const headers: Record<string, string> = {
    Authorization: `Bearer ${apiKey}`,
    'Content-Type': 'application/json',
  };

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        from: getResendFromAddress(),
        to: [to],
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
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return { sent: false, skipped: `Resend HTTP ${res.status}: ${errText.slice(0, 120)}` };
    }
    return { sent: true };
  } catch (err) {
    return { sent: false, skipped: err instanceof Error ? err.message : 'Network error' };
  }
}

export function buildWelcomeEmail(displayName: string, appUrl: string): { subject: string; text: string } {
  const base = appUrl.replace(/\/+$/, '') || 'https://brivs-ai.onrender.com';
  const name = displayName.trim() || 'there';
  return {
    subject: 'Welcome to BRIVS AI — start with SPY',
    text: [
      `Hi ${name},`,
      '',
      'Your BRIVS AI workspace is ready.',
      'Quickest way to test it: open SPY in Market Workspace and click "Explain this move" to get a grounded technical readout from real candles.',
      '',
      `Open SPY now: ${base}/?start=spy`,
      '',
      '— BRIVS AI',
    ].join('\n'),
  };
}

export function buildWatchlistBriefEmail(
  rows: Array<{ symbol: string; price: number | null; dayChangePct: number | null; rsi14: number | null }>,
  appUrl: string
): { subject: string; text: string } {
  const base = appUrl.replace(/\/+$/, '') || 'https://brivs-ai.onrender.com';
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
      `Open Market Workspace: ${base}/?view=trading`,
      'Educational data summary, not financial advice.',
    ].join('\n'),
  };
}
