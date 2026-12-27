import React, { useMemo, useState } from 'react';
import { SlidersHorizontal, Wallet } from 'lucide-react';
import { LiveMarketPulse } from './LiveMarketPulse';
import { useWorkspace } from '../context/WorkspaceContext';
import { loadPaperAccount } from '../utils/paperAccount';

export const HOME_PREFS_KEY = 'brivs_home_prefs_v1';

interface HomePrefs {
  showPulse: boolean;
  showStarters: boolean;
  showPaperSnapshot: boolean;
}

const DEFAULT_HOME_PREFS: HomePrefs = {
  showPulse: true,
  showStarters: true,
  showPaperSnapshot: false,
};

function loadHomePrefs(): HomePrefs {
  try {
    const raw = localStorage.getItem(HOME_PREFS_KEY);
    if (!raw) return DEFAULT_HOME_PREFS;
    const parsed = JSON.parse(raw);
    return {
      showPulse: parsed?.showPulse !== false,
      showStarters: parsed?.showStarters !== false,
      showPaperSnapshot: Boolean(parsed?.showPaperSnapshot),
    };
  } catch {
    return DEFAULT_HOME_PREFS;
  }
}

interface HomeDashboardSectionsProps {
  onAskTicker: (prompt: string) => void;
  onOpenMarkets: () => void;
  starterPrompts: React.ReactNode;
}

export function HomeDashboardSections({
  onAskTicker,
  onOpenMarkets,
  starterPrompts,
}: HomeDashboardSectionsProps) {
  const { setActiveView, setPendingTradingTab } = useWorkspace();
  const [prefs, setPrefs] = useState<HomePrefs>(() => loadHomePrefs());
  const [editing, setEditing] = useState(false);

  const paperSummary = useMemo(() => {
    const acct = loadPaperAccount();
    return {
      cash: acct.cash,
      openCount: acct.positions.length,
      closedCount: acct.closedTrades.length,
    };
  }, [prefs.showPaperSnapshot]);

  const togglePref = (key: keyof HomePrefs) => {
    setPrefs((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      try {
        localStorage.setItem(HOME_PREFS_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage quota error
      }
      return next;
    });
  };

  return (
    <div className="space-y-4">
      {prefs.showPulse && (
        <LiveMarketPulse onAskTicker={onAskTicker} onOpenMarkets={onOpenMarkets} />
      )}

      {prefs.showPaperSnapshot && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3 flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-3">
            <Wallet className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" aria-hidden="true" />
            <div className="text-xs">
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                Paper Account
              </span>
              <span className="text-slate-500 dark:text-slate-400 ml-2 font-mono tabular-nums">
                ${paperSummary.cash.toLocaleString('en-US', { maximumFractionDigits: 0 })} cash ·{' '}
                {paperSummary.openCount} open · {paperSummary.closedCount} closed
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setPendingTradingTab('paper');
              setActiveView('trading');
            }}
            className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
          >
            Open Paper Desk →
          </button>
        </div>
      )}

      {prefs.showStarters && starterPrompts}

      {/* Quiet Customize Home link */}
      <div className="flex flex-col items-end gap-2 pt-0.5">
        <button
          type="button"
          onClick={() => setEditing((v) => !v)}
          className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors"
        >
          <SlidersHorizontal className="w-3 h-3" aria-hidden="true" />
          <span>{editing ? 'Done customizing' : 'Customize home'}</span>
        </button>

        {editing && (
          <div className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3 flex flex-wrap items-center gap-4 text-xs">
            <label className="inline-flex items-center gap-2 cursor-pointer text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={prefs.showPulse}
                onChange={() => togglePref('showPulse')}
                className="accent-blue-600"
              />
              <span>Live Market Pulse</span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={prefs.showStarters}
                onChange={() => togglePref('showStarters')}
                className="accent-blue-600"
              />
              <span>Starter Prompts</span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={prefs.showPaperSnapshot}
                onChange={() => togglePref('showPaperSnapshot')}
                className="accent-blue-600"
              />
              <span>Paper Account Snapshot</span>
            </label>
          </div>
        )}
      </div>
    </div>
  );
}
