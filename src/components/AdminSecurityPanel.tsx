import React, { useCallback, useEffect, useState } from 'react';
import {
  Download,
  Lock,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { authFetch } from '../utils/apiClient';

interface LoginAttemptRow {
  id: string;
  at: string;
  email: string;
  method: 'google' | 'admin_gate' | 'session';
  outcome: 'success' | 'failed' | 'blocked' | 'cancelled' | 'unauthorized_admin';
  reason?: string;
  ip?: string;
  deviceSummary: string;
}

interface TeamAdminRow {
  email: string;
  addedAt: string;
  addedBy: string;
  role: 'owner' | 'team_admin';
}

interface SecuritySummary {
  total: number;
  successCount: number;
  failedCount: number;
  blockedCount: number;
  unauthorizedCount: number;
}

interface AdminSecurityPanelProps {
  isOwnerAdmin: boolean;
}

export function AdminSecurityPanel({ isOwnerAdmin }: AdminSecurityPanelProps) {
  const [attempts, setAttempts] = useState<LoginAttemptRow[]>([]);
  const [teamAdmins, setTeamAdmins] = useState<TeamAdminRow[]>([]);
  const [summary, setSummary] = useState<SecuritySummary>({
    total: 0,
    successCount: 0,
    failedCount: 0,
    blockedCount: 0,
    unauthorizedCount: 0,
  });
  const [filter, setFilter] = useState<'all' | 'alerts' | 'success'>('all');
  const [loading, setLoading] = useState(false);
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadSecurityData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await authFetch('/api/admin/security');
      const data = (await res.json()) as {
        ok?: boolean;
        summary?: SecuritySummary;
        attempts?: LoginAttemptRow[];
        teamAdmins?: TeamAdminRow[];
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'Could not load security logs.');
      if (data.summary) setSummary(data.summary);
      if (Array.isArray(data.attempts)) setAttempts(data.attempts);
      if (Array.isArray(data.teamAdmins)) setTeamAdmins(data.teamAdmins);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Security logs unavailable.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSecurityData();
  }, [loadSecurityData]);

  const handleAddTeamAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    setError(null);
    try {
      const res = await authFetch('/api/admin/team-admins', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: newAdminEmail.trim() }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        teamAdmins?: TeamAdminRow[];
        error?: string;
      };
      if (!res.ok || !data.ok) throw new Error(data.error || 'Could not add team admin.');
      if (data.teamAdmins) setTeamAdmins(data.teamAdmins);
      setNewAdminEmail('');
      setNotice('Team admin email added. They can now access the protected Admin Hub once signed in with verified Google Auth.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add team admin.');
    }
  };

  const handleRemoveTeamAdmin = async (email: string) => {
    setNotice(null);
    setError(null);
    try {
      const res = await authFetch(`/api/admin/team-admins?email=${encodeURIComponent(email)}`, {
        method: 'DELETE',
      });
      const data = (await res.json()) as {
        ok?: boolean;
        teamAdmins?: TeamAdminRow[];
        error?: string;
      };
      if (!res.ok || !data.ok) throw new Error(data.error || 'Could not remove team admin.');
      if (data.teamAdmins) setTeamAdmins(data.teamAdmins);
      setNotice(`Removed ${email} from team admins.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to remove team admin.');
    }
  };

  const handleClearNonSuccess = async () => {
    setNotice(null);
    setError(null);
    try {
      const res = await authFetch('/api/admin/security/clear-non-success', { method: 'POST' });
      const data = (await res.json()) as {
        ok?: boolean;
        cleared?: number;
        summary?: SecuritySummary;
        attempts?: LoginAttemptRow[];
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'Could not clear attempts.');
      if (data.summary) setSummary(data.summary);
      if (Array.isArray(data.attempts)) setAttempts(data.attempts);
      setNotice(`Cleared ${data.cleared ?? 0} non-success attempt(s).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to clear attempts.');
    }
  };

  const handleExportCsv = () => {
    const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const rows = [
      ['Time', 'Email', 'Outcome', 'Method', 'Device', 'Reason'].map(esc).join(','),
      ...attempts.map((a) =>
        [a.at, a.email, a.outcome, a.method, a.deviceSummary, a.reason || ''].map(esc).join(',')
      ),
    ];
    const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `brivs-login-attempts-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const visibleAttempts = attempts.filter((a) => {
    if (filter === 'success') return a.outcome === 'success';
    if (filter === 'alerts') return a.outcome !== 'success';
    return true;
  });

  return (
    <section
      aria-label="Security, Team Access & Login Attempts"
      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Security, Team Admin Access &amp; Login Attempts
            </h2>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Protected admin allowlist enforced on the server, plus a live log of sign-in successes, failures, and blocked admin attempts.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={attempts.length === 0}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>CSV</span>
          </button>
          <button
            type="button"
            onClick={() => void loadSecurityData()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {notice && (
        <p role="status" className="rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/50 px-3.5 py-2 text-xs text-emerald-700 dark:text-emerald-300">
          {notice}
        </p>
      )}
      {error && (
        <p role="alert" className="rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 px-3.5 py-2 text-xs text-red-700 dark:text-red-300">
          {error}
        </p>
      )}

      {/* Summary KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
        <div className="rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950 p-3">
          <p className="text-slate-500 dark:text-slate-400">Total Logged</p>
          <p className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {summary.total}
          </p>
        </div>
        <div className="rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950 p-3">
          <p className="text-slate-500 dark:text-slate-400">Successful Sign-Ins</p>
          <p className="text-lg font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
            {summary.successCount}
          </p>
        </div>
        <div className="rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950 p-3">
          <p className="text-slate-500 dark:text-slate-400">Failed / Cancelled</p>
          <p className="text-lg font-bold font-mono tabular-nums text-amber-600 dark:text-amber-400">
            {summary.failedCount}
          </p>
        </div>
        <div className="rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950 p-3">
          <p className="text-slate-500 dark:text-slate-400">Blocked / Unauth</p>
          <p className="text-lg font-bold font-mono tabular-nums text-red-600 dark:text-red-400">
            {summary.blockedCount + summary.unauthorizedCount}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Login Attempts Table */}
        <div className="lg:col-span-8 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs">
              {([
                ['all', 'All'],
                ['alerts', 'Alerts Only'],
                ['success', 'Successes'],
              ] as const).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setFilter(key)}
                  className={`px-2.5 py-1 rounded-md font-medium ${
                    filter === key
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            {isOwnerAdmin && summary.total > summary.successCount && (
              <button
                type="button"
                onClick={() => void handleClearNonSuccess()}
                className="text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-red-600 dark:hover:text-red-400"
              >
                Clear alerts
              </button>
            )}
          </div>

          <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
            {visibleAttempts.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-8 text-center">
                No sign-in attempts recorded in this filter yet.
              </p>
            ) : (
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 dark:text-slate-400">
                  <tr>
                    <th className="text-left font-medium px-3 py-2">Account</th>
                    <th className="text-left font-medium px-3 py-2">Outcome</th>
                    <th className="text-left font-medium px-3 py-2">Device</th>
                    <th className="text-left font-medium px-3 py-2">When</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {visibleAttempts.slice(0, 40).map((row) => (
                    <tr key={row.id}>
                      <td className="px-3 py-2">
                        <div className="font-medium text-slate-900 dark:text-slate-100 truncate max-w-[180px]">
                          {row.email}
                        </div>
                        {row.reason && (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[200px]">
                            {row.reason}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-md font-medium ${
                            row.outcome === 'success'
                              ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                              : row.outcome === 'unauthorized_admin' || row.outcome === 'blocked'
                              ? 'bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300'
                              : 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300'
                          }`}
                        >
                          {row.outcome.replace('_', ' ')}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                        {row.deviceSummary}
                      </td>
                      <td className="px-3 py-2 font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {new Date(row.at).toLocaleString([], {
                          month: 'short',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>

        {/* Team Admin Allowlist */}
        <div className="lg:col-span-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 p-4 space-y-3">
          <div className="flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" aria-hidden="true" />
            <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Protected Team Admins
            </h3>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Only verified Google accounts on this list can open Admin routes. Add permanent teammates via <span className="font-mono">ADMIN_TEAM_EMAILS</span> in server secrets.
          </p>

          <div className="space-y-1.5">
            {teamAdmins.map((ta) => (
              <div
                key={ta.email}
                className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-medium text-slate-900 dark:text-slate-100 truncate">
                    {ta.email}
                  </p>
                  <p className="text-[10px] font-mono text-slate-400 uppercase">
                    {ta.role === 'owner' ? 'Owner' : 'Team Admin'}
                  </p>
                </div>
                {isOwnerAdmin && ta.role !== 'owner' && (
                  <button
                    type="button"
                    aria-label={`Remove team admin ${ta.email}`}
                    onClick={() => void handleRemoveTeamAdmin(ta.email)}
                    className="p-1 text-slate-400 hover:text-red-500"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            ))}
          </div>

          {isOwnerAdmin ? (
            <form onSubmit={handleAddTeamAdmin} className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <input
                type="email"
                value={newAdminEmail}
                onChange={(e) => setNewAdminEmail(e.target.value)}
                placeholder="teammate@brivsai.com"
                aria-label="New team admin email"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
              />
              <button
                type="submit"
                disabled={!newAdminEmail.trim()}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium disabled:opacity-50"
              >
                <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Grant Team Admin</span>
              </button>
            </form>
          ) : (
            <p className="text-[11px] text-slate-400 flex items-center gap-1">
              <Plus className="w-3 h-3 opacity-0" aria-hidden="true" />
              Only the owner can edit this list.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
