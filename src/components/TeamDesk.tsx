import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Check,
  Cloud,
  Copy,
  Download,
  Lock,
  Plus,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { useWorkspace } from '../context/WorkspaceContext';
import {
  addTeamSeat,
  buildTeamBriefingMarkdown,
  createDefaultTeamData,
  removeTeamSeat,
  TEAM_MONTHLY_PRICE_USD,
  TEAM_MAX_SEATS,
  type TeamPlaybookSetup,
  type TeamSeatMember,
  type TeamWorkspaceData,
} from '../utils/teamDesk';

const TEAM_STORAGE_KEY = 'brivs_team_desk_v1';

interface TeamDeskProps {
  onOpenSymbol?: (symbol: string) => void;
}

export function TeamDesk({ onOpenSymbol }: TeamDeskProps) {
  const { user, plan, subscriptionStatus, isAdmin, setActiveView } = useWorkspace();
  const isOwnerPlan = isAdmin || (subscriptionStatus === 'active' && plan === 'Team');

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

  const [activeTeamId, setActiveTeamId] = useState<string | null>(null);
  const [isTeamOwner, setIsTeamOwner] = useState(false);
  const [syncState, setSyncState] = useState<'local' | 'connecting' | 'synced' | 'error'>('local');
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const hasSeededRef = useRef(false);

  const hasTeamAccess = isOwnerPlan || (Boolean(activeTeamId) && syncState === 'synced');

  // Add seat state
  const [seatEmail, setSeatEmail] = useState('');
  const [seatName, setSeatName] = useState('');
  const [seatRole, setSeatRole] = useState<'Analyst' | 'Trader'>('Trader');
  const [seatError, setSeatError] = useState<string | null>(null);
  const [isSavingSeat, setIsSavingSeat] = useState(false);

  // Add shared setup state
  const [sym, setSym] = useState('');
  const [bias, setBias] = useState<'Bullish' | 'Bearish' | 'Neutral'>('Bullish');
  const [timeframe, setTimeframe] = useState('1D');
  const [entryZone, setEntryZone] = useState('');
  const [target, setTarget] = useState('');
  const [invalidation, setInvalidation] = useState('');
  const [note, setNote] = useState('');
  const [isSavingSetup, setIsSavingSetup] = useState(false);
  const [copiedBrief, setCopiedBrief] = useState(false);

  // Persist local preview fallback when not cloud-synced
  useEffect(() => {
    if (activeTeamId) return;
    try {
      localStorage.setItem(TEAM_STORAGE_KEY, JSON.stringify(data));
    } catch {
      // Ignore quota errors
    }
  }, [data, activeTeamId]);

  // Discover owned or invited Firestore Team workspace when signed in
  useEffect(() => {
    if (!user?.uid || !user.email) {
      setActiveTeamId(null);
      setIsTeamOwner(false);
      setSyncState('local');
      setSyncMessage(null);
      return;
    }

    let cancelled = false;
    const emailLower = user.email.trim().toLowerCase();

    async function resolveTeam() {
      setSyncState('connecting');
      setSyncMessage(null);
      try {
        // 1. Check if the user owns a Team workspace
        const ownRef = doc(db, 'teams', user!.uid);
        const ownSnap = await getDoc(ownRef);
        if (cancelled) return;
        if (ownSnap.exists()) {
          setActiveTeamId(user!.uid);
          setIsTeamOwner(true);
          return;
        }

        // 2. Check if the user was invited as a teammate seat
        const invitedQuery = query(
          collection(db, 'teams'),
          where('memberEmails', 'array-contains', emailLower),
          limit(1)
        );
        const invitedSnap = await getDocs(invitedQuery);
        if (cancelled) return;
        if (!invitedSnap.empty) {
          const teamDoc = invitedSnap.docs[0];
          setActiveTeamId(teamDoc.id);
          setIsTeamOwner(teamDoc.data().ownerId === user!.uid || isAdmin);
          return;
        }

        // 3. Auto-provision a cloud Team workspace once for active Team/Admin owners
        if (isOwnerPlan && !hasSeededRef.current) {
          hasSeededRef.current = true;
          const defaults = createDefaultTeamData(emailLower, user!.displayName);
          const ownerSeat: TeamSeatMember = {
            email: emailLower,
            name: (user!.displayName || 'Desk Lead').trim().slice(0, 80) || 'Desk Lead',
            role: 'Owner',
            addedAt: new Date().toISOString().slice(0, 10),
          };
          await setDoc(ownRef, {
            ownerId: user!.uid,
            ownerEmail: emailLower,
            teamName: defaults.teamName.slice(0, 80),
            memberEmails: [emailLower],
            seats: [ownerSeat],
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          if (cancelled) return;
          setActiveTeamId(user!.uid);
          setIsTeamOwner(true);
          return;
        }

        // Lower-tier signed-in preview mode (no cloud team doc yet)
        setActiveTeamId(null);
        setIsTeamOwner(false);
        setSyncState('local');
      } catch (err) {
        if (cancelled) return;
        setSyncState('error');
        setSyncMessage('Cloud sync unavailable — showing local preview.');
        handleFirestoreError(err, OperationType.GET, `teams/${user!.uid}`);
      }
    }

    void resolveTeam();
    return () => {
      cancelled = true;
    };
  }, [user?.uid, user?.email, user?.displayName, isOwnerPlan, isAdmin]);

  // Live onSnapshot sync for active Team workspace & shared setups subcollection
  useEffect(() => {
    if (!activeTeamId) return;

    const teamRef = doc(db, 'teams', activeTeamId);
    const unsubTeam = onSnapshot(
      teamRef,
      (snap) => {
        if (!snap.exists()) {
          setActiveTeamId(null);
          setIsTeamOwner(false);
          setSyncState('local');
          return;
        }
        const raw = snap.data();
        const seats = Array.isArray(raw.seats) ? (raw.seats as TeamSeatMember[]) : [];
        const teamName = typeof raw.teamName === 'string' ? raw.teamName : 'BRIVS Trading Desk';
        setData((prev) => ({
          ...prev,
          teamName,
          seats,
        }));
        setSyncState('synced');
      },
      (err) => {
        setSyncState('error');
        setSyncMessage('Could not sync team roster.');
        handleFirestoreError(err, OperationType.GET, `teams/${activeTeamId}`);
      }
    );

    const setupsRef = query(
      collection(db, 'teams', activeTeamId, 'setups'),
      orderBy('createdAt', 'desc'),
      limit(40)
    );
    const unsubSetups = onSnapshot(
      setupsRef,
      (snap) => {
        const setups: TeamPlaybookSetup[] = snap.docs.map((d) => {
          const s = d.data();
          return {
            id: d.id,
            symbol: typeof s.symbol === 'string' ? s.symbol : '',
            bias:
              s.bias === 'Bullish' || s.bias === 'Bearish' || s.bias === 'Neutral'
                ? s.bias
                : 'Neutral',
            timeframe: typeof s.timeframe === 'string' ? s.timeframe : '1D',
            entryZone: typeof s.entryZone === 'string' ? s.entryZone : '',
            target: typeof s.target === 'string' ? s.target : '',
            invalidation: typeof s.invalidation === 'string' ? s.invalidation : '',
            note: typeof s.note === 'string' ? s.note : '',
            author: typeof s.author === 'string' ? s.author : 'Desk Member',
            updatedAt: typeof s.updatedDate === 'string' ? s.updatedDate : '',
          };
        });
        setData((prev) => ({ ...prev, setups }));
        setSyncState('synced');
      },
      (err) => {
        setSyncState('error');
        setSyncMessage('Could not sync shared playbook.');
        handleFirestoreError(err, OperationType.LIST, `teams/${activeTeamId}/setups`);
      }
    );

    return () => {
      unsubTeam();
      unsubSetups();
    };
  }, [activeTeamId]);

  const handleAddSeat = async (e: React.FormEvent) => {
    e.preventDefault();
    setSeatError(null);
    const res = addTeamSeat(data.seats, seatEmail, seatName, seatRole);
    if (!res.ok) {
      setSeatError(res.error);
      return;
    }

    if (activeTeamId && isTeamOwner) {
      setIsSavingSeat(true);
      try {
        const sanitizedSeats = res.seats.slice(0, TEAM_MAX_SEATS).map((s) => ({
          email: s.email.trim().toLowerCase().slice(0, 200),
          name: s.name.trim().slice(0, 80) || s.email.split('@')[0],
          role: s.role,
          addedAt: s.addedAt.slice(0, 20),
        }));
        const memberEmails = sanitizedSeats.map((s) => s.email);
        await updateDoc(doc(db, 'teams', activeTeamId), {
          seats: sanitizedSeats,
          memberEmails,
          updatedAt: serverTimestamp(),
        });
        setSeatEmail('');
        setSeatName('');
      } catch (err) {
        setSeatError('Could not save teammate seat to cloud.');
        handleFirestoreError(err, OperationType.UPDATE, `teams/${activeTeamId}`);
      } finally {
        setIsSavingSeat(false);
      }
      return;
    }

    setData((prev) => ({ ...prev, seats: res.seats }));
    setSeatEmail('');
    setSeatName('');
  };

  const handleRemoveSeat = async (email: string) => {
    const nextSeats = removeTeamSeat(data.seats, email);
    if (activeTeamId && isTeamOwner) {
      try {
        const sanitizedSeats = nextSeats.slice(0, TEAM_MAX_SEATS).map((s) => ({
          email: s.email.trim().toLowerCase().slice(0, 200),
          name: s.name.trim().slice(0, 80) || s.email.split('@')[0],
          role: s.role,
          addedAt: s.addedAt.slice(0, 20),
        }));
        await updateDoc(doc(db, 'teams', activeTeamId), {
          seats: sanitizedSeats,
          memberEmails: sanitizedSeats.map((s) => s.email),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        setSeatError('Could not remove teammate seat.');
        handleFirestoreError(err, OperationType.UPDATE, `teams/${activeTeamId}`);
      }
      return;
    }
    setData((prev) => ({ ...prev, seats: nextSeats }));
  };

  const handleAddSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanSym = sym.trim().toUpperCase().slice(0, 20);
    if (!cleanSym) return;
    const today = new Date().toISOString().slice(0, 10);
    const setupId = `ts-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const nextSetup: TeamPlaybookSetup = {
      id: setupId,
      symbol: cleanSym,
      bias,
      timeframe: timeframe.trim().slice(0, 16) || '1D',
      entryZone: entryZone.trim().slice(0, 140),
      target: target.trim().slice(0, 140),
      invalidation: invalidation.trim().slice(0, 140),
      note: note.trim().slice(0, 400),
      author: (user?.displayName || 'Desk Member').trim().slice(0, 80) || 'Desk Member',
      updatedAt: today,
    };

    if (activeTeamId && user?.uid) {
      setIsSavingSetup(true);
      try {
        await setDoc(doc(db, 'teams', activeTeamId, 'setups', setupId), {
          authorUid: user.uid,
          author: nextSetup.author,
          symbol: nextSetup.symbol,
          bias: nextSetup.bias,
          timeframe: nextSetup.timeframe,
          entryZone: nextSetup.entryZone,
          target: nextSetup.target,
          invalidation: nextSetup.invalidation,
          note: nextSetup.note,
          updatedDate: today,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setSym('');
        setEntryZone('');
        setTarget('');
        setInvalidation('');
        setNote('');
      } catch (err) {
        setSyncMessage('Could not post setup to shared board.');
        handleFirestoreError(err, OperationType.CREATE, `teams/${activeTeamId}/setups/${setupId}`);
      } finally {
        setIsSavingSetup(false);
      }
      return;
    }

    setData((prev) => ({ ...prev, setups: [nextSetup, ...prev.setups].slice(0, 40) }));
    setSym('');
    setEntryZone('');
    setTarget('');
    setInvalidation('');
    setNote('');
  };

  const handleDeleteSetup = async (setupId: string) => {
    if (activeTeamId) {
      try {
        await deleteDoc(doc(db, 'teams', activeTeamId, 'setups', setupId));
      } catch (err) {
        setSyncMessage('Only the author or desk owner can remove that setup.');
        handleFirestoreError(err, OperationType.DELETE, `teams/${activeTeamId}/setups/${setupId}`);
      }
      return;
    }
    setData((prev) => ({
      ...prev,
      setups: prev.setups.filter((item) => item.id !== setupId),
    }));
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
          <div className="flex flex-wrap items-center gap-2">
            <Users className="w-5 h-5 text-blue-600 dark:text-blue-400" aria-hidden="true" />
            <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
              Team Hub · Shared Desk Playbook
            </h2>
            {syncState === 'synced' && (
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                <Cloud className="w-3.5 h-3.5" aria-hidden="true" />
                Cloud synced
              </span>
            )}
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400 max-w-2xl">
            Included with Team (${TEAM_MONTHLY_PRICE_USD}/mo · $15/seat). Invite up to {TEAM_MAX_SEATS} Google accounts, share live trade setups with clear invalidations across devices, and export a daily desk briefing in one click.
          </p>
          {syncMessage && (
            <p className="text-[11px] text-amber-600 dark:text-amber-400">{syncMessage}</p>
          )}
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
                Preview Mode — Upgrade to Team ($75/mo)
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Unlock 5 cloud-synced seats ($15/seat), priority 6,000 messages &amp; 1,200 analyses/mo, and real-time shared desk playbooks on one simple monthly plan.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setActiveView('plans')}
            className="px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold whitespace-nowrap self-start sm:self-center"
          >
            View Team ($75/mo)
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Shared Team Playbook */}
        <section className="lg:col-span-8 space-y-4">
          <form
            onSubmit={(e) => void handleAddSetup(e)}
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
                disabled={!sym.trim() || isSavingSetup}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{isSavingSetup ? 'Posting…' : 'Add Setup'}</span>
              </button>
            </div>
          </form>

          <div className="space-y-3">
            {data.setups.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-800 p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                No shared setups posted yet. Add your first desk idea above to sync it with your team.
              </div>
            ) : (
              data.setups.map((s) => (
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
                        onClick={() => void handleDeleteSetup(s.id)}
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
              ))
            )}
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
                    {seat.role !== 'Owner' && (!activeTeamId || isTeamOwner) && (
                      <button
                        type="button"
                        aria-label={`Remove seat ${seat.email}`}
                        onClick={() => void handleRemoveSeat(seat.email)}
                        className="p-1 text-slate-400 hover:text-red-500"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {(!activeTeamId || isTeamOwner) && (
              <form
                onSubmit={(e) => void handleAddSeat(e)}
                className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800"
              >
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
                  disabled={data.seats.length >= TEAM_MAX_SEATS || isSavingSeat}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
                >
                  <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{isSavingSeat ? 'Saving…' : 'Add Seat'}</span>
                </button>
              </form>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
