import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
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
  MessageSquare,
  Monitor,
  Moon,
  Plus,
  Search,
  SlidersHorizontal,
  Sun,
  X,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import type { WorkspaceView } from '../utils/brivsHelpers';

interface PaletteAction {
  id: string;
  label: string;
  subtitle: string;
  group: 'Workspaces' | 'Quick Actions' | 'Recent Chats' | 'Workflows';
  icon: React.ComponentType<{ className?: string }>;
  run: () => void;
}

const WORKSPACE_ENTRIES: Array<{
  view: WorkspaceView;
  label: string;
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { view: 'home', label: 'Home Launchpad', subtitle: 'Workspace overview and quick launch', icon: Home },
  { view: 'chat', label: 'Ask Anything', subtitle: 'AI chat, vision attachments, and inline images', icon: MessageSquare },
  { view: 'make', label: 'Make Something', subtitle: 'Turn rough ideas into brand & project plans', icon: Hammer },
  { view: 'tools', label: 'Money & Tools', subtitle: 'Invoice builder, profit calculator, MRR sim & sales scripts', icon: Calculator },
  { view: 'hub', label: 'Notes, Email & Ops', subtitle: 'Notes + AI specialists, Email Studio, Clients & Daily Brief', icon: Briefcase },
  { view: 'images', label: 'Image Studio', subtitle: 'Downloadable PNG/SVG graphics & diffusion art', icon: Image },
  { view: 'workflows', label: 'Get Things Done', subtitle: 'Step-by-step checklists and execution guides', icon: CheckSquare },
  { view: 'trading', label: 'Market Workspace', subtitle: 'Interactive charting terminal, AI analyst, backtest lab & journal', icon: BarChart3 },
  { view: 'research', label: 'Research Anything', subtitle: 'Live web research with sourced summaries', icon: Globe },
  { view: 'files', label: 'Work With Files', subtitle: 'Upload documents, PDFs, or screenshots', icon: FileText },
  { view: 'copilot', label: 'Screen Copilot', subtitle: 'Live screen vision, screenshot upload & Ctrl+V paste', icon: Monitor },
  { view: 'plans', label: 'Plans & Usage', subtitle: 'Manage plan, credits, and access codes', icon: CreditCard },
];

export function CommandPalette({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const {
    setActiveView,
    startNewConversation,
    toggleTheme,
    theme,
    setPersonalizeOpen,
    conversations,
    setActiveConversationId,
    workflows,
    launchImageWithPrompt,
  } = useWorkspace();

  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setSelectedIndex(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const actions = useMemo<PaletteAction[]>(() => {
    const items: PaletteAction[] = [
      {
        id: 'act-new-chat',
        label: 'New Conversation',
        subtitle: 'Start a fresh Ask Anything thread',
        group: 'Quick Actions',
        icon: Plus,
        run: () => {
          startNewConversation();
          setActiveView('chat');
        },
      },
      {
        id: 'act-image',
        label: 'Create New Visual',
        subtitle: 'Open Image Studio to design graphics or artwork',
        group: 'Quick Actions',
        icon: Image,
        run: () => launchImageWithPrompt(''),
      },
      {
        id: 'act-personalize',
        label: 'Personalize BRIVS AI',
        subtitle: 'Set reply style and active background goals',
        group: 'Quick Actions',
        icon: SlidersHorizontal,
        run: () => setPersonalizeOpen(true),
      },
      {
        id: 'act-theme',
        label: theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode',
        subtitle: 'Toggle workspace color theme',
        group: 'Quick Actions',
        icon: theme === 'dark' ? Sun : Moon,
        run: () => toggleTheme(),
      },
      ...WORKSPACE_ENTRIES.map((w) => ({
        id: `ws-${w.view}`,
        label: w.label,
        subtitle: w.subtitle,
        group: 'Workspaces' as const,
        icon: w.icon,
        run: () => setActiveView(w.view),
      })),
      ...conversations.slice(0, 6).map((c) => ({
        id: `conv-${c.id}`,
        label: c.title,
        subtitle: `${c.messageCount} messages · Conversation`,
        group: 'Recent Chats' as const,
        icon: MessageSquare,
        run: () => {
          setActiveConversationId(c.id);
          setActiveView('chat');
        },
      })),
      ...workflows.slice(0, 5).map((wf) => ({
        id: `wf-${wf.id}`,
        label: wf.title,
        subtitle: `${wf.steps.filter((s) => s.done).length}/${wf.steps.length} done · ${wf.category}`,
        group: 'Workflows' as const,
        icon: CheckSquare,
        run: () => setActiveView('workflows'),
      })),
    ];

    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.subtitle.toLowerCase().includes(q) ||
        item.group.toLowerCase().includes(q)
    );
  }, [
    conversations,
    launchImageWithPrompt,
    query,
    setActiveConversationId,
    setActiveView,
    setPersonalizeOpen,
    startNewConversation,
    theme,
    toggleTheme,
    workflows,
  ]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  if (!open) return null;

  const execute = (action: PaletteAction) => {
    action.run();
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] px-4 bg-slate-950/60 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Quick command palette"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-200 dark:border-slate-800">
          <Search className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                onClose();
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                setSelectedIndex((prev) => (actions.length ? (prev + 1) % actions.length : 0));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setSelectedIndex((prev) =>
                  actions.length ? (prev - 1 + actions.length) % actions.length : 0
                );
              } else if (e.key === 'Enter' && actions[selectedIndex]) {
                e.preventDefault();
                execute(actions[selectedIndex]);
              }
            }}
            placeholder="Jump to a workspace, recent chat, workflow, or action..."
            className="flex-1 bg-transparent text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close command palette"
            className="p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="max-h-96 overflow-y-auto p-2 space-y-1">
          {actions.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-slate-500 dark:text-slate-400">
              No matching workspaces or saved items.
            </p>
          ) : (
            actions.map((item, index) => {
              const Icon = item.icon;
              const active = index === selectedIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setSelectedIndex(index)}
                  onClick={() => execute(item)}
                  className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg text-left transition-colors ${
                    active
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className={`inline-flex items-center justify-center w-8 h-8 rounded-lg shrink-0 ${
                        active
                          ? 'bg-white/15 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      <Icon className="w-4 h-4" aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-medium truncate">{item.label}</p>
                      <p
                        className={`text-xs truncate ${
                          active ? 'text-blue-100' : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {item.group} · {item.subtitle}
                      </p>
                    </div>
                  </div>
                  <ArrowRight
                    className={`w-3.5 h-3.5 shrink-0 ${
                      active ? 'text-white' : 'text-slate-400'
                    }`}
                    aria-hidden="true"
                  />
                </button>
              );
            })
          )}
        </div>

        <div className="px-4 py-2 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
          <span>Use Up/Down arrows and Enter to jump</span>
          <span className="font-mono">Esc to close</span>
        </div>
      </div>
    </div>
  );
}
