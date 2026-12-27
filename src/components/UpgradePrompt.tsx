import React from 'react';
import { ArrowRight, Lock } from 'lucide-react';
import { getPlanConfig, type PaidPlanTier } from '../../shared/plans';

interface UpgradePromptProps {
  title: string;
  detail: string;
  upgradeTier?: PaidPlanTier | null;
  onUpgrade: () => void;
  compact?: boolean;
}

export function UpgradePrompt({
  title,
  detail,
  upgradeTier,
  onUpgrade,
  compact = false,
}: UpgradePromptProps) {
  const targetCfg = upgradeTier ? getPlanConfig(upgradeTier) : null;

  return (
    <div
      role="status"
      className={`rounded-xl border border-amber-300/70 dark:border-amber-700/60 bg-amber-50/80 dark:bg-amber-950/30 ${
        compact ? 'p-3 space-y-2' : 'p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3'
      }`}
    >
      <div className="flex items-start gap-2.5 min-w-0">
        <Lock className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
        <div className="space-y-0.5 min-w-0">
          <p className="text-xs font-semibold text-amber-950 dark:text-amber-100">{title}</p>
          <p className="text-[11px] text-amber-900/80 dark:text-amber-200/80 leading-relaxed">
            {detail}
          </p>
        </div>
      </div>
      <button
        type="button"
        onClick={onUpgrade}
        className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-medium hover:opacity-90 transition-opacity whitespace-nowrap shrink-0"
      >
        <span>
          {targetCfg
            ? `Upgrade to ${targetCfg.label} ($${targetCfg.priceUsd}${targetCfg.billingCycle === 'annual' ? '/yr' : '/mo'})`
            : 'View Plans'}
        </span>
        <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
      </button>
    </div>
  );
}
