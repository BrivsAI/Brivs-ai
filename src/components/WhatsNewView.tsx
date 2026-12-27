import React, { useState } from 'react';
import { ArrowLeft, ArrowUpRight, CheckCircle2 } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';

type ChangelogCategory = 'All' | 'Trading' | 'Design' | 'Platform';

interface ChangelogEntry {
  id: string;
  category: Exclude<ChangelogCategory, 'All'>;
  title: string;
  summary: string;
  items: string[];
  target?: { kind: 'view'; view: 'chat' | 'trading' | 'research' | 'plans' } | { kind: 'tab'; tab: string };
  ctaLabel?: string;
}

const CHANGELOG_ENTRIES: ChangelogEntry[] = [
  {
    id: 'team-plans-tour',
    category: 'Platform',
    title: 'Team Annual Plan, Renewal Tracking & Quick Film Tour',
    summary: 'New ways to collaborate with your trading desk, track your membership at a glance, and explore BRIVS AI faster on your first visit.',
    items: [
      'Updated plans: Standard ($10/mo), Pro ($25/mo), Ultimate ($50/mo), and Team Annual ($250/yr · ~$20.83/mo) with up to 5 seats.',
      'Team Hub featuring a Shared Desk Playbook, seat roster management, and one-click Daily Desk Briefing Markdown export.',
      'Current plan, next renewal date, and days remaining displayed clearly inside Plans & Usage.',
      'Smoother timeout fallback messages across Chat, Market Terminal, and Live Lens so you never lose a prompt or waste quota.',
      'Short, skippable film tour showcasing key tools with play/pause controls and instant skip.',
    ],
    target: { kind: 'view', view: 'plans' },
    ctaLabel: 'View Plans',
  },
  {
    id: 'live-lens-paper',
    category: 'Trading',
    title: 'Live Lens & Custom Paper Trading Balances',
    summary: 'Live Lens is now front and center alongside flexible starting balances for risk-free practice trading.',
    items: [
      'Live Lens added to the main sidebar and trading bar with one-click Share PNG cards, frame comparison, Challenge this read, and Paper Trade shortcuts.',
      'Custom Paper Trading starting equity presets ($1k to $1M) plus any custom dollar balance ($100–$100M).',
      'Smoother tab switching so opening a new tab keeps you right where you intended.',
    ],
    target: { kind: 'tab', tab: 'livelens' },
    ctaLabel: 'Open Live Lens',
  },
  {
    id: 'paper-oled-polish',
    category: 'Trading',
    title: 'Paper Trading Desk, Key Levels & OLED Black Theme',
    summary: 'A cleaner look across desktop and mobile with true black OLED mode, automatic daily levels, and built-in counter-argument checks.',
    items: [
      'Virtual Paper Trading desk with live equity tracking, Long/Short orders, and closed P&L history.',
      'Auto-marked Previous Day High (PDH), Low (PDL), and Close (PDC) right on the live candlestick chart.',
      'Challenge My Trade Idea button that argues the opposite side of your setup to check blind spots.',
      'Automatic “Since last analysis” diff banner highlighting bias shifts, price moves, confidence changes, and new levels.',
      'True black OLED theme, cleaner layout with secondary desks tucked under More, customizable home dashboard, and swipeable mobile watchlist charts.',
      'Full JSON backup export and restore for your browser-saved data.',
    ],
    target: { kind: 'tab', tab: 'paper' },
    ctaLabel: 'Open Paper Trading',
  },
  {
    id: 'replay-share-demo',
    category: 'Trading',
    title: 'Chart Replay Game, Share Cards & Instant Sample Read',
    summary: 'Practice calling real market candles, download branded analysis snapshots, and try a live sample readout right away.',
    items: [
      'Chart Replay Game hides the next 5, 10, or 20 bars so you can call Up/Down, watch the reveal, and track streaks.',
      'One-click Share button saves analysis as a clean PNG card with symbol and educational disclaimer.',
      'Visual Help & Tool Guides with step-by-step screenshots and click-to-enlarge previews.',
      'Try Sample Analysis button inside Market Terminal so new visitors can explore a complete readout immediately.',
    ],
    target: { kind: 'tab', tab: 'replay' },
    ctaLabel: 'Play Chart Replay',
  },
  {
    id: 'tradingview-help',
    category: 'Platform',
    title: 'TradingView Bridge & Searchable Tool Guides',
    summary: 'Jump straight from any symbol to TradingView Supercharts, screeners, and calendars with automatic ticker mapping.',
    items: [
      'Auto-maps stocks, ETFs, crypto, FX, and futures directly into TradingView links.',
      'Ready-to-paste Alert JSON builder for webhook workflows.',
      'Searchable Help & Tool Guides covering every tool in the workspace.',
    ],
    target: { kind: 'tab', tab: 'tradingview' },
    ctaLabel: 'Open TradingView Bridge',
  },
  {
    id: 'track-record',
    category: 'Trading',
    title: 'AI Analysis Track Record Scoreboard',
    summary: 'Transparent hit and miss tracking for directional chart calls measured against real market moves.',
    items: [
      'Tracks Global Live and personal My Calls history with Hit Rate %, streaks, and average aligned move.',
      'Ticker breakdowns, live re-scoring, and CSV export on paid tiers.',
    ],
    target: { kind: 'tab', tab: 'trackrecord' },
    ctaLabel: 'View Track Record',
  },
  {
    id: 'home-pulse',
    category: 'Design',
    title: 'Live Market Pulse & Cleaner Home Screen',
    summary: 'A calmer starting workspace with live market readings ready as soon as you open BRIVS AI.',
    items: [
      'Live Market Pulse ticker row right on the home screen for quick, grounded chart reads.',
      'Simplified Google Sign-In and smoother plan sync across devices.',
    ],
    target: { kind: 'view', view: 'chat' },
    ctaLabel: 'Back to Chat',
  },
];

export function WhatsNewView() {
  const { setActiveView, setPendingTradingTab } = useWorkspace();
  const [filter, setFilter] = useState<ChangelogCategory>('All');

  const visibleEntries = CHANGELOG_ENTRIES.filter(
    (entry) => filter === 'All' || entry.category === filter
  );

  const handleOpenTarget = (entry: ChangelogEntry) => {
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
              New features and improvements available in BRIVS AI.
            </p>
          </div>

          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800 self-start">
            {(['All', 'Trading', 'Design', 'Platform'] as ChangelogCategory[]).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setFilter(cat)}
                className={`px-3 py-1 rounded-md text-xs font-medium transition-colors ${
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

      <div className="space-y-5">
        {visibleEntries.map((entry) => (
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

            <ul className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800/80">
              {entry.items.map((item, idx) => (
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
