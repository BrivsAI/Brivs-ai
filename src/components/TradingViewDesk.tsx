import React, { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Camera,
  Check,
  Copy,
  ExternalLink,
  FileSpreadsheet,
  LineChart,
} from 'lucide-react';
import {
  buildTradingViewAlertPayload,
  buildTradingViewUrls,
  TRADINGVIEW_QUICK_LINKS,
  TRADINGVIEW_QUICK_SYMBOLS,
} from '../utils/tradingView';

interface TradingViewDeskProps {
  defaultSymbol?: string;
  onOpenSymbolInTerminal: (symbol: string) => void;
  onOpenScreenshotReader: () => void;
  onOpenBacktest: () => void;
}

const TIMEFRAMES = ['5m', '15m', '1H', '4H', '1D', '1W', '1M'] as const;

export function TradingViewDesk({
  defaultSymbol = 'SPY',
  onOpenSymbolInTerminal,
  onOpenScreenshotReader,
  onOpenBacktest,
}: TradingViewDeskProps) {
  const [symbolInput, setSymbolInput] = useState(defaultSymbol || 'SPY');
  const [timeframe, setTimeframe] = useState<(typeof TIMEFRAMES)[number]>('1D');
  const [alertEvent, setAlertEvent] = useState('Key level breakout');
  const [alertBias, setAlertBias] = useState<'bullish' | 'bearish' | 'neutral'>('bullish');
  const [alertNote, setAlertNote] = useState('');
  const [copiedPayload, setCopiedPayload] = useState(false);

  const mapped = useMemo(
    () => buildTradingViewUrls(symbolInput, timeframe),
    [symbolInput, timeframe]
  );

  const alertJson = useMemo(
    () =>
      buildTradingViewAlertPayload({
        symbol: symbolInput,
        timeframe,
        event: alertEvent,
        bias: alertBias,
        note: alertNote,
      }),
    [alertBias, alertEvent, alertNote, symbolInput, timeframe]
  );

  const handleCopyPayload = async () => {
    try {
      await navigator.clipboard.writeText(alertJson);
      setCopiedPayload(true);
      setTimeout(() => setCopiedPayload(false), 2000);
    } catch {
      // Clipboard unavailable in restricted contexts
    }
  };

  return (
    <div className="space-y-6" data-testid="tradingview-desk">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
            TradingView Bridge
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Jump straight to TradingView charts, standardize your alert payloads, and bring setups back into BRIVS.
          </p>
        </div>
        <a
          href="https://www.tradingview.com/chart/"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium hover:opacity-90 whitespace-nowrap self-start sm:self-auto"
        >
          <span>Open TradingView</span>
          <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
        </a>
      </div>

      {/* Honest Integration Note */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/60 px-4 py-3 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
        <span className="font-semibold text-slate-900 dark:text-slate-100">How connecting works:</span>{' '}
        TradingView does not provide a public third-party account sign-in API, so BRIVS connects side-by-side through direct chart links, screenshot analysis, CSV OHLC imports, and ready-to-paste alert JSON templates.
      </div>

      {/* Direct Symbol Launcher */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Launch Any Ticker on TradingView
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Stocks, ETFs, crypto (<span className="font-mono">BTC-USD</span> →{' '}
              <span className="font-mono">BINANCE:BTCUSDT</span>), forex (
              <span className="font-mono">EURUSD=X</span> → <span className="font-mono">FX:EURUSD</span>),
              and futures map automatically.
            </p>
          </div>
          <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
            Mapped: <span className="text-slate-900 dark:text-slate-100 font-semibold">{mapped.tvSymbol}</span> ({mapped.interval})
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-[1fr_auto_auto_auto] gap-2.5 items-center">
          <input
            type="text"
            value={symbolInput}
            onChange={(e) => setSymbolInput(e.target.value.toUpperCase())}
            placeholder="Enter ticker (SPY, NVDA, BTC-USD, EURUSD=X)"
            aria-label="Symbol to open in TradingView"
            className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm font-mono text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/40"
          />

          <select
            value={timeframe}
            onChange={(e) => setTimeframe(e.target.value as (typeof TIMEFRAMES)[number])}
            aria-label="TradingView chart timeframe"
            className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-medium text-slate-900 dark:text-slate-100"
          >
            {TIMEFRAMES.map((tf) => (
              <option key={tf} value={tf}>
                {tf}
              </option>
            ))}
          </select>

          <a
            href={mapped.chartUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-medium hover:bg-blue-700 whitespace-nowrap"
          >
            <span>Open Chart on TV</span>
            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
          </a>

          <button
            type="button"
            onClick={() => onOpenSymbolInTerminal(mapped.input)}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <span>Open in BRIVS</span>
            <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>

        {/* Quick Symbols */}
        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          {TRADINGVIEW_QUICK_SYMBOLS.map((item) => {
            const active = symbolInput.trim().toUpperCase() === item.symbol;
            return (
              <button
                key={item.symbol}
                type="button"
                onClick={() => setSymbolInput(item.symbol)}
                className={`px-2.5 py-1 rounded-md border text-xs font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                    : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                {item.label}
              </button>
            );
          })}
          <a
            href={mapped.symbolPageUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="ml-auto text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap"
          >
            {mapped.tvSymbol} overview ↗
          </a>
        </div>
      </div>

      {/* Quick TradingView Destinations */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {TRADINGVIEW_QUICK_LINKS.map((link) => (
          <a
            key={link.id}
            href={link.url}
            target="_blank"
            rel="noopener noreferrer"
            className="group bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-500/60 rounded-xl p-4 flex flex-col justify-between gap-2 transition-colors"
          >
            <div className="flex items-start justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 group-hover:text-blue-600 dark:group-hover:text-blue-400">
                {link.title}
              </h3>
              <ExternalLink className="w-3.5 h-3.5 text-slate-400 group-hover:text-blue-500 shrink-0 mt-0.5" aria-hidden="true" />
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              {link.description}
            </p>
          </a>
        ))}
      </div>

      {/* Bring TradingView Charts Back Into BRIVS + Alert JSON Builder */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Bring Over to BRIVS */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="space-y-1">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Bring TradingView Setups Into BRIVS
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Three quick ways to pair your TradingView workflow with BRIVS AI analysis.
            </p>
          </div>

          <div className="space-y-3">
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-start gap-2.5 min-w-0">
                <Camera className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="space-y-0.5">
                  <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Analyze a Chart Screenshot
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                    Snap your TradingView chart and drop it into Screenshot Reader for structure, levels, and risk review.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onOpenScreenshotReader}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                Open Reader
              </button>
            </div>

            <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-start gap-2.5 min-w-0">
                <FileSpreadsheet className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="space-y-0.5">
                  <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Import TradingView CSV Data
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                    In TradingView, choose Export chart data (CSV) and load it inside BRIVS Backtest Lab to compare 4 strategies.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onOpenBacktest}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                Open Backtest
              </button>
            </div>

            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <LineChart className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="space-y-0.5">
                  <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Run Live AI Analysis &amp; Track Record
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                    Open {mapped.input} right inside BRIVS Market Terminal to log bias calls and track live hit/miss results.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onOpenSymbolInTerminal(mapped.input)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                Load {mapped.input}
              </button>
            </div>
          </div>
        </div>

        {/* Alert JSON Template Builder */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3.5">
          <div className="flex items-start justify-between gap-2">
            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Alert JSON Template
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Copy into a TradingView Alert message to keep alerts structured and ready for webhooks.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleCopyPayload()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              {copiedPayload ? (
                <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
              ) : (
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>{copiedPayload ? 'Copied' : 'Copy JSON'}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-[1fr_130px] gap-2">
            <input
              type="text"
              value={alertEvent}
              onChange={(e) => setAlertEvent(e.target.value)}
              placeholder="Event (e.g., Breakout above high)"
              aria-label="Alert event label"
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
            />
            <select
              value={alertBias}
              onChange={(e) => setAlertBias(e.target.value as 'bullish' | 'bearish' | 'neutral')}
              aria-label="Alert bias"
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
            >
              <option value="bullish">Bullish</option>
              <option value="bearish">Bearish</option>
              <option value="neutral">Neutral</option>
            </select>
          </div>

          <input
            type="text"
            value={alertNote}
            onChange={(e) => setAlertNote(e.target.value)}
            placeholder="Optional note (e.g., Wait for 5m close)"
            aria-label="Optional alert note"
            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
          />

          <pre className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3 text-[11px] font-mono text-slate-800 dark:text-slate-200 overflow-x-auto leading-relaxed">
            {alertJson}
          </pre>
        </div>
      </div>

      <p className="text-[11px] text-slate-500 dark:text-slate-400">
        TradingView is a third-party charting platform unaffiliated with BRIVS AI. External links open in a new tab. Educational research only — not financial advice.
      </p>
    </div>
  );
}
