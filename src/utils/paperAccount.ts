export type PaperSide = 'long' | 'short';

export interface PaperPosition {
  id: string;
  symbol: string;
  side: PaperSide;
  quantity: number;
  entryPrice: number;
  openedAt: string;
  note?: string;
}

export interface PaperClosedTrade {
  id: string;
  symbol: string;
  side: PaperSide;
  quantity: number;
  entryPrice: number;
  exitPrice: number;
  realizedPnl: number;
  returnPct: number;
  openedAt: string;
  closedAt: string;
}

export interface PaperAccountState {
  startingBalance: number;
  cash: number;
  positions: PaperPosition[];
  closedTrades: PaperClosedTrade[];
}

export const PAPER_ACCOUNT_STORAGE_KEY = 'brivs_paper_account_v1';
export const DEFAULT_PAPER_BALANCE = 100_000;

export function createDefaultPaperAccount(startingBalance = DEFAULT_PAPER_BALANCE): PaperAccountState {
  const safeBalance =
    Number.isFinite(startingBalance) && startingBalance > 0
      ? Math.round(startingBalance * 100) / 100
      : DEFAULT_PAPER_BALANCE;
  return {
    startingBalance: safeBalance,
    cash: safeBalance,
    positions: [],
    closedTrades: [],
  };
}

export function positionUnrealizedPnl(pos: PaperPosition, markPrice: number): number {
  const diff = pos.side === 'long' ? markPrice - pos.entryPrice : pos.entryPrice - markPrice;
  return diff * pos.quantity;
}

export function positionNotional(pos: PaperPosition): number {
  return pos.entryPrice * pos.quantity;
}

export function executePaperOrder(
  account: PaperAccountState,
  order: {
    symbol: string;
    side: PaperSide;
    quantity: number;
    price: number;
    note?: string;
  }
): { ok: true; account: PaperAccountState; position: PaperPosition } | { ok: false; error: string } {
  const symbol = order.symbol.trim().toUpperCase();
  if (!symbol) return { ok: false, error: 'Enter a valid symbol.' };
  if (!Number.isFinite(order.quantity) || order.quantity <= 0) {
    return { ok: false, error: 'Quantity must be greater than 0.' };
  }
  if (!Number.isFinite(order.price) || order.price <= 0) {
    return { ok: false, error: 'Order price must be greater than 0.' };
  }

  const notional = order.quantity * order.price;
  if (notional > account.cash + 0.001) {
    return {
      ok: false,
      error: `Insufficient virtual cash ($${account.cash.toFixed(2)} available, $${notional.toFixed(2)} needed).`,
    };
  }

  const position: PaperPosition = {
    id: `pp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    symbol,
    side: order.side,
    quantity: Math.round(order.quantity * 10000) / 10000,
    entryPrice: order.price,
    openedAt: new Date().toISOString(),
    note: order.note?.trim() || undefined,
  };

  return {
    ok: true,
    position,
    account: {
      ...account,
      cash: Math.round((account.cash - notional) * 100) / 100,
      positions: [position, ...account.positions],
    },
  };
}

export function closePaperPosition(
  account: PaperAccountState,
  positionId: string,
  exitPrice: number
): { ok: true; account: PaperAccountState; trade: PaperClosedTrade } | { ok: false; error: string } {
  const pos = account.positions.find((p) => p.id === positionId);
  if (!pos) return { ok: false, error: 'Position not found.' };
  if (!Number.isFinite(exitPrice) || exitPrice <= 0) {
    return { ok: false, error: 'Exit price must be greater than 0.' };
  }

  const entryNotional = positionNotional(pos);
  const realizedPnl = Math.round(positionUnrealizedPnl(pos, exitPrice) * 100) / 100;
  const returnPct = entryNotional > 0 ? (realizedPnl / entryNotional) * 100 : 0;

  const trade: PaperClosedTrade = {
    id: `pc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    symbol: pos.symbol,
    side: pos.side,
    quantity: pos.quantity,
    entryPrice: pos.entryPrice,
    exitPrice,
    realizedPnl,
    returnPct,
    openedAt: pos.openedAt,
    closedAt: new Date().toISOString(),
  };

  return {
    ok: true,
    trade,
    account: {
      ...account,
      cash: Math.round((account.cash + entryNotional + realizedPnl) * 100) / 100,
      positions: account.positions.filter((p) => p.id !== positionId),
      closedTrades: [trade, ...account.closedTrades].slice(0, 100),
    },
  };
}

export function calculatePaperEquity(
  account: PaperAccountState,
  markPrices: Record<string, number>
): {
  cash: number;
  investedNotional: number;
  unrealizedPnl: number;
  realizedPnl: number;
  totalEquity: number;
  totalReturnPct: number;
} {
  let investedNotional = 0;
  let unrealizedPnl = 0;

  for (const pos of account.positions) {
    const mark = Number.isFinite(markPrices[pos.symbol]) && markPrices[pos.symbol] > 0
      ? markPrices[pos.symbol]
      : pos.entryPrice;
    investedNotional += positionNotional(pos);
    unrealizedPnl += positionUnrealizedPnl(pos, mark);
  }

  const realizedPnl = account.closedTrades.reduce((sum, t) => sum + t.realizedPnl, 0);
  const totalEquity = account.cash + investedNotional + unrealizedPnl;
  const totalReturnPct =
    account.startingBalance > 0
      ? ((totalEquity - account.startingBalance) / account.startingBalance) * 100
      : 0;

  return {
    cash: account.cash,
    investedNotional,
    unrealizedPnl,
    realizedPnl,
    totalEquity,
    totalReturnPct,
  };
}

export function loadPaperAccount(): PaperAccountState {
  try {
    const raw = localStorage.getItem(PAPER_ACCOUNT_STORAGE_KEY);
    if (!raw) return createDefaultPaperAccount();
    const parsed = JSON.parse(raw);
    if (!parsed || !Number.isFinite(parsed.cash)) return createDefaultPaperAccount();
    return {
      startingBalance:
        Number.isFinite(parsed.startingBalance) && parsed.startingBalance > 0
          ? parsed.startingBalance
          : DEFAULT_PAPER_BALANCE,
      cash: Math.max(0, parsed.cash),
      positions: Array.isArray(parsed.positions) ? parsed.positions : [],
      closedTrades: Array.isArray(parsed.closedTrades) ? parsed.closedTrades : [],
    };
  } catch {
    return createDefaultPaperAccount();
  }
}

export function savePaperAccount(account: PaperAccountState): void {
  try {
    localStorage.setItem(PAPER_ACCOUNT_STORAGE_KEY, JSON.stringify(account));
  } catch {
    // Ignore storage quota issues
  }
}
