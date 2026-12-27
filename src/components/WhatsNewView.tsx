import React, { useState } from 'react';
import { ArrowLeft, ArrowUpRight, CheckCircle2 } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';

type UpdateCategory = 'All' | 'Trading' | 'Teams & Plans' | 'Experience';

interface UpdateCard {
  id: string;
  category: Exclude<UpdateCategory, 'All'>;
  title: string;
  summary: string;
  highlights: string[];
  target?: { kind: 'view'; view: 'chat' | 'trading' | 'plans' } | { kind: 'tab'; tab: string };
  ctaLabel?: string;
}

const UPDATES: UpdateCard[] = [
  {
    id: 'team-hub-plans',
    category: 'Teams & Plans',
    title: 'Team Plan ($75/mo) & Shared Team Hub',
    summary: 'Collaborate with up to 5 seats at $15/seat with shared setups, daily briefings, and clear plan renewal tracking.',
    highlights: [
      'Simple monthly lineup: Standard ($10/mo), Pro ($25/mo), Ultimate ($50/mo), and Team ($75/mo for 5 seats).',
      'Shared Desk Playbook to post trade ideas with entry, target, invalidation, and one-click Open Chart links.',
      'One-click Daily Desk Briefing copy and Markdown export for your group.',
      'Current plan, next renewal date, and days remaining right inside Plans & Usage.',
    ],
    target: { kind: 'view', view: 'plans' },
    ctaLabel: 'View Plans',
  },
  {
    id: 'live-lens',
    category: 'Trading',
    title: 'Live Lens & Instant Frame Analysis',
    summary: 'Keep your charts on screen and get real-time reads, comparisons, and quick jumps straight into execution.',
    highlights: [
      'Access Live Lens right from the main sidebar and trading bar.',
      'Compare frames side-by-side to spot shifting momentum and levels.',
      'Share PNG snapshots, challenge a read, or jump directly to Paper Trade.',
    ],
    target: { kind: 'tab', tab: 'livelens' },
    ctaLabel: 'Open Live Lens',
  },
  {
    id: 'paper-trading',
    category: 'Trading',
    title: 'Paper Trading with Custom Starting Equity',
    summary: 'Practice sizing, entries, and exits risk-free using the account size that matches your goals.',
    highlights: [
      'Pick a preset balance ($1k to $1M) or enter any custom starting equity ($100–$100M).',
      'Place Long and Short practice trades with live equity tracking and closed P&L history.',
    ],
    target: { kind: 'tab', tab: 'paper' },
    ctaLabel: 'Open Paper Trading',
  },
  {
    id: 'chart-tools',
    category: 'Trading',
    title: 'Key Levels, Counter-Arguments & Replay Practice',
    summary: 'Sharpen your reads with automatic daily reference lines, blind-spot checks, and candle replay drills.',
    highlights: [
      'Auto-marked Previous Day High (PDH), Low (PDL), and Close (PDC) on live charts.',
      'Challenge My Trade Idea argues the opposite side of your setup before you commit.',
      '“Since last analysis” diff banner highlights bias shifts, price moves, and updated levels.',
      'Chart Replay Game hides upcoming bars so you can call Up/Down and track streaks.',
    ],
    target: { kind: 'tab', tab: 'replay' },
    ctaLabel: 'Play Chart Replay',
  },
  {
    id: 'track-record-tradingview',
    category: 'Trading',
    title: 'Track Record Scoreboard & TradingView Bridge',
    summary: 'Review past directional calls transparently and jump straight to your TradingView charts anytime.',
    highlights: [
      'Track Record logs hit rate, streaks, and ticker breakdowns against real market moves.',
      'TradingView Bridge maps stocks, ETFs, crypto, FX, and futures with ready-to-paste Alert JSON.',
      'One-click Share PNG cards export chart analysis with symbol and disclaimer.',
    ],
    target: { kind: 'tab', tab: 'trackrecord' },
    ctaLabel: 'View Track Record',
  },
  {
    id: 'workspace-experience',
    category: 'Experience',
    title: 'OLED Black Theme, Quick Tour & Visual Guides',
    summary: 'A cleaner, faster workspace tuned for both desktop and mobile with built-in help when you want it.',
    highlights: [
      'True black OLED theme, customizable home dashboard, and swipeable mobile watchlist charts.',
      'Short, skippable film tour with real app previews you can replay anytime from the sidebar.',
      'Visual Tool Guides with screenshots, instant sample reads, and calm timeout retry messages.',
      'One-click JSON backup export and restore for your saved workspace data.',
    ],
    target: { kind: 'view', view: 'chat' },
    ctaLabel: 'Back to Chat',
  },
];

export function WhatsNewView() {
  const { setActiveView, setPendingTradingTab } = useWorkspace();
  const [filter, setFilter] = useState<UpdateCategory>('All');

  const visibleUpdates = UPDATES.filter(
    (entry) => filter === 'All' || entry.category === filter
  );

  const handleOpenTarget = (entry: UpdateCard) => {
    if (!entry.target) return;
    if (entry.target.kind === 'tab') {
      setPendingTradingTab(entry.target.tab);
      setActiveView('trading');
    } else {
      setActiveView(entry.target.view);
    }
  };

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8 space-y-8">
      <div className="space-y-4">
        <button
          type="button"
          onClick={() => setActiveView('chat')}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
        >
          <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Back to BRIVS AI</span>
        </button>

        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-1.5">
            <h1 className="text-3xl font-bold text-slate-900 dark:text-slate-100">
              What&apos;s New
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Features and upgrades ready to use across BRIVS AI.
            </p>
          </div>

          <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800 self-start">
            {(['All', 'Trading', 'Teams & Plans', 'Experience'] as UpdateCategory[]).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setFilter(cat)}
                className={`px-3 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                  filter === cat
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4">
        {visibleUpdates.map((entry) => (
          <article
            key={entry.id}
            className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4"
          >
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs">
                  <span className="font-semibold text-blue-600 dark:text-blue-400">
                    Update
                  </span>
                  <span className="text-slate-400">·</span>
                  <span className="text-slate-500 dark:text-slate-400">{entry.category}</span>
                </div>
                <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                  {entry.title}
                </h2>
                <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                  {entry.summary}
                </p>
              </div>
              {entry.target && entry.ctaLabel && (
                <button
                  type="button"
                  onClick={() => handleOpenTarget(entry)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400 whitespace-nowrap shrink-0 self-start"
                >
                  <span>{entry.ctaLabel}</span>
                  <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>

            <ul className="space-y-2 pt-3 border-t border-slate-100 dark:border-slate-800/80">
              {entry.highlights.map((item, idx) => (
                <li
                  key={idx}
                  className="flex items-start gap-2.5 text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed"
                >
                  <CheckCircle2
                    className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </article>
        ))}
      </div>
    </div>
  );
}
