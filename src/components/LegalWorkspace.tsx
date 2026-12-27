import React, { useState } from 'react';
import { ArrowLeft, Mail, ShieldCheck } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { FEEDBACK_EMAIL } from '../utils/brivsHelpers';

export function LegalWorkspace() {
  const { setActiveView } = useWorkspace();
  const initialTab =
    typeof window !== 'undefined' && window.location.pathname.toLowerCase().includes('terms')
      ? 'terms'
      : 'privacy';
  const [tab, setTab] = useState<'privacy' | 'terms'>(initialTab);

  return (
    <div className="max-w-3xl mx-auto px-4 md:px-8 py-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => setActiveView('home')}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          <span>Back to Workspace</span>
        </button>

        <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-1">
          <button
            type="button"
            onClick={() => setTab('privacy')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
              tab === 'privacy'
                ? 'bg-blue-600 text-white'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            Privacy Policy
          </button>
          <button
            type="button"
            onClick={() => setTab('terms')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
              tab === 'terms'
                ? 'bg-blue-600 text-white'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            Terms of Service
          </button>
        </div>
      </div>

      <article className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 md:p-8 space-y-5 text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
        <header className="space-y-1 border-b border-slate-200 dark:border-slate-800 pb-4">
          <div className="inline-flex items-center gap-2 text-blue-600 dark:text-blue-400 text-xs font-semibold">
            <ShieldCheck className="w-4 h-4" aria-hidden="true" />
            <span>BRIVS AI Legal</span>
          </div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
            {tab === 'privacy' ? 'Privacy Policy' : 'Terms of Service'}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Last updated: December 22, 2026
          </p>
        </header>

        {tab === 'privacy' ? (
          <div className="space-y-4">
            <section className="space-y-1.5">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                1. Information We Store
              </h2>
              <p>
                If you use BRIVS AI as a guest, your watchlist, chart preferences, and drawings stay in your browser&apos;s local storage. If you sign in with Google, we store your email address, display name, plan status, monthly usage counts, and workspace records you choose to save in our cloud database so they sync across devices.
              </p>
            </section>

            <section className="space-y-1.5">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                2. Payments &amp; Financial Information
              </h2>
              <p>
                BRIVS AI never collects or stores your credit card number, CVV, or bank account credentials on our servers. Card subscriptions (when enabled) are handled directly by Stripe&apos;s hosted checkout and billing portal. Manual Venmo payments store only your submitted handle, plan choice, and payment reference code for verification.
              </p>
            </section>

            <section className="space-y-1.5">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                3. AI Processing &amp; Screen Sharing
              </h2>
              <p>
                Prompts, selected chart candles, uploaded files, and screen frames you explicitly share are transmitted over encrypted HTTPS to server-side AI providers solely to generate your requested output. We do not sell your personal information.
              </p>
            </section>

            <section className="space-y-1.5">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                4. Emails &amp; Unsubscribing
              </h2>
              <p>
                Transactional billing receipts and payment alerts are sent only when needed for your account. Optional daily market briefs and product updates require opt-in and include a one-click unsubscribe link.
              </p>
            </section>

            <section className="space-y-1.5">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                5. Account Export &amp; Deletion
              </h2>
              <p>
                You may request a copy or full deletion of your account and stored data at any time by emailing{' '}
                <a className="text-blue-600 dark:text-blue-400 hover:underline" href={`mailto:${FEEDBACK_EMAIL}`}>
                  {FEEDBACK_EMAIL}
                </a>
                .
              </p>
            </section>
          </div>
        ) : (
          <div className="space-y-4">
            <section className="space-y-1.5">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                1. Educational Purpose — Not Financial Advice
              </h2>
              <p>
                BRIVS AI provides charting tools, indicator calculations, backtest utilities, and AI-assisted commentary strictly for educational and informational purposes. Nothing in the app is personalized financial, investment, tax, or legal advice. Trading involves risk of loss; verify prices and data independently before making decisions.
              </p>
            </section>

            <section className="space-y-1.5">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                2. Market Data &amp; Availability
              </h2>
              <p>
                Market quotes and historical bars are fetched from third-party public feeds and may be delayed, incomplete, or temporarily cached when an upstream feed slows down. We do not guarantee uninterrupted uptime or real-time exchange accuracy.
              </p>
            </section>

            <section className="space-y-1.5">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                3. Plans, Billing &amp; Cancellation
              </h2>
              <p>
                Paid plans (Standard $10/mo, Pro $25/mo, Ultimate $50/mo, and Team Annual $250/yr) renew monthly or annually when subscribed through hosted checkout. You can cancel anytime from the billing portal; access continues through the end of your current billing period. If a payment fails or is refunded, paid limits revert to the Free tier.
              </p>
            </section>

            <section className="space-y-1.5">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                4. Acceptable Use
              </h2>
              <p>
                Do not abuse automated endpoints, bypass rate limits, reverse-engineer access controls, or use the service for unlawful activity. We may pause accounts that threaten platform stability or other users.
              </p>
            </section>

            <section className="space-y-1.5">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                5. Contact
              </h2>
              <p>
                Questions about billing, refunds, or these terms? Reach us at{' '}
                <a className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline" href={`mailto:${FEEDBACK_EMAIL}`}>
                  <Mail className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{FEEDBACK_EMAIL}</span>
                </a>
                .
              </p>
            </section>
          </div>
        )}
      </article>
    </div>
  );
}
