import React, { useState } from 'react';
import {
  BarChart3,
  Briefcase,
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
  SlidersHorizontal,
  Sun,
  X,
} from 'lucide-react';
import { ChatWorkspace } from './components/ChatWorkspace';
import { CopilotWorkspace } from './components/CopilotWorkspace';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FilesWorkspace } from './components/FilesWorkspace';
import { HomeLaunchpad } from './components/HomeLaunchpad';
import { ImagesWorkspace } from './components/ImagesWorkspace';
import { MakeWorkspace } from './components/MakeWorkspace';
import { OpsWorkspace } from './components/OpsWorkspace';
import { PersonalizeModal } from './components/PersonalizeModal';
import { PlansWorkspace } from './components/PlansWorkspace';
import { ResearchWorkspace } from './components/ResearchWorkspace';
import { TradingWorkspace } from './components/TradingWorkspace';
import { WorkflowsWorkspace } from './components/WorkflowsWorkspace';
import { useWorkspace, WorkspaceProvider } from './context/WorkspaceContext';
import type { WorkspaceView } from './utils/brivsHelpers';

const NAV_ITEMS: Array<{
  id: WorkspaceView;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'chat', label: 'Ask Anything', icon: MessageSquare },
  { id: 'make', label: 'Make Something', icon: Hammer },
  { id: 'hub', label: 'Notes, Email & Ops', icon: Briefcase },
  { id: 'images', label: 'Image Studio', icon: Image },
  { id: 'workflows', label: 'Get Things Done', icon: CheckSquare },
  { id: 'trading', label: 'Trading & Markets', icon: BarChart3 },
  { id: 'research', label: 'Research Anything', icon: Globe },
  { id: 'files', label: 'Work With Files', icon: FileText },
  { id: 'copilot', label: 'Screen Copilot', icon: Monitor },
];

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

  const currentTitle =
    activeView === 'plans'
      ? 'Plans & Usage'
      : NAV_ITEMS.find((n) => n.id === activeView)?.label ?? 'Home';

  const selectView = (view: WorkspaceView) => {
    setActiveView(view);
    setMobileMenuOpen(false);
  };

  const sidebarContent = (
    <div className="h-full flex flex-col justify-between p-4 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800">
      <div className="space-y-6">
        {/* Brand Identity */}
        <div className="px-2 pt-1 flex items-center justify-between">
          <div>
            <button
              type="button"
              onClick={() => selectView('home')}
              className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap"
            >
              BRIVS AI
            </button>
            <p className="text-xs text-slate-500 dark:text-slate-400">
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

        {/* Navigation Links */}
        <nav aria-label="Workspace sections" className="space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => selectView(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Sidebar Footer */}
      <div className="space-y-2 pt-4 border-t border-slate-200 dark:border-slate-800">
        <button
          type="button"
          onClick={() => selectView('plans')}
          className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
            activeView === 'plans'
              ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
              : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-slate-100'
          }`}
        >
          <span className="inline-flex items-center gap-2.5">
            <CreditCard className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Plans & Usage</span>
          </span>
          <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
            {isAdmin ? 'Admin' : plan}
          </span>
        </button>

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

        <div className="px-3 pt-1 text-xs text-slate-500 dark:text-slate-400 truncate">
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
        {/* Top Bar Contract: Breadcrumb — concise link — 1 primary action */}
        <header className="h-14 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 md:px-6 flex items-center justify-between gap-8 sticky top-0 z-30">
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

          <div className="flex items-center gap-3 shrink-0">
            {!user && (
              <button
                type="button"
                onClick={() => void signIn()}
                className="hidden sm:inline-flex px-3 py-1.5 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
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
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-medium hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>New Chat</span>
            </button>
          </div>
        </header>

        <main className="flex-1">
          {activeView === 'home' && <HomeLaunchpad />}
          {activeView === 'chat' && <ChatWorkspace />}
          {activeView === 'make' && <MakeWorkspace />}
          {activeView === 'hub' && <OpsWorkspace />}
          {activeView === 'images' && <ImagesWorkspace />}
          {activeView === 'workflows' && <WorkflowsWorkspace />}
          {activeView === 'trading' && <TradingWorkspace />}
          {activeView === 'research' && <ResearchWorkspace />}
          {activeView === 'files' && <FilesWorkspace />}
          {activeView === 'copilot' && <CopilotWorkspace />}
          {activeView === 'plans' && <PlansWorkspace />}
        </main>
      </div>
      <PersonalizeModal />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <WorkspaceProvider>
        <WorkspaceShell />
      </WorkspaceProvider>
    </ErrorBoundary>
  );
}
