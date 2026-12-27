import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Loader2,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Wallet,
} from 'lucide-react';
import {
  calculatePaperEquity,
  closePaperPosition,
  createDefaultPaperAccount,
  DEFAULT_PAPER_BALANCE,
  executePaperOrder,
  loadPaperAccount,
  savePaperAccount,
  type PaperAccountState,
  type PaperSide,
} from '../utils/paperAccount';

interface PaperTradingDeskProps {
  defaultSymbol?: string;
  onOpenSymbolInTerminal?: (symbol: string) => void;
}

const QUICK_TICKERS = ['SPY', 'QQQ', 'NVDA', 'AAPL', 'TSLA', 'MSFT', 'BTC-USD', 'ETH-USD'];
const EQUITY_PRESETS = [1_000, 5_000, 10_000, 25_000, 50_000, 100_000, 250_000, 1_000_000];

function formatCompactEquity(amount: number): string {
  if (amount >= 1_000_000) {
    const m = amount / 1_000_000;
    return `$${Number.isInteger(m) ? m : m.toFixed(1)}M`;
  }
  if (amount >= 1_000) {
    const k = amount / 1_000;
    return `$${Number.isInteger(k) ? k : k.toFixed(1)}k`;
  }
  return `$${amount.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
}

export function PaperTradingDesk({ defaultSymbol = 'SPY', onOpenSymbolInTerminal }: PaperTradingDeskProps) {
  const [account, setAccount] = useState<PaperAccountState>(() => loadPaperAccount());
  const [symbol, setSymbol] = useState(defaultSymbol.toUpperCase());
  const [side, setSide] = useState<PaperSide>('long');
  const [qty, setQty] = useState('10');
  const [priceInput, setPriceInput] = useState('');
  const [note, setNote] = useState('');
  const [quotes, setQuotes] = useState<Record<string, number>>({});
  const [isFetchingPrice, setIsFetchingPrice] = useState(false);
  const [isRefreshingMarks, setIsRefreshingMarks] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [showEquityPicker, setShowEquityPicker] = useState(false);
  const [customEquityInput, setCustomEquityInput] = useState(() => String(loadPaperAccount().startingBalance || DEFAULT_PAPER_BALANCE));

  const persistAccount = useCallback((next: PaperAccountState) => {
    setAccount(next);
    savePaperAccount(next);
  }, []);

  const fetchLivePrice = useCallback(async (sym: string): Promise<number | null> => {
    const clean = sym.trim().toUpperCase();
    if (!clean) return null;
    try {
      const res = await fetch(
        `/api/market/chart?symbol=${encodeURIComponent(clean)}&range=5d&interval=1d`
      );
      if (!res.ok) return null;
      const data = (await res.json()) as {
        meta?: { regularMarketPrice?: number };
        candles?: Array<{ close: number }>;
      };
      const live =
        typeof data.meta?.regularMarketPrice === 'number' && data.meta.regularMarketPrice > 0
          ? data.meta.regularMarketPrice
          : data.candles && data.candles.length > 0
          ? data.candles[data.candles.length - 1].close
          : null;
      if (live && live > 0) {
        setQuotes((prev) => ({ ...prev, [clean]: live }));
        return live;
      }
    } catch {
      // Offline / network error
    }
    return null;
  }, []);

  const refreshAllMarks = useCallback(async () => {
    const uniqueSymbols = Array.from(
      new Set([symbol.trim().toUpperCase(), ...account.positions.map((p) => p.symbol)])
    ).filter(Boolean);
    if (uniqueSymbols.length === 0) return;
    setIsRefreshingMarks(true);
    await Promise.all(uniqueSymbols.map((s) => fetchLivePrice(s)));
    setIsRefreshingMarks(false);
  }, [account.positions, fetchLivePrice, symbol]);

  useEffect(() => {
    let active = true;
    const loadInitial = async () => {
      setIsFetchingPrice(true);
      const px = await fetchLivePrice(symbol);
      if (active && px) {
        setPriceInput(px.toFixed(2));
      }
      if (active) setIsFetchingPrice(false);
    };
    void loadInitial();
    return () => {
      active = false;
    };
  }, [fetchLivePrice, symbol]);

  const equity = useMemo(
    () => calculatePaperEquity(account, quotes),
    [account, quotes]
  );

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    const cleanSym = symbol.trim().toUpperCase();
    const parsedQty = Number(qty);
    let orderPrice = Number(priceInput);

    if (!Number.isFinite(orderPrice) || orderPrice <= 0) {
      setIsFetchingPrice(true);
      const fetched = await fetchLivePrice(cleanSym);
      setIsFetchingPrice(false);
      if (fetched) {
        orderPrice = fetched;
        setPriceInput(fetched.toFixed(2));
      }
    }

    const res = executePaperOrder(account, {
      symbol: cleanSym,
      side,
      quantity: parsedQty,
      price: orderPrice,
      note,
    });

    if (!res.ok) {
      setNotice({ type: 'err', text: res.error });
      return;
    }

    persistAccount(res.account);
    setQuotes((prev) => ({ ...prev, [cleanSym]: orderPrice }));
    setNote('');
    setNotice({
      type: 'ok',
      text: `Opened ${side.toUpperCase()} ${res.position.quantity} ${cleanSym} @ $${orderPrice.toFixed(2)}.`,
    });
  };

  const handleClosePosition = async (positionId: string, posSymbol: string, fallbackPrice: number) => {
    setNotice(null);
    let exitPrice = quotes[posSymbol];
    if (!exitPrice || exitPrice <= 0) {
      const fetched = await fetchLivePrice(posSymbol);
      exitPrice = fetched ?? fallbackPrice;
    }

    const res = closePaperPosition(account, positionId, exitPrice);
    if (!res.ok) {
      setNotice({ type: 'err', text: res.error });
      return;
    }
    persistAccount(res.account);
    const pnlSign = res.trade.realizedPnl >= 0 ? '+' : '';
    setNotice({
      type: 'ok',
      text: `Closed ${res.trade.symbol} @ $${exitPrice.toFixed(2)} (${pnlSign}$${res.trade.realizedPnl.toFixed(2)}).`,
    });
  };

  const applyStartingEquity = (amount: number) => {
    const clean = Math.round(amount * 100) / 100;
    if (!Number.isFinite(clean) || clean < 100 || clean > 100_000_000) {
      setNotice({ type: 'err', text: 'Enter a starting balance between $100 and $100,000,000.' });
      return;
    }
    const fresh = createDefaultPaperAccount(clean);
    persistAccount(fresh);
    setCustomEquityInput(String(clean));
    setShowEquityPicker(false);
    setShowResetConfirm(false);
    setNotice({
      type: 'ok',
      text: `Paper account restarted with ${clean.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 })}.`,
    });
  };

  const handleResetAccount = () => {
    applyStartingEquity(account.startingBalance || DEFAULT_PAPER_BALANCE);
  };

  const fmtMoney = (v: number) =>
    v.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 });

  const orderPreviewNotional =
    Number.isFinite(Number(qty)) && Number.isFinite(Number(priceInput)) && Number(qty) > 0 && Number(priceInput) > 0
      ? Number(qty) * Number(priceInput)
      : 0;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Wallet className="w-4 h-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
            <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
              Paper Trading Account
            </h2>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Practice live entries and exits with a virtual balance saved safely in your browser. Zero real money at risk.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={isRefreshingMarks}
            onClick={() => void refreshAllMarks()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-blue-500 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshingMarks ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Refresh Quotes</span>
          </button>
          <button
            type="button"
            aria-expanded={showEquityPicker}
            onClick={() => {
              setShowEquityPicker((v) => !v);
              setCustomEquityInput(String(account.startingBalance));
              setShowResetConfirm(false);
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors ${
              showEquityPicker
                ? 'border-blue-500/60 bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400'
                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-blue-500'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Start: {formatCompactEquity(account.startingBalance)}</span>
          </button>
          {showResetConfirm ? (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleResetAccount}
                className="px-2.5 py-1.5 rounded-lg bg-red-600 text-white text-xs font-medium"
              >
                Confirm Reset
              </button>
              <button
                type="button"
                onClick={() => setShowResetConfirm(false)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => {
                setShowResetConfirm(true);
                setShowEquityPicker(false);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Reset {formatCompactEquity(account.startingBalance)}</span>
            </button>
          )}
        </div>
      </div>

      {/* Custom Starting Equity Picker */}
      {showEquityPicker && (
        <div className="rounded-xl border border-blue-200/80 dark:border-blue-900/60 bg-blue-50/40 dark:bg-slate-900 p-4 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Choose Starting Paper Equity
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Pick a preset or enter your own balance to match your real account size. Applying resets open positions and history.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowEquityPicker(false)}
              className="text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 self-start sm:self-center"
            >
              Close
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {EQUITY_PRESETS.map((preset) => {
              const active = Math.abs(account.startingBalance - preset) < 0.01;
              return (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setCustomEquityInput(String(preset))}
                  className={`px-2.5 py-1 rounded-lg border text-xs font-mono tabular-nums font-medium transition-colors ${
                    Number(customEquityInput) === preset
                      ? 'border-blue-600 bg-blue-600 text-white'
                      : active
                      ? 'border-blue-400/70 bg-white dark:bg-slate-950 text-blue-600 dark:text-blue-400'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200 hover:border-blue-500'
                  }`}
                >
                  {formatCompactEquity(preset)}
                </button>
              );
            })}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[180px] max-w-xs">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-mono text-slate-400">
                $
              </span>
              <input
                type="number"
                min="100"
                max="100000000"
                step="any"
                value={customEquityInput}
                onChange={(e) => setCustomEquityInput(e.target.value)}
                aria-label="Custom starting equity in USD"
                placeholder="e.g. 25000"
                className="w-full pl-7 pr-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono tabular-nums text-slate-900 dark:text-slate-100"
              />
            </div>
            <button
              type="button"
              onClick={() => applyStartingEquity(Number(customEquityInput))}
              className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors whitespace-nowrap"
            >
              Apply &amp; Start Fresh
            </button>
          </div>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-1">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">Total Equity</p>
          <p className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {fmtMoney(equity.totalEquity)}
          </p>
          <p
            className={`text-[11px] font-mono tabular-nums ${
              equity.totalReturnPct >= 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-red-500 dark:text-red-400'
            }`}
          >
            {equity.totalReturnPct >= 0 ? '+' : ''}
            {equity.totalReturnPct.toFixed(2)}% all-time
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-1">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">Available Cash</p>
          <p className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {fmtMoney(equity.cash)}
          </p>
          <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
            Deployed: {fmtMoney(equity.investedNotional)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-1">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">Unrealized P&amp;L</p>
          <p
            className={`text-xl font-bold font-mono tabular-nums ${
              equity.unrealizedPnl >= 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-red-500 dark:text-red-400'
            }`}
          >
            {equity.unrealizedPnl >= 0 ? '+' : ''}
            {fmtMoney(equity.unrealizedPnl)}
          </p>
          <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
            {account.positions.length} open position{account.positions.length === 1 ? '' : 's'}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-1">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">Realized P&amp;L</p>
          <p
            className={`text-xl font-bold font-mono tabular-nums ${
              equity.realizedPnl >= 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-red-500 dark:text-red-400'
            }`}
          >
            {equity.realizedPnl >= 0 ? '+' : ''}
            {fmtMoney(equity.realizedPnl)}
          </p>
          <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
            {account.closedTrades.length} closed trade{account.closedTrades.length === 1 ? '' : 's'}
          </p>
        </div>
      </div>

      {/* Main Grid: Order Ticket + Open Positions */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <form
          onSubmit={(e) => void handleSubmitOrder(e)}
          className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Place Paper Order
            </h3>
            {isFetchingPrice && (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600" aria-hidden="true" />
            )}
          </div>

          <div className="flex flex-wrap gap-1.5">
            {QUICK_TICKERS.map((sym) => (
              <button
                key={sym}
                type="button"
                onClick={() => setSymbol(sym)}
                className={`px-2 py-0.5 rounded text-[11px] font-mono font-medium ${
                  symbol === sym
                    ? 'bg-blue-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                }`}
              >
                {sym.replace('-USD', '')}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-1.5 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setSide('long')}
              className={`inline-flex items-center justify-center gap-1 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                side === 'long'
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Buy / Long</span>
            </button>
            <button
              type="button"
              onClick={() => setSide('short')}
              className={`inline-flex items-center justify-center gap-1 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                side === 'short'
                  ? 'bg-red-600 text-white'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <ArrowDownRight className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Sell / Short</span>
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1">
              <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">Symbol</span>
              <input
                type="text"
                value={symbol}
                onChange={(e) => setSymbol(e.target.value.toUpperCase())}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-mono uppercase text-slate-900 dark:text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">Quantity</span>
              <input
                type="number"
                step="any"
                min="0.0001"
                value={qty}
                onChange={(e) => setQty(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-mono tabular-nums text-slate-900 dark:text-slate-100"
              />
            </label>
          </div>

          <label className="space-y-1 block">
            <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
              Fill Price (USD)
            </span>
            <input
              type="number"
              step="any"
              min="0.0001"
              value={priceInput}
              onChange={(e) => setPriceInput(e.target.value)}
              placeholder="Auto-fills live quote"
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-mono tabular-nums text-slate-900 dark:text-slate-100"
            />
          </label>

          <label className="space-y-1 block">
            <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
              Setup Note (optional)
            </span>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Breakout above PDH…"
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
            />
          </label>

          <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 pt-1">
            <span>Est. notional</span>
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              {fmtMoney(orderPreviewNotional)}
            </span>
          </div>

          <button
            type="submit"
            className="w-full py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors"
          >
            Submit {side === 'long' ? 'Long' : 'Short'} Order
          </button>

          {notice && (
            <p
              role="status"
              className={`text-xs ${
                notice.type === 'ok'
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-red-600 dark:text-red-400'
              }`}
            >
              {notice.text}
            </p>
          )}
        </form>

        <div className="lg:col-span-8 space-y-5">
          {/* Open Positions */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Open Positions
              </h3>
              <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {account.positions.length} active
              </span>
            </div>

            {account.positions.length === 0 ? (
              <p className="px-4 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                No open virtual positions yet. Place a paper order on the left to start tracking live P&amp;L.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-950/60 text-slate-500 dark:text-slate-400 text-[11px]">
                    <tr>
                      <th className="text-left font-medium px-4 py-2">Symbol</th>
                      <th className="text-left font-medium px-3 py-2">Side</th>
                      <th className="text-right font-medium px-3 py-2">Qty</th>
                      <th className="text-right font-medium px-3 py-2">Entry</th>
                      <th className="text-right font-medium px-3 py-2">Mark</th>
                      <th className="text-right font-medium px-3 py-2">P&amp;L</th>
                      <th className="text-right font-medium px-4 py-2">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {account.positions.map((pos) => {
                      const mark = quotes[pos.symbol] ?? pos.entryPrice;
                      const pnl = (pos.side === 'long' ? mark - pos.entryPrice : pos.entryPrice - mark) * pos.quantity;
                      return (
                        <tr key={pos.id}>
                          <td className="px-4 py-2.5 font-mono font-semibold text-slate-900 dark:text-slate-100">
                            {onOpenSymbolInTerminal ? (
                              <button
                                type="button"
                                onClick={() => onOpenSymbolInTerminal(pos.symbol)}
                                className="hover:text-blue-600 dark:hover:text-blue-400 hover:underline"
                              >
                                {pos.symbol}
                              </button>
                            ) : (
                              pos.symbol
                            )}
                          </td>
                          <td className="px-3 py-2.5 uppercase font-mono text-[11px]">
                            <span
                              className={
                                pos.side === 'long'
                                  ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                                  : 'text-red-500 dark:text-red-400 font-semibold'
                              }
                            >
                              {pos.side}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                            {pos.quantity}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                            ${pos.entryPrice.toFixed(2)}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                            ${mark.toFixed(2)}
                          </td>
                          <td
                            className={`px-3 py-2.5 text-right font-mono tabular-nums font-semibold ${
                              pnl >= 0
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-red-500 dark:text-red-400'
                            }`}
                          >
                            {pnl >= 0 ? '+' : ''}
                            {fmtMoney(pnl)}
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            <button
                              type="button"
                              onClick={() => void handleClosePosition(pos.id, pos.symbol, mark)}
                              className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400"
                            >
                              Close
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Closed Trades */}
          {account.closedTrades.length > 0 && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Recent Closed Trades
                </h3>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                {account.closedTrades.slice(0, 10).map((t) => (
                  <div key={t.id} className="px-4 py-2.5 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 w-16">
                        {t.symbol}
                      </span>
                      <span className="text-[11px] uppercase font-mono text-slate-500 dark:text-slate-400">
                        {t.side} · {t.quantity}
                      </span>
                      <span className="hidden sm:inline font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                        ${t.entryPrice.toFixed(2)} → ${t.exitPrice.toFixed(2)}
                      </span>
                    </div>
                    <span
                      className={`font-mono tabular-nums font-semibold ${
                        t.realizedPnl >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-red-500 dark:text-red-400'
                      }`}
                    >
                      {t.realizedPnl >= 0 ? '+' : ''}
                      {fmtMoney(t.realizedPnl)} ({t.returnPct >= 0 ? '+' : ''}
                      {t.returnPct.toFixed(2)}%)
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
