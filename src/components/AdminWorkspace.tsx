import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Calculator,
  Check,
  ChevronDown,
  Copy,
  Download,
  KeyRound,
  Link2,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Target,
  Users,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { authFetch } from '../utils/apiClient';
import {
  ADMIN_EMAIL,
  computeAdminRevenueSummary,
  FEEDBACK_EMAIL,
  formatRenewalDate,
  VENMO_HANDLE,
  type PaidPlanTier,
  type PlanTier,
  type SubscriptionStatus,
} from '../utils/brivsHelpers';
import { exportAdminRevenueCsv } from './AdminToolbar';
import { AdminSecurityPanel } from './AdminSecurityPanel';

interface ServerAnalyticsResponse {
  ok: boolean;
  analytics: {
    startedAt: string;
    uptimeMinutes: number;
    totalAiRequests: number;
    totalMessages: number;
    totalAnalyses: number;
    totalFallbacks: number;
    totalErrors: number;
    providerHits: { gemini: number; groq: number; openrouter: number };
    topEndpoints: Array<{ endpoint: string; count: number }>;
    recentEvents: Array<{ at: string; tier: string; endpoint: string; provider: string }>;
  };
  gateway?: {
    avgLatencyMs: number;
    totalLogged: number;
    totalInputTokens: number;
    totalOutputTokens: number;
    dailySpendUsd: number;
    dailyCeilingUsd: number;
    ceilingTriggered: boolean;
    recentErrors: Array<{
      at: string;
      feature: string;
      provider: string;
      model: string;
      latencyMs: number;
      fallbackUsed: boolean;
      error: string;
    }>;
  };
  cache?: {
    entries: number;
    hits: number;
    misses: number;
    hitRatePct: number;
  };
  circuitBreaker?: Record<string, { state: 'closed' | 'open'; failures: number; retryInSec: number; lastError?: string }>;
  providers: {
    gemini: boolean;
    groq: boolean;
    openrouter: boolean;
    hf: boolean;
  };
  models: {
    gemini: string;
    groq: string;
    openrouter: string;
  };
  billingAlerts: {
    webhookConfigured: boolean;
    emailConfigured: boolean;
  };
  runtime?: {
    rssMb: number;
    heapUsedMb: number;
    eventLoopLagMs: number;
    aiQueue: { active: number; queued: number };
    marketQueue: { active: number; queued: number };
  };
  emailQueue?: {
    pending: number;
    maxQueueSize: number;
  };
  stripe?: {
    configured: boolean;
    mode: string;
    webhookConfigured: boolean;
    activeCount: number;
    pastDueCount: number;
    recentWebhookFailures: Array<{ at: string; type?: string; error: string }>;
  };
  trackRecord?: {
    totalLogged: number;
    scoredDirectional: number;
    hits: number;
    misses: number;
    hitRatePct: number | null;
  };
}

export function AdminWorkspace() {
  const {
    isAdmin,
    isOwnerAdmin,
    user,
    recordSecurityAttempt,
    setActiveView,
    adminUsers,
    adminPaymentRequests,
    adminAccessCodes,
    loadAdminConsoleData,
    adminApprovePayment,
    adminDeclinePayment,
    adminSetUserPlan,
    adminGenerateAccessCodes,
    adminRevokeAccessCode,
  } = useWorkspace();

  const [queueFilter, setQueueFilter] = useState<'pending' | 'all'>('pending');
  const [memberSearch, setMemberSearch] = useState('');
  const [savingUid, setSavingUid] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  // Optional promo / gift code generator state (collapsed by default)
  const [showCodeGenerator, setShowCodeGenerator] = useState(false);
  const [busyRequestId, setBusyRequestId] = useState<string | null>(null);
  const [genPlan, setGenPlan] = useState<PaidPlanTier>('Pro');
  const [genSource, setGenSource] = useState<'venmo' | 'gift'>('gift');
  const [genCount, setGenCount] = useState<number>(1);
  const [isGeneratingCodes, setIsGeneratingCodes] = useState(false);
  const [freshCodes, setFreshCodes] = useState<string[]>([]);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  // Server live analytics state
  const [serverStats, setServerStats] = useState<ServerAnalyticsResponse | null>(null);
  const [serverStatsError, setServerStatsError] = useState<string | null>(null);
  const [reconcileSummary, setReconcileSummary] = useState<string | null>(null);
  const [reconciling, setReconciling] = useState(false);

  // Admin Growth & Endpoint Health tools
  const [mrrGoal, setMrrGoal] = useState<number>(1_000);
  const [isCheckingHealth, setIsCheckingHealth] = useState(false);
  const [healthResults, setHealthResults] = useState<
    Array<{ label: string; path: string; ok: boolean; status: number; latencyMs: number }>
  >([]);

  const runHealthChecks = async () => {
    setIsCheckingHealth(true);
    const targets = [
      { label: 'Server Liveness', path: '/api/health/live' },
      { label: 'Live Market Feed (SPY)', path: '/api/market/chart?symbol=SPY&range=5d&interval=1d' },
      { label: 'Market Scanner', path: '/api/market/scanner?symbols=SPY,QQQ' },
      { label: 'Track Record API', path: '/api/market/track-record' },
      { label: 'Stripe Status', path: '/api/billing/stripe/status' },
    ];
    const results = await Promise.all(
      targets.map(async (t) => {
        const started = performance.now();
        try {
          const res = await fetch(t.path);
          return {
            ...t,
            ok: res.ok,
            status: res.status,
            latencyMs: Math.round(performance.now() - started),
          };
        } catch {
          return {
            ...t,
            ok: false,
            status: 0,
            latencyMs: Math.round(performance.now() - started),
          };
        }
      })
    );
    setHealthResults(results);
    setIsCheckingHealth(false);
  };

  const runReconcile = async () => {
    setReconciling(true);
    setReconcileSummary(null);
    try {
      const res = await authFetch('/api/admin/reconcile');
      const data = (await res.json()) as {
        ok?: boolean;
        configured?: boolean;
        checkedStripeCount?: number;
        mismatches?: Array<{ email: string; reason: string }>;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'Reconciliation failed.');
      if (!data.configured) {
        setReconcileSummary('Stripe is not configured yet (set STRIPE_SECRET_KEY to enable).');
      } else {
        const count = data.mismatches?.length ?? 0;
        setReconcileSummary(
          count === 0
            ? `Checked ${data.checkedStripeCount ?? 0} Stripe subscription(s) — zero mismatches.`
            : `Found ${count} mismatch(es): ${(data.mismatches || []).map((m) => `${m.email} (${m.reason})`).join(', ')}`
        );
      }
    } catch (err) {
      setReconcileSummary(err instanceof Error ? err.message : 'Reconciliation error.');
    } finally {
      setReconciling(false);
    }
  };

  // Revenue goal planner (quick monetization projection)
  const [goalStd, setGoalStd] = useState(20);
  const [goalPro, setGoalPro] = useState(12);
  const [goalUlt, setGoalUlt] = useState(4);

  const fetchServerAnalytics = useCallback(async () => {
    setServerStatsError(null);
    try {
      const res = await authFetch('/api/admin/analytics');
      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errData.error || 'Could not load server telemetry.');
      }
      const data = (await res.json()) as ServerAnalyticsResponse;
      setServerStats(data);
    } catch (err) {
      setServerStatsError(err instanceof Error ? err.message : 'Telemetry unavailable.');
    }
  }, []);

  const refreshAll = useCallback(async () => {
    if (!isAdmin) return;
    setRefreshing(true);
    setActionError(null);
    try {
      await Promise.all([loadAdminConsoleData(), fetchServerAnalytics()]);
    } finally {
      setRefreshing(false);
    }
  }, [isAdmin, loadAdminConsoleData, fetchServerAnalytics]);

  useEffect(() => {
    if (isAdmin) {
      void refreshAll();
    }
  }, [isAdmin, refreshAll]);

  const summary = useMemo(
    () => computeAdminRevenueSummary(adminUsers, adminPaymentRequests),
    [adminUsers, adminPaymentRequests]
  );

  const pendingCount = useMemo(
    () => adminPaymentRequests.filter((r) => r.status === 'pending').length,
    [adminPaymentRequests]
  );

  const visibleRequests = useMemo(
    () =>
      queueFilter === 'pending'
        ? adminPaymentRequests.filter((r) => r.status === 'pending')
        : adminPaymentRequests,
    [adminPaymentRequests, queueFilter]
  );

  const filteredMembers = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    return adminUsers.filter((m) => {
      if (!q) return true;
      return (
        m.email.toLowerCase().includes(q) ||
        m.displayName.toLowerCase().includes(q) ||
        m.plan.toLowerCase().includes(q)
      );
    });
  }, [adminUsers, memberSearch]);

  const projectedMrr = goalStd * 10 + goalPro * 25 + goalUlt * 50;

  useEffect(() => {
    if (!isAdmin) {
      recordSecurityAttempt({
        outcome: 'unauthorized_admin',
        method: 'admin_gate',
        email: user?.email || 'guest',
        reason: 'Attempted to open Protected Team Admin page',
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin]);

  if (!isAdmin) {
    return (
      <div className="max-w-lg mx-auto px-6 py-16 text-center space-y-4">
        <div className="w-12 h-12 rounded-2xl bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400 flex items-center justify-center mx-auto">
          <ShieldAlert className="w-6 h-6" aria-hidden="true" />
        </div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
          Protected Team Area
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
          This workspace is restricted to the owner and authorized BRIVS AI team admins. Sign in with an approved Google account to continue. For security, this attempt has been logged.
        </p>
        <div className="flex items-center justify-center gap-3 pt-2">
          <button
            type="button"
            onClick={() => setActiveView('home')}
            className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-medium hover:bg-blue-700"
          >
            Back to Home
          </button>
          <button
            type="button"
            onClick={() => setActiveView('plans')}
            className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            View Plans
          </button>
        </div>
      </div>
    );
  }

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      try {
        const el = document.createElement('textarea');
        el.value = text;
        el.setAttribute('readonly', '');
        el.style.position = 'fixed';
        el.style.opacity = '0';
        document.body.appendChild(el);
        el.select();
        document.execCommand('copy');
        document.body.removeChild(el);
        setCopiedKey(key);
        setTimeout(() => setCopiedKey(null), 1800);
      } catch {
        // Clipboard unavailable
      }
    }
  };

  const handleApproveRequest = async (req: (typeof adminPaymentRequests)[number]) => {
    setActionError(null);
    setActionNotice(null);
    setBusyRequestId(req.id);
    try {
      await adminApprovePayment(req);
      setActionNotice(`Approved ${req.userName} (${req.venmoHandle}) — ${req.plan} is now active with renewal date set.`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to approve payment request.');
    } finally {
      setBusyRequestId(null);
    }
  };

  const handleDeclineRequest = async (req: (typeof adminPaymentRequests)[number]) => {
    setActionError(null);
    setActionNotice(null);
    setBusyRequestId(req.id);
    try {
      await adminDeclinePayment(req);
      setActionNotice(`Declined ${req.userName}'s request and reverted account to Free. They can resubmit anytime.`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to decline payment request.');
    } finally {
      setBusyRequestId(null);
    }
  };

  const handleMemberOverride = async (
    uid: string,
    nextPlan: PlanTier,
    nextStatus: SubscriptionStatus
  ) => {
    setActionError(null);
    setActionNotice(null);
    setSavingUid(uid);
    try {
      await adminSetUserPlan(uid, nextPlan, nextStatus);
      setActionNotice(`Updated member plan to ${nextPlan} (${nextStatus}).`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to update member plan.');
    } finally {
      setSavingUid(null);
    }
  };

  const handleGenerateCodes = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionError(null);
    setActionNotice(null);
    setIsGeneratingCodes(true);
    try {
      const codes = await adminGenerateAccessCodes(genPlan, genSource, genCount);
      setFreshCodes(codes);
      setActionNotice(`Generated ${codes.length} ${genPlan} access code${codes.length === 1 ? '' : 's'}.`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to generate access codes.');
    } finally {
      setIsGeneratingCodes(false);
    }
  };

  const maxTierCount = Math.max(1, ...summary.tierBreakdown.map((t) => t.count));

  return (
    <div className="max-w-6xl mx-auto px-4 md:px-6 py-8 space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-blue-600 dark:text-blue-400" aria-hidden="true" />
            <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
              Admin &amp; Revenue Hub
            </h1>
          </div>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Track Venmo (@{VENMO_HANDLE}) subscriptions ($10 / $25 / $50 / $75), approve member payments, manage plans, and monitor live AI usage.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => exportAdminRevenueCsv(adminUsers, adminPaymentRequests)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Export CSV</span>
          </button>
          <button
            type="button"
            onClick={() => void refreshAll()}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 text-white text-xs font-medium hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{refreshing ? 'Refreshing...' : 'Refresh All'}</span>
          </button>
        </div>
      </div>

      {actionError && (
        <p
          role="alert"
          className="rounded-lg border border-red-300 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-4 py-2.5 text-sm text-red-700 dark:text-red-300"
        >
          {actionError}
        </p>
      )}

      {actionNotice && (
        <p
          role="status"
          className="rounded-lg border border-emerald-300 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 px-4 py-2.5 text-sm text-emerald-700 dark:text-emerald-300"
        >
          {actionNotice}
        </p>
      )}

      {/* Revenue & Conversion KPI Strip */}
      <section aria-label="Revenue Key Metrics" className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-1">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Monthly Recurring (MRR)</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            ${summary.mrrUsd}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {summary.paidUsers} active paid member{summary.paidUsers === 1 ? '' : 's'}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-1">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Pending Venmo Queue</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-amber-600 dark:text-amber-400">
            ${summary.pendingPipelineUsd}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {pendingCount} request{pendingCount === 1 ? '' : 's'} awaiting check
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-1">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Approved Revenue</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
            ${summary.approvedRevenueUsd}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {summary.pendingPassUsers} on 24h Instant Pass
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-1">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Paid Conversion</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {summary.conversionRatePct}%
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {summary.avgMessagesPerUser} avg msgs · {summary.totalUsers} members
          </p>
        </div>
      </section>

      {/* Operations, Runtime & Billing Health Strip */}
      {serverStats && (
        <section aria-label="Operations Health" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-1">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Runtime &amp; Latency</p>
            <p className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {serverStats.runtime ? `${serverStats.runtime.rssMb} MB · ${serverStats.runtime.eventLoopLagMs}ms` : 'Active'}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {serverStats.runtime
                ? `AI q:${serverStats.runtime.aiQueue.active}/${serverStats.runtime.aiQueue.queued} · Mkt q:${serverStats.runtime.marketQueue.active}/${serverStats.runtime.marketQueue.queued}`
                : 'Healthy event loop'}
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-1">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Stripe Card Billing</p>
            <p className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {serverStats.stripe?.configured ? `${serverStats.stripe.mode.toUpperCase()} (${serverStats.stripe.activeCount} active)` : 'Unconfigured'}
            </p>
            <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
              <span>{serverStats.stripe?.recentWebhookFailures.length ?? 0} webhook errors</span>
              <button
                type="button"
                disabled={reconciling}
                onClick={() => void runReconcile()}
                className="text-blue-600 dark:text-blue-400 hover:underline disabled:opacity-50"
              >
                {reconciling ? 'Checking…' : 'Reconcile'}
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-1">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Email Retry Queue</p>
            <p className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {serverStats.emailQueue?.pending ?? 0} queued
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Resend: {serverStats.billingAlerts.emailConfigured ? 'configured' : 'not set'}
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-1">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">AI Track Record</p>
            <p className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {serverStats.trackRecord?.hitRatePct !== null && serverStats.trackRecord?.hitRatePct !== undefined
                ? `${serverStats.trackRecord.hitRatePct}%`
                : 'Scoring…'}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {serverStats.trackRecord
                ? `${serverStats.trackRecord.totalLogged} logged · ${serverStats.trackRecord.hits}H / ${serverStats.trackRecord.misses}M`
                : '0 analyses logged'}
            </p>
          </div>
        </section>
      )}

      {reconcileSummary && (
        <p role="status" className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-4 py-2 text-xs text-slate-700 dark:text-slate-300">
          {reconcileSummary}
        </p>
      )}

      {/* Tier Breakdown + Goal Planner */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <section className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Subscriber Tier Breakdown
            </h2>
            <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {summary.totalMessages.toLocaleString()} total msgs · {summary.totalAnalyses.toLocaleString()} analyses
            </span>
          </div>

          <div className="space-y-3">
            {summary.tierBreakdown.map((row) => {
              const widthPct = row.count === 0 ? 0 : Math.max(6, Math.round((row.count / maxTierCount) * 100));
              const barColor =
                row.tier === 'Ultimate'
                  ? 'bg-indigo-600'
                  : row.tier === 'Pro'
                  ? 'bg-blue-600'
                  : row.tier === 'Standard'
                  ? 'bg-sky-500'
                  : 'bg-slate-300 dark:bg-slate-700';
              return (
                <div key={row.tier} className="space-y-1">
                  <div className="flex items-baseline justify-between gap-3 text-xs">
                    <span className="font-medium text-slate-800 dark:text-slate-200">
                      {row.tier}{' '}
                      {row.tier !== 'Free' && (
                        <span className="text-slate-500 dark:text-slate-400">
                          (${row.tier === 'Standard' ? 5 : row.tier === 'Pro' ? 15 : 35}/mo)
                        </span>
                      )}
                    </span>
                    <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                      {row.count} user{row.count === 1 ? '' : 's'} · ${row.revenueUsd}/mo
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div className={`h-full rounded-full ${barColor} transition-all`} style={{ width: `${widthPct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex items-center gap-2">
              <Calculator className="w-4 h-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Monthly Revenue Planner
              </h2>
            </div>
            <span className="font-mono tabular-nums text-sm font-bold text-emerald-600 dark:text-emerald-400">
              ${projectedMrr}/mo
            </span>
          </div>

          <div className="space-y-3 text-xs">
            <label className="block space-y-1">
              <div className="flex justify-between">
                <span className="text-slate-600 dark:text-slate-400">Standard ($10/mo)</span>
                <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {goalStd} × $10 = ${goalStd * 10}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={200}
                value={goalStd}
                onChange={(e) => setGoalStd(Number(e.target.value))}
                className="w-full accent-sky-500"
              />
            </label>

            <label className="block space-y-1">
              <div className="flex justify-between">
                <span className="text-slate-600 dark:text-slate-400">Pro ($25/mo)</span>
                <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {goalPro} × $25 = ${goalPro * 25}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={150}
                value={goalPro}
                onChange={(e) => setGoalPro(Number(e.target.value))}
                className="w-full accent-blue-600"
              />
            </label>

            <label className="block space-y-1">
              <div className="flex justify-between">
                <span className="text-slate-600 dark:text-slate-400">Ultimate ($50/mo)</span>
                <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {goalUlt} × $50 = ${goalUlt * 50}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={goalUlt}
                onChange={(e) => setGoalUlt(Number(e.target.value))}
                className="w-full accent-indigo-600"
              />
            </label>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            Projected annual run rate: ${(projectedMrr * 12).toLocaleString()}/yr · {goalStd + goalPro + goalUlt} paying users
          </p>
        </section>
      </div>

      {/* Pending Approvals Queue */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Pending Approvals ({pendingCount})
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              First-time buyers get a 24h pass automatically so they never wait. Match @{VENMO_HANDLE} by handle and amount, then tap Approve &amp; Activate.
            </p>
          </div>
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
              Pending ({pendingCount})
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

        {visibleRequests.length === 0 ? (
          <p className="text-sm text-slate-500 dark:text-slate-400 py-2">
            {queueFilter === 'pending'
              ? 'All caught up — zero pending approvals right now.'
              : 'No approval requests submitted yet.'}
          </p>
        ) : (
          <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 dark:bg-slate-950 text-xs text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="text-left font-medium px-4 py-2.5">Member</th>
                  <th className="text-left font-medium px-3 py-2.5">Venmo Handle</th>
                  <th className="text-right font-medium px-3 py-2.5">Plan &amp; Amount</th>
                  <th className="text-left font-medium px-3 py-2.5">Status</th>
                  <th className="text-right font-medium px-4 py-2.5">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {visibleRequests.map((req) => {
                  const busy = busyRequestId === req.id;
                  return (
                    <tr key={req.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30 transition-colors">
                      <td className="px-4 py-2.5">
                        <div className="font-medium text-slate-900 dark:text-slate-100">{req.userName}</div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">{req.userEmail}</div>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="space-y-0.5">
                          <button
                            type="button"
                            onClick={() => void handleCopy(`v-${req.id}`, req.venmoHandle)}
                            className="inline-flex items-center gap-1 font-mono text-xs text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap"
                          >
                            <span>{req.venmoHandle}</span>
                            {copiedKey === `v-${req.id}` ? (
                              <Check className="w-3 h-3 text-green-600 dark:text-green-400" aria-hidden="true" />
                            ) : (
                              <Copy className="w-3 h-3" aria-hidden="true" />
                            )}
                          </button>
                          <div>
                            <button
                              type="button"
                              onClick={() => void handleCopy(`r-${req.id}`, req.referenceCode)}
                              className="inline-flex items-center gap-1 font-mono text-[10px] text-slate-400 dark:text-slate-500 hover:text-slate-600 dark:hover:text-slate-300 whitespace-nowrap"
                            >
                              <span>ref: {req.referenceCode}</span>
                              {copiedKey === `r-${req.id}` && (
                                <Check className="w-2.5 h-2.5 text-green-600 dark:text-green-400" aria-hidden="true" />
                              )}
                            </button>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {req.plan} · ${req.amountUsd.toFixed(2)}
                      </td>
                      <td className="px-3 py-2.5 text-xs whitespace-nowrap">
                        <span
                          className={
                            req.status === 'approved'
                              ? 'text-green-600 dark:text-green-400 font-medium'
                              : req.status === 'declined'
                              ? 'text-red-600 dark:text-red-400 font-medium'
                              : 'text-amber-600 dark:text-amber-400 font-medium'
                          }
                        >
                          {req.status === 'pending'
                            ? 'Pending review'
                            : req.status === 'approved'
                            ? 'Approved'
                            : 'Declined'}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right space-x-2 whitespace-nowrap">
                        {req.status === 'pending' ? (
                          <>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleApproveRequest(req)}
                              className="px-2.5 py-1 rounded-md bg-blue-600 text-white text-xs font-medium hover:bg-blue-700 disabled:opacity-50"
                            >
                              {busy ? 'Saving...' : 'Approve & Activate'}
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleDeclineRequest(req)}
                              className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
                            >
                              Decline
                            </button>
                          </>
                        ) : (
                          <span className="text-xs text-slate-400">Processed</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Member Directory & 1-Click Plan Overrides */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Members &amp; 1-Click Plan Manager ({filteredMembers.length})
            </h2>
          </div>
          <label className="relative w-full sm:w-64">
            <span className="sr-only">Search members</span>
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              type="text"
              value={memberSearch}
              onChange={(e) => setMemberSearch(e.target.value)}
              placeholder="Search name, email, plan..."
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pl-8 pr-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </label>
        </div>

        {filteredMembers.length === 0 ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">No members match that search.</p>
        ) : (
          <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="text-left font-medium px-4 py-2.5">Member</th>
                  <th className="text-left font-medium px-3 py-2.5">Usage</th>
                  <th className="text-left font-medium px-3 py-2.5">Plan Tier</th>
                  <th className="text-left font-medium px-3 py-2.5">Status</th>
                  <th className="text-right font-medium px-4 py-2.5">Quick Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredMembers.map((member) => {
                  const isOwner = member.email.toLowerCase() === ADMIN_EMAIL.toLowerCase();
                  const busy = savingUid === member.uid;
                  return (
                    <tr key={member.uid}>
                      <td className="px-4 py-2.5">
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {member.displayName} {isOwner ? '(You)' : ''}
                        </div>
                        <div className="text-slate-500 dark:text-slate-400">{member.email}</div>
                      </td>
                      <td className="px-3 py-2.5 font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {member.messagesUsed} msg · {member.analysesUsed} deep
                      </td>
                      <td className="px-3 py-2.5">
                        <select
                          aria-label={`Plan tier for ${member.email}`}
                          disabled={isOwner || busy}
                          value={member.plan}
                          onChange={(e) => {
                            const nextPlan = e.target.value as PlanTier;
                            const nextStatus: SubscriptionStatus =
                              nextPlan === 'Free' ? 'trial' : 'active';
                            void handleMemberOverride(member.uid, nextPlan, nextStatus);
                          }}
                          className="rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2 py-1 text-xs text-slate-900 dark:text-slate-100 disabled:opacity-50"
                        >
                          <option value="Free">Free ($0)</option>
                          <option value="Standard">Standard ($10)</option>
                          <option value="Pro">Pro ($25)</option>
                          <option value="Ultimate">Ultimate ($50)</option>
                          <option value="Team">Team ($75/mo)</option>
                        </select>
                      </td>
                      <td className="px-3 py-2.5 text-slate-700 dark:text-slate-300">
                        <div className="capitalize">{member.subscriptionStatus}</div>
                        {member.renewsAt && member.subscriptionStatus === 'active' && (
                          <div className="text-[10px] font-mono tabular-nums text-slate-400">
                            Renews {formatRenewalDate(member.renewsAt)}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        {isOwner ? (
                          <span className="text-slate-400">Creator Admin</span>
                        ) : member.plan === 'Free' || member.subscriptionStatus !== 'active' ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleMemberOverride(member.uid, 'Pro', 'active')}
                            className="text-blue-600 dark:text-blue-400 hover:underline font-medium disabled:opacity-50"
                          >
                            Grant Pro
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleMemberOverride(member.uid, 'Free', 'trial')}
                            className="text-red-600 dark:text-red-400 hover:underline font-medium disabled:opacity-50"
                          >
                            Set Free
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Optional Gift / Promo Pass Generator (collapsed by default) + Live AI Telemetry */}
      <div className="space-y-4">
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-slate-500 dark:text-slate-400" aria-hidden="true" />
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Optional: Issue Gift or Promo Pass
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Regular Venmo buyers never need a code. Expand only to gift a free or promo pass.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowCodeGenerator((prev) => !prev)}
              aria-expanded={showCodeGenerator}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              <span>{showCodeGenerator ? 'Hide Tool' : 'Show Tool'}</span>
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform ${showCodeGenerator ? 'rotate-180' : ''}`}
                aria-hidden="true"
              />
            </button>
          </div>

          {showCodeGenerator && (
            <div className="space-y-4 pt-3 border-t border-slate-100 dark:border-slate-800">
              <form onSubmit={handleGenerateCodes} className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 items-end">
                <label className="block text-xs">
                  <span className="text-slate-600 dark:text-slate-400">Plan</span>
                  <select
                    value={genPlan}
                    onChange={(e) => setGenPlan(e.target.value as PaidPlanTier)}
                    className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-2 text-xs text-slate-900 dark:text-slate-100"
                  >
                    <option value="Standard">Standard ($10)</option>
                    <option value="Pro">Pro ($25)</option>
                    <option value="Ultimate">Ultimate ($50)</option>
                    <option value="Team">Team ($75/mo)</option>
                  </select>
                </label>

                <label className="block text-xs">
                  <span className="text-slate-600 dark:text-slate-400">Type</span>
                  <select
                    value={genSource}
                    onChange={(e) => setGenSource(e.target.value as 'venmo' | 'gift')}
                    className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-2 text-xs text-slate-900 dark:text-slate-100"
                  >
                    <option value="gift">Promo / Gift</option>
                    <option value="venmo">Backup Direct</option>
                  </select>
                </label>

                <label className="block text-xs">
                  <span className="text-slate-600 dark:text-slate-400">Qty</span>
                  <select
                    value={genCount}
                    onChange={(e) => setGenCount(Number(e.target.value))}
                    className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-2 text-xs font-mono text-slate-900 dark:text-slate-100"
                  >
                    <option value={1}>1</option>
                    <option value={5}>5</option>
                    <option value={10}>10</option>
                  </select>
                </label>

                <button
                  type="submit"
                  disabled={isGeneratingCodes}
                  className="px-3 py-2 rounded-lg bg-blue-600 text-white text-xs font-medium hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap"
                >
                  {isGeneratingCodes ? 'Creating...' : 'Generate Pass'}
                </button>
              </form>

              {freshCodes.length > 0 && (
                <div className="rounded-lg bg-slate-50 dark:bg-slate-950 border border-blue-500/40 p-3 space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      Copy now (hashed in database)
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopy('codes', freshCodes.join('\n'))}
                      className="text-blue-600 dark:text-blue-400 hover:underline font-medium"
                    >
                      {copiedKey === 'codes' ? 'Copied All' : 'Copy All'}
                    </button>
                  </div>
                  <pre className="text-xs font-mono text-slate-800 dark:text-slate-200 whitespace-pre-wrap">
                    {freshCodes.join('\n')}
                  </pre>
                </div>
              )}

              {adminAccessCodes.length > 0 && (
                <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg max-h-60 overflow-y-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 dark:text-slate-400 sticky top-0">
                      <tr>
                        <th className="text-left font-medium px-3 py-2">Code Hint</th>
                        <th className="text-left font-medium px-2 py-2">Plan</th>
                        <th className="text-left font-medium px-2 py-2">Status</th>
                        <th className="text-right font-medium px-3 py-2">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {adminAccessCodes.map((c) => (
                        <tr key={c.id}>
                          <td className="px-3 py-2 font-mono text-slate-900 dark:text-slate-100">
                            {c.codeHint}
                          </td>
                          <td className="px-2 py-2">{c.plan}</td>
                          <td className="px-2 py-2 capitalize">
                            {c.status}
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
          )}
        </section>

        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Activity className="w-4 h-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Live AI Routing &amp; Alert Status
              </h2>
            </div>
            {serverStats && (
              <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                uptime {serverStats.analytics.uptimeMinutes}m
              </span>
            )}
          </div>

          {serverStatsError ? (
            <p className="text-xs text-red-600 dark:text-red-400">{serverStatsError}</p>
          ) : !serverStats ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">Loading live server telemetry...</p>
          ) : (
            <div className="space-y-4 text-xs">
              <div className="grid grid-cols-3 gap-2.5">
                <div className="rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3">
                  <p className="text-slate-500 dark:text-slate-400">AI Requests</p>
                  <p className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {serverStats.analytics.totalAiRequests}
                  </p>
                </div>
                <div className="rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3">
                  <p className="text-slate-500 dark:text-slate-400">Fallbacks</p>
                  <p className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {serverStats.analytics.totalFallbacks}
                  </p>
                </div>
                <div className="rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3">
                  <p className="text-slate-500 dark:text-slate-400">Errors</p>
                  <p className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {serverStats.analytics.totalErrors}
                  </p>
                </div>
              </div>

              {serverStats.gateway && (
                <div className="grid grid-cols-3 gap-2.5">
                  <div className="rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-2.5">
                    <p className="text-slate-500 dark:text-slate-400">Avg Latency</p>
                    <p className="text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {serverStats.gateway.avgLatencyMs}ms
                    </p>
                  </div>
                  <div className="rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-2.5">
                    <p className="text-slate-500 dark:text-slate-400">Cache Hit</p>
                    <p className="text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {serverStats.cache ? `${serverStats.cache.hitRatePct}%` : '0%'}
                    </p>
                  </div>
                  <div className="rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-2.5">
                    <p className="text-slate-500 dark:text-slate-400">Est. Spend</p>
                    <p className="text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      ${serverStats.gateway.dailySpendUsd.toFixed(3)} / ${serverStats.gateway.dailyCeilingUsd}
                    </p>
                  </div>
                </div>
              )}

              {serverStats.gateway && serverStats.gateway.recentErrors.length > 0 && (
                <div className="space-y-1.5 border-t border-slate-100 dark:border-slate-800 pt-3">
                  <p className="font-semibold text-slate-900 dark:text-slate-100">Recent Gateway Errors / Fallbacks</p>
                  <ul className="space-y-1 font-mono text-[11px] text-amber-700 dark:text-amber-300 max-h-32 overflow-y-auto">
                    {serverStats.gateway.recentErrors.slice(0, 5).map((er, idx) => (
                      <li key={`${er.at}-${idx}`} className="truncate">
                        [{er.feature}] {er.provider}/{er.model}: {er.error}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="space-y-1.5 border-t border-slate-100 dark:border-slate-800 pt-3">
                <p className="font-semibold text-slate-900 dark:text-slate-100">Active Model Stack</p>
                <p className="text-slate-600 dark:text-slate-300 font-mono break-all">
                  Gemini: {serverStats.providers.gemini ? serverStats.models.gemini : 'Not set'}
                </p>
                <p className="text-slate-600 dark:text-slate-300 font-mono break-all">
                  Groq: {serverStats.providers.groq ? serverStats.models.groq : 'Not set'} ({serverStats.analytics.providerHits.groq} hits)
                </p>
                <p className="text-slate-600 dark:text-slate-300 font-mono break-all">
                  OpenRouter: {serverStats.providers.openrouter ? serverStats.models.openrouter : 'Not set'} ({serverStats.analytics.providerHits.openrouter} hits)
                </p>
              </div>

              <div className="space-y-1 border-t border-slate-100 dark:border-slate-800 pt-3">
                <p className="font-semibold text-slate-900 dark:text-slate-100">Venmo Payment Alerts</p>
                <p className="text-slate-600 dark:text-slate-400">
                  Webhook (Discord/Slack/Zapier):{' '}
                  <span className="font-mono text-slate-900 dark:text-slate-200">
                    {serverStats.billingAlerts.webhookConfigured ? 'Connected' : 'Not configured'}
                  </span>
                </p>
                <p className="text-slate-600 dark:text-slate-400">
                  Email alerts ({FEEDBACK_EMAIL}):{' '}
                  <span className="font-mono text-slate-900 dark:text-slate-200">
                    {serverStats.billingAlerts.emailConfigured ? 'Connected' : 'Not configured'}
                  </span>
                </p>
              </div>

              {serverStats.analytics.topEndpoints.length > 0 && (
                <div className="space-y-1.5 border-t border-slate-100 dark:border-slate-800 pt-3">
                  <p className="font-semibold text-slate-900 dark:text-slate-100">Top Endpoints (this boot)</p>
                  <ul className="space-y-1 font-mono text-slate-600 dark:text-slate-300">
                    {serverStats.analytics.topEndpoints.map((ep) => (
                      <li key={ep.endpoint} className="flex justify-between gap-2">
                        <span className="truncate">{ep.endpoint}</span>
                        <span className="tabular-nums shrink-0">{ep.count}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </section>
      </div>

      {/* Growth & Launch Ops Toolkit */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* MRR Target Tracker */}
        <section className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Target className="w-4 h-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                MRR Target Tracker
              </h2>
            </div>
            <span className="text-xs font-mono tabular-nums text-blue-600 dark:text-blue-400 font-semibold">
              {Math.min(100, Math.round((summary.mrrUsd / Math.max(1, mrrGoal)) * 100))}%
            </span>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {[500, 1_000, 2_500, 5_000, 10_000].map((goal) => (
              <button
                key={goal}
                type="button"
                onClick={() => setMrrGoal(goal)}
                className={`px-2.5 py-1 rounded-lg border text-xs font-mono tabular-nums transition-colors ${
                  mrrGoal === goal
                    ? 'border-blue-600 bg-blue-600 text-white font-semibold'
                    : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-blue-500'
                }`}
              >
                ${goal.toLocaleString()}
              </button>
            ))}
          </div>

          <div className="space-y-1.5">
            <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full rounded-full bg-blue-600 transition-all"
                style={{ width: `${Math.min(100, (summary.mrrUsd / Math.max(1, mrrGoal)) * 100)}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
              <span>${summary.mrrUsd.toLocaleString()} MRR</span>
              <span>Goal: ${mrrGoal.toLocaleString()}</span>
            </div>
          </div>

          {(() => {
            const gap = Math.max(0, mrrGoal - summary.mrrUsd);
            return (
              <div className="grid grid-cols-3 gap-2 text-center pt-1">
                <div className="rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-2.5">
                  <p className="text-[10px] text-slate-500 dark:text-slate-400">Standard ($10)</p>
                  <p className="text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    +{Math.ceil(gap / 10)}
                  </p>
                </div>
                <div className="rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-2.5">
                  <p className="text-[10px] text-slate-500 dark:text-slate-400">Pro ($25)</p>
                  <p className="text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    +{Math.ceil(gap / 25)}
                  </p>
                </div>
                <div className="rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-2.5">
                  <p className="text-[10px] text-slate-500 dark:text-slate-400">Ultimate ($50)</p>
                  <p className="text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    +{Math.ceil(gap / 50)}
                  </p>
                </div>
              </div>
            );
          })()}

          {/* Quick Marketing / Growth Links */}
          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
              <Link2 className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" aria-hidden="true" />
              <span>One-Click Share Links</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {[
                { key: 'lnk_demo', label: 'SPY Demo', url: 'https://brivsai.com/?view=trading&start=spy' },
                { key: 'lnk_whatsnew', label: "What's New", url: 'https://brivsai.com/whats-new' },
                { key: 'lnk_lens', label: 'Live Lens', url: 'https://brivsai.com/?view=copilot' },
                { key: 'lnk_plans', label: 'Pricing', url: 'https://brivsai.com/?view=plans' },
              ].map((lnk) => (
                <button
                  key={lnk.key}
                  type="button"
                  onClick={() => void handleCopy(lnk.key, lnk.url)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
                >
                  {copiedKey === lnk.key ? (
                    <Check className="w-3 h-3 text-emerald-600" aria-hidden="true" />
                  ) : (
                    <Copy className="w-3 h-3" aria-hidden="true" />
                  )}
                  <span>{copiedKey === lnk.key ? 'Copied' : lnk.label}</span>
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Live Endpoint Health Check */}
        <section className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Live Endpoint Health Check
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Ping critical APIs directly to verify uptime, market feeds, and Stripe readiness.
              </p>
            </div>
            <button
              type="button"
              disabled={isCheckingHealth}
              onClick={() => void runHealthChecks()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-medium hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isCheckingHealth ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>{isCheckingHealth ? 'Checking...' : 'Run Health Check'}</span>
            </button>
          </div>

          {healthResults.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-6 text-center rounded-lg border border-dashed border-slate-200 dark:border-slate-800">
              Click Run Health Check to measure live response status and latency across core routes.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-800 overflow-hidden">
              {healthResults.map((r) => (
                <div key={r.path} className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <p className="font-medium text-slate-900 dark:text-slate-100">{r.label}</p>
                    <p className="text-[11px] font-mono text-slate-400 truncate">{r.path}</p>
                  </div>
                  <div className="flex items-center gap-3 shrink-0 font-mono tabular-nums">
                    <span className="text-slate-500 dark:text-slate-400">{r.latencyMs}ms</span>
                    <span
                      className={`font-semibold ${
                        r.ok
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-red-600 dark:text-red-400'
                      }`}
                    >
                      {r.status > 0 ? `${r.status} ${r.ok ? 'OK' : 'ERR'}` : 'OFFLINE'}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}

          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Scaling note: Stripe webhook cache &amp; rate limits currently run in memory — move both to Firestore/Redis before running multiple server instances.
          </p>
        </section>
      </div>

      {/* Protected Team Admin Access & Login Attempts Security Log */}
      <AdminSecurityPanel isOwnerAdmin={isOwnerAdmin} />
    </div>
  );
}
