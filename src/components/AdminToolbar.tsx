import React, { useMemo, useState } from 'react';
import { BarChart3, Download, RefreshCw, ShieldCheck } from 'lucide-react';
import {
  useWorkspace,
  type AdminMemberItem,
  type PaymentRequestItem,
} from '../context/WorkspaceContext';
import { computeAdminRevenueSummary } from '../utils/brivsHelpers';

function escapeCsvCell(value: unknown): string {
  const raw = String(value ?? '');
  // Guard against spreadsheet formula injection on exported CSV cells
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function exportAdminRevenueCsv(
  members: AdminMemberItem[],
  requests: PaymentRequestItem[]
): void {
  const memberHeader = ['Type', 'Name', 'Email', 'Plan', 'Status', 'Messages Used', 'Analyses Used', 'Amount USD / Ref'];
  const memberRows = members.map((m) => [
    'Member',
    m.displayName,
    m.email,
    m.plan,
    m.subscriptionStatus,
    m.messagesUsed,
    m.analysesUsed,
    '',
  ]);
  const requestRows = requests.map((r) => [
    'Venmo Request',
    r.userName,
    r.userEmail,
    r.plan,
    r.status,
    '',
    '',
    `$${r.amountUsd} · ${r.venmoHandle} · ${r.referenceCode}`,
  ]);

  const lines = [memberHeader, ...memberRows, ...requestRows]
    .map((row) => row.map(escapeCsvCell).join(','))
    .join('\n');

  const blob = new Blob([lines], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `brivs-ai-revenue-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function AdminToolbar() {
  const {
    isAdmin,
    activeView,
    setActiveView,
    adminUsers,
    adminPaymentRequests,
    loadAdminConsoleData,
  } = useWorkspace();
  const [refreshing, setRefreshing] = useState(false);

  const summary = useMemo(
    () => computeAdminRevenueSummary(adminUsers, adminPaymentRequests),
    [adminUsers, adminPaymentRequests]
  );

  const pendingCount = useMemo(
    () => adminPaymentRequests.filter((r) => r.status === 'pending').length,
    [adminPaymentRequests]
  );

  if (!isAdmin) return null;

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await loadAdminConsoleData();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div
      role="region"
      aria-label="Creator Admin Toolbar"
      className="border-b border-slate-200 dark:border-slate-800 bg-slate-900 text-slate-100 px-4 md:px-6 py-2 flex flex-wrap items-center justify-between gap-3 text-xs"
    >
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 min-w-0">
        <div className="inline-flex items-center gap-1.5 font-semibold text-white whitespace-nowrap">
          <ShieldCheck className="w-3.5 h-3.5 text-blue-400 shrink-0" aria-hidden="true" />
          <span>Creator Admin</span>
        </div>

        <div className="flex items-center gap-1.5 whitespace-nowrap">
          <span className="text-slate-400">MRR</span>
          <span className="font-mono tabular-nums font-semibold text-emerald-400">
            ${summary.mrrUsd}/mo
          </span>
        </div>

        <button
          type="button"
          onClick={() => setActiveView('admin')}
          className="flex items-center gap-1.5 whitespace-nowrap hover:text-white transition-colors"
        >
          <span className="text-slate-400">Pending Venmo</span>
          <span
            className={`font-mono tabular-nums font-semibold ${
              pendingCount > 0 ? 'text-amber-300' : 'text-slate-200'
            }`}
          >
            {pendingCount} (${summary.pendingPipelineUsd})
          </span>
        </button>

        <div className="hidden sm:flex items-center gap-1.5 whitespace-nowrap">
          <span className="text-slate-400">Members</span>
          <span className="font-mono tabular-nums font-semibold text-slate-100">
            {summary.paidUsers} paid / {summary.totalUsers} total
          </span>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={() => setActiveView('admin')}
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-medium whitespace-nowrap transition-colors ${
            activeView === 'admin'
              ? 'bg-blue-600 text-white'
              : 'bg-slate-800 text-slate-100 hover:bg-slate-700'
          }`}
        >
          <BarChart3 className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Admin Hub</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveView('plans')}
          className="hidden sm:inline-flex px-2.5 py-1 rounded-md bg-slate-800 text-slate-200 hover:bg-slate-700 font-medium whitespace-nowrap transition-colors"
        >
          Plans
        </button>

        <button
          type="button"
          onClick={() => void handleRefresh()}
          disabled={refreshing}
          aria-label="Refresh admin stats"
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-800 text-slate-200 hover:bg-slate-700 font-medium whitespace-nowrap disabled:opacity-50 transition-colors"
        >
          <RefreshCw
            className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          <span className="hidden md:inline">Refresh</span>
        </button>

        <button
          type="button"
          onClick={() => exportAdminRevenueCsv(adminUsers, adminPaymentRequests)}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-800 text-slate-200 hover:bg-slate-700 font-medium whitespace-nowrap transition-colors"
        >
          <Download className="w-3.5 h-3.5" aria-hidden="true" />
          <span>CSV</span>
        </button>
      </div>
    </div>
  );
}
