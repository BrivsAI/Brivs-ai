import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckSquare,
  Copy,
  FilePlus,
  FileText,
  Loader2,
  Mail,
  Pin,
  Plus,
  Search,
  Sparkles,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { authFetch } from '../utils/apiClient';
import { calculateJournalStats } from '../utils/tradingEngine';
import { MarkdownContent } from './MarkdownContent';

type HubTab = 'notes' | 'email' | 'clients' | 'brief';
type NoteCategory = 'Idea' | 'Meeting' | 'Brand' | 'Trading' | 'Client';
type ClientStage = 'Lead' | 'Proposal' | 'Active' | 'Won';

interface NoteItem {
  id: string;
  title: string;
  category: NoteCategory;
  pinned: boolean;
  content: string;
  updatedAtLabel: string;
}

interface EmailDraftItem {
  id: string;
  recipientName: string;
  recipientEmail: string;
  recipientContext: string;
  goal: string;
  tone: string;
  subject: string;
  body: string;
  updatedAtLabel: string;
}

interface ClientItem {
  id: string;
  name: string;
  company: string;
  email: string;
  stage: ClientStage;
  valueUsd: number;
  nextFollowUp: string;
  notes: string;
}

interface OpsHubSnapshot {
  notes: NoteItem[];
  drafts: EmailDraftItem[];
  clients: ClientItem[];
}

const OPS_STORAGE_KEY = 'brivs_ops_hub_v1';

const DEFAULT_HUB_DATA: OpsHubSnapshot = {
  notes: [
    {
      id: 'note-launch',
      title: 'Q4 Storefront & Membership Notes',
      category: 'Brand',
      pinned: true,
      content:
        'Focus on simple onboarding for everyday friends and first-time AI users.\n\nKey highlights:\n- Showcase Image Studio PNG/SVG exports alongside Ask Anything.\n- Invite 5 creators to test Email Studio & Notes workflows.\n- Keep checkout and access code redemption smooth.',
      updatedAtLabel: 'Starter note',
    },
    {
      id: 'note-trading-rules',
      title: 'Pre-Session Trading Checklist',
      category: 'Trading',
      pinned: false,
      content:
        '1. Check higher-timeframe trend (20/50 SMA) before looking at 15m entries.\n2. Always define invalidation first and cap risk at 1% in Position & Risk.\n3. Never enter right before major macro releases without sizing down.',
      updatedAtLabel: 'Starter note',
    },
  ],
  drafts: [
    {
      id: 'draft-welcome',
      recipientName: 'Alex Rivera',
      recipientEmail: 'alex@example.com',
      recipientContext: 'Apparel store founder testing AI product descriptions and branding',
      goal: 'Follow up after sharing the BRIVS AI workspace demo and offer to build their first launch checklist',
      tone: 'Warm & Direct',
      subject: 'Quick follow-up + your brand launch checklist',
      body: 'Hi Alex,\n\nGreat connecting earlier. I put together a clean brand launch outline and a few starter visuals inside BRIVS AI so you can review everything in one spot.\n\nLet me know if you want to walk through the first 3 pieces together this week.\n\nBest,\nBrivs',
      updatedAtLabel: 'Starter draft',
    },
  ],
  clients: [
    {
      id: 'client-1',
      name: 'Alex Rivera',
      company: 'Northside Essentials',
      email: 'alex@example.com',
      stage: 'Proposal',
      valueUsd: 1200,
      nextFollowUp: '2026-12-18',
      notes: 'Interested in custom brand graphics and launch email sequence.',
    },
    {
      id: 'client-2',
      name: 'Jordan Lee',
      company: 'Apex Swing Group',
      email: 'jordan@example.com',
      stage: 'Active',
      valueUsd: 590,
      nextFollowUp: '2026-12-20',
      notes: 'Testing backtesting tools and weekly journal reviews.',
    },
  ],
};

function loadOpsSnapshot(): OpsHubSnapshot {
  try {
    const raw = localStorage.getItem(OPS_STORAGE_KEY);
    if (!raw) return DEFAULT_HUB_DATA;
    const parsed = JSON.parse(raw) as Partial<OpsHubSnapshot>;
    return {
      notes: Array.isArray(parsed.notes) && parsed.notes.length > 0 ? parsed.notes : DEFAULT_HUB_DATA.notes,
      drafts: Array.isArray(parsed.drafts) ? parsed.drafts : DEFAULT_HUB_DATA.drafts,
      clients: Array.isArray(parsed.clients) ? parsed.clients : DEFAULT_HUB_DATA.clients,
    };
  } catch {
    return DEFAULT_HUB_DATA;
  }
}

export function OpsWorkspace() {
  const {
    workflows,
    trades,
    saveWorkflow,
    saveArtifact,
    setActiveView,
    incrementUsage,
    personalProfile,
  } = useWorkspace();

  const initial = useMemo(() => loadOpsSnapshot(), []);

  const [tab, setTab] = useState<HubTab>('notes');
  const [notes, setNotes] = useState<NoteItem[]>(initial.notes);
  const [drafts, setDrafts] = useState<EmailDraftItem[]>(initial.drafts);
  const [clients, setClients] = useState<ClientItem[]>(initial.clients);

  // Notes state
  const [activeNoteId, setActiveNoteId] = useState<string>(initial.notes[0]?.id || '');
  const [noteQuery, setNoteQuery] = useState('');
  const [assistLoading, setAssistLoading] = useState<string | null>(null);
  const [assistOutput, setAssistOutput] = useState<{ result: string; steps: string[] } | null>(null);
  const [noteSavedCloud, setNoteSavedCloud] = useState(false);

  // Email Studio state
  const [activeDraftId, setActiveDraftId] = useState<string>(initial.drafts[0]?.id || '');
  const [recipientName, setRecipientName] = useState(initial.drafts[0]?.recipientName || '');
  const [recipientEmail, setRecipientEmail] = useState(initial.drafts[0]?.recipientEmail || '');
  const [recipientContext, setRecipientContext] = useState(initial.drafts[0]?.recipientContext || '');
  const [emailGoal, setEmailGoal] = useState(initial.drafts[0]?.goal || '');
  const [emailTone, setEmailTone] = useState(initial.drafts[0]?.tone || 'Warm & Direct');
  const [emailSubject, setEmailSubject] = useState(initial.drafts[0]?.subject || '');
  const [emailBody, setEmailBody] = useState(initial.drafts[0]?.body || '');
  const [altSubjects, setAltSubjects] = useState<string[]>([]);
  const [followUpTip, setFollowUpTip] = useState('');
  const [emailLoading, setEmailLoading] = useState<string | null>(null);
  const [copiedEmail, setCopiedEmail] = useState(false);

  // Clients state
  const [clientFilter, setClientFilter] = useState<'All' | ClientStage>('All');
  const [clientQuery, setClientQuery] = useState('');
  const [newClientName, setNewClientName] = useState('');
  const [newClientCompany, setNewClientCompany] = useState('');
  const [newClientEmail, setNewClientEmail] = useState('');
  const [newClientStage, setNewClientStage] = useState<ClientStage>('Lead');
  const [newClientValue, setNewClientValue] = useState('500');
  const [newClientFollowUp, setNewClientFollowUp] = useState('');
  const [newClientNotes, setNewClientNotes] = useState('');
  const [proposalLoadingId, setProposalLoadingId] = useState<string | null>(null);

  // Daily Brief state
  const [briefLoading, setBriefLoading] = useState(false);
  const [briefData, setBriefData] = useState<{
    headline: string;
    briefMarkdown: string;
    topPriorities: string[];
  } | null>(null);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(OPS_STORAGE_KEY, JSON.stringify({ notes, drafts, clients }));
    } catch {
      // Ignore storage quota limits
    }
  }, [notes, drafts, clients]);

  const activeNote = notes.find((n) => n.id === activeNoteId) ?? notes[0] ?? null;

  const filteredNotes = useMemo(() => {
    const q = noteQuery.trim().toLowerCase();
    const list = q
      ? notes.filter(
          (n) =>
            n.title.toLowerCase().includes(q) ||
            n.content.toLowerCase().includes(q) ||
            n.category.toLowerCase().includes(q)
        )
      : notes;
    return [...list].sort((a, b) => Number(b.pinned) - Number(a.pinned));
  }, [noteQuery, notes]);

  const createNewNote = () => {
    const next: NoteItem = {
      id: `note_${Date.now()}`,
      title: 'Untitled Note',
      category: 'Idea',
      pinned: false,
      content: '',
      updatedAtLabel: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };
    setNotes((prev) => [next, ...prev]);
    setActiveNoteId(next.id);
    setAssistOutput(null);
    setNoteSavedCloud(false);
  };

  const updateActiveNote = (patch: Partial<NoteItem>) => {
    if (!activeNote) return;
    const nowLabel = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    setNotes((prev) =>
      prev.map((n) => (n.id === activeNote.id ? { ...n, ...patch, updatedAtLabel: nowLabel } : n))
    );
    setNoteSavedCloud(false);
  };

  const deleteNote = (id: string) => {
    setNotes((prev) => {
      const next = prev.filter((n) => n.id !== id);
      if (activeNoteId === id) {
        setActiveNoteId(next[0]?.id || '');
      }
      return next;
    });
  };

  const runNoteSpecialist = async (role: 'summarizer' | 'actions' | 'editor' | 'critic') => {
    if (!activeNote || !activeNote.content.trim()) {
      setErrorMsg('Write some notes first before asking an AI specialist.');
      return;
    }
    setErrorMsg(null);
    setAssistLoading(role);
    try {
      const res = await authFetch('/api/ai/workspace-assist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          role,
          title: activeNote.title,
          content: activeNote.content,
          personalization: personalProfile,
        }),
      });
      const data = (await res.json()) as { result?: string; steps?: string[]; error?: string };
      if (!res.ok) throw new Error(data.error || 'Could not process note.');
      setAssistOutput({
        result: data.result || '',
        steps: Array.isArray(data.steps) ? data.steps : [],
      });
      await incrementUsage('analysis');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to run AI specialist.');
    } finally {
      setAssistLoading(null);
    }
  };

  const handleSaveNoteToCloud = async () => {
    if (!activeNote || !activeNote.content.trim()) return;
    await saveArtifact({
      kind: 'brand-project',
      title: activeNote.title || 'Workspace Note',
      summary: `${activeNote.category} note`,
      content: `# ${activeNote.title}\n\n${activeNote.content}`,
    });
    setNoteSavedCloud(true);
  };

  const handleNoteStepsToWorkflow = async (steps: string[], title: string) => {
    if (steps.length === 0) return;
    await saveWorkflow({
      id: `wf_${Date.now()}`,
      title: title || 'Note Action Plan',
      goal: `Converted from note: ${title}`,
      category: 'Operations',
      steps: steps.slice(0, 12).map((s, idx) => ({
        id: `nstep_${idx}_${Date.now()}`,
        title: s,
        done: false,
      })),
    });
    setActiveView('workflows');
  };

  // Email Studio helpers
  const loadDraftIntoComposer = (draft: EmailDraftItem) => {
    setActiveDraftId(draft.id);
    setRecipientName(draft.recipientName);
    setRecipientEmail(draft.recipientEmail);
    setRecipientContext(draft.recipientContext);
    setEmailGoal(draft.goal);
    setEmailTone(draft.tone);
    setEmailSubject(draft.subject);
    setEmailBody(draft.body);
    setAltSubjects([]);
    setFollowUpTip('');
    setErrorMsg(null);
  };

  const startBlankDraft = () => {
    setActiveDraftId('');
    setRecipientName('');
    setRecipientEmail('');
    setRecipientContext('');
    setEmailGoal('');
    setEmailTone('Warm & Direct');
    setEmailSubject('');
    setEmailBody('');
    setAltSubjects([]);
    setFollowUpTip('');
    setErrorMsg(null);
  };

  const handleDraftEmail = async (mode: 'draft' | 'shorter' | 'warmer' | 'followup') => {
    if (!emailGoal.trim() && !emailBody.trim()) {
      setErrorMsg('Enter what this email should achieve (or paste a draft to refine).');
      return;
    }
    setErrorMsg(null);
    setEmailLoading(mode);
    try {
      const res = await authFetch('/api/ai/draft-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode,
          recipientName,
          recipientContext,
          goal: emailGoal,
          tone: emailTone,
          currentSubject: emailSubject,
          currentBody: emailBody,
          personalization: personalProfile,
        }),
      });
      const data = (await res.json()) as {
        subject?: string;
        altSubjects?: string[];
        body?: string;
        followUpTip?: string;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'Could not draft email.');
      if (data.subject) setEmailSubject(data.subject);
      if (data.body) setEmailBody(data.body);
      setAltSubjects(Array.isArray(data.altSubjects) ? data.altSubjects : []);
      setFollowUpTip(data.followUpTip || '');
      await incrementUsage('analysis');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to draft email.');
    } finally {
      setEmailLoading(null);
    }
  };

  const saveEmailDraft = () => {
    const id = activeDraftId || `draft_${Date.now()}`;
    const item: EmailDraftItem = {
      id,
      recipientName: recipientName.trim() || 'Contact',
      recipientEmail: recipientEmail.trim(),
      recipientContext: recipientContext.trim(),
      goal: emailGoal.trim(),
      tone: emailTone,
      subject: emailSubject.trim() || 'Untitled Draft',
      body: emailBody,
      updatedAtLabel: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };
    setDrafts((prev) => [item, ...prev.filter((d) => d.id !== id)]);
    setActiveDraftId(id);
  };

  const handleCopyEmail = async () => {
    const text = `Subject: ${emailSubject}\n\n${emailBody}`;
    await navigator.clipboard.writeText(text).catch(() => {});
    setCopiedEmail(true);
    setTimeout(() => setCopiedEmail(false), 2000);
  };

  const mailtoHref = `mailto:${encodeURIComponent(recipientEmail.trim())}?subject=${encodeURIComponent(
    emailSubject
  )}&body=${encodeURIComponent(emailBody)}`;

  // Clients helpers
  const filteredClients = useMemo(() => {
    const q = clientQuery.trim().toLowerCase();
    return clients.filter((c) => {
      if (clientFilter !== 'All' && c.stage !== clientFilter) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.company.toLowerCase().includes(q) ||
        c.notes.toLowerCase().includes(q)
      );
    });
  }, [clientFilter, clientQuery, clients]);

  const pipelineStats = useMemo(() => {
    const activeVal = clients
      .filter((c) => c.stage === 'Proposal' || c.stage === 'Active')
      .reduce((sum, c) => sum + c.valueUsd, 0);
    const wonVal = clients
      .filter((c) => c.stage === 'Won')
      .reduce((sum, c) => sum + c.valueUsd, 0);
    return {
      total: clients.length,
      openCount: clients.filter((c) => c.stage === 'Lead' || c.stage === 'Proposal').length,
      activeVal,
      wonVal,
    };
  }, [clients]);

  const handleAddClient = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newClientName.trim()) {
      setErrorMsg('Enter a client or lead name.');
      return;
    }
    setErrorMsg(null);
    const next: ClientItem = {
      id: `client_${Date.now()}`,
      name: newClientName.trim(),
      company: newClientCompany.trim() || 'Independent',
      email: newClientEmail.trim(),
      stage: newClientStage,
      valueUsd: Math.max(0, Number.parseFloat(newClientValue) || 0),
      nextFollowUp: newClientFollowUp || new Date().toISOString().slice(0, 10),
      notes: newClientNotes.trim(),
    };
    setClients((prev) => [next, ...prev]);
    setNewClientName('');
    setNewClientCompany('');
    setNewClientEmail('');
    setNewClientNotes('');
  };

  const emailClient = (client: ClientItem) => {
    setActiveDraftId('');
    setRecipientName(client.name);
    setRecipientEmail(client.email);
    setRecipientContext(`${client.company} · Stage: ${client.stage} · ${client.notes}`);
    setEmailGoal(`Write a ${client.stage.toLowerCase()} check-in / follow-up for ${client.name} at ${client.company}`);
    setEmailSubject('');
    setEmailBody('');
    setTab('email');
  };

  const generateClientProposal = async (client: ClientItem) => {
    setErrorMsg(null);
    setProposalLoadingId(client.id);
    try {
      const promptBody = `Draft a crisp, client-ready Scope of Work & Project Proposal for:\n- Client: ${client.name} (${client.company})\n- Stage: ${client.stage}\n- Estimated Budget: $${client.valueUsd.toLocaleString()}\n- Context & Goals: ${client.notes || 'General AI & brand launch deliverables'}\n\nInclude sections: Objective, Deliverables, 2-Week Timeline, Investment Summary ($${client.valueUsd.toLocaleString()}), and Next Step.`;
      const res = await authFetch('/api/ai/workspace-assist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          role: 'editor',
          title: `Proposal · ${client.company}`,
          content: promptBody,
          personalization: personalProfile,
        }),
      });
      const data = (await res.json()) as { result?: string; error?: string };
      if (!res.ok) throw new Error(data.error || 'Could not draft client proposal.');
      const nextNote: NoteItem = {
        id: `note_prop_${Date.now()}`,
        title: `Proposal · ${client.company} ($${client.valueUsd.toLocaleString()})`,
        category: 'Client',
        pinned: true,
        content: data.result || promptBody,
        updatedAtLabel: 'Just now',
      };
      setNotes((prev) => [nextNote, ...prev]);
      setActiveNoteId(nextNote.id);
      setAssistOutput(null);
      setTab('notes');
      await incrementUsage('analysis');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to generate client proposal.');
    } finally {
      setProposalLoadingId(null);
    }
  };

  // Daily Brief helper
  const journalStats = useMemo(() => calculateJournalStats(trades), [trades]);

  const handleGenerateBrief = async () => {
    setErrorMsg(null);
    setBriefLoading(true);
    try {
      const res = await authFetch('/api/ai/daily-brief', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          notes: notes.slice(0, 10).map((n) => ({
            title: n.title,
            category: n.category,
            snippet: n.content.slice(0, 220),
          })),
          workflows: workflows.slice(0, 8).map((w) => ({
            title: w.title,
            pendingSteps: w.steps.filter((s) => !s.done).map((s) => s.title),
          })),
          clients: clients.slice(0, 12).map((c) => ({
            name: `${c.name} (${c.company})`,
            stage: c.stage,
            nextFollowUp: c.nextFollowUp,
          })),
          journalSummary: {
            totalTrades: journalStats.totalTrades,
            winRatePct: journalStats.winRatePct,
            totalPnl: journalStats.totalPnl,
          },
          personalization: personalProfile,
        }),
      });
      const data = (await res.json()) as {
        headline?: string;
        briefMarkdown?: string;
        topPriorities?: string[];
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'Could not generate daily brief.');
      setBriefData({
        headline: data.headline || 'Executive Daily Brief',
        briefMarkdown: data.briefMarkdown || '',
        topPriorities: Array.isArray(data.topPriorities) ? data.topPriorities : [],
      });
      await incrementUsage('analysis');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to generate daily brief.');
    } finally {
      setBriefLoading(false);
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-6 py-8 space-y-6">
      {/* Header + 4-Tab Bar */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="space-y-1.5">
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
            Notes, Email & Operations Hub
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Capture notes with AI specialist roles, compose client emails, manage leads, and run executive daily briefs.
          </p>
        </div>

        <div className="inline-flex p-1 rounded-lg bg-slate-100 dark:bg-slate-800 overflow-x-auto shrink-0">
          {(
            [
              { id: 'notes', label: 'Notes & AI' },
              { id: 'email', label: 'Email Studio' },
              { id: 'clients', label: 'Clients' },
              { id: 'brief', label: 'Daily Brief' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setTab(item.id);
                setErrorMsg(null);
              }}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                tab === item.id
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="rounded-xl border border-red-300 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-sm text-red-700 dark:text-red-300"
        >
          {errorMsg}
        </div>
      )}

      {/* TAB 1: NOTES & AI SPECIALISTS */}
      {tab === 'notes' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <aside className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                <input
                  type="text"
                  value={noteQuery}
                  onChange={(e) => setNoteQuery(e.target.value)}
                  placeholder="Search notes..."
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pl-8 pr-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <button
                type="button"
                onClick={createNewNote}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-medium hover:bg-blue-700 whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>New</span>
              </button>
            </div>

            <ul className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[520px] overflow-y-auto">
              {filteredNotes.map((n) => {
                const selected = activeNote?.id === n.id;
                return (
                  <li key={n.id} className="py-2 flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setActiveNoteId(n.id);
                        setAssistOutput(null);
                      }}
                      className={`flex-1 text-left rounded-lg px-2.5 py-2 transition-colors min-w-0 ${
                        selected ? 'bg-blue-50 dark:bg-blue-950/40' : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                      }`}
                    >
                      <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                        {n.pinned ? '★ ' : ''}
                        {n.title || 'Untitled Note'}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {n.category} · {n.updatedAtLabel}
                      </p>
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete note ${n.title}`}
                      onClick={() => deleteNote(n.id)}
                      className="p-1.5 text-slate-400 hover:text-red-600 shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </li>
                );
              })}
            </ul>
          </aside>

          <div className="lg:col-span-8 space-y-6">
            {activeNote ? (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
                  <input
                    type="text"
                    value={activeNote.title}
                    onChange={(e) => updateActiveNote({ title: e.target.value })}
                    placeholder="Note title"
                    className="flex-1 min-w-[200px] bg-transparent text-lg font-bold text-slate-900 dark:text-slate-100 focus:outline-none"
                  />
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <select
                      value={activeNote.category}
                      onChange={(e) => updateActiveNote({ category: e.target.value as NoteCategory })}
                      className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-200"
                    >
                      {(['Idea', 'Meeting', 'Brand', 'Trading', 'Client'] as const).map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => updateActiveNote({ pinned: !activeNote.pinned })}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-medium whitespace-nowrap ${
                        activeNote.pinned
                          ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      <Pin className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{activeNote.pinned ? 'Pinned' : 'Pin'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleSaveNoteToCloud()}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                    >
                      {noteSavedCloud && <Check className="w-3.5 h-3.5 text-green-600" aria-hidden="true" />}
                      <span>{noteSavedCloud ? 'Saved to Cloud' : 'Save to Cloud'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEmailGoal(`Turn this note ("${activeNote.title}") into a clear client update email:\n${activeNote.content.slice(0, 600)}`);
                        setTab('email');
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                    >
                      <Mail className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Turn into Email</span>
                    </button>
                  </div>
                </div>

                <textarea
                  rows={10}
                  value={activeNote.content}
                  onChange={(e) => updateActiveNote({ content: e.target.value })}
                  placeholder="Write meeting notes, business ideas, SOPs, or trading reminders..."
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-3.5 text-sm text-slate-900 dark:text-slate-100 leading-relaxed focus:outline-none focus:ring-2 focus:ring-blue-600"
                />

                {/* Foundable-inspired AI Colleague Specialist Bar */}
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                  <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Run AI Specialist on this note:
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {(
                      [
                        { id: 'summarizer', label: 'Summarize' },
                        { id: 'actions', label: 'Extract Actions' },
                        { id: 'editor', label: 'Polish Prose' },
                        { id: 'critic', label: 'Critique Risks' },
                      ] as const
                    ).map((role) => (
                      <button
                        key={role.id}
                        type="button"
                        disabled={Boolean(assistLoading)}
                        onClick={() => void runNoteSpecialist(role.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap"
                      >
                        {assistLoading === role.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <Sparkles className="w-3.5 h-3.5 text-blue-600" aria-hidden="true" />
                        )}
                        <span>{role.label}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center space-y-3">
                <p className="text-sm font-medium text-slate-700 dark:text-slate-300">No note selected</p>
                <button
                  type="button"
                  onClick={createNewNote}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-medium hover:bg-blue-700"
                >
                  <FilePlus className="w-4 h-4" aria-hidden="true" />
                  <span>Create First Note</span>
                </button>
              </div>
            )}

            {assistOutput && activeNote && (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    AI Specialist Output
                  </h3>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        updateActiveNote({
                          content: `${activeNote.content.trim()}\n\n---\n${assistOutput.result}`,
                        })
                      }
                      className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                    >
                      Append to Note
                    </button>
                    {assistOutput.steps.length > 0 && (
                      <button
                        type="button"
                        onClick={() => void handleNoteStepsToWorkflow(assistOutput.steps, activeNote.title)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium hover:opacity-90 whitespace-nowrap"
                      >
                        <CheckSquare className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Send Actions to Workflows</span>
                      </button>
                    )}
                  </div>
                </div>
                <MarkdownContent content={assistOutput.result} />
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: AI EMAIL STUDIO */}
      {tab === 'email' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <aside className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Saved Drafts
              </h2>
              <button
                type="button"
                onClick={startBlankDraft}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-medium hover:bg-blue-700 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>New Draft</span>
              </button>
            </div>
            {drafts.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-4">
                Drafts you save appear here.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {drafts.map((d) => (
                  <li key={d.id} className="py-2 flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => loadDraftIntoComposer(d)}
                      className={`flex-1 text-left rounded-lg px-2.5 py-2 min-w-0 ${
                        activeDraftId === d.id
                          ? 'bg-blue-50 dark:bg-blue-950/40'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                      }`}
                    >
                      <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                        {d.subject}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {d.recipientName} · {d.updatedAtLabel}
                      </p>
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete draft ${d.subject}`}
                      onClick={() => setDrafts((prev) => prev.filter((item) => item.id !== d.id))}
                      className="p-1.5 text-slate-400 hover:text-red-600 shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </aside>

          <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <label htmlFor="email-to-name" className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                  Recipient Name
                </label>
                <input
                  id="email-to-name"
                  type="text"
                  value={recipientName}
                  onChange={(e) => setRecipientName(e.target.value)}
                  placeholder="Alex Rivera"
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="email-to-addr" className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                  Recipient Email (optional)
                </label>
                <input
                  id="email-to-addr"
                  type="email"
                  value={recipientEmail}
                  onChange={(e) => setRecipientEmail(e.target.value)}
                  placeholder="client@company.com"
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="email-tone" className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                  Tone
                </label>
                <select
                  id="email-tone"
                  value={emailTone}
                  onChange={(e) => setEmailTone(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                >
                  <option value="Warm & Direct">Warm & Direct</option>
                  <option value="Executive Concise">Executive Concise</option>
                  <option value="Friendly Founder">Friendly Founder</option>
                  <option value="Formal">Formal</option>
                </select>
              </div>
            </div>

            <div className="space-y-1">
              <label htmlFor="email-goal" className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                What should this email accomplish?
              </label>
              <textarea
                id="email-goal"
                rows={2}
                value={emailGoal}
                onChange={(e) => setEmailGoal(e.target.value)}
                placeholder="e.g. Pitch our new storefront bundle to a boutique partner and suggest a 15-min call Thursday"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={Boolean(emailLoading)}
                onClick={() => void handleDraftEmail('draft')}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-medium hover:bg-blue-700 disabled:opacity-60 whitespace-nowrap"
              >
                {emailLoading === 'draft' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>Draft Email with AI</span>
              </button>
              <button
                type="button"
                disabled={Boolean(emailLoading)}
                onClick={() => void handleDraftEmail('shorter')}
                className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                {emailLoading === 'shorter' ? 'Rewriting...' : 'Make Shorter'}
              </button>
              <button
                type="button"
                disabled={Boolean(emailLoading)}
                onClick={() => void handleDraftEmail('warmer')}
                className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                {emailLoading === 'warmer' ? 'Rewriting...' : 'Make Warmer'}
              </button>
              <button
                type="button"
                disabled={Boolean(emailLoading)}
                onClick={() => void handleDraftEmail('followup')}
                className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                {emailLoading === 'followup' ? 'Writing...' : 'Write Follow-Up'}
              </button>
            </div>

            {altSubjects.length > 0 && (
              <div className="space-y-1.5">
                <span className="block text-xs text-slate-500 dark:text-slate-400">
                  Alternative subject lines (click to apply):
                </span>
                <div className="flex flex-wrap gap-2">
                  {altSubjects.map((sub) => (
                    <button
                      key={sub}
                      type="button"
                      onClick={() => setEmailSubject(sub)}
                      className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-300 hover:border-blue-600"
                    >
                      {sub}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
              <label htmlFor="email-subject" className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                Subject
              </label>
              <input
                id="email-subject"
                type="text"
                value={emailSubject}
                onChange={(e) => setEmailSubject(e.target.value)}
                placeholder="Email subject line"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm font-medium text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="email-body" className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                Message Body
              </label>
              <textarea
                id="email-body"
                rows={9}
                value={emailBody}
                onChange={(e) => setEmailBody(e.target.value)}
                placeholder="Your drafted email appears here..."
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-3.5 text-sm text-slate-900 dark:text-slate-100 leading-relaxed"
              />
            </div>

            {followUpTip && (
              <p className="text-xs text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2">
                Follow-up tip: {followUpTip}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={saveEmailDraft}
                  className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  Save Draft
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopyEmail()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  {copiedEmail ? (
                    <Check className="w-3.5 h-3.5 text-green-600" aria-hidden="true" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  <span>{copiedEmail ? 'Copied' : 'Copy Email'}</span>
                </button>
              </div>
              <a
                href={mailtoHref}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium hover:opacity-90 whitespace-nowrap"
              >
                <Mail className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Open in Mail App</span>
              </a>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: CLIENTS & PIPELINE */}
      {tab === 'clients' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              { label: 'Total Contacts', value: String(pipelineStats.total) },
              { label: 'Leads & Proposals', value: String(pipelineStats.openCount) },
              { label: 'Active Pipeline', value: `$${pipelineStats.activeVal.toLocaleString()}` },
              { label: 'Closed Won', value: `$${pipelineStats.wonVal.toLocaleString()}` },
            ].map((kpi) => (
              <div
                key={kpi.label}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-1"
              >
                <p className="text-xs text-slate-500 dark:text-slate-400">{kpi.label}</p>
                <p className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {kpi.value}
                </p>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <form
              onSubmit={handleAddClient}
              className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3"
            >
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                <UserPlus className="w-4 h-4 text-blue-600" aria-hidden="true" />
                <span>Add Client or Lead</span>
              </div>
              <input
                type="text"
                value={newClientName}
                onChange={(e) => setNewClientName(e.target.value)}
                placeholder="Contact Name *"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={newClientCompany}
                  onChange={(e) => setNewClientCompany(e.target.value)}
                  placeholder="Company / Brand"
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm"
                />
                <input
                  type="email"
                  value={newClientEmail}
                  onChange={(e) => setNewClientEmail(e.target.value)}
                  placeholder="Email"
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={newClientStage}
                  onChange={(e) => setNewClientStage(e.target.value as ClientStage)}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm"
                >
                  <option value="Lead">Lead</option>
                  <option value="Proposal">Proposal</option>
                  <option value="Active">Active</option>
                  <option value="Won">Won</option>
                </select>
                <input
                  type="number"
                  min="0"
                  value={newClientValue}
                  onChange={(e) => setNewClientValue(e.target.value)}
                  placeholder="Value ($)"
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm font-mono tabular-nums"
                />
              </div>
              <input
                type="date"
                value={newClientFollowUp}
                onChange={(e) => setNewClientFollowUp(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm"
              />
              <textarea
                rows={2}
                value={newClientNotes}
                onChange={(e) => setNewClientNotes(e.target.value)}
                placeholder="Notes or next step..."
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm"
              />
              <button
                type="submit"
                className="w-full px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-medium hover:bg-blue-700"
              >
                Add Contact
              </button>
            </form>

            <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="inline-flex p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                  {(['All', 'Lead', 'Proposal', 'Active', 'Won'] as const).map((stage) => (
                    <button
                      key={stage}
                      type="button"
                      onClick={() => setClientFilter(stage)}
                      className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap ${
                        clientFilter === stage
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {stage}
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  value={clientQuery}
                  onChange={(e) => setClientQuery(e.target.value)}
                  placeholder="Filter clients..."
                  className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-1.5 text-xs"
                />
              </div>

              {filteredClients.length === 0 ? (
                <p className="text-sm text-slate-500 dark:text-slate-400 py-8 text-center">
                  No contacts match this filter yet.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead className="text-xs text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="py-2 pr-3 font-medium">Contact</th>
                        <th className="py-2 pr-3 font-medium">Stage</th>
                        <th className="py-2 pr-3 font-medium text-right">Value</th>
                        <th className="py-2 pr-3 font-medium">Follow-Up</th>
                        <th className="py-2 text-right font-medium">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {filteredClients.map((c) => (
                        <tr key={c.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                          <td className="py-2.5 pr-3">
                            <p className="font-medium text-slate-900 dark:text-slate-100">{c.name}</p>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                              {c.company}
                              {c.notes ? ` · ${c.notes.slice(0, 48)}` : ''}
                            </p>
                          </td>
                          <td className="py-2.5 pr-3">
                            <select
                              aria-label={`Stage for ${c.name}`}
                              value={c.stage}
                              onChange={(e) =>
                                setClients((prev) =>
                                  prev.map((item) =>
                                    item.id === c.id ? { ...item, stage: e.target.value as ClientStage } : item
                                  )
                                )
                              }
                              className="rounded border border-slate-200 dark:border-slate-700 bg-transparent px-2 py-1 text-xs"
                            >
                              <option value="Lead">Lead</option>
                              <option value="Proposal">Proposal</option>
                              <option value="Active">Active</option>
                              <option value="Won">Won</option>
                            </select>
                          </td>
                          <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                            ${c.valueUsd.toLocaleString()}
                          </td>
                          <td className="py-2.5 pr-3 font-mono tabular-nums text-xs text-slate-500 dark:text-slate-400">
                            {c.nextFollowUp}
                          </td>
                          <td className="py-2.5 text-right">
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                disabled={proposalLoadingId === c.id}
                                onClick={() => void generateClientProposal(c)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
                              >
                                {proposalLoadingId === c.id ? (
                                  <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                                ) : (
                                  <FileText className="w-3 h-3" aria-hidden="true" />
                                )}
                                <span>{proposalLoadingId === c.id ? 'Drafting...' : 'Proposal'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => emailClient(c)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 text-xs font-medium text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 whitespace-nowrap"
                              >
                                <Mail className="w-3 h-3" aria-hidden="true" />
                                <span>Draft Email</span>
                              </button>
                              <button
                                type="button"
                                aria-label={`Delete ${c.name}`}
                                onClick={() => setClients((prev) => prev.filter((item) => item.id !== c.id))}
                                className="p-1 text-slate-400 hover:text-red-600"
                              >
                                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: EXECUTIVE DAILY BRIEF */}
      {tab === 'brief' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-100 dark:border-slate-800">
            <div className="space-y-1">
              <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                Executive Daily Brief
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {notes.length} notes · {workflows.length} workflows · {clients.length} clients · {trades.length} paper trades connected
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleGenerateBrief()}
              disabled={briefLoading}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-medium hover:bg-blue-700 disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              {briefLoading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>{briefLoading ? 'Preparing Brief...' : 'Generate Daily Brief'}</span>
            </button>
          </div>

          {!briefData ? (
            <div className="py-10 text-center space-y-2">
              <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                Ready to synthesize your day
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                Click Generate Daily Brief to combine your active notes, pending workflow steps, upcoming client follow-ups, and trading discipline into one actionable gameplan.
              </p>
            </div>
          ) : (
            <div className="space-y-5">
              <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <p className="text-xs font-medium text-blue-600 dark:text-blue-400">Today&apos;s Focus</p>
                <p className="text-base font-semibold text-slate-900 dark:text-slate-100 mt-1">
                  {briefData.headline}
                </p>
              </div>

              <MarkdownContent content={briefData.briefMarkdown} />

              {briefData.topPriorities.length > 0 && (
                <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-1">
                    <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Top Priorities
                    </h3>
                    <ol className="list-decimal pl-5 space-y-1 text-sm text-slate-700 dark:text-slate-300">
                      {briefData.topPriorities.map((p, idx) => (
                        <li key={idx}>{p}</li>
                      ))}
                    </ol>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      void handleNoteStepsToWorkflow(briefData.topPriorities, `Daily Focus · ${new Date().toLocaleDateString()}`)
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium hover:opacity-90 whitespace-nowrap"
                  >
                    <CheckSquare className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Turn Priorities into Workflow</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
