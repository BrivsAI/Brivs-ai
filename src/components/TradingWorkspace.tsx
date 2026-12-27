import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Camera,
  ChevronDown,
  ChevronUp,
  Download,
  HelpCircle,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Share2,
  Shield,
  Target,
  Trash2,
  Upload,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { authFetch } from '../utils/apiClient';
import { formatCurrency } from '../utils/brivsHelpers';
import {
  analyzeMarketData,
  calculateJournalStats,
  calculatePaperTradePnl,
  calculatePositionSize,
  computeMarketPlaybook,
  computeOptionsPayoff,
  exportTradesToCsv,
  type BacktestStrategyId,
  type MarketAnalysisSummary,
  type MarketCandle,
  type OptionLegInput,
  parseMarketCsv,
  runStrategyBacktest,
  SAMPLE_MARKET_CSV,
  scoreScannerRow,
  simulateMonteCarloEquity,
} from '../utils/tradingEngine';
import { MarkdownContent } from './MarkdownContent';
import { MarketTerminal } from './MarketTerminal';
import { TrackRecordDesk } from './TrackRecordDesk';
import { TradingViewDesk } from './TradingViewDesk';
import { ChartReplayDesk } from './ChartReplayDesk';
import { PaperTradingDesk } from './PaperTradingDesk';
import { CopilotWorkspace } from './CopilotWorkspace';
import { TeamDesk } from './TeamDesk';
import { downloadAnalysisShareCard, extractHighlightsFromMarkdown } from '../utils/shareAnalysisCard';

type TradingTab =
  | 'analyzer'
  | 'replay'
  | 'paper'
  | 'livelens'
  | 'team'
  | 'playbook'
  | 'trackrecord'
  | 'scanner'
  | 'backtest'
  | 'options'
  | 'montecarlo'
  | 'risk'
  | 'journal'
  | 'watchlist'
  | 'tradingview';

interface ScannerRow {
  symbol: string;
  price: number | null;
  dayChangePct: number | null;
  periodChangePct: number | null;
  rsi14: number | null;
  sma20: number | null;
  sma50: number | null;
  volumeRatio: number | null;
  trendContext: string;
  ok: boolean;
}

interface WatchlistEntry {
  id: string;
  symbol: string;
  bias: 'Bullish' | 'Bearish' | 'Neutral';
  support: string;
  resistance: string;
  invalidation: string;
  notes: string;
}

const WATCHLIST_STORAGE_KEY = 'brivs_trading_watchlist_v1';

const DEFAULT_WATCHLIST: WatchlistEntry[] = [
  {
    id: 'wl_1',
    symbol: 'SPY',
    bias: 'Neutral',
    support: '',
    resistance: '',
    invalidation: '',
    notes: 'Open SPY in the live chart to mark today’s key support, resistance, and invalidation levels.',
  },
  {
    id: 'wl_2',
    symbol: 'NVDA',
    bias: 'Neutral',
    support: '',
    resistance: '',
    invalidation: '',
    notes: 'Track earnings range, volume confirmation, and your risk level before entering.',
  },
];

function loadWatchlist(): WatchlistEntry[] {
  try {
    const raw = localStorage.getItem(WATCHLIST_STORAGE_KEY);
    if (!raw) return DEFAULT_WATCHLIST;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : DEFAULT_WATCHLIST;
  } catch {
    return DEFAULT_WATCHLIST;
  }
}

function MarketSvgChart({
  summary,
  chartStyle,
  showSma,
  showEma,
  showBollinger,
  showRsi,
}: {
  summary: MarketAnalysisSummary;
  chartStyle: 'line' | 'candles';
  showSma: boolean;
  showEma: boolean;
  showBollinger: boolean;
  showRsi: boolean;
}) {
  const width = 800;
  const height = showRsi ? 360 : 290;
  const padL = 58;
  const padR = 16;
  const padT = 16;
  const priceH = 190;
  const volTop = 218;
  const volH = 44;
  const rsiTop = 278;
  const rsiH = 56;

  const series = summary.series;
  const allPrices = series.flatMap((p) => {
    const vals: Array<number | null> =
      chartStyle === 'candles' ? [p.high, p.low, p.close] : [p.close];
    if (showSma) vals.push(p.sma20, p.sma50);
    if (showEma) vals.push(p.ema9, p.ema21);
    if (showBollinger) vals.push(p.bbUpper, p.bbLower);
    return vals.filter((v): v is number => v !== null);
  });

  const minPrice = Math.min(...allPrices);
  const maxPrice = Math.max(...allPrices);
  const range = maxPrice - minPrice || 1;
  const plotW = width - padL - padR;

  const xAt = (i: number) =>
    padL + (series.length <= 1 ? 0 : (i / (series.length - 1)) * plotW);
  const yAt = (price: number) => padT + ((maxPrice - price) / range) * priceH;
  const yRsi = (val: number) => rsiTop + ((100 - val) / 100) * rsiH;

  const maxVol = Math.max(...series.map((p) => p.volume), 1);
  const barW = Math.max(2, plotW / Math.max(series.length, 1) - 1.5);
  const candleW = Math.max(3, Math.min(10, barW * 0.85));

  const buildPath = (getter: (p: (typeof series)[number]) => number | null, yMapper = yAt) => {
    let d = '';
    series.forEach((pt, idx) => {
      const val = getter(pt);
      if (val === null) return;
      const cmd = d === '' ? 'M' : 'L';
      d += `${cmd}${xAt(idx).toFixed(1)},${yMapper(val).toFixed(1)} `;
    });
    return d.trim();
  };

  const closePath = buildPath((p) => p.close);
  const sma20Path = showSma ? buildPath((p) => p.sma20) : '';
  const sma50Path = showSma ? buildPath((p) => p.sma50) : '';
  const ema9Path = showEma ? buildPath((p) => p.ema9) : '';
  const ema21Path = showEma ? buildPath((p) => p.ema21) : '';
  const bbUpperPath = showBollinger ? buildPath((p) => p.bbUpper) : '';
  const bbLowerPath = showBollinger ? buildPath((p) => p.bbLower) : '';
  const rsiPath = showRsi ? buildPath((p) => p.rsi14, yRsi) : '';

  const ticks = [maxPrice, minPrice + range * 0.5, minPrice];

  return (
    <div className="space-y-2" data-testid="market-chart">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-400">
        <span className="font-medium text-slate-900 dark:text-slate-100">
          {summary.symbolLabel} · {summary.barCount} sessions ({summary.startDate} to {summary.endDate})
        </span>
        <div className="flex flex-wrap items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-0.5 bg-blue-600 inline-block" aria-hidden="true" />
            {chartStyle === 'candles' ? 'OHLC Candles' : 'Close'}
          </span>
          {showSma && (
            <>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-0.5 bg-amber-500 inline-block" aria-hidden="true" />
                20 SMA
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-0.5 bg-emerald-600 inline-block" aria-hidden="true" />
                50 SMA
              </span>
            </>
          )}
          {showEma && (
            <>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-0.5 bg-violet-500 inline-block" aria-hidden="true" />
                9 EMA
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-0.5 bg-pink-500 inline-block" aria-hidden="true" />
                21 EMA
              </span>
            </>
          )}
          {showBollinger && (
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-0.5 bg-slate-400 inline-block" aria-hidden="true" />
              BB (20,2)
            </span>
          )}
          {showRsi && (
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-0.5 bg-sky-500 inline-block" aria-hidden="true" />
              RSI (14)
            </span>
          )}
        </div>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-auto rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
        role="img"
        aria-label={`Historical price chart for ${summary.symbolLabel}`}
      >
        {ticks.map((tick, idx) => {
          const y = yAt(tick);
          return (
            <g key={idx}>
              <line
                x1={padL}
                y1={y}
                x2={width - padR}
                y2={y}
                stroke="currentColor"
                className="text-slate-200 dark:text-slate-800"
                strokeDasharray="3 3"
              />
              <text
                x={padL - 8}
                y={y + 4}
                textAnchor="end"
                className="fill-slate-500 dark:fill-slate-400 text-[11px] font-mono"
              >
                {tick.toFixed(2)}
              </text>
            </g>
          );
        })}

        {bbUpperPath && (
          <path d={bbUpperPath} fill="none" stroke="#94a3b8" strokeWidth="1" strokeDasharray="4 3" />
        )}
        {bbLowerPath && (
          <path d={bbLowerPath} fill="none" stroke="#94a3b8" strokeWidth="1" strokeDasharray="4 3" />
        )}
        {sma50Path && <path d={sma50Path} fill="none" stroke="#059669" strokeWidth="1.6" />}
        {sma20Path && <path d={sma20Path} fill="none" stroke="#d97706" strokeWidth="1.6" />}
        {ema21Path && <path d={ema21Path} fill="none" stroke="#ec4899" strokeWidth="1.5" />}
        {ema9Path && <path d={ema9Path} fill="none" stroke="#8b5cf6" strokeWidth="1.5" />}

        {chartStyle === 'candles' ? (
          series.map((pt, idx) => {
            const x = xAt(idx);
            const yHigh = yAt(pt.high);
            const yLow = yAt(pt.low);
            const yOpen = yAt(pt.open);
            const yClose = yAt(pt.close);
            const isUp = pt.close >= pt.open;
            const color = isUp ? '#16a34a' : '#dc2626';
            const bodyTop = Math.min(yOpen, yClose);
            const bodyH = Math.max(1.5, Math.abs(yOpen - yClose));
            return (
              <g key={idx}>
                <line x1={x} y1={yHigh} x2={x} y2={yLow} stroke={color} strokeWidth="1.2" />
                <rect
                  x={x - candleW / 2}
                  y={bodyTop}
                  width={candleW}
                  height={bodyH}
                  fill={color}
                  rx="0.5"
                />
              </g>
            );
          })
        ) : (
          closePath && <path d={closePath} fill="none" stroke="#2563eb" strokeWidth="2.2" />
        )}

        {/* Volume Subplot */}
        <line
          x1={padL}
          y1={volTop}
          x2={width - padR}
          y2={volTop}
          stroke="currentColor"
          className="text-slate-200 dark:text-slate-800"
        />
        {series.map((pt, idx) => {
          const h = (pt.volume / maxVol) * volH;
          const isUp = pt.close >= pt.open;
          return (
            <rect
              key={idx}
              x={xAt(idx) - barW / 2}
              y={volTop + volH - h}
              width={barW}
              height={Math.max(1, h)}
              fill={isUp ? 'rgba(22, 163, 74, 0.45)' : 'rgba(220, 38, 38, 0.45)'}
            />
          );
        })}

        {/* Optional RSI (14) Subplot */}
        {showRsi && (
          <g>
            <line
              x1={padL}
              y1={rsiTop}
              x2={width - padR}
              y2={rsiTop}
              stroke="currentColor"
              className="text-slate-200 dark:text-slate-800"
            />
            {[70, 30].map((lvl) => (
              <g key={lvl}>
                <line
                  x1={padL}
                  y1={yRsi(lvl)}
                  x2={width - padR}
                  y2={yRsi(lvl)}
                  stroke="currentColor"
                  className="text-slate-300 dark:text-slate-700"
                  strokeDasharray="3 3"
                />
                <text
                  x={padL - 8}
                  y={yRsi(lvl) + 3}
                  textAnchor="end"
                  className="fill-slate-400 text-[9px] font-mono"
                >
                  {lvl}
                </text>
              </g>
            ))}
            {rsiPath && <path d={rsiPath} fill="none" stroke="#0ea5e9" strokeWidth="1.6" />}
          </g>
        )}

        <text
          x={padL}
          y={height - 8}
          className="fill-slate-500 dark:fill-slate-400 text-[11px] font-mono"
        >
          {summary.startDate}
        </text>
        <text
          x={width - padR}
          y={height - 8}
          textAnchor="end"
          className="fill-slate-500 dark:fill-slate-400 text-[11px] font-mono"
        >
          {summary.endDate}
        </text>
      </svg>
    </div>
  );
}

function OptionsPayoffSvg({
  points,
  spotPrice,
}: {
  points: Array<{ price: number; pnl: number }>;
  spotPrice: number;
}) {
  if (points.length < 2) return null;
  const width = 680;
  const height = 220;
  const padL = 64;
  const padR = 16;
  const padT = 18;
  const padB = 26;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const prices = points.map((p) => p.price);
  const pnls = points.map((p) => p.pnl);
  const minP = Math.min(...prices);
  const maxP = Math.max(...prices);
  const minY = Math.min(...pnls, 0);
  const maxY = Math.max(...pnls, 0);
  const rangeP = maxP - minP || 1;
  const rangeY = maxY - minY || 1;

  const xAt = (p: number) => padL + ((p - minP) / rangeP) * plotW;
  const yAt = (v: number) => padT + ((maxY - v) / rangeY) * plotH;
  const zeroY = yAt(0);
  const spotX = xAt(Math.min(maxP, Math.max(minP, spotPrice)));

  const path = points
    .map((pt, idx) => `${idx === 0 ? 'M' : 'L'}${xAt(pt.price).toFixed(1)},${yAt(pt.pnl).toFixed(1)}`)
    .join(' ');

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="w-full h-auto rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
      role="img"
      aria-label="Options expiration payoff diagram"
    >
      <line
        x1={padL}
        y1={zeroY}
        x2={width - padR}
        y2={zeroY}
        stroke="currentColor"
        className="text-slate-300 dark:text-slate-700"
      />
      <line
        x1={spotX}
        y1={padT}
        x2={spotX}
        y2={padT + plotH}
        stroke="#2563eb"
        strokeWidth="1.2"
        strokeDasharray="4 3"
      />
      <path d={path} fill="none" stroke="#16a34a" strokeWidth="2.4" />
      <text x={padL - 8} y={padT + 8} textAnchor="end" className="fill-slate-500 text-[10px] font-mono">
        ${maxY.toFixed(0)}
      </text>
      <text x={padL - 8} y={zeroY + 3} textAnchor="end" className="fill-slate-500 text-[10px] font-mono">
        $0
      </text>
      <text x={padL - 8} y={padT + plotH} textAnchor="end" className="fill-slate-500 text-[10px] font-mono">
        ${minY.toFixed(0)}
      </text>
      <text x={spotX + 4} y={padT + 10} className="fill-blue-600 dark:fill-blue-400 text-[10px] font-mono">
        Spot ${spotPrice.toFixed(2)}
      </text>
      <text x={padL} y={height - 6} className="fill-slate-500 text-[10px] font-mono">
        ${minP.toFixed(1)}
      </text>
      <text x={width - padR} y={height - 6} textAnchor="end" className="fill-slate-500 text-[10px] font-mono">
        ${maxP.toFixed(1)}
      </text>
    </svg>
  );
}

function MonteCarloFanSvg({
  paths,
  startingCapital,
}: {
  paths: number[][];
  startingCapital: number;
}) {
  if (paths.length === 0 || paths[0].length < 2) return null;
  const width = 680;
  const height = 230;
  const padL = 66;
  const padR = 16;
  const padT = 16;
  const padB = 24;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const flat = paths.flat();
  const minY = Math.min(...flat, startingCapital * 0.5);
  const maxY = Math.max(...flat, startingCapital * 1.1);
  const rangeY = maxY - minY || 1;
  const steps = paths[0].length;

  const xAt = (i: number) => padL + (i / (steps - 1)) * plotW;
  const yAt = (v: number) => padT + ((maxY - v) / rangeY) * plotH;

  const sortedByEnd = [...paths].sort((a, b) => a[a.length - 1] - b[b.length - 1]);
  const medianPath = sortedByEnd[Math.floor(sortedByEnd.length / 2)] || paths[0];

  const buildCurve = (arr: number[]) =>
    arr.map((v, idx) => `${idx === 0 ? 'M' : 'L'}${xAt(idx).toFixed(1)},${yAt(v).toFixed(1)}`).join(' ');

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="w-full h-auto rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
      role="img"
      aria-label="Monte Carlo equity simulation paths"
    >
      <line
        x1={padL}
        y1={yAt(startingCapital)}
        x2={width - padR}
        y2={yAt(startingCapital)}
        stroke="currentColor"
        className="text-slate-300 dark:text-slate-700"
        strokeDasharray="4 3"
      />
      {paths.map((p, idx) => (
        <path
          key={idx}
          d={buildCurve(p)}
          fill="none"
          stroke={p[p.length - 1] >= startingCapital ? 'rgba(37, 99, 235, 0.25)' : 'rgba(220, 38, 38, 0.22)'}
          strokeWidth="1.2"
        />
      ))}
      <path d={buildCurve(medianPath)} fill="none" stroke="#16a34a" strokeWidth="2.4" />
      <text x={padL - 8} y={padT + 8} textAnchor="end" className="fill-slate-500 text-[10px] font-mono">
        ${Math.round(maxY).toLocaleString()}
      </text>
      <text x={padL - 8} y={yAt(startingCapital) + 3} textAnchor="end" className="fill-slate-500 text-[10px] font-mono">
        ${Math.round(startingCapital).toLocaleString()}
      </text>
      <text x={padL - 8} y={padT + plotH} textAnchor="end" className="fill-slate-500 text-[10px] font-mono">
        ${Math.round(minY).toLocaleString()}
      </text>
      <text x={padL} y={height - 6} className="fill-slate-500 text-[10px] font-mono">
        Trade 0
      </text>
      <text x={width - padR} y={height - 6} textAnchor="end" className="fill-slate-500 text-[10px] font-mono">
        Trade {steps - 1} (Median Path in Green)
      </text>
    </svg>
  );
}

function EquityCurveSvg({
  points,
  baseline = 0,
  labelPrefix = '$',
}: {
  points: Array<{ label: string; value: number }>;
  baseline?: number;
  labelPrefix?: string;
}) {
  if (points.length < 2) return null;
  const width = 640;
  const height = 160;
  const padL = 58;
  const padR = 14;
  const padT = 14;
  const padB = 22;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const vals = points.map((p) => p.value);
  const minVal = Math.min(...vals, baseline);
  const maxVal = Math.max(...vals, baseline);
  const range = maxVal - minVal || 1;

  const xAt = (i: number) => padL + (i / (points.length - 1)) * plotW;
  const yAt = (v: number) => padT + ((maxVal - v) / range) * plotH;

  const path = points
    .map((pt, i) => `${i === 0 ? 'M' : 'L'}${xAt(i).toFixed(1)},${yAt(pt.value).toFixed(1)}`)
    .join(' ');
  const isPositive = points[points.length - 1].value >= baseline;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="w-full h-auto rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
      role="img"
      aria-label="Simulated equity curve"
    >
      <line
        x1={padL}
        y1={yAt(baseline)}
        x2={width - padR}
        y2={yAt(baseline)}
        stroke="currentColor"
        className="text-slate-300 dark:text-slate-700"
        strokeDasharray="4 3"
      />
      <path
        d={path}
        fill="none"
        stroke={isPositive ? '#16a34a' : '#dc2626'}
        strokeWidth="2.2"
      />
      <text
        x={padL - 6}
        y={padT + 8}
        textAnchor="end"
        className="fill-slate-500 dark:fill-slate-400 text-[10px] font-mono"
      >
        {labelPrefix}
        {maxVal.toFixed(0)}
      </text>
      <text
        x={padL - 6}
        y={padT + plotH}
        textAnchor="end"
        className="fill-slate-500 dark:fill-slate-400 text-[10px] font-mono"
      >
        {labelPrefix}
        {minVal.toFixed(0)}
      </text>
      <text
        x={padL}
        y={height - 5}
        className="fill-slate-500 dark:fill-slate-400 text-[10px] font-mono"
      >
        {points[0].label}
      </text>
      <text
        x={width - padR}
        y={height - 5}
        textAnchor="end"
        className="fill-slate-500 dark:fill-slate-400 text-[10px] font-mono"
      >
        {points[points.length - 1].label}
      </text>
    </svg>
  );
}

export function TradingWorkspace() {
  const {
    trades,
    addTrade,
    deleteTrade,
    saveArtifact,
    incrementUsage,
    isAdmin,
    plan,
    subscriptionStatus,
    setActiveView,
    openHelp,
    pendingTradingTab,
    setPendingTradingTab,
  } = useWorkspace();
  const [terminalOverrideSymbol, setTerminalOverrideSymbol] = useState<string | undefined>(undefined);

  const hasFullSuiteEntitlement =
    isAdmin || (subscriptionStatus === 'active' && (plan === 'Pro' || plan === 'Ultimate' || plan === 'Team'));

  const [experienceMode, setExperienceMode] = useState<'simple' | 'pro'>(() => {
    try {
      const saved = localStorage.getItem('brivs_trading_mode_v1');
      if (saved === 'pro' || saved === 'simple') return saved;
    } catch {
      // Ignore storage errors
    }
    return hasFullSuiteEntitlement ? 'pro' : 'simple';
  });
  const [tab, setTab] = useState<TradingTab>('analyzer');

  // Auto-open all 9 Pro desks for Admin or active Pro/Ultimate buyers unless they explicitly chose Simple
  useEffect(() => {
    if (!hasFullSuiteEntitlement) return;
    try {
      const saved = localStorage.getItem('brivs_trading_mode_v1');
      if (saved !== 'simple') {
        setExperienceMode('pro');
      }
    } catch {
      setExperienceMode('pro');
    }
  }, [hasFullSuiteEntitlement]);

  const handleSetExperienceMode = useCallback((next: 'simple' | 'pro') => {
    setExperienceMode(next);
    try {
      localStorage.setItem('brivs_trading_mode_v1', next);
    } catch {
      // Ignore storage quota errors
    }
    if (next === 'simple') {
      setTab((prev) =>
        prev === 'analyzer' ||
        prev === 'replay' ||
        prev === 'paper' ||
        prev === 'livelens' ||
        prev === 'scanner' ||
        prev === 'journal' ||
        prev === 'trackrecord'
          ? prev
          : 'analyzer'
      );
    }
  }, []);

  // Jump straight to a specific trading tab when launched from Help Guide or Command Palette
  useEffect(() => {
    if (!pendingTradingTab) return;
    const validTabs: TradingTab[] = [
      'analyzer',
      'replay',
      'paper',
      'livelens',
      'playbook',
      'trackrecord',
      'scanner',
      'backtest',
      'options',
      'montecarlo',
      'risk',
      'journal',
      'watchlist',
      'tradingview',
      'team',
    ];
    if (validTabs.includes(pendingTradingTab as TradingTab)) {
      const target = pendingTradingTab as TradingTab;
      const simpleSet: TradingTab[] = ['analyzer', 'replay', 'paper', 'livelens', 'scanner', 'journal', 'trackrecord'];
      if (!simpleSet.includes(target)) {
        setExperienceMode('pro');
      }
      setTab(target);
    }
    setPendingTradingTab(null);
  }, [pendingTradingTab, setPendingTradingTab]);

  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!moreMenuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setMoreMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMoreMenuOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [moreMenuOpen]);

  // Tab 1: Analyzer + Live Market Lookup + Chart Screenshot Vision
  const [summary, setSummary] = useState<MarketAnalysisSummary | null>(null);
  const [liveSymbol, setLiveSymbol] = useState('SPY');
  const [showResearchBrief, setShowResearchBrief] = useState(false);
  const [showScreenshotReader, setShowScreenshotReader] = useState(false);
  const [liveTimeframe, setLiveTimeframe] = useState<'5d/15m' | '1mo/1d' | '3mo/1d' | '6mo/1d' | '1y/1wk'>('3mo/1d');
  const [isFetchingLive, setIsFetchingLive] = useState(false);
  const [chartStyle, setChartStyle] = useState<'line' | 'candles'>('candles');
  const [showSma, setShowSma] = useState(true);
  const [showEma, setShowEma] = useState(true);
  const [showBollinger, setShowBollinger] = useState(false);
  const [showRsi, setShowRsi] = useState(true);
  const [csvError, setCsvError] = useState<string | null>(null);
  const [observations, setObservations] = useState('');

  const handleTerminalSummaryChange = useCallback(
    (nextSummary: MarketAnalysisSummary | null, sym: string) => {
      setSummary(nextSummary);
      if (sym && sym !== 'SAMPLE') {
        setLiveSymbol(sym);
      }
    },
    []
  );
  const [scenarioA, setScenarioA] = useState({
    title: 'Trend Continuation',
    supporting: 'Price holding above rising 20-period moving average with expanding volume.',
    contradicting: 'RSI approaching extended territory; potential resistance near recent highs.',
    missing: 'Higher-timeframe weekly supply zone & upcoming earnings/macro calendar.',
  });
  const [scenarioB, setScenarioB] = useState({
    title: 'Pullback / Mean Reversion',
    supporting: 'Extended move away from 50-period SMA invites consolidation toward support.',
    contradicting: 'No lower-low structure break yet on daily closes.',
    missing: 'Confirmation of rejection candle or volume divergence.',
  });
  const [briefText, setBriefText] = useState('');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [briefSaved, setBriefSaved] = useState(false);

  // Chart Screenshot Vision
  const [chartImgDataUrl, setChartImgDataUrl] = useState<string | null>(null);
  const [chartImgMime, setChartImgMime] = useState('image/png');
  const [chartImgBase64, setChartImgBase64] = useState<string | null>(null);
  const [chartSymbolHint, setChartSymbolHint] = useState('');
  const [chartTimeframeHint, setChartTimeframeHint] = useState('1D');
  const [chartQuestion, setChartQuestion] = useState('');
  const [chartVisionReply, setChartVisionReply] = useState('');
  const [isAnalyzingChartImg, setIsAnalyzingChartImg] = useState(false);
  const [chartImgError, setChartImgError] = useState<string | null>(null);

  // Tab 2: Backtest Lab
  const [btStrategy, setBtStrategy] = useState<BacktestStrategyId>('sma-cross');
  const [btCapital, setBtCapital] = useState('10000');
  const [btStopAtr, setBtStopAtr] = useState('1.5');
  const [btTargetR, setBtTargetR] = useState('2.5');
  const [btCritique, setBtCritique] = useState('');
  const [isCritiquingBt, setIsCritiquingBt] = useState(false);
  const [btError, setBtError] = useState<string | null>(null);

  // Tab 3: Position & Risk Calculator
  const [riskSymbol, setRiskSymbol] = useState('AAPL');
  const [riskAccount, setRiskAccount] = useState('25000');
  const [riskPct, setRiskPct] = useState('1');
  const [riskDirection, setRiskDirection] = useState<'Long' | 'Short'>('Long');
  const [riskEntry, setRiskEntry] = useState('190.00');
  const [riskStop, setRiskStop] = useState('185.00');
  const [riskTarget, setRiskTarget] = useState('202.00');
  const [riskNotice, setRiskNotice] = useState<string | null>(null);

  // Tab 4: Paper-Trade Journal
  const [symbol, setSymbol] = useState('');
  const [direction, setDirection] = useState<'Long' | 'Short'>('Long');
  const [entryPrice, setEntryPrice] = useState('');
  const [exitPrice, setExitPrice] = useState('');
  const [quantity, setQuantity] = useState('');
  const [setup, setSetup] = useState('');
  const [notes, setNotes] = useState('');
  const [tradeDate, setTradeDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [tradeError, setTradeError] = useState<string | null>(null);
  const [journalSearch, setJournalSearch] = useState('');
  const [journalSideFilter, setJournalSideFilter] = useState<'All' | 'Long' | 'Short'>('All');
  const [checklist, setChecklist] = useState({
    trendChecked: true,
    invalidationDefined: true,
    riskSized: true,
    noImpulse: false,
  });
  const [reviewText, setReviewText] = useState('');
  const [isReviewing, setIsReviewing] = useState(false);

  // Tab 5: Watchlist & Gameplan
  const [watchlist, setWatchlist] = useState<WatchlistEntry[]>(() => loadWatchlist());
  const [wlSymbol, setWlSymbol] = useState('');
  const [wlBias, setWlBias] = useState<'Bullish' | 'Bearish' | 'Neutral'>('Bullish');
  const [wlSupport, setWlSupport] = useState('');
  const [wlResistance, setWlResistance] = useState('');
  const [wlInvalidation, setWlInvalidation] = useState('');
  const [wlNotes, setWlNotes] = useState('');
  const [marketNotes, setMarketNotes] = useState('');
  const [watchlistPlan, setWatchlistPlan] = useState('');
  const [isPlanningWatchlist, setIsPlanningWatchlist] = useState(false);
  const [watchlistError, setWatchlistError] = useState<string | null>(null);

  // Tab: Live Scanner
  const [scannerSymbols, setScannerSymbols] = useState('SPY, QQQ, NVDA, AAPL, TSLA, BTC-USD, AMD, MSFT');
  const [scannerRows, setScannerRows] = useState<ScannerRow[]>([]);
  const [isScanning, setIsScanning] = useState(false);
  const [scannerError, setScannerError] = useState<string | null>(null);

  // Tab: Options Lab
  const [optSpot, setOptSpot] = useState('595');
  const [optLegs, setOptLegs] = useState<OptionLegInput[]>([
    { type: 'call', side: 'long', strike: 590, premium: 11.5, contracts: 1 },
    { type: 'call', side: 'short', strike: 605, premium: 4.8, contracts: 1 },
  ]);

  // Tab: Monte Carlo & Kelly
  const [mcCapital, setMcCapital] = useState('25000');
  const [mcWinRate, setMcWinRate] = useState('48');
  const [mcAvgWinR, setMcAvgWinR] = useState('2.2');
  const [mcAvgLossR, setMcAvgLossR] = useState('1.0');
  const [mcRiskPct, setMcRiskPct] = useState('1.5');
  const [mcTrades, setMcTrades] = useState('60');

  // Tab: AI Playbook & War Room
  const [warRoomStyle, setWarRoomStyle] = useState<'Day Trade' | 'Swing' | 'Position'>('Swing');
  const [warRoomRiskPct, setWarRoomRiskPct] = useState('1');
  const [warRoomPlan, setWarRoomPlan] = useState('');
  const [isGeneratingWarRoom, setIsGeneratingWarRoom] = useState(false);
  const [warRoomError, setWarRoomError] = useState<string | null>(null);
  const [playbookSavedMsg, setPlaybookSavedMsg] = useState<string | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(WATCHLIST_STORAGE_KEY, JSON.stringify(watchlist));
    } catch {
      // Ignore storage quota errors
    }
  }, [watchlist]);

  const playbook = useMemo(() => (summary ? computeMarketPlaybook(summary) : null), [summary]);

  const scoredScannerRows = useMemo(
    () => scannerRows.map((row) => ({ ...row, signal: scoreScannerRow(row) })),
    [scannerRows]
  );

  const topBullSetup = useMemo(() => {
    const candidates = scoredScannerRows.filter((r) => r.ok && r.signal.verdict === 'Bullish');
    candidates.sort((a, b) => b.signal.score - a.signal.score);
    return candidates[0] ?? null;
  }, [scoredScannerRows]);

  const topBearSetup = useMemo(() => {
    const candidates = scoredScannerRows.filter((r) => r.ok && r.signal.verdict === 'Bearish');
    candidates.sort((a, b) => a.signal.score - b.signal.score);
    return candidates[0] ?? null;
  }, [scoredScannerRows]);

  const journalStats = useMemo(() => calculateJournalStats(trades), [trades]);

  const filteredTrades = useMemo(() => {
    return trades.filter((t) => {
      if (journalSideFilter !== 'All' && t.direction !== journalSideFilter) return false;
      if (journalSearch.trim()) {
        const q = journalSearch.trim().toLowerCase();
        return (
          t.symbol.toLowerCase().includes(q) ||
          t.setup.toLowerCase().includes(q) ||
          t.notes.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [trades, journalSearch, journalSideFilter]);

  const positionResult = useMemo(
    () =>
      calculatePositionSize({
        accountSize: Number.parseFloat(riskAccount),
        riskPct: Number.parseFloat(riskPct),
        entryPrice: Number.parseFloat(riskEntry),
        stopLoss: Number.parseFloat(riskStop),
        targetPrice: Number.parseFloat(riskTarget),
        direction: riskDirection,
      }),
    [riskAccount, riskPct, riskEntry, riskStop, riskTarget, riskDirection]
  );

  const backtestResult = useMemo(() => {
    if (!summary) return null;
    return runStrategyBacktest(summary.series, {
      strategy: btStrategy,
      initialCapital: Math.max(100, Number.parseFloat(btCapital) || 10000),
      stopAtrMult: Math.max(0.5, Number.parseFloat(btStopAtr) || 1.5),
      takeProfitR: Math.max(0.5, Number.parseFloat(btTargetR) || 2.5),
    });
  }, [summary, btStrategy, btCapital, btStopAtr, btTargetR]);

  const allStrategyComparison = useMemo(() => {
    if (!summary) return [];
    const cap = Math.max(100, Number.parseFloat(btCapital) || 10000);
    const stopMult = Math.max(0.5, Number.parseFloat(btStopAtr) || 1.5);
    const tpR = Math.max(0.5, Number.parseFloat(btTargetR) || 2.5);
    const ids: BacktestStrategyId[] = ['sma-cross', 'ema-pullback', 'rsi-reversion', 'bb-breakout'];
    return ids.map((id) => ({
      id,
      result: runStrategyBacktest(summary.series, {
        strategy: id,
        initialCapital: cap,
        stopAtrMult: stopMult,
        takeProfitR: tpR,
      }),
    }));
  }, [summary, btCapital, btStopAtr, btTargetR]);

  const optionsResult = useMemo(() => {
    const spot = Number.parseFloat(optSpot) || 100;
    return computeOptionsPayoff(spot, optLegs);
  }, [optSpot, optLegs]);

  const monteCarloResult = useMemo(() => {
    return simulateMonteCarloEquity({
      startingCapital: Number.parseFloat(mcCapital) || 25000,
      winRatePct: Number.parseFloat(mcWinRate) || 48,
      avgWinR: Number.parseFloat(mcAvgWinR) || 2.0,
      avgLossR: Number.parseFloat(mcAvgLossR) || 1.0,
      riskPerTradePct: Number.parseFloat(mcRiskPct) || 1.5,
      tradesCount: Number.parseFloat(mcTrades) || 60,
    });
  }, [mcCapital, mcWinRate, mcAvgWinR, mcAvgLossR, mcRiskPct, mcTrades]);

  const loadSampleDataset = () => {
    setCsvError(null);
    setBriefText('');
    setBriefSaved(false);
    setBtCritique('');
    const candles = parseMarketCsv(SAMPLE_MARKET_CSV);
    setSummary(analyzeMarketData(candles, 'Sample Dataset (65 Sessions)'));
  };

  const handleFetchLiveChart = async (symbolOverride?: string) => {
    const targetSym = (symbolOverride ?? liveSymbol).trim().toUpperCase();
    if (!targetSym) return;
    if (symbolOverride) setLiveSymbol(targetSym);
    setCsvError(null);
    setBriefText('');
    setBriefSaved(false);
    setBtCritique('');
    setIsFetchingLive(true);

    try {
      const [range, interval] = liveTimeframe.split('/');
      const res = await fetch(
        `/api/market/chart?symbol=${encodeURIComponent(targetSym)}&range=${encodeURIComponent(range)}&interval=${encodeURIComponent(interval)}`
      );
      const data = (await res.json()) as {
        symbol?: string;
        candles?: MarketCandle[];
        error?: string;
      };
      if (!res.ok || !Array.isArray(data.candles)) {
        throw new Error(data.error || `Could not fetch live data for ${targetSym}.`);
      }
      setSummary(analyzeMarketData(data.candles, `${data.symbol || targetSym} · Live (${liveTimeframe})`));
    } catch (err) {
      setCsvError(err instanceof Error ? err.message : 'Unable to fetch live market data.');
    } finally {
      setIsFetchingLive(false);
    }
  };

  const handleRunScanner = async () => {
    setScannerError(null);
    setIsScanning(true);
    try {
      const res = await fetch(`/api/market/scanner?symbols=${encodeURIComponent(scannerSymbols)}`);
      const data = (await res.json()) as { rows?: ScannerRow[]; error?: string };
      if (!res.ok || !Array.isArray(data.rows)) {
        throw new Error(data.error || 'Scanner could not load tickers.');
      }
      setScannerRows(data.rows);
    } catch (err) {
      setScannerError(err instanceof Error ? err.message : 'Market scanner unavailable right now.');
    } finally {
      setIsScanning(false);
    }
  };

  useEffect(() => {
    if (tab === 'scanner' && scannerRows.length === 0 && !isScanning) {
      void handleRunScanner();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  const handleCsvUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCsvError(null);
    setBriefText('');
    setBriefSaved(false);
    setBtCritique('');

    const reader = new FileReader();
    reader.onload = () => {
      try {
        const text = String(reader.result || '');
        const candles = parseMarketCsv(text);
        const label = file.name.replace(/\.[^.]+$/, '');
        setSummary(analyzeMarketData(candles, label));
      } catch (err) {
        setCsvError(err instanceof Error ? err.message : 'Unable to parse CSV file.');
      }
    };
    reader.readAsText(file);
  };

  const handleChartScreenshotUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setChartImgError(null);
    if (!file.type.startsWith('image/')) {
      setChartImgError('Please choose a PNG, JPG, or WebP screenshot.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
      setChartImgDataUrl(dataUrl);
      setChartImgMime(file.type || 'image/png');
      setChartImgBase64(base64);
    };
    reader.readAsDataURL(file);
  };

  const handleAnalyzeChartScreenshot = async () => {
    if (!chartImgBase64) return;
    setIsAnalyzingChartImg(true);
    setChartImgError(null);
    try {
      const res = await authFetch('/api/ai/analyze-chart-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: chartImgBase64,
          mimeType: chartImgMime,
          symbol: chartSymbolHint,
          timeframe: chartTimeframeHint,
          question: chartQuestion,
        }),
      });
      const data = (await res.json()) as { analysis?: string; error?: string };
      if (!res.ok) throw new Error(data.error || 'Could not analyze chart screenshot.');
      setChartVisionReply(data.analysis || '');
      await incrementUsage('analysis');
    } catch (err) {
      setChartImgError(err instanceof Error ? err.message : 'Failed to analyze chart screenshot.');
    } finally {
      setIsAnalyzingChartImg(false);
    }
  };

  const handleGenerateBrief = async () => {
    if (!summary) return;
    setIsAnalyzing(true);
    setCsvError(null);
    setBriefSaved(false);
    try {
      const metrics = {
        dataset: summary.symbolLabel,
        sessions: summary.barCount,
        dateRange: `${summary.startDate} to ${summary.endDate}`,
        latestClose: summary.latestClose,
        periodChangePct: summary.periodChangePct,
        sma20: summary.sma20,
        sma50: summary.sma50,
        ema9: summary.ema9,
        ema21: summary.ema21,
        rsi14: summary.rsi14,
        macd: summary.macd,
        macdSignal: summary.macdSignal,
        atr14: summary.atr14,
        latestVolume: summary.latestVolume,
        avgVolume: summary.avgVolume,
        volumeRatio: summary.volumeRatio,
        supportLevels: summary.supportLevels,
        resistanceLevels: summary.resistanceLevels,
        trendContext: summary.trendContext,
      };
      const res = await authFetch('/api/ai/analyze-market', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ metrics, observations, scenarioA, scenarioB }),
      });
      const data = (await res.json()) as { brief?: string; error?: string };
      if (!res.ok) throw new Error(data.error || 'Could not generate research brief.');
      setBriefText(data.brief || '');
      await incrementUsage('analysis');
    } catch (err) {
      setCsvError(err instanceof Error ? err.message : 'Failed to analyze dataset.');
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleCritiqueBacktest = async () => {
    if (!backtestResult || !summary) return;
    setIsCritiquingBt(true);
    setBtError(null);
    try {
      const res = await authFetch('/api/ai/backtest-review', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          strategyName: backtestResult.strategyName,
          symbol: summary.symbolLabel,
          stats: {
            totalReturnPct: backtestResult.totalReturnPct,
            maxDrawdownPct: backtestResult.maxDrawdownPct,
            winRatePct: backtestResult.winRatePct,
            profitFactor: backtestResult.profitFactor,
            tradeCount: backtestResult.tradeCount,
          },
          recentTrades: backtestResult.trades,
        }),
      });
      const data = (await res.json()) as { critique?: string; error?: string };
      if (!res.ok) throw new Error(data.error || 'Could not review backtest.');
      setBtCritique(data.critique || '');
      await incrementUsage('analysis');
    } catch (err) {
      setBtError(err instanceof Error ? err.message : 'Unable to review backtest.');
    } finally {
      setIsCritiquingBt(false);
    }
  };

  const handleDownloadReport = () => {
    if (!summary) return;
    const lines = [
      `# BRIVS AI Market Research Report — ${summary.symbolLabel}`,
      `Date Range: ${summary.startDate} to ${summary.endDate} (${summary.barCount} sessions)`,
      '',
      '## Calculated Metrics',
      `- Latest Close: $${summary.latestClose.toFixed(2)}`,
      `- Period Change: ${summary.periodChangePct >= 0 ? '+' : ''}${summary.periodChangePct}%`,
      `- 20-Period SMA: ${summary.sma20 !== null ? `$${summary.sma20.toFixed(2)}` : 'N/A'}`,
      `- 50-Period SMA: ${summary.sma50 !== null ? `$${summary.sma50.toFixed(2)}` : 'N/A'}`,
      `- 9 / 21 EMA: ${summary.ema9 !== null ? `$${summary.ema9.toFixed(2)}` : 'N/A'} / ${summary.ema21 !== null ? `$${summary.ema21.toFixed(2)}` : 'N/A'}`,
      `- RSI (14): ${summary.rsi14 !== null ? summary.rsi14.toFixed(2) : 'N/A'}`,
      `- ATR (14): ${summary.atr14 !== null ? `$${summary.atr14.toFixed(2)}` : 'N/A'}`,
      `- Volume Ratio (Latest / Avg): ${summary.volumeRatio}x`,
      `- Structure: ${summary.trendContext}`,
      '',
      briefText ? `## AI Research Brief\n${briefText}` : '',
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `market-research-${summary.symbolLabel.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSaveReport = async () => {
    if (!summary) return;
    await saveArtifact({
      kind: 'market-report',
      title: `Market Report: ${summary.symbolLabel}`,
      summary: `${summary.trendContext} · Close $${summary.latestClose.toFixed(2)}`,
      content: briefText || summary.trendContext,
    });
    setBriefSaved(true);
  };

  const handleLogRiskToJournal = async () => {
    if (!positionResult.valid) return;
    const cleanSym = riskSymbol.trim().toUpperCase() || 'SYMBOL';
    setSymbol(cleanSym);
    setDirection(riskDirection);
    setEntryPrice(riskEntry);
    setExitPrice(riskTarget);
    setQuantity(String(Math.max(1, Math.round(positionResult.shares))));
    setSetup(`Planned ${positionResult.riskRewardRatio}R setup`);
    setNotes(
      `Risk ${riskPct}% ($${positionResult.riskDollars}) with stop at $${riskStop}.`
    );
    setTab('journal');
  };

  const handleSendRiskToWatchlist = () => {
    const cleanSym = riskSymbol.trim().toUpperCase();
    if (!cleanSym) return;
    const entry: WatchlistEntry = {
      id: `wl_${Date.now()}`,
      symbol: cleanSym,
      bias: riskDirection === 'Long' ? 'Bullish' : 'Bearish',
      support: riskDirection === 'Long' ? riskStop : riskTarget,
      resistance: riskDirection === 'Long' ? riskTarget : riskStop,
      invalidation: riskStop,
      notes: `Sized for ${positionResult.shares} units (${positionResult.riskRewardRatio}R target).`,
    };
    setWatchlist((prev) => [entry, ...prev.filter((w) => w.symbol !== cleanSym)]);
    setRiskNotice(`Added ${cleanSym} to Watchlist & Plan.`);
    setTimeout(() => setRiskNotice(null), 2500);
  };

  const handleAddTrade = async (e: React.FormEvent) => {
    e.preventDefault();
    setTradeError(null);
    const cleanSymbol = symbol.trim().toUpperCase();
    const entry = Number.parseFloat(entryPrice);
    const exit = Number.parseFloat(exitPrice);
    const qty = Number.parseFloat(quantity);

    if (!cleanSymbol) {
      setTradeError('Enter a ticker or symbol.');
      return;
    }
    if (!Number.isFinite(entry) || entry <= 0 || !Number.isFinite(exit) || exit <= 0 || !Number.isFinite(qty) || qty <= 0) {
      setTradeError('Entry price, exit price, and quantity must be positive numbers.');
      return;
    }

    const pnl = calculatePaperTradePnl({
      direction,
      entryPrice: entry,
      exitPrice: exit,
      quantity: qty,
    });

    await addTrade({
      id: `trade_${Date.now()}`,
      symbol: cleanSymbol,
      direction,
      entryPrice: entry,
      exitPrice: exit,
      quantity: qty,
      pnl,
      setup: setup.trim() || 'Manual setup',
      notes: notes.trim(),
      tradeDate,
    });

    setSymbol('');
    setEntryPrice('');
    setExitPrice('');
    setQuantity('');
    setSetup('');
    setNotes('');
  };

  const handleExportCsv = () => {
    const csv = exportTradesToCsv(trades);
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'brivs-paper-trade-journal.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleRunTradeReview = async () => {
    setIsReviewing(true);
    setTradeError(null);
    try {
      const res = await authFetch('/api/ai/review-trades', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ stats: journalStats, trades }),
      });
      const data = (await res.json()) as { review?: string; error?: string };
      if (!res.ok) throw new Error(data.error || 'Could not review journal.');
      setReviewText(data.review || '');
      await incrementUsage('analysis');
    } catch (err) {
      setTradeError(err instanceof Error ? err.message : 'Unable to review journal.');
    } finally {
      setIsReviewing(false);
    }
  };

  const handleAddWatchlistItem = (e: React.FormEvent) => {
    e.preventDefault();
    const sym = wlSymbol.trim().toUpperCase();
    if (!sym) return;
    setWatchlist((prev) => [
      {
        id: `wl_${Date.now()}`,
        symbol: sym,
        bias: wlBias,
        support: wlSupport.trim() || '—',
        resistance: wlResistance.trim() || '—',
        invalidation: wlInvalidation.trim() || '—',
        notes: wlNotes.trim(),
      },
      ...prev,
    ]);
    setWlSymbol('');
    setWlSupport('');
    setWlResistance('');
    setWlInvalidation('');
    setWlNotes('');
  };

  const handleGenerateWatchlistPlan = async () => {
    setIsPlanningWatchlist(true);
    setWatchlistError(null);
    try {
      const res = await authFetch('/api/ai/watchlist-plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: watchlist, marketNotes }),
      });
      const data = (await res.json()) as { plan?: string; error?: string };
      if (!res.ok) throw new Error(data.error || 'Could not generate session gameplan.');
      setWatchlistPlan(data.plan || '');
      await incrementUsage('analysis');
    } catch (err) {
      setWatchlistError(err instanceof Error ? err.message : 'Unable to build watchlist gameplan.');
    } finally {
      setIsPlanningWatchlist(false);
    }
  };

  const handleLoadPlaybookIntoRisk = () => {
    if (!playbook || !summary) return;
    const entryMid = (playbook.entryLow + playbook.entryHigh) / 2;
    setRiskSymbol(liveSymbol.trim().toUpperCase() || 'TICKER');
    setRiskDirection(playbook.direction === 'Short' ? 'Short' : 'Long');
    setRiskEntry(entryMid.toFixed(2));
    setRiskStop(playbook.stopLoss.toFixed(2));
    setRiskTarget(playbook.target2.toFixed(2));
    setRiskPct(warRoomRiskPct || '1');
    setRiskNotice(`Loaded ${liveSymbol.trim().toUpperCase() || 'chart'} ${playbook.direction === 'Short' ? 'Short' : 'Long'} playbook levels into the position sizer.`);
    setTab('risk');
  };

  const handleSavePlaybookToWatchlist = () => {
    if (!playbook || !summary) return;
    const sym = (liveSymbol || 'TICKER').trim().toUpperCase();
    const entry: WatchlistEntry = {
      id: `wl_${Date.now()}`,
      symbol: sym,
      bias:
        playbook.direction === 'Long'
          ? 'Bullish'
          : playbook.direction === 'Short'
          ? 'Bearish'
          : 'Neutral',
      support: `$${(summary.supportLevels[summary.supportLevels.length - 1] ?? playbook.entryLow).toFixed(2)}`,
      resistance: `$${(summary.resistanceLevels[0] ?? playbook.target1).toFixed(2)}`,
      invalidation: `$${playbook.stopLoss.toFixed(2)}`,
      notes: `${playbook.grade} (${playbook.confluenceScore >= 0 ? '+' : ''}${playbook.confluenceScore}) — ${playbook.actionHeadline}`,
    };
    setWatchlist((prev) => [entry, ...prev.filter((w) => w.symbol !== sym)].slice(0, 20));
    setPlaybookSavedMsg(`Saved ${sym} (${playbook.grade}) to Watchlist.`);
    window.setTimeout(() => setPlaybookSavedMsg(null), 3500);
  };

  const handleGenerateWarRoom = async () => {
    if (!summary || !playbook || isGeneratingWarRoom) return;
    setWarRoomError(null);
    setIsGeneratingWarRoom(true);
    try {
      const res = await authFetch('/api/ai/trade-playbook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: liveSymbol.trim().toUpperCase() || 'TICKER',
          style: warRoomStyle,
          riskPct: Number.parseFloat(warRoomRiskPct) || 1,
          metrics: {
            latestClose: summary.latestClose,
            periodChangePct: summary.periodChangePct,
            sma20: summary.sma20,
            sma50: summary.sma50,
            ema9: summary.ema9,
            ema21: summary.ema21,
            rsi14: summary.rsi14,
            atr14: summary.atr14,
            macd: summary.macd,
            macdSignal: summary.macdSignal,
            volumeRatio: summary.volumeRatio,
            supportLevels: summary.supportLevels,
            resistanceLevels: summary.resistanceLevels,
            trendContext: summary.trendContext,
          },
          playbook,
        }),
      });
      const data = (await res.json()) as { plan?: string; error?: string };
      if (!res.ok) throw new Error(data.error || 'Could not generate AI War Room game plan.');
      setWarRoomPlan(data.plan || '');
      await incrementUsage('analysis');
    } catch (err) {
      setWarRoomError(err instanceof Error ? err.message : 'Unable to reach AI War Room.');
    } finally {
      setIsGeneratingWarRoom(false);
    }
  };

  const PRIMARY_TABS: Array<{ id: TradingTab; label: string }> = [
    { id: 'analyzer', label: 'Terminal' },
    { id: 'replay', label: 'Replay' },
    { id: 'paper', label: 'Paper' },
    { id: 'livelens', label: 'Live Lens' },
    { id: 'scanner', label: 'Scanner' },
    { id: 'journal', label: 'Journal' },
    { id: 'trackrecord', label: 'Track Record' },
  ];

  const MORE_TABS: Array<{ id: TradingTab; label: string; proOnly?: boolean }> = [
    { id: 'team', label: 'Team Hub ($250/yr)' },
    { id: 'tradingview', label: 'TradingView' },
    { id: 'playbook', label: 'Playbook', proOnly: true },
    { id: 'backtest', label: 'Backtest', proOnly: true },
    { id: 'options', label: 'Options', proOnly: true },
    { id: 'montecarlo', label: 'Monte Carlo', proOnly: true },
    { id: 'risk', label: 'Risk', proOnly: true },
    { id: 'watchlist', label: 'Watchlist', proOnly: true },
  ];

  const visibleMoreTabs =
    experienceMode === 'simple'
      ? MORE_TABS.filter((t) => !t.proOnly)
      : MORE_TABS;
  const activeMoreTab = visibleMoreTabs.find((t) => t.id === tab);
  const isTerminalTab = tab === 'analyzer';

  return (
    <div
      className={
        isTerminalTab
          ? 'w-full min-w-0 px-2.5 sm:px-4 py-2 space-y-2'
          : 'max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6'
      }
    >
      <div className={isTerminalTab ? 'w-full min-w-0' : 'space-y-3'}>
        {isTerminalTab ? (
          <h1 className="sr-only">Market Workspace</h1>
        ) : (
          <div className="space-y-1">
            <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
              Market Workspace
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              {experienceMode === 'simple'
                ? 'Live charts, replay practice, paper trading, live lens, scanner, and trade notes.'
                : 'Live charting terminal, AI analyst, replay game, paper trading, Live Lens, scanner, track record, and quant desks under More.'}
            </p>
          </div>
        )}

        {/* Workspace Switch + More Menu + Simple / Pro Experience Toggle */}
        <div className="flex flex-wrap items-center justify-between gap-2 max-w-full">
          <div className="flex flex-nowrap items-center gap-1.5 w-full sm:w-auto max-w-full min-w-0">
            <div className="flex items-center gap-0.5 sm:gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800 overflow-x-auto flex-1 sm:flex-initial max-w-full min-w-0">
              {PRIMARY_TABS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setTab(t.id);
                    setMoreMenuOpen(false);
                  }}
                  className={`px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    tab === t.id
                      ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div ref={moreMenuRef} className="relative shrink-0">
              <button
                type="button"
                aria-haspopup="menu"
                aria-expanded={moreMenuOpen}
                onClick={() => setMoreMenuOpen((v) => !v)}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
                  activeMoreTab
                    ? 'border-blue-500/60 bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <span>{activeMoreTab ? `More: ${activeMoreTab.label}` : 'More'}</span>
                <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              {moreMenuOpen && (
                <div
                  role="menu"
                  className="absolute left-0 top-full mt-1.5 z-40 w-44 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-lg py-1"
                >
                  {MORE_TABS.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        if (item.proOnly) {
                          setExperienceMode('pro');
                        }
                        setTab(item.id);
                        setMoreMenuOpen(false);
                      }}
                      className={`w-full flex items-center justify-between px-3 py-2 text-left text-xs transition-colors ${
                        tab === item.id
                          ? 'bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400 font-medium'
                          : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      <span>{item.label}</span>
                      {item.proOnly && experienceMode === 'simple' && (
                        <span className="text-[10px] text-slate-400">Pro</span>
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => openHelp(tab)}
              aria-label="Open tool help guide"
              title="How this tool works (optional)"
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              <HelpCircle className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Help</span>
            </button>
            <div
              role="group"
              aria-label="Workspace complexity"
              className="inline-flex items-center p-0.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
            >
              <button
                type="button"
                onClick={() => handleSetExperienceMode('simple')}
                aria-pressed={experienceMode === 'simple'}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap ${
                  experienceMode === 'simple'
                    ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                Simple
              </button>
              <button
                type="button"
                onClick={() => handleSetExperienceMode('pro')}
                aria-pressed={experienceMode === 'pro'}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap ${
                  experienceMode === 'pro'
                    ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                Pro
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* TAB 1: FLAGSHIP MARKET TERMINAL + COLLAPSIBLE RESEARCH BRIEF & VISION READER */}
      {tab === 'analyzer' && (
        <div className="space-y-3">
          <MarketTerminal
            externalSymbol={terminalOverrideSymbol}
            onSummaryChange={handleTerminalSummaryChange}
            onSwitchTab={(t) => setTab(t)}
            onOpenTrackRecord={() => setTab('trackrecord')}
          />

          {/* Compact Utility Strip below terminal hero */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-4 min-w-0">
              {summary && playbook ? (
                <>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      Signal
                    </span>
                    <span
                      className={`text-xs font-semibold ${
                        playbook.direction === 'Long'
                          ? 'text-green-600 dark:text-green-400'
                          : playbook.direction === 'Short'
                          ? 'text-red-600 dark:text-red-400'
                          : 'text-slate-800 dark:text-slate-200'
                      }`}
                    >
                      {playbook.bias}
                    </span>
                  </div>
                  <div className="flex items-center gap-3 text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300 shrink-0">
                    <span>
                      Score {playbook.confluenceScore >= 0 ? '+' : ''}
                      {playbook.confluenceScore}
                    </span>
                    <span>Grade {playbook.grade}</span>
                    <span>R:R 1:{playbook.riskRewardRatio}</span>
                  </div>
                </>
              ) : (
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Educational technical analysis only — not financial advice.
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 min-w-0">
              {summary && playbook && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      handleSetExperienceMode('pro');
                      setTab('playbook');
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-medium hover:bg-blue-700 whitespace-nowrap shrink-0"
                  >
                    <Target className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Open Full Playbook</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      handleSetExperienceMode('pro');
                      handleLoadPlaybookIntoRisk();
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                  >
                    <Shield className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Size This Trade</span>
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => setShowResearchBrief((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                <span>Scenario Brief</span>
                {showResearchBrief ? (
                  <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                )}
              </button>
              <button
                type="button"
                onClick={() => setShowScreenshotReader((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Screenshot Reader</span>
                {showScreenshotReader ? (
                  <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          {showResearchBrief && (
            <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="space-y-1">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Live Market Chart or Historical CSV Data
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Pull real OHLCV prices for any stock, ETF, or crypto ticker (SPY, NVDA, BTC-USD), or import your own CSV.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={loadSampleDataset}
                  className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                >
                  Load Sample Dataset
                </button>
                <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap shrink-0">
                  <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Import CSV</span>
                  <input
                    type="file"
                    accept=".csv,.txt"
                    onChange={handleCsvUpload}
                    className="sr-only"
                  />
                </label>
              </div>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleFetchLiveChart();
              }}
              className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-100 dark:border-slate-800"
            >
              <input
                type="text"
                value={liveSymbol}
                onChange={(e) => setLiveSymbol(e.target.value.toUpperCase())}
                placeholder="Ticker (SPY, NVDA, BTC-USD)"
                aria-label="Live ticker symbol"
                className="w-40 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm font-mono uppercase text-slate-900 dark:text-slate-100"
              />
              <select
                value={liveTimeframe}
                onChange={(e) => setLiveTimeframe(e.target.value as typeof liveTimeframe)}
                aria-label="Chart timeframe"
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
              >
                <option value="5d/15m">5 Days · 15m</option>
                <option value="1mo/1d">1 Month · Daily</option>
                <option value="3mo/1d">3 Months · Daily</option>
                <option value="6mo/1d">6 Months · Daily</option>
                <option value="1y/1wk">1 Year · Weekly</option>
              </select>
              <button
                type="submit"
                disabled={isFetchingLive || !liveSymbol.trim()}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                {isFetchingLive ? (
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Activity className="w-4 h-4" aria-hidden="true" />
                )}
                <span>{isFetchingLive ? 'Loading...' : 'Fetch Live Chart'}</span>
              </button>
              <div className="flex flex-wrap items-center gap-1.5 ml-auto">
                {['SPY', 'QQQ', 'NVDA', 'AAPL', 'TSLA', 'BTC-USD'].map((sym) => (
                  <button
                    key={sym}
                    type="button"
                    disabled={isFetchingLive}
                    onClick={() => void handleFetchLiveChart(sym)}
                    className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 text-xs font-mono text-slate-600 dark:text-slate-300 hover:border-blue-500/60 hover:text-blue-600 dark:hover:text-blue-400"
                  >
                    {sym}
                  </button>
                ))}
              </div>
            </form>
          </div>

          {csvError && (
            <div role="alert" className="text-sm text-red-600 dark:text-red-400">
              {csvError}
            </div>
          )}

          {summary && (
            <>
              {playbook && (
                <div className="bg-white dark:bg-slate-900 border border-blue-200 dark:border-blue-900/70 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="flex items-start sm:items-center gap-4 flex-wrap">
                    <div className="shrink-0">
                      <p className="text-[11px] font-medium text-blue-600 dark:text-blue-400">
                        Live Signal Verdict
                      </p>
                      <p className="text-lg font-bold text-slate-900 dark:text-slate-100 leading-tight">
                        <span
                          className={
                            playbook.direction === 'Long'
                              ? 'text-green-600 dark:text-green-400'
                              : playbook.direction === 'Short'
                              ? 'text-red-600 dark:text-red-400'
                              : 'text-slate-900 dark:text-slate-100'
                          }
                        >
                          {playbook.bias}
                        </span>
                      </p>
                    </div>
                    <div className="h-9 w-px bg-slate-200 dark:bg-slate-800 hidden sm:block" aria-hidden="true" />
                    <div className="flex items-center gap-5 shrink-0">
                      <div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">Score</p>
                        <p className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                          {playbook.confluenceScore >= 0 ? '+' : ''}
                          {playbook.confluenceScore}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">Grade</p>
                        <p className="text-base font-bold font-mono text-slate-900 dark:text-slate-100">
                          {playbook.grade}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">R:R</p>
                        <p className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                          1:{playbook.riskRewardRatio}
                        </p>
                      </div>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300 max-w-md">
                      {playbook.actionHeadline}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setTab('playbook')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 text-white text-xs font-medium hover:bg-blue-700 whitespace-nowrap shrink-0"
                    >
                      <Target className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Open Full Playbook</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleLoadPlaybookIntoRisk}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                    >
                      <Shield className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Size This Trade</span>
                    </button>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Latest Close</p>
                  <p className="text-lg font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
                    ${summary.latestClose.toFixed(2)}
                  </p>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Period Change</p>
                  <p
                    className={`text-lg font-semibold font-mono tabular-nums mt-1 ${
                      summary.periodChangePct >= 0
                        ? 'text-green-600 dark:text-green-400'
                        : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {summary.periodChangePct >= 0 ? '+' : ''}
                    {summary.periodChangePct.toFixed(2)}%
                  </p>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
                  <p className="text-xs text-slate-500 dark:text-slate-400">20 / 50 SMA</p>
                  <p className="text-sm font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1.5">
                    {summary.sma20 !== null ? `$${summary.sma20.toFixed(1)}` : '—'} /{' '}
                    {summary.sma50 !== null ? `$${summary.sma50.toFixed(1)}` : '—'}
                  </p>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
                  <p className="text-xs text-slate-500 dark:text-slate-400">9 / 21 EMA</p>
                  <p className="text-sm font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1.5">
                    {summary.ema9 !== null ? `$${summary.ema9.toFixed(1)}` : '—'} /{' '}
                    {summary.ema21 !== null ? `$${summary.ema21.toFixed(1)}` : '—'}
                  </p>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
                  <p className="text-xs text-slate-500 dark:text-slate-400">RSI (14)</p>
                  <p className="text-lg font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
                    {summary.rsi14 !== null ? summary.rsi14.toFixed(1) : '—'}
                  </p>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
                  <p className="text-xs text-slate-500 dark:text-slate-400">MACD / Sig</p>
                  <p className="text-sm font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1.5">
                    {summary.macd !== null ? summary.macd.toFixed(2) : '—'} /{' '}
                    {summary.macdSignal !== null ? summary.macdSignal.toFixed(2) : '—'}
                  </p>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
                  <p className="text-xs text-slate-500 dark:text-slate-400">ATR (14) · Vol</p>
                  <p className="text-sm font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1.5 whitespace-nowrap">
                    {summary.atr14 !== null ? `$${summary.atr14.toFixed(2)}` : '—'} · {summary.volumeRatio}x
                  </p>
                </div>
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-3 text-xs">
                    <div className="inline-flex p-0.5 rounded-md bg-slate-100 dark:bg-slate-800">
                      {(['candles', 'line'] as const).map((styleOpt) => (
                        <button
                          key={styleOpt}
                          type="button"
                          onClick={() => setChartStyle(styleOpt)}
                          className={`px-2 py-0.5 rounded text-[11px] font-medium ${
                            chartStyle === styleOpt
                              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {styleOpt === 'candles' ? 'Candles' : 'Line'}
                        </button>
                      ))}
                    </div>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer text-slate-700 dark:text-slate-300">
                      <input
                        type="checkbox"
                        checked={showSma}
                        onChange={(e) => setShowSma(e.target.checked)}
                        className="rounded border-slate-300 text-blue-600"
                      />
                      <span>20/50 SMA</span>
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer text-slate-700 dark:text-slate-300">
                      <input
                        type="checkbox"
                        checked={showEma}
                        onChange={(e) => setShowEma(e.target.checked)}
                        className="rounded border-slate-300 text-blue-600"
                      />
                      <span>9/21 EMA</span>
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer text-slate-700 dark:text-slate-300">
                      <input
                        type="checkbox"
                        checked={showBollinger}
                        onChange={(e) => setShowBollinger(e.target.checked)}
                        className="rounded border-slate-300 text-blue-600"
                      />
                      <span>Bollinger Bands</span>
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer text-slate-700 dark:text-slate-300">
                      <input
                        type="checkbox"
                        checked={showRsi}
                        onChange={(e) => setShowRsi(e.target.checked)}
                        className="rounded border-slate-300 text-blue-600"
                      />
                      <span>RSI (14)</span>
                    </label>
                  </div>
                  <div className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    Support: {summary.supportLevels.length ? summary.supportLevels.map((v) => `$${v}`).join(', ') : '—'} · Resistance:{' '}
                    {summary.resistanceLevels.length ? summary.resistanceLevels.map((v) => `$${v}`).join(', ') : '—'}
                  </div>
                </div>

                <MarketSvgChart
                  summary={summary}
                  chartStyle={chartStyle}
                  showSma={showSma}
                  showEma={showEma}
                  showBollinger={showBollinger}
                  showRsi={showRsi}
                />
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Structure: <span className="font-medium text-slate-700 dark:text-slate-300">{summary.trendContext}</span> · Range ${summary.lowRange.toFixed(2)} – ${summary.highRange.toFixed(2)}
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Scenario A: {scenarioA.title}
                  </h3>
                  <div className="space-y-2 text-xs">
                    <label className="block">
                      <span className="text-slate-500 dark:text-slate-400">Supporting Evidence</span>
                      <textarea
                        rows={2}
                        value={scenarioA.supporting}
                        onChange={(e) => setScenarioA({ ...scenarioA, supporting: e.target.value })}
                        className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-2 text-sm text-slate-900 dark:text-slate-100"
                      />
                    </label>
                    <label className="block">
                      <span className="text-slate-500 dark:text-slate-400">Contradicting Evidence</span>
                      <textarea
                        rows={2}
                        value={scenarioA.contradicting}
                        onChange={(e) => setScenarioA({ ...scenarioA, contradicting: e.target.value })}
                        className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-2 text-sm text-slate-900 dark:text-slate-100"
                      />
                    </label>
                    <label className="block">
                      <span className="text-slate-500 dark:text-slate-400">Missing Information</span>
                      <input
                        type="text"
                        value={scenarioA.missing}
                        onChange={(e) => setScenarioA({ ...scenarioA, missing: e.target.value })}
                        className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-2 text-sm text-slate-900 dark:text-slate-100"
                      />
                    </label>
                  </div>
                </div>

                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Scenario B: {scenarioB.title}
                  </h3>
                  <div className="space-y-2 text-xs">
                    <label className="block">
                      <span className="text-slate-500 dark:text-slate-400">Supporting Evidence</span>
                      <textarea
                        rows={2}
                        value={scenarioB.supporting}
                        onChange={(e) => setScenarioB({ ...scenarioB, supporting: e.target.value })}
                        className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-2 text-sm text-slate-900 dark:text-slate-100"
                      />
                    </label>
                    <label className="block">
                      <span className="text-slate-500 dark:text-slate-400">Contradicting Evidence</span>
                      <textarea
                        rows={2}
                        value={scenarioB.contradicting}
                        onChange={(e) => setScenarioB({ ...scenarioB, contradicting: e.target.value })}
                        className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-2 text-sm text-slate-900 dark:text-slate-100"
                      />
                    </label>
                    <label className="block">
                      <span className="text-slate-500 dark:text-slate-400">Missing Information</span>
                      <input
                        type="text"
                        value={scenarioB.missing}
                        onChange={(e) => setScenarioB({ ...scenarioB, missing: e.target.value })}
                        className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-2 text-sm text-slate-900 dark:text-slate-100"
                      />
                    </label>
                  </div>
                </div>
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
                <label className="block space-y-1.5">
                  <span className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    Your Chart Observations
                  </span>
                  <textarea
                    rows={2}
                    value={observations}
                    onChange={(e) => setObservations(e.target.value)}
                    placeholder="Add any levels, patterns, or context you noticed on your chart..."
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-3 text-sm text-slate-900 dark:text-slate-100"
                  />
                </label>

                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    disabled={isAnalyzing}
                    onClick={() => void handleGenerateBrief()}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 disabled:opacity-60 whitespace-nowrap"
                  >
                    {isAnalyzing && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                    <span>{isAnalyzing ? 'Generating Brief...' : 'Generate AI Research Brief'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadReport}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                  >
                    <Download className="w-4 h-4" aria-hidden="true" />
                    <span>Download Research Report</span>
                  </button>
                  {briefText && (
                    <button
                      type="button"
                      onClick={() => void handleSaveReport()}
                      className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                    >
                      {briefSaved ? 'Saved to Workspace' : 'Save Report'}
                    </button>
                  )}
                </div>

                {briefText && (
                  <div className="pt-4 border-t border-slate-200 dark:border-slate-800">
                    <MarkdownContent content={briefText} />
                  </div>
                )}
              </div>
            </>
          )}
            </div>
          )}

          {/* Chart Screenshot Vision Reader (Works with Groq Vision / Gemini) */}
          {showScreenshotReader && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  AI Chart Screenshot Reader
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Upload any chart screenshot from TradingView, Webull, or ThinkOrSwim for AI structure and key-level analysis.
                </p>
              </div>
              <label className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap shrink-0">
                <Camera className="w-4 h-4" aria-hidden="true" />
                <span>Upload Chart Image</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleChartScreenshotUpload}
                  className="sr-only"
                />
              </label>
            </div>

            {chartImgDataUrl && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start pt-2">
                <div className="lg:col-span-5">
                  <img
                    src={chartImgDataUrl}
                    alt="Uploaded chart screenshot"
                    referrerPolicy="no-referrer"
                    className="w-full max-h-64 object-contain rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
                  />
                </div>
                <div className="lg:col-span-7 space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <input
                      type="text"
                      value={chartSymbolHint}
                      onChange={(e) => setChartSymbolHint(e.target.value)}
                      placeholder="Symbol (e.g. SPY, BTCUSD)"
                      className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                    />
                    <input
                      type="text"
                      value={chartTimeframeHint}
                      onChange={(e) => setChartTimeframeHint(e.target.value)}
                      placeholder="Timeframe (e.g. 15m, 4H, 1D)"
                      className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <input
                    type="text"
                    value={chartQuestion}
                    onChange={(e) => setChartQuestion(e.target.value)}
                    placeholder="Ask about trend, levels, liquidity sweeps, or invalidation..."
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                  />
                  <button
                    type="button"
                    disabled={isAnalyzingChartImg}
                    onClick={() => void handleAnalyzeChartScreenshot()}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 disabled:opacity-60 whitespace-nowrap"
                  >
                    {isAnalyzingChartImg && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                    <span>{isAnalyzingChartImg ? 'Reading Chart...' : 'Analyze Chart Screenshot'}</span>
                  </button>
                </div>
              </div>
            )}

            {chartImgError && (
              <p role="alert" className="text-sm text-red-600 dark:text-red-400">
                {chartImgError}
              </p>
            )}

            {chartVisionReply && (
              <div className="pt-4 border-t border-slate-200 dark:border-slate-800">
                <MarkdownContent content={chartVisionReply} />
              </div>
            )}
          </div>
          )}
        </div>
      )}

      {/* TAB: AI PLAYBOOK & SIGNALS (CONFLUENCE ENGINE + SCENARIOS + WAR ROOM) */}
      {tab === 'playbook' && (
        <div className="space-y-6">
          {!summary || !playbook ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center space-y-4">
              <div className="space-y-1.5">
                <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                  Load a Live Ticker to Build Its AI Playbook
                </h2>
                <p className="text-sm text-slate-600 dark:text-slate-400 max-w-lg mx-auto">
                  BRIVS runs a 6-factor confluence model, grades the setup (A+ to Wait), calculates Bull/Base/Bear odds, maps exact Entry / Stop / Target R:R levels, and builds an AI War Room if-then game plan.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2">
                {['SPY', 'NVDA', 'BTC-USD'].map((sym) => (
                  <button
                    key={sym}
                    type="button"
                    disabled={isFetchingLive}
                    onClick={() => {
                      setLiveSymbol(sym);
                      void handleFetchLiveChart(sym);
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-medium hover:bg-blue-700 disabled:opacity-60 whitespace-nowrap"
                  >
                    {isFetchingLive ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Activity className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    <span>Analyze {sym}</span>
                  </button>
                ))}
                <button
                  type="button"
                  onClick={loadSampleDataset}
                  className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  Load Sample Dataset
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Quick Ticker Switcher + Save Confirmation */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3 flex-wrap">
                  <span className="text-sm font-mono font-bold text-slate-900 dark:text-slate-100">
                    {liveSymbol.trim().toUpperCase() || 'DATA'}
                  </span>
                  <span className="text-sm font-mono tabular-nums text-slate-600 dark:text-slate-300">
                    ${summary.latestClose.toFixed(2)}
                  </span>
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    Educational decision-support playbook — always respect your hard stop.
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  {['SPY', 'QQQ', 'NVDA', 'AAPL', 'TSLA', 'BTC-USD'].map((sym) => (
                    <button
                      key={sym}
                      type="button"
                      disabled={isFetchingLive}
                      onClick={() => void handleFetchLiveChart(sym)}
                      className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 text-xs font-mono text-slate-600 dark:text-slate-300 hover:border-blue-500/60 hover:text-blue-600 dark:hover:text-blue-400 whitespace-nowrap"
                    >
                      {sym}
                    </button>
                  ))}
                </div>
              </div>

              {/* Confluence Headline Metrics */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-1">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Confluence Score</p>
                  <p
                    className={`text-2xl font-bold font-mono tabular-nums ${
                      playbook.confluenceScore >= 24
                        ? 'text-green-600 dark:text-green-400'
                        : playbook.confluenceScore <= -24
                        ? 'text-red-600 dark:text-red-400'
                        : 'text-slate-900 dark:text-slate-100'
                    }`}
                  >
                    {playbook.confluenceScore >= 0 ? '+' : ''}
                    {playbook.confluenceScore}
                    <span className="text-xs font-normal text-slate-400 ml-1">/ 100</span>
                  </p>
                  <p className="text-xs font-medium text-slate-700 dark:text-slate-300">{playbook.bias}</p>
                </div>

                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-1">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Setup Grade</p>
                  <p className="text-2xl font-bold font-mono text-slate-900 dark:text-slate-100">
                    {playbook.grade}
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    Action: <span className="font-semibold text-slate-900 dark:text-slate-100">{playbook.direction}</span>
                  </p>
                </div>

                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-1">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Model Confidence</p>
                  <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {playbook.confidencePct}%
                  </p>
                  <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden mt-1">
                    <div
                      className={`h-full rounded-full ${
                        playbook.direction === 'Long'
                          ? 'bg-green-600'
                          : playbook.direction === 'Short'
                          ? 'bg-red-600'
                          : 'bg-blue-600'
                      }`}
                      style={{ width: `${playbook.confidencePct}%` }}
                    />
                  </div>
                </div>

                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-1">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Reward : Risk (T2)</p>
                  <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    1 : {playbook.riskRewardRatio}
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-400 tabular-nums">
                    Breakeven win rate: {playbook.breakevenWinRatePct}%
                  </p>
                </div>
              </div>

              {/* Action Plan + Probability Scenarios */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-5">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="space-y-1">
                      <p className="text-xs font-medium text-blue-600 dark:text-blue-400">
                        Actionable If-Then Trade Plan
                      </p>
                      <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                        {playbook.actionHeadline}
                      </h2>
                    </div>
                    <div className="flex items-center gap-2 flex-wrap shrink-0">
                      <button
                        type="button"
                        onClick={handleLoadPlaybookIntoRisk}
                        className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-medium hover:bg-blue-700 whitespace-nowrap"
                      >
                        Load into Position Sizer
                      </button>
                      <button
                        type="button"
                        onClick={handleSavePlaybookToWatchlist}
                        className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                      >
                        Save to Watchlist
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          downloadAnalysisShareCard({
                            symbol: liveSymbol.trim().toUpperCase() || 'MARKET',
                            timeframe: 'PLAYBOOK',
                            title: `AI Playbook · Grade ${playbook.grade}`,
                            bias:
                              playbook.direction === 'Long'
                                ? 'bullish'
                                : playbook.direction === 'Short'
                                ? 'bearish'
                                : 'neutral',
                            confidenceLabel: `R:R 1:${playbook.riskRewardRatio}`,
                            summary: playbook.actionHeadline,
                            levels: [
                              { label: 'Entry Zone', price: `$${playbook.entryLow.toFixed(2)}–$${playbook.entryHigh.toFixed(2)}`, tone: 'neutral' },
                              { label: 'Stop Loss', price: `$${playbook.stopLoss.toFixed(2)}`, tone: 'resistance' },
                              { label: 'Target 1', price: `$${playbook.target1.toFixed(2)}`, tone: 'support' },
                              { label: 'Target 2', price: `$${playbook.target2.toFixed(2)}`, tone: 'support' },
                            ],
                            invalidation: `Stop loss invalidation at $${playbook.stopLoss.toFixed(2)}`,
                            sourceLabel: 'BRIVS AI Playbook',
                            date: new Date(),
                          })
                        }
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400 whitespace-nowrap"
                      >
                        <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Share</span>
                      </button>
                    </div>
                  </div>

                  {playbookSavedMsg && (
                    <p className="text-xs font-medium text-green-600 dark:text-green-400">
                      {playbookSavedMsg}
                    </p>
                  )}

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3">
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">Entry Zone</p>
                      <p className="text-xs font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
                        ${playbook.entryLow.toFixed(2)}–${playbook.entryHigh.toFixed(2)}
                      </p>
                    </div>
                    <div className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50/50 dark:bg-red-950/20 p-3">
                      <p className="text-[11px] text-red-600 dark:text-red-400">Hard Stop-Loss</p>
                      <p className="text-sm font-bold font-mono tabular-nums text-red-700 dark:text-red-300 mt-1">
                        ${playbook.stopLoss.toFixed(2)}
                      </p>
                    </div>
                    <div className="rounded-lg border border-green-200 dark:border-green-900/60 bg-green-50/50 dark:bg-green-950/20 p-3">
                      <p className="text-[11px] text-green-700 dark:text-green-400">Target 1 (Trim)</p>
                      <p className="text-sm font-bold font-mono tabular-nums text-green-700 dark:text-green-300 mt-1">
                        ${playbook.target1.toFixed(2)}
                      </p>
                    </div>
                    <div className="rounded-lg border border-green-200 dark:border-green-900/60 bg-green-50/50 dark:bg-green-950/20 p-3">
                      <p className="text-[11px] text-green-700 dark:text-green-400">Target 2 (Runner)</p>
                      <p className="text-sm font-bold font-mono tabular-nums text-green-700 dark:text-green-300 mt-1">
                        ${playbook.target2.toFixed(2)}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 p-3 text-xs text-amber-900 dark:text-amber-200">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                    <div>
                      <span className="font-semibold">Trap / Fakeout Warning: </span>
                      <span>{playbook.trapWarning}</span>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Execution Rules Checklist
                    </h3>
                    <ul className="space-y-2">
                      {playbook.executionRules.map((rule, idx) => (
                        <li
                          key={idx}
                          className="flex items-start gap-2.5 text-sm text-slate-700 dark:text-slate-200"
                        >
                          <span className="mt-0.5 inline-flex items-center justify-center w-5 h-5 rounded-full bg-slate-100 dark:bg-slate-800 text-[11px] font-mono font-semibold text-slate-700 dark:text-slate-300 shrink-0">
                            {idx + 1}
                          </span>
                          <span>{rule}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>

                {/* Probability-Weighted Scenarios */}
                <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
                  <div className="space-y-1">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Probability-Weighted Scenarios
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Weighted by current trend, momentum, volume, and range alignment (sums to 100%).
                    </p>
                  </div>

                  <div className="space-y-4">
                    {playbook.scenarios.map((sc) => {
                      const barColor = sc.label.includes('Bull')
                        ? 'bg-green-600'
                        : sc.label.includes('Bear')
                        ? 'bg-red-600'
                        : 'bg-slate-500';
                      const textColor = sc.label.includes('Bull')
                        ? 'text-green-600 dark:text-green-400'
                        : sc.label.includes('Bear')
                        ? 'text-red-600 dark:text-red-400'
                        : 'text-slate-600 dark:text-slate-300';
                      return (
                        <div key={sc.label} className="space-y-1.5">
                          <div className="flex items-baseline justify-between gap-2">
                            <span className={`text-xs font-semibold ${textColor}`}>{sc.label}</span>
                            <span className="text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                              {sc.probabilityPct}%
                            </span>
                          </div>
                          <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                            <div
                              className={`h-full rounded-full ${barColor}`}
                              style={{ width: `${sc.probabilityPct}%` }}
                            />
                          </div>
                          <p className="text-xs font-mono tabular-nums text-slate-700 dark:text-slate-300">
                            Zone: {sc.targetZone}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400">{sc.trigger}</p>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* 6-Factor Confluence Breakdown */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    6-Factor Confluence Breakdown
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Exact signed weights showing what supports or contradicts this setup.
                  </p>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {playbook.factors.map((f) => (
                    <div
                      key={f.name}
                      className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950 p-3.5 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                          {f.name}
                        </span>
                        <span
                          className={`text-xs font-mono font-bold tabular-nums ${
                            f.score > 0
                              ? 'text-green-600 dark:text-green-400'
                              : f.score < 0
                              ? 'text-red-600 dark:text-red-400'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {f.score > 0 ? `+${f.score}` : f.score}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                        {f.detail}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              {/* AI War Room Panel */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      AI War Room — Custom If-Then Game Plan
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Synthesizes all live indicators, traps, and odds into a sharp execution plan tailored to your trading style and risk cap.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <select
                      value={warRoomStyle}
                      onChange={(e) => setWarRoomStyle(e.target.value as typeof warRoomStyle)}
                      aria-label="Trading style"
                      className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                    >
                      <option value="Day Trade">Day Trade</option>
                      <option value="Swing">Swing</option>
                      <option value="Position">Position</option>
                    </select>
                    <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400">
                      <span>Risk %</span>
                      <input
                        type="number"
                        step="0.25"
                        min="0.1"
                        max="5"
                        value={warRoomRiskPct}
                        onChange={(e) => setWarRoomRiskPct(e.target.value)}
                        className="w-16 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2 py-2 text-xs font-mono tabular-nums text-slate-900 dark:text-slate-100"
                      />
                    </label>
                    <button
                      type="button"
                      disabled={isGeneratingWarRoom}
                      onClick={() => void handleGenerateWarRoom()}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-medium hover:bg-blue-700 disabled:opacity-60 whitespace-nowrap"
                    >
                      {isGeneratingWarRoom ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <Target className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                      <span>{isGeneratingWarRoom ? 'Drafting Plan...' : 'Generate AI Game Plan'}</span>
                    </button>
                  </div>
                </div>

                {warRoomError && (
                  <p role="alert" className="text-xs text-red-600 dark:text-red-400">
                    {warRoomError}
                  </p>
                )}

                {warRoomPlan ? (
                  <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-5 space-y-3">
                    <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200 dark:border-slate-800">
                      <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                        {liveSymbol.trim().toUpperCase() || 'MARKET'} · {warRoomStyle} Game Plan
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          const parsed = extractHighlightsFromMarkdown(warRoomPlan, 3);
                          downloadAnalysisShareCard({
                            symbol: liveSymbol.trim().toUpperCase() || 'MARKET',
                            timeframe: warRoomStyle.toUpperCase(),
                            title: 'AI War Room Game Plan',
                            bias:
                              playbook.direction === 'Long'
                                ? 'bullish'
                                : playbook.direction === 'Short'
                                ? 'bearish'
                                : 'neutral',
                            summary: parsed.summary,
                            highlights: parsed.highlights,
                            sourceLabel: 'BRIVS AI War Room',
                            date: new Date(),
                          });
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400"
                      >
                        <Share2 className="w-3 h-3" aria-hidden="true" />
                        <span>Share PNG</span>
                      </button>
                    </div>
                    <MarkdownContent content={warRoomPlan} />
                  </div>
                ) : (
                  <p className="text-xs text-slate-500 dark:text-slate-400 py-4">
                    Select your style and risk %, then click Generate AI Game Plan for a direct institutional walkthrough of triggers, traps, and invalidation.
                  </p>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {/* TAB: AI ANALYSIS TRACK RECORD */}
      {tab === 'trackrecord' && (
        <TrackRecordDesk
          onOpenSymbol={(sym) => {
            setTerminalOverrideSymbol(sym);
            setLiveSymbol(sym);
            setTab('analyzer');
          }}
          onUpgrade={() => setActiveView('plans')}
        />
      )}

      {/* TAB: LIVE MARKET SCANNER */}
      {tab === 'scanner' && (
        <div className="space-y-5">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Live Multi-Ticker Momentum & Trend Scanner
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Monitor real-time price action, 3-month return, RSI (14), volume ratio, and moving-average structure across up to 10 symbols.
                </p>
              </div>
              <button
                type="button"
                disabled={isScanning}
                onClick={() => void handleRunScanner()}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-medium hover:bg-blue-700 disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isScanning ? 'animate-spin' : ''}`} aria-hidden="true" />
                <span>{isScanning ? 'Scanning...' : 'Refresh Quotes'}</span>
              </button>
            </div>

            <div className="flex items-center gap-2">
              <input
                type="text"
                value={scannerSymbols}
                onChange={(e) => setScannerSymbols(e.target.value.toUpperCase())}
                aria-label="Scanner ticker list"
                className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs font-mono uppercase text-slate-900 dark:text-slate-100"
              />
            </div>

            {scannerError && (
              <p role="alert" className="text-xs text-red-600 dark:text-red-400">
                {scannerError}
              </p>
            )}
          </div>

          {(topBullSetup || topBearSetup) && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {topBullSetup && (
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex items-center justify-between gap-3">
                  <div className="space-y-0.5 min-w-0">
                    <p className="text-[11px] font-medium text-green-600 dark:text-green-400">
                      #1 Bullish Setup
                    </p>
                    <p className="text-sm font-mono font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                      {topBullSetup.symbol} · +{topBullSetup.signal.score} ({topBullSetup.signal.grade})
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {topBullSetup.trendContext}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setLiveSymbol(topBullSetup.symbol);
                      setTab('playbook');
                      void handleFetchLiveChart(topBullSetup.symbol);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-green-600 text-white text-xs font-medium hover:bg-green-700 whitespace-nowrap shrink-0"
                  >
                    Open Playbook
                  </button>
                </div>
              )}
              {topBearSetup && (
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex items-center justify-between gap-3">
                  <div className="space-y-0.5 min-w-0">
                    <p className="text-[11px] font-medium text-red-600 dark:text-red-400">
                      #1 Bearish Setup
                    </p>
                    <p className="text-sm font-mono font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                      {topBearSetup.symbol} · {topBearSetup.signal.score} ({topBearSetup.signal.grade})
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {topBearSetup.trendContext}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setLiveSymbol(topBearSetup.symbol);
                      setTab('playbook');
                      void handleFetchLiveChart(topBearSetup.symbol);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-red-600 text-white text-xs font-medium hover:bg-red-700 whitespace-nowrap shrink-0"
                  >
                    Open Playbook
                  </button>
                </div>
              )}
            </div>
          )}

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            {scoredScannerRows.length === 0 ? (
              <p className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                {isScanning ? 'Loading live market quotes...' : 'Click Refresh Quotes to scan your symbols.'}
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 dark:bg-slate-950 text-xs text-slate-500 dark:text-slate-400">
                    <tr>
                      <th className="text-left font-medium px-4 py-3">Symbol</th>
                      <th className="text-right font-medium px-3 py-3">Last Price</th>
                      <th className="text-right font-medium px-3 py-3">Day %</th>
                      <th className="text-right font-medium px-3 py-3">3M %</th>
                      <th className="text-right font-medium px-3 py-3">RSI (14)</th>
                      <th className="text-right font-medium px-3 py-3">Vol Ratio</th>
                      <th className="text-left font-medium px-3 py-3">Signal / Grade</th>
                      <th className="text-left font-medium px-3 py-3">Structure</th>
                      <th className="text-right font-medium px-4 py-3">Chart</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {scoredScannerRows.map((row) => (
                      <tr key={row.symbol} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="px-4 py-3 font-mono font-semibold text-slate-900 dark:text-slate-100">
                          {row.symbol}
                        </td>
                        <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                          {row.price !== null ? `$${row.price.toFixed(2)}` : '—'}
                        </td>
                        <td
                          className={`px-3 py-3 text-right font-mono tabular-nums font-medium ${
                            (row.dayChangePct ?? 0) >= 0
                              ? 'text-green-600 dark:text-green-400'
                              : 'text-red-600 dark:text-red-400'
                          }`}
                        >
                          {row.dayChangePct !== null
                            ? `${row.dayChangePct >= 0 ? '+' : ''}${row.dayChangePct.toFixed(2)}%`
                            : '—'}
                        </td>
                        <td
                          className={`px-3 py-3 text-right font-mono tabular-nums ${
                            (row.periodChangePct ?? 0) >= 0
                              ? 'text-green-600 dark:text-green-400'
                              : 'text-red-600 dark:text-red-400'
                          }`}
                        >
                          {row.periodChangePct !== null
                            ? `${row.periodChangePct >= 0 ? '+' : ''}${row.periodChangePct.toFixed(2)}%`
                            : '—'}
                        </td>
                        <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          {row.rsi14 !== null ? row.rsi14.toFixed(1) : '—'}
                        </td>
                        <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          {row.volumeRatio !== null ? `${row.volumeRatio}x` : '—'}
                        </td>
                        <td className="px-3 py-3 text-left font-mono text-xs font-semibold tabular-nums whitespace-nowrap">
                          {row.ok ? (
                            <span
                              className={
                                row.signal.verdict === 'Bullish'
                                  ? 'text-green-600 dark:text-green-400'
                                  : row.signal.verdict === 'Bearish'
                                  ? 'text-red-600 dark:text-red-400'
                                  : 'text-slate-500 dark:text-slate-400'
                              }
                            >
                              {row.signal.verdict === 'Wait'
                                ? 'Wait'
                                : `${row.signal.score > 0 ? '+' : ''}${row.signal.score} ${row.signal.grade}`}
                            </span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="px-3 py-3 text-xs text-slate-600 dark:text-slate-400 max-w-xs truncate">
                          {row.trendContext}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            disabled={!row.ok}
                            onClick={() => {
                              setTab('analyzer');
                              void handleFetchLiveChart(row.symbol);
                            }}
                            className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 text-xs font-medium text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 disabled:opacity-40 whitespace-nowrap"
                          >
                            Analyze
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: BACKTEST LAB */}
      {tab === 'backtest' && (
        <div className="space-y-6">
          {!summary ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center space-y-4">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Load market data to run a strategy simulation
              </h2>
              <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                Test moving average crossovers, Bollinger breakouts, or RSI mean reversion across live quotes or CSV datasets with ATR stops and R-multiple targets.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => void handleFetchLiveChart('SPY')}
                  className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-medium hover:bg-blue-700"
                >
                  Load Live SPY Data
                </button>
                <button
                  type="button"
                  onClick={loadSampleDataset}
                  className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  Load Sample 65-Session Dataset
                </button>
              </div>
            </div>
          ) : (
            backtestResult && (
              <>
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 items-end">
                  <label className="block text-xs lg:col-span-2">
                    <span className="text-slate-600 dark:text-slate-400">Strategy Rule</span>
                    <select
                      value={btStrategy}
                      onChange={(e) => setBtStrategy(e.target.value as BacktestStrategyId)}
                      className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                    >
                      <option value="sma-cross">20 / 50 SMA Trend Cross</option>
                      <option value="ema-pullback">9 / 21 EMA Momentum Cross</option>
                      <option value="rsi-reversion">RSI (14) Mean Reversion (&lt;32 / &gt;68)</option>
                      <option value="bb-breakout">Bollinger Band (20,2) Upper Breakout</option>
                    </select>
                  </label>

                  <label className="block text-xs">
                    <span className="text-slate-600 dark:text-slate-400">Starting Capital ($)</span>
                    <input
                      type="number"
                      value={btCapital}
                      onChange={(e) => setBtCapital(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100"
                    />
                  </label>

                  <label className="block text-xs">
                    <span className="text-slate-600 dark:text-slate-400">Stop Distance (ATR ×)</span>
                    <input
                      type="number"
                      step="0.25"
                      min="0.5"
                      value={btStopAtr}
                      onChange={(e) => setBtStopAtr(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100"
                    />
                  </label>

                  <label className="block text-xs">
                    <span className="text-slate-600 dark:text-slate-400">Take-Profit Target (R)</span>
                    <input
                      type="number"
                      step="0.25"
                      min="0.5"
                      value={btTargetR}
                      onChange={(e) => setBtTargetR(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                    <p className="text-xs text-slate-500 dark:text-slate-400">Total Return</p>
                    <p
                      className={`text-xl font-bold font-mono tabular-nums mt-1 ${
                        backtestResult.totalReturnPct >= 0
                          ? 'text-green-600 dark:text-green-400'
                          : 'text-red-600 dark:text-red-400'
                      }`}
                    >
                      {backtestResult.totalReturnPct >= 0 ? '+' : ''}
                      {backtestResult.totalReturnPct.toFixed(2)}%
                    </p>
                  </div>
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                    <p className="text-xs text-slate-500 dark:text-slate-400">Ending Equity</p>
                    <p className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
                      ${backtestResult.endingEquity.toLocaleString()}
                    </p>
                  </div>
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                    <p className="text-xs text-slate-500 dark:text-slate-400">Max Drawdown</p>
                    <p className="text-xl font-bold font-mono tabular-nums text-red-600 dark:text-red-400 mt-1">
                      -{backtestResult.maxDrawdownPct.toFixed(2)}%
                    </p>
                  </div>
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                    <p className="text-xs text-slate-500 dark:text-slate-400">Win Rate ({backtestResult.tradeCount} trades)</p>
                    <p className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
                      {backtestResult.winRatePct}%
                    </p>
                  </div>
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                    <p className="text-xs text-slate-500 dark:text-slate-400">Profit Factor</p>
                    <p className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
                      {backtestResult.profitFactor ?? '—'}
                    </p>
                  </div>
                </div>

                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        Simulated Equity Curve — {backtestResult.strategyName}
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Dataset: {summary.symbolLabel} · Historical simulation without slippage or commissions
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={isCritiquingBt}
                      onClick={() => void handleCritiqueBacktest()}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium hover:opacity-90 disabled:opacity-50 whitespace-nowrap"
                    >
                      {isCritiquingBt && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                      <span>{isCritiquingBt ? 'Reviewing...' : 'AI Strategy Critique'}</span>
                    </button>
                  </div>

                  <EquityCurveSvg
                    points={backtestResult.equityCurve.map((p) => ({ label: p.date, value: p.equity }))}
                    baseline={Math.max(100, Number.parseFloat(btCapital) || 10000)}
                  />

                  {btError && (
                    <p role="alert" className="text-sm text-red-600 dark:text-red-400">
                      {btError}
                    </p>
                  )}

                  {btCritique && (
                    <div className="pt-4 border-t border-slate-200 dark:border-slate-800">
                      <MarkdownContent content={btCritique} />
                    </div>
                  )}
                </div>

                {allStrategyComparison.length > 0 && (
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                    <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        Compare All 4 Rules on {summary.symbolLabel}
                      </h3>
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        Click a row to inspect
                      </span>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead className="bg-slate-50 dark:bg-slate-950 text-xs text-slate-500 dark:text-slate-400">
                          <tr>
                            <th className="text-left font-medium px-4 py-2.5">Strategy</th>
                            <th className="text-right font-medium px-3 py-2.5">Return</th>
                            <th className="text-right font-medium px-3 py-2.5">Max DD</th>
                            <th className="text-right font-medium px-3 py-2.5">Win Rate</th>
                            <th className="text-right font-medium px-3 py-2.5">Profit Factor</th>
                            <th className="text-right font-medium px-4 py-2.5">Trades</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {allStrategyComparison.map((row) => (
                            <tr
                              key={row.id}
                              onClick={() => setBtStrategy(row.id)}
                              className={`cursor-pointer transition-colors ${
                                btStrategy === row.id
                                  ? 'bg-blue-50/70 dark:bg-blue-950/30'
                                  : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40'
                              }`}
                            >
                              <td className="px-4 py-2.5 font-medium text-slate-900 dark:text-slate-100">
                                {row.result.strategyName}
                              </td>
                              <td
                                className={`px-3 py-2.5 text-right font-mono tabular-nums font-medium ${
                                  row.result.totalReturnPct >= 0
                                    ? 'text-green-600 dark:text-green-400'
                                    : 'text-red-600 dark:text-red-400'
                                }`}
                              >
                                {row.result.totalReturnPct >= 0 ? '+' : ''}
                                {row.result.totalReturnPct.toFixed(2)}%
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono tabular-nums text-red-600 dark:text-red-400">
                                -{row.result.maxDrawdownPct.toFixed(2)}%
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                                {row.result.winRatePct}%
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                                {row.result.profitFactor ?? '—'}
                              </td>
                              <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                                {row.result.tradeCount}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {backtestResult.trades.length > 0 && (
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                    <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        Simulated Trade Executions
                      </h3>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead className="bg-slate-50 dark:bg-slate-950 text-xs text-slate-500 dark:text-slate-400">
                          <tr>
                            <th className="text-left font-medium px-4 py-2.5">Entry</th>
                            <th className="text-left font-medium px-3 py-2.5">Exit</th>
                            <th className="text-right font-medium px-3 py-2.5">Entry Price</th>
                            <th className="text-right font-medium px-3 py-2.5">Exit Price</th>
                            <th className="text-left font-medium px-3 py-2.5">Reason</th>
                            <th className="text-right font-medium px-4 py-2.5">Return / P&amp;L</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {backtestResult.trades.map((tr, i) => (
                            <tr key={i}>
                              <td className="px-4 py-2.5 font-mono text-xs text-slate-700 dark:text-slate-300">{tr.entryDate}</td>
                              <td className="px-3 py-2.5 font-mono text-xs text-slate-700 dark:text-slate-300">{tr.exitDate}</td>
                              <td className="px-3 py-2.5 text-right font-mono tabular-nums">${tr.entryPrice.toFixed(2)}</td>
                              <td className="px-3 py-2.5 text-right font-mono tabular-nums">${tr.exitPrice.toFixed(2)}</td>
                              <td className="px-3 py-2.5 text-xs text-slate-600 dark:text-slate-400">{tr.exitReason}</td>
                              <td
                                className={`px-4 py-2.5 text-right font-mono tabular-nums font-medium ${
                                  tr.pnl >= 0
                                    ? 'text-green-600 dark:text-green-400'
                                    : 'text-red-600 dark:text-red-400'
                                }`}
                              >
                                {tr.returnPct >= 0 ? '+' : ''}
                                {tr.returnPct.toFixed(2)}% ({formatCurrency(tr.pnl)})
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </>
            )
          )}
        </div>
      )}

      {/* TAB: OPTIONS LAB (EXPIRATION PAYOFF BUILDER) */}
      {tab === 'options' && (
        <div className="space-y-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Options Payoff &amp; Strategy Builder
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Model calls, puts, vertical spreads, or iron condors at expiration (1 contract = 100 shares).
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {[
                {
                  label: 'Bull Call Spread',
                  spot: '595',
                  legs: [
                    { type: 'call', side: 'long', strike: 590, premium: 11.5, contracts: 1 },
                    { type: 'call', side: 'short', strike: 605, premium: 4.8, contracts: 1 },
                  ] as OptionLegInput[],
                },
                {
                  label: 'Long Call',
                  spot: '595',
                  legs: [{ type: 'call', side: 'long', strike: 595, premium: 8.4, contracts: 1 }] as OptionLegInput[],
                },
                {
                  label: 'Long Put Hedge',
                  spot: '595',
                  legs: [{ type: 'put', side: 'long', strike: 585, premium: 6.2, contracts: 1 }] as OptionLegInput[],
                },
                {
                  label: 'Iron Condor',
                  spot: '595',
                  legs: [
                    { type: 'put', side: 'long', strike: 570, premium: 1.8, contracts: 1 },
                    { type: 'put', side: 'short', strike: 580, premium: 3.6, contracts: 1 },
                    { type: 'call', side: 'short', strike: 610, premium: 3.4, contracts: 1 },
                    { type: 'call', side: 'long', strike: 620, premium: 1.6, contracts: 1 },
                  ] as OptionLegInput[],
                },
              ].map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => {
                    setOptSpot(preset.spot);
                    setOptLegs(preset.legs);
                  }}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-blue-500/60"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
              <div className="flex items-end justify-between gap-3">
                <label className="block text-xs flex-1">
                  <span className="text-slate-600 dark:text-slate-400">Underlying Spot Price ($)</span>
                  <input
                    type="number"
                    step="any"
                    value={optSpot}
                    onChange={(e) => setOptSpot(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100"
                  />
                </label>
                <button
                  type="button"
                  onClick={() =>
                    setOptLegs((prev) => [
                      ...prev,
                      {
                        type: 'call',
                        side: 'long',
                        strike: Math.round(Number.parseFloat(optSpot) || 100),
                        premium: 3.5,
                        contracts: 1,
                      },
                    ])
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-blue-600 text-white text-xs font-medium hover:bg-blue-700 whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Add Leg</span>
                </button>
              </div>

              <div className="space-y-3">
                {optLegs.map((leg, idx) => (
                  <div
                    key={idx}
                    className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Leg {idx + 1}
                      </span>
                      {optLegs.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setOptLegs((prev) => prev.filter((_, i) => i !== idx))}
                          className="text-xs text-slate-400 hover:text-red-600"
                        >
                          Remove
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
                      <select
                        value={leg.side}
                        onChange={(e) =>
                          setOptLegs((prev) =>
                            prev.map((l, i) => (i === idx ? { ...l, side: e.target.value as 'long' | 'short' } : l))
                          )
                        }
                        className="rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5 text-xs"
                      >
                        <option value="long">Long</option>
                        <option value="short">Short</option>
                      </select>
                      <select
                        value={leg.type}
                        onChange={(e) =>
                          setOptLegs((prev) =>
                            prev.map((l, i) => (i === idx ? { ...l, type: e.target.value as 'call' | 'put' } : l))
                          )
                        }
                        className="rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5 text-xs"
                      >
                        <option value="call">Call</option>
                        <option value="put">Put</option>
                      </select>
                      <input
                        type="number"
                        step="any"
                        value={leg.strike}
                        onChange={(e) =>
                          setOptLegs((prev) =>
                            prev.map((l, i) =>
                              i === idx ? { ...l, strike: Number.parseFloat(e.target.value) || 0 } : l
                            )
                          )
                        }
                        placeholder="Strike"
                        aria-label={`Leg ${idx + 1} strike`}
                        className="rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5 text-xs font-mono"
                      />
                      <input
                        type="number"
                        step="0.05"
                        value={leg.premium}
                        onChange={(e) =>
                          setOptLegs((prev) =>
                            prev.map((l, i) =>
                              i === idx ? { ...l, premium: Number.parseFloat(e.target.value) || 0 } : l
                            )
                          )
                        }
                        placeholder="Prem"
                        aria-label={`Leg ${idx + 1} premium`}
                        className="rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5 text-xs font-mono"
                      />
                      <input
                        type="number"
                        min="1"
                        value={leg.contracts}
                        onChange={(e) =>
                          setOptLegs((prev) =>
                            prev.map((l, i) =>
                              i === idx ? { ...l, contracts: Math.max(1, Number.parseInt(e.target.value, 10) || 1) } : l
                            )
                          )
                        }
                        placeholder="Qty"
                        aria-label={`Leg ${idx + 1} contracts`}
                        className="rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5 text-xs font-mono"
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="lg:col-span-7 space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Net Cash Flow</p>
                  <p
                    className={`text-lg font-bold font-mono tabular-nums mt-1 ${
                      optionsResult.netCashFlow >= 0
                        ? 'text-green-600 dark:text-green-400'
                        : 'text-slate-900 dark:text-slate-100'
                    }`}
                  >
                    {optionsResult.netCashFlow >= 0 ? 'Credit ' : 'Debit '}
                    ${Math.abs(optionsResult.netCashFlow).toFixed(0)}
                  </p>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Max Profit</p>
                  <p className="text-lg font-bold font-mono tabular-nums text-green-600 dark:text-green-400 mt-1">
                    {optionsResult.maxProfit === 'Unlimited'
                      ? 'Unlimited'
                      : `$${optionsResult.maxProfit.toLocaleString()}`}
                  </p>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Max Loss</p>
                  <p className="text-lg font-bold font-mono tabular-nums text-red-600 dark:text-red-400 mt-1">
                    {optionsResult.maxLoss === 'Unlimited'
                      ? 'Unlimited'
                      : `$${optionsResult.maxLoss.toLocaleString()}`}
                  </p>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Breakeven(s)</p>
                  <p className="text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1.5">
                    {optionsResult.breakevens.length
                      ? optionsResult.breakevens.map((b) => `$${b.toFixed(2)}`).join(', ')
                      : '—'}
                  </p>
                </div>
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-2">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Expiration P/L Payoff Curve
                </h3>
                <OptionsPayoffSvg
                  points={optionsResult.points}
                  spotPrice={Number.parseFloat(optSpot) || 100}
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB: MONTE CARLO & KELLY RISK SIMULATOR */}
      {tab === 'montecarlo' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Expectancy &amp; Drawdown Inputs
            </h2>
            <div className="grid grid-cols-2 gap-3">
              <label className="block text-xs">
                <span className="text-slate-600 dark:text-slate-400">Starting Capital ($)</span>
                <input
                  type="number"
                  value={mcCapital}
                  onChange={(e) => setMcCapital(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100"
                />
              </label>
              <label className="block text-xs">
                <span className="text-slate-600 dark:text-slate-400">Win Rate (%)</span>
                <input
                  type="number"
                  min="1"
                  max="99"
                  value={mcWinRate}
                  onChange={(e) => setMcWinRate(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100"
                />
              </label>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="block text-xs">
                <span className="text-slate-600 dark:text-slate-400">Avg Win (R)</span>
                <input
                  type="number"
                  step="0.1"
                  value={mcAvgWinR}
                  onChange={(e) => setMcAvgWinR(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100"
                />
              </label>
              <label className="block text-xs">
                <span className="text-slate-600 dark:text-slate-400">Avg Loss (R)</span>
                <input
                  type="number"
                  step="0.1"
                  value={mcAvgLossR}
                  onChange={(e) => setMcAvgLossR(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100"
                />
              </label>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="block text-xs">
                <span className="text-slate-600 dark:text-slate-400">Risk / Trade (%)</span>
                <input
                  type="number"
                  step="0.25"
                  value={mcRiskPct}
                  onChange={(e) => setMcRiskPct(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100"
                />
              </label>
              <label className="block text-xs">
                <span className="text-slate-600 dark:text-slate-400">Trades Ahead</span>
                <input
                  type="number"
                  min="10"
                  max="200"
                  value={mcTrades}
                  onChange={(e) => setMcTrades(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100"
                />
              </label>
            </div>
            {monteCarloResult.halfKellyPct > 0 && (
              <button
                type="button"
                onClick={() => setMcRiskPct(String(Math.min(10, monteCarloResult.halfKellyPct)))}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/30"
              >
                Apply Half-Kelly Risk ({Math.min(10, monteCarloResult.halfKellyPct)}%)
              </button>
            )}
          </div>

          <div className="lg:col-span-8 space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                <p className="text-xs text-slate-500 dark:text-slate-400">Expectancy / Trade</p>
                <p
                  className={`text-xl font-bold font-mono tabular-nums mt-1 ${
                    monteCarloResult.expectancyR >= 0
                      ? 'text-green-600 dark:text-green-400'
                      : 'text-red-600 dark:text-red-400'
                  }`}
                >
                  {monteCarloResult.expectancyR >= 0 ? '+' : ''}
                  {monteCarloResult.expectancyR}R
                </p>
              </div>
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                <p className="text-xs text-slate-500 dark:text-slate-400">Half-Kelly Optimal Risk</p>
                <p className="text-xl font-bold font-mono tabular-nums text-blue-600 dark:text-blue-400 mt-1">
                  {monteCarloResult.halfKellyPct}%
                </p>
              </div>
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                <p className="text-xs text-slate-500 dark:text-slate-400">Median Ending Equity</p>
                <p className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
                  ${monteCarloResult.medianEnding.toLocaleString()}
                </p>
              </div>
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                <p className="text-xs text-slate-500 dark:text-slate-400">90th / 10th Percentile</p>
                <p className="text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1.5">
                  ${Math.round(monteCarloResult.best90th).toLocaleString()} / $
                  {Math.round(monteCarloResult.worst10th).toLocaleString()}
                </p>
              </div>
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                <p className="text-xs text-slate-500 dark:text-slate-400">Avg Max Drawdown</p>
                <p className="text-xl font-bold font-mono tabular-nums text-red-600 dark:text-red-400 mt-1">
                  -{monteCarloResult.avgMaxDrawdownPct}%
                </p>
              </div>
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                <p className="text-xs text-slate-500 dark:text-slate-400">50% Drawdown Risk</p>
                <p className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
                  {monteCarloResult.ruinProbPct}%
                </p>
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-2">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                36 Simulated Equity Paths
              </h3>
              <MonteCarloFanSvg
                paths={monteCarloResult.paths}
                startingCapital={Number.parseFloat(mcCapital) || 25000}
              />
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: POSITION & RISK CALCULATOR */}
      {tab === 'risk' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Trade Sizing Inputs
            </h2>

            <div className="grid grid-cols-2 gap-3">
              <label className="block text-xs">
                <span className="text-slate-600 dark:text-slate-400">Symbol</span>
                <input
                  type="text"
                  value={riskSymbol}
                  onChange={(e) => setRiskSymbol(e.target.value.toUpperCase())}
                  className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100"
                />
              </label>
              <label className="block text-xs">
                <span className="text-slate-600 dark:text-slate-400">Direction</span>
                <select
                  value={riskDirection}
                  onChange={(e) => setRiskDirection(e.target.value as 'Long' | 'Short')}
                  className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                >
                  <option value="Long">Long</option>
                  <option value="Short">Short</option>
                </select>
              </label>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="block text-xs">
                <span className="text-slate-600 dark:text-slate-400">Account Equity ($)</span>
                <input
                  type="number"
                  value={riskAccount}
                  onChange={(e) => setRiskAccount(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100"
                />
              </label>
              <label className="block text-xs">
                <span className="text-slate-600 dark:text-slate-400">Risk per Trade (%)</span>
                <input
                  type="number"
                  step="0.25"
                  value={riskPct}
                  onChange={(e) => setRiskPct(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100"
                />
              </label>
            </div>

            <div className="flex items-center gap-2 text-xs">
              <span className="text-slate-500 dark:text-slate-400">Quick risk:</span>
              {['0.5', '1', '1.5', '2'].map((pct) => (
                <button
                  key={pct}
                  type="button"
                  onClick={() => setRiskPct(pct)}
                  className={`px-2.5 py-1 rounded-md border text-xs font-mono ${
                    riskPct === pct
                      ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {pct}%
                </button>
              ))}
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <label className="block text-xs">
                <span className="text-slate-600 dark:text-slate-400">Entry ($)</span>
                <input
                  type="number"
                  step="any"
                  value={riskEntry}
                  onChange={(e) => setRiskEntry(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-2 text-sm font-mono text-slate-900 dark:text-slate-100"
                />
              </label>
              <label className="block text-xs">
                <span className="text-slate-600 dark:text-slate-400">Stop Loss ($)</span>
                <input
                  type="number"
                  step="any"
                  value={riskStop}
                  onChange={(e) => setRiskStop(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-2 text-sm font-mono text-slate-900 dark:text-slate-100"
                />
              </label>
              <label className="block text-xs">
                <span className="text-slate-600 dark:text-slate-400">Target ($)</span>
                <input
                  type="number"
                  step="any"
                  value={riskTarget}
                  onChange={(e) => setRiskTarget(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-2 text-sm font-mono text-slate-900 dark:text-slate-100"
                />
              </label>
            </div>
          </div>

          <div className="lg:col-span-7 space-y-4">
            {!positionResult.valid ? (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 text-sm text-red-600 dark:text-red-400">
                {positionResult.error}
              </div>
            ) : (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                  <div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Recommended Size</p>
                    <p className="text-2xl font-bold font-mono tabular-nums text-blue-600 dark:text-blue-400 mt-1">
                      {positionResult.shares} units
                    </p>
                    <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
                      ${positionResult.positionValue.toLocaleString()} ({positionResult.positionPctOfAccount}% acct)
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Max Risk at Stop</p>
                    <p className="text-2xl font-bold font-mono tabular-nums text-red-600 dark:text-red-400 mt-1">
                      -${positionResult.riskDollars.toFixed(2)}
                    </p>
                    <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
                      ${positionResult.riskPerShare.toFixed(2)} / unit
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Reward / Ratio</p>
                    <p className="text-2xl font-bold font-mono tabular-nums text-green-600 dark:text-green-400 mt-1">
                      {positionResult.riskRewardRatio}R
                    </p>
                    <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
                      +${positionResult.rewardDollars.toFixed(2)} · BE {positionResult.breakevenWinRatePct}%
                    </p>
                  </div>
                </div>

                {positionResult.warnings.length > 0 && (
                  <div className="rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 p-3.5 space-y-1">
                    {positionResult.warnings.map((w, idx) => (
                      <p key={idx} className="text-xs text-amber-800 dark:text-amber-300">
                        {w}
                      </p>
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => void handleLogRiskToJournal()}
                    className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 whitespace-nowrap"
                  >
                    Pre-fill Paper Trade Journal
                  </button>
                  <button
                    type="button"
                    onClick={handleSendRiskToWatchlist}
                    className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                  >
                    Save Levels to Watchlist
                  </button>
                  {riskNotice && (
                    <span className="text-xs text-green-600 dark:text-green-400">{riskNotice}</span>
                  )}
                </div>

                {/* 3-Stage Scale-Out Planner */}
                <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                  <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    3-Stage Scale-Out Targets (1R / 2R / 3R)
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {[1, 2, 3].map((rMult) => {
                      const entryNum = Number.parseFloat(riskEntry) || 0;
                      const priceAtR =
                        riskDirection === 'Long'
                          ? entryNum + positionResult.riskPerShare * rMult
                          : Math.max(0.01, entryNum - positionResult.riskPerShare * rMult);
                      const thirdShares = Math.round((positionResult.shares / 3) * 100) / 100;
                      const profitAtStage = Number(
                        (thirdShares * positionResult.riskPerShare * rMult).toFixed(2)
                      );
                      return (
                        <div
                          key={rMult}
                          className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3"
                        >
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            Trim 1/3 at {rMult}R ({thirdShares} units)
                          </p>
                          <p className="text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                            ${priceAtR.toFixed(2)}
                          </p>
                          <p className="text-xs font-mono tabular-nums text-green-600 dark:text-green-400">
                            +${profitAtStage.toFixed(2)} locked
                          </p>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: PAPER-TRADE JOURNAL */}
      {tab === 'journal' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              <p className="text-xs text-slate-500 dark:text-slate-400">Logged Trades</p>
              <p className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
                {journalStats.totalTrades}
              </p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              <p className="text-xs text-slate-500 dark:text-slate-400">Win Rate</p>
              <p className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
                {journalStats.winRatePct}%
              </p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              <p className="text-xs text-slate-500 dark:text-slate-400">Total Simulated P/L</p>
              <p
                className={`text-xl font-bold font-mono tabular-nums mt-1 ${
                  journalStats.totalPnl >= 0
                    ? 'text-green-600 dark:text-green-400'
                    : 'text-red-600 dark:text-red-400'
                }`}
              >
                {formatCurrency(journalStats.totalPnl)}
              </p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              <p className="text-xs text-slate-500 dark:text-slate-400">Profit Factor</p>
              <p className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
                {journalStats.profitFactor ?? '—'}
              </p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              <p className="text-xs text-slate-500 dark:text-slate-400">Max Drawdown</p>
              <p className="text-xl font-bold font-mono tabular-nums text-red-600 dark:text-red-400 mt-1">
                -${journalStats.maxDrawdown.toFixed(2)}
              </p>
            </div>
          </div>

          {journalStats.equityCurve.length >= 2 && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Cumulative Simulated Equity Curve
                </h2>
                <EquityCurveSvg
                  points={journalStats.equityCurve.map((pt) => ({ label: pt.label, value: pt.equity }))}
                  baseline={0}
                />
              </div>
              <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Performance by Setup Tag
                </h2>
                <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  {journalStats.bySetup.slice(0, 5).map((s) => (
                    <div key={s.setup} className="py-2 flex items-center justify-between gap-2">
                      <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                        {s.setup}
                      </span>
                      <span className="font-mono tabular-nums text-slate-600 dark:text-slate-400 shrink-0">
                        {s.count}t · {s.winRatePct}% ·{' '}
                        <span className={s.totalPnl >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}>
                          {formatCurrency(s.totalPnl)}
                        </span>
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-5 space-y-4">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2.5">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Pre-Trade Process Checklist
                </h2>
                {[
                  { key: 'trendChecked', label: 'Higher-timeframe trend & key levels checked' },
                  { key: 'invalidationDefined', label: 'Exact stop / invalidation price defined' },
                  { key: 'riskSized', label: 'Position size matches simulated risk limit' },
                  { key: 'noImpulse', label: 'Not chasing a candle out of FOMO' },
                ].map((item) => {
                  const k = item.key as keyof typeof checklist;
                  return (
                    <label key={item.key} className="flex items-center gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={checklist[k]}
                        onChange={(e) => setChecklist({ ...checklist, [k]: e.target.checked })}
                        className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                      />
                      <span>{item.label}</span>
                    </label>
                  );
                })}
              </div>

              <form
                onSubmit={handleAddTrade}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3"
              >
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Log Simulated Trade
                </h2>

                <div className="grid grid-cols-2 gap-3">
                  <label className="block text-xs">
                    <span className="text-slate-600 dark:text-slate-400">Symbol</span>
                    <input
                      type="text"
                      value={symbol}
                      onChange={(e) => setSymbol(e.target.value)}
                      placeholder="AAPL"
                      className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                    />
                  </label>
                  <label className="block text-xs">
                    <span className="text-slate-600 dark:text-slate-400">Direction</span>
                    <select
                      value={direction}
                      onChange={(e) => setDirection(e.target.value as 'Long' | 'Short')}
                      className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                    >
                      <option value="Long">Long</option>
                      <option value="Short">Short</option>
                    </select>
                  </label>
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  <label className="block text-xs">
                    <span className="text-slate-600 dark:text-slate-400">Entry</span>
                    <input
                      type="number"
                      step="any"
                      value={entryPrice}
                      onChange={(e) => setEntryPrice(e.target.value)}
                      placeholder="185.00"
                      className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-2 text-sm font-mono text-slate-900 dark:text-slate-100"
                    />
                  </label>
                  <label className="block text-xs">
                    <span className="text-slate-600 dark:text-slate-400">Exit</span>
                    <input
                      type="number"
                      step="any"
                      value={exitPrice}
                      onChange={(e) => setExitPrice(e.target.value)}
                      placeholder="192.00"
                      className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-2 text-sm font-mono text-slate-900 dark:text-slate-100"
                    />
                  </label>
                  <label className="block text-xs">
                    <span className="text-slate-600 dark:text-slate-400">Qty</span>
                    <input
                      type="number"
                      step="any"
                      value={quantity}
                      onChange={(e) => setQuantity(e.target.value)}
                      placeholder="10"
                      className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-2 text-sm font-mono text-slate-900 dark:text-slate-100"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <label className="block text-xs">
                    <span className="text-slate-600 dark:text-slate-400">Setup</span>
                    <input
                      type="text"
                      value={setup}
                      onChange={(e) => setSetup(e.target.value)}
                      placeholder="20 SMA Pullback"
                      className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                    />
                  </label>
                  <label className="block text-xs">
                    <span className="text-slate-600 dark:text-slate-400">Date</span>
                    <input
                      type="date"
                      value={tradeDate}
                      onChange={(e) => setTradeDate(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100"
                    />
                  </label>
                </div>

                <label className="block text-xs">
                  <span className="text-slate-600 dark:text-slate-400">Review Notes</span>
                  <textarea
                    rows={2}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="What did you execute well, and what could be cleaner?"
                    className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-2.5 text-sm text-slate-900 dark:text-slate-100"
                  />
                </label>

                {tradeError && (
                  <p role="alert" className="text-xs text-red-600 dark:text-red-400">
                    {tradeError}
                  </p>
                )}

                <button
                  type="submit"
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-medium hover:bg-blue-700"
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  <span>Add Paper Trade</span>
                </button>
              </form>
            </div>

            <div className="lg:col-span-7 space-y-4">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Recorded Paper Trades
                  </h2>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={trades.length === 0 || isReviewing}
                      onClick={() => void handleRunTradeReview()}
                      className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium hover:opacity-90 disabled:opacity-50 whitespace-nowrap"
                    >
                      {isReviewing ? 'Reviewing...' : 'AI Process Review'}
                    </button>
                    <button
                      type="button"
                      disabled={trades.length === 0}
                      onClick={handleExportCsv}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Export CSV</span>
                    </button>
                  </div>
                </div>

                {/* Search & Filter Row */}
                <div className="px-4 py-2.5 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-slate-50/50 dark:bg-slate-950/50">
                  <div className="relative flex-1 min-w-[160px]">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" aria-hidden="true" />
                    <input
                      type="text"
                      value={journalSearch}
                      onChange={(e) => setJournalSearch(e.target.value)}
                      placeholder="Filter symbol or setup..."
                      className="w-full pl-8 pr-3 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div className="flex items-center gap-1 p-0.5 rounded-md bg-slate-100 dark:bg-slate-800">
                    {(['All', 'Long', 'Short'] as const).map((side) => (
                      <button
                        key={side}
                        type="button"
                        onClick={() => setJournalSideFilter(side)}
                        className={`px-2.5 py-1 rounded text-xs font-medium ${
                          journalSideFilter === side
                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {side}
                      </button>
                    ))}
                  </div>
                </div>

                {filteredTrades.length === 0 ? (
                  <p className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                    No matching simulated trades found.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="bg-slate-50 dark:bg-slate-950 text-xs text-slate-500 dark:text-slate-400">
                        <tr>
                          <th className="text-left font-medium px-4 py-2.5">Symbol</th>
                          <th className="text-left font-medium px-3 py-2.5">Side</th>
                          <th className="text-right font-medium px-3 py-2.5">Entry</th>
                          <th className="text-right font-medium px-3 py-2.5">Exit</th>
                          <th className="text-right font-medium px-3 py-2.5">P/L</th>
                          <th className="text-right font-medium px-4 py-2.5">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {filteredTrades.map((t) => (
                          <tr key={t.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                            <td className="px-4 py-2.5">
                              <div className="font-semibold text-slate-900 dark:text-slate-100">
                                {t.symbol}
                              </div>
                              <div className="text-xs text-slate-500 dark:text-slate-400">
                                {t.tradeDate} · {t.setup}
                              </div>
                            </td>
                            <td className="px-3 py-2.5 text-slate-700 dark:text-slate-300">
                              {t.direction}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                              ${t.entryPrice.toFixed(2)}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                              ${t.exitPrice.toFixed(2)}
                            </td>
                            <td
                              className={`px-3 py-2.5 text-right font-mono tabular-nums font-medium ${
                                t.pnl >= 0
                                  ? 'text-green-600 dark:text-green-400'
                                  : 'text-red-600 dark:text-red-400'
                              }`}
                            >
                              {formatCurrency(t.pnl)} {t.pnl >= 0 ? 'Win' : 'Loss'}
                            </td>
                            <td className="px-4 py-2.5 text-right">
                              <button
                                type="button"
                                aria-label={`Delete trade ${t.symbol} ${t.tradeDate}`}
                                onClick={() => void deleteTrade(t.id)}
                                className="p-1 text-slate-400 hover:text-red-600 dark:hover:text-red-400"
                              >
                                <Trash2 className="w-4 h-4" aria-hidden="true" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {reviewText && (
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    BRIVS AI Journal Process Review
                  </h3>
                  <MarkdownContent content={reviewText} />
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: WATCHLIST & SESSION GAMEPLAN */}
      {tab === 'watchlist' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={handleAddWatchlistItem}
            className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3"
          >
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Add Symbol to Watchlist
            </h2>
            <div className="grid grid-cols-2 gap-3">
              <label className="block text-xs">
                <span className="text-slate-600 dark:text-slate-400">Ticker</span>
                <input
                  type="text"
                  value={wlSymbol}
                  onChange={(e) => setWlSymbol(e.target.value)}
                  placeholder="QQQ"
                  className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm font-mono uppercase text-slate-900 dark:text-slate-100"
                />
              </label>
              <label className="block text-xs">
                <span className="text-slate-600 dark:text-slate-400">Bias</span>
                <select
                  value={wlBias}
                  onChange={(e) => setWlBias(e.target.value as WatchlistEntry['bias'])}
                  className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                >
                  <option value="Bullish">Bullish</option>
                  <option value="Bearish">Bearish</option>
                  <option value="Neutral">Neutral</option>
                </select>
              </label>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <label className="block text-xs">
                <span className="text-slate-600 dark:text-slate-400">Support</span>
                <input
                  type="text"
                  value={wlSupport}
                  onChange={(e) => setWlSupport(e.target.value)}
                  placeholder="502.00"
                  className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-2 text-xs font-mono text-slate-900 dark:text-slate-100"
                />
              </label>
              <label className="block text-xs">
                <span className="text-slate-600 dark:text-slate-400">Resist</span>
                <input
                  type="text"
                  value={wlResistance}
                  onChange={(e) => setWlResistance(e.target.value)}
                  placeholder="512.50"
                  className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-2 text-xs font-mono text-slate-900 dark:text-slate-100"
                />
              </label>
              <label className="block text-xs">
                <span className="text-slate-600 dark:text-slate-400">Invalid</span>
                <input
                  type="text"
                  value={wlInvalidation}
                  onChange={(e) => setWlInvalidation(e.target.value)}
                  placeholder="498.00"
                  className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-2 text-xs font-mono text-slate-900 dark:text-slate-100"
                />
              </label>
            </div>
            <label className="block text-xs">
              <span className="text-slate-600 dark:text-slate-400">Catalyst / Plan Notes</span>
              <textarea
                rows={2}
                value={wlNotes}
                onChange={(e) => setWlNotes(e.target.value)}
                placeholder="Key levels, volume trigger, or news catalyst..."
                className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-2.5 text-sm text-slate-900 dark:text-slate-100"
              />
            </label>
            <button
              type="submit"
              disabled={!wlSymbol.trim()}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 disabled:opacity-50"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>Add to Watchlist</span>
            </button>
          </form>

          <div className="lg:col-span-8 space-y-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Active Watchlist ({watchlist.length})
                </h2>
                <button
                  type="button"
                  disabled={watchlist.length === 0 || isPlanningWatchlist}
                  onClick={() => void handleGenerateWatchlistPlan()}
                  className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium hover:opacity-90 disabled:opacity-50 whitespace-nowrap"
                >
                  {isPlanningWatchlist && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                  <span>{isPlanningWatchlist ? 'Planning...' : 'AI Session Gameplan'}</span>
                </button>
              </div>

              <div className="p-4 border-b border-slate-100 dark:border-slate-800">
                <input
                  type="text"
                  value={marketNotes}
                  onChange={(e) => setMarketNotes(e.target.value)}
                  placeholder="Optional macro / session context (e.g. CPI morning, FOMC at 2pm, tech leading)..."
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                />
              </div>

              {watchlist.length === 0 ? (
                <p className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                  Add symbols on the left to build your session watchlist.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {watchlist.map((item) => (
                    <div key={item.id} className="p-4 flex items-start justify-between gap-4">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="text-sm font-bold font-mono text-slate-900 dark:text-slate-100">
                            {item.symbol}
                          </span>
                          <span aria-hidden="true" className="text-slate-400">·</span>
                          <span
                            className={`font-medium ${
                              item.bias === 'Bullish'
                                ? 'text-green-600 dark:text-green-400'
                                : item.bias === 'Bearish'
                                ? 'text-red-600 dark:text-red-400'
                                : 'text-slate-600 dark:text-slate-400'
                            }`}
                          >
                            {item.bias}
                          </span>
                          <span aria-hidden="true" className="text-slate-400">·</span>
                          <span className="font-mono text-slate-500 dark:text-slate-400">
                            Sup {item.support} / Res {item.resistance} / Inv {item.invalidation}
                          </span>
                        </div>
                        {item.notes && (
                          <p className="text-xs text-slate-600 dark:text-slate-400">
                            {item.notes}
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        aria-label={`Remove ${item.symbol}`}
                        onClick={() => setWatchlist((prev) => prev.filter((w) => w.id !== item.id))}
                        className="p-1 text-slate-400 hover:text-red-600 dark:hover:text-red-400 shrink-0"
                      >
                        <Trash2 className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {watchlistError && (
              <p role="alert" className="text-sm text-red-600 dark:text-red-400">
                {watchlistError}
              </p>
            )}

            {watchlistPlan && (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  BRIVS AI Session Gameplan
                </h3>
                <MarkdownContent content={watchlistPlan} />
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB: CHART REPLAY GAME */}
      {tab === 'replay' && (
        <ChartReplayDesk
          onOpenSymbolInTerminal={(sym) => {
            setTerminalOverrideSymbol(sym);
            setLiveSymbol(sym);
            setTab('analyzer');
          }}
        />
      )}

      {/* TAB: PAPER TRADING VIRTUAL ACCOUNT */}
      {tab === 'paper' && (
        <PaperTradingDesk
          defaultSymbol={liveSymbol || 'SPY'}
          onOpenSymbolInTerminal={(sym) => {
            setTerminalOverrideSymbol(sym);
            setLiveSymbol(sym);
            setTab('analyzer');
          }}
        />
      )}

      {/* TAB: LIVE LENS (formerly Screen Copilot) */}
      {tab === 'livelens' && (
        <CopilotWorkspace
          embedded
          onSendToPaper={(sym) => {
            setLiveSymbol(sym);
            setTab('paper');
          }}
        />
      )}

      {/* TAB: TRADINGVIEW BRIDGE */}
      {tab === 'tradingview' && (
        <TradingViewDesk
          defaultSymbol={liveSymbol || 'SPY'}
          onOpenSymbolInTerminal={(sym) => {
            setTerminalOverrideSymbol(sym);
            setLiveSymbol(sym);
            setTab('analyzer');
          }}
          onOpenScreenshotReader={() => {
            setShowScreenshotReader(true);
            setTab('analyzer');
          }}
          onOpenBacktest={() => {
            setExperienceMode('pro');
            setTab('backtest');
          }}
        />
      )}
      {/* TAB: TEAM HUB ($250/yr Annual Plan Feature) */}
      {tab === 'team' && (
        <TeamDesk
          onOpenSymbol={(sym) => {
            setTerminalOverrideSymbol(sym);
            setLiveSymbol(sym);
            setTab('analyzer');
          }}
        />
      )}
    </div>
  );
}
