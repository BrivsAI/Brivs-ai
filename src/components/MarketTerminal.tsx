import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  BarChart2,
  Bookmark,
  BookmarkCheck,
  CandlestickChart,
  ChevronRight,
  Crosshair,
  Loader2,
  Maximize2,
  Minimize2,
  Minus,
  PanelLeft,
  PanelRight,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Share2,
  ShieldAlert,
  SlidersHorizontal,
  Smartphone,
  TrendingUp,
  Undo2,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { authFetch } from '../utils/apiClient';
import {
  buildLocalChartFallbackAnalysis,
  buildStructuredChartContext,
  clampPeriod,
  clampViewport,
  computeChartSeries,
  DEFAULT_INDICATOR_SETTINGS,
  formatAssetPrice,
  formatChartPrice,
  formatCompactVolume,
  inferAssetBadge,
  loadTerminalState,
  normalizeSymbolInput,
  QUICK_MARKET_CATEGORIES,
  saveTerminalState,
  TIMEFRAME_PRESETS,
  zoomViewportAtIndex,
  type ChartDrawing,
  type ChartPresetId,
  type ChartStyle,
  type ChartViewport,
  type DrawingTool,
  type IndicatorSettings,
} from '../utils/chartMath';
import {
  analyzeMarketData,
  parseMarketCsv,
  SAMPLE_MARKET_CSV,
  type MarketAnalysisSummary,
  type MarketCandle,
} from '../utils/tradingEngine';
import { InteractiveMarketCanvas } from './InteractiveMarketCanvas';
import { MarkdownContent } from './MarkdownContent';
import { StructuredChartCard, type StructuredChartPayload } from './StructuredChartCard';
import { UpgradePrompt } from './UpgradePrompt';
import { getPlanConfig, nextUpgradeTier, normalizePlanKey, type PaidPlanTier } from '../../shared/plans';
import { SAMPLE_DEMO_ANALYSIS, SAMPLE_DEMO_SYMBOL } from '../data/sampleAnalysis';
import { downloadAnalysisShareCard, extractHighlightsFromMarkdown } from '../utils/shareAnalysisCard';
import {
  compareAnalysisSnapshots,
  loadAnalysisSnapshots,
  saveAnalysisSnapshot,
  type AnalysisDiffResult,
} from '../utils/analysisDiff';
import { buildChallengeCounterArgument, computePreviousDayLevels } from '../utils/chartLevels';

interface SearchResult {
  symbol: string;
  name: string;
  type: string;
  exchange: string;
}

interface WatchlistQuote {
  symbol: string;
  price: number | null;
  dayChangePct: number | null;
  sparkline?: number[];
  ok: boolean;
}

interface AiMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  meta?: string;
  structured?: StructuredChartPayload;
  cached?: boolean;
  fallbackReason?: string;
  latencyMs?: number;
  diff?: AnalysisDiffResult;
  isChallenge?: boolean;
  presetUsed?: AiPreset;
  questionUsed?: string;
}

function MiniSparkline({ values, positive }: { values: number[]; positive: boolean }) {
  if (!values || values.length < 2) {
    return (
      <div className="h-6 w-full flex items-center">
        <div className="w-full h-px bg-slate-200 dark:bg-slate-700" />
      </div>
    );
  }
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = Math.max(0.0001, max - min);
  const w = 96;
  const h = 24;
  const pts = values
    .map((v, idx) => {
      const x = (idx / (values.length - 1)) * w;
      const y = h - 2 - ((v - min) / span) * (h - 4);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  const stroke = positive ? '#10b981' : '#ef4444';
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-6 overflow-visible" aria-hidden="true">
      <polyline
        fill="none"
        stroke={stroke}
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={pts}
      />
    </svg>
  );
}

type AiPreset = 'explain_move' | 'compare_timeframes' | 'summarize_trend' | 'key_levels' | 'custom';

interface MarketTerminalProps {
  onSummaryChange?: (summary: MarketAnalysisSummary | null, symbol: string) => void;
  externalSymbol?: string;
  onSwitchTab?: (tab: 'backtest' | 'scanner' | 'trackrecord') => void;
  onOpenTrackRecord?: () => void;
}

export function MarketTerminal({ onSummaryChange, externalSymbol, onSwitchTab, onOpenTrackRecord }: MarketTerminalProps) {
  const { theme, incrementUsage, plan, serverTier, isAdmin, user, analysesUsed, setActiveView, logAnalysisCall } = useWorkspace();
  const isDark = theme === 'dark' || theme === 'oled';
  const planKey = isAdmin ? 'Admin' : normalizePlanKey(serverTier !== 'Guest' ? serverTier : plan);
  const planCfg = getPlanConfig(planKey);

  const initial = useMemo(() => loadTerminalState(), []);

  const [watchlist, setWatchlist] = useState<string[]>(initial.watchlist);
  const [watchlistQuotes, setWatchlistQuotes] = useState<Record<string, WatchlistQuote>>({});
  const [isRefreshingWatchlist, setIsRefreshingWatchlist] = useState(false);
  const [newWatchSymbol, setNewWatchSymbol] = useState('');

  const [activeSymbol, setActiveSymbol] = useState<string>(externalSymbol || initial.activeSymbol);
  const [shortName, setShortName] = useState<string>('');
  const [liveMeta, setLiveMeta] = useState<{
    price: number;
    changePct: number;
    currency: string;
    exchange: string;
  } | null>(null);
  const [timeframeId, setTimeframeId] = useState<ChartPresetId>(initial.timeframeId);
  const [chartStyle, setChartStyle] = useState<ChartStyle>(initial.chartStyle);
  const [indicators, setIndicators] = useState<IndicatorSettings>(initial.indicators);
  const [drawingsBySymbol, setDrawingsBySymbol] = useState<Record<string, ChartDrawing[]>>(
    initial.drawingsBySymbol
  );
  const [drawingTool, setDrawingTool] = useState<DrawingTool>('cursor');

  const [aiPanelOpen, setAiPanelOpen] = useState<boolean>(() =>
    typeof window !== 'undefined' && window.innerWidth < 1024 ? false : initial.aiPanelOpen
  );
  const [watchlistOpen, setWatchlistOpen] = useState<boolean>(initial.watchlistOpen);
  const [indicatorsOpen, setIndicatorsOpen] = useState(false);
  const [showPrevDayLevels, setShowPrevDayLevels] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [mobileLandscape, setMobileLandscape] = useState(false);
  const [saveStamp, setSaveStamp] = useState<string>('Saved locally');

  // Symbol Search
  const [searchQuery, setSearchQuery] = useState(externalSymbol || initial.activeSymbol);
  const [searchResults, setSearchResults] = useState<SearchResult[]>([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [isSearching, setIsSearching] = useState(false);

  // Market Candles & Viewport
  const [candles, setCandles] = useState<MarketCandle[]>([]);
  const [isLoadingChart, setIsLoadingChart] = useState(false);
  const [chartError, setChartError] = useState<string | null>(null);
  const [viewport, setViewport] = useState<ChartViewport>({ startIndex: 0, visibleCount: 80 });
  const [hoveredInfo, setHoveredInfo] = useState<{ bar: MarketCandle; index: number } | null>(null);

  // AI Chart Assistant
  const [aiMessagesBySymbol, setAiMessagesBySymbol] = useState<Record<string, AiMessage[]>>({});
  const [aiInput, setAiInput] = useState('');
  const [isAiBusy, setIsAiBusy] = useState(false);
  const [quotaInfo, setQuotaInfo] = useState<{ used: number; limit: number; remaining: number } | null>(null);
  const [limitPrompt, setLimitPrompt] = useState<{ title: string; detail: string; upgradeTier?: PaidPlanTier | null } | null>(null);
  const [staleAsOf, setStaleAsOf] = useState<string | null>(null);
  const [isLivePolling, setIsLivePolling] = useState(true);
  const [isRefreshingLive, setIsRefreshingLive] = useState(false);
  const [lastTickAt, setLastTickAt] = useState<number | null>(null);
  const candlesLengthRef = useRef(0);
  const isFetchingRef = useRef(false);
  const [trackStats, setTrackStats] = useState<{
    totalLogged: number;
    scoredDirectional: number;
    hits: number;
    misses: number;
    hitRatePct: number | null;
  } | null>(null);
  const autoStarterDoneRef = useRef(false);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const searchWrapRef = useRef<HTMLDivElement | null>(null);
  const indicatorsWrapRef = useRef<HTMLDivElement | null>(null);
  const aiScrollRef = useRef<HTMLDivElement | null>(null);

  const activePreset = useMemo(
    () => TIMEFRAME_PRESETS.find((p) => p.id === timeframeId) ?? TIMEFRAME_PRESETS[3],
    [timeframeId]
  );

  const activeDrawings = useMemo(
    () => drawingsBySymbol[activeSymbol.toUpperCase()] ?? [],
    [drawingsBySymbol, activeSymbol]
  );

  const prevDayLevels = useMemo(() => computePreviousDayLevels(candles), [candles]);

  const canvasDrawings = useMemo<ChartDrawing[]>(() => {
    if (!showPrevDayLevels || !prevDayLevels) return activeDrawings;
    const autoLines: ChartDrawing[] = [
      {
        id: '__pdh__',
        type: 'hline',
        price: prevDayLevels.pdh,
        label: `PDH $${prevDayLevels.pdh.toFixed(2)}`,
        color: '#2563eb',
      },
      {
        id: '__pdc__',
        type: 'hline',
        price: prevDayLevels.pdc,
        label: `PDC $${prevDayLevels.pdc.toFixed(2)}`,
        color: '#64748b',
      },
      {
        id: '__pdl__',
        type: 'hline',
        price: prevDayLevels.pdl,
        label: `PDL $${prevDayLevels.pdl.toFixed(2)}`,
        color: '#dc2626',
      },
    ];
    return [...autoLines, ...activeDrawings];
  }, [activeDrawings, prevDayLevels, showPrevDayLevels]);

  const computedSeries = useMemo(
    () => computeChartSeries(candles, indicators),
    [candles, indicators]
  );

  const activeMessages = useMemo(
    () => aiMessagesBySymbol[activeSymbol.toUpperCase()] ?? [],
    [aiMessagesBySymbol, activeSymbol]
  );

  // Persist watchlist, chart settings, and drawings
  useEffect(() => {
    saveTerminalState({
      watchlist,
      activeSymbol,
      timeframeId,
      chartStyle,
      indicators,
      drawingsBySymbol,
      aiPanelOpen:
        typeof window !== 'undefined' && window.innerWidth < 1024
          ? initial.aiPanelOpen
          : aiPanelOpen,
      watchlistOpen,
    });
    const t = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    setSaveStamp(`Saved ${t}`);
  }, [watchlist, activeSymbol, timeframeId, chartStyle, indicators, drawingsBySymbol, aiPanelOpen, watchlistOpen, initial.aiPanelOpen]);

  // Fetch OHLCV chart data (supports silent background live ticks preserving zoom/pan)
  const fetchChartData = useCallback(
    async (symbolRaw: string, presetId: ChartPresetId, options?: { silent?: boolean }) => {
      const silent = Boolean(options?.silent);
      const symbol = normalizeSymbolInput(symbolRaw);
      if (!symbol) return;
      if (silent && isFetchingRef.current) return;
      const preset = TIMEFRAME_PRESETS.find((p) => p.id === presetId) ?? TIMEFRAME_PRESETS[3];
      isFetchingRef.current = true;
      if (silent) {
        setIsRefreshingLive(true);
      } else {
        setIsLoadingChart(true);
        setChartError(null);
        setHoveredInfo(null);
      }
      try {
        const res = await fetch(
          `/api/market/chart?symbol=${encodeURIComponent(symbol)}&range=${encodeURIComponent(preset.range)}&interval=${encodeURIComponent(preset.interval)}`
        );
        const data = (await res.json()) as {
          symbol?: string;
          shortName?: string;
          currency?: string;
          exchangeName?: string;
          regularMarketPrice?: number;
          regularMarketChangePercent?: number;
          candles?: MarketCandle[];
          fetchedAt?: string;
          stale?: boolean;
          staleAsOf?: string;
          error?: string;
        };
        if (!res.ok || !Array.isArray(data.candles) || data.candles.length < 5) {
          throw new Error(data.error || `Could not load ${symbol} (${preset.label}).`);
        }
        const resolvedSym = data.symbol || symbol;
        const nextCandles = data.candles;
        const prevLen = candlesLengthRef.current;
        candlesLengthRef.current = nextCandles.length;
        setActiveSymbol(resolvedSym);
        if (!silent) {
          setSearchQuery(resolvedSym);
        }
        setShortName(data.shortName || resolvedSym);
        setStaleAsOf(data.stale ? data.staleAsOf || 'cached' : null);
        setLastTickAt(data.fetchedAt ? Date.parse(data.fetchedAt) || Date.now() : Date.now());
        setLiveMeta({
          price: data.regularMarketPrice ?? nextCandles[nextCandles.length - 1].close,
          changePct: data.regularMarketChangePercent ?? 0,
          currency: data.currency || 'USD',
          exchange: data.exchangeName || '',
        });
        setCandles(nextCandles);
        if (silent) {
          setViewport((prev) => {
            const anchoredRight = prevLen === 0 || prev.startIndex + prev.visibleCount >= prevLen - 1;
            const targetStart = anchoredRight
              ? Math.max(0, nextCandles.length - prev.visibleCount)
              : prev.startIndex;
            return clampViewport(nextCandles.length, targetStart, prev.visibleCount);
          });
        } else {
          setViewport(
            clampViewport(
              nextCandles.length,
              Math.max(0, nextCandles.length - 95),
              Math.min(95, nextCandles.length)
            )
          );
        }

        const summary = analyzeMarketData(nextCandles, `${resolvedSym} · ${preset.label}`);
        onSummaryChange?.(summary, resolvedSym);
        if (!silent) {
          void authFetch(`/api/market/track-record?symbol=${encodeURIComponent(resolvedSym)}`)
            .then((r) => (r.ok ? r.json() : null))
            .then((tr: { totalLogged?: number; scoredDirectional?: number; hits?: number; misses?: number; hitRatePct?: number | null } | null) => {
              if (tr && typeof tr.totalLogged === 'number') {
                setTrackStats({
                  totalLogged: tr.totalLogged,
                  scoredDirectional: tr.scoredDirectional ?? 0,
                  hits: tr.hits ?? 0,
                  misses: tr.misses ?? 0,
                  hitRatePct: tr.hitRatePct ?? null,
                });
              }
            })
            .catch(() => {});
        }
      } catch (err) {
        if (!silent) {
          setChartError(err instanceof Error ? err.message : 'Market data unavailable right now.');
        }
      } finally {
        isFetchingRef.current = false;
        if (silent) {
          setIsRefreshingLive(false);
        } else {
          setIsLoadingChart(false);
        }
      }
    },
    [onSummaryChange]
  );

  // Initial chart load (supports ?start=spy 1-click starter path)
  useEffect(() => {
    const startParam =
      typeof window !== 'undefined'
        ? new URLSearchParams(window.location.search).get('start')?.toLowerCase()
        : null;
    if (externalSymbol) {
      setActiveSymbol(externalSymbol);
      void fetchChartData(externalSymbol, timeframeId);
    } else if (startParam === 'spy') {
      setActiveSymbol('SPY');
      setTimeframeId('1D');
      setAiPanelOpen(true);
      void fetchChartData('SPY', '1D');
    } else {
      void fetchChartData(activeSymbol, timeframeId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Refresh live quota snapshot whenever auth state, admin role, or plan changes
  useEffect(() => {
    if (isAdmin || serverTier === 'Admin') {
      setQuotaInfo(null);
      setLimitPrompt(null);
      return;
    }
    let cancelled = false;
    void authFetch('/api/billing/me')
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { isAdmin?: boolean; analysesUsed?: number; monthlyAnalyses?: number; analysesRemaining?: number | null } | null) => {
        if (cancelled || !d) return;
        if (d.isAdmin) {
          setQuotaInfo(null);
          setLimitPrompt(null);
          return;
        }
        if (typeof d.monthlyAnalyses === 'number') {
          setQuotaInfo({
            used: d.analysesUsed ?? 0,
            limit: d.monthlyAnalyses,
            remaining:
              typeof d.analysesRemaining === 'number'
                ? d.analysesRemaining
                : Math.max(0, d.monthlyAnalyses - (d.analysesUsed ?? 0)),
          });
          setLimitPrompt(null);
        }
      })
      .catch(() => {
        // Fallback to local context count
      });
    return () => {
      cancelled = true;
    };
  }, [user?.uid, isAdmin, serverTier, plan]);

  // Refresh watchlist quotes via existing /api/market/scanner
  const refreshWatchlist = useCallback(async (symbolsToLoad?: string[]) => {
    const syms = (symbolsToLoad ?? watchlist).slice(0, 10);
    if (syms.length === 0) return;
    setIsRefreshingWatchlist(true);
    try {
      const res = await fetch(`/api/market/scanner?symbols=${encodeURIComponent(syms.join(','))}`);
      const data = (await res.json()) as {
        rows?: Array<{
          symbol: string;
          price: number | null;
          dayChangePct: number | null;
          sparkline?: number[];
          ok: boolean;
        }>;
      };
      if (res.ok && Array.isArray(data.rows)) {
        const next: Record<string, WatchlistQuote> = {};
        data.rows.forEach((r) => {
          next[r.symbol.toUpperCase()] = {
            symbol: r.symbol,
            price: r.price,
            dayChangePct: r.dayChangePct,
            sparkline: Array.isArray(r.sparkline) ? r.sparkline : undefined,
            ok: r.ok,
          };
        });
        setWatchlistQuotes((prev) => ({ ...prev, ...next }));
      }
    } catch {
      // Quiet fallback; keep previous quotes
    } finally {
      setIsRefreshingWatchlist(false);
    }
  }, [watchlist]);

  useEffect(() => {
    void refreshWatchlist(watchlist);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Live auto-refresh polling (intraday 25s, daily+ 45s; pauses when tab hidden or user pauses)
  useEffect(() => {
    if (!isLivePolling || !activeSymbol || activeSymbol === 'SAMPLE') return;
    const isIntraday = timeframeId === '5m' || timeframeId === '15m' || timeframeId === '1H';
    const intervalMs = isIntraday ? 25_000 : 45_000;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void fetchChartData(activeSymbol, timeframeId, { silent: true });
      }
    }, intervalMs);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void fetchChartData(activeSymbol, timeframeId, { silent: true });
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [activeSymbol, fetchChartData, isLivePolling, timeframeId]);

  // Debounced live symbol search
  useEffect(() => {
    if (!searchOpen) return;
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      setSearchResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      setIsSearching(true);
      try {
        const res = await fetch(`/api/market/search?q=${encodeURIComponent(trimmed)}`);
        const data = (await res.json()) as { results?: SearchResult[] };
        if (res.ok && Array.isArray(data.results)) {
          setSearchResults(data.results);
        }
      } catch {
        setSearchResults([]);
      } finally {
        setIsSearching(false);
      }
    }, 220);
    return () => clearTimeout(timer);
  }, [searchQuery, searchOpen]);

  // Close dropdowns on outside click
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (searchWrapRef.current && !searchWrapRef.current.contains(e.target as Node)) {
        setSearchOpen(false);
      }
      if (indicatorsWrapRef.current && !indicatorsWrapRef.current.contains(e.target as Node)) {
        setIndicatorsOpen(false);
      }
    };
    window.addEventListener('mousedown', onClick);
    return () => window.removeEventListener('mousedown', onClick);
  }, []);

  // Fullscreen & Escape key support (works with both native Fullscreen API and CSS fallback)
  useEffect(() => {
    const onFsChange = () => {
      const nativeActive = Boolean(document.fullscreenElement);
      if (!nativeActive && isFullscreen && rootRef.current) {
        // Keep in sync when user exits native fullscreen via browser UI/Esc
        setIsFullscreen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (indicatorsOpen) {
          setIndicatorsOpen(false);
          return;
        }
        if (searchOpen) {
          setSearchOpen(false);
          return;
        }
        if (drawingTool !== 'cursor') {
          setDrawingTool('cursor');
          return;
        }
        if (mobileLandscape) {
          setMobileLandscape(false);
          return;
        }
        if (isFullscreen) {
          setIsFullscreen(false);
          if (document.fullscreenElement) {
            void document.exitFullscreen().catch(() => {});
          }
        }
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [drawingTool, indicatorsOpen, isFullscreen, mobileLandscape, searchOpen]);

  const toggleFullscreen = async () => {
    if (isFullscreen) {
      setIsFullscreen(false);
      setMobileLandscape(false);
      if (document.fullscreenElement) {
        await document.exitFullscreen().catch(() => {});
      }
      return;
    }
    setIsFullscreen(true);
    if (rootRef.current?.requestFullscreen) {
      await rootRef.current.requestFullscreen().catch(() => {
        // CSS viewport-fixed fullscreen already active as seamless fallback
      });
    }
  };

  const handleSelectSymbol = (sym: string) => {
    const norm = normalizeSymbolInput(sym);
    if (!norm) return;
    setSearchOpen(false);
    setSearchQuery(norm);
    void fetchChartData(norm, timeframeId);
  };

  const handleSelectTimeframe = (nextTf: ChartPresetId) => {
    setTimeframeId(nextTf);
    void fetchChartData(activeSymbol, nextTf);
  };

  const handleToggleWatchlistSymbol = (sym: string) => {
    const norm = normalizeSymbolInput(sym);
    if (!norm) return;
    setWatchlist((prev) => {
      if (prev.includes(norm)) return prev.filter((s) => s !== norm);
      const updated = [norm, ...prev].slice(0, 20);
      void refreshWatchlist([norm]);
      return updated;
    });
  };

  const handleAddDrawing = (drawing: ChartDrawing) => {
    const key = activeSymbol.toUpperCase();
    setDrawingsBySymbol((prev) => ({
      ...prev,
      [key]: [...(prev[key] ?? []), drawing],
    }));
    if (drawing.type === 'hline') {
      setDrawingTool('cursor');
    }
  };

  const handleUndoDrawing = () => {
    const key = activeSymbol.toUpperCase();
    setDrawingsBySymbol((prev) => {
      const list = prev[key] ?? [];
      if (list.length === 0) return prev;
      return { ...prev, [key]: list.slice(0, -1) };
    });
  };

  const handleClearDrawings = () => {
    const key = activeSymbol.toUpperCase();
    setDrawingsBySymbol((prev) => ({ ...prev, [key]: [] }));
  };

  const handlePlotAutoLevels = () => {
    const key = activeSymbol.toUpperCase();
    const lastPrice = candles[candles.length - 1]?.close;
    if (!lastPrice || !Number.isFinite(lastPrice)) return;

    const rawCandidates = [
      ...computedSeries.swingSupport,
      ...computedSeries.swingResistance,
    ]
      .filter((p) => Number.isFinite(p) && p > 0)
      .filter((p) => Math.abs(p - lastPrice) / lastPrice >= 0.0035)
      .sort((a, b) => a - b);

    // Deduplicate levels within 0.65% of one another
    const deduped: number[] = [];
    for (const p of rawCandidates) {
      if (deduped.length === 0 || Math.abs(p - deduped[deduped.length - 1]) / lastPrice >= 0.0065) {
        deduped.push(p);
      }
    }

    const supports = deduped.filter((p) => p < lastPrice).slice(-3);
    const resistances = deduped.filter((p) => p > lastPrice).slice(0, 3);

    const levels: ChartDrawing[] = [
      ...supports.map((p, i) => ({
        id: `auto_sup_${Date.now()}_${i}`,
        type: 'hline' as const,
        price: p,
        label: `Support ${formatAssetPrice(p, activeSymbol, liveMeta?.currency)}`,
        color: '#16a34a',
      })),
      ...resistances.map((p, i) => ({
        id: `auto_res_${Date.now()}_${i}`,
        type: 'hline' as const,
        price: p,
        label: `Resist ${formatAssetPrice(p, activeSymbol, liveMeta?.currency)}`,
        color: '#dc2626',
      })),
    ];
    if (levels.length === 0) return;
    // Replace previous auto-plotted levels while keeping any user-drawn lines
    setDrawingsBySymbol((prev) => ({
      ...prev,
      [key]: [
        ...(prev[key] ?? []).filter((d) => !d.id.startsWith('auto_')),
        ...levels,
      ],
    }));
  };

  const handleCsvUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = parseMarketCsv(String(reader.result || ''));
        const label = file.name.replace(/\.(csv|txt)$/i, '').toUpperCase().slice(0, 14) || 'CSV';
        setActiveSymbol(label);
        setShortName(`Imported CSV (${file.name})`);
        setCandles(parsed);
        setLiveMeta({
          price: parsed[parsed.length - 1].close,
          changePct: Number(
            (((parsed[parsed.length - 1].close - parsed[Math.max(0, parsed.length - 2)].close) /
              parsed[Math.max(0, parsed.length - 2)].close) *
              100).toFixed(2)
          ),
          currency: 'USD',
          exchange: 'CSV',
        });
        setViewport(clampViewport(parsed.length, Math.max(0, parsed.length - 95), Math.min(95, parsed.length)));
        onSummaryChange?.(analyzeMarketData(parsed, label), label);
      } catch (err) {
        setChartError(err instanceof Error ? err.message : 'Unable to parse CSV file.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleLoadSample = () => {
    const parsed = parseMarketCsv(SAMPLE_MARKET_CSV);
    setActiveSymbol('SAMPLE');
    setSearchQuery('SAMPLE');
    setShortName('Offline Demo Dataset');
    setCandles(parsed);
    setChartError(null);
    setLiveMeta({
      price: parsed[parsed.length - 1].close,
      changePct: Number(
        (((parsed[parsed.length - 1].close - parsed[parsed.length - 2].close) /
          parsed[parsed.length - 2].close) *
          100).toFixed(2)
      ),
      currency: 'USD',
      exchange: 'DEMO',
    });
    setViewport(clampViewport(parsed.length, 0, parsed.length));
    onSummaryChange?.(analyzeMarketData(parsed, 'SAMPLE'), 'SAMPLE');
  };

  // Structured AI Chart Assistant
  const runChartAi = async (preset: AiPreset, customQuestion?: string, skipCache = false) => {
    if (candles.length < 5 || isAiBusy) return;
    setAiPanelOpen(true);
    setLimitPrompt(null);
    setIsAiBusy(true);

    const presetLabels: Record<AiPreset, string> = {
      explain_move: 'Explain this move',
      compare_timeframes: 'Compare timeframes',
      summarize_trend: 'Summarize the trend',
      key_levels: 'Identify key levels',
      custom: customQuestion?.trim() || 'Analyze this chart',
    };

    const userText = preset === 'custom' ? presetLabels.custom : presetLabels[preset];
    const symKey = activeSymbol.toUpperCase();
    if (!skipCache) {
      const userMsg: AiMessage = {
        id: `u_${Date.now()}`,
        role: 'user',
        content: userText,
        meta: `${activeSymbol} · ${activePreset.label}`,
      };
      setAiMessagesBySymbol((prev) => ({
        ...prev,
        [symKey]: [...(prev[symKey] ?? []), userMsg],
      }));
    }
    if (preset === 'custom') setAiInput('');

    let compareTimeframes: Array<{
      label: string;
      latestClose: number;
      periodChangePct: number;
      rsi14: number | null;
      sma20: number | null;
      sma50: number | null;
      volumeRatio: number;
      trendContext: string;
    }> = [];

    if (preset === 'compare_timeframes' && activeSymbol !== 'SAMPLE') {
      const compareSet = [
        { label: '1H (1M)', range: '1mo', interval: '1h' },
        { label: '1D (6M)', range: '6mo', interval: '1d' },
        { label: '1W (2Y)', range: '2y', interval: '1wk' },
      ];
      const fetched = await Promise.all(
        compareSet.map(async (tf) => {
          try {
            const r = await fetch(
              `/api/market/chart?symbol=${encodeURIComponent(activeSymbol)}&range=${tf.range}&interval=${tf.interval}`
            );
            const d = (await r.json()) as { candles?: MarketCandle[] };
            if (!r.ok || !Array.isArray(d.candles) || d.candles.length < 5) return null;
            const s = analyzeMarketData(d.candles, `${activeSymbol} ${tf.label}`);
            return {
              label: tf.label,
              latestClose: s.latestClose,
              periodChangePct: s.periodChangePct,
              rsi14: s.rsi14,
              sma20: s.sma20,
              sma50: s.sma50,
              volumeRatio: s.volumeRatio,
              trendContext: s.trendContext,
            };
          } catch {
            return null;
          }
        })
      );
      compareTimeframes = fetched.filter((x): x is NonNullable<typeof x> => x !== null);
    }

    const payload = buildStructuredChartContext({
      symbol: activeSymbol,
      timeframeLabel: `${activePreset.label} (${activePreset.description})`,
      chartStyle,
      series: computedSeries,
      settings: indicators,
      viewport,
      drawings: activeDrawings,
    });

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 14000);
    try {
      const res = await authFetch('/api/ai/chart-assistant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          ...payload,
          actionPreset: preset,
          question: customQuestion?.trim() || '',
          compareTimeframes,
          skipCache,
        }),
      });
      window.clearTimeout(timeoutId);
      const data = (await res.json()) as {
        reply?: string;
        structured?: StructuredChartPayload;
        provider?: string;
        dataAsOf?: string;
        cached?: boolean;
        latencyMs?: number;
        fallbackUsed?: boolean;
        fallbackReason?: string;
        usage?: { used: number; limit: number; remaining: number };
        code?: string;
        upgradeTier?: PaidPlanTier | null;
        reason?: string;
        error?: string;
      };

      if (res.status === 402 || res.status === 429 || data.code === 'LIMIT_REACHED' || data.code === 'DAILY_CAP') {
        setLimitPrompt({
          title:
            data.code === 'DAILY_CAP'
              ? 'Daily fair-use cap reached'
              : 'Monthly analysis limit reached',
          detail: data.error || data.reason || planCfg.upgradeCopy,
          upgradeTier: data.upgradeTier ?? nextUpgradeTier(planKey),
        });
        return;
      }

      if (!res.ok || (!data.reply && !data.structured)) {
        throw new Error(data.error || 'AI chart analyst is momentarily busy.');
      }

      if (data.usage) setQuotaInfo(data.usage);

      let analysisDiff: AnalysisDiffResult | undefined;
      if (data.structured) {
        const lastPrice =
          candles.length > 0 ? candles[candles.length - 1].close : liveMeta?.price ?? 0;
        const snapshots = loadAnalysisSnapshots();
        const prevSnap = snapshots[symKey] ?? null;
        const nextSnap = {
          symbol: symKey,
          timeframe: activePreset.label,
          bias: data.structured.bias,
          confidence: data.structured.confidence.level,
          price: lastPrice,
          levels: data.structured.keyLevels.map((l) => l.price),
          timestamp: new Date().toISOString(),
        };
        analysisDiff = compareAnalysisSnapshots(prevSnap, nextSnap);
        saveAnalysisSnapshot(nextSnap);
      }

      setAiMessagesBySymbol((prev) => ({
        ...prev,
        [symKey]: [
          ...(prev[symKey] ?? []),
          {
            id: `a_${Date.now()}`,
            role: 'assistant',
            content: data.reply || '',
            structured: data.structured,
            cached: data.cached,
            fallbackReason: data.fallbackReason,
            latencyMs: data.latencyMs,
            diff: analysisDiff,
            presetUsed: preset,
            questionUsed: customQuestion,
            meta: `${payload.dateRange.barCount} bars · ${activePreset.label}${data.cached ? ' · cached' : ''}`,
          },
        ],
      }));
      if (!data.cached && data.structured) {
        const lastClose =
          candles.length > 0 ? candles[candles.length - 1].close : liveMeta?.price ?? 0;
        if (lastClose > 0) {
          void logAnalysisCall({
            symbol: activeSymbol,
            timeframe: activePreset.label,
            analyzedAt: new Date().toISOString(),
            dataAsOf: data.dataAsOf || payload.dateRange.end || new Date().toISOString().slice(0, 10),
            entryClose: lastClose,
            bias: data.structured.bias,
            confidence: data.structured.confidence.level,
            provider: data.provider || (data.fallbackUsed ? 'quant_fallback' : 'ai'),
          });
        }
      }
      if (!data.cached && !data.fallbackUsed) {
        await incrementUsage('analysis');
      }
      void authFetch(`/api/market/track-record?symbol=${encodeURIComponent(activeSymbol)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((tr: { totalLogged?: number; scoredDirectional?: number; hits?: number; misses?: number; hitRatePct?: number | null } | null) => {
          if (tr && typeof tr.totalLogged === 'number') {
            setTrackStats({
              totalLogged: tr.totalLogged,
              scoredDirectional: tr.scoredDirectional ?? 0,
              hits: tr.hits ?? 0,
              misses: tr.misses ?? 0,
              hitRatePct: tr.hitRatePct ?? null,
            });
          }
        })
        .catch(() => {});
    } catch (err) {
      const isAbort =
        (err instanceof DOMException && err.name === 'AbortError') ||
        (err instanceof Error && /abort/i.test(err.message));
      const reason = isAbort
        ? 'That chart read timed out before the AI finished — showing live quantitative readings instead. No quota was wasted; press Retry anytime.'
        : 'AI service is temporarily unavailable — showing live quantitative readings instead.';
      const fallback = buildLocalChartFallbackAnalysis({
        symbol: activeSymbol,
        timeframeLabel: activePreset.label,
        series: computedSeries,
        settings: indicators,
        preset,
        compareRows: compareTimeframes,
      });
      setAiMessagesBySymbol((prev) => ({
        ...prev,
        [symKey]: [
          ...(prev[symKey] ?? []),
          {
            id: `a_local_${Date.now()}`,
            role: 'assistant',
            content: fallback,
            meta: 'Quantitative readout',
            fallbackReason: reason,
            presetUsed: preset,
            questionUsed: customQuestion,
          },
        ],
      }));
    } finally {
      window.clearTimeout(timeoutId);
      setIsAiBusy(false);
    }
  };

  const handleLoadSampleDemo = () => {
    const symKey = activeSymbol.toUpperCase();
    const isSpy = symKey === SAMPLE_DEMO_SYMBOL;
    const demoData: StructuredChartPayload = isSpy
      ? SAMPLE_DEMO_ANALYSIS
      : {
          ...SAMPLE_DEMO_ANALYSIS,
          symbol: SAMPLE_DEMO_SYMBOL,
          summary: `Sample demo preview (saved ${SAMPLE_DEMO_SYMBOL} 1D analysis — no sign-in or AI call used): ${SAMPLE_DEMO_ANALYSIS.summary}`,
        };
    setAiMessagesBySymbol((prev) => ({
      ...prev,
      [symKey]: [
        ...(prev[symKey] ?? []),
        {
          id: `demo_${Date.now()}`,
          role: 'assistant',
          content: demoData.summary,
          meta: 'Saved sample demo · 0 AI calls used',
          structured: demoData,
          cached: true,
        },
      ],
    }));
  };

  const handleShareMarkdownMessage = (content: string) => {
    const parsed = extractHighlightsFromMarkdown(content, 3);
    downloadAnalysisShareCard({
      symbol: activeSymbol,
      timeframe: activePreset.label,
      title: 'Chart Analyst Readout',
      bias: 'neutral',
      summary: parsed.summary,
      highlights: parsed.highlights,
      sourceLabel: 'AI Chart Analysis',
      date: new Date(),
    });
  };

  const handleChallengeIdea = (overrideBias?: 'bullish' | 'bearish' | 'neutral', ideaText?: string) => {
    const symKey = activeSymbol.toUpperCase();
    const lastPrice =
      candles.length > 0 ? candles[candles.length - 1].close : liveMeta?.price ?? 0;
    const lastStructured = [...(aiMessagesBySymbol[symKey] ?? [])]
      .reverse()
      .find((m) => m.structured)?.structured;
    const rsiArr = computedSeries.rsi;
    const latestRsi = rsiArr.length > 0 ? rsiArr[rsiArr.length - 1] : null;
    const targetBias = overrideBias ?? lastStructured?.bias ?? (liveMeta && liveMeta.changePct < 0 ? 'bearish' : 'bullish');
    const res = buildChallengeCounterArgument({
      symbol: symKey,
      bias: targetBias,
      price: lastPrice,
      rsi14: latestRsi,
      pdh: prevDayLevels?.pdh ?? null,
      pdl: prevDayLevels?.pdl ?? null,
      ideaText,
    });
    const md = [
      `### ${res.headline}`,
      '',
      ...res.counterPoints.map((pt) => `- ${pt}`),
      '',
      `**Trap scenario:** ${res.trapScenario}`,
      '',
      `**Risk check:** ${res.riskCheck}`,
    ].join('\n');
    setAiPanelOpen(true);
    setAiMessagesBySymbol((prev) => ({
      ...prev,
      [symKey]: [
        ...(prev[symKey] ?? []),
        {
          id: `chal_${Date.now()}`,
          role: 'assistant',
          content: md,
          isChallenge: true,
          meta: `Counter-argument (${res.opposingSide} view) · 0 AI calls`,
        },
      ],
    }));
  };

  // Auto-run Explain this move once when entered via ?start=spy
  useEffect(() => {
    if (autoStarterDoneRef.current || candles.length < 10 || isLoadingChart) return;
    const startParam =
      typeof window !== 'undefined'
        ? new URLSearchParams(window.location.search).get('start')?.toLowerCase()
        : null;
    if (startParam === 'spy' && activeSymbol === 'SPY') {
      autoStarterDoneRef.current = true;
      void runChartAi('explain_move');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [candles.length, isLoadingChart, activeSymbol]);

  useEffect(() => {
    const container = aiScrollRef.current;
    if (!container) return;
    if (isAiBusy) {
      container.scrollTop = container.scrollHeight;
      return;
    }
    const lastMsg = activeMessages[activeMessages.length - 1];
    if (lastMsg?.role === 'assistant') {
      const cards = container.querySelectorAll('[data-ai-message="true"]');
      const lastCard = cards[cards.length - 1] as HTMLElement | undefined;
      if (lastCard) {
        container.scrollTop = Math.max(0, lastCard.offsetTop - 8);
        return;
      }
    }
    container.scrollTop = container.scrollHeight;
  }, [activeMessages, isAiBusy]);

  const activeBar = hoveredInfo?.bar ?? candles[candles.length - 1] ?? null;
  const activeBarIdx = hoveredInfo?.index ?? Math.max(0, candles.length - 1);
  const inWatchlist = watchlist.includes(activeSymbol.toUpperCase());
  const visibleSummary = useMemo(() => {
    const parts: string[] = [];
    if (indicators.showVolume) parts.push('Vol');
    if (indicators.showSma1) parts.push(`SMA ${indicators.sma1Period}`);
    if (indicators.showSma2) parts.push(`SMA ${indicators.sma2Period}`);
    if (indicators.showEma1) parts.push(`EMA ${indicators.ema1Period}`);
    if (indicators.showEma2) parts.push(`EMA ${indicators.ema2Period}`);
    if (indicators.showBollinger) parts.push(`BB(${indicators.bbPeriod})`);
    if (indicators.showRsi) parts.push(`RSI(${indicators.rsiPeriod})`);
    if (indicators.showMacd) parts.push(`MACD(${indicators.macdFast},${indicators.macdSlow},${indicators.macdSignal})`);
    return parts.join(', ') || 'Price only';
  }, [indicators]);

  const containerClass = isFullscreen || mobileLandscape
    ? 'fixed inset-0 z-50 flex flex-col bg-slate-50 dark:bg-slate-950 overflow-hidden'
    : 'flex flex-col w-full min-w-0 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden bg-white dark:bg-slate-950 min-h-[640px] lg:h-[calc(100vh-156px)]';

  return (
    <div ref={rootRef} className={containerClass} data-testid="market-terminal-root">
      {/* TERMINAL TOP TOOLBAR */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 px-2.5 sm:px-3 py-2 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 min-w-0">
        {/* Left: Symbol search + price readout + watchlist toggle */}
        <div className="order-1 flex items-center gap-1.5 sm:gap-2 min-w-0 w-full sm:w-auto sm:flex-1 flex-wrap">
          <button
            type="button"
            onClick={() => setWatchlistOpen((v) => !v)}
            aria-label={watchlistOpen ? 'Hide watchlist' : 'Show watchlist'}
            title={watchlistOpen ? 'Hide watchlist' : 'Show watchlist'}
            className={`hidden lg:inline-flex p-2 rounded-lg border transition-colors shrink-0 ${
              watchlistOpen
                ? 'border-blue-600/30 bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400'
                : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            <PanelLeft className="w-4 h-4" aria-hidden="true" />
          </button>

          {/* Debounced Symbol Search */}
          <div ref={searchWrapRef} className="relative flex-1 sm:flex-none min-w-0">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSelectSymbol(searchQuery);
              }}
              className="flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 focus-within:border-blue-500"
            >
              <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
              <input
                type="text"
                value={searchQuery}
                onFocus={() => setSearchOpen(true)}
                onChange={(e) => {
                  setSearchQuery(e.target.value.toUpperCase());
                  setSearchOpen(true);
                }}
                placeholder="Any ticker, FX, crypto..."
                aria-label="Search market symbol"
                className="w-28 sm:w-36 bg-transparent text-sm font-mono font-semibold uppercase text-slate-900 dark:text-slate-100 placeholder:text-[11px] placeholder:font-sans placeholder:font-normal placeholder:normal-case focus:outline-none"
              />
              {isSearching && <Loader2 className="w-3.5 h-3.5 animate-spin text-slate-400" aria-hidden="true" />}
            </form>

            {searchOpen && (
              <div className="absolute left-0 top-full mt-1.5 w-[20rem] sm:w-[23rem] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl z-40 overflow-hidden">
                {(() => {
                  const trimmed = searchQuery.trim();
                  const normalizedTyped = normalizeSymbolInput(trimmed);
                  const showBrowse = !trimmed || normalizedTyped === activeSymbol.toUpperCase();
                  if (showBrowse) {
                    return (
                      <div className="p-3 space-y-2.5 max-h-80 overflow-y-auto">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold text-slate-900 dark:text-slate-100">
                            Explore global markets
                          </span>
                          <span className="text-[10px] text-slate-400">
                            Type any ticker worldwide
                          </span>
                        </div>
                        <div className="space-y-2">
                          {QUICK_MARKET_CATEGORIES.map((cat) => (
                            <div key={cat.id} className="space-y-1">
                              <p className="text-[10px] font-medium uppercase tracking-wider text-slate-400">
                                {cat.label}
                              </p>
                              <div className="grid grid-cols-2 gap-1">
                                {cat.items.map((item) => (
                                  <button
                                    key={item.symbol}
                                    type="button"
                                    onClick={() => handleSelectSymbol(item.symbol)}
                                    className="flex items-center justify-between gap-1.5 px-2 py-1.5 rounded-lg border border-slate-100 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 text-left transition-colors"
                                  >
                                    <span className="text-[11px] font-mono font-semibold text-slate-900 dark:text-slate-100 truncate">
                                      {item.symbol}
                                    </span>
                                    <span className="text-[10px] text-slate-400 truncate">
                                      {item.label}
                                    </span>
                                  </button>
                                ))}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  }
                  return (
                    <>
                      {isSearching && searchResults.length === 0 ? (
                        <div className="px-3 py-2.5 text-xs text-slate-500">Searching markets...</div>
                      ) : searchResults.length > 0 ? (
                        <ul className="max-h-60 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                          {searchResults.map((r) => (
                            <li key={r.symbol}>
                              <button
                                type="button"
                                onClick={() => handleSelectSymbol(r.symbol)}
                                className="w-full flex items-center justify-between gap-2 px-3 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                              >
                                <div className="min-w-0">
                                  <p className="text-xs font-mono font-semibold text-slate-900 dark:text-slate-100">
                                    {r.symbol}
                                  </p>
                                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                    {r.name}
                                  </p>
                                </div>
                                <span className="text-[10px] text-slate-400 whitespace-nowrap shrink-0">
                                  {r.type} · {r.exchange}
                                </span>
                              </button>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <div className="px-3 py-2 text-xs text-slate-500">
                          No autocomplete matches — you can still open it directly.
                        </div>
                      )}
                      {normalizedTyped && (
                        <button
                          type="button"
                          onClick={() => handleSelectSymbol(normalizedTyped)}
                          className="w-full flex items-center justify-between gap-2 px-3 py-2 border-t border-slate-100 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-800/40 text-xs font-medium text-blue-600 dark:text-blue-400 hover:bg-blue-50/70 dark:hover:bg-blue-950/40 transition-colors"
                        >
                          <span className="truncate">
                            Open <span className="font-mono font-semibold">{normalizedTyped}</span> directly
                          </span>
                          <ChevronRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        </button>
                      )}
                    </>
                  );
                })()}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => handleToggleWatchlistSymbol(activeSymbol)}
            aria-label={inWatchlist ? `Remove ${activeSymbol} from watchlist` : `Add ${activeSymbol} to watchlist`}
            title={inWatchlist ? 'Saved in watchlist' : 'Add to watchlist'}
            className={`p-2 rounded-lg border transition-colors shrink-0 ${
              inWatchlist
                ? 'border-amber-400/50 bg-amber-50 dark:bg-amber-950/30 text-amber-600 dark:text-amber-400'
                : 'border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            {inWatchlist ? (
              <BookmarkCheck className="w-4 h-4" aria-hidden="true" />
            ) : (
              <Bookmark className="w-4 h-4" aria-hidden="true" />
            )}
          </button>

          {liveMeta && (
            <div className="hidden sm:flex items-baseline gap-2 pl-1 min-w-0">
              <span className="text-sm font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100">
                {formatAssetPrice(liveMeta.price, activeSymbol, liveMeta.currency)}
              </span>
              <span
                className={`text-xs font-mono font-semibold tabular-nums whitespace-nowrap ${
                  liveMeta.changePct >= 0
                    ? 'text-green-600 dark:text-green-400'
                    : 'text-red-600 dark:text-red-400'
                }`}
              >
                {liveMeta.changePct >= 0 ? '▲ +' : '▼ '}
                {liveMeta.changePct.toFixed(2)}%
              </span>
              <span className="hidden xl:inline text-[11px] text-slate-400 truncate max-w-[140px]">
                {shortName}
              </span>
              {staleAsOf && (
                <span
                  title="Upstream market feed is temporarily unavailable; displaying cached candles."
                  className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 whitespace-nowrap"
                >
                  Stale · {staleAsOf !== 'cached' ? new Date(staleAsOf).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'cached'}
                </span>
              )}
            </div>
          )}
        </div>

        {/* Middle: Timeframes + Candles/Line + Indicators + Drawing tools */}
        <div className="order-3 w-full pt-1.5 border-t border-slate-100 dark:border-slate-800/70 flex flex-wrap items-center gap-1.5">
          <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800">
            {TIMEFRAME_PRESETS.map((tf) => (
              <button
                key={tf.id}
                type="button"
                onClick={() => handleSelectTimeframe(tf.id)}
                title={tf.description}
                className={`px-2 py-1 rounded-md text-xs font-mono font-medium transition-colors whitespace-nowrap shrink-0 ${
                  timeframeId === tf.id
                    ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {tf.label}
              </button>
            ))}
          </div>

          {/* Chart Style */}
          <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setChartStyle('candles')}
              aria-label="Candlestick view"
              title="Candlestick view"
              className={`p-1.5 rounded-md transition-colors ${
                chartStyle === 'candles'
                  ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-500 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <CandlestickChart className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => setChartStyle('line')}
              aria-label="Line view"
              title="Line view"
              className={`p-1.5 rounded-md transition-colors ${
                chartStyle === 'line'
                  ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-500 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <TrendingUp className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          {/* Indicators Popover */}
          <div ref={indicatorsWrapRef} className="relative">
            <button
              type="button"
              onClick={() => setIndicatorsOpen((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                indicatorsOpen
                  ? 'border-blue-600/40 bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400'
                  : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Indicators</span>
            </button>

            {indicatorsOpen && (
              <div className="absolute right-0 top-full mt-1 w-72 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl z-40 p-3 space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Indicator Settings
                  </p>
                  <button
                    type="button"
                    onClick={() => setIndicators({ ...DEFAULT_INDICATOR_SETTINGS })}
                    className="text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline"
                  >
                    Reset Defaults
                  </button>
                </div>

                <div className="space-y-2 text-xs">
                  <label className="flex items-center justify-between gap-2 cursor-pointer">
                    <span className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
                      <input
                        type="checkbox"
                        checked={indicators.showVolume}
                        onChange={(e) => setIndicators((p) => ({ ...p, showVolume: e.target.checked }))}
                        className="rounded border-slate-300"
                      />
                      Volume Histogram
                    </span>
                  </label>

                  <div className="flex items-center justify-between gap-2">
                    <label className="flex items-center gap-2 text-slate-700 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={indicators.showSma1}
                        onChange={(e) => setIndicators((p) => ({ ...p, showSma1: e.target.checked }))}
                        className="rounded border-slate-300"
                      />
                      <span>SMA 1</span>
                    </label>
                    <input
                      type="number"
                      min={2}
                      max={200}
                      value={indicators.sma1Period}
                      onChange={(e) =>
                        setIndicators((p) => ({
                          ...p,
                          sma1Period: clampPeriod(Number(e.target.value), 2, 200, 20),
                        }))
                      }
                      aria-label="SMA 1 period"
                      className="w-16 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2 py-0.5 text-right font-mono text-xs"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <label className="flex items-center gap-2 text-slate-700 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={indicators.showSma2}
                        onChange={(e) => setIndicators((p) => ({ ...p, showSma2: e.target.checked }))}
                        className="rounded border-slate-300"
                      />
                      <span>SMA 2</span>
                    </label>
                    <input
                      type="number"
                      min={2}
                      max={300}
                      value={indicators.sma2Period}
                      onChange={(e) =>
                        setIndicators((p) => ({
                          ...p,
                          sma2Period: clampPeriod(Number(e.target.value), 2, 300, 50),
                        }))
                      }
                      aria-label="SMA 2 period"
                      className="w-16 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2 py-0.5 text-right font-mono text-xs"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <label className="flex items-center gap-2 text-slate-700 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={indicators.showEma1}
                        onChange={(e) => setIndicators((p) => ({ ...p, showEma1: e.target.checked }))}
                        className="rounded border-slate-300"
                      />
                      <span>EMA 1</span>
                    </label>
                    <input
                      type="number"
                      min={2}
                      max={200}
                      value={indicators.ema1Period}
                      onChange={(e) =>
                        setIndicators((p) => ({
                          ...p,
                          ema1Period: clampPeriod(Number(e.target.value), 2, 200, 9),
                        }))
                      }
                      aria-label="EMA 1 period"
                      className="w-16 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2 py-0.5 text-right font-mono text-xs"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <label className="flex items-center gap-2 text-slate-700 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={indicators.showEma2}
                        onChange={(e) => setIndicators((p) => ({ ...p, showEma2: e.target.checked }))}
                        className="rounded border-slate-300"
                      />
                      <span>EMA 2</span>
                    </label>
                    <input
                      type="number"
                      min={2}
                      max={200}
                      value={indicators.ema2Period}
                      onChange={(e) =>
                        setIndicators((p) => ({
                          ...p,
                          ema2Period: clampPeriod(Number(e.target.value), 2, 200, 21),
                        }))
                      }
                      aria-label="EMA 2 period"
                      className="w-16 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2 py-0.5 text-right font-mono text-xs"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <label className="flex items-center gap-2 text-slate-700 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={indicators.showBollinger}
                        onChange={(e) => setIndicators((p) => ({ ...p, showBollinger: e.target.checked }))}
                        className="rounded border-slate-300"
                      />
                      <span>Bollinger Bands</span>
                    </label>
                    <input
                      type="number"
                      min={5}
                      max={100}
                      value={indicators.bbPeriod}
                      onChange={(e) =>
                        setIndicators((p) => ({
                          ...p,
                          bbPeriod: clampPeriod(Number(e.target.value), 5, 100, 20),
                        }))
                      }
                      aria-label="Bollinger period"
                      className="w-16 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2 py-0.5 text-right font-mono text-xs"
                    />
                  </div>

                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                    <label className="flex items-center gap-2 text-slate-700 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={indicators.showRsi}
                        onChange={(e) => setIndicators((p) => ({ ...p, showRsi: e.target.checked }))}
                        className="rounded border-slate-300"
                      />
                      <span>RSI Pane</span>
                    </label>
                    <input
                      type="number"
                      min={2}
                      max={50}
                      value={indicators.rsiPeriod}
                      onChange={(e) =>
                        setIndicators((p) => ({
                          ...p,
                          rsiPeriod: clampPeriod(Number(e.target.value), 2, 50, 14),
                        }))
                      }
                      aria-label="RSI period"
                      className="w-16 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2 py-0.5 text-right font-mono text-xs"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="flex items-center gap-2 text-slate-700 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={indicators.showMacd}
                        onChange={(e) => setIndicators((p) => ({ ...p, showMacd: e.target.checked }))}
                        className="rounded border-slate-300"
                      />
                      <span>MACD Pane (Fast / Slow / Sig)</span>
                    </label>
                    <div className="flex items-center gap-1.5 pl-6">
                      <input
                        type="number"
                        min={2}
                        max={50}
                        value={indicators.macdFast}
                        onChange={(e) =>
                          setIndicators((p) => {
                            const f = clampPeriod(Number(e.target.value), 2, 50, 12);
                            return { ...p, macdFast: f, macdSlow: Math.max(f + 1, p.macdSlow) };
                          })
                        }
                        aria-label="MACD fast"
                        className="w-14 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-1.5 py-0.5 text-right font-mono text-xs"
                      />
                      <input
                        type="number"
                        min={5}
                        max={100}
                        value={indicators.macdSlow}
                        onChange={(e) =>
                          setIndicators((p) => ({
                            ...p,
                            macdSlow: Math.max(p.macdFast + 1, clampPeriod(Number(e.target.value), 5, 100, 26)),
                          }))
                        }
                        aria-label="MACD slow"
                        className="w-14 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-1.5 py-0.5 text-right font-mono text-xs"
                      />
                      <input
                        type="number"
                        min={2}
                        max={50}
                        value={indicators.macdSignal}
                        onChange={(e) =>
                          setIndicators((p) => ({
                            ...p,
                            macdSignal: clampPeriod(Number(e.target.value), 2, 50, 9),
                          }))
                        }
                        aria-label="MACD signal"
                        className="w-14 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-1.5 py-0.5 text-right font-mono text-xs"
                      />
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Drawing Tools */}
          <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setDrawingTool('cursor')}
              aria-label="Cursor and pan tool"
              title="Cursor / Pan"
              className={`p-1.5 rounded-md transition-colors ${
                drawingTool === 'cursor'
                  ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-500 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <Crosshair className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => setDrawingTool('hline')}
              aria-label="Draw horizontal level"
              title="Horizontal Level"
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                drawingTool === 'hline'
                  ? 'bg-white dark:bg-slate-950 text-blue-600 dark:text-blue-400 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <Minus className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden xl:inline">H-Line</span>
            </button>
            <button
              type="button"
              onClick={() => setDrawingTool('trendline')}
              aria-label="Draw trend line"
              title="Trend Line"
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                drawingTool === 'trendline'
                  ? 'bg-white dark:bg-slate-950 text-amber-600 dark:text-amber-400 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <TrendingUp className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden xl:inline">Trend</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowPrevDayLevels((v) => !v)}
            aria-pressed={showPrevDayLevels}
            title="Auto-mark Previous Day High (PDH), Low (PDL), and Close (PDC)"
            className={`px-2 py-1.5 rounded-lg border text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
              showPrevDayLevels
                ? 'border-blue-500/60 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            PDH/PDL
          </button>

          {activeDrawings.length > 0 && (
            <div className="inline-flex items-center gap-1">
              <button
                type="button"
                onClick={handleUndoDrawing}
                aria-label="Undo last drawing"
                title="Undo drawing"
                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <Undo2 className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={handleClearDrawings}
                aria-label="Clear all drawings"
                title="Clear all drawings"
                className="px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 whitespace-nowrap shrink-0"
              >
                Clear ({activeDrawings.length})
              </button>
            </div>
          )}

          {/* Zoom / Reset */}
          <div className="hidden md:inline-flex items-center gap-0.5 border border-slate-200 dark:border-slate-700 rounded-lg p-0.5">
            <button
              type="button"
              onClick={() => setViewport((v) => zoomViewportAtIndex(candles.length, v, 0.5, 0.78))}
              aria-label="Zoom in"
              title="Zoom in"
              className="p-1 rounded text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <ZoomIn className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => setViewport((v) => zoomViewportAtIndex(candles.length, v, 0.5, 1.28))}
              aria-label="Zoom out"
              title="Zoom out"
              className="p-1 rounded text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <ZoomOut className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() =>
                setViewport(
                  clampViewport(
                    candles.length,
                    Math.max(0, candles.length - 95),
                    Math.min(95, candles.length)
                  )
                )
              }
              aria-label="Reset chart view"
              title="Reset view"
              className="p-1 rounded text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Right: Live status + AI Toggle + Fullscreen + Mobile Expand */}
        <div className="order-2 flex items-center justify-between sm:justify-end gap-1.5 w-full sm:w-auto shrink-0">
          {activeSymbol !== 'SAMPLE' && (
            <div className="inline-flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                onClick={() => setIsLivePolling((v) => !v)}
                aria-label={isLivePolling ? 'Pause live chart updates' : 'Resume live chart updates'}
                title={
                  isLivePolling
                    ? `Live auto-refresh active${lastTickAt ? ` · Last updated ${new Date(lastTickAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}` : ''}`
                    : 'Live auto-refresh paused — click to resume'
                }
                className={`inline-flex items-center gap-1.5 px-2 py-1.5 rounded-lg border text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                  isLivePolling
                    ? staleAsOf
                      ? 'border-amber-300/70 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30 text-amber-700 dark:text-amber-300'
                      : 'border-emerald-300/60 dark:border-emerald-800/60 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300'
                    : 'border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                    isLivePolling
                      ? staleAsOf
                        ? 'bg-amber-500'
                        : 'bg-emerald-500 animate-pulse'
                      : 'bg-slate-400'
                  }`}
                />
                <span>{isLivePolling ? (staleAsOf ? 'Cached' : 'Live') : 'Paused'}</span>
              </button>
              <button
                type="button"
                onClick={() => void fetchChartData(activeSymbol, timeframeId, { silent: true })}
                disabled={isRefreshingLive || isLoadingChart}
                aria-label="Refresh chart quote now"
                title="Refresh quote now"
                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${isRefreshingLive ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
              </button>
            </div>
          )}

          <div className="inline-flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setMobileLandscape((v) => !v)}
              className="sm:hidden inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap shrink-0"
              aria-label="Toggle full-bleed mobile view"
            >
              <Smartphone className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{mobileLandscape ? 'Exit' : 'Expand'}</span>
            </button>

            <button
              type="button"
              onClick={() => setAiPanelOpen((v) => !v)}
              aria-label={aiPanelOpen ? 'Collapse AI panel' : 'Expand AI panel'}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                aiPanelOpen
                  ? 'border-blue-600/30 bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400'
                  : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              <PanelRight className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">{aiPanelOpen ? 'Hide AI' : 'AI Analyst'}</span>
            </button>

            <button
              type="button"
              onClick={() => void toggleFullscreen()}
              aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-medium hover:opacity-90 transition-opacity whitespace-nowrap shrink-0"
            >
              {isFullscreen ? (
                <>
                  <Minimize2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Exit Fullscreen</span>
                </>
              ) : (
                <>
                  <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">Fullscreen</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* MAIN BODY: WATCHLIST | HERO CHART CANVAS | COLLAPSIBLE AI PANEL */}
      <div className="flex-1 min-h-0 flex relative overflow-hidden">
        {/* LEFT WATCHLIST RAIL (lg+ so landscape phones keep full chart width) */}
        {watchlistOpen && (
          <aside className="hidden lg:flex flex-col w-52 shrink-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 overflow-hidden">
            <div className="px-3 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Watchlist
              </span>
              <button
                type="button"
                onClick={() => void refreshWatchlist()}
                aria-label="Refresh watchlist prices"
                disabled={isRefreshingWatchlist}
                className="p-1 rounded text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${isRefreshingWatchlist ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                const norm = normalizeSymbolInput(newWatchSymbol);
                if (!norm) return;
                if (!watchlist.includes(norm)) {
                  setWatchlist((p) => [norm, ...p].slice(0, 20));
                  void refreshWatchlist([norm]);
                }
                setNewWatchSymbol('');
              }}
              className="p-2 border-b border-slate-200 dark:border-slate-800 flex gap-1.5"
            >
              <input
                type="text"
                value={newWatchSymbol}
                onChange={(e) => setNewWatchSymbol(e.target.value.toUpperCase())}
                placeholder="Add ticker..."
                aria-label="Add symbol to watchlist"
                className="min-w-0 flex-1 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2 py-1 text-xs font-mono uppercase text-slate-900 dark:text-slate-100"
              />
              <button
                type="submit"
                aria-label="Add ticker"
                className="p-1.5 rounded-md bg-blue-600 text-white hover:bg-blue-700 shrink-0"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </form>

            <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80">
              {watchlist.map((sym) => {
                const quote = watchlistQuotes[sym.toUpperCase()];
                const isSelected = sym.toUpperCase() === activeSymbol.toUpperCase();
                return (
                  <div
                    key={sym}
                    className={`group flex items-center justify-between px-3 py-2 transition-colors ${
                      isSelected
                        ? 'bg-blue-50 dark:bg-blue-950/40'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => handleSelectSymbol(sym)}
                      className="flex-1 min-w-0 text-left"
                    >
                      <p className="text-xs font-mono font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {sym}
                      </p>
                      <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {quote?.price != null ? formatAssetPrice(quote.price, sym) : '—'}
                      </p>
                    </button>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {quote?.dayChangePct != null && (
                        <span
                          className={`text-[11px] font-mono tabular-nums font-medium ${
                            quote.dayChangePct >= 0
                              ? 'text-green-600 dark:text-green-400'
                              : 'text-red-600 dark:text-red-400'
                          }`}
                        >
                          {quote.dayChangePct >= 0 ? '+' : ''}
                          {quote.dayChangePct.toFixed(1)}%
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => handleToggleWatchlistSymbol(sym)}
                        aria-label={`Remove ${sym}`}
                        className="opacity-0 group-hover:opacity-100 p-0.5 rounded text-slate-400 hover:text-red-500 transition-opacity"
                      >
                        <X className="w-3 h-3" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="p-2 border-t border-slate-200 dark:border-slate-800 space-y-1.5">
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={handleLoadSample}
                  className="flex-1 px-2 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  Sample
                </button>
                <label className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap">
                  <Upload className="w-3 h-3" aria-hidden="true" />
                  <span>CSV</span>
                  <input type="file" accept=".csv,.txt" onChange={handleCsvUpload} className="sr-only" />
                </label>
              </div>
              <p className="text-[10px] text-center text-slate-400">{saveStamp}</p>
            </div>
          </aside>
        )}

        {/* HERO CHART CANVAS */}
        <div className="flex-1 min-w-0 flex flex-col bg-white dark:bg-slate-950 relative">
          {/* Compact OHLCV + Indicator Legend Strip */}
          <div className="shrink-0 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-3 py-1.5 border-b border-slate-100 dark:border-slate-800/80 text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-400">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 min-w-0">
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                {activeSymbol} · {activePreset.label}
              </span>
              <span className="text-[10px] font-sans font-medium text-slate-400 dark:text-slate-500">
                {inferAssetBadge(activeSymbol)}
              </span>
              {lastTickAt && activeSymbol !== 'SAMPLE' && (
                <span className="hidden md:inline text-[10px] font-sans text-slate-400 dark:text-slate-500">
                  Updated {new Date(lastTickAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                </span>
              )}
              {activeBar && (
                <>
                  <span>
                    O <strong className="text-slate-800 dark:text-slate-200">{formatChartPrice(activeBar.open, activeSymbol)}</strong>
                  </span>
                  <span>
                    H <strong className="text-slate-800 dark:text-slate-200">{formatChartPrice(activeBar.high, activeSymbol)}</strong>
                  </span>
                  <span>
                    L <strong className="text-slate-800 dark:text-slate-200">{formatChartPrice(activeBar.low, activeSymbol)}</strong>
                  </span>
                  <span>
                    C{' '}
                    <strong
                      className={
                        activeBar.close >= activeBar.open
                          ? 'text-green-600 dark:text-green-400'
                          : 'text-red-600 dark:text-red-400'
                      }
                    >
                      {formatChartPrice(activeBar.close, activeSymbol)}
                    </strong>
                  </span>
                  <span className="hidden sm:inline">
                    V <strong className="text-slate-800 dark:text-slate-200">{formatCompactVolume(activeBar.volume)}</strong>
                  </span>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
              {indicators.showSma1 && computedSeries.sma1[activeBarIdx] != null && (
                <span className="text-amber-600 dark:text-amber-400">
                  SMA{indicators.sma1Period} {formatChartPrice(computedSeries.sma1[activeBarIdx]!, activeSymbol)}
                </span>
              )}
              {indicators.showSma2 && computedSeries.sma2[activeBarIdx] != null && (
                <span className="text-sky-600 dark:text-sky-400">
                  SMA{indicators.sma2Period} {formatChartPrice(computedSeries.sma2[activeBarIdx]!, activeSymbol)}
                </span>
              )}
              {indicators.showEma1 && computedSeries.ema1[activeBarIdx] != null && (
                <span className="text-purple-600 dark:text-purple-400">
                  EMA{indicators.ema1Period} {formatChartPrice(computedSeries.ema1[activeBarIdx]!, activeSymbol)}
                </span>
              )}
              {indicators.showRsi && computedSeries.rsi[activeBarIdx] != null && (
                <span className="text-purple-600 dark:text-purple-400">
                  RSI {computedSeries.rsi[activeBarIdx]!.toFixed(1)}
                </span>
              )}
            </div>
          </div>

          {/* Drawing tool hint banner */}
          {drawingTool !== 'cursor' && (
            <div className="shrink-0 flex items-center justify-between gap-2 px-3 py-1 bg-blue-50 dark:bg-blue-950/50 border-b border-blue-200/70 dark:border-blue-900 text-xs text-blue-700 dark:text-blue-300">
              <span>
                {drawingTool === 'hline'
                  ? 'Click anywhere on the price chart to place a horizontal level.'
                  : 'Click the start point and end point on the chart to draw a trend line.'}{' '}
                Press Esc to cancel.
              </span>
              <button
                type="button"
                onClick={() => setDrawingTool('cursor')}
                className="font-medium underline shrink-0"
              >
                Done
              </button>
            </div>
          )}

          {/* Error banner */}
          {chartError && (
            <div className="shrink-0 flex items-center justify-between gap-2 px-3 py-2 bg-red-50 dark:bg-red-950/40 border-b border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
              <span>{chartError}</span>
              <button
                type="button"
                onClick={() => void fetchChartData(activeSymbol, timeframeId)}
                className="font-semibold underline shrink-0"
              >
                Retry
              </button>
            </div>
          )}

          {/* Canvas viewport */}
          <div className="flex-1 min-h-[340px] relative">
            {isLoadingChart && (
              <div className="absolute inset-0 z-20 flex items-center justify-center bg-white/70 dark:bg-slate-950/70 backdrop-blur-[1px]">
                <div className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 shadow-sm">
                  <Loader2 className="w-4 h-4 animate-spin text-blue-600" aria-hidden="true" />
                  <span>Loading {activeSymbol} ({activePreset.label})...</span>
                </div>
              </div>
            )}

            <InteractiveMarketCanvas
              series={computedSeries}
              chartStyle={chartStyle}
              settings={indicators}
              viewport={viewport}
              onViewportChange={setViewport}
              drawingTool={drawingTool}
              drawings={canvasDrawings}
              onAddDrawing={handleAddDrawing}
              onCancelDrawing={() => setDrawingTool('cursor')}
              onHoverBar={setHoveredInfo}
              isDark={isDark}
              timeframeId={timeframeId}
              symbol={activeSymbol}
              currency={liveMeta?.currency}
            />
          </div>

          {/* Mobile / Tablet Swipeable Watchlist Mini-Charts */}
          <div className="lg:hidden shrink-0 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2.5">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Swipe Watchlist
              </span>
              <span className="text-[10px] text-slate-400 tabular-nums">
                {watchlist.length} symbols
              </span>
            </div>
            <div className="flex items-stretch gap-2 overflow-x-auto snap-x snap-mandatory pb-1">
              {watchlist.map((sym) => {
                const key = sym.toUpperCase();
                const q = watchlistQuotes[key];
                const isActive = sym === activeSymbol;
                const pct = q?.dayChangePct ?? (isActive && liveMeta ? liveMeta.changePct : null);
                const price = q?.price ?? (isActive && liveMeta ? liveMeta.price : null);
                const spark =
                  q?.sparkline && q.sparkline.length >= 2
                    ? q.sparkline
                    : isActive && candles.length >= 2
                    ? candles.slice(-18).map((c) => c.close)
                    : [];
                const positive = (pct ?? 0) >= 0;
                return (
                  <button
                    key={sym}
                    type="button"
                    onClick={() => handleSelectSymbol(sym)}
                    className={`snap-start shrink-0 w-32 rounded-xl border p-2.5 text-left transition-colors ${
                      isActive
                        ? 'border-blue-500 bg-blue-50/50 dark:bg-blue-950/30'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {sym}
                      </span>
                      {pct !== null && (
                        <span
                          className={`text-[10px] font-medium tabular-nums ${
                            positive ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'
                          }`}
                        >
                          {positive ? '+' : ''}
                          {pct.toFixed(2)}%
                        </span>
                      )}
                    </div>
                    <div className="mt-1">
                      <MiniSparkline values={spark} positive={positive} />
                    </div>
                    <div className="mt-1 text-[11px] font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {price !== null ? formatAssetPrice(price, sym) : '—'}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* COLLAPSIBLE AI CHART ANALYST RAIL */}
        {aiPanelOpen && (
          <aside className="hidden lg:flex flex-col w-80 xl:w-96 shrink-0 border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h2 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Chart Analyst
                  </h2>
                  {isAdmin || planKey === 'Admin' ? (
                    <span className="text-[10px] font-medium text-blue-600 dark:text-blue-400">
                      Admin · Unlimited
                    </span>
                  ) : (
                    <span className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {quotaInfo
                        ? `${quotaInfo.remaining} of ${quotaInfo.limit} left`
                        : `${Math.max(0, planCfg.monthlyAnalyses - analysesUsed)} of ${planCfg.monthlyAnalyses} left`}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {activeSymbol} · {activePreset.label} · {candles.length} bars · {visibleSummary}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAiPanelOpen(false)}
                aria-label="Collapse AI panel"
                className="p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <ChevronRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {/* Structured one-click preset actions */}
            <div className="p-3 border-b border-slate-200 dark:border-slate-800 space-y-2">
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  disabled={isAiBusy || candles.length < 5}
                  onClick={() => void runChartAi('explain_move')}
                  className="px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-left text-[11px] font-medium text-slate-800 dark:text-slate-200 hover:border-blue-500/60 transition-colors disabled:opacity-50"
                >
                  Explain this move
                </button>
                <button
                  type="button"
                  disabled={isAiBusy || candles.length < 5}
                  onClick={() => void runChartAi('compare_timeframes')}
                  className="px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-left text-[11px] font-medium text-slate-800 dark:text-slate-200 hover:border-blue-500/60 transition-colors disabled:opacity-50"
                >
                  Compare timeframes
                </button>
                <button
                  type="button"
                  disabled={isAiBusy || candles.length < 5}
                  onClick={() => void runChartAi('summarize_trend')}
                  className="px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-left text-[11px] font-medium text-slate-800 dark:text-slate-200 hover:border-blue-500/60 transition-colors disabled:opacity-50"
                >
                  Summarize the trend
                </button>
                <button
                  type="button"
                  disabled={isAiBusy || candles.length < 5}
                  onClick={() => void runChartAi('key_levels')}
                  className="px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-left text-[11px] font-medium text-slate-800 dark:text-slate-200 hover:border-blue-500/60 transition-colors disabled:opacity-50"
                >
                  Identify key levels
                </button>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={handlePlotAutoLevels}
                  disabled={candles.length < 7}
                  className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400 transition-colors disabled:opacity-50"
                >
                  <BarChart2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Auto S/R</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleChallengeIdea()}
                  disabled={candles.length < 2}
                  title="Argue the opposite side of your trade idea"
                  className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400 transition-colors disabled:opacity-50"
                >
                  <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Challenge idea</span>
                </button>
              </div>
              <button
                type="button"
                onClick={() => (onOpenTrackRecord ? onOpenTrackRecord() : onSwitchTab?.('trackrecord'))}
                className="w-full text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 text-center transition-colors py-0.5"
              >
                {trackStats && trackStats.totalLogged > 0 ? (
                  <>
                    Track record ({activeSymbol}): {trackStats.totalLogged} logged
                    {trackStats.scoredDirectional > 0
                      ? ` · ${trackStats.hits} hit / ${trackStats.misses} miss (${trackStats.hitRatePct}%)`
                      : ' · awaiting ≥0.5% move'}
                    {' · View →'}
                  </>
                ) : (
                  'View AI Track Record →'
                )}
              </button>
            </div>

            {/* Conversation History */}
            <div ref={aiScrollRef} className="relative flex-1 overflow-y-auto p-3 space-y-3">
              {limitPrompt && (
                <UpgradePrompt
                  compact
                  title={limitPrompt.title}
                  detail={limitPrompt.detail}
                  upgradeTier={limitPrompt.upgradeTier}
                  onUpgrade={() => setActiveView('plans')}
                />
              )}

              {activeMessages.length === 0 ? (
                <div className="py-6 px-3 text-center space-y-2.5">
                  <Activity className="w-6 h-6 mx-auto text-blue-600 dark:text-blue-400 opacity-80" aria-hidden="true" />
                  <p className="text-xs font-medium text-slate-800 dark:text-slate-200">
                    Analyze {activeSymbol} ({activePreset.label})
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                    Runs indicators server-side from your live candles and returns bias, levels, evidence, invalidation, and risks.
                  </p>
                  <button
                    type="button"
                    onClick={handleLoadSampleDemo}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
                  >
                    <span>Try Sample Analysis (No Signup)</span>
                  </button>
                </div>
              ) : (
                activeMessages.map((m) => (
                  <div
                    key={m.id}
                    data-ai-message="true"
                    className={`rounded-xl p-3 text-xs leading-relaxed ${
                      m.role === 'user'
                        ? 'bg-blue-600 text-white ml-6'
                        : 'bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200'
                    }`}
                  >
                    {m.meta && (
                      <p
                        className={`text-[10px] mb-1.5 ${
                          m.role === 'user' ? 'text-blue-100' : 'text-slate-400'
                        }`}
                      >
                        {m.meta}
                      </p>
                    )}
                    {m.role === 'assistant' && m.structured ? (
                      <StructuredChartCard
                        data={m.structured}
                        cached={m.cached}
                        fallbackReason={m.fallbackReason}
                        latencyMs={m.latencyMs}
                        diff={m.diff}
                        onChallenge={() => handleChallengeIdea(m.structured?.bias, m.structured?.summary)}
                        retryDisabled={isAiBusy}
                        onRetry={() => void runChartAi(m.presetUsed || 'explain_move', m.questionUsed, true)}
                      />
                    ) : m.role === 'assistant' ? (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          {m.fallbackReason ? (
                            <span className="text-[11px] text-amber-700 dark:text-amber-300">{m.fallbackReason}</span>
                          ) : (
                            <span className="text-[10px] font-mono text-slate-400">Analysis readout</span>
                          )}
                          <div className="flex items-center gap-1.5 shrink-0">
                            {m.fallbackReason && (
                              <button
                                type="button"
                                disabled={isAiBusy}
                                onClick={() => void runChartAi(m.presetUsed || 'explain_move', m.questionUsed, true)}
                                className="underline text-[11px] text-amber-700 dark:text-amber-300 font-medium"
                              >
                                Retry
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleShareMarkdownMessage(m.content)}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 text-[10px] font-medium text-slate-600 dark:text-slate-300 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400"
                            >
                              <Share2 className="w-3 h-3" aria-hidden="true" />
                              <span>Share</span>
                            </button>
                          </div>
                        </div>
                        <MarkdownContent content={m.content} />
                      </div>
                    ) : (
                      <p>{m.content}</p>
                    )}
                  </div>
                ))
              )}

              {isAiBusy && (
                <div className="flex items-center gap-2 px-3 py-2 text-xs text-slate-500 dark:text-slate-400">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600" aria-hidden="true" />
                  <span>Computing {activeSymbol} indicators and running analysis...</span>
                </div>
              )}

              {/* Contextual companion tools */}
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80 space-y-1">
                <p className="text-[10px] font-medium text-slate-400">Next steps for {activeSymbol}</p>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setActiveView('copilot')}
                    className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 text-[11px] text-slate-600 dark:text-slate-300 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400"
                  >
                    Ask Live Lens
                  </button>
                  <button
                    type="button"
                    onClick={() => onSwitchTab?.('backtest')}
                    className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 text-[11px] text-slate-600 dark:text-slate-300 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400"
                  >
                    Backtest this setup
                  </button>
                  <button
                    type="button"
                    onClick={() => onSwitchTab?.('scanner')}
                    className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 text-[11px] text-slate-600 dark:text-slate-300 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400"
                  >
                    Scan for similar setups
                  </button>
                </div>
              </div>
            </div>

            {/* Prompt Input */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!aiInput.trim()) return;
                void runChartAi('custom', aiInput);
              }}
              className="p-3 border-t border-slate-200 dark:border-slate-800 space-y-1.5"
            >
              <div className="flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 focus-within:border-blue-500">
                <input
                  type="text"
                  value={aiInput}
                  onChange={(e) => setAiInput(e.target.value)}
                  placeholder={`Ask about ${activeSymbol} (${activePreset.label})...`}
                  aria-label="Ask AI about this chart"
                  className="flex-1 min-w-0 bg-transparent text-xs text-slate-900 dark:text-slate-100 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={isAiBusy || !aiInput.trim() || candles.length < 5}
                  aria-label="Send chart question"
                  className="p-1.5 rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 shrink-0"
                >
                  <Send className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
              <p className="text-[10px] text-slate-400">
                Educational, not financial advice.
              </p>
            </form>
          </aside>
        )}

        {/* MOBILE/TABLET AI DRAWER */}
        {aiPanelOpen && (
          <div className="lg:hidden absolute inset-x-0 bottom-0 max-h-[65%] z-30 flex flex-col border-t border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl">
            <div className="px-3 py-2 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                  Chart Analyst · {activeSymbol} {activePreset.label}
                </span>
                {isAdmin || planKey === 'Admin' ? (
                  <span className="text-[10px] font-medium text-blue-600 dark:text-blue-400 shrink-0">
                    Admin
                  </span>
                ) : (
                  <span className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                    {quotaInfo
                      ? `${quotaInfo.remaining}/${quotaInfo.limit} left`
                      : `${Math.max(0, planCfg.monthlyAnalyses - analysesUsed)}/${planCfg.monthlyAnalyses} left`}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setAiPanelOpen(false)}
                aria-label="Close AI drawer"
                className="p-1 rounded text-slate-500"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <div className="flex gap-1.5 overflow-x-auto px-3 py-2 border-b border-slate-100 dark:border-slate-800">
              {(
                [
                  ['explain_move', 'Explain move'],
                  ['compare_timeframes', 'Compare TF'],
                  ['summarize_trend', 'Trend'],
                  ['key_levels', 'Key levels'],
                ] as const
              ).map(([preset, label]) => (
                <button
                  key={preset}
                  type="button"
                  disabled={isAiBusy || candles.length < 5}
                  onClick={() => void runChartAi(preset)}
                  className="px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  {label}
                </button>
              ))}
              <button
                type="button"
                disabled={candles.length < 2}
                onClick={() => handleChallengeIdea()}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Challenge</span>
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-3 space-y-2.5 text-xs">
              {limitPrompt && (
                <UpgradePrompt
                  compact
                  title={limitPrompt.title}
                  detail={limitPrompt.detail}
                  upgradeTier={limitPrompt.upgradeTier}
                  onUpgrade={() => setActiveView('plans')}
                />
              )}
              {activeMessages.length === 0 ? (
                <div className="space-y-2 py-2">
                  <p className="text-slate-500">Tap an action above or ask a question about {activeSymbol}.</p>
                  <button
                    type="button"
                    onClick={handleLoadSampleDemo}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-[11px] font-medium text-slate-700 dark:text-slate-200"
                  >
                    Try Sample Analysis (No Signup)
                  </button>
                </div>
              ) : (
                activeMessages.map((m) => (
                  <div
                    key={m.id}
                    className={
                      m.role === 'user'
                        ? 'text-blue-600 dark:text-blue-400 font-medium'
                        : 'rounded-xl p-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200'
                    }
                  >
                    {m.role === 'assistant' && m.structured ? (
                      <StructuredChartCard
                        data={m.structured}
                        cached={m.cached}
                        fallbackReason={m.fallbackReason}
                        latencyMs={m.latencyMs}
                        diff={m.diff}
                        onChallenge={() => handleChallengeIdea(m.structured?.bias, m.structured?.summary)}
                        retryDisabled={isAiBusy}
                        onRetry={() => void runChartAi(m.presetUsed || 'explain_move', m.questionUsed, true)}
                      />
                    ) : m.role === 'assistant' ? (
                      <div className="space-y-1.5">
                        {m.fallbackReason && (
                          <div className="flex items-center justify-between gap-2 text-[11px] text-amber-700 dark:text-amber-300">
                            <span>{m.fallbackReason}</span>
                            <button
                              type="button"
                              disabled={isAiBusy}
                              onClick={() => void runChartAi(m.presetUsed || 'explain_move', m.questionUsed, true)}
                              className="underline font-medium shrink-0"
                            >
                              Retry
                            </button>
                          </div>
                        )}
                        <MarkdownContent content={m.content} />
                      </div>
                    ) : (
                      m.content
                    )}
                  </div>
                ))
              )}
              {isAiBusy && (
                <div className="flex items-center gap-2 py-1 text-slate-500 dark:text-slate-400">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600" aria-hidden="true" />
                  <span>Analyzing {activeSymbol}...</span>
                </div>
              )}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!aiInput.trim()) return;
                void runChartAi('custom', aiInput);
              }}
              className="p-2 border-t border-slate-200 dark:border-slate-800 space-y-1"
            >
              <div className="flex gap-2">
                <input
                  type="text"
                  value={aiInput}
                  onChange={(e) => setAiInput(e.target.value)}
                  placeholder={`Ask about ${activeSymbol}...`}
                  aria-label="Ask AI about this chart"
                  className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-1.5 text-xs"
                />
                <button
                  type="submit"
                  disabled={isAiBusy || !aiInput.trim()}
                  className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-medium disabled:opacity-50"
                >
                  Ask
                </button>
              </div>
              <p className="text-[10px] text-slate-400">Educational, not financial advice.</p>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
