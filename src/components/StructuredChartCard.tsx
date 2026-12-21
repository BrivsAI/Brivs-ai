import React from 'react';
import { RefreshCw } from 'lucide-react';

export interface StructuredChartPayload {
  symbol: string;
  timeframe: string;
  bias: 'bullish' | 'bearish' | 'neutral';
  summary: string;
  keyLevels: Array<{ type: 'support' | 'resistance'; price: number; basis: string }>;
  evidence: string[];
  invalidation: string;
  risks: string[];
  confidence: { level: 'low' | 'medium' | 'high'; reason: string };
  source: 'ai' | 'quant_fallback';
}

interface StructuredChartCardProps {
  data: StructuredChartPayload;
  cached?: boolean;
  fallbackReason?: string;
  latencyMs?: number;
  onRetry?: () => void;
  retryDisabled?: boolean;
}

export function StructuredChartCard({
  data,
  cached,
  fallbackReason,
  latencyMs,
  onRetry,
  retryDisabled,
}: StructuredChartCardProps) {
  const biasTone =
    data.bias === 'bullish'
      ? 'text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/40'
      : data.bias === 'bearish'
      ? 'text-red-700 dark:text-red-300 border-red-200 dark:border-red-800 bg-red-50/70 dark:bg-red-950/40'
      : 'text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 bg-slate-100/70 dark:bg-slate-800/50';

  return (
    <div className="space-y-2.5 text-xs leading-relaxed">
      {data.source === 'quant_fallback' && (
        <div className="rounded-lg border border-amber-300/70 dark:border-amber-700/60 bg-amber-50/80 dark:bg-amber-950/30 px-2.5 py-2 flex items-center justify-between gap-2">
          <span className="text-[11px] text-amber-900 dark:text-amber-200">
            {fallbackReason || 'AI analysis was slow, showing the quantitative readout.'}
          </span>
          {onRetry && (
            <button
              type="button"
              disabled={retryDisabled}
              onClick={onRetry}
              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-amber-400/70 dark:border-amber-600 text-[11px] font-medium text-amber-950 dark:text-amber-100 hover:bg-amber-100 dark:hover:bg-amber-900/40 shrink-0 disabled:opacity-50"
            >
              <RefreshCw className="w-3 h-3" aria-hidden="true" />
              Retry
            </button>
          )}
        </div>
      )}

      <div className="flex items-center justify-between gap-2 flex-wrap">
        <span className={`px-2 py-0.5 rounded border text-[11px] font-semibold uppercase tracking-wide ${biasTone}`}>
          {data.bias}
        </span>
        <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
          {data.confidence.level} conf
          {cached ? ' · cached' : ''}
          {!cached && latencyMs && latencyMs > 0 ? ` · ${(latencyMs / 1000).toFixed(1)}s` : ''}
        </span>
      </div>

      <p className="text-slate-800 dark:text-slate-200">{data.summary}</p>

      {data.keyLevels.length > 0 && (
        <div className="space-y-1">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Key levels
          </p>
          <div className="space-y-1">
            {data.keyLevels.map((lvl, idx) => (
              <div
                key={`${lvl.type}-${lvl.price}-${idx}`}
                className="flex items-baseline justify-between gap-2 border-b border-slate-100 dark:border-slate-800/80 pb-1 last:border-b-0"
              >
                <span
                  className={`font-mono font-semibold shrink-0 ${
                    lvl.type === 'support'
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-red-600 dark:text-red-400'
                  }`}
                >
                  {lvl.type === 'support' ? 'S' : 'R'} ${lvl.price.toFixed(2)}
                </span>
                <span className="text-[11px] text-slate-600 dark:text-slate-400 text-right truncate">
                  {lvl.basis}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {data.evidence.length > 0 && (
        <div className="space-y-1">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Evidence
          </p>
          <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-slate-700 dark:text-slate-300">
            {data.evidence.map((e, i) => (
              <li key={i}>{e}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="space-y-1 pt-1 border-t border-slate-100 dark:border-slate-800">
        <p className="text-[11px] text-slate-700 dark:text-slate-300">
          <span className="font-semibold text-slate-900 dark:text-slate-100">Invalidation: </span>
          {data.invalidation}
        </p>
        {data.risks.length > 0 && (
          <p className="text-[11px] text-slate-600 dark:text-slate-400">
            <span className="font-semibold text-slate-800 dark:text-slate-200">Risks: </span>
            {data.risks.join(' ')}
          </p>
        )}
        <p className="text-[10px] text-slate-500 dark:text-slate-400">
          Confidence basis: {data.confidence.reason}
        </p>
      </div>
    </div>
  );
}
