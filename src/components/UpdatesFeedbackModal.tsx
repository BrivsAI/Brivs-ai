import React, { useState } from 'react';
import { Check, Copy, Mail, X } from 'lucide-react';
import { buildFeedbackMailto, FEEDBACK_EMAIL } from '../utils/brivsHelpers';
import { BrivsLogo } from './BrivsLogo';

interface UpdatesFeedbackModalProps {
  open: boolean;
  onClose: () => void;
}

const RECENT_UPDATES: Array<{ area: string; note: string }> = [
  {
    area: 'Lower Venmo-Only Plans ($5 / $15 / $35)',
    note: 'Simple @Brivs44 Venmo checkout — Standard $5/mo, Pro $15/mo, and Ultimate $35/mo — with Instant 24h Access Pass and direct creator alerts.',
  },
  {
    area: 'Upgraded Free-Tier Adaptive AI Routing',
    note: 'Prioritized Gemma 4 31B free fallback with adaptive reasoning depth tuned to your task and plan tier.',
  },
  {
    area: 'Voice Input, Prompt Polish & Focus Bar',
    note: 'Speak prompts hands-free, polish rough prompts in 1 click, filter chats, and use the header Focus Timer & Quick Note Capture anywhere.',
  },
  {
    area: 'Smarter Chat, Trading & Screen Copilot',
    note: 'Live Yahoo Finance charts, Options Greeks payoff lab, Promo Video Ad Studio, 4 AI note specialists, and Screen Copilot Q&A.',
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
          <div className="space-y-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Latest Improvements
            </h3>
            <ul className="space-y-2">
              {RECENT_UPDATES.map((item) => (
                <li
                  key={item.area}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3 text-xs space-y-0.5"
                >
                  <p className="font-semibold text-slate-900 dark:text-slate-100">{item.area}</p>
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
