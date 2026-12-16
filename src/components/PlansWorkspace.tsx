import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  Copy,
  DollarSign,
  ExternalLink,
  KeyRound,
  Loader2,
  Mail,
  QrCode,
  RefreshCw,
  Search,
  ShieldCheck,
  Users,
  Zap,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import {
  buildFeedbackMailto,
  buildVenmoPayUrl,
  FEEDBACK_EMAIL,
  generatePaymentReference,
  getPlanDefinition,
  PLAN_CATALOG,
  VENMO_HANDLE,
  type PaidPlanTier,
  type PlanTier,
} from '../utils/brivsHelpers';

const SAVED_VENMO_KEY = 'brivs_saved_venmo_handle_v1';

export function PlansWorkspace() {
  const {
    plan,
    subscriptionStatus,
    hasProvisionalPassActive,
    messagesUsed,
    analysesUsed,
    user,
    isAdmin,
    signIn,
    signOut,
    authError,
    myPaymentRequests,
    submitVenmoPaymentRequest,
    redeemAccessCode,
    adminPaymentRequests,
    adminAccessCodes,
    adminUsers,
    loadAdminConsoleData,
    adminSetUserPlan,
    adminApprovePayment,
    adminDeclinePayment,
    adminGenerateAccessCodes,
    adminRevokeAccessCode,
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

  // Access Code Redemption State
  const [codeInput, setCodeInput] = useState('');
  const [isRedeeming, setIsRedeeming] = useState(false);
  const [codeMessage, setCodeMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Admin Console State
  const [queueFilter, setQueueFilter] = useState<'pending' | 'all'>('pending');
  const [genPlan, setGenPlan] = useState<PaidPlanTier>('Pro');
  const [genSource, setGenSource] = useState<'fourthwall' | 'venmo' | 'gift'>('fourthwall');
  const [genCount, setGenCount] = useState<number>(1);
  const [isGeneratingCodes, setIsGeneratingCodes] = useState(false);
  const [freshCodes, setFreshCodes] = useState<string[]>([]);
  const [adminError, setAdminError] = useState<string | null>(null);
  const [alertStatus, setAlertStatus] = useState<{ webhook: boolean; email: boolean } | null>(null);
  const [userSearch, setUserSearch] = useState('');
  const [userPlanSelections, setUserPlanSelections] = useState<Record<string, PlanTier>>({});
  const [updatingUserId, setUpdatingUserId] = useState<string | null>(null);

  useEffect(() => {
    if (isAdmin) {
      void loadAdminConsoleData();
      fetch('/api/health')
        .then((r) => r.json())
        .then((d: { billingAlerts?: { webhookConfigured?: boolean; emailConfigured?: boolean } }) => {
          if (d?.billingAlerts) {
            setAlertStatus({
              webhook: Boolean(d.billingAlerts.webhookConfigured),
              email: Boolean(d.billingAlerts.emailConfigured),
            });
          }
        })
        .catch(() => {
          // Non-blocking health check
        });
    }
  }, [isAdmin, loadAdminConsoleData]);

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
      // Clipboard blocked in non-HTTPS contexts
    }
  };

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
          ? `Instant 24-hour ${checkoutPlan} Pass activated! You can start using all ${checkoutPlan} features right away while @${VENMO_HANDLE} confirms payment ${submittedRef}.${alertDone ? ' Brivs was also notified automatically.' : ''}`
          : `Request ${submittedRef} submitted.${alertDone ? ' Brivs was notified automatically — your ' : ' Once @' + VENMO_HANDLE + ' confirms your Venmo payment, your '}${checkoutPlan} plan unlocks immediately.`,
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

  const handleGenerateCodes = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdminError(null);
    setIsGeneratingCodes(true);
    try {
      const created = await adminGenerateAccessCodes(genPlan, genSource, genCount);
      setFreshCodes(created);
    } catch (err) {
      setAdminError(err instanceof Error ? err.message : 'Failed to generate access codes.');
    } finally {
      setIsGeneratingCodes(false);
    }
  };

  const handleAdminUserPlanUpdate = async (targetUserId: string, targetEmail: string, currentPlan: PlanTier) => {
    const selectedPlan = userPlanSelections[targetUserId] ?? currentPlan;
    if (selectedPlan === currentPlan) return;
    if (!window.confirm(`Change ${targetEmail || 'this member'} from ${currentPlan} to ${selectedPlan}?`)) return;
    setUpdatingUserId(targetUserId);
    setAdminError(null);
    try {
      await adminSetUserPlan(targetUserId, selectedPlan);
      setUserPlanSelections((prev) => {
        const next = { ...prev };
        delete next[targetUserId];
        return next;
      });
    } catch (err) {
      setAdminError(err instanceof Error ? err.message : 'Could not update this account.');
    } finally {
      setUpdatingUserId(null);
    }
  };

  const filteredAdminUsers = adminUsers.filter((member) => {
    const needle = userSearch.trim().toLowerCase();
    return !needle || member.email.toLowerCase().includes(needle) ||
      member.displayName.toLowerCase().includes(needle) || member.id.toLowerCase().includes(needle);
  });

  const pendingRequestsCount = adminPaymentRequests.filter((r) => r.status === 'pending').length;
  const activePaidMembers = adminUsers.filter(
    (member) => member.plan !== 'Free' && member.subscriptionStatus === 'active'
  );
  const nominalMonthlyPlanValue = activePaidMembers.reduce(
    (sum, member) => sum + (PLAN_CATALOG.find((item) => item.tier === member.plan)?.priceUsd ?? 0),
    0
  );
  const pendingPaymentValue = adminPaymentRequests
    .filter((request) => request.status === 'pending')
    .reduce((sum, request) => sum + request.amountUsd, 0);
  const approvedPaymentRequestsValue = adminPaymentRequests
    .filter((request) => request.status === 'approved')
    .reduce((sum, request) => sum + request.amountUsd, 0);
  const totalTrackedMessages = adminUsers.reduce((sum, member) => sum + member.messagesUsed, 0);
  const totalTrackedAnalyses = adminUsers.reduce((sum, member) => sum + member.analysesUsed, 0);
  const visibleAdminRequests =
    queueFilter === 'pending'
      ? adminPaymentRequests.filter((r) => r.status === 'pending')
      : adminPaymentRequests;

  return (
    <div className="max-w-5xl mx-auto px-6 py-8 space-y-8">
      <div className="space-y-1.5">
        <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
          Membership Plans & Usage
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Upgrade seamlessly via Venmo (@{VENMO_HANDLE}) with Instant 24h Access Pass, or redeem a Fourthwall access code for automatic activation.
        </p>
      </div>

      {/* Account Sync & Usage Meters */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
        <div className="md:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              BRIVS AI Account
            </h2>
            {user ? (
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Signed in as{' '}
                <span className="font-medium text-slate-900 dark:text-slate-100">{user.email}</span>
                {isAdmin ? ' (Creator Admin).' : '. Your plan and workspace sync across devices.'}
              </p>
            ) : (
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Guest preview mode (5 quick demo calls). Sign in with Google to unlock your Free workspace and upgrade to a paid plan.
              </p>
            )}
            {authError && (
              <p role="alert" className="text-xs text-red-600 dark:text-red-400 pt-1">
                {authError}
              </p>
            )}
          </div>
          {user ? (
            <button
              type="button"
              onClick={() => void signOut()}
              className="self-start px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              Sign Out
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void signIn()}
              className="self-start px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-medium hover:bg-blue-700"
            >
              Sign in with Google
            </button>
          )}
        </div>

        <div className="md:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Current Allowance ({isAdmin ? 'Creator Admin' : currentDef.tier})
            </h2>
            <span
              className={`text-xs whitespace-nowrap ${
                hasProvisionalPassActive
                  ? 'text-blue-600 dark:text-blue-400 font-medium'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {subscriptionStatus === 'active'
                ? 'Active membership'
                : hasProvisionalPassActive
                ? '24h Instant Pass Active · awaiting @Brivs44 check'
                : 'Free trial limit'}
            </span>
          </div>

          <div className="space-y-3">
            <div className="space-y-1.5">
              <div className="flex items-baseline justify-between gap-3 text-xs">
                <span className="text-slate-600 dark:text-slate-400">Chat Messages</span>
                <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0">
                  {messagesUsed} / {currentDef.monthlyMessages}
                </span>
              </div>
              <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-blue-600 rounded-full transition-all"
                  style={{ width: `${msgPct}%` }}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-baseline justify-between gap-3 text-xs">
                <span className="text-slate-600 dark:text-slate-400">
                  Deep Analyses (Projects, Market Briefs, Research, Files)
                </span>
                <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0">
                  {analysesUsed} / {currentDef.monthlyAnalyses}
                </span>
              </div>
              <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-slate-900 dark:bg-slate-300 rounded-full transition-all"
                  style={{ width: `${analysisPct}%` }}
                />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 3 Paid Membership Tiers */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {PLAN_CATALOG.map((item) => {
          const isCurrent = item.tier === plan && subscriptionStatus === 'active';
          const isProvisionalCurrent = item.tier === plan && hasProvisionalPassActive;
          const isSelectedForCheckout = checkoutPlan === item.tier;
          return (
            <div
              key={item.tier}
              className={`rounded-xl border p-6 flex flex-col justify-between gap-6 ${
                isCurrent || isProvisionalCurrent || isSelectedForCheckout
                  ? 'bg-white dark:bg-slate-900 border-blue-600'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
              }`}
            >
              <div className="space-y-4">
                <div className="space-y-1">
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {item.audience}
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
          );
        })}
      </div>

      {/* Venmo @Brivs44 Express Checkout Panel */}
      {selectedCheckoutDef && (
        <section
          aria-label="Venmo Payment Checkout"
          className="bg-white dark:bg-slate-900 border border-blue-600/60 rounded-xl p-6 space-y-5"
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
                Scan with your phone camera or tap Open Venmo, then submit your @username. First-time upgrades unlock an{' '}
                <span className="font-medium text-slate-900 dark:text-slate-100">Instant 24h Access Pass</span> immediately so you never wait!
              </p>
            </div>
            <button
              type="button"
              onClick={() => setCheckoutPlan(null)}
              className="self-start text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 shrink-0"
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
                  Pre-fills @{VENMO_HANDLE}, ${selectedCheckoutDef.priceUsd.toFixed(2)}, and note {paymentRef}
                </p>
              </div>
            </div>

            {/* Payment Details & Form */}
            <div className="lg:col-span-8 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm">
                <div className="rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3.5 space-y-1">
                  <p className="text-xs text-slate-500 dark:text-slate-400">1. Send to Venmo</p>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                      @{VENMO_HANDLE}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopy('handle', `@${VENMO_HANDLE}`)}
                      className="text-xs text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1"
                    >
                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />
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

                <div className="rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3.5 space-y-1">
                  <p className="text-xs text-slate-500 dark:text-slate-400">3. Reference Note</p>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {paymentRef}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        void handleCopy('ref', `${paymentRef} BRIVS AI ${selectedCheckoutDef.tier}`)
                      }
                      className="text-xs text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1 shrink-0"
                    >
                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{copiedField === 'ref' ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <a
                  href={venmoUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-sm font-medium hover:opacity-90 whitespace-nowrap"
                >
                  <span>Open Venmo App / Web</span>
                  <ExternalLink className="w-4 h-4" aria-hidden="true" />
                </a>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Tip: On desktop, scanning the QR code on the left opens Venmo right on your phone.
                </span>
              </div>

              {!user ? (
                <div className="rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-4 flex flex-wrap items-center justify-between gap-3">
                  <p className="text-sm text-slate-700 dark:text-slate-300">
                    Sign in with Google before submitting so we can unlock your account immediately.
                  </p>
                  <button
                    type="button"
                    onClick={() => void signIn()}
                    className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 whitespace-nowrap"
                  >
                    Sign in with Google
                  </button>
                </div>
              ) : (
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
                    <span>I Sent Payment — Activate Now</span>
                  </button>
                </form>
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
                    <span>Optional: Email confirmation receipt to {FEEDBACK_EMAIL}</span>
                  </a>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* User's Venmo Request History */}
      {myPaymentRequests.length > 0 && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Your Venmo Activation Requests
          </h2>
          <ul className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
            {myPaymentRequests.map((req) => (
              <li key={req.id} className="py-2.5 flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <p className="font-medium text-slate-900 dark:text-slate-100">
                    {req.plan} Plan (${req.amountUsd}) · {req.venmoHandle}
                  </p>
                  <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
                    Ref: {req.referenceCode}
                  </p>
                </div>
                <span
                  className={`text-xs font-medium capitalize ${
                    req.status === 'approved'
                      ? 'text-green-600 dark:text-green-400'
                      : req.status === 'declined'
                      ? 'text-red-600 dark:text-red-400'
                      : 'text-amber-600 dark:text-amber-400'
                  }`}
                >
                  {req.status === 'pending' && hasProvisionalPassActive
                    ? 'pending (24h Instant Pass Active)'
                    : req.status}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Redeem Fourthwall / Creator Access Code */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <div className="flex items-start gap-3">
          <KeyRound className="w-5 h-5 text-blue-600 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Instant Access Code (Fourthwall or Gift Pass)
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Want zero manual verification even for future renewals? Redeem a Fourthwall digital product code or gift code here for permanent instant activation.
            </p>
          </div>
        </div>

        <form onSubmit={handleRedeemCode} className="flex flex-col sm:flex-row gap-2.5">
          <label htmlFor="access-code-input" className="sr-only">
            Access code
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
            className="inline-flex items-center justify-center gap-2 px-5 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-sm font-medium hover:opacity-90 disabled:opacity-50 whitespace-nowrap"
          >
            {isRedeeming && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
            <span>{isRedeeming ? 'Activating...' : 'Redeem Code'}</span>
          </button>
        </form>

        {codeMessage && (
          <p
            role="alert"
            className={`text-sm ${
              codeMessage.type === 'ok'
                ? 'text-green-600 dark:text-green-400'
                : 'text-red-600 dark:text-red-400'
            }`}
          >
            {codeMessage.text}
          </p>
        )}
      </section>

      {/* Creator Admin Console (Only visible to azelaicacid14@gmail.com) */}
      {isAdmin && (
        <section
          aria-label="Creator Monetization Console"
          className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl p-6 space-y-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="w-5 h-5 text-blue-600" aria-hidden="true" />
              <div>
                <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                  Creator Monetization Console
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Buyers now get an automatic 24h Instant Pass on their first Venmo request so nobody waits all day. Confirm or decline payments below.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void loadAdminConsoleData()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Refresh</span>
            </button>
          </div>

          {alertStatus && (
            <div className="rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3.5 text-xs text-slate-600 dark:text-slate-300 space-y-1">
              <p className="font-semibold text-slate-900 dark:text-slate-100">
                Hands-Free Alert Status
              </p>
              <p>
                Webhook alerts (Discord / Slack / Make / Zapier):{' '}
                <span className="font-mono">
                  {alertStatus.webhook ? 'Connected' : 'Not set (add PAYMENT_ALERT_WEBHOOK_URL in Render env)'}
                </span>{' '}
                · Instant email alerts ({FEEDBACK_EMAIL}):{' '}
                <span className="font-mono">
                  {alertStatus.email ? 'Connected' : 'Not set (add RESEND_API_KEY in Render env)'}
                </span>
              </p>
            </div>
          )}

          {adminError && (
            <p role="alert" className="text-sm text-red-600 dark:text-red-400">
              {adminError}
            </p>
          )}


          {/* Owner financial and usage snapshot */}
          <div className="space-y-3 pt-4 border-t border-slate-200 dark:border-slate-800">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                <DollarSign className="w-4 h-4 text-emerald-600" aria-hidden="true" />
                Business & Usage Snapshot
              </h3>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Calculated from the 100 most recently created member profiles and 50 latest payment requests currently loaded.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3">
                <p className="text-xs text-slate-500 dark:text-slate-400">Active paid members</p>
                <p className="mt-1 text-xl font-semibold text-slate-900 dark:text-slate-100">{activePaidMembers.length}</p>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3">
                <p className="text-xs text-slate-500 dark:text-slate-400">Nominal monthly plan value</p>
                <p className="mt-1 text-xl font-semibold text-slate-900 dark:text-slate-100">${nominalMonthlyPlanValue.toFixed(2)}</p>
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">List-price estimate, not verified revenue; complimentary plans may be included.</p>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3">
                <p className="text-xs text-slate-500 dark:text-slate-400">Pending payment requests</p>
                <p className="mt-1 text-xl font-semibold text-slate-900 dark:text-slate-100">${pendingPaymentValue.toFixed(2)}</p>
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">{pendingRequestsCount} awaiting manual confirmation</p>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3">
                <p className="text-xs text-slate-500 dark:text-slate-400">Approved payment requests</p>
                <p className="mt-1 text-xl font-semibold text-slate-900 dark:text-slate-100">${approvedPaymentRequestsValue.toFixed(2)}</p>
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">Latest 50 requests only; not a full accounting ledger.</p>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                <p className="text-xs text-slate-500 dark:text-slate-400">Tracked AI messages</p>
                <p className="mt-1 text-lg font-semibold text-slate-900 dark:text-slate-100">{totalTrackedMessages.toLocaleString()}</p>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                <p className="text-xs text-slate-500 dark:text-slate-400">Tracked analyses</p>
                <p className="mt-1 text-lg font-semibold text-slate-900 dark:text-slate-100">{totalTrackedAnalyses.toLocaleString()}</p>
              </div>
              <div className="rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/20 p-3">
                <p className="text-xs text-amber-800 dark:text-amber-300">AI provider spend</p>
                <p className="mt-1 text-lg font-semibold text-amber-900 dark:text-amber-200">Not tracked yet</p>
                <p className="mt-1 text-[11px] text-amber-800/80 dark:text-amber-300/80">Token-level provider usage and billing data are not currently stored, so no dollar cost is guessed.</p>
              </div>
            </div>
          </div>

          {/* Account directory and direct membership controls */}
          <div className="space-y-3 pt-4 border-t border-slate-200 dark:border-slate-800">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                  <Users className="w-4 h-4 text-blue-600" aria-hidden="true" />
                  Member Accounts ({adminUsers.length})
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Search the 100 most recently created accounts and manage membership access. Your own admin account is protected.
                </p>
              </div>
              <label className="relative block w-full sm:w-72">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" aria-hidden="true" />
                <input
                  type="search"
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder="Search name, email, or user ID"
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pl-9 pr-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                />
              </label>
            </div>

            {filteredAdminUsers.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400 py-3">
                {adminUsers.length === 0 ? 'No registered member profiles found yet.' : 'No accounts match that search.'}
              </p>
            ) : (
              <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 dark:bg-slate-950 text-xs text-slate-500 dark:text-slate-400">
                    <tr>
                      <th className="text-left font-medium px-3 py-2.5">Member</th>
                      <th className="text-left font-medium px-3 py-2.5">Current Plan</th>
                      <th className="text-left font-medium px-3 py-2.5">Usage</th>
                      <th className="text-left font-medium px-3 py-2.5">Joined</th>
                      <th className="text-right font-medium px-3 py-2.5">Access</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredAdminUsers.map((member) => (
                      <tr key={member.id}>
                        <td className="px-3 py-3">
                          <div className="font-medium text-slate-900 dark:text-slate-100">{member.displayName}</div>
                          <div className="text-xs text-slate-500 dark:text-slate-400">{member.email}</div>
                        </td>
                        <td className="px-3 py-3">
                          <span className="font-medium text-slate-900 dark:text-slate-100">{member.plan}</span>
                          <div className="text-xs text-slate-500 dark:text-slate-400 capitalize">{member.subscriptionStatus}</div>
                        </td>
                        <td className="px-3 py-3 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {member.messagesUsed} messages · {member.analysesUsed} analyses
                        </td>
                        <td className="px-3 py-3 text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">{member.createdAtLabel}</td>
                        <td className="px-3 py-3">
                          {user?.uid === member.id ? (
                            <span className="text-xs text-slate-400">Owner</span>
                          ) : (
                            <div className="flex items-center justify-end gap-2">
                              <select
                                aria-label={`Membership plan for ${member.email}`}
                                value={userPlanSelections[member.id] ?? member.plan}
                                onChange={(e) => setUserPlanSelections((prev) => ({
                                  ...prev,
                                  [member.id]: e.target.value as PlanTier,
                                }))}
                                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                              >
                                <option value="Free">Free</option>
                                <option value="Starter">Starter</option>
                                <option value="Pro">Pro</option>
                                <option value="Ultimate">Ultimate</option>
                              </select>
                              <button
                                type="button"
                                disabled={updatingUserId === member.id || (userPlanSelections[member.id] ?? member.plan) === member.plan}
                                onClick={() => void handleAdminUserPlanUpdate(member.id, member.email, member.plan)}
                                className="px-2.5 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-medium hover:bg-blue-700 disabled:opacity-40 whitespace-nowrap"
                              >
                                {updatingUserId === member.id ? 'Saving…' : 'Update'}
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Venmo Payment Verification Queue */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Venmo Payment Requests ({pendingRequestsCount} pending)
              </h3>
              <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs">
                <button
                  type="button"
                  onClick={() => setQueueFilter('pending')}
                  className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap ${
                    queueFilter === 'pending'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Pending Only ({pendingRequestsCount})
                </button>
                <button
                  type="button"
                  onClick={() => setQueueFilter('all')}
                  className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap ${
                    queueFilter === 'all'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  All ({adminPaymentRequests.length})
                </button>
              </div>
            </div>
            {visibleAdminRequests.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">
                {queueFilter === 'pending'
                  ? 'All caught up — no pending Venmo requests right now.'
                  : 'No Venmo activation requests submitted yet.'}
              </p>
            ) : (
              <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 dark:bg-slate-950 text-xs text-slate-500 dark:text-slate-400">
                    <tr>
                      <th className="text-left font-medium px-4 py-2.5">Member</th>
                      <th className="text-left font-medium px-3 py-2.5">Venmo</th>
                      <th className="text-left font-medium px-3 py-2.5">Plan</th>
                      <th className="text-left font-medium px-3 py-2.5">Ref Note</th>
                      <th className="text-left font-medium px-3 py-2.5">Status</th>
                      <th className="text-right font-medium px-4 py-2.5">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {visibleAdminRequests.map((req) => (
                      <tr key={req.id}>
                        <td className="px-4 py-2.5">
                          <div className="font-medium text-slate-900 dark:text-slate-100">
                            {req.userName}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400">
                            {req.userEmail}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 font-mono text-xs text-slate-700 dark:text-slate-300">
                          {req.venmoHandle}
                        </td>
                        <td className="px-3 py-2.5 font-mono text-slate-900 dark:text-slate-100">
                          {req.plan} (${req.amountUsd})
                        </td>
                        <td className="px-3 py-2.5 font-mono text-xs text-slate-600 dark:text-slate-400">
                          {req.referenceCode}
                        </td>
                        <td className="px-3 py-2.5 text-xs capitalize">
                          {req.status}
                        </td>
                        <td className="px-4 py-2.5 text-right space-x-2 whitespace-nowrap">
                          {req.status === 'pending' ? (
                            <>
                              <button
                                type="button"
                                onClick={() => void adminApprovePayment(req)}
                                className="px-2.5 py-1 rounded bg-blue-600 text-white text-xs font-medium hover:bg-blue-700"
                              >
                                Approve & Unlock
                              </button>
                              <button
                                type="button"
                                onClick={() => void adminDeclinePayment(req)}
                                className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                              >
                                Decline
                              </button>
                            </>
                          ) : (
                            <span className="text-xs text-slate-400">Processed</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Fourthwall / Gift Access Code Generator */}
          <div className="space-y-4 pt-4 border-t border-slate-200 dark:border-slate-800">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Generate Fourthwall / DM Access Codes (100% Automatic Buyer Activation)
            </h3>

            <form onSubmit={handleGenerateCodes} className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
              <label className="block text-xs">
                <span className="text-slate-600 dark:text-slate-400">Plan Tier</span>
                <select
                  value={genPlan}
                  onChange={(e) => setGenPlan(e.target.value as PaidPlanTier)}
                  className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                >
                  <option value="Starter">Starter ($12/mo)</option>
                  <option value="Pro">Pro ($29/mo)</option>
                  <option value="Ultimate">Ultimate ($59/mo)</option>
                </select>
              </label>

              <label className="block text-xs">
                <span className="text-slate-600 dark:text-slate-400">Channel</span>
                <select
                  value={genSource}
                  onChange={(e) => setGenSource(e.target.value as 'fourthwall' | 'venmo' | 'gift')}
                  className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                >
                  <option value="fourthwall">Fourthwall Storefront</option>
                  <option value="venmo">Venmo Direct</option>
                  <option value="gift">Friend / Promo Gift</option>
                </select>
              </label>

              <label className="block text-xs">
                <span className="text-slate-600 dark:text-slate-400">Quantity</span>
                <select
                  value={genCount}
                  onChange={(e) => setGenCount(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100"
                >
                  <option value={1}>1 code</option>
                  <option value={5}>5 codes</option>
                  <option value={10}>10 codes</option>
                </select>
              </label>

              <button
                type="submit"
                disabled={isGeneratingCodes}
                className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap"
              >
                {isGeneratingCodes ? 'Generating...' : 'Generate Codes'}
              </button>
            </form>

            {freshCodes.length > 0 && (
              <div className="rounded-lg bg-slate-50 dark:bg-slate-950 border border-blue-500/40 p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Copy these codes now (only hashed fingerprints are stored in the database)
                  </p>
                  <button
                    type="button"
                    onClick={() => void handleCopy('freshCodes', freshCodes.join('\n'))}
                    className="text-xs text-blue-600 dark:text-blue-400 hover:underline"
                  >
                    {copiedField === 'freshCodes' ? 'Copied All' : 'Copy All'}
                  </button>
                </div>
                <pre className="text-xs font-mono text-slate-800 dark:text-slate-200 whitespace-pre-wrap">
                  {freshCodes.join('\n')}
                </pre>
              </div>
            )}

            {adminAccessCodes.length > 0 && (
              <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 dark:text-slate-400">
                    <tr>
                      <th className="text-left font-medium px-3 py-2">Code Hint</th>
                      <th className="text-left font-medium px-3 py-2">Plan</th>
                      <th className="text-left font-medium px-3 py-2">Channel</th>
                      <th className="text-left font-medium px-3 py-2">Status</th>
                      <th className="text-right font-medium px-3 py-2">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {adminAccessCodes.map((c) => (
                      <tr key={c.id}>
                        <td className="px-3 py-2 font-mono text-slate-900 dark:text-slate-100">
                          {c.codeHint}
                        </td>
                        <td className="px-3 py-2">{c.plan}</td>
                        <td className="px-3 py-2 capitalize">{c.source}</td>
                        <td className="px-3 py-2">
                          <span className="capitalize">{c.status}</span>
                          {c.redeemedEmail ? ` (${c.redeemedEmail})` : ''}
                        </td>
                        <td className="px-3 py-2 text-right">
                          {c.status === 'active' && (
                            <button
                              type="button"
                              onClick={() => void adminRevokeAccessCode(c.id)}
                              className="text-red-600 dark:text-red-400 hover:underline"
                            >
                              Revoke
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>
      )}

      {/* Continuous Updates & Billing Support Notice */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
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
