export type TrackOutcome = 'pending' | 'hit' | 'miss' | 'neutral';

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
  outcome: TrackOutcome;
}

export interface TrackRecordSummary {
  totalLogged: number;
  scoredDirectional: number;
  hits: number;
  misses: number;
  neutral: number;
  pending: number;
  hitRatePct: number | null;
  recent: AnalysisLogRecord[];
}

export class AnalysisTrackRecord {
  private readonly records: AnalysisLogRecord[] = [];
  private readonly maxRecords: number;

  constructor(maxRecords = 250) {
    this.maxRecords = maxRecords;
  }

  log(entry: Omit<AnalysisLogRecord, 'id' | 'outcome'>): AnalysisLogRecord {
    const rec: AnalysisLogRecord = {
      ...entry,
      id: `ar_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      outcome: entry.bias === 'neutral' ? 'neutral' : 'pending',
    };
    this.records.unshift(rec);
    if (this.records.length > this.maxRecords) {
      this.records.pop();
    }
    return rec;
  }

  scoreAgainstPrice(symbol: string, currentPrice: number, minMovePct = 0.5): number {
    const sym = symbol.trim().toUpperCase();
    if (!Number.isFinite(currentPrice) || currentPrice <= 0) return 0;
    let updated = 0;

    for (const rec of this.records) {
      if (rec.symbol !== sym || rec.entryClose <= 0) continue;
      const pct = ((currentPrice - rec.entryClose) / rec.entryClose) * 100;
      rec.latestScoredPrice = Number(currentPrice.toFixed(4));
      rec.returnPctSince = Number(pct.toFixed(2));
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
    return updated;
  }

  summary(symbolFilter?: string): TrackRecordSummary {
    const sym = symbolFilter?.trim().toUpperCase();
    const list = sym ? this.records.filter((r) => r.symbol === sym) : this.records;
    const hits = list.filter((r) => r.outcome === 'hit').length;
    const misses = list.filter((r) => r.outcome === 'miss').length;
    const neutral = list.filter((r) => r.outcome === 'neutral').length;
    const pending = list.filter((r) => r.outcome === 'pending').length;
    const scoredDirectional = hits + misses;

    return {
      totalLogged: list.length,
      scoredDirectional,
      hits,
      misses,
      neutral,
      pending,
      hitRatePct: scoredDirectional > 0 ? Math.round((hits / scoredDirectional) * 1000) / 10 : null,
      recent: list.slice(0, 15),
    };
  }
}
