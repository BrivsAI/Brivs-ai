export type WorkspaceView =
  | 'home'
  | 'chat'
  | 'images'
  | 'make'
  | 'hub'
  | 'workflows'
  | 'trading'
  | 'research'
  | 'files'
  | 'copilot'
  | 'plans';

export type PlanTier = 'Free' | 'Starter' | 'Pro' | 'Ultimate';
export type PaidPlanTier = 'Starter' | 'Pro' | 'Ultimate';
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

export interface PlanDefinition {
  tier: PlanTier;
  audience: string;
  priceUsd: number;
  priceLabel: string;
  cadence: string;
  monthlyMessages: number;
  monthlyAnalyses: number;
  highlights: string[];
}

export const FREE_TRIAL_PLAN: PlanDefinition = {
  tier: 'Free',
  audience: 'Preview workspace',
  priceUsd: 0,
  priceLabel: '$0',
  cadence: 'free trial',
  monthlyMessages: 12,
  monthlyAnalyses: 4,
  highlights: [
    'Test Ask Anything & Make Something',
    'Offline Trading CSV analyzer & Journal',
    'Upgrade anytime via Venmo or Access Code',
  ],
};

export const PLAN_CATALOG: PlanDefinition[] = [
  {
    tier: 'Starter',
    audience: 'For everyday AI users',
    priceUsd: 12,
    priceLabel: '$12',
    cadence: 'per month',
    monthlyMessages: 250,
    monthlyAnalyses: 40,
    highlights: [
      'Guided Ask Anything chat',
      'Project & brand idea builder',
      'Saved conversation history',
      'Starter workflow templates',
    ],
  },
  {
    tier: 'Pro',
    audience: 'For creators & active researchers',
    priceUsd: 29,
    priceLabel: '$29',
    cadence: 'per month',
    monthlyMessages: 1200,
    monthlyAnalyses: 200,
    highlights: [
      'Everything in Starter',
      'Research Briefs & Web Synthesis',
      'File Intelligence uploads & Q&A',
      'Custom repeatable AI workflows',
    ],
  },
  {
    tier: 'Ultimate',
    audience: 'For power users & trading analysts',
    priceUsd: 59,
    priceLabel: '$59',
    cadence: 'per month',
    monthlyMessages: 5000,
    monthlyAnalyses: 1000,
    highlights: [
      'Everything in Pro',
      'Full Trading & Markets studio',
      'Historical CSV & AI Research Briefs',
      'Unlimited Paper-Trade Journal exports',
    ],
  },
];

export function getPlanDefinition(tier: PlanTier): PlanDefinition {
  if (tier === 'Free') return FREE_TRIAL_PLAN;
  return PLAN_CATALOG.find((p) => p.tier === tier) ?? FREE_TRIAL_PLAN;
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
  const prefix = plan === 'Starter' ? 'STR' : plan === 'Pro' ? 'PRO' : 'ULT';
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
      { id: 's5', title: 'Set up Fourthwall storefront and test checkout flow', done: false },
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

export const SAMPLE_FILE_CONTENT = `BRIVS Storefront Q4 Launch Notes
Prepared: December 2026

Key Goals:
1. Transition storefront messaging from standalone prompt downloads to one unified BRIVS AI web workspace.
2. Keep onboarding effortless for non-technical friends and first-time AI users — no installations, no API keys, no technical jargon.
3. Offer three clear membership plans: Starter ($12/mo), Pro ($29/mo), and Ultimate ($59/mo).

Open Questions:
- Which starter templates help first-time users feel confident in their first 2 minutes?
- How should we structure the Trading & Markets tools so experienced chart users get real value without cluttering the Home screen?

Action Items:
- Record a 90-second walkthrough showing Ask Anything, Make Something, and Trading & Markets.
- Invite 5 friends to test uploading a CSV or PDF and ask them where they got stuck.
- Finalize launch announcement copy for social channels.`;

export function formatCurrency(value: number): string {
  const sign = value > 0 ? '+' : value < 0 ? '-' : '';
  return `${sign}$${Math.abs(value).toFixed(2)}`;
}

export function sanitizeText(value: string, maxLen: number): string {
  return value.trim().slice(0, maxLen);
}
