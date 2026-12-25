import React, { useEffect, useState } from 'react';
import { ArrowUpRight, RefreshCw } from 'lucide-react';
import {
  buildPulsePrompt,
  formatPulseLabel,
  formatPulsePrice,
  normalizePulseRows,
  type MarketPulseRow,
} from '../utils/marketPulse';

const PULSE_CACHE_KEY = 'brivs_market_pulse_v1';
const PULSE_TTL_MS = 2 * 60 * 1000;
const PULSE_SYMBOLS = 'SPY,QQQ,NVDA,AAPL,BTC-USD';

interface LiveMarketPulseProps {
  onAskTicker: (prompt: string) => void;
  onOpenMarkets: () => void;
}

function readCachedPulse(): MarketPulseRow[] | null {
  try {
    const raw = sessionStorage.getItem(PULSE_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { ts?: number; rows?: unknown };
    if (typeof parsed.ts !== 'number' || Date.now() - parsed.ts > PULSE_TTL_MS) {
      return null;
    }
    const rows = normalizePulseRows(parsed.rows);
    return rows.length > 0 ? rows : null;
  } catch {
    return null;
  }
}

function writeCachedPulse(rows: MarketPulseRow[]) {
  try {
    sessionStorage.setItem(PULSE_CACHE_KEY, JSON.stringify({ ts: Date.now(), rows }));
  } catch {
    // Ignore storage quota errors
  }
}

export function LiveMarketPulse({ onAskTicker, onOpenMarkets }: LiveMarketPulseProps) {
  const [rows, setRows] = useState<MarketPulseRow[]>(() => readCachedPulse() ?? []);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const loadPulse = async (force = false) => {
    if (!force) {
      const cached = readCachedPulse();
      if (cached) {
        setRows(cached);
        return;
      }
    }
    setIsRefreshing(true);
    try {
      const res = await fetch(`/api/market/scanner?symbols=${encodeURIComponent(PULSE_SYMBOLS)}`);
      if (!res.ok) return;
      const data = (await res.json()) as { rows?: unknown };
      const normalized = normalizePulseRows(data.rows);
      if (normalized.length > 0) {
        setRows(normalized);
        writeCachedPulse(normalized);
      }
    } catch {
      // Gracefully keep cached data or hide strip when offline
    } finally {
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    void loadPulse(false);
  }, []);

  if (rows.length === 0) {
    return null;
  }

  return (
    <section
      aria-label="Live market pulse"
      className="rounded-xl border border-slate-200/75 dark:border-slate-800/80 bg-white/55 dark:bg-[#111722]/60 backdrop-blur-xs px-3.5 py-2.5 flex flex-col gap-2"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-[11px] font-medium text-slate-500 dark:text-slate-400">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" aria-hidden="true" />
          <span>Live Market Pulse</span>
          <span className="hidden sm:inline text-slate-400 dark:text-slate-500 font-normal">
            · Click any ticker for a grounded AI read
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            aria-label="Refresh live market pulse"
            onClick={() => void loadPulse(true)}
            disabled={isRefreshing}
            className="p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors disabled:opacity-50"
          >
            <RefreshCw className={`w-3 h-3 ${isRefreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onOpenMarkets}
            className="inline-flex items-center gap-0.5 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 transition-colors whitespace-nowrap"
          >
            <span>Charts</span>
            <ArrowUpRight className="w-3 h-3" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-1.5 lg:gap-0 lg:divide-x lg:divide-slate-200/70 dark:lg:divide-slate-800/80">
        {rows.slice(0, 5).map((row, idx) => {
          const isUp = row.dayChangePct >= 0;
          const isLastOddMobile = idx === 4;
          return (
            <button
              key={row.symbol}
              type="button"
              onClick={() => onAskTicker(buildPulsePrompt(row))}
              className={`group text-left rounded-lg lg:rounded-none lg:first:rounded-l-lg lg:last:rounded-r-lg px-2.5 lg:px-3 py-2 border border-slate-200/50 dark:border-slate-800/60 lg:border-transparent dark:lg:border-transparent hover:bg-white dark:hover:bg-[#161E2E] transition-colors min-w-0 ${
                isLastOddMobile ? 'col-span-2 sm:col-span-1' : ''
              }`}
            >
              <div className="flex items-baseline justify-between gap-1.5">
                <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors truncate">
                  {formatPulseLabel(row.symbol)}
                </span>
                <span
                  className={`font-mono tabular-nums text-[11px] font-medium shrink-0 ${
                    isUp
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {isUp ? '+' : ''}
                  {row.dayChangePct.toFixed(2)}%
                </span>
              </div>
              <div className="flex items-baseline justify-between gap-1.5 mt-0.5">
                <span className="font-mono tabular-nums text-[11px] text-slate-600 dark:text-slate-300 truncate">
                  ${formatPulsePrice(row.price)}
                </span>
                {row.rsi14 !== null && (
                  <span className="font-mono tabular-nums text-[10px] text-slate-400 dark:text-slate-500 shrink-0">
                    RSI {Math.round(row.rsi14)}
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
