export type TrackOutcome = 'pending' | 'hit' | 'miss' | 'neutral';
export type TrackAccessLevel = 'taste' | 'standard' | 'full';

export interface TrackCallRecord {
  id: string;
  symbol: string;
  timeframe: string;
  analyzedAt: string;
  dataAsOf: string;
  entryClose: number;
  bias: 'bullish' | 'bearish' | 'neutral';
  confidence: 'low' | 'medium' | 'high';
  provider: string;
  latestScoredPrice?: number;
  returnPctSince?: number;
  alignedReturnPct?: number;
  scoredAt?: string;
  outcome: TrackOutcome;
}

export interface TrackBreakdownRow {
  key: string;
  total: number;
  scoredDirectional: number;
  hits: number;
  misses: number;
  neutral: number;
  pending: number;
  hitRatePct: number | null;
  avgAlignedReturnPct: number | null;
}

export interface TrackBreakdowns {
  bySymbol: TrackBreakdownRow[];
  byTimeframe: TrackBreakdownRow[];
  byConfidence: TrackBreakdownRow[];
  byBias: TrackBreakdownRow[];
}

export interface TrackRecordSummary {
  totalLogged: number;
  scoredDirectional: number;
  hits: number;
  misses: number;
  neutral: number;
  pending: number;
  hitRatePct: number | null;
  avgAlignedReturnPct: number | null;
  currentStreak: { type: 'hit' | 'miss' | 'none'; count: number };
  minMovePct: number;
  recent: TrackCallRecord[];
  breakdowns?: TrackBreakdowns;
  accessLevel?: TrackAccessLevel;
  canRescore?: boolean;
  canExport?: boolean;
  tier?: string;
}

const LOCAL_TRACK_CALLS_KEY = 'brivs_analysis_calls_v1';

export function scoreSingleCall(
  rec: TrackCallRecord,
  currentPrice: number,
  minMovePct = 0.5,
  nowIso = new Date().toISOString()
): TrackCallRecord {
  if (!Number.isFinite(currentPrice) || currentPrice <= 0 || rec.entryClose <= 0) {
    return rec;
  }
  const pct = ((currentPrice - rec.entryClose) / rec.entryClose) * 100;
  const aligned = rec.bias === 'bearish' ? -pct : rec.bias === 'bullish' ? pct : 0;
  let outcome: TrackOutcome = 'pending';
  if (rec.bias === 'neutral') {
    outcome = 'neutral';
  } else if (Math.abs(pct) < minMovePct) {
    outcome = 'pending';
  } else if (rec.bias === 'bullish') {
    outcome = pct > 0 ? 'hit' : 'miss';
  } else if (rec.bias === 'bearish') {
    outcome = pct < 0 ? 'hit' : 'miss';
  }
  return {
    ...rec,
    latestScoredPrice: Number(currentPrice.toFixed(6)),
    returnPctSince: Number(pct.toFixed(2)),
    alignedReturnPct: rec.bias === 'neutral' ? 0 : Number(aligned.toFixed(2)),
    scoredAt: nowIso,
    outcome,
  };
}

export function scoreCallsWithQuotes(
  calls: TrackCallRecord[],
  quotesBySymbol: Record<string, number>,
  minMovePct = 0.5
): TrackCallRecord[] {
  const normalized: Record<string, number> = {};
  for (const [k, v] of Object.entries(quotesBySymbol)) {
    if (Number.isFinite(v) && v > 0) {
      normalized[k.trim().toUpperCase()] = v;
    }
  }
  return calls.map((call) => {
    const price = normalized[call.symbol.trim().toUpperCase()];
    return price ? scoreSingleCall(call, price, minMovePct) : call;
  });
}

function buildBreakdown(
  list: TrackCallRecord[],
  keyFn: (r: TrackCallRecord) => string
): TrackBreakdownRow[] {
  const groups = new Map<string, TrackCallRecord[]>();
  for (const rec of list) {
    const k = keyFn(rec);
    const bucket = groups.get(k) ?? [];
    bucket.push(rec);
    groups.set(k, bucket);
  }
  const rows: TrackBreakdownRow[] = [];
  for (const [key, items] of groups.entries()) {
    const hits = items.filter((r) => r.outcome === 'hit').length;
    const misses = items.filter((r) => r.outcome === 'miss').length;
    const neutral = items.filter((r) => r.outcome === 'neutral').length;
    const pending = items.filter((r) => r.outcome === 'pending').length;
    const scoredDirectional = hits + misses;
    const alignedVals = items
      .filter((r) => (r.outcome === 'hit' || r.outcome === 'miss') && typeof r.alignedReturnPct === 'number')
      .map((r) => r.alignedReturnPct as number);
    const avgAlignedReturnPct =
      alignedVals.length > 0
        ? Math.round((alignedVals.reduce((sum, n) => sum + n, 0) / alignedVals.length) * 100) / 100
        : null;
    rows.push({
      key,
      total: items.length,
      scoredDirectional,
      hits,
      misses,
      neutral,
      pending,
      hitRatePct: scoredDirectional > 0 ? Math.round((hits / scoredDirectional) * 1000) / 10 : null,
      avgAlignedReturnPct,
    });
  }
  return rows.sort((a, b) => b.total - a.total || (b.hitRatePct ?? -1) - (a.hitRatePct ?? -1));
}

export function computeClientTrackSummary(
  calls: TrackCallRecord[],
  options?: {
    symbol?: string;
    timeframe?: string;
    outcome?: TrackOutcome | 'all';
    includeBreakdowns?: boolean;
    limit?: number;
    minMovePct?: number;
  }
): TrackRecordSummary {
  const sym = options?.symbol?.trim().toUpperCase();
  const tf = options?.timeframe?.trim().toUpperCase();
  const outcomeFilter = options?.outcome && options.outcome !== 'all' ? options.outcome : null;

  let base = [...calls].sort((a, b) => (b.analyzedAt || '').localeCompare(a.analyzedAt || ''));
  if (sym) base = base.filter((r) => r.symbol.toUpperCase() === sym);
  if (tf && tf !== 'ALL') base = base.filter((r) => r.timeframe.toUpperCase() === tf);

  const hits = base.filter((r) => r.outcome === 'hit').length;
  const misses = base.filter((r) => r.outcome === 'miss').length;
  const neutral = base.filter((r) => r.outcome === 'neutral').length;
  const pending = base.filter((r) => r.outcome === 'pending').length;
  const scoredDirectional = hits + misses;

  const alignedVals = base
    .filter((r) => (r.outcome === 'hit' || r.outcome === 'miss') && typeof r.alignedReturnPct === 'number')
    .map((r) => r.alignedReturnPct as number);
  const avgAlignedReturnPct =
    alignedVals.length > 0
      ? Math.round((alignedVals.reduce((s, n) => s + n, 0) / alignedVals.length) * 100) / 100
      : null;

  let currentStreak: { type: 'hit' | 'miss' | 'none'; count: number } = { type: 'none', count: 0 };
  for (const rec of base) {
    if (rec.outcome !== 'hit' && rec.outcome !== 'miss') continue;
    if (currentStreak.type === 'none') {
      currentStreak = { type: rec.outcome, count: 1 };
    } else if (currentStreak.type === rec.outcome) {
      currentStreak.count += 1;
    } else {
      break;
    }
  }

  const filtered = outcomeFilter ? base.filter((r) => r.outcome === outcomeFilter) : base;
  const limit = options?.limit ?? 250;

  return {
    totalLogged: base.length,
    scoredDirectional,
    hits,
    misses,
    neutral,
    pending,
    hitRatePct: scoredDirectional > 0 ? Math.round((hits / scoredDirectional) * 1000) / 10 : null,
    avgAlignedReturnPct,
    currentStreak,
    minMovePct: options?.minMovePct ?? 0.5,
    recent: filtered.slice(0, limit),
    ...(options?.includeBreakdowns
      ? {
          breakdowns: {
            bySymbol: buildBreakdown(base, (r) => r.symbol),
            byTimeframe: buildBreakdown(base, (r) => r.timeframe),
            byConfidence: buildBreakdown(base, (r) => r.confidence),
            byBias: buildBreakdown(base, (r) => r.bias),
          },
        }
      : {}),
  };
}

function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportTrackRecordCsv(calls: TrackCallRecord[]): string {
  const headers = [
    'ID',
    'Symbol',
    'Timeframe',
    'Analyzed At',
    'Data As Of',
    'Bias',
    'Confidence',
    'Entry Close',
    'Latest Price',
    'Move %',
    'Aligned Move %',
    'Outcome',
    'Provider',
  ];
  const rows = calls.map((c) =>
    [
      c.id,
      c.symbol,
      c.timeframe,
      c.analyzedAt,
      c.dataAsOf,
      c.bias,
      c.confidence,
      c.entryClose,
      c.latestScoredPrice ?? '',
      c.returnPctSince ?? '',
      c.alignedReturnPct ?? '',
      c.outcome,
      c.provider,
    ]
      .map(escapeCsvCell)
      .join(',')
  );
  return [headers.join(','), ...rows].join('\n');
}

export function loadLocalTrackCalls(): TrackCallRecord[] {
  try {
    const raw = localStorage.getItem(LOCAL_TRACK_CALLS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (r): r is TrackCallRecord =>
        Boolean(r && typeof r.id === 'string' && typeof r.symbol === 'string' && typeof r.entryClose === 'number')
    );
  } catch {
    return [];
  }
}

export function saveLocalTrackCalls(calls: TrackCallRecord[]): void {
  try {
    localStorage.setItem(LOCAL_TRACK_CALLS_KEY, JSON.stringify(calls.slice(0, 200)));
  } catch {
    // Ignore storage quota errors
  }
}
