import React, { useState } from 'react';
import { Check, Copy, Mail, X } from 'lucide-react';
import { buildFeedbackMailto, FEEDBACK_EMAIL } from '../utils/brivsHelpers';
import { BrivsLogo } from './BrivsLogo';

interface UpdatesFeedbackModalProps {
  open: boolean;
  onClose: () => void;
}

const RECENT_UPDATES: Array<{ date: string; area: string; note: string }> = [
  {
    date: 'Dec 26, 2026',
    area: 'Chart Replay Game, Share Cards & Visual Help',
    note: 'Added an interactive Chart Replay game (hide future bars, guess Up/Down, track streaks with zero AI calls), one-click Share PNG export cards with brivsai.com branding & disclaimer, real app screenshots inside Help Guides, an instant no-signup Sample Analysis demo, and a 1200×630 chart-analyst link preview.',
  },
  {
    date: 'Dec 26, 2026',
    area: 'TradingView Bridge & optional Help Guides',
    note: 'Added a dedicated TradingView tab with automatic symbol mapping, direct chart links, CSV/screenshot import shortcuts, and an Alert JSON template builder — plus an optional searchable Help & Tool Guides modal.',
  },
  {
    date: 'Dec 26, 2026',
    area: 'AI Analysis Track Record scoreboard',
    note: 'Live hit/miss scoreboard tracking every AI chart call against real prices (±0.5% band) with streaks, aligned move %, Pro breakdowns, live re-scoring, CSV export, and cloud-synced personal call logs.',
  },
  {
    date: 'Dec 26, 2026',
    area: 'Trading-first navigation & cleaner startup',
    note: 'Direct Markets and Research shortcuts from the main chat screen, sharper market prompts, and secondary workspace tools tucked cleanly under More tools.',
  },
  {
    date: 'Dec 26, 2026',
    area: 'Custom domain & Google Sign-In hardening',
    note: 'Updated security headers, popup handling, service worker exclusions, cache controls, and clear sign-in error guidance across desktop and mobile.',
  },
  {
    date: 'Dec 25, 2026',
    area: 'Automatic plan & Admin sync',
    note: 'Admin and paid Standard, Pro, and Ultimate memberships sync directly with the server and open straight into all 9 Pro trading desks.',
  },
  {
    date: 'Dec 24, 2026',
    area: 'Live global charts with Simple & Pro modes',
    note: 'Auto-refreshing stocks, ETFs, crypto, forex, indices, and futures with Forex pip precision, a calm 3-tab Simple view, and full Backtest, Options, Monte Carlo, and Playbook desks.',
  },
];

export function UpdatesFeedbackModal({ open, onClose }: UpdatesFeedbackModalProps) {
  const [topic, setTopic] = useState<'Feature Idea' | 'AI Quality' | 'Bug Report' | 'Billing'>('Feature Idea');
  const [message, setMessage] = useState('');
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const handleCopyEmail = async () => {
    try {
      await navigator.clipboard.writeText(FEEDBACK_EMAIL);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard unavailable
    }
  };

  const mailtoHref = buildFeedbackMailto(
    `BRIVS AI ${topic}`,
    message.trim()
      ? `${message.trim()}\n\n--\nSent from BRIVS AI Updates & Feedback`
      : 'Hi Brivs,\n\nHere is my feedback on BRIVS AI:\n'
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="BRIVS AI Updates and Feedback"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs"
    >
      <div className="w-full max-w-xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between gap-3 px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <BrivsLogo className="w-8 h-8 shrink-0" />
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                Live Roadmap &amp; Feedback
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                BRIVS AI is actively worked on and updated weekly
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close Updates and Feedback"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="p-6 space-y-6 max-h-[80vh] overflow-y-auto">
          <div className="space-y-3">
            <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Recent releases
            </h3>
            <ul className="divide-y divide-slate-200/80 dark:divide-slate-800/80 border-t border-b border-slate-200/80 dark:border-slate-800/80">
              {RECENT_UPDATES.map((item) => (
                <li key={item.area} className="py-3 text-xs space-y-1">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p className="font-semibold text-slate-900 dark:text-slate-100">{item.area}</p>
                    <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                      {item.date}
                    </span>
                  </div>
                  <p className="text-slate-600 dark:text-slate-400 leading-relaxed">{item.note}</p>
                </li>
              ))}
            </ul>
          </div>

          <div className="space-y-3 pt-4 border-t border-slate-200 dark:border-slate-800">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Send Feedback Directly to Brivs
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Questions, feature wishes, or AI suggestions go straight to{' '}
                  <span className="font-mono font-medium text-blue-600 dark:text-blue-400">
                    {FEEDBACK_EMAIL}
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleCopyEmail()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                {copied ? (
                  <Check className="w-3.5 h-3.5 text-green-600" aria-hidden="true" />
                ) : (
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>{copied ? 'Copied Email' : 'Copy Email'}</span>
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
              {(['Feature Idea', 'AI Quality', 'Bug Report', 'Billing'] as const).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setTopic(cat)}
                  className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
                    topic === cat
                      ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                      : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>

            <textarea
              rows={3}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Tell Brivs what you want built next, improved, or fixed..."
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />

            <div className="flex flex-wrap items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                Close
              </button>
              <a
                href={mailtoHref}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-medium hover:bg-blue-700 whitespace-nowrap"
              >
                <Mail className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Open Email to {FEEDBACK_EMAIL}</span>
              </a>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
