import React, { useEffect, useState } from 'react';
import {
  BarChart3,
  Briefcase,
  Calculator,
  CheckSquare,
  CreditCard,
  FileText,
  Globe,
  Hammer,
  Home,
  Image,
  Menu,
  MessageSquare,
  Monitor,
  Moon,
  Plus,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Sun,
  X,
} from 'lucide-react';
import { AdminToolbar } from './components/AdminToolbar';
import { AdminWorkspace } from './components/AdminWorkspace';
import { BrivsLogo } from './components/BrivsLogo';
import { ChatWorkspace } from './components/ChatWorkspace';
import { CommandPalette } from './components/CommandPalette';
import { CopilotWorkspace } from './components/CopilotWorkspace';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FilesWorkspace } from './components/FilesWorkspace';
import { FocusQuickCapture } from './components/FocusQuickCapture';
import { HomeLaunchpad } from './components/HomeLaunchpad';
import { ImagesWorkspace } from './components/ImagesWorkspace';
import { MakeWorkspace } from './components/MakeWorkspace';
import { OfflineIndicator } from './components/OfflineIndicator';
import { OpsWorkspace } from './components/OpsWorkspace';
import { PersonalizeModal } from './components/PersonalizeModal';
import { PlansWorkspace } from './components/PlansWorkspace';
import { PWAInstallButton } from './components/PWAInstallButton';
import { ResearchWorkspace } from './components/ResearchWorkspace';
import { ToolsWorkspace } from './components/ToolsWorkspace';
import { TradingHudView } from './components/TradingHudView';
import { TradingWorkspace } from './components/TradingWorkspace';
import { UpdatesFeedbackModal } from './components/UpdatesFeedbackModal';
import { WorkflowsWorkspace } from './components/WorkflowsWorkspace';
import { useWorkspace, WorkspaceProvider } from './context/WorkspaceContext';
import type { WorkspaceView } from './utils/brivsHelpers';

interface NavEntry {
  id: WorkspaceView;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_GROUPS: Array<{ title: string; items: NavEntry[] }> = [
  {
    title: 'Core',
    items: [
      { id: 'home', label: 'Home', icon: Home },
      { id: 'chat', label: 'Ask Anything', icon: MessageSquare },
    ],
  },
  {
    title: 'Create & Operate',
    items: [
      { id: 'make', label: 'Make Something', icon: Hammer },
      { id: 'tools', label: 'Money & Tools', icon: Calculator },
      { id: 'hub', label: 'Notes, Email & Ops', icon: Briefcase },
      { id: 'images', label: 'Image Studio', icon: Image },
      { id: 'workflows', label: 'Get Things Done', icon: CheckSquare },
    ],
  },
  {
    title: 'Intelligence & Markets',
    items: [
      { id: 'trading', label: 'Market Workspace', icon: BarChart3 },
      { id: 'research', label: 'Research Anything', icon: Globe },
      { id: 'files', label: 'Work With Files', icon: FileText },
      { id: 'copilot', label: 'Screen Copilot', icon: Monitor },
    ],
  },
];

const ALL_NAV_ITEMS: NavEntry[] = NAV_GROUPS.flatMap((g) => g.items);

function WorkspaceShell() {
  const {
    activeView,
    setActiveView,
    startNewConversation,
    theme,
    toggleTheme,
    user,
    isAdmin,
    signIn,
    plan,
    isSyncing,
    setPersonalizeOpen,
  } = useWorkspace();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [updatesOpen, setUpdatesOpen] = useState(false);

  useEffect(() => {
    // Lightweight warm-up ping so cold Render instances wake before the first chart request.
    void fetch('/api/health').catch(() => {});
    const startParam =
      typeof window !== 'undefined'
        ? new URLSearchParams(window.location.search).get('start')?.toLowerCase()
        : null;
    if (startParam === 'spy') {
      setActiveView('trading');
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const currentTitle =
    activeView === 'plans'
      ? 'Plans & Usage'
      : activeView === 'admin'
      ? 'Admin & Revenue'
      : ALL_NAV_ITEMS.find((n) => n.id === activeView)?.label ?? 'Home';

  const selectView = (view: WorkspaceView) => {
    setActiveView(view);
    setMobileMenuOpen(false);
  };

  const sidebarContent = (
    <div className="h-full flex flex-col justify-between p-4 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 overflow-y-auto">
      <div className="space-y-5">
        {/* Brand Identity */}
        <div className="px-2 pt-1 flex items-center justify-between">
          <div>
            <button
              type="button"
              onClick={() => selectView('home')}
              className="flex items-center gap-2.5 text-left whitespace-nowrap group"
            >
              <BrivsLogo className="w-7 h-7 shrink-0 shadow-xs" />
              <span className="text-base font-bold tracking-tight text-slate-900 dark:text-slate-100">
                BRIVS AI
              </span>
            </button>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 pl-9">
              Created by Brivs
            </p>
          </div>
          <button
            type="button"
            aria-label="Close navigation menu"
            onClick={() => setMobileMenuOpen(false)}
            className="lg:hidden p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Grouped Navigation Links */}
        <nav aria-label="Workspace sections" className="space-y-4">
          {NAV_GROUPS.map((group) => (
            <div key={group.title} className="space-y-1">
              <p className="px-3 text-[11px] font-medium text-slate-400 dark:text-slate-500">
                {group.title}
              </p>
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = activeView === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => selectView(item.id)}
                    className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-all duration-150 whitespace-nowrap ${
                      active
                        ? 'bg-blue-600 text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
          ))}
        </nav>
      </div>

      {/* Sidebar Footer */}
      <div className="space-y-1.5 pt-4 mt-4 border-t border-slate-200 dark:border-slate-800">
        <button
          type="button"
          onClick={() => selectView('plans')}
          className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
            activeView === 'plans'
              ? 'bg-blue-600 text-white shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-slate-100'
          }`}
        >
          <span className="inline-flex items-center gap-2.5">
            <CreditCard className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Plans & Usage</span>
          </span>
          <span
            className={`text-xs font-mono ${
              activeView === 'plans' ? 'text-blue-100' : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            {isAdmin ? 'Admin' : plan}
          </span>
        </button>

        {isAdmin && (
          <button
            type="button"
            onClick={() => selectView('admin')}
            className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
              activeView === 'admin'
                ? 'bg-blue-600 text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <span className="inline-flex items-center gap-2.5">
              <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Admin &amp; Revenue</span>
            </span>
          </button>
        )}

        <button
          type="button"
          onClick={() => {
            setPersonalizeOpen(true);
            setMobileMenuOpen(false);
          }}
          className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-sm font-medium text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-slate-100 transition-colors whitespace-nowrap"
        >
          <span className="inline-flex items-center gap-2.5">
            <SlidersHorizontal className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Personalize AI</span>
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            setUpdatesOpen(true);
            setMobileMenuOpen(false);
          }}
          className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-sm font-medium text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-slate-100 transition-colors whitespace-nowrap"
        >
          <span className="inline-flex items-center gap-2.5">
            <Sparkles className="w-4 h-4 shrink-0 text-blue-600 dark:text-blue-400" aria-hidden="true" />
            <span>Updates &amp; Feedback</span>
          </span>
          <span className="text-[11px] font-medium text-blue-600 dark:text-blue-400">Live</span>
        </button>

        <button
          type="button"
          onClick={toggleTheme}
          className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-sm font-medium text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-slate-100 transition-colors whitespace-nowrap"
        >
          <span className="inline-flex items-center gap-2.5">
            {theme === 'dark' ? (
              <Sun className="w-4 h-4 shrink-0" aria-hidden="true" />
            ) : (
              <Moon className="w-4 h-4 shrink-0" aria-hidden="true" />
            )}
            <span>{theme === 'dark' ? 'Light Mode' : 'Dark Mode'}</span>
          </span>
        </button>

        <PWAInstallButton />

        <div className="px-3 pt-1.5 text-xs text-slate-500 dark:text-slate-400 truncate">
          {isSyncing
            ? 'Syncing workspace...'
            : user
            ? user.displayName || user.email
            : 'Guest workspace'}
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 h-screen sticky top-0">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-64 h-full">{sidebarContent}</div>
          <button
            type="button"
            aria-label="Close navigation overlay"
            onClick={() => setMobileMenuOpen(false)}
            className="flex-1 bg-black/40"
          />
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-14 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-xs px-4 md:px-6 flex items-center justify-between gap-6 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Open navigation menu"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Menu className="w-5 h-5" aria-hidden="true" />
            </button>
            <div className="flex items-center gap-2 text-sm whitespace-nowrap truncate">
              <span className="font-semibold text-slate-900 dark:text-slate-100">BRIVS AI</span>
              <span className="text-slate-400" aria-hidden="true">/</span>
              <span className="text-slate-600 dark:text-slate-400 truncate">{currentTitle}</span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <FocusQuickCapture />
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="hidden sm:inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-600 dark:text-slate-300 hover:border-blue-500/60 transition-colors whitespace-nowrap shrink-0"
            >
              <Search className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
              <span>Quick Jump</span>
              <span className="font-mono text-[11px] text-slate-400">⌘K</span>
            </button>
            {!user && (
              <button
                type="button"
                onClick={() => void signIn()}
                className="hidden md:inline-flex px-3 py-1.5 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                Sign in with Google
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                startNewConversation();
                setActiveView('chat');
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-medium hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0 shadow-xs"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>New Chat</span>
            </button>
          </div>
        </header>

        <AdminToolbar />

        <main className="flex-1">
          <ErrorBoundary key={activeView}>
            {activeView === 'home' && <HomeLaunchpad />}
            {activeView === 'chat' && <ChatWorkspace />}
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
          </ErrorBoundary>
        </main>
      </div>
      <PersonalizeModal />
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
      <UpdatesFeedbackModal open={updatesOpen} onClose={() => setUpdatesOpen(false)} />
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
        {isHudMode ? <TradingHudView /> : <WorkspaceShell />}
      </WorkspaceProvider>
    </ErrorBoundary>
  );
}
