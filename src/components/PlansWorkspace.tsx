import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  ArrowRight,
  Check,
  ChevronDown,
  Copy,
  CreditCard,
  ExternalLink,
  HardDrive,
  KeyRound,
  Loader2,
  Mail,
  Minus,
  QrCode,
  ShieldCheck,
  Zap,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import {
  ADMIN_EMAIL,
  buildFeedbackMailto,
  buildVenmoPayUrl,
  daysUntilRenewal,
  FEEDBACK_EMAIL,
  formatRenewalDate,
  generatePaymentReference,
  getPlanDefinition,
  PLAN_CATALOG,
  VENMO_HANDLE,
  type PaidPlanTier,
} from '../utils/brivsHelpers';
import { authFetch } from '../utils/apiClient';
import { getPlanConfig } from '../../shared/plans';

const SAVED_VENMO_KEY = 'brivs_saved_venmo_handle_v1';

export function PlansWorkspace() {
  const {
    plan,
    subscriptionStatus,
    renewalDate,
    billingCycle,
    hasProvisionalPassActive,
    messagesUsed,
    analysesUsed,
    user,
    isAdmin,
    setActiveView,
    setPendingTradingTab,
    setBackupOpen,
    signIn,
    signOut,
    authError,
    myPaymentRequests,
    submitVenmoPaymentRequest,
    redeemAccessCode,
    adminPaymentRequests,
    adminUsers,
  } = useWorkspace();

  const currentDef = getPlanDefinition(plan);
  const msgPct = Math.min(100, Math.round((messagesUsed / currentDef.monthlyMessages) * 100));
  const analysisPct = Math.min(100, Math.round((analysesUsed / currentDef.monthlyAnalyses) * 100));

  // Venmo Checkout State
  const [checkoutPlan, setCheckoutPlan] = useState<PaidPlanTier | null>(null);
  const [venmoHandleInput, setVenmoHandleInput] = useState(() => {
    try {
      return localStorage.getItem(SAVED_VENMO_KEY) || '';
    } catch {
      return '';
    }
  });
  const [paymentRef, setPaymentRef] = useState(() => generatePaymentReference());
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [isSubmittingVenmo, setIsSubmittingVenmo] = useState(false);
  const [venmoMessage, setVenmoMessage] = useState<{
    type: 'ok' | 'err';
    text: string;
    receiptMailto?: string;
  } | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  // Access Code Redemption State (tucked behind quiet toggle)
  const [showCodeRedeem, setShowCodeRedeem] = useState(false);
  const [codeInput, setCodeInput] = useState('');
  const [isRedeeming, setIsRedeeming] = useState(false);
  const [codeMessage, setCodeMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Email notification preferences (safe no-op when RESEND_API_KEY is unset)
  const [emailPrefs, setEmailPrefs] = useState<{
    dailyBriefOptIn: boolean;
    watchlistAlertsOptIn: boolean;
    marketingOptIn: boolean;
    emailConfigured: boolean;
  } | null>(null);
  const [prefsNotice, setPrefsNotice] = useState<string | null>(null);
  const [stripeStatus, setStripeStatus] = useState<{ configured: boolean; mode: string } | null>(null);
  const [stripeBusyPlan, setStripeBusyPlan] = useState<string | null>(null);
  const [stripeError, setStripeError] = useState<string | null>(null);

  useEffect(() => {
    void fetch('/api/billing/stripe/status')
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { configured?: boolean; mode?: string } | null) => {
        if (d) setStripeStatus({ configured: Boolean(d.configured), mode: String(d.mode || 'unconfigured') });
      })
      .catch(() => {});
  }, []);

  const handleStripeCheckout = async (tier: PaidPlanTier) => {
    setStripeError(null);
    if (!user) {
      await signIn();
      return;
    }
    setStripeBusyPlan(tier);
    try {
      const res = await authFetch('/api/billing/stripe/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ plan: tier }),
      });
      const data = (await res.json()) as { url?: string; error?: string };
      if (!res.ok || !data.url) throw new Error(data.error || 'Could not start card checkout.');
      window.location.assign(data.url);
    } catch (err) {
      setStripeError(err instanceof Error ? err.message : 'Unable to start card checkout.');
    } finally {
      setStripeBusyPlan(null);
    }
  };

  const handleStripePortal = async () => {
    setStripeError(null);
    setStripeBusyPlan('portal');
    try {
      const res = await authFetch('/api/billing/stripe/portal', { method: 'POST' });
      const data = (await res.json()) as { url?: string; error?: string };
      if (!res.ok || !data.url) throw new Error(data.error || 'Could not open billing portal.');
      window.location.assign(data.url);
    } catch (err) {
      setStripeError(err instanceof Error ? err.message : 'Unable to open billing portal.');
    } finally {
      setStripeBusyPlan(null);
    }
  };

  useEffect(() => {
    if (!user) return;
    void authFetch('/api/email/preferences')
      .then((r) => (r.ok ? r.json() : null))
      .then(
        (
          d: {
            emailConfigured?: boolean;
            preferences?: {
              dailyBriefOptIn?: boolean;
              watchlistAlertsOptIn?: boolean;
              marketingOptIn?: boolean;
            };
          } | null
        ) => {
          if (d?.preferences) {
            setEmailPrefs({
              dailyBriefOptIn: Boolean(d.preferences.dailyBriefOptIn),
              watchlistAlertsOptIn: Boolean(d.preferences.watchlistAlertsOptIn),
              marketingOptIn: Boolean(d.preferences.marketingOptIn),
              emailConfigured: Boolean(d.emailConfigured),
            });
          }
        }
      )
      .catch(() => {});
  }, [user]);

  const toggleEmailPref = async (
    field: 'dailyBriefOptIn' | 'watchlistAlertsOptIn' | 'marketingOptIn'
  ) => {
    if (!emailPrefs) return;
    const nextVal = !emailPrefs[field];
    setEmailPrefs({ ...emailPrefs, [field]: nextVal });
    setPrefsNotice(null);
    try {
      const res = await authFetch('/api/email/preferences', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ [field]: nextVal, unsubscribedAll: false }),
      });
      if (res.ok) setPrefsNotice('Preferences saved.');
    } catch {
      setPrefsNotice('Could not save preferences.');
    }
  };

  const pendingRequestsCount = adminPaymentRequests.filter((r) => r.status === 'pending').length;
  const activePaidCount = adminUsers.filter(
    (u) => u.subscriptionStatus === 'active' && u.plan !== 'Free' && u.email.toLowerCase() !== ADMIN_EMAIL.toLowerCase()
  ).length;

  const selectedCheckoutDef = checkoutPlan
    ? PLAN_CATALOG.find((p) => p.tier === checkoutPlan) ?? null
    : null;

  const venmoUrl = selectedCheckoutDef
    ? buildVenmoPayUrl(
        VENMO_HANDLE,
        selectedCheckoutDef.priceUsd,
        `${paymentRef} BRIVS AI ${selectedCheckoutDef.tier}`
      )
    : '';

  useEffect(() => {
    let active = true;
    if (!venmoUrl) {
      setQrDataUrl('');
      return;
    }
    QRCode.toDataURL(venmoUrl, {
      width: 220,
      margin: 2,
      color: { dark: '#0f172a', light: '#ffffff' },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [venmoUrl]);

  const handleCopy = async (label: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(label);
      setTimeout(() => setCopiedField(null), 2000);
    } catch {
      try {
        const el = document.createElement('textarea');
        el.value = value;
        el.setAttribute('readonly', '');
        el.style.position = 'fixed';
        el.style.opacity = '0';
        document.body.appendChild(el);
        el.select();
        document.execCommand('copy');
        document.body.removeChild(el);
        setCopiedField(label);
        setTimeout(() => setCopiedField(null), 2000);
      } catch {
        // Clipboard unavailable in this context
      }
    }
  };

  const hasOpenPendingRequest = myPaymentRequests.some((r) => r.status === 'pending');

  const openVenmoCheckout = (tier: PaidPlanTier) => {
    setCheckoutPlan(tier);
    setPaymentRef(generatePaymentReference());
    setVenmoMessage(null);
  };

  const handleSubmitVenmo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!checkoutPlan || !selectedCheckoutDef) return;
    setVenmoMessage(null);
    setIsSubmittingVenmo(true);
    const submittedHandle = venmoHandleInput.trim();
    const submittedRef = paymentRef;

    try {
      try {
        localStorage.setItem(SAVED_VENMO_KEY, submittedHandle);
      } catch {
        // Ignore storage error
      }
      const result = await submitVenmoPaymentRequest(
        checkoutPlan,
        submittedHandle,
        submittedRef
      );
      const alertDone = result.notifiedChannels.length > 0;
      const receiptMailto = buildFeedbackMailto(
        `BRIVS AI Venmo Payment (${checkoutPlan}) · ${submittedRef}`,
        `Plan: ${checkoutPlan} ($${selectedCheckoutDef.priceUsd}/mo)\nVenmo Handle: ${submittedHandle}\nReference: ${submittedRef}\nAccount Email: ${user?.email || ''}`
      );
      setVenmoMessage({
        type: 'ok',
        text: result.provisionalUnlocked
          ? `Instant 24-hour ${checkoutPlan} Pass activated! Use all ${checkoutPlan} features right away while @${VENMO_HANDLE} approves your payment.${alertDone ? ' Brivs was also notified automatically.' : ''}`
          : `Approval request submitted.${alertDone ? ' Brivs was notified automatically — once approved, your ' : ' Once @' + VENMO_HANDLE + ' approves your Venmo payment, your '}${checkoutPlan} plan unlocks immediately.`,
        receiptMailto,
      });
    } catch (err) {
      setVenmoMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to submit payment request.',
      });
    } finally {
      setIsSubmittingVenmo(false);
    }
  };

  const handleRedeemCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!codeInput.trim()) return;
    setCodeMessage(null);
    setIsRedeeming(true);
    try {
      const result = await redeemAccessCode(codeInput);
      setCodeInput('');
      setCodeMessage({
        type: 'ok',
        text: `Access code accepted. Your account is now active on the ${result.plan} plan.`,
      });
    } catch (err) {
      setCodeMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not redeem access code.',
      });
    } finally {
      setIsRedeeming(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-5 sm:px-6 py-8 sm:py-10 space-y-8">
      <div className="space-y-2 max-w-2xl">
        <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-blue-600 dark:text-blue-400">
          Transparent Pricing
        </p>
        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
          Membership Plans &amp; Usage
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
          Built around server-computed indicators, structured chart reads with invalidation levels, and always-saved data. Pay by card when enabled or send via Venmo (@{VENMO_HANDLE}) with no code needed — get a 24-hour pass while we approve your request.
        </p>
      </div>

      {/* Account Sync & Usage Meters */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
        <div className="md:col-span-5 bg-white dark:bg-[#0E131D] border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 flex flex-col justify-between gap-4">
          <div className="space-y-1.5">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              BRIVS AI Account
            </h2>
            {user ? (
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                Signed in as{' '}
                <span className="font-medium text-slate-900 dark:text-slate-100">{user.email}</span>
                {isAdmin ? ' (Creator Admin).' : '. Your plan and workspace sync across devices.'}
              </p>
            ) : (
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                Guest mode saves everything on this device. Sign in with Google to sync across devices and keep your membership active anywhere.
              </p>
            )}
            {authError && (
              <p role="alert" className="text-xs text-red-600 dark:text-red-400 pt-1">
                {authError}
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {user ? (
              <button
                type="button"
                onClick={() => void signOut()}
                className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
              >
                Sign Out
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void signIn()}
                className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium hover:opacity-90 transition-opacity"
              >
                Sign in with Google
              </button>
            )}
            <button
              type="button"
              onClick={() => setBackupOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
            >
              <HardDrive className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Backup &amp; Sync</span>
            </button>
          </div>
        </div>

        <div className="md:col-span-7 bg-white dark:bg-[#0E131D] border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Current Plan &amp; Allowance ({isAdmin ? 'Creator Admin' : currentDef.tier})
            </h2>
            <span
              className={`text-xs whitespace-nowrap ${
                hasProvisionalPassActive || isAdmin || subscriptionStatus === 'active'
                  ? 'text-blue-600 dark:text-blue-400 font-medium'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {isAdmin
                ? 'All Pro, Ultimate & Team features unlocked'
                : subscriptionStatus === 'active'
                ? `Active · ${billingCycle === 'annual' ? 'Annual' : 'Monthly'}`
                : hasProvisionalPassActive
                ? '24h Instant Pass Active · awaiting @Brivs44 check'
                : 'Free trial limit'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-xl border border-slate-100 dark:border-slate-800/80 bg-slate-50/70 dark:bg-slate-950/60 p-3 text-xs">
            <div>
              <p className="text-slate-500 dark:text-slate-400">Current Plan</p>
              <p className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                {isAdmin ? 'Creator Admin' : currentDef.tier === 'Team' ? 'Team ($75/mo)' : currentDef.tier}
              </p>
            </div>
            <div>
              <p className="text-slate-500 dark:text-slate-400">Next Renewal Date</p>
              <p className="font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                {isAdmin
                  ? 'No expiry'
                  : subscriptionStatus === 'active' && renewalDate
                  ? formatRenewalDate(renewalDate)
                  : hasProvisionalPassActive
                  ? '24h temp pass'
                  : 'Free tier · none'}
              </p>
            </div>
            <div>
              <p className="text-slate-500 dark:text-slate-400">Time Remaining</p>
              <p className="font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                {isAdmin
                  ? 'Unlimited'
                  : subscriptionStatus === 'active' && renewalDate
                  ? `${daysUntilRenewal(renewalDate) ?? 0} days left`
                  : billingCycle === 'annual'
                  ? 'Annual cycle'
                  : 'Upgrade anytime'}
              </p>
            </div>
          </div>

          <div className="space-y-3">
            <div className="space-y-1.5">
              <div className="flex items-baseline justify-between gap-3 text-xs">
                <span className="text-slate-600 dark:text-slate-400">Chat Messages</span>
                <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0">
                  {isAdmin ? `${messagesUsed} / Unlimited` : `${messagesUsed} / ${currentDef.monthlyMessages}`}
                </span>
              </div>
              <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-blue-600 rounded-full transition-all"
                  style={{ width: `${isAdmin ? 100 : msgPct}%` }}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-baseline justify-between gap-3 text-xs">
                <span className="text-slate-600 dark:text-slate-400">
                  Deep Analyses (Projects, Market Briefs, Research, Files)
                </span>
                <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0">
                  {isAdmin ? `${analysesUsed} / Unlimited` : `${analysesUsed} / ${currentDef.monthlyAnalyses}`}
                </span>
              </div>
              <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-slate-900 dark:bg-slate-300 rounded-full transition-all"
                  style={{ width: `${isAdmin ? 100 : analysisPct}%` }}
                />
              </div>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed pt-1">
              {isAdmin
                ? 'Creator admin access has no daily or monthly cap.'
                : `Includes a daily fair-use cap of ${getPlanConfig(currentDef.tier).dailyAiCap} AI requests/day (timed-out requests never burn quota). Cancel anytime — access continues through the end of your billing period.`}
            </p>
          </div>
        </div>
      </div>

      {/* 4 Paid Membership Tiers */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        {PLAN_CATALOG.map((item) => {
          const isCurrent = item.tier === plan && subscriptionStatus === 'active';
          const isProvisionalCurrent = item.tier === plan && hasProvisionalPassActive;
          const isSelectedForCheckout = checkoutPlan === item.tier;
          const isFeatured = Boolean(item.featured);
          return (
            <div
              key={item.tier}
              className={`rounded-2xl border p-6 flex flex-col justify-between gap-6 transition-colors ${
                isCurrent || isProvisionalCurrent || isSelectedForCheckout
                  ? 'bg-white dark:bg-[#0E131D] border-blue-600 ring-1 ring-blue-600/25'
                  : isFeatured
                  ? 'bg-white dark:bg-[#0E131D] border-blue-500/70 shadow-sm'
                  : 'bg-white dark:bg-[#0E131D] border-slate-200/80 dark:border-slate-800'
              }`}
            >
              <div className="space-y-4">
                <div className="space-y-1">
                  <p
                    className={`text-xs ${
                      isFeatured
                        ? 'font-semibold text-blue-600 dark:text-blue-400'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {isFeatured ? `Most Popular · ${item.audience}` : item.audience}
                  </p>
                  <h3 className="text-xl font-bold text-slate-900 dark:text-slate-100">
                    {item.tier}
                  </h3>
                </div>

                <div className="flex items-baseline gap-1.5">
                  <span className="text-3xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {item.priceLabel}
                  </span>
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    {item.cadence}
                  </span>
                </div>

                <div className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-400 pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1">
                  <p>{item.monthlyMessages.toLocaleString()} messages / mo</p>
                  <p>{item.monthlyAnalyses.toLocaleString()} workspace analyses / mo</p>
                </div>

                <ul className="space-y-2 pt-1">
                  {item.highlights.map((h) => (
                    <li key={h} className="flex items-start gap-2 text-sm text-slate-700 dark:text-slate-300">
                      <Check className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" aria-hidden="true" />
                      <span>{h}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="space-y-2">
                {stripeStatus?.configured && !isCurrent && !isProvisionalCurrent && (
                  <button
                    type="button"
                    disabled={stripeBusyPlan !== null}
                    onClick={() => void handleStripeCheckout(item.tier as PaidPlanTier)}
                    className="w-full py-2.5 px-4 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-sm font-medium hover:opacity-90 transition-opacity inline-flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    <CreditCard className="w-4 h-4" aria-hidden="true" />
                    <span>
                      {stripeBusyPlan === item.tier
                        ? 'Redirecting…'
                        : `Pay ${item.priceLabel}/mo with Card`}
                    </span>
                  </button>
                )}
                {item.tier === 'Team' && (
                  <button
                    type="button"
                    onClick={() => {
                      setPendingTradingTab('team');
                      setActiveView('trading');
                    }}
                    className="w-full py-2 px-4 rounded-lg border border-blue-200 dark:border-blue-900 text-xs font-medium text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/30"
                  >
                    Preview Team Hub →
                  </button>
                )}
                {stripeStatus?.configured && isCurrent && (
                  <button
                    type="button"
                    disabled={stripeBusyPlan !== null}
                    onClick={() => void handleStripePortal()}
                    className="w-full py-2 px-4 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    {stripeBusyPlan === 'portal' ? 'Opening portal…' : 'Manage Billing / Cancel'}
                  </button>
                )}
                <button
                  type="button"
                  disabled={isCurrent || isProvisionalCurrent}
                  onClick={() => openVenmoCheckout(item.tier as PaidPlanTier)}
                  className={`w-full py-2.5 px-4 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                    isCurrent || isProvisionalCurrent
                      ? 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 cursor-default'
                      : 'bg-blue-600 text-white hover:bg-blue-700'
                  }`}
                >
                  {isCurrent
                    ? 'Active Plan'
                    : isProvisionalCurrent
                    ? '24h Instant Pass Active'
                    : `Pay ${item.priceLabel} via Venmo`}
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {stripeError && (
        <p role="alert" className="text-xs text-red-600 dark:text-red-400">
          {stripeError}
        </p>
      )}

      {/* Side-by-Side Feature Matrix */}
      <section
        aria-label="Plan feature comparison"
        className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#0E131D] overflow-hidden"
      >
        <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800/80">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Compare Every Plan Side by Side
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Honest limits and real tools — no fake signals or vague promises.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs min-w-[600px]">
            <thead>
              <tr className="border-b border-slate-100 dark:border-slate-800/80 text-slate-500 dark:text-slate-400">
                <th className="py-3 px-6 font-medium">Capability</th>
                <th className="py-3 px-3 font-medium text-center">Free ($0)</th>
                <th className="py-3 px-3 font-medium text-center">Standard ($10)</th>
                <th className="py-3 px-3 font-semibold text-center text-blue-600 dark:text-blue-400">Pro ($25)</th>
                <th className="py-3 px-3 font-medium text-center">Ultimate ($50)</th>
                <th className="py-3 px-4 font-semibold text-center text-slate-900 dark:text-slate-100">Team ($75/mo)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 text-slate-700 dark:text-slate-300">
              {[
                { label: 'AI Chart Analyses / month', values: ['5', '40', '200', '1,000', '1,200'] },
                { label: 'Chat Messages / month', values: ['12', '250', '1,200', '5,000', '6,000'] },
                { label: 'Daily Fair-Use Cap', values: ['8 / day', '45 / day', '150 / day', '400 / day', '500 / day'] },
                { label: 'Seats Included', values: ['1', '1', '1', '1', '5 seats'] },
                { label: 'Model Routing Tier', values: ['Fast capped', 'Paid fast', 'Deep reasoning', 'Priority strongest', 'Priority strongest'] },
                { label: 'Live Chart, Scanner & Backtest Lab', values: [true, true, true, true, true] },
                { label: 'Local Auto-Save & JSON Backup', values: [true, true, true, true, true] },
                { label: 'Cloud Sync Across Devices', values: [true, true, true, true, true] },
                { label: 'Live Lens (Screen Vision & HUD)', values: [false, true, true, true, true] },
                { label: 'Media Studio (Images & Motion Video)', values: [false, true, true, true, true] },
                { label: 'Options Payoff Lab & Monte Carlo', values: [false, false, true, true, true] },
                { label: 'Team Hub (Shared Playbook & Briefings)', values: [false, false, false, false, true] },
              ].map((row) => (
                <tr key={row.label} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors">
                  <td className="py-3 px-6 font-medium text-slate-800 dark:text-slate-200">
                    {row.label}
                  </td>
                  {row.values.map((val, idx) => (
                    <td
                      key={`${row.label}-${idx}`}
                      className={`py-3 px-3 text-center font-mono tabular-nums ${
                        idx === 2 ? 'bg-blue-50/35 dark:bg-blue-950/15' : ''
                      }`}
                    >
                      {typeof val === 'boolean' ? (
                        val ? (
                          <Check className="w-4 h-4 text-blue-600 dark:text-blue-400 mx-auto" aria-label="Included" />
                        ) : (
                          <Minus className="w-3.5 h-3.5 text-slate-300 dark:text-slate-700 mx-auto" aria-label="Not included" />
                        )
                      ) : (
                        <span className="text-[11px]">{val}</span>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Venmo @Brivs44 Express Checkout Panel */}
      {selectedCheckoutDef && (
        <section
          aria-label="Venmo Payment Checkout"
          className="bg-white dark:bg-[#0E131D] border border-blue-600/60 rounded-2xl p-6 space-y-5"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Zap className="w-4 h-4 text-blue-600" aria-hidden="true" />
                <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                  Express Venmo Checkout · {selectedCheckoutDef.tier} ({selectedCheckoutDef.priceLabel}/mo)
                </h2>
              </div>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Two quick steps — send payment, then enter your Venmo @username. First-time upgrades unlock an{' '}
                <span className="font-medium text-slate-900 dark:text-slate-100">Instant 24h Pass</span> immediately while we approve your request.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setCheckoutPlan(null)}
              className="self-start text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 shrink-0 whitespace-nowrap"
            >
              Close
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
            {/* Scannable QR Code Card */}
            <div className="lg:col-span-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-4 flex flex-col items-center text-center gap-3">
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt={`QR code to pay $${selectedCheckoutDef.priceUsd} to @${VENMO_HANDLE} on Venmo`}
                  className="w-44 h-44 rounded-lg border border-slate-200 bg-white p-1.5"
                />
              ) : (
                <div className="w-44 h-44 rounded-lg border border-slate-200 bg-white flex items-center justify-center text-slate-400">
                  <QrCode className="w-8 h-8" aria-hidden="true" />
                </div>
              )}
              <div className="space-y-0.5">
                <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Scan to Pay on Mobile
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Pre-fills @{VENMO_HANDLE} and ${selectedCheckoutDef.priceUsd.toFixed(2)} automatically
                </p>
              </div>
            </div>

            {/* Calm 2-Step Payment Details & Form */}
            <div className="lg:col-span-8 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                <div className="rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3.5 space-y-1">
                  <p className="text-xs text-slate-500 dark:text-slate-400">1. Send to Venmo</p>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                      @{VENMO_HANDLE}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopy('handle', `@${VENMO_HANDLE}`)}
                      className="text-xs text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                    >
                      {copiedField === 'handle' ? (
                        <Check className="w-3.5 h-3.5 text-green-600 dark:text-green-400" aria-hidden="true" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                      <span>{copiedField === 'handle' ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                </div>

                <div className="rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3.5 space-y-1">
                  <p className="text-xs text-slate-500 dark:text-slate-400">2. Exact Amount</p>
                  <p className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                    ${selectedCheckoutDef.priceUsd.toFixed(2)}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <a
                  href={venmoUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-sm font-medium hover:opacity-90 whitespace-nowrap shrink-0"
                >
                  <span>Open Venmo App / Web</span>
                  <ExternalLink className="w-4 h-4" aria-hidden="true" />
                </a>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  On desktop, scan the QR code to open Venmo right on your phone.
                </span>
              </div>

              {!user ? (
                <div className="rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-4 flex flex-wrap items-center justify-between gap-3">
                  <p className="text-sm text-slate-700 dark:text-slate-300">
                    Sign in with Google before submitting so your 24-hour pass activates on your account.
                  </p>
                  <button
                    type="button"
                    onClick={() => void signIn()}
                    className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 whitespace-nowrap shrink-0"
                  >
                    Sign in with Google
                  </button>
                </div>
              ) : hasOpenPendingRequest ? (
                <div className="rounded-lg border border-amber-300/70 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/25 px-4 py-3 text-sm text-amber-800 dark:text-amber-300">
                  You already have an approval request awaiting review. Check its status below — no need to send another request.
                </div>
              ) : (
                <div className="space-y-2">
                  <form onSubmit={handleSubmitVenmo} className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-end">
                    <div className="flex-1 space-y-1">
                      <label
                        htmlFor="venmo-handle-input"
                        className="block text-xs font-medium text-slate-600 dark:text-slate-400"
                      >
                        Your Venmo @username (saved for next time)
                      </label>
                      <input
                        id="venmo-handle-input"
                        type="text"
                        value={venmoHandleInput}
                        onChange={(e) => setVenmoHandleInput(e.target.value)}
                        placeholder="@your-venmo-handle"
                        className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={isSubmittingVenmo || !venmoHandleInput.trim()}
                      className="inline-flex items-center justify-center gap-2 px-5 py-2 rounded-lg bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      {isSubmittingVenmo && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                      <span>Request Approval &amp; Start 24h Access</span>
                    </button>
                  </form>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    No code needed. First-time requests unlock a 24-hour pass immediately while we approve your payment.
                  </p>
                </div>
              )}
            </div>
          </div>

          {venmoMessage && (
            <div
              role="alert"
              className={`rounded-lg border px-4 py-3 text-sm space-y-2 ${
                venmoMessage.type === 'ok'
                  ? 'border-green-300 dark:border-green-900/60 bg-green-50 dark:bg-green-950/30 text-green-700 dark:text-green-300'
                  : 'border-red-300 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300'
              }`}
            >
              <p>{venmoMessage.text}</p>
              {venmoMessage.type === 'ok' && venmoMessage.receiptMailto && (
                <div className="flex flex-wrap items-center gap-3">
                  <a
                    href={venmoMessage.receiptMailto}
                    className="inline-flex items-center gap-1.5 text-xs font-medium underline hover:opacity-80"
                  >
                    <Mail className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Optional: Email confirmation note to {FEEDBACK_EMAIL}</span>
                  </a>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* User's Approval Request Status Tracker */}
      {myPaymentRequests.length > 0 && (
        <section
          aria-label="Your Approval Requests"
          className="bg-white dark:bg-[#0E131D] border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 space-y-3"
        >
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Your Approval Requests
          </h2>
          <ul className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
            {myPaymentRequests.map((req) => (
              <li key={req.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5 min-w-0">
                  <p className="font-medium text-slate-900 dark:text-slate-100 font-mono tabular-nums">
                    {req.plan} Plan (${req.amountUsd.toFixed(2)}) · {req.venmoHandle}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {req.status === 'declined' ? (
                      <>
                        Double-check @{VENMO_HANDLE} and submit a fresh request anytime.{' '}
                        <span className="font-mono">Ref: {req.referenceCode}</span>
                      </>
                    ) : (
                      <span className="font-mono">Receipt note: {req.referenceCode}</span>
                    )}
                  </p>
                </div>
                <span
                  className={`text-xs font-medium whitespace-nowrap shrink-0 ${
                    req.status === 'approved'
                      ? 'text-green-600 dark:text-green-400'
                      : req.status === 'declined'
                      ? 'text-red-600 dark:text-red-400'
                      : 'text-amber-600 dark:text-amber-400'
                  }`}
                >
                  {req.status === 'pending'
                    ? hasProvisionalPassActive
                      ? 'Awaiting approval · 24h pass active'
                      : 'Awaiting approval · 24h pass expired'
                    : req.status === 'approved'
                    ? renewalDate && subscriptionStatus === 'active'
                      ? `Approved & active · Renews ${formatRenewalDate(renewalDate)}`
                      : 'Approved & active'
                    : 'Needs attention (declined)'}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Discreet Optional Gift / Promo Code Toggle */}
      <div className="space-y-3 pt-1">
        <button
          type="button"
          onClick={() => setShowCodeRedeem((prev) => !prev)}
          aria-expanded={showCodeRedeem}
          className="inline-flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 transition-colors"
        >
          <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Have a gift or promo code?</span>
          <ChevronDown
            className={`w-3.5 h-3.5 transition-transform ${showCodeRedeem ? 'rotate-180' : ''}`}
            aria-hidden="true"
          />
        </button>

        {showCodeRedeem && (
          <section className="bg-white dark:bg-[#0E131D] border border-slate-200/80 dark:border-slate-800 rounded-xl p-4 space-y-3 max-w-xl">
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Regular Venmo upgrades never need a code. Only enter one here if you received a gift or promo pass.
            </p>

            <form onSubmit={handleRedeemCode} className="flex flex-col sm:flex-row gap-2.5">
              <label htmlFor="access-code-input" className="sr-only">
                Gift or promo code
              </label>
              <input
                id="access-code-input"
                type="text"
                value={codeInput}
                onChange={(e) => setCodeInput(e.target.value)}
                placeholder="BRIVS-PRO-XXXX-XXXX"
                className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2 text-sm font-mono uppercase text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              <button
                type="submit"
                disabled={isRedeeming || !codeInput.trim()}
                className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-sm font-medium hover:opacity-90 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {isRedeeming && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                <span>{isRedeeming ? 'Applying...' : 'Apply Code'}</span>
              </button>
            </form>

            {codeMessage && (
              <p
                role="alert"
                className={`text-xs ${
                  codeMessage.type === 'ok'
                    ? 'text-green-600 dark:text-green-400'
                    : 'text-red-600 dark:text-red-400'
                }`}
              >
                {codeMessage.text}
              </p>
            )}
          </section>
        )}
      </div>

      {user && emailPrefs && (
        <section className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#0E131D] p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Email &amp; Watchlist Preferences
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Short data-backed notes only. Every non-receipt email includes one-click unsubscribe.
              </p>
            </div>
            {!emailPrefs.emailConfigured && (
              <span className="text-[11px] font-mono text-slate-400 shrink-0">
                Sender not configured
              </span>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
            {(
              [
                ['dailyBriefOptIn', 'Daily watchlist snapshot'],
                ['watchlistAlertsOptIn', 'Watchlist move alerts'],
                ['marketingOptIn', 'Product updates'],
              ] as const
            ).map(([key, label]) => (
              <label
                key={key}
                className="flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 cursor-pointer"
              >
                <input
                  type="checkbox"
                  checked={emailPrefs[key]}
                  onChange={() => void toggleEmailPref(key)}
                  className="rounded border-slate-300"
                />
                <span className="text-slate-700 dark:text-slate-300">{label}</span>
              </label>
            ))}
          </div>
          {prefsNotice && (
            <p className="text-xs text-slate-500 dark:text-slate-400">{prefsNotice}</p>
          )}
        </section>
      )}

      {/* Creator Admin Hub Redirect (Only visible to azelaicacid14@gmail.com) */}
      {isAdmin && (
        <section
          aria-label="Creator Admin Shortcut"
          className="bg-slate-900 text-slate-100 rounded-xl border border-slate-800 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        >
          <div className="flex items-start gap-3">
            <ShieldCheck className="w-5 h-5 text-blue-400 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-1">
              <h2 className="text-base font-bold text-white">
                Creator Admin &amp; Revenue Hub
              </h2>
              <p className="text-xs text-slate-300 font-mono tabular-nums">
                {pendingRequestsCount} pending Venmo request{pendingRequestsCount === 1 ? '' : 's'} · {activePaidCount} active paid member{activePaidCount === 1 ? '' : 's'} · Approve payments, edit user plans, export CSV &amp; view live AI telemetry.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setActiveView('admin')}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 whitespace-nowrap shrink-0"
          >
            <span>Open Admin Hub</span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </section>
      )}

      {/* Continuous Updates & Billing Support Notice */}
      <section className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-[#F2F1EE]/70 dark:bg-[#0E131D]/70 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            BRIVS AI is actively updated &amp; improved every week
          </p>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Have billing questions, feature requests, or feedback on the AI? Send a note anytime to{' '}
            <a
              href={buildFeedbackMailto()}
              className="font-mono font-medium text-blue-600 dark:text-blue-400 hover:underline"
            >
              {FEEDBACK_EMAIL}
            </a>
            .
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void handleCopy('feedbackEmail', FEEDBACK_EMAIL)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <Copy className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{copiedField === 'feedbackEmail' ? 'Copied' : 'Copy Email'}</span>
          </button>
          <a
            href={buildFeedbackMailto()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-medium hover:bg-blue-700 whitespace-nowrap"
          >
            <Mail className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Send Feedback</span>
          </a>
        </div>
      </section>
    </div>
  );
}
