import React, { useMemo, useState } from 'react';
import { Download, Loader2, Plus, Trash2, Upload } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { authFetch } from '../utils/apiClient';
import { formatCurrency } from '../utils/brivsHelpers';
import {
  analyzeMarketData,
  calculateJournalStats,
  calculatePaperTradePnl,
  exportTradesToCsv,
  type MarketAnalysisSummary,
  parseMarketCsv,
  SAMPLE_MARKET_CSV,
} from '../utils/tradingEngine';
import { MarkdownContent } from './MarkdownContent';

type TradingTab = 'analyzer' | 'journal';

function MarketSvgChart({ summary }: { summary: MarketAnalysisSummary }) {
  const width = 760;
  const height = 260;
  const padL = 56;
  const padR = 16;
  const padT = 18;
  const padB = 28;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const series = summary.series;
  const allPrices = series.flatMap((p) =>
    [p.close, p.sma20, p.sma50].filter((v): v is number => v !== null)
  );
  const minPrice = Math.min(...allPrices);
  const maxPrice = Math.max(...allPrices);
  const range = maxPrice - minPrice || 1;

  const xAt = (i: number) =>
    padL + (series.length <= 1 ? 0 : (i / (series.length - 1)) * plotW);
  const yAt = (price: number) => padT + ((maxPrice - price) / range) * plotH;

  const buildPath = (getter: (p: (typeof series)[number]) => number | null) => {
    let d = '';
    series.forEach((pt, idx) => {
      const val = getter(pt);
      if (val === null) return;
      const cmd = d === '' ? 'M' : 'L';
      d += `${cmd}${xAt(idx).toFixed(1)},${yAt(val).toFixed(1)} `;
    });
    return d.trim();
  };

  const closePath = buildPath((p) => p.close);
  const sma20Path = buildPath((p) => p.sma20);
  const sma50Path = buildPath((p) => p.sma50);

  const ticks = [maxPrice, minPrice + range * 0.5, minPrice];

  return (
    <div className="space-y-2" data-testid="market-chart">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-400">
        <span className="font-medium text-slate-900 dark:text-slate-100">
          {summary.symbolLabel} · {summary.barCount} sessions ({summary.startDate} to {summary.endDate})
        </span>
        <div className="flex items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-0.5 bg-blue-600 inline-block" aria-hidden="true" />
            Close
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-0.5 bg-amber-500 inline-block" aria-hidden="true" />
            20 SMA
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-0.5 bg-emerald-600 inline-block" aria-hidden="true" />
            50 SMA
          </span>
        </div>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-auto rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
        role="img"
        aria-label={`Historical price chart for ${summary.symbolLabel} with 20-period and 50-period moving averages`}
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

        {sma50Path && (
          <path d={sma50Path} fill="none" stroke="#059669" strokeWidth="1.75" />
        )}
        {sma20Path && (
          <path d={sma20Path} fill="none" stroke="#d97706" strokeWidth="1.75" />
        )}
        {closePath && (
          <path d={closePath} fill="none" stroke="#2563eb" strokeWidth="2.25" />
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

export function TradingWorkspace() {
  const { trades, addTrade, deleteTrade, saveArtifact, incrementUsage } = useWorkspace();

  const [tab, setTab] = useState<TradingTab>('analyzer');

  // Analyzer state
  const [summary, setSummary] = useState<MarketAnalysisSummary | null>(null);
  const [csvError, setCsvError] = useState<string | null>(null);
  const [observations, setObservations] = useState('');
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

  // Paper-Trade Journal state
  const [symbol, setSymbol] = useState('');
  const [direction, setDirection] = useState<'Long' | 'Short'>('Long');
  const [entryPrice, setEntryPrice] = useState('');
  const [exitPrice, setExitPrice] = useState('');
  const [quantity, setQuantity] = useState('');
  const [setup, setSetup] = useState('');
  const [notes, setNotes] = useState('');
  const [tradeDate, setTradeDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [tradeError, setTradeError] = useState<string | null>(null);
  const [checklist, setChecklist] = useState({
    trendChecked: true,
    invalidationDefined: true,
    riskSized: true,
    noImpulse: false,
  });
  const [reviewText, setReviewText] = useState('');
  const [isReviewing, setIsReviewing] = useState(false);

  const journalStats = useMemo(() => calculateJournalStats(trades), [trades]);

  const loadSampleDataset = () => {
    setCsvError(null);
    setBriefText('');
    setBriefSaved(false);
    const candles = parseMarketCsv(SAMPLE_MARKET_CSV);
    setSummary(analyzeMarketData(candles, 'Sample Dataset (65 Sessions)'));
  };

  const handleCsvUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCsvError(null);
    setBriefText('');
    setBriefSaved(false);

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
        rsi14: summary.rsi14,
        atr14: summary.atr14,
        latestVolume: summary.latestVolume,
        avgVolume: summary.avgVolume,
        volumeRatio: summary.volumeRatio,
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
      `- RSI (14): ${summary.rsi14 !== null ? summary.rsi14.toFixed(2) : 'N/A'}`,
      `- ATR (14): ${summary.atr14 !== null ? `$${summary.atr14.toFixed(2)}` : 'N/A'}`,
      `- Volume Ratio (Latest / Avg): ${summary.volumeRatio}x`,
      `- Structure: ${summary.trendContext}`,
      '',
      '## Scenario Comparison',
      `### Scenario A: ${scenarioA.title}`,
      `- Supporting: ${scenarioA.supporting}`,
      `- Contradicting: ${scenarioA.contradicting}`,
      `- Missing info: ${scenarioA.missing}`,
      '',
      `### Scenario B: ${scenarioB.title}`,
      `- Supporting: ${scenarioB.supporting}`,
      `- Contradicting: ${scenarioB.contradicting}`,
      `- Missing info: ${scenarioB.missing}`,
      '',
      '## User Observations',
      observations || 'None recorded.',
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

  return (
    <div className="max-w-5xl mx-auto px-6 py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
            Trading & Markets
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Analyze supplied historical CSV data and practice discipline with your paper-trade journal. Educational research only—no live brokerage links or signals.
          </p>
        </div>

        {/* Segmented Sub-Tab Switch */}
        <div className="inline-flex p-1 rounded-lg bg-slate-100 dark:bg-slate-800 shrink-0 self-start">
          <button
            type="button"
            onClick={() => setTab('analyzer')}
            className={`px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
              tab === 'analyzer'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            Historical Data Analyzer
          </button>
          <button
            type="button"
            onClick={() => setTab('journal')}
            className={`px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
              tab === 'journal'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            Paper-Trade Journal
          </button>
        </div>
      </div>

      {tab === 'analyzer' ? (
        <div className="space-y-6">
          {/* Upload / Load Sample Bar */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Historical OHLCV CSV Data
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Import a CSV exported from TradingView or any charting tool, or test immediately with our sample dataset.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={loadSampleDataset}
                className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 transition-colors whitespace-nowrap"
              >
                Load Sample Dataset
              </button>
              <label className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap">
                <Upload className="w-4 h-4" aria-hidden="true" />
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

          {csvError && (
            <div role="alert" className="text-sm text-red-600 dark:text-red-400">
              {csvError}
            </div>
          )}

          {!summary ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center space-y-3">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                No market dataset loaded yet
              </h3>
              <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                Click Load Sample Dataset above to compute moving averages (20 & 50 SMA), RSI, ATR, volume ratios, and view the chart.
              </p>
            </div>
          ) : (
            <>
              {/* Technical KPIs */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Latest Close</p>
                  <p className="text-lg font-semibold font-mono text-slate-900 dark:text-slate-100 mt-1">
                    ${summary.latestClose.toFixed(2)}
                  </p>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Period Change</p>
                  <p
                    className={`text-lg font-semibold font-mono mt-1 ${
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
                  <p className="text-xs text-slate-500 dark:text-slate-400">20-Period SMA</p>
                  <p className="text-lg font-semibold font-mono text-slate-900 dark:text-slate-100 mt-1">
                    {summary.sma20 !== null ? `$${summary.sma20.toFixed(2)}` : '—'}
                  </p>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
                  <p className="text-xs text-slate-500 dark:text-slate-400">50-Period SMA</p>
                  <p className="text-lg font-semibold font-mono text-slate-900 dark:text-slate-100 mt-1">
                    {summary.sma50 !== null ? `$${summary.sma50.toFixed(2)}` : '—'}
                  </p>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
                  <p className="text-xs text-slate-500 dark:text-slate-400">RSI (14)</p>
                  <p className="text-lg font-semibold font-mono text-slate-900 dark:text-slate-100 mt-1">
                    {summary.rsi14 !== null ? summary.rsi14.toFixed(1) : '—'}
                  </p>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
                  <p className="text-xs text-slate-500 dark:text-slate-400">ATR (14)</p>
                  <p className="text-lg font-semibold font-mono text-slate-900 dark:text-slate-100 mt-1 whitespace-nowrap">
                    {summary.atr14 !== null ? `$${summary.atr14.toFixed(2)}` : '—'}
                  </p>
                  <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5 whitespace-nowrap">
                    Vol {summary.volumeRatio}x avg
                  </p>
                </div>
              </div>

              {/* Price Chart */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
                <MarketSvgChart summary={summary} />
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Structure: <span className="font-medium text-slate-700 dark:text-slate-300">{summary.trendContext}</span> · Range ${summary.lowRange.toFixed(2)} – ${summary.highRange.toFixed(2)}
                </p>
              </div>

              {/* Scenario Comparison */}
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

              {/* Observations & AI Brief */}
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
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 disabled:opacity-60"
                  >
                    {isAnalyzing && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                    <span>{isAnalyzing ? 'Generating Brief...' : 'Generate AI Research Brief'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadReport}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <Download className="w-4 h-4" aria-hidden="true" />
                    <span>Download Research Report</span>
                  </button>
                  {briefText && (
                    <button
                      type="button"
                      onClick={() => void handleSaveReport()}
                      className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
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
      ) : (
        /* Tab 2: Paper-Trade Journal */
        <div className="space-y-6">
          {/* Stats Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              <p className="text-xs text-slate-500 dark:text-slate-400">Logged Trades</p>
              <p className="text-xl font-bold font-mono text-slate-900 dark:text-slate-100 mt-1">
                {journalStats.totalTrades}
              </p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              <p className="text-xs text-slate-500 dark:text-slate-400">Win Rate</p>
              <p className="text-xl font-bold font-mono text-slate-900 dark:text-slate-100 mt-1">
                {journalStats.winRatePct}%
              </p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              <p className="text-xs text-slate-500 dark:text-slate-400">Total Simulated P/L</p>
              <p
                className={`text-xl font-bold font-mono mt-1 ${
                  journalStats.totalPnl >= 0
                    ? 'text-green-600 dark:text-green-400'
                    : 'text-red-600 dark:text-red-400'
                }`}
              >
                {formatCurrency(journalStats.totalPnl)}
              </p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              <p className="text-xs text-slate-500 dark:text-slate-400">Average P/L</p>
              <p
                className={`text-xl font-bold font-mono mt-1 ${
                  journalStats.avgPnl >= 0
                    ? 'text-green-600 dark:text-green-400'
                    : 'text-red-600 dark:text-red-400'
                }`}
              >
                {formatCurrency(journalStats.avgPnl)}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Pre-Trade Checklist + Log Simulated Trade */}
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

            {/* Journal Table & AI Review */}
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

                {trades.length === 0 ? (
                  <p className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                    No simulated trades logged yet. Enter your first paper trade on the left.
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
                        {trades.map((t) => (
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
                            <td className="px-3 py-2.5 text-right font-mono text-slate-700 dark:text-slate-300">
                              ${t.entryPrice.toFixed(2)}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono text-slate-700 dark:text-slate-300">
                              ${t.exitPrice.toFixed(2)}
                            </td>
                            <td
                              className={`px-3 py-2.5 text-right font-mono font-medium ${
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
    </div>
  );
}
