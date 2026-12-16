import React, { useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  Briefcase,
  CheckSquare,
  FileText,
  Globe,
  Hammer,
  Image,
  MessageSquare,
  Monitor,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import type { WorkspaceView } from '../utils/brivsHelpers';

interface LaunchCard {
  id: WorkspaceView;
  title: string;
  description: string;
  example: string;
  icon: React.ComponentType<{ className?: string }>;
}

const LAUNCH_CARDS: LaunchCard[] = [
  {
    id: 'chat',
    title: 'Ask Anything',
    description: 'Everyday questions, clear explanations, advice, and brainstorming without any technical setup.',
    example: 'Explain something simply or brainstorm an idea',
    icon: MessageSquare,
  },
  {
    id: 'make',
    title: 'Make Something',
    description: 'Turn a rough idea into a brand concept, business plan, marketing copy, or launch checklist.',
    example: 'Build a clothing brand or presentation outline',
    icon: Hammer,
  },
  {
    id: 'hub',
    title: 'Notes, Email & Ops',
    description: 'Smart notes with 4 AI specialist colleagues, AI email studio, client pipeline CRM, and executive daily briefs.',
    example: 'Draft client emails, track deals, and summarize your day',
    icon: Briefcase,
  },
  {
    id: 'images',
    title: 'Image Studio',
    description: 'Create downloadable PNG & SVG graphics with Groq or OpenRouter, plus diffusion photos when enabled.',
    example: 'Design logos, product mockups, and banners',
    icon: Image,
  },
  {
    id: 'workflows',
    title: 'Get Things Done',
    description: 'Organize tasks, build repeatable checklists, and let BRIVS AI draft each step with you.',
    example: 'Turn goals into step-by-step workflows',
    icon: CheckSquare,
  },
  {
    id: 'trading',
    title: 'Trading & Markets',
    description: 'Chart overlays, chart screenshot AI, strategy backtesting, position sizing, watchlist gameplans, and paper journal.',
    example: 'Backtest strategies, size risk, and review setups',
    icon: BarChart3,
  },
  {
    id: 'research',
    title: 'Research Anything',
    description: 'Investigate topics with live web sources and get clean summaries you can save and share.',
    example: 'Compare options with cited web sources',
    icon: Globe,
  },
  {
    id: 'files',
    title: 'Work With Files',
    description: 'Upload documents, notes, PDFs, or screenshots and ask questions in plain English.',
    example: 'Summarize notes and extract action items',
    icon: FileText,
  },
  {
    id: 'copilot',
    title: 'Screen Copilot',
    description: 'Share a browser tab or screen window for live AI observation, guided next clicks, and local bridge setup.',
    example: 'Live screen vision & desktop takeover guide',
    icon: Monitor,
  },
];

export function HomeLaunchpad() {
  const {
    setActiveView,
    launchChatWithPrompt,
    conversations,
    workflows,
    projects,
    setActiveConversationId,
  } = useWorkspace();
  const [quickPrompt, setQuickPrompt] = useState('');

  const handleQuickSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const text = quickPrompt.trim();
    if (!text) return;
    setQuickPrompt('');
    launchChatWithPrompt(text);
  };

  return (
    <div className="max-w-5xl mx-auto px-6 py-8 md:py-10 space-y-10">
      {/* Hero Launchpad */}
      <section className="space-y-6">
        <div className="space-y-2.5 max-w-2xl">
          <p className="text-sm font-medium text-blue-600 dark:text-blue-400">
            BRIVS AI · Created by Brivs
          </p>
          <h1 className="text-3xl md:text-4xl font-bold tracking-tight text-slate-900 dark:text-slate-100 [text-wrap:balance]">
            Your AI. Your ideas. More possibilities.
          </h1>
          <p className="text-base text-slate-600 dark:text-slate-400 leading-relaxed">
            Tell BRIVS AI what you want to work on—no technical experience needed. Pick a workspace below or type your goal directly.
          </p>
        </div>

        <form
          onSubmit={handleQuickSubmit}
          className="flex flex-col sm:flex-row gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-2"
        >
          <label htmlFor="home-quick-prompt" className="sr-only">
            Tell BRIVS AI what you want to accomplish
          </label>
          <input
            id="home-quick-prompt"
            type="text"
            value={quickPrompt}
            onChange={(e) => setQuickPrompt(e.target.value)}
            placeholder="What would you like to work on today? (e.g. Help me plan a clothing brand)"
            className="flex-1 bg-transparent px-3.5 py-2.5 text-sm md:text-base text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
          />
          <button
            type="submit"
            disabled={!quickPrompt.trim()}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
          >
            <span>Ask BRIVS AI</span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </form>
      </section>

      {/* 6 Core Capabilities */}
      <section className="space-y-4">
        <div className="flex items-baseline justify-between">
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            Start with a workspace
          </h2>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            9 integrated tools · ready to use
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {LAUNCH_CARDS.map((card) => {
            const Icon = card.icon;
            return (
              <button
                key={card.id}
                type="button"
                onClick={() => setActiveView(card.id)}
                className="group text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-500/60 dark:hover:border-blue-500/60 rounded-xl p-5 transition-colors flex flex-col justify-between gap-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center justify-center w-9 h-9 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 group-hover:bg-blue-50 dark:group-hover:bg-blue-950/60 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                      <Icon className="w-4 h-4" aria-hidden="true" />
                    </span>
                    <ArrowRight
                      className="w-4 h-4 text-slate-400 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-transform group-hover:translate-x-0.5"
                      aria-hidden="true"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                      {card.title}
                    </h3>
                    <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                      {card.description}
                    </p>
                  </div>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 pt-2 border-t border-slate-100 dark:border-slate-800">
                  {card.example}
                </p>
              </button>
            );
          })}
        </div>
      </section>

      {/* Recent Workspace Activity */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-6 pt-2 border-t border-slate-200 dark:border-slate-800">
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Recent Conversations
            </h3>
            <button
              type="button"
              onClick={() => setActiveView('chat')}
              className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap"
            >
              Open Chat
            </button>
          </div>
          {conversations.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">
              No saved chats yet. Ask a question above to begin.
            </p>
          ) : (
            <ul className="space-y-1.5">
              {conversations.slice(0, 3).map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveConversationId(c.id);
                      setActiveView('chat');
                    }}
                    className="w-full text-left text-sm text-slate-700 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 truncate block py-1"
                  >
                    {c.title}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Active Workflows
            </h3>
            <button
              type="button"
              onClick={() => setActiveView('workflows')}
              className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap"
            >
              View All
            </button>
          </div>
          <ul className="space-y-1.5">
            {workflows.slice(0, 3).map((w) => {
              const done = w.steps.filter((s) => s.done).length;
              return (
                <li key={w.id}>
                  <button
                    type="button"
                    onClick={() => setActiveView('workflows')}
                    className="w-full text-left flex items-center justify-between gap-2 text-sm text-slate-700 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 py-1"
                  >
                    <span className="truncate">{w.title}</span>
                    <span className="text-xs font-mono text-slate-500 dark:text-slate-400 shrink-0">
                      {done}/{w.steps.length}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Saved Projects & Briefs
            </h3>
            <button
              type="button"
              onClick={() => setActiveView('make')}
              className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap"
            >
              Create New
            </button>
          </div>
          {projects.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Projects, research briefs, and market reports you save appear here.
            </p>
          ) : (
            <ul className="space-y-1.5">
              {projects.slice(0, 3).map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    onClick={() =>
                      setActiveView(
                        p.kind === 'research-brief'
                          ? 'research'
                          : p.kind === 'market-report'
                          ? 'trading'
                          : 'make'
                      )
                    }
                    className="w-full text-left text-sm text-slate-700 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 truncate block py-1"
                  >
                    {p.title}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}
