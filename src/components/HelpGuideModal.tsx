import React, { useEffect, useMemo, useState } from 'react';
import { ArrowUpRight, BookOpen, Maximize2, Search, X } from 'lucide-react';
import {
  GUIDE_CATEGORIES,
  TOOL_GUIDES,
  type GuideCategory,
  type ToolGuideItem,
} from '../data/toolGuides';
import { useWorkspace } from '../context/WorkspaceContext';

export function HelpGuideModal() {
  const {
    helpOpen,
    helpTopic,
    closeHelp,
    setActiveView,
    setPendingTradingTab,
  } = useWorkspace();

  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<GuideCategory | 'All'>('All');
  const [selectedId, setSelectedId] = useState<string>('analyzer');
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!helpOpen) {
      setLightboxOpen(false);
      return;
    }
    if (helpTopic && TOOL_GUIDES.some((g) => g.id === helpTopic)) {
      setSelectedId(helpTopic);
      setCategory('All');
      setQuery('');
    }
  }, [helpOpen, helpTopic]);

  useEffect(() => {
    setLightboxOpen(false);
  }, [selectedId]);

  useEffect(() => {
    if (!helpOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (lightboxOpen) {
          setLightboxOpen(false);
        } else {
          closeHelp();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [helpOpen, lightboxOpen, closeHelp]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return TOOL_GUIDES.filter((item) => {
      if (category !== 'All' && item.category !== category) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.summary.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        item.steps.some((s) => s.toLowerCase().includes(q))
      );
    });
  }, [category, query]);

  const activeGuide: ToolGuideItem | null = useMemo(() => {
    if (filtered.length === 0) return null;
    return filtered.find((g) => g.id === selectedId) ?? filtered[0];
  }, [filtered, selectedId]);

  if (!helpOpen) return null;

  const activeImageSrc = activeGuide
    ? activeGuide.imageSrc || `/guides/${activeGuide.id}.jpg`
    : null;
  const showActiveImage =
    Boolean(activeImageSrc) && Boolean(activeGuide) && !failedImages[activeGuide!.id];

  const handleOpenTool = (guide: ToolGuideItem) => {
    if (guide.target.kind === 'tradingTab') {
      setPendingTradingTab(guide.target.tab);
      setActiveView('trading');
    } else {
      setActiveView(guide.target.view);
    }
    closeHelp();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="BRIVS AI Help and Tool Guides"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-slate-950/55 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) closeHelp();
      }}
    >
      <div className="w-full max-w-4xl max-h-[88vh] flex flex-col rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-200 dark:border-slate-800 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-700 dark:text-slate-200 shrink-0">
              <BookOpen className="w-4 h-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                Help &amp; Tool Guides
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                Visual walkthroughs with real app previews for every BRIVS desk
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close Help Guide"
            onClick={closeHelp}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Search & Category Filter */}
        <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shrink-0 bg-slate-50/70 dark:bg-slate-950/40">
          <div className="relative flex-1 max-w-sm">
            <Search
              className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search tools, features, or steps…"
              aria-label="Search tool guides"
              className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/40"
            />
          </div>

          <div
            role="group"
            aria-label="Guide category filter"
            className="flex items-center gap-1 p-0.5 rounded-lg bg-slate-200/70 dark:bg-slate-800 overflow-x-auto max-w-full"
          >
            {GUIDE_CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium whitespace-nowrap transition-colors ${
                  category === cat
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {cat === 'TradingView & Account' ? 'TV & Account' : cat}
              </button>
            ))}
          </div>
        </div>

        {/* Body: List + Detail */}
        <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-[260px_1fr] overflow-hidden">
          {/* Left Guide Selector */}
          <nav
            aria-label="Tool guide topics"
            className="border-b md:border-b-0 md:border-r border-slate-200 dark:border-slate-800 overflow-y-auto p-2.5 space-y-0.5 max-h-48 md:max-h-none"
          >
            {filtered.length === 0 ? (
              <p className="px-3 py-6 text-xs text-slate-500 dark:text-slate-400 text-center">
                No matching guides.
              </p>
            ) : (
              filtered.map((item) => {
                const isSelected = activeGuide?.id === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedId(item.id)}
                    className={`w-full text-left px-3 py-2 rounded-lg transition-colors ${
                      isSelected
                        ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                        : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/50 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    <p className="text-xs font-semibold truncate">{item.title}</p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {item.category}
                    </p>
                  </button>
                );
              })
            )}
          </nav>

          {/* Right Guide Detail */}
          <div className="overflow-y-auto p-5 sm:p-6">
            {activeGuide ? (
              <div className="space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="space-y-1">
                    <p className="text-[11px] font-medium text-blue-600 dark:text-blue-400">
                      {activeGuide.category}
                    </p>
                    <h3 className="text-xl font-bold text-slate-900 dark:text-slate-100">
                      {activeGuide.title}
                    </h3>
                    <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                      {activeGuide.summary}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleOpenTool(activeGuide)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium hover:opacity-90 whitespace-nowrap shrink-0 self-start"
                  >
                    <span>Open Tool</span>
                    <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>

                {/* App Screenshot Preview */}
                {showActiveImage && activeImageSrc && (
                  <figure className="space-y-1.5">
                    <button
                      type="button"
                      onClick={() => setLightboxOpen(true)}
                      aria-label={`Enlarge ${activeGuide.title} screenshot`}
                      className="group relative block w-full overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-950 shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-600/50"
                    >
                      <img
                        key={activeImageSrc}
                        src={activeImageSrc}
                        alt={activeGuide.imageAlt || `${activeGuide.title} inside BRIVS AI`}
                        loading="lazy"
                        onError={() =>
                          setFailedImages((prev) => ({ ...prev, [activeGuide.id]: true }))
                        }
                        className="w-full aspect-video object-cover object-top transition-transform duration-200 group-hover:scale-[1.01]"
                      />
                      <span className="absolute bottom-2.5 right-2.5 inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-950/75 text-white text-[11px] font-medium backdrop-blur-xs opacity-90 group-hover:opacity-100">
                        <Maximize2 className="w-3 h-3" aria-hidden="true" />
                        <span>Click to enlarge</span>
                      </span>
                    </button>
                    <figcaption className="text-[11px] text-slate-500 dark:text-slate-400">
                      Preview from BRIVS AI — {activeGuide.title}
                    </figcaption>
                  </figure>
                )}

                <div className="space-y-2.5 pt-4 border-t border-slate-200 dark:border-slate-800">
                  <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    How to use it
                  </h4>
                  <ol className="space-y-2.5">
                    {activeGuide.steps.map((step, idx) => (
                      <li key={idx} className="flex items-start gap-3 text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                        <span className="w-5 h-5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] font-mono tabular-nums font-semibold text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0 mt-0.5">
                          {idx + 1}
                        </span>
                        <span>{step}</span>
                      </li>
                    ))}
                  </ol>
                </div>

                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 p-4 space-y-1">
                  <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Practical tip
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    {activeGuide.tip}
                  </p>
                </div>

                {activeGuide.planNote && (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                    <span className="font-semibold text-slate-700 dark:text-slate-300">Plan access:</span>{' '}
                    {activeGuide.planNote}
                  </p>
                )}
              </div>
            ) : (
              <div className="py-12 text-center space-y-1">
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  No tool guide found
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Try clearing your search or choosing All categories.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Fullscreen Screenshot Lightbox */}
      {lightboxOpen && activeGuide && showActiveImage && activeImageSrc && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`${activeGuide.title} enlarged screenshot`}
          className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-950/85 backdrop-blur-xs"
          onClick={() => setLightboxOpen(false)}
        >
          <div
            className="relative max-w-6xl w-full space-y-2.5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 text-white">
              <p className="text-sm font-semibold truncate">
                {activeGuide.title}
              </p>
              <button
                type="button"
                aria-label="Close enlarged screenshot"
                onClick={() => setLightboxOpen(false)}
                className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <img
              src={activeImageSrc}
              alt={activeGuide.imageAlt || `${activeGuide.title} enlarged preview`}
              className="w-full max-h-[82vh] object-contain rounded-xl border border-white/15 bg-slate-900 shadow-2xl"
            />
          </div>
        </div>
      )}
    </div>
  );
}
