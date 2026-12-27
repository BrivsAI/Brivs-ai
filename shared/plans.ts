export type PlanKey = 'Guest' | 'Free' | 'Standard' | 'Pro' | 'Ultimate' | 'Team' | 'Admin';
export type PublicPlanTier = 'Free' | 'Standard' | 'Pro' | 'Ultimate' | 'Team';
export type PaidPlanTier = 'Standard' | 'Pro' | 'Ultimate' | 'Team';
export type ToolId =
  | 'market'
  | 'backtest'
  | 'scanner'
  | 'options'
  | 'montecarlo'
  | 'copilot'
  | 'research'
  | 'files'
  | 'images'
  | 'make'
  | 'tools'
  | 'hub'
  | 'workflows'
  | 'chat'
  | 'team';

export interface PlanConfig {
  key: PlanKey;
  label: string;
  priceUsd: number;
  billingCycle?: 'monthly' | 'annual';
  monthlyEquivalentUsd?: number;
  monthlyMessages: number;
  monthlyAnalyses: number;
  dailyAiCap: number;
  maxPerMinute: number;
  maxOutputTokens: number;
  modelTier: 'free' | 'standard' | 'pro' | 'ultimate';
  thinkingLevel: 'minimal' | 'low' | 'medium' | 'high';
  fairUseNote: string;
  allowedTools: ToolId[];
  upgradeCopy: string;
}

const ALL_TOOLS: ToolId[] = [
  'market',
  'chat',
  'workflows',
  'tools',
  'hub',
  'make',
  'research',
  'files',
  'images',
  'scanner',
  'backtest',
  'copilot',
  'options',
  'montecarlo',
];

export const PLAN_CONFIG: Record<PlanKey, PlanConfig> = {
  Guest: {
    key: 'Guest',
    label: 'Guest',
    priceUsd: 0,
    monthlyMessages: 6,
    monthlyAnalyses: 3,
    dailyAiCap: 5,
    maxPerMinute: 4,
    maxOutputTokens: 700,
    modelTier: 'free',
    thinkingLevel: 'minimal',
    fairUseNote: '3 chart analyses to preview. Sign in to save usage and unlock more.',
    allowedTools: ['market', 'chat', 'scanner', 'tools', 'hub', 'workflows', 'make'],
    upgradeCopy: 'Sign in with Google for higher monthly limits and saved watchlists.',
  },
  Free: {
    key: 'Free',
    label: 'Free',
    priceUsd: 0,
    monthlyMessages: 12,
    monthlyAnalyses: 5,
    dailyAiCap: 8,
    maxPerMinute: 10,
    maxOutputTokens: 800,
    modelTier: 'free',
    thinkingLevel: 'minimal',
    fairUseNote: '5 AI chart analyses per month on the fast capped model.',
    allowedTools: ['market', 'chat', 'scanner', 'backtest', 'tools', 'hub', 'workflows', 'make', 'research', 'files'],
    upgradeCopy: 'Standard ($10/mo) raises this to 40 analyses/mo, faster paid routing, and Screen Copilot.',
  },
  Standard: {
    key: 'Standard',
    label: 'Standard',
    priceUsd: 10,
    monthlyMessages: 250,
    monthlyAnalyses: 40,
    dailyAiCap: 45,
    maxPerMinute: 20,
    maxOutputTokens: 1600,
    modelTier: 'standard',
    thinkingLevel: 'low',
    fairUseNote: '40 chart analyses and 250 messages per month.',
    allowedTools: ['market', 'chat', 'scanner', 'backtest', 'copilot', 'tools', 'hub', 'workflows', 'make', 'research', 'files', 'images'],
    upgradeCopy: 'Pro ($25/mo) raises this to 200 analyses/mo with deeper reasoning and Options Lab.',
  },
  Pro: {
    key: 'Pro',
    label: 'Pro',
    priceUsd: 25,
    monthlyMessages: 1200,
    monthlyAnalyses: 200,
    dailyAiCap: 150,
    maxPerMinute: 35,
    maxOutputTokens: 2800,
    modelTier: 'pro',
    thinkingLevel: 'medium',
    fairUseNote: '200 analyses/mo with fair-use daily protection.',
    allowedTools: ALL_TOOLS,
    upgradeCopy: 'Ultimate ($50/mo) adds 1,000 analyses/mo and the strongest model for deep analysis.',
  },
  Ultimate: {
    key: 'Ultimate',
    label: 'Ultimate',
    priceUsd: 50,
    billingCycle: 'monthly',
    monthlyEquivalentUsd: 50,
    monthlyMessages: 5000,
    monthlyAnalyses: 1000,
    dailyAiCap: 400,
    maxPerMinute: 60,
    maxOutputTokens: 4096,
    modelTier: 'ultimate',
    thinkingLevel: 'high',
    fairUseNote: '1,000 analyses/mo fair-use cap with priority model routing.',
    allowedTools: ALL_TOOLS,
    upgradeCopy: 'Team Annual ($250/yr) adds up to 5 seats, Shared Playbook & daily desk briefings.',
  },
  Team: {
    key: 'Team',
    label: 'Team Annual',
    priceUsd: 250,
    billingCycle: 'annual',
    monthlyEquivalentUsd: 20.83,
    monthlyMessages: 6000,
    monthlyAnalyses: 1200,
    dailyAiCap: 500,
    maxPerMinute: 80,
    maxOutputTokens: 4096,
    modelTier: 'ultimate',
    thinkingLevel: 'high',
    fairUseNote: 'Up to 5 team seats, Shared Playbook & daily desk briefing exports billed annually.',
    allowedTools: [...ALL_TOOLS, 'team'],
    upgradeCopy: 'Team Annual ($250/yr) active.',
  },
  Admin: {
    key: 'Admin',
    label: 'Admin',
    priceUsd: 0,
    monthlyMessages: 999999,
    monthlyAnalyses: 999999,
    dailyAiCap: 10000,
    maxPerMinute: 120,
    maxOutputTokens: 4096,
    modelTier: 'ultimate',
    thinkingLevel: 'high',
    fairUseNote: 'Creator admin access.',
    allowedTools: [...ALL_TOOLS, 'team'],
    upgradeCopy: 'Admin access active.',
  },
};

export function normalizePlanKey(raw?: string | null): PlanKey {
  if (raw === 'Admin') return 'Admin';
  if (raw === 'Guest') return 'Guest';
  if (raw === 'Standard' || raw === 'Starter') return 'Standard';
  if (raw === 'Pro') return 'Pro';
  if (raw === 'Ultimate') return 'Ultimate';
  if (raw === 'Team') return 'Team';
  return 'Free';
}

export function getPlanConfig(raw?: string | null): PlanConfig {
  return PLAN_CONFIG[normalizePlanKey(raw)];
}

export function isToolAllowed(tier: PlanKey, tool: ToolId): boolean {
  return PLAN_CONFIG[tier].allowedTools.includes(tool);
}

export function nextUpgradeTier(tier: PlanKey): PaidPlanTier | null {
  if (tier === 'Guest' || tier === 'Free') return 'Standard';
  if (tier === 'Standard') return 'Pro';
  if (tier === 'Pro') return 'Ultimate';
  if (tier === 'Ultimate') return 'Team';
  return null;
}

export function getRequiredTierForTool(tool: ToolId): PaidPlanTier {
  if (tool === 'team') return 'Team';
  if (PLAN_CONFIG.Standard.allowedTools.includes(tool)) return 'Standard';
  if (PLAN_CONFIG.Pro.allowedTools.includes(tool)) return 'Pro';
  return 'Ultimate';
}

export const BANNED_AI_PHRASES = [
  'unlock',
  'game-changer',
  'game changer',
  "in today's fast-paced market",
  'fast-paced market',
  'financial advice',
  'guaranteed profit',
  'sure thing',
  'to the moon',
  'skyrocket',
  'delve into',
  'leverage the power',
  'navigating the markets',
  'tapestry',
  'crucial to note that',
  'as an ai language model',
];

export const TOOL_LABELS: Record<ToolId, string> = {
  market: 'Market Workspace',
  backtest: 'Backtest Lab',
  scanner: 'Market Scanner',
  options: 'Options Payoff Lab',
  montecarlo: 'Monte Carlo Risk Lab',
  copilot: 'Screen Copilot',
  research: 'Web Research',
  files: 'File Q&A',
  images: 'Image Studio',
  make: 'Make Something',
  tools: 'Money & Tools',
  hub: 'Notes, Email & Ops',
  workflows: 'Workflows',
  chat: 'Ask Anything',
  team: 'Team Hub',
};
