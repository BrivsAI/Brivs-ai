import React, { useEffect, useState } from 'react';
import {
  ArrowUpRight,
  Check,
  Copy,
  Download,
  Lock,
  Plus,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import {
  addTeamSeat,
  buildTeamBriefingMarkdown,
  createDefaultTeamData,
  removeTeamSeat,
  TEAM_ANNUAL_PRICE_USD,
  TEAM_MAX_SEATS,
  type TeamPlaybookSetup,
  type TeamWorkspaceData,
} from '../utils/teamDesk';

const TEAM_STORAGE_KEY = 'brivs_team_desk_v1';

interface TeamDeskProps {
  onOpenSymbol?: (symbol: string) => void;
}

export function TeamDesk({ onOpenSymbol }: TeamDeskProps) {
  const { user, plan, subscriptionStatus, isAdmin, setActiveView } = useWorkspace();
  const hasTeamAccess =
    isAdmin || (subscriptionStatus === 'active' && plan === 'Team');

  const [data, setData] = useState<TeamWorkspaceData>(() => {
    try {
      const raw = localStorage.getItem(TEAM_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as TeamWorkspaceData;
        if (parsed && Array.isArray(parsed.seats) && Array.isArray(parsed.setups)) {
          return parsed;
        }
      }
    } catch {
      // Fall back to default starter desk
    }
    return createDefaultTeamData(user?.email, user?.displayName);
  });

  // Add seat state
  const [seatEmail, setSeatEmail] = useState('');
  const [seatName, setSeatName] = useState('');
  const [seatRole, setSeatRole] = useState<'Analyst' | 'Trader'>('Trader');
  const [seatError, setSeatError] = useState<string | null>(null);

  // Add shared setup state
  const [sym, setSym] = useState('');
  const [bias, setBias] = useState<'Bullish' | 'Bearish' | 'Neutral'>('Bullish');
  const [timeframe, setTimeframe] = useState('1D');
  const [entryZone, setEntryZone] = useState('');
  const [target, setTarget] = useState('');
  const [invalidation, setInvalidation] = useState('');
  const [note, setNote] = useState('');
  const [copiedBrief, setCopiedBrief] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(TEAM_STORAGE_KEY, JSON.stringify(data));
    } catch {
      // Ignore quota errors
    }
  }, [data]);

  const handleAddSeat = (e: React.FormEvent) => {
    e.preventDefault();
    setSeatError(null);
    const res = addTeamSeat(data.seats, seatEmail, seatName, seatRole);
    if (!res.ok) {
      setSeatError(res.error);
      return;
    }
    setData((prev) => ({ ...prev, seats: res.seats }));
    setSeatEmail('');
    setSeatName('');
  };

  const handleAddSetup = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanSym = sym.trim().toUpperCase().slice(0, 16);
    if (!cleanSym) return;
    const nextSetup: TeamPlaybookSetup = {
      id: `ts-${Date.now().toString(36)}`,
      symbol: cleanSym,
      bias,
      timeframe: timeframe.trim().slice(0, 12) || '1D',
      entryZone: entryZone.trim().slice(0, 120),
      target: target.trim().slice(0, 120),
      invalidation: invalidation.trim().slice(0, 120),
      note: note.trim().slice(0, 320),
      author: user?.displayName || 'Desk Member',
      updatedAt: new Date().toISOString().slice(0, 10),
    };
    setData((prev) => ({ ...prev, setups: [nextSetup, ...prev.setups].slice(0, 40) }));
    setSym('');
    setEntryZone('');
    setTarget('');
    setInvalidation('');
    setNote('');
  };

  const handleCopyBriefing = async () => {
    const md = buildTeamBriefingMarkdown(data);
    try {
      await navigator.clipboard.writeText(md);
      setCopiedBrief(true);
      setTimeout(() => setCopiedBrief(false), 2000);
    } catch {
      // Clipboard blocked
    }
  };

  const handleDownloadBriefing = () => {
    const md = buildTeamBriefingMarkdown(data);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `brivs-team-briefing-${new Date().toISOString().slice(0, 10)}.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Users className="w-5 h-5 text-blue-600 dark:text-blue-400" aria-hidden="true" />
            <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
              Team Hub · Shared Desk Playbook
            </h2>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400 max-w-2xl">
            Included with Team Annual (${TEAM_ANNUAL_PRICE_USD}/yr · ~$20.83/mo). Coordinate up to {TEAM_MAX_SEATS} seats, share trade setups with clear invalidations, and export a daily desk briefing in one click.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleCopyBriefing()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            {copiedBrief ? (
              <Check className="w-3.5 h-3.5 text-emerald-500" aria-hidden="true" />
            ) : (
              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>{copiedBrief ? 'Copied briefing' : 'Copy Briefing'}</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadBriefing}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Export .md</span>
          </button>
        </div>
      </div>

      {!hasTeamAccess && (
        <div className="rounded-xl border border-blue-200 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/30 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <Lock className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-0.5">
              <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Preview Mode — Upgrade to Team Annual ($250/yr)
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Unlock 5 team seats, priority 6,000 messages &amp; 1,200 analyses/mo, and full shared desk playbooks for one flat yearly price.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setActiveView('plans')}
            className="px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold whitespace-nowrap self-start sm:self-center"
          >
            View Team Annual ($250/yr)
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Shared Team Playbook */}
        <section className="lg:col-span-8 space-y-4">
          <form
            onSubmit={handleAddSetup}
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Post Shared Setup
              </h3>
              <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                {data.setups.length} active
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <input
                type="text"
                value={sym}
                onChange={(e) => setSym(e.target.value.toUpperCase())}
                placeholder="Ticker (e.g. QQQ)"
                aria-label="Setup ticker symbol"
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 font-mono"
              />
              <select
                value={bias}
                onChange={(e) => setBias(e.target.value as 'Bullish' | 'Bearish' | 'Neutral')}
                aria-label="Setup bias"
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
              >
                <option value="Bullish">Bullish</option>
                <option value="Bearish">Bearish</option>
                <option value="Neutral">Neutral</option>
              </select>
              <input
                type="text"
                value={timeframe}
                onChange={(e) => setTimeframe(e.target.value)}
                placeholder="Timeframe (1D, 4H)"
                aria-label="Setup timeframe"
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 font-mono"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <input
                type="text"
                value={entryZone}
                onChange={(e) => setEntryZone(e.target.value)}
                placeholder="Entry trigger / zone"
                aria-label="Entry trigger"
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
              />
              <input
                type="text"
                value={target}
                onChange={(e) => setTarget(e.target.value)}
                placeholder="Target level"
                aria-label="Target level"
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
              />
              <input
                type="text"
                value={invalidation}
                onChange={(e) => setInvalidation(e.target.value)}
                placeholder="Invalidation / stop"
                aria-label="Invalidation level"
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
              />
            </div>
            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Desk execution note (optional)…"
                aria-label="Desk execution note"
                className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
              />
              <button
                type="submit"
                disabled={!sym.trim()}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Add Setup</span>
              </button>
            </div>
          </form>

          <div className="space-y-3">
            {data.setups.map((s) => (
              <article
                key={s.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="text-sm font-bold font-mono text-slate-900 dark:text-slate-100">
                      {s.symbol}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-md text-[11px] font-medium ${
                        s.bias === 'Bullish'
                          ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                          : s.bias === 'Bearish'
                          ? 'bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {s.bias}
                    </span>
                    <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                      {s.timeframe}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    {onOpenSymbol && (
                      <button
                        type="button"
                        onClick={() => onOpenSymbol(s.symbol)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
                      >
                        <span>Open Chart</span>
                        <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label={`Remove ${s.symbol} setup`}
                      onClick={() =>
                        setData((prev) => ({
                          ...prev,
                          setups: prev.setups.filter((item) => item.id !== s.id),
                        }))
                      }
                      className="p-1 text-slate-400 hover:text-red-500"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                  <div>
                    <span className="text-slate-500 dark:text-slate-400">Entry: </span>
                    <span className="text-slate-800 dark:text-slate-200">{s.entryZone || '—'}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 dark:text-slate-400">Target: </span>
                    <span className="text-slate-800 dark:text-slate-200">{s.target || '—'}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 dark:text-slate-400">Invalidation: </span>
                    <span className="text-slate-800 dark:text-slate-200">{s.invalidation || '—'}</span>
                  </div>
                </div>
                {s.note && (
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    {s.note}
                  </p>
                )}
                <p className="text-[11px] font-mono text-slate-400">
                  Posted by {s.author} · {s.updatedAt}
                </p>
              </article>
            ))}
          </div>
        </section>

        {/* Team Seats Roster */}
        <section className="lg:col-span-4 space-y-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-4">
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Team Seats
                </h3>
                <span className="text-xs font-mono tabular-nums text-blue-600 dark:text-blue-400 font-semibold">
                  {data.seats.length} / {TEAM_MAX_SEATS}
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-blue-600 rounded-full transition-all"
                  style={{ width: `${Math.min(100, (data.seats.length / TEAM_MAX_SEATS) * 100)}%` }}
                />
              </div>
            </div>

            <div className="space-y-2">
              {data.seats.map((seat) => (
                <div
                  key={seat.email}
                  className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950 px-3 py-2"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                      {seat.name}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {seat.email}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                      {seat.role}
                    </span>
                    {seat.role !== 'Owner' && (
                      <button
                        type="button"
                        aria-label={`Remove seat ${seat.email}`}
                        onClick={() =>
                          setData((prev) => ({
                            ...prev,
                            seats: removeTeamSeat(prev.seats, seat.email),
                          }))
                        }
                        className="p-1 text-slate-400 hover:text-red-500"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <form onSubmit={handleAddSeat} className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Add teammate seat
              </p>
              <input
                type="email"
                value={seatEmail}
                onChange={(e) => setSeatEmail(e.target.value)}
                placeholder="teammate@company.com"
                aria-label="Teammate email"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100"
              />
              <div className="flex gap-2">
                <input
                  type="text"
                  value={seatName}
                  onChange={(e) => setSeatName(e.target.value)}
                  placeholder="Name"
                  aria-label="Teammate name"
                  className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                />
                <select
                  value={seatRole}
                  onChange={(e) => setSeatRole(e.target.value as 'Analyst' | 'Trader')}
                  aria-label="Teammate role"
                  className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                >
                  <option value="Trader">Trader</option>
                  <option value="Analyst">Analyst</option>
                </select>
              </div>
              {seatError && <p className="text-[11px] text-red-600 dark:text-red-400">{seatError}</p>}
              <button
                type="submit"
                disabled={data.seats.length >= TEAM_MAX_SEATS}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
              >
                <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Add Seat</span>
              </button>
            </form>
          </div>
        </section>
      </div>
    </div>
  );
}
