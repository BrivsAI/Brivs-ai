import React, { lazy, Suspense, useEffect, useState } from 'react';
import {
  ArrowLeft,
  BarChart3,
  BookOpen,
  Briefcase,
  Calculator,
  CheckSquare,
  Cloud,
  CloudOff,
  CreditCard,
  FileText,
  Globe,
  Hammer,
  HardDrive,
  Image,
  Loader2,
  MessageSquare,
  Monitor,
  Moon,
  PanelLeft,
  PanelRight,
  PlayCircle,
  Plus,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import { AdminToolbar } from './components/AdminToolbar';
import { BrivsLogo } from './components/BrivsLogo';
import { ChatWorkspace } from './components/ChatWorkspace';
import { CommandPalette } from './components/CommandPalette';
import { DataBackupModal } from './components/DataBackupModal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { HelpGuideModal } from './components/HelpGuideModal';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PersonalizeModal } from './components/PersonalizeModal';
import { PWAInstallButton } from './components/PWAInstallButton';
import { UpdatesFeedbackModal } from './components/UpdatesFeedbackModal';
import { WhatsNewView } from './components/WhatsNewView';
import { FirstVisitTour, TOUR_STORAGE_KEY } from './components/FirstVisitTour';
import { useWorkspace, WorkspaceProvider } from './context/WorkspaceContext';
import type { WorkspaceView } from './utils/brivsHelpers';

const AdminWorkspace = lazy(() => import('./components/AdminWorkspace').then((m) => ({ default: m.AdminWorkspace })));
const CopilotWorkspace = lazy(() => import('./components/CopilotWorkspace').then((m) => ({ default: m.CopilotWorkspace })));
const FilesWorkspace = lazy(() => import('./components/FilesWorkspace').then((m) => ({ default: m.FilesWorkspace })));
const ImagesWorkspace = lazy(() => import('./components/ImagesWorkspace').then((m) => ({ default: m.ImagesWorkspace })));
const LegalWorkspace = lazy(() => import('./components/LegalWorkspace').then((m) => ({ default: m.LegalWorkspace })));
const MakeWorkspace = lazy(() => import('./components/MakeWorkspace').then((m) => ({ default: m.MakeWorkspace })));
const OpsWorkspace = lazy(() => import('./components/OpsWorkspace').then((m) => ({ default: m.OpsWorkspace })));
const PlansWorkspace = lazy(() => import('./components/PlansWorkspace').then((m) => ({ default: m.PlansWorkspace })));
const ResearchWorkspace = lazy(() => import('./components/ResearchWorkspace').then((m) => ({ default: m.ResearchWorkspace })));
const ToolsWorkspace = lazy(() => import('./components/ToolsWorkspace').then((m) => ({ default: m.ToolsWorkspace })));
const TradingHudView = lazy(() => import('./components/TradingHudView').then((m) => ({ default: m.TradingHudView })));
const TradingWorkspace = lazy(() => import('./components/TradingWorkspace').then((m) => ({ default: m.TradingWorkspace })));
const WorkflowsWorkspace = lazy(() => import('./components/WorkflowsWorkspace').then((m) => ({ default: m.WorkflowsWorkspace })));

function WorkspaceFallback() {
  return (
    <div className="min-h-[40vh] flex items-center justify-center px-6 py-16 text-sm text-slate-500 dark:text-slate-400">
      Loading workspace…
    </div>
  );
}

interface ToolEntry {
  id: WorkspaceView;
  label: string;
  hint: string;
  icon: React.ComponentType<{ className?: string }>;
}

const CORE_TOOLS: ToolEntry[] = [
  { id: 'trading', label: 'Market Workspace', hint: 'Live charts, AI analyst, backtest & risk', icon: BarChart3 },
  { id: 'copilot', label: 'Live Lens', hint: 'Live screen vision, HUD & frame diffs', icon: Monitor },
  { id: 'research', label: 'Market Research', hint: 'Web research & macro briefs', icon: Globe },
  { id: 'files', label: 'Work With Files', hint: 'CSVs, PDFs & earnings docs', icon: FileText },
];

const SECONDARY_TOOLS: ToolEntry[] = [
  { id: 'hub', label: 'Notes, Email & Ops', hint: 'Smart notes & proposals', icon: Briefcase },
  { id: 'workflows', label: 'Get Things Done', hint: 'Checklists & workflows', icon: CheckSquare },
  { id: 'tools', label: 'Money & Tools', hint: 'Invoices & calculators', icon: Calculator },
  { id: 'make', label: 'Make Something', hint: 'Plans, concepts & copy', icon: Hammer },
  { id: 'images', label: 'Media Studio', hint: 'Images & motion reels', icon: Image },
];

const ALL_TOOL_ITEMS: ToolEntry[] = [...CORE_TOOLS, ...SECONDARY_TOOLS];

function WorkspaceShell() {
  const {
    activeView,
    setActiveView,
    conversations,
    activeConversationId,
    setActiveConversationId,
    startNewConversation,
    deleteConversation,
    theme,
    toggleTheme,
    user,
    isAdmin,
    signIn,
    authError,
    clearAuthError,
    plan,
    isSyncing,
    saveStatus,
    backupOpen,
    setBackupOpen,
    setPersonalizeOpen,
    setPendingTradingTab,
    openHelp,
  } = useWorkspace();

  const [leftOpen, setLeftOpen] = useState(true);
  const [mobileLeftOpen, setMobileLeftOpen] = useState(false);
  const [sidebarShortcut, setSidebarShortcut] = useState<'markets' | 'practice'>('markets');
  const [toolsOpen, setToolsOpen] = useState(false);
  const [showMoreTools, setShowMoreTools] = useState(false);
  const [chatSearch, setChatSearch] = useState('');
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [updatesOpen, setUpdatesOpen] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);

  const isChatView = activeView === 'home' || activeView === 'chat';

  useEffect(() => {
    void fetch('/api/health/live').catch(() => {});
    if (typeof window !== 'undefined') {
      const pathLower = window.location.pathname.toLowerCase();
      const params = new URLSearchParams(window.location.search);
      const startParam = params.get('start')?.toLowerCase();
      const viewParam = params.get('view')?.toLowerCase();
      if (pathLower === '/privacy' || pathLower === '/terms') {
        setActiveView('legal');
      } else if (pathLower === '/whats-new' || pathLower === '/changelog' || viewParam === 'changelog' || viewParam === 'whatsnew') {
        setActiveView('whatsnew');
      } else if (startParam === 'spy' || viewParam === 'trading') {
        setActiveView('trading');
      } else if (viewParam === 'plans') {
        setActiveView('plans');
      } else {
        try {
          if (!localStorage.getItem(TOUR_STORAGE_KEY)) {
            window.setTimeout(() => setTourOpen(true), 900);
          }
        } catch {
          // Ignore storage error
        }
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
      if (e.key === 'Escape' && toolsOpen) {
        setToolsOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [toolsOpen]);

  const currentTitle =
    isChatView
      ? 'Chat'
      : activeView === 'plans'
      ? 'Plans & Usage'
      : activeView === 'admin'
      ? 'Admin & Revenue'
      : activeView === 'legal'
      ? 'Privacy & Terms'
      : activeView === 'whatsnew'
      ? "What's New"
      : ALL_TOOL_ITEMS.find((n) => n.id === activeView)?.label ?? 'Chat';

  const selectView = (view: WorkspaceView, closeTools = false) => {
    setActiveView(view);
    setMobileLeftOpen(false);
    if (closeTools) {
      setToolsOpen(false);
    }
  };

  const openChat = () => {
    setActiveView('chat');
    setMobileLeftOpen(false);
  };

  const filteredConversations = conversations.filter((c) => {
    const q = chatSearch.trim().toLowerCase();
    return !q || c.title.toLowerCase().includes(q) || c.preview.toLowerCase().includes(q);
  });

  const leftRailContent = (
    <div className="h-full flex flex-col justify-between p-3 safe-top safe-bottom bg-[#F2F1EE] dark:bg-[#0E131D] border-r border-slate-200/75 dark:border-slate-800/75">
      <div className="flex flex-col min-h-0 flex-1 space-y-3">
        {/* Brand + Collapse */}
        <div className="flex items-center justify-between px-1.5 pt-0.5">
          <button
            type="button"
            onClick={() => {
              startNewConversation();
              openChat();
            }}
            className="flex items-center gap-2 text-left whitespace-nowrap"
          >
            <BrivsLogo className="w-6 h-6 shrink-0" />
            <span className="text-sm font-semibold tracking-tight text-slate-900 dark:text-slate-100">
              BRIVS AI
            </span>
          </button>
          <button
            type="button"
            aria-label="Close sidebar"
            onClick={() => {
              setMobileLeftOpen(false);
              setLeftOpen(false);
            }}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100 transition-colors"
          >
            <X className="w-4 h-4 lg:hidden" aria-hidden="true" />
            <PanelLeft className="w-4 h-4 hidden lg:block" aria-hidden="true" />
          </button>
        </div>

        {/* New Chat Primary Action */}
        <button
          type="button"
          onClick={() => {
            startNewConversation();
            openChat();
          }}
          className="w-full flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-200/90 dark:border-slate-700/80 bg-white dark:bg-slate-950 text-sm font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
        >
          <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>New chat</span>
        </button>

        {/* Primary Trading Shortcuts */}
        <div className="space-y-0.5 pt-0.5">
          <button
            type="button"
            onClick={() => {
              setSidebarShortcut('markets');
              selectView('trading');
            }}
            className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-[13px] font-medium transition-colors whitespace-nowrap ${
              activeView === 'trading' && sidebarShortcut !== 'practice'
                ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                : 'text-slate-700 dark:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800/70'
            }`}
          >
            <BarChart3
              className={`w-4 h-4 shrink-0 ${
                activeView === 'trading' && sidebarShortcut !== 'practice'
                  ? 'text-blue-600 dark:text-blue-400'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
              aria-hidden="true"
            />
            <span>Markets</span>
          </button>
          <button
            type="button"
            onClick={() => selectView('copilot')}
            className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-xl text-[13px] font-medium transition-colors whitespace-nowrap ${
              activeView === 'copilot'
                ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200/50 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <Monitor
              className={`w-4 h-4 shrink-0 ${
                activeView === 'copilot' ? 'text-blue-600 dark:text-blue-400' : 'text-slate-400'
              }`}
              aria-hidden="true"
            />
            <span>Live Lens</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setSidebarShortcut('practice');
              setPendingTradingTab('replay');
              selectView('trading');
            }}
            className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-xl text-[13px] font-medium transition-colors whitespace-nowrap ${
              activeView === 'trading' && sidebarShortcut === 'practice'
                ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200/50 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <PlayCircle
              className={`w-4 h-4 shrink-0 ${
                activeView === 'trading' && sidebarShortcut === 'practice'
                  ? 'text-blue-600 dark:text-blue-400'
                  : 'text-slate-400'
              }`}
              aria-hidden="true"
            />
            <span>Practice Arena</span>
          </button>
        </div>

        {/* Filter Chats (shown only when there are 4+ chats to stay ultra clean) */}
        {conversations.length >= 4 && (
          <div className="relative">
            <Search
              className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              value={chatSearch}
              onChange={(e) => setChatSearch(e.target.value)}
              placeholder="Search chats…"
              aria-label="Search chats"
              className="w-full rounded-lg bg-white/80 dark:bg-slate-950 border border-slate-200/70 dark:border-slate-800 pl-8 pr-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-blue-600"
            />
          </div>
        )}

        {/* Recent Chats */}
        <div className="flex-1 overflow-y-auto space-y-0.5 pr-0.5">
          <p className="px-2.5 pt-2 pb-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Recents
          </p>
          {filteredConversations.length === 0 ? (
            <p className="px-2.5 py-2 text-xs text-slate-500 dark:text-slate-400">
              Your chats appear here.
            </p>
          ) : (
            filteredConversations.map((conv) => {
              const isSelected = isChatView && conv.id === activeConversationId;
              return (
                <div
                  key={conv.id}
                  className={`group flex items-center justify-between gap-1 rounded-lg px-2.5 py-1.5 text-[13px] transition-colors ${
                    isSelected
                      ? 'bg-slate-200/80 dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-medium'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200/50 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setActiveConversationId(conv.id);
                      openChat();
                    }}
                    className="flex-1 text-left truncate"
                  >
                    {conv.title}
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete ${conv.title}`}
                    onClick={() => void deleteConversation(conv.id)}
                    className="p-1 rounded text-slate-400 hover:text-red-600 dark:hover:text-red-400 opacity-70 lg:opacity-0 lg:group-hover:opacity-100 transition-opacity"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Quiet Footer */}
      <div className="pt-2.5 mt-2 border-t border-slate-200/80 dark:border-slate-800/80 space-y-0.5">
        <button
          type="button"
          onClick={() => selectView('plans')}
          className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
            activeView === 'plans'
              ? 'bg-slate-200/80 dark:bg-slate-800 text-slate-900 dark:text-slate-100'
              : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200/50 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100'
          }`}
        >
          <span className="inline-flex items-center gap-2">
            <CreditCard className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Plans</span>
          </span>
          <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
            {isAdmin ? 'Admin' : plan}
          </span>
        </button>

        {isAdmin && (
          <button
            type="button"
            onClick={() => selectView('admin')}
            className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
              activeView === 'admin'
                ? 'bg-slate-200/80 dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200/50 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Admin</span>
          </button>
        )}

        <button
          type="button"
          onClick={toggleTheme}
          className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-400 hover:bg-slate-200/50 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100 transition-colors whitespace-nowrap"
        >
          {theme === 'light' ? (
            <Moon className="w-3.5 h-3.5" aria-hidden="true" />
          ) : (
            <Sun className="w-3.5 h-3.5" aria-hidden="true" />
          )}
          <span>
            {theme === 'light'
              ? 'Dark mode'
              : theme === 'dark'
              ? 'OLED black'
              : 'Light mode'}
          </span>
        </button>

        <PWAInstallButton />

        <div className="px-1.5 pt-1.5 space-y-1 text-[11px] text-slate-500 dark:text-slate-400">
          <button
            type="button"
            onClick={() => {
              setBackupOpen(true);
              setMobileLeftOpen(false);
            }}
            className="w-full inline-flex items-center gap-1.5 min-w-0 px-1 py-0.5 rounded-md hover:bg-slate-200/60 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100 transition-colors text-left"
            title="Data backup & cloud sync"
          >
            {isSyncing || saveStatus === 'saving' ? (
              <Loader2 className="w-3 h-3 shrink-0 animate-spin text-blue-600 dark:text-blue-400" aria-hidden="true" />
            ) : saveStatus === 'synced' ? (
              <Cloud className="w-3 h-3 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            ) : saveStatus === 'offline-saved' ? (
              <CloudOff className="w-3 h-3 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
            ) : (
              <HardDrive className="w-3 h-3 shrink-0 text-slate-400" aria-hidden="true" />
            )}
            <span className="truncate">
              {isSyncing || saveStatus === 'saving'
                ? 'Syncing…'
                : saveStatus === 'synced'
                ? 'Cloud synced'
                : saveStatus === 'offline-saved'
                ? 'Saved offline'
                : 'Saved locally'}
            </span>
          </button>
          <div className="flex items-center flex-wrap gap-x-2.5 gap-y-1 px-1">
            <button
              type="button"
              onClick={() => {
                openHelp();
                setMobileLeftOpen(false);
              }}
              className="py-0.5 rounded-md hover:text-slate-900 dark:hover:text-slate-200 hover:underline underline-offset-2"
            >
              Help
            </button>
            <button
              type="button"
              onClick={() => {
                selectView('whatsnew');
              }}
              className="py-0.5 rounded-md hover:text-slate-900 dark:hover:text-slate-200 hover:underline underline-offset-2"
            >
              What&apos;s New
            </button>
            <button
              type="button"
              onClick={() => {
                setBackupOpen(true);
                setMobileLeftOpen(false);
              }}
              className="py-0.5 rounded-md hover:text-slate-900 dark:hover:text-slate-200 hover:underline underline-offset-2"
            >
              Backup
            </button>
            <button
              type="button"
              onClick={() => {
                setTourOpen(true);
                setMobileLeftOpen(false);
              }}
              className="py-0.5 rounded-md hover:text-slate-900 dark:hover:text-slate-200 hover:underline underline-offset-2"
            >
              Tour
            </button>
            <button
              type="button"
              onClick={() => selectView('legal')}
              className="py-0.5 rounded-md hover:text-slate-900 dark:hover:text-slate-200 hover:underline underline-offset-2"
            >
              Legal
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  const rightToolsContent = (
    <div className="h-full flex flex-col justify-between p-4 bg-white dark:bg-slate-900 border-l border-slate-200/80 dark:border-slate-800/80 overflow-y-auto">
      <div className="space-y-5">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Tools</h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              All workspaces &amp; options
            </p>
          </div>
          <button
            type="button"
            aria-label="Close tools tab"
            onClick={() => setToolsOpen(false)}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Back to Chat shortcut when inside a tool */}
        {!isChatView && (
          <button
            type="button"
            onClick={() => selectView('chat', true)}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs font-medium text-slate-800 dark:text-slate-100 hover:border-blue-500/60 transition-colors"
          >
            <MessageSquare className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" aria-hidden="true" />
            <span>Back to main chat</span>
          </button>
        )}

        <nav aria-label="Workspace tools" className="space-y-5">
          <div className="space-y-1">
            <p className="px-2 text-[11px] font-medium text-slate-400 dark:text-slate-500">
              Trading Core
            </p>
            {CORE_TOOLS.map((item) => {
              const Icon = item.icon;
              const active = activeView === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => selectView(item.id, true)}
                  className={`w-full flex items-start gap-3 px-2.5 py-2 rounded-xl text-left transition-colors ${
                    active
                      ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
                  }`}
                >
                  <Icon
                    className={`w-4 h-4 shrink-0 mt-0.5 ${
                      active ? 'text-blue-600 dark:text-blue-400' : 'text-slate-400'
                    }`}
                    aria-hidden="true"
                  />
                  <span className="min-w-0">
                    <span className="block text-[13px] font-medium leading-tight">{item.label}</span>
                    <span className="block text-[11px] text-slate-500 dark:text-slate-400 leading-snug mt-0.5">
                      {item.hint}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>

          <div className="pt-2 border-t border-slate-200/70 dark:border-slate-800/70 space-y-1">
            <button
              type="button"
              aria-expanded={showMoreTools || SECONDARY_TOOLS.some((t) => t.id === activeView)}
              onClick={() => setShowMoreTools((prev) => !prev)}
              className="w-full flex items-center justify-between px-2 py-1.5 rounded-lg text-[11px] font-medium text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/60 hover:text-slate-800 dark:hover:text-slate-200 transition-colors"
            >
              <span>More workspace tools</span>
              <span className="font-mono text-[10px]">
                {showMoreTools || SECONDARY_TOOLS.some((t) => t.id === activeView) ? '−' : `+${SECONDARY_TOOLS.length}`}
              </span>
            </button>

            {(showMoreTools || SECONDARY_TOOLS.some((t) => t.id === activeView)) && (
              <div className="space-y-0.5 pt-1">
                {SECONDARY_TOOLS.map((item) => {
                  const Icon = item.icon;
                  const active = activeView === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => selectView(item.id, true)}
                      className={`w-full flex items-start gap-3 px-2.5 py-2 rounded-xl text-left transition-colors ${
                        active
                          ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                          : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
                      }`}
                    >
                      <Icon
                        className={`w-4 h-4 shrink-0 mt-0.5 ${
                          active ? 'text-blue-600 dark:text-blue-400' : 'text-slate-400'
                        }`}
                        aria-hidden="true"
                      />
                      <span className="min-w-0">
                        <span className="block text-[13px] font-medium leading-tight">{item.label}</span>
                        <span className="block text-[11px] text-slate-500 dark:text-slate-400 leading-snug mt-0.5">
                          {item.hint}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </nav>
      </div>

      {/* Settings & Extras inside Right Tab */}
      <div className="pt-4 mt-4 border-t border-slate-200/80 dark:border-slate-800/80 space-y-1">
        <button
          type="button"
          onClick={() => {
            setPersonalizeOpen(true);
            setToolsOpen(false);
          }}
          className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100 transition-colors"
        >
          <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Personalize AI</span>
        </button>

        <button
          type="button"
          onClick={() => {
            openHelp();
            setToolsOpen(false);
          }}
          className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100 transition-colors"
        >
          <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Help &amp; Tool Guides</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setTourOpen(true);
            setToolsOpen(false);
          }}
          className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100 transition-colors"
        >
          <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Take Quick Tour</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setUpdatesOpen(true);
            setToolsOpen(false);
          }}
          className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100 transition-colors"
        >
          <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Updates &amp; Feedback</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setPaletteOpen(true);
            setToolsOpen(false);
          }}
          className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100 transition-colors"
        >
          <span className="inline-flex items-center gap-2.5">
            <Search className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Quick Jump</span>
          </span>
          <span className="font-mono text-[10px] text-slate-400">⌘K</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#FAF9F7] dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100">
      {/* Collapsible Left Chat Rail (Desktop) */}
      {leftOpen && (
        <aside className="hidden lg:block w-60 shrink-0 h-screen sticky top-0">
          {leftRailContent}
        </aside>
      )}

      {/* Mobile Left Drawer */}
      {mobileLeftOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-64 h-full">{leftRailContent}</div>
          <button
            type="button"
            aria-label="Close sidebar overlay"
            onClick={() => setMobileLeftOpen(false)}
            className="flex-1 bg-black/35"
          />
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header
          className={`min-h-[3.25rem] safe-top bg-[#FAF9F7]/90 dark:bg-[#0B0F17]/90 backdrop-blur-xs px-4 md:px-6 flex items-center justify-between gap-4 sticky top-0 z-30 ${
            isChatView ? '' : 'border-b border-slate-200/70 dark:border-slate-800/70'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              aria-label="Toggle sidebar"
              onClick={() => {
                if (typeof window !== 'undefined' && window.innerWidth < 1024) {
                  setMobileLeftOpen(true);
                } else {
                  setLeftOpen((prev) => !prev);
                }
              }}
              className={`p-1.5 rounded-lg text-slate-500 hover:bg-slate-200/60 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100 transition-colors ${
                leftOpen ? 'lg:hidden' : ''
              }`}
            >
              <PanelLeft className="w-4 h-4" aria-hidden="true" />
            </button>

            {!isChatView ? (
              <div className="flex items-center gap-2 text-sm min-w-0">
                <button
                  type="button"
                  onClick={openChat}
                  className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 whitespace-nowrap shrink-0"
                >
                  <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Chat</span>
                </button>
                <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">/</span>
                <span className="font-medium text-slate-900 dark:text-slate-100 truncate">
                  {currentTitle}
                </span>
              </div>
            ) : (
              <span
                className={`text-sm font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap ${
                  leftOpen ? 'lg:hidden' : ''
                }`}
              >
                BRIVS AI
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {activeView !== 'trading' && (
              <button
                type="button"
                onClick={() => selectView('trading')}
                className="px-3 py-1.5 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 whitespace-nowrap transition-colors"
              >
                Markets
              </button>
            )}
            {!user && (
              <button
                type="button"
                onClick={() => void signIn()}
                className="px-3 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800 whitespace-nowrap transition-colors"
              >
                Sign in
              </button>
            )}
            <button
              type="button"
              aria-expanded={toolsOpen}
              onClick={() => setToolsOpen((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
                toolsOpen
                  ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                  : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              <PanelRight className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Tools</span>
            </button>
          </div>
        </header>

        {authError && !user && (
          <div
            role="alert"
            className="mx-4 mt-3 sm:mx-6 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50/95 dark:bg-red-950/40 px-4 py-2.5 flex items-start justify-between gap-3 text-xs text-red-700 dark:text-red-300"
          >
            <span className="leading-relaxed">{authError}</span>
            <button
              type="button"
              onClick={clearAuthError}
              aria-label="Dismiss sign-in error"
              className="p-0.5 rounded-md text-red-500 hover:text-red-800 dark:hover:text-red-100 shrink-0"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        <AdminToolbar />

        <main className="flex-1 min-w-0">
          <ErrorBoundary key={isChatView ? 'chat' : activeView}>
            {isChatView ? (
              <ChatWorkspace />
            ) : (
              <Suspense fallback={<WorkspaceFallback />}>
                {activeView === 'make' && <MakeWorkspace />}
                {activeView === 'tools' && <ToolsWorkspace />}
                {activeView === 'hub' && <OpsWorkspace />}
                {activeView === 'images' && <ImagesWorkspace />}
                {activeView === 'workflows' && <WorkflowsWorkspace />}
                {activeView === 'trading' && <TradingWorkspace />}
                {activeView === 'research' && <ResearchWorkspace />}
                {activeView === 'files' && <FilesWorkspace />}
                {activeView === 'copilot' && <CopilotWorkspace />}
                {activeView === 'plans' && <PlansWorkspace />}
                {activeView === 'admin' && <AdminWorkspace />}
                {activeView === 'legal' && <LegalWorkspace />}
                {activeView === 'whatsnew' && <WhatsNewView />}
              </Suspense>
            )}
          </ErrorBoundary>
        </main>
      </div>

      {/* Collapsible Right Tools Tab (Desktop Docked Rail) */}
      {toolsOpen && (
        <aside className="hidden xl:block w-72 shrink-0 h-screen sticky top-0">
          {rightToolsContent}
        </aside>
      )}

      {/* Right Tools Tab Overlay Drawer (Tablet / Mobile / Compact Desktop) */}
      {toolsOpen && (
        <div className="fixed inset-0 z-50 xl:hidden flex justify-end">
          <button
            type="button"
            aria-label="Close tools overlay"
            onClick={() => setToolsOpen(false)}
            className="flex-1 bg-black/35"
          />
          <div className="w-72 max-w-[85vw] h-full shadow-xl">{rightToolsContent}</div>
        </div>
      )}

      <PersonalizeModal />
      <HelpGuideModal />
      <DataBackupModal open={backupOpen} onClose={() => setBackupOpen(false)} />
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
      <UpdatesFeedbackModal open={updatesOpen} onClose={() => setUpdatesOpen(false)} />
      <FirstVisitTour
        open={tourOpen}
        onClose={() => setTourOpen(false)}
        onOpenBackup={() => setBackupOpen(true)}
      />
      <OfflineIndicator />
    </div>
  );
}

export default function App() {
  const isHudMode =
    typeof window !== 'undefined' &&
    ['1', 'true'].includes(new URLSearchParams(window.location.search).get('hud') || '');

  return (
    <ErrorBoundary>
      <WorkspaceProvider>
        {isHudMode ? (
          <Suspense fallback={<WorkspaceFallback />}>
            <TradingHudView />
          </Suspense>
        ) : (
          <WorkspaceShell />
        )}
      </WorkspaceProvider>
    </ErrorBoundary>
  );
}
