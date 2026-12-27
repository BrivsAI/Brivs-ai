import fs from 'fs';
import path from 'path';

export type TrackOutcome = 'pending' | 'hit' | 'miss' | 'neutral';
export type TrackAccessLevel = 'taste' | 'standard' | 'full';

export interface AnalysisLogRecord {
  id: string;
  symbol: string;
  timeframe: string;
  analyzedAt: string;
  dataAsOf: string;
  entryClose: number;
  bias: 'bullish' | 'bearish' | 'neutral';
  confidence: 'low' | 'medium' | 'high';
  provider: string;
  keyLevels: Array<{ type: string; price: number }>;
  latestScoredPrice?: number;
  returnPctSince?: number;
  alignedReturnPct?: number;
  scoredAt?: string;
  outcome: TrackOutcome;
  ownerUid?: string;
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
  recent: AnalysisLogRecord[];
  breakdowns?: TrackBreakdowns;
}

export interface TrackRecordFilter {
  symbol?: string;
  timeframe?: string;
  outcome?: TrackOutcome | 'all';
  limit?: number;
  includeBreakdowns?: boolean;
}

function buildBreakdown(
  list: AnalysisLogRecord[],
  keyFn: (rec: AnalysisLogRecord) => string
): TrackBreakdownRow[] {
  const map = new Map<string, AnalysisLogRecord[]>();
  for (const rec of list) {
    const key = keyFn(rec);
    const bucket = map.get(key) ?? [];
    bucket.push(rec);
    map.set(key, bucket);
  }
  const rows: TrackBreakdownRow[] = [];
  for (const [key, items] of map.entries()) {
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
        ? Math.round((alignedVals.reduce((s, n) => s + n, 0) / alignedVals.length) * 100) / 100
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

function sanitizePublicRecord(rec: AnalysisLogRecord): AnalysisLogRecord {
  const { ownerUid: _ignored, ...rest } = rec;
  return rest;
}

export class AnalysisTrackRecord {
  private readonly records: AnalysisLogRecord[] = [];
  private readonly maxRecords: number;
  private readonly minMovePct: number;
  private readonly snapshotPath: string | null;
  private saveTimer: NodeJS.Timeout | null = null;

  constructor(maxRecords = 250, options?: { minMovePct?: number; snapshotPath?: string | null }) {
    this.maxRecords = maxRecords;
    this.minMovePct = options?.minMovePct ?? 0.5;
    this.snapshotPath = options?.snapshotPath ?? null;
    if (this.snapshotPath) {
      this.loadFromSnapshot();
    }
  }

  private loadFromSnapshot(): void {
    if (!this.snapshotPath) return;
    try {
      if (!fs.existsSync(this.snapshotPath)) return;
      const raw = fs.readFileSync(this.snapshotPath, 'utf8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        this.hydrate(parsed as AnalysisLogRecord[]);
      }
    } catch {
      // Ignore corrupt or unreadable snapshot files on ephemeral hosts
    }
  }

  private scheduleSave(): void {
    if (!this.snapshotPath || this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.flushSnapshot();
    }, 1500);
    this.saveTimer.unref?.();
  }

  flushSnapshot(): void {
    if (!this.snapshotPath) return;
    try {
      fs.mkdirSync(path.dirname(this.snapshotPath), { recursive: true });
      fs.writeFileSync(this.snapshotPath, JSON.stringify(this.records.slice(0, this.maxRecords)), 'utf8');
    } catch {
      // Safe no-op when filesystem is read-only
    }
  }

  hydrate(entries: AnalysisLogRecord[]): void {
    this.records.length = 0;
    for (const entry of entries) {
      if (
        entry &&
        typeof entry.id === 'string' &&
        typeof entry.symbol === 'string' &&
        typeof entry.entryClose === 'number' &&
        entry.entryClose > 0
      ) {
        this.records.push({
          ...entry,
          symbol: entry.symbol.trim().toUpperCase(),
          timeframe: String(entry.timeframe || '1D').trim(),
        });
      }
      if (this.records.length >= this.maxRecords) break;
    }
  }

  toJSON(): AnalysisLogRecord[] {
    return this.records.map((r) => ({ ...r }));
  }

  getTrackedSymbols(max = 12): string[] {
    const seen = new Set<string>();
    const symbols: string[] = [];
    for (const rec of this.records) {
      const sym = rec.symbol.trim().toUpperCase();
      if (!sym || seen.has(sym)) continue;
      seen.add(sym);
      symbols.push(sym);
      if (symbols.length >= max) break;
    }
    return symbols;
  }

  log(entry: Omit<AnalysisLogRecord, 'id' | 'outcome'>): AnalysisLogRecord {
    const rec: AnalysisLogRecord = {
      ...entry,
      symbol: entry.symbol.trim().toUpperCase(),
      timeframe: String(entry.timeframe || '1D').trim(),
      id: `ar_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      outcome: entry.bias === 'neutral' ? 'neutral' : 'pending',
    };
    this.records.unshift(rec);
    if (this.records.length > this.maxRecords) {
      this.records.pop();
    }
    this.scheduleSave();
    return sanitizePublicRecord(rec);
  }

  scoreAgainstPrice(symbol: string, currentPrice: number, minMovePct = this.minMovePct): number {
    const sym = symbol.trim().toUpperCase();
    if (!Number.isFinite(currentPrice) || currentPrice <= 0) return 0;
    const nowIso = new Date().toISOString();
    let updated = 0;

    for (const rec of this.records) {
      if (rec.symbol !== sym || rec.entryClose <= 0) continue;
      const pct = ((currentPrice - rec.entryClose) / rec.entryClose) * 100;
      const aligned = rec.bias === 'bearish' ? -pct : rec.bias === 'bullish' ? pct : 0;
      rec.latestScoredPrice = Number(currentPrice.toFixed(6));
      rec.returnPctSince = Number(pct.toFixed(2));
      rec.alignedReturnPct = rec.bias === 'neutral' ? 0 : Number(aligned.toFixed(2));
      rec.scoredAt = nowIso;

      if (rec.bias === 'neutral') {
        rec.outcome = 'neutral';
      } else if (Math.abs(pct) < minMovePct) {
        rec.outcome = 'pending';
      } else if (rec.bias === 'bullish') {
        rec.outcome = pct > 0 ? 'hit' : 'miss';
        updated += 1;
      } else if (rec.bias === 'bearish') {
        rec.outcome = pct < 0 ? 'hit' : 'miss';
        updated += 1;
      }
    }
    if (updated > 0 || this.records.some((r) => r.symbol === sym)) {
      this.scheduleSave();
    }
    return updated;
  }

  summary(symbolFilterOrOpts?: string | TrackRecordFilter): TrackRecordSummary {
    const opts: TrackRecordFilter =
      typeof symbolFilterOrOpts === 'string'
        ? { symbol: symbolFilterOrOpts }
        : symbolFilterOrOpts ?? {};

    const sym = opts.symbol?.trim().toUpperCase();
    const tf = opts.timeframe?.trim().toUpperCase();
    const outcomeFilter = opts.outcome && opts.outcome !== 'all' ? opts.outcome : null;

    let baseList = this.records;
    if (sym) {
      baseList = baseList.filter((r) => r.symbol === sym);
    }
    if (tf && tf !== 'ALL') {
      baseList = baseList.filter((r) => r.timeframe.toUpperCase() === tf);
    }

    const hits = baseList.filter((r) => r.outcome === 'hit').length;
    const misses = baseList.filter((r) => r.outcome === 'miss').length;
    const neutral = baseList.filter((r) => r.outcome === 'neutral').length;
    const pending = baseList.filter((r) => r.outcome === 'pending').length;
    const scoredDirectional = hits + misses;

    const alignedVals = baseList
      .filter((r) => (r.outcome === 'hit' || r.outcome === 'miss') && typeof r.alignedReturnPct === 'number')
      .map((r) => r.alignedReturnPct as number);
    const avgAlignedReturnPct =
      alignedVals.length > 0
        ? Math.round((alignedVals.reduce((s, n) => s + n, 0) / alignedVals.length) * 100) / 100
        : null;

    let currentStreak: { type: 'hit' | 'miss' | 'none'; count: number } = { type: 'none', count: 0 };
    for (const rec of baseList) {
      if (rec.outcome !== 'hit' && rec.outcome !== 'miss') continue;
      if (currentStreak.type === 'none') {
        currentStreak = { type: rec.outcome, count: 1 };
      } else if (currentStreak.type === rec.outcome) {
        currentStreak.count += 1;
      } else {
        break;
      }
    }

    const filteredRows = outcomeFilter
      ? baseList.filter((r) => r.outcome === outcomeFilter)
      : baseList;
    const limit = typeof opts.limit === 'number' && opts.limit > 0 ? Math.min(opts.limit, this.maxRecords) : 15;

    const result: TrackRecordSummary = {
      totalLogged: baseList.length,
      scoredDirectional,
      hits,
      misses,
      neutral,
      pending,
      hitRatePct: scoredDirectional > 0 ? Math.round((hits / scoredDirectional) * 1000) / 10 : null,
      avgAlignedReturnPct,
      currentStreak,
      minMovePct: this.minMovePct,
      recent: filteredRows.slice(0, limit).map(sanitizePublicRecord),
    };

    if (opts.includeBreakdowns) {
      result.breakdowns = {
        bySymbol: buildBreakdown(baseList, (r) => r.symbol),
        byTimeframe: buildBreakdown(baseList, (r) => r.timeframe),
        byConfidence: buildBreakdown(baseList, (r) => r.confidence),
        byBias: buildBreakdown(baseList, (r) => r.bias),
      };
    }

    return result;
  }
}

export function resolveTrackRecordAccess(tier: string): {
  accessLevel: TrackAccessLevel;
  rowLimit: number;
  includeBreakdowns: boolean;
  canRescore: boolean;
  canExport: boolean;
} {
  if (tier === 'Admin' || tier === 'Pro' || tier === 'Ultimate') {
    return {
      accessLevel: 'full',
      rowLimit: 250,
      includeBreakdowns: true,
      canRescore: true,
      canExport: true,
    };
  }
  if (tier === 'Standard' || tier === 'Starter') {
    return {
      accessLevel: 'standard',
      rowLimit: 15,
      includeBreakdowns: false,
      canRescore: false,
      canExport: false,
    };
  }
  return {
    accessLevel: 'taste',
    rowLimit: 3,
    includeBreakdowns: false,
    canRescore: false,
    canExport: false,
  };
}
