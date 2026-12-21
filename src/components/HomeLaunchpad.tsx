import React, { useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  Briefcase,
  Calculator,
  Check,
  CheckSquare,
  Copy,
  FileText,
  Globe,
  Hammer,
  Image,
  Mail,
  MessageSquare,
  Monitor,
  Sparkles,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { buildFeedbackMailto, FEEDBACK_EMAIL, type WorkspaceView } from '../utils/brivsHelpers';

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
    description: 'Everyday questions, vision attachments, inline artwork creation, and voice read-aloud.',
    example: 'Ask anything or generate visuals directly in chat',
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
    id: 'tools',
    title: 'Money & Tools',
    description: 'Printable client invoices, profit & pricing calculator, MRR growth simulator, and high-converting sales scripts.',
    example: 'Build invoices, price offers & forecast revenue',
    icon: Calculator,
  },
  {
    id: 'hub',
    title: 'Notes, Email & Ops',
    description: 'Smart notes with 4 AI specialists, AI email studio, client proposals & CRM, and daily briefs.',
    example: 'Draft emails, generate client proposals, and review your day',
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
    title: 'Market Workspace',
    description: 'Interactive candlestick terminal with indicators, drawings, watchlists, AI chart analyst, backtesting, and trade journal.',
    example: 'Chart live markets, draw levels & ask AI about price action',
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
    description: 'Analyze live shared tabs, uploaded screenshots, or pasted images for immediate guided next steps.',
    example: 'Upload, paste, or share any screen for AI guidance',
    icon: Monitor,
  },
];

export function HomeLaunchpad() {
  const {
    setActiveView,
    launchChatWithPrompt,
    launchImageWithPrompt,
    launchResearchWithTopic,
    conversations,
    workflows,
    projects,
    trades,
    setActiveConversationId,
  } = useWorkspace();
  const [quickPrompt, setQuickPrompt] = useState('');
  const [heroMode, setHeroMode] = useState<'chat' | 'image' | 'research'>('chat');
  const [copiedFeedback, setCopiedFeedback] = useState(false);

  const pendingStepsCount = workflows.reduce(
    (sum, wf) => sum + wf.steps.filter((s) => !s.done).length,
    0
  );
  const totalTradePnl = trades.reduce((sum, t) => sum + t.pnl, 0);

  const handleQuickSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const text = quickPrompt.trim();
    if (!text) return;
    setQuickPrompt('');
    if (heroMode === 'image') {
      launchImageWithPrompt(text);
    } else if (heroMode === 'research') {
      launchResearchWithTopic(text);
    } else {
      launchChatWithPrompt(text);
    }
  };

  const getLiveCountLabel = (id: WorkspaceView): string | null => {
    if (id === 'chat') return `${conversations.length} saved`;
    if (id === 'workflows') return `${workflows.length} active`;
    if (id === 'make') return `${projects.length} projects`;
    if (id === 'trading') return `${trades.length} trades`;
    return null;
  };

  return (
    <div className="max-w-6xl mx-auto px-6 py-8 md:py-10 space-y-8">
      {/* Architectural Executive Hero Banner */}
      <section className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-slate-900 via-slate-900 to-blue-950 border border-slate-800 p-6 md:p-9 text-white shadow-lg">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-20"
          style={{
            backgroundImage:
              'radial-gradient(circle at 88% 18%, rgba(37, 99, 235, 0.55), transparent 45%), radial-gradient(circle at 12% 85%, rgba(56, 189, 248, 0.25), transparent 40%)',
          }}
        />
        <div className="relative z-10 space-y-5 max-w-3xl">
          <div className="space-y-2.5">
            <p className="text-xs font-mono font-medium text-blue-400 tracking-wide">
              BRIVS AI · Market Workspace
            </p>
            <h1 className="text-3xl md:text-4xl font-bold tracking-tight text-white [text-wrap:balance]">
              Live charts with grounded analysis.
            </h1>
            <p className="text-sm md:text-base text-slate-300 leading-relaxed max-w-2xl">
              View live candles in fullscreen, calculate EMA, RSI, ATR, and key levels on the server, and get concise reads tied directly to the chart data—plus backtesting, scanner, and Screen Copilot.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => {
                const url = new URL(window.location.href);
                url.searchParams.set('start', 'spy');
                window.history.replaceState({}, '', url.toString());
                setActiveView('trading');
              }}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 transition-colors whitespace-nowrap"
            >
              <span>Open SPY &amp; Explain Move</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => setActiveView('trading')}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-white/10 hover:bg-white/15 border border-white/10 text-sm font-medium text-white transition-colors whitespace-nowrap"
            >
              <span>Open Market Workspace</span>
            </button>
          </div>

          <form
            onSubmit={handleQuickSubmit}
            className="flex flex-col sm:flex-row gap-2 bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl p-1.5 shadow-sm"
          >
            <label htmlFor="home-quick-prompt" className="sr-only">
              Ask a quick question or research a topic
            </label>
            <input
              id="home-quick-prompt"
              type="text"
              value={quickPrompt}
              onChange={(e) => setQuickPrompt(e.target.value)}
              placeholder={
                heroMode === 'image'
                  ? 'Describe a logo or graphic to generate...'
                  : heroMode === 'research'
                  ? 'Enter a ticker or topic to research...'
                  : 'Ask about a setup, market topic, or workflow...'
              }
              className="flex-1 bg-transparent px-3.5 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
            />
            <div className="flex items-center gap-1.5">
              <div className="hidden sm:inline-flex p-0.5 rounded-md bg-slate-100 dark:bg-slate-900">
                {(['chat', 'research', 'image'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setHeroMode(m)}
                    className={`px-2 py-1 rounded text-[11px] font-medium capitalize ${
                      heroMode === m
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-500'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
              <button
                type="submit"
                disabled={!quickPrompt.trim()}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 dark:bg-blue-600 text-white text-xs font-medium hover:opacity-90 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <span>Go</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          </form>

          <p className="text-[11px] text-slate-400">
            Educational technical analysis, not financial advice.
          </p>
        </div>
      </section>

      {/* Flagship Signature Capabilities */}
      <section aria-label="Featured capabilities" className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <button
          type="button"
          onClick={() => setActiveView('trading')}
          className="text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-blue-500/70 p-4 flex items-start gap-3.5 transition-colors"
        >
          <span className="inline-flex items-center justify-center w-9 h-9 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 shrink-0">
            <BarChart3 className="w-4 h-4" aria-hidden="true" />
          </span>
          <div className="space-y-0.5 min-w-0">
            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">Market Workspace</p>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              Fullscreen candlestick terminal, SMA/EMA/RSI/MACD, trendlines, watchlists &amp; live AI chart analyst.
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setActiveView('copilot')}
          className="text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-blue-500/70 p-4 flex items-start gap-3.5 transition-colors"
        >
          <span className="inline-flex items-center justify-center w-9 h-9 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 shrink-0">
            <Monitor className="w-4 h-4" aria-hidden="true" />
          </span>
          <div className="space-y-0.5 min-w-0">
            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">Dual-Screen Chart HUD</p>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              Sync live levels onto Monitor 2 or float over TradingView—even with instant live ticker data.
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setActiveView('tools')}
          className="text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-blue-500/70 p-4 flex items-start gap-3.5 transition-colors"
        >
          <span className="inline-flex items-center justify-center w-9 h-9 rounded-lg bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 shrink-0">
            <Calculator className="w-4 h-4" aria-hidden="true" />
          </span>
          <div className="space-y-0.5 min-w-0">
            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">Money &amp; Business Tools</p>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              Printable invoices, profit/margin calculator, MRR simulator &amp; ready-to-copy sales scripts.
            </p>
          </div>
        </button>
      </section>

      {/* Live Workspace Pulse Strip */}
      <section aria-label="Workspace overview metrics" className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <button
          type="button"
          onClick={() => setActiveView('chat')}
          className="text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-500/60 rounded-xl p-4 transition-colors"
        >
          <p className="text-xs text-slate-500 dark:text-slate-400">Saved Conversations</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
            {conversations.length}
          </p>
          <p className="text-xs text-blue-600 dark:text-blue-400 mt-1">Open Ask Anything →</p>
        </button>

        <button
          type="button"
          onClick={() => setActiveView('workflows')}
          className="text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-500/60 rounded-xl p-4 transition-colors"
        >
          <p className="text-xs text-slate-500 dark:text-slate-400">Open Action Steps</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
            {pendingStepsCount}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Across {workflows.length} workflows
          </p>
        </button>

        <button
          type="button"
          onClick={() => setActiveView('trading')}
          className="text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-500/60 rounded-xl p-4 transition-colors"
        >
          <p className="text-xs text-slate-500 dark:text-slate-400">Paper Journal P/L</p>
          <p
            className={`text-2xl font-bold font-mono tabular-nums mt-1 ${
              totalTradePnl >= 0
                ? 'text-green-600 dark:text-green-400'
                : 'text-red-600 dark:text-red-400'
            }`}
          >
            {totalTradePnl >= 0 ? '+' : '-'}${Math.abs(totalTradePnl).toFixed(2)}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
            {trades.length} logged trades
          </p>
        </button>

        <button
          type="button"
          onClick={() => setActiveView('hub')}
          className="text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-500/60 rounded-xl p-4 transition-colors"
        >
          <p className="text-xs text-slate-500 dark:text-slate-400">Notes, Email &amp; Ops</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
            {projects.length}
          </p>
          <p className="text-xs text-blue-600 dark:text-blue-400 mt-1">Open Client &amp; Notes Hub →</p>
        </button>
      </section>

      {/* 9 Workspaces Grid */}
      <section className="space-y-4">
        <div className="flex items-baseline justify-between">
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            Start with a workspace
          </h2>
          <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
            10 integrated workspaces · Press ⌘K to jump
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {LAUNCH_CARDS.map((card) => {
            const Icon = card.icon;
            const liveCount = getLiveCountLabel(card.id);
            return (
              <button
                key={card.id}
                type="button"
                onClick={() => setActiveView(card.id)}
                className="group text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-500/70 dark:hover:border-blue-500/70 hover:-translate-y-0.5 hover:shadow-md rounded-xl p-5 transition-all duration-150 flex flex-col justify-between gap-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center justify-center w-9 h-9 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 group-hover:bg-blue-600 group-hover:text-white transition-colors">
                      <Icon className="w-4 h-4" aria-hidden="true" />
                    </span>
                    <div className="flex items-center gap-2">
                      {liveCount && (
                        <span className="text-xs font-mono tabular-nums text-slate-400 dark:text-slate-500">
                          {liveCount}
                        </span>
                      )}
                      <ArrowRight
                        className="w-4 h-4 text-slate-400 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-transform group-hover:translate-x-0.5"
                        aria-hidden="true"
                      />
                    </div>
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
                <p className="text-xs text-slate-500 dark:text-slate-400 pt-2.5 border-t border-slate-100 dark:border-slate-800">
                  {card.example}
                </p>
              </button>
            );
          })}
        </div>
      </section>

      {/* Recent Workspace Activity */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-6 pt-4 border-t border-slate-200 dark:border-slate-800">
        <div className="space-y-2.5">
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

        <div className="space-y-2.5">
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
                    <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                      {done}/{w.steps.length}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>

        <div className="space-y-2.5">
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

      {/* Continuous Updates & Direct Creator Feedback Strip */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <span className="inline-flex items-center justify-center w-9 h-9 rounded-lg bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400 shrink-0">
            <Sparkles className="w-4 h-4" aria-hidden="true" />
          </span>
          <div className="space-y-0.5">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              BRIVS AI is actively updated &amp; continuously improved
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              New AI capabilities, trading labs, and quality upgrades ship regularly. Send ideas, requests, or feedback anytime to{' '}
              <a
                href={buildFeedbackMailto()}
                className="font-mono font-medium text-blue-600 dark:text-blue-400 hover:underline"
              >
                {FEEDBACK_EMAIL}
              </a>
              .
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(FEEDBACK_EMAIL);
                setCopiedFeedback(true);
                setTimeout(() => setCopiedFeedback(false), 2000);
              } catch {
                // Ignore clipboard denial
              }
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            {copiedFeedback ? (
              <Check className="w-3.5 h-3.5 text-green-600" aria-hidden="true" />
            ) : (
              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>{copiedFeedback ? 'Copied Email' : 'Copy Email'}</span>
          </button>
          <a
            href={buildFeedbackMailto()}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-medium hover:bg-blue-700 whitespace-nowrap"
          >
            <Mail className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Email Feedback</span>
          </a>
        </div>
      </section>
    </div>
  );
}
