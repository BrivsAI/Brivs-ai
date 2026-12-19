import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Eye,
  EyeOff,
  Monitor,
  Moon,
  Sun,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import {
  loadHudState,
  publishHudState,
  subscribeHudState,
  type LiveHudSnapshot,
} from '../utils/hudSync';
import { BrivsLogo } from './BrivsLogo';

export function TradingHudView() {
  const { theme, toggleTheme } = useWorkspace();
  const [snapshot, setSnapshot] = useState<LiveHudSnapshot | null>(() => loadHudState());
  const [showChartPreview, setShowChartPreview] = useState(true);
  const [justSynced, setJustSynced] = useState(false);

  useEffect(() => {
    let flashTimer: number | undefined;
    const unsubscribe = subscribeHudState((next) => {
      setSnapshot(next);
      setJustSynced(true);
      if (flashTimer) window.clearTimeout(flashTimer);
      flashTimer = window.setTimeout(() => setJustSynced(false), 1800);
    });
    return () => {
      unsubscribe();
      if (flashTimer) window.clearTimeout(flashTimer);
    };
  }, []);

  const toggleAction = (idx: number) => {
    if (!snapshot) return;
    const updated: LiveHudSnapshot = {
      ...snapshot,
      checkedActions: {
        ...snapshot.checkedActions,
        [idx]: !snapshot.checkedActions[idx],
      },
      updatedAt: Date.now(),
    };
    setSnapshot(updated);
    publishHudState(updated);
  };

  const fullAppUrl = (() => {
    if (typeof window === 'undefined') return '/';
    const url = new URL(window.location.href);
    url.searchParams.delete('hud');
    return url.toString();
  })();

  const tradeRead = snapshot?.tradeRead;
  const biasLower = tradeRead?.bias.toLowerCase() ?? '';
  const isBull = biasLower.includes('bull');
  const isBear = biasLower.includes('bear');

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Compact Top Bar */}
      <header className="h-12 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 px-4 flex items-center justify-between gap-3 sticky top-0 z-20">
        <div className="flex items-center gap-2.5 min-w-0">
          <BrivsLogo className="w-6 h-6 shrink-0" />
          <span className="text-sm font-bold tracking-tight whitespace-nowrap">
            BRIVS Live HUD
          </span>
          <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">|</span>
          <span
            className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${
              snapshot
                ? 'text-green-600 dark:text-green-400'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <span
              className={`w-2 h-2 rounded-full ${
                snapshot
                  ? justSynced
                    ? 'bg-green-400 animate-ping'
                    : 'bg-green-500'
                  : 'bg-slate-400'
              }`}
              aria-hidden="true"
            />
            <span>
              {snapshot
                ? justSynced
                  ? 'Updated just now'
                  : `Synced ${snapshot.capturedAtLabel}`
                : 'Waiting for Monitor 1'}
            </span>
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {snapshot?.previewUrl && (
            <button
              type="button"
              onClick={() => setShowChartPreview((v) => !v)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              {showChartPreview ? (
                <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <Eye className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span className="hidden sm:inline">{showChartPreview ? 'Hide Chart' : 'Show Chart'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            {theme === 'dark' ? (
              <Sun className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <Moon className="w-3.5 h-3.5" aria-hidden="true" />
            )}
          </button>
          <a
            href={fullAppUrl}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Full Workspace</span>
          </a>
        </div>
      </header>

      <main className="flex-1 p-4 sm:p-5 max-w-5xl w-full mx-auto space-y-4">
        {!snapshot ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center space-y-3 mt-8">
            <Monitor className="w-10 h-10 text-blue-600 dark:text-blue-400 mx-auto" aria-hidden="true" />
            <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">
              Second-Screen Trading HUD Ready
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
              Leave this window on your second screen or next to TradingView. As soon as you click <strong>Analyze Frame Now</strong> (or turn on 15s Auto-Watch) in Screen Copilot, every live callout, entry, stop, target, and trap warning appears here instantly.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Primary Verdict Card */}
            {tradeRead ? (
              <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1">
                    <p className="text-xs font-medium text-blue-600 dark:text-blue-400">
                      Live Chart Verdict
                    </p>
                    <div className="flex items-baseline gap-3 flex-wrap">
                      <h1
                        className={`text-3xl font-extrabold tracking-tight ${
                          isBull
                            ? 'text-green-600 dark:text-green-400'
                            : isBear
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        {tradeRead.bias}
                      </h1>
                      <span className="text-lg font-mono font-bold text-slate-700 dark:text-slate-300">
                        Grade {tradeRead.setupGrade}
                      </span>
                    </div>
                  </div>
                  <div className="text-right">
                    <p className="text-xs text-slate-500 dark:text-slate-400">Conviction</p>
                    <p className="text-3xl font-extrabold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {tradeRead.convictionPct}%
                    </p>
                  </div>
                </div>

                <div className="h-2.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      isBull ? 'bg-green-600' : isBear ? 'bg-red-600' : 'bg-blue-600'
                    }`}
                    style={{ width: `${tradeRead.convictionPct}%` }}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3.5">
                    <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      Entry / Trigger
                    </p>
                    <p className="text-base font-mono font-bold text-slate-900 dark:text-slate-100 mt-1 tabular-nums">
                      {tradeRead.entryZone}
                    </p>
                  </div>
                  <div className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50/50 dark:bg-red-950/20 p-3.5">
                    <p className="text-xs font-medium text-red-600 dark:text-red-400">
                      Stop / Invalidation
                    </p>
                    <p className="text-base font-mono font-bold text-red-700 dark:text-red-300 mt-1 tabular-nums">
                      {tradeRead.invalidation}
                    </p>
                  </div>
                  <div className="rounded-lg border border-green-200 dark:border-green-900/60 bg-green-50/50 dark:bg-green-950/20 p-3.5">
                    <p className="text-xs font-medium text-green-700 dark:text-green-400">
                      Targets (T1 / T2)
                    </p>
                    <p className="text-base font-mono font-bold text-green-700 dark:text-green-300 mt-1 tabular-nums">
                      {tradeRead.targets}
                    </p>
                  </div>
                </div>

                {tradeRead.ifThenPlan && (
                  <p className="text-sm text-slate-800 dark:text-slate-200 leading-relaxed">
                    <span className="font-semibold">If-Then Game Plan: </span>
                    {tradeRead.ifThenPlan}
                  </p>
                )}

                {tradeRead.trapWarning && (
                  <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50/80 dark:bg-amber-950/30 p-3 text-sm text-amber-900 dark:text-amber-200">
                    <AlertTriangle
                      className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400"
                      aria-hidden="true"
                    />
                    <span>
                      <strong className="font-semibold">Trap Warning: </strong>
                      {tradeRead.trapWarning}
                    </span>
                  </div>
                )}
              </section>
            ) : (
              <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-2">
                <p className="text-xs font-medium text-blue-600 dark:text-blue-400">
                  Live Screen Summary ({snapshot.focusMode})
                </p>
                <p className="text-base font-semibold text-slate-900 dark:text-slate-100 leading-relaxed">
                  {snapshot.summary}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Tip: Switch Screen Copilot to <strong>Trading Chart &amp; Levels Vision</strong> mode to unlock the live Entry / Stop / Target verdict block here.
                </p>
              </section>
            )}

            {/* Split Bottom Row: Actions + Observations (+ optional live chart preview) */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
                <h2 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Next Steps Checklist
                </h2>
                {snapshot.nextActions.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">No steps listed yet.</p>
                ) : (
                  <div className="space-y-2">
                    {snapshot.nextActions.map((act, idx) => {
                      const done = Boolean(snapshot.checkedActions[idx]);
                      return (
                        <label
                          key={idx}
                          className="flex items-start gap-2.5 text-sm text-slate-800 dark:text-slate-200 cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={done}
                            onChange={() => toggleAction(idx)}
                            className="mt-1 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                          />
                          <span className={done ? 'line-through text-slate-400 dark:text-slate-500' : ''}>
                            {act}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                )}

                {snapshot.observations.length > 0 && (
                  <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
                    <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Key Chart Notes
                    </h3>
                    <ul className="list-disc pl-5 space-y-1 text-xs text-slate-600 dark:text-slate-400">
                      {snapshot.observations.map((obs, idx) => (
                        <li key={idx}>{obs}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              {showChartPreview && snapshot.previewUrl ? (
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 space-y-2">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Synced Frame ({snapshot.capturedAtLabel})
                  </p>
                  <div className="rounded-lg bg-slate-950 overflow-hidden aspect-video">
                    <img
                      src={snapshot.previewUrl}
                      alt="Synced chart frame"
                      className="w-full h-full object-contain"
                    />
                  </div>
                </div>
              ) : (
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-1.5">
                  <h2 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    What BRIVS Sees
                  </h2>
                  <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                    {snapshot.summary}
                  </p>
                </div>
              )}
            </div>

            <p className="text-[11px] text-center text-slate-500 dark:text-slate-400 pt-1">
              Educational decision-support overlay only — BRIVS AI does not execute trades or guarantee profits. Always respect your hard stop-loss.
            </p>
          </div>
        )}
      </main>
    </div>
  );
}
