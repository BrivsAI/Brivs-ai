import { PLAN_CONFIG } from '../../shared/plans';

export type WorkspaceView =
  | 'home'
  | 'chat'
  | 'images'
  | 'make'
  | 'hub'
  | 'tools'
  | 'workflows'
  | 'trading'
  | 'research'
  | 'files'
  | 'copilot'
  | 'plans'
  | 'admin'
  | 'legal'
  | 'whatsnew';

export type PlanTier = 'Free' | 'Standard' | 'Starter' | 'Pro' | 'Ultimate' | 'Team';
export type PaidPlanTier = 'Standard' | 'Pro' | 'Ultimate' | 'Team';
export type LegacyCompatiblePaidPlan = 'Starter' | PaidPlanTier;
export type SubscriptionStatus = 'trial' | 'active' | 'pending';

export const VENMO_HANDLE = 'Brivs44';
export const ADMIN_EMAIL = 'azelaicacid14@gmail.com';
export const FEEDBACK_EMAIL = 'brivs-ai@foundable.app';
export const PROVISIONAL_PASS_HOURS = 24;

export function buildFeedbackMailto(subject = 'BRIVS AI Feedback', body = ''): string {
  const params = new URLSearchParams();
  if (subject.trim()) params.set('subject', subject.trim());
  if (body.trim()) params.set('body', body.trim());
  return `mailto:${FEEDBACK_EMAIL}?${params.toString()}`;
}

export function normalizePlanTier(raw?: string | null): PaidPlanTier | 'Free' {
  if (raw === 'Standard' || raw === 'Starter') return 'Standard';
  if (raw === 'Pro') return 'Pro';
  if (raw === 'Ultimate') return 'Ultimate';
  if (raw === 'Team') return 'Team';
  return 'Free';
}

export function getPlanMonthlyMrrUsd(tier: PaidPlanTier | 'Free'): number {
  if (tier === 'Free') return 0;
  if (tier === 'Team') return Math.round((PLAN_CONFIG.Team.priceUsd / 12) * 100) / 100;
  return getPlanDefinition(tier).priceUsd;
}

export function computeDefaultRenewalIso(plan: PlanTier, fromMs = Date.now()): string | null {
  const norm = normalizePlanTier(plan);
  if (norm === 'Free') return null;
  const d = new Date(fromMs);
  if (norm === 'Team') {
    d.setUTCFullYear(d.getUTCFullYear() + 1);
  } else {
    d.setUTCMonth(d.getUTCMonth() + 1);
  }
  return d.toISOString();
}

export function formatRenewalDate(iso?: string | null): string {
  if (!iso) return 'No renewal date';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'No renewal date';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

export function daysUntilRenewal(iso?: string | null, nowMs = Date.now()): number | null {
  if (!iso) return null;
  const target = new Date(iso).getTime();
  if (Number.isNaN(target)) return null;
  return Math.max(0, Math.ceil((target - nowMs) / 86_400_000));
}

export interface PlanDefinition {
  tier: PlanTier;
  audience: string;
  priceUsd: number;
  priceLabel: string;
  cadence: string;
  monthlyMessages: number;
  monthlyAnalyses: number;
  highlights: string[];
  featured?: boolean;
}

export const FREE_TRIAL_PLAN: PlanDefinition = {
  tier: 'Free',
  audience: 'Try live charts & AI chat',
  priceUsd: PLAN_CONFIG.Free.priceUsd,
  priceLabel: '$0',
  cadence: 'free trial',
  monthlyMessages: PLAN_CONFIG.Free.monthlyMessages,
  monthlyAnalyses: PLAN_CONFIG.Free.monthlyAnalyses,
  highlights: [
    'Live global chart terminal (Simple mode: Chart, Scanner & Journal)',
    `${PLAN_CONFIG.Free.monthlyAnalyses} grounded AI chart reads/mo`,
    `${PLAN_CONFIG.Free.monthlyMessages} everyday AI chat messages/mo`,
    'Local auto-save & JSON backup export',
  ],
};

export const PLAN_CATALOG: PlanDefinition[] = [
  {
    tier: 'Standard',
    audience: 'For active chart traders',
    priceUsd: PLAN_CONFIG.Standard.priceUsd,
    priceLabel: `$${PLAN_CONFIG.Standard.priceUsd}`,
    cadence: 'per month',
    monthlyMessages: PLAN_CONFIG.Standard.monthlyMessages,
    monthlyAnalyses: PLAN_CONFIG.Standard.monthlyAnalyses,
    highlights: [
      `${PLAN_CONFIG.Standard.monthlyAnalyses} grounded AI chart reads/mo (live indicators)`,
      `${PLAN_CONFIG.Standard.monthlyMessages} messages/mo across chat & file analysis`,
      'Cloud sync across phone & desktop + full backups',
      'Market Research, Media Studio & Live Lens included',
    ],
  },
  {
    tier: 'Pro',
    audience: 'Multi-timeframe traders',
    priceUsd: PLAN_CONFIG.Pro.priceUsd,
    priceLabel: `$${PLAN_CONFIG.Pro.priceUsd}`,
    cadence: 'per month',
    monthlyMessages: PLAN_CONFIG.Pro.monthlyMessages,
    monthlyAnalyses: PLAN_CONFIG.Pro.monthlyAnalyses,
    featured: true,
    highlights: [
      'Everything in Standard + all 9 Pro trading desks unlocked by default',
      `${PLAN_CONFIG.Pro.monthlyAnalyses} chart reads/mo with deeper reasoning`,
      'Backtest Lab, Options Payoff, Monte Carlo & Playbook',
      'Multi-file earnings analysis & sourced web research briefs',
    ],
  },
  {
    tier: 'Ultimate',
    audience: 'For high-volume trading desks',
    priceUsd: PLAN_CONFIG.Ultimate.priceUsd,
    priceLabel: `$${PLAN_CONFIG.Ultimate.priceUsd}`,
    cadence: 'per month',
    monthlyMessages: PLAN_CONFIG.Ultimate.monthlyMessages,
    monthlyAnalyses: PLAN_CONFIG.Ultimate.monthlyAnalyses,
    highlights: [
      'Everything in Pro + priority model routing',
      `${PLAN_CONFIG.Ultimate.monthlyAnalyses.toLocaleString()} chart reads/mo · ${PLAN_CONFIG.Ultimate.monthlyMessages.toLocaleString()} messages/mo`,
      'Strongest reasoning tier for complex setups & reviews',
      'Full CSV/JSON exports, Live Lens & live alerts',
    ],
  },
  {
    tier: 'Team',
    audience: 'Best value for small teams (5 seats)',
    priceUsd: PLAN_CONFIG.Team.priceUsd,
    priceLabel: `$${PLAN_CONFIG.Team.priceUsd}`,
    cadence: 'per year (~$20.83/mo)',
    monthlyMessages: PLAN_CONFIG.Team.monthlyMessages,
    monthlyAnalyses: PLAN_CONFIG.Team.monthlyAnalyses,
    highlights: [
      'Up to 5 team seats under one annual plan (saves 58%+ vs Ultimate)',
      'Exclusive Team Hub: Shared Playbook & trade setup boards',
      'One-click Daily Desk Briefing Markdown export for your team',
      `${PLAN_CONFIG.Team.monthlyAnalyses.toLocaleString()} chart reads/mo · ${PLAN_CONFIG.Team.monthlyMessages.toLocaleString()} messages/mo`,
    ],
  },
];

export function getPlanDefinition(tier: PlanTier | string): PlanDefinition {
  const normalized = normalizePlanTier(tier);
  if (normalized === 'Free') return FREE_TRIAL_PLAN;
  return PLAN_CATALOG.find((p) => p.tier === normalized) ?? FREE_TRIAL_PLAN;
}

export function buildVenmoPayUrl(
  handle: string,
  amountUsd: number,
  note: string
): string {
  const cleanHandle = handle.replace(/^@+/, '').trim();
  const params = new URLSearchParams({
    txn: 'pay',
    amount: amountUsd.toFixed(2),
    note: note.trim(),
  });
  return `https://venmo.com/u/${encodeURIComponent(cleanHandle)}?${params.toString()}`;
}

export function generatePaymentReference(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  for (let i = 0; i < 5; i++) {
    suffix += chars[Math.floor(Math.random() * chars.length)];
  }
  return `BRIVS-${suffix}`;
}

export function generateAccessCode(plan: PaidPlanTier): string {
  const prefix = plan === 'Standard' ? 'STD' : plan === 'Pro' ? 'PRO' : plan === 'Team' ? 'TEAM' : 'ULT';
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const block = () => {
    const bytes = new Uint8Array(4);
    globalThis.crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
  };
  return `BRIVS-${prefix}-${block()}-${block()}`;
}

export function maskAccessCode(code: string): string {
  const clean = code.trim().toUpperCase();
  const parts = clean.split('-');
  if (parts.length >= 4) {
    return `${parts[0]}-${parts[1]}-••••-${parts[parts.length - 1]}`;
  }
  return `••••-${clean.slice(-4)}`;
}

export async function hashAccessCode(rawCode: string): Promise<string> {
  const normalized = rawCode.trim().toUpperCase().replace(/\s+/g, '');
  const data = new TextEncoder().encode(normalized);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export interface WorkflowStep {
  id: string;
  title: string;
  done: boolean;
  note?: string;
}

export interface WorkflowItem {
  id: string;
  title: string;
  goal: string;
  category: string;
  steps: WorkflowStep[];
  updatedAtLabel?: string;
}

export const STARTER_WORKFLOWS: WorkflowItem[] = [
  {
    id: 'wf-clothing-launch',
    title: 'Launch a Clothing Brand',
    goal: 'Go from an initial concept to a brand name, product direction, pricing, and launch checklist.',
    category: 'Business & Brand',
    steps: [
      { id: 's1', title: 'Define target audience, style vibe, and core brand story', done: true },
      { id: 's2', title: 'Lock in brand name, domain check, and visual palette', done: false },
      { id: 's3', title: 'Select 3 hero pieces and calculate unit costs & margin', done: false },
      { id: 's4', title: 'Draft product descriptions and launch announcement post', done: false },
      { id: 's5', title: 'Set up Venmo QR checkout link and test activation flow', done: false },
    ],
  },
  {
    id: 'wf-weekly-review',
    title: 'Weekly Focus & Reset',
    goal: 'Organize top priorities, clear open loops, and prepare a calm schedule for the week.',
    category: 'Personal Productivity',
    steps: [
      { id: 'w1', title: 'List 3 outcomes that would make this week a win', done: false },
      { id: 'w2', title: 'Block deep-work hours before checking messages', done: false },
      { id: 'w3', title: 'Review pending notes and delegate or drop low-impact tasks', done: false },
    ],
  },
];

export const SAMPLE_FILE_CONTENT = `BRIVS AI Launch & Monetization Notes
Prepared: December 2026

Key Goals:
1. Keep onboarding effortless for everyday friends and first-time AI users — no installations, no API keys, no technical jargon.
2. Offer straightforward Venmo (@Brivs44) membership plans: Standard ($10/mo), Pro ($25/mo), Ultimate ($50/mo), and Team Annual ($250/yr).
3. Give buyers an Instant 24h Access Pass on first Venmo request so nobody waits all day.

Open Questions:
- Which starter templates help first-time users feel confident in their first 2 minutes?
- How should we structure the Trading & Markets tools so experienced chart users get real value without cluttering the Home screen?

Action Items:
- Post a 15-second Promo Video Ad showing Ask Anything, Trading Lab, and Image Studio.
- Invite 5 friends to test uploading a CSV or PDF and share feedback at brivs-ai@foundable.app.
- Check the Creator Admin Hub weekly to track MRR, pending Venmo approvals, and usage.`;

export interface RevenueMemberInput {
  email?: string;
  plan: string;
  subscriptionStatus: string;
  messagesUsed: number;
  analysesUsed: number;
}

export interface RevenueRequestInput {
  plan: string;
  amountUsd: number;
  status: 'pending' | 'approved' | 'declined';
}

export interface AdminRevenueSummary {
  totalUsers: number;
  paidUsers: number;
  pendingPassUsers: number;
  freeUsers: number;
  mrrUsd: number;
  pendingPipelineUsd: number;
  approvedRevenueUsd: number;
  conversionRatePct: number;
  totalMessages: number;
  totalAnalyses: number;
  avgMessagesPerUser: number;
  tierBreakdown: Array<{ tier: PaidPlanTier | 'Free'; count: number; revenueUsd: number }>;
}

export function computeAdminRevenueSummary(
  members: RevenueMemberInput[],
  requests: RevenueRequestInput[],
  adminEmail = ADMIN_EMAIL
): AdminRevenueSummary {
  const nonAdminMembers = members.filter(
    (m) => !m.email || m.email.toLowerCase() !== adminEmail.toLowerCase()
  );
  const counts: Record<PaidPlanTier | 'Free', number> = {
    Free: 0,
    Standard: 0,
    Pro: 0,
    Ultimate: 0,
    Team: 0,
  };

  let paidUsers = 0;
  let pendingPassUsers = 0;
  let mrrUsd = 0;
  let totalMessages = 0;
  let totalAnalyses = 0;

  for (const m of nonAdminMembers) {
    const normalized = normalizePlanTier(m.plan);
    totalMessages += Math.max(0, Number(m.messagesUsed) || 0);
    totalAnalyses += Math.max(0, Number(m.analysesUsed) || 0);

    if (m.subscriptionStatus === 'active' && normalized !== 'Free') {
      paidUsers += 1;
      counts[normalized] += 1;
      mrrUsd += getPlanMonthlyMrrUsd(normalized);
    } else if (m.subscriptionStatus === 'pending' && normalized !== 'Free') {
      pendingPassUsers += 1;
      counts.Free += 1;
    } else {
      counts.Free += 1;
    }
  }

  let pendingPipelineUsd = 0;
  let approvedRevenueUsd = 0;
  for (const req of requests) {
    const amt = Math.max(0, Number(req.amountUsd) || 0);
    if (req.status === 'pending') pendingPipelineUsd += amt;
    if (req.status === 'approved') approvedRevenueUsd += amt;
  }

  const totalUsers = nonAdminMembers.length;
  const conversionRatePct = totalUsers > 0 ? Math.round((paidUsers / totalUsers) * 1000) / 10 : 0;
  const avgMessagesPerUser = totalUsers > 0 ? Math.round((totalMessages / totalUsers) * 10) / 10 : 0;

  return {
    totalUsers,
    paidUsers,
    pendingPassUsers,
    freeUsers: counts.Free,
    mrrUsd: Math.round(mrrUsd * 100) / 100,
    pendingPipelineUsd,
    approvedRevenueUsd,
    conversionRatePct,
    totalMessages,
    totalAnalyses,
    avgMessagesPerUser,
    tierBreakdown: [
      { tier: 'Team', count: counts.Team, revenueUsd: Math.round(counts.Team * getPlanMonthlyMrrUsd('Team') * 100) / 100 },
      { tier: 'Ultimate', count: counts.Ultimate, revenueUsd: counts.Ultimate * getPlanDefinition('Ultimate').priceUsd },
      { tier: 'Pro', count: counts.Pro, revenueUsd: counts.Pro * getPlanDefinition('Pro').priceUsd },
      { tier: 'Standard', count: counts.Standard, revenueUsd: counts.Standard * getPlanDefinition('Standard').priceUsd },
      { tier: 'Free', count: counts.Free, revenueUsd: 0 },
    ],
  };
}

export function formatCurrency(value: number): string {
  const sign = value > 0 ? '+' : value < 0 ? '-' : '';
  return `${sign}$${Math.abs(value).toFixed(2)}`;
}

export function sanitizeText(value: string, maxLen: number): string {
  return value.trim().slice(0, maxLen);
}
