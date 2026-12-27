export interface AnalysisSnapshot {
  symbol: string;
  timeframe: string;
  bias: 'bullish' | 'bearish' | 'neutral';
  confidence: 'low' | 'medium' | 'high';
  price: number;
  levels: number[];
  timestamp: string;
}

export interface AnalysisDiffResult {
  hasPrevious: boolean;
  previousTimestamp?: string;
  priceDeltaPct: number | null;
  biasChanged: boolean;
  previousBias?: 'bullish' | 'bearish' | 'neutral';
  confidenceChanged: boolean;
  previousConfidence?: 'low' | 'medium' | 'high';
  newLevels: number[];
  removedLevels: number[];
  summaryLines: string[];
}

export const ANALYSIS_SNAPSHOTS_KEY = 'brivs_analysis_snapshots_v1';

export function compareAnalysisSnapshots(
  prev: AnalysisSnapshot | null | undefined,
  next: AnalysisSnapshot
): AnalysisDiffResult {
  if (!prev) {
    return {
      hasPrevious: false,
      priceDeltaPct: null,
      biasChanged: false,
      confidenceChanged: false,
      newLevels: [],
      removedLevels: [],
      summaryLines: [],
    };
  }

  const priceDeltaPct =
    prev.price > 0 && next.price > 0 ? ((next.price - prev.price) / prev.price) * 100 : null;
  const biasChanged = prev.bias !== next.bias;
  const confidenceChanged = prev.confidence !== next.confidence;

  const approxMatch = (list: number[], target: number) =>
    list.some((v) => Math.abs(v - target) / Math.max(1, target) < 0.004);

  const newLevels = next.levels.filter((lvl) => !approxMatch(prev.levels, lvl));
  const removedLevels = prev.levels.filter((lvl) => !approxMatch(next.levels, lvl));

  const summaryLines: string[] = [];
  if (biasChanged) {
    summaryLines.push(`Bias shifted ${prev.bias} → ${next.bias}`);
  } else {
    summaryLines.push(`Bias held ${next.bias}`);
  }
  if (priceDeltaPct !== null) {
    const sign = priceDeltaPct >= 0 ? '+' : '';
    summaryLines.push(`Price ${sign}${priceDeltaPct.toFixed(2)}%`);
  }
  if (confidenceChanged) {
    summaryLines.push(`Confidence ${prev.confidence} → ${next.confidence}`);
  }
  if (newLevels.length > 0) {
    summaryLines.push(`${newLevels.length} new level${newLevels.length === 1 ? '' : 's'} flagged`);
  }

  return {
    hasPrevious: true,
    previousTimestamp: prev.timestamp,
    priceDeltaPct,
    biasChanged,
    previousBias: prev.bias,
    confidenceChanged,
    previousConfidence: prev.confidence,
    newLevels,
    removedLevels,
    summaryLines,
  };
}

export function loadAnalysisSnapshots(): Record<string, AnalysisSnapshot> {
  try {
    const raw = localStorage.getItem(ANALYSIS_SNAPSHOTS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveAnalysisSnapshot(snapshot: AnalysisSnapshot): void {
  try {
    const all = loadAnalysisSnapshots();
    const key = snapshot.symbol.toUpperCase();
    all[key] = snapshot;
    localStorage.setItem(ANALYSIS_SNAPSHOTS_KEY, JSON.stringify(all));
  } catch {
    // Ignore storage quota issues
  }
}
