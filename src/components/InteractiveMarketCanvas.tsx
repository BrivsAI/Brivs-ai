import React, { useCallback, useEffect, useRef } from 'react';
import {
  clampViewport,
  formatAssetPrice,
  formatChartPrice,
  formatCompactVolume,
  indexToX,
  priceToY,
  xToIndex,
  yToPrice,
  type ChartDrawing,
  type ChartStyle,
  type ChartViewport,
  type ComputedChartSeries,
  type DrawingTool,
  type IndicatorSettings,
  type TrendlinePoint,
} from '../utils/chartMath';
import type { MarketCandle } from '../utils/tradingEngine';

interface InteractiveMarketCanvasProps {
  series: ComputedChartSeries;
  chartStyle: ChartStyle;
  settings: IndicatorSettings;
  viewport: ChartViewport;
  onViewportChange: (next: ChartViewport) => void;
  drawingTool: DrawingTool;
  drawings: ChartDrawing[];
  onAddDrawing: (drawing: ChartDrawing) => void;
  onCancelDrawing?: () => void;
  onHoverBar: (info: { bar: MarketCandle; index: number } | null) => void;
  isDark: boolean;
  timeframeId: string;
  symbol?: string;
  currency?: string;
}

function formatAxisDate(dateStr: string, timeframeId: string): string {
  if (!dateStr) return '';
  if (timeframeId === '5m' || timeframeId === '15m') {
    return dateStr.length >= 16 ? dateStr.slice(11, 16) : dateStr;
  }
  if (timeframeId === '1H') {
    return dateStr.length >= 16 ? `${dateStr.slice(5, 10)} ${dateStr.slice(11, 16)}` : dateStr;
  }
  if (timeframeId === '1M') {
    return dateStr.slice(0, 7);
  }
  return dateStr.slice(5, 10);
}

function resolvePointIndex(point: TrendlinePoint, candles: MarketCandle[]): number {
  const exact = candles.findIndex((c) => c.date === point.date);
  if (exact >= 0) return exact;
  if (typeof point.fallbackIndex === 'number' && point.fallbackIndex >= 0 && point.fallbackIndex < candles.length) {
    return point.fallbackIndex;
  }
  // Find nearest date lexicographically if ISO-like
  for (let i = 0; i < candles.length; i++) {
    if (candles[i].date >= point.date) return i;
  }
  return Math.max(0, candles.length - 1);
}

export function InteractiveMarketCanvas({
  series,
  chartStyle,
  settings,
  viewport,
  onViewportChange,
  drawingTool,
  drawings,
  onAddDrawing,
  onCancelDrawing,
  onHoverBar,
  isDark,
  timeframeId,
  symbol,
  currency,
}: InteractiveMarketCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sizeRef = useRef<{ width: number; height: number }>({ width: 0, height: 0 });
  const hoverRef = useRef<{ x: number; y: number } | null>(null);
  const dragRef = useRef<{
    active: boolean;
    startX: number;
    startViewport: ChartViewport;
  }>({ active: false, startX: 0, startViewport: viewport });
  const pinchRef = useRef<{ active: boolean; startDist: number; startViewport: ChartViewport }>({
    active: false,
    startDist: 0,
    startViewport: viewport,
  });
  const pendingTrendRef = useRef<TrendlinePoint | null>(null);
  const rafRef = useRef<number | null>(null);

  const getLayout = useCallback(
    (width: number, height: number) => {
      const rightAxisW = width < 520 ? 60 : 74;
      const bottomAxisH = 26;
      const leftPad = 10;
      const topPad = 12;
      const usableH = Math.max(120, height - topPad - bottomAxisH);
      const paneGap = 8;

      const showRsi = settings.showRsi;
      const showMacd = settings.showMacd;
      const subPaneCount = (showRsi ? 1 : 0) + (showMacd ? 1 : 0);
      const subPaneRatio = subPaneCount === 2 ? 0.19 : subPaneCount === 1 ? 0.24 : 0;
      const totalSubH = subPaneCount * Math.max(58, Math.round(usableH * subPaneRatio));
      const gapsTotal = subPaneCount * paneGap;
      const priceH = Math.max(120, usableH - totalSubH - gapsTotal);

      const priceTop = topPad;
      const rsiTop = showRsi ? priceTop + priceH + paneGap : -1;
      const rsiH = showRsi ? Math.max(58, Math.round(usableH * subPaneRatio)) : 0;
      const macdTop = showMacd
        ? (showRsi ? rsiTop + rsiH : priceTop + priceH) + paneGap
        : -1;
      const macdH = showMacd ? Math.max(58, height - bottomAxisH - macdTop) : 0;

      return {
        leftX: leftPad,
        plotW: Math.max(80, width - leftPad - rightAxisW),
        rightAxisW,
        bottomAxisY: height - bottomAxisH,
        bottomAxisH,
        priceTop,
        priceH,
        rsiTop,
        rsiH,
        macdTop,
        macdH,
      };
    },
    [settings.showRsi, settings.showMacd]
  );

  const getPriceBounds = useCallback(() => {
    const { candles } = series;
    const start = Math.max(0, viewport.startIndex);
    const end = Math.min(candles.length, start + Math.max(1, viewport.visibleCount));
    let minP = Infinity;
    let maxP = -Infinity;

    for (let i = start; i < end; i++) {
      const c = candles[i];
      if (!c) continue;
      if (c.low < minP) minP = c.low;
      if (c.high > maxP) maxP = c.high;
      if (settings.showBollinger) {
        const u = series.bbUpper[i];
        const l = series.bbLower[i];
        if (u !== null && u > maxP) maxP = u;
        if (l !== null && l < minP) minP = l;
      }
      if (settings.showSma1 && series.sma1[i] !== null) {
        minP = Math.min(minP, series.sma1[i]!);
        maxP = Math.max(maxP, series.sma1[i]!);
      }
      if (settings.showSma2 && series.sma2[i] !== null) {
        minP = Math.min(minP, series.sma2[i]!);
        maxP = Math.max(maxP, series.sma2[i]!);
      }
      if (settings.showEma1 && series.ema1[i] !== null) {
        minP = Math.min(minP, series.ema1[i]!);
        maxP = Math.max(maxP, series.ema1[i]!);
      }
      if (settings.showEma2 && series.ema2[i] !== null) {
        minP = Math.min(minP, series.ema2[i]!);
        maxP = Math.max(maxP, series.ema2[i]!);
      }
    }

    if (!Number.isFinite(minP) || !Number.isFinite(maxP)) {
      return { minP: 0, maxP: 100 };
    }
    const span = Math.max(minP * 0.005, maxP - minP);
    const pad = span * 0.09;
    return { minP: minP - pad, maxP: maxP + pad };
  }, [series, viewport, settings]);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    const { width, height } = sizeRef.current;
    if (!canvas || width <= 0 || height <= 0) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Palette tokens matching BRIVS dual-theme
    const bg = isDark ? '#020617' : '#ffffff';
    const grid = isDark ? 'rgba(148, 163, 184, 0.12)' : 'rgba(15, 23, 42, 0.07)';
    const divider = isDark ? 'rgba(148, 163, 184, 0.22)' : 'rgba(15, 23, 42, 0.14)';
    const axisText = isDark ? '#94a3b8' : '#64748b';
    const bull = '#16a34a';
    const bear = '#dc2626';
    const accentBlue = isDark ? '#60a5fa' : '#2563eb';
    const sma1Color = '#f59e0b';
    const sma2Color = isDark ? '#38bdf8' : '#0284c7';
    const ema1Color = '#a855f7';
    const ema2Color = '#ec4899';
    const bbColor = isDark ? 'rgba(96, 165, 250, 0.45)' : 'rgba(37, 99, 235, 0.35)';
    const bbFill = isDark ? 'rgba(59, 130, 246, 0.07)' : 'rgba(37, 99, 235, 0.05)';
    const crosshairColor = isDark ? 'rgba(203, 213, 225, 0.55)' : 'rgba(30, 41, 59, 0.45)';
    const badgeBg = isDark ? '#1e293b' : '#0f172a';
    const badgeText = '#f8fafc';

    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);

    const { candles } = series;
    if (candles.length === 0) {
      ctx.fillStyle = axisText;
      ctx.font = '500 13px "DM Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Select a symbol or load data to display the chart.', width / 2, height / 2);
      return;
    }

    const layout = getLayout(width, height);
    const { minP, maxP } = getPriceBounds();
    const start = Math.max(0, viewport.startIndex);
    const visibleCount = Math.max(1, Math.min(candles.length - start, viewport.visibleCount));
    const end = start + visibleCount;
    const stepX = layout.plotW / visibleCount;
    const candleW = Math.max(2, Math.min(18, stepX * 0.68));

    // Precompute occupied Y-positions for horizontal drawings & live last price badge
    const occupiedPriceYs: number[] = [];
    for (const d of drawings) {
      if (d.type === 'hline') {
        occupiedPriceYs.push(priceToY(d.price, minP, maxP, layout.priceTop, layout.priceH));
      }
    }
    const lastCandleForAxis = candles[candles.length - 1];
    if (lastCandleForAxis) {
      occupiedPriceYs.push(
        priceToY(lastCandleForAxis.close, minP, maxP, layout.priceTop, layout.priceH)
      );
    }

    // Horizontal grid & right price axis ticks
    ctx.font = '500 11px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const priceTicks = 5;
    for (let t = 0; t <= priceTicks; t++) {
      const priceVal = maxP - ((maxP - minP) * t) / priceTicks;
      const y = layout.priceTop + (layout.priceH * t) / priceTicks;
      ctx.strokeStyle = grid;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(layout.leftX, Math.round(y) + 0.5);
      ctx.lineTo(layout.leftX + layout.plotW, Math.round(y) + 0.5);
      ctx.stroke();

      const collides = occupiedPriceYs.some((oy) => Math.abs(oy - y) < 14);
      if (!collides) {
        ctx.fillStyle = axisText;
        ctx.fillText(formatChartPrice(priceVal, symbol), layout.leftX + layout.plotW + 8, y);
      }
    }

    // Vertical time grid + bottom axis ticks (clamped & collision-free)
    const isIntraday = timeframeId === '5m' || timeframeId === '15m' || timeframeId === '1h';
    const minTickPx = isIntraday ? 148 : 110;
    const targetTimeTicks = Math.max(3, Math.min(8, Math.floor(layout.plotW / minTickPx)));
    const tickStride = Math.max(1, Math.floor(visibleCount / targetTimeTicks));
    ctx.textBaseline = 'top';
    let lastTickRightX = -Infinity;
    for (let i = 0; i < visibleCount; i += tickStride) {
      const x = indexToX(i, visibleCount, layout.leftX, layout.plotW);
      ctx.strokeStyle = grid;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(Math.round(x) + 0.5, layout.priceTop);
      ctx.lineTo(Math.round(x) + 0.5, layout.bottomAxisY);
      ctx.stroke();

      const candle = candles[start + i];
      if (candle) {
        const label = formatAxisDate(candle.date, timeframeId);
        const tw = ctx.measureText(label).width;
        let align: CanvasTextAlign = 'center';
        let drawX = x;
        let leftEdge = x - tw / 2;
        if (x - layout.leftX < tw / 2 + 4) {
          align = 'left';
          drawX = layout.leftX + 2;
          leftEdge = drawX;
        } else if (layout.leftX + layout.plotW - x < tw / 2 + 4) {
          align = 'right';
          drawX = layout.leftX + layout.plotW - 2;
          leftEdge = drawX - tw;
        }
        if (leftEdge > lastTickRightX + 10) {
          ctx.fillStyle = axisText;
          ctx.textAlign = align;
          ctx.fillText(label, drawX, layout.bottomAxisY + 7);
          lastTickRightX = leftEdge + tw;
        }
      }
    }

    // Volume histogram at bottom 22% of price pane
    if (settings.showVolume) {
      let maxVol = 0;
      for (let i = start; i < end; i++) {
        if (candles[i].volume > maxVol) maxVol = candles[i].volume;
      }
      if (maxVol > 0) {
        const volMaxH = layout.priceH * 0.22;
        const volBaseY = layout.priceTop + layout.priceH;
        for (let i = 0; i < visibleCount; i++) {
          const c = candles[start + i];
          const x = indexToX(i, visibleCount, layout.leftX, layout.plotW);
          const barH = Math.max(1, (c.volume / maxVol) * volMaxH);
          const isUp = c.close >= c.open;
          ctx.fillStyle = isUp
            ? isDark
              ? 'rgba(22, 163, 74, 0.28)'
              : 'rgba(22, 163, 74, 0.22)'
            : isDark
            ? 'rgba(220, 38, 38, 0.28)'
            : 'rgba(220, 38, 38, 0.22)';
          ctx.fillRect(x - candleW / 2, volBaseY - barH, candleW, barH);
        }
      }
    }

    // Clip price pane overlays & candles
    ctx.save();
    ctx.beginPath();
    ctx.rect(layout.leftX, layout.priceTop, layout.plotW, layout.priceH);
    ctx.clip();

    // Bollinger Bands area
    if (settings.showBollinger) {
      const upperPts: Array<[number, number]> = [];
      const lowerPts: Array<[number, number]> = [];
      for (let i = 0; i < visibleCount; i++) {
        const u = series.bbUpper[start + i];
        const l = series.bbLower[start + i];
        if (u !== null && l !== null) {
          const x = indexToX(i, visibleCount, layout.leftX, layout.plotW);
          upperPts.push([x, priceToY(u, minP, maxP, layout.priceTop, layout.priceH)]);
          lowerPts.push([x, priceToY(l, minP, maxP, layout.priceTop, layout.priceH)]);
        }
      }
      if (upperPts.length > 1) {
        ctx.fillStyle = bbFill;
        ctx.beginPath();
        upperPts.forEach(([x, y], idx) => (idx === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
        for (let idx = lowerPts.length - 1; idx >= 0; idx--) {
          ctx.lineTo(lowerPts[idx][0], lowerPts[idx][1]);
        }
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = bbColor;
        ctx.lineWidth = 1;
        ctx.beginPath();
        upperPts.forEach(([x, y], idx) => (idx === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
        ctx.stroke();
        ctx.beginPath();
        lowerPts.forEach(([x, y], idx) => (idx === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
        ctx.stroke();
      }
    }

    // Candles or Line
    if (chartStyle === 'candles') {
      for (let i = 0; i < visibleCount; i++) {
        const c = candles[start + i];
        const x = indexToX(i, visibleCount, layout.leftX, layout.plotW);
        const yHigh = priceToY(c.high, minP, maxP, layout.priceTop, layout.priceH);
        const yLow = priceToY(c.low, minP, maxP, layout.priceTop, layout.priceH);
        const yOpen = priceToY(c.open, minP, maxP, layout.priceTop, layout.priceH);
        const yClose = priceToY(c.close, minP, maxP, layout.priceTop, layout.priceH);
        const isUp = c.close >= c.open;
        const color = isUp ? bull : bear;

        ctx.strokeStyle = color;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(x, yHigh);
        ctx.lineTo(x, yLow);
        ctx.stroke();

        const bodyTop = Math.min(yOpen, yClose);
        const bodyH = Math.max(1.5, Math.abs(yClose - yOpen));
        ctx.fillStyle = color;
        ctx.fillRect(x - candleW / 2, bodyTop, candleW, bodyH);
      }
    } else {
      ctx.beginPath();
      for (let i = 0; i < visibleCount; i++) {
        const c = candles[start + i];
        const x = indexToX(i, visibleCount, layout.leftX, layout.plotW);
        const y = priceToY(c.close, minP, maxP, layout.priceTop, layout.priceH);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = accentBlue;
      ctx.lineWidth = 2;
      ctx.stroke();

      const lastX = indexToX(visibleCount - 1, visibleCount, layout.leftX, layout.plotW);
      const firstX = indexToX(0, visibleCount, layout.leftX, layout.plotW);
      const grad = ctx.createLinearGradient(0, layout.priceTop, 0, layout.priceTop + layout.priceH);
      grad.addColorStop(0, isDark ? 'rgba(96, 165, 250, 0.24)' : 'rgba(37, 99, 235, 0.16)');
      grad.addColorStop(1, 'rgba(37, 99, 235, 0)');
      ctx.lineTo(lastX, layout.priceTop + layout.priceH);
      ctx.lineTo(firstX, layout.priceTop + layout.priceH);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();
    }

    // Moving average line helper
    const drawOverlayLine = (values: (number | null)[], color: string, lineWidth = 1.4) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = lineWidth;
      ctx.beginPath();
      let started = false;
      for (let i = 0; i < visibleCount; i++) {
        const val = values[start + i];
        if (val === null || val === undefined) {
          started = false;
          continue;
        }
        const x = indexToX(i, visibleCount, layout.leftX, layout.plotW);
        const y = priceToY(val, minP, maxP, layout.priceTop, layout.priceH);
        if (!started) {
          ctx.moveTo(x, y);
          started = true;
        } else {
          ctx.lineTo(x, y);
        }
      }
      ctx.stroke();
    };

    if (settings.showSma1) drawOverlayLine(series.sma1, sma1Color, 1.5);
    if (settings.showSma2) drawOverlayLine(series.sma2, sma2Color, 1.5);
    if (settings.showEma1) drawOverlayLine(series.ema1, ema1Color, 1.3);
    if (settings.showEma2) drawOverlayLine(series.ema2, ema2Color, 1.3);

    // User drawings (Horizontal Levels & Trendlines)
    const placedHlineBadges: Array<{ x1: number; x2: number; y: number }> = [];
    for (const d of drawings) {
      if (d.type === 'hline') {
        if (d.price < minP || d.price > maxP) continue;
        const y = priceToY(d.price, minP, maxP, layout.priceTop, layout.priceH);
        const lineColor = d.color || accentBlue;
        ctx.save();
        ctx.strokeStyle = lineColor;
        ctx.lineWidth = 1.5;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.moveTo(layout.leftX, y);
        ctx.lineTo(layout.leftX + layout.plotW, y);
        ctx.stroke();
        ctx.setLineDash([]);

        if (d.label) {
          ctx.font = '600 10px "DM Sans", sans-serif';
          const tw = ctx.measureText(d.label).width;
          const badgeW = tw + 10;
          const badgeY = Math.max(layout.priceTop + 2, Math.min(layout.priceTop + layout.priceH - 17, y - 16));
          let badgeX = layout.leftX + 8;
          for (const prev of placedHlineBadges) {
            if (Math.abs(prev.y - badgeY) < 16 && badgeX < prev.x2 + 4 && badgeX + badgeW > prev.x1 - 4) {
              badgeX = prev.x2 + 6;
            }
          }
          if (badgeX + badgeW > layout.leftX + layout.plotW - 4) {
            badgeX = Math.max(layout.leftX + 8, layout.leftX + layout.plotW - badgeW - 6);
          }
          placedHlineBadges.push({ x1: badgeX, x2: badgeX + badgeW, y: badgeY });
          ctx.fillStyle = lineColor;
          ctx.fillRect(badgeX, badgeY, badgeW, 15);
          ctx.fillStyle = '#ffffff';
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillText(d.label, badgeX + 5, badgeY + 7.5);
        }
        ctx.restore();
      } else if (d.type === 'trendline') {
        const i1 = resolvePointIndex(d.p1, candles);
        const i2 = resolvePointIndex(d.p2, candles);
        const x1 = indexToX(i1 - start, visibleCount, layout.leftX, layout.plotW);
        const y1 = priceToY(d.p1.price, minP, maxP, layout.priceTop, layout.priceH);
        const x2 = indexToX(i2 - start, visibleCount, layout.leftX, layout.plotW);
        const y2 = priceToY(d.p2.price, minP, maxP, layout.priceTop, layout.priceH);
        const lineColor = d.color || '#f59e0b';
        ctx.strokeStyle = lineColor;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();

        ctx.fillStyle = lineColor;
        ctx.beginPath();
        ctx.arc(x1, y1, 3.2, 0, Math.PI * 2);
        ctx.arc(x2, y2, 3.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Active trendline preview while drawing
    if (drawingTool === 'trendline' && pendingTrendRef.current && hoverRef.current) {
      const p1 = pendingTrendRef.current;
      const i1 = resolvePointIndex(p1, candles);
      const x1 = indexToX(i1 - start, visibleCount, layout.leftX, layout.plotW);
      const y1 = priceToY(p1.price, minP, maxP, layout.priceTop, layout.priceH);
      ctx.save();
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(hoverRef.current.x, hoverRef.current.y);
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();

    // Right-axis labels for horizontal drawings
    for (const d of drawings) {
      if (d.type !== 'hline') continue;
      const y = priceToY(d.price, minP, maxP, layout.priceTop, layout.priceH);
      if (y < layout.priceTop || y > layout.priceTop + layout.priceH) continue;
      ctx.fillStyle = d.color || accentBlue;
      ctx.fillRect(layout.leftX + layout.plotW, y - 9, layout.rightAxisW, 18);
      ctx.fillStyle = '#ffffff';
      ctx.font = '600 10px "JetBrains Mono", monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(formatChartPrice(d.price, symbol), layout.leftX + layout.plotW + 6, y);
    }

    // Live last price line & axis tag
    const lastCandle = candles[candles.length - 1];
    if (lastCandle) {
      const lastY = priceToY(lastCandle.close, minP, maxP, layout.priceTop, layout.priceH);
      const isUp = lastCandle.close >= lastCandle.open;
      const lastColor = isUp ? bull : bear;
      if (lastY >= layout.priceTop && lastY <= layout.priceTop + layout.priceH) {
        ctx.save();
        ctx.strokeStyle = lastColor;
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(layout.leftX, lastY);
        ctx.lineTo(layout.leftX + layout.plotW, lastY);
        ctx.stroke();
        ctx.restore();

        ctx.fillStyle = lastColor;
        ctx.fillRect(layout.leftX + layout.plotW, lastY - 9, layout.rightAxisW, 18);
        ctx.fillStyle = '#ffffff';
        ctx.font = '600 10px "JetBrains Mono", monospace';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(formatChartPrice(lastCandle.close, symbol), layout.leftX + layout.plotW + 6, lastY);
      }
    }

    // Right & bottom border lines
    ctx.strokeStyle = divider;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(layout.leftX + layout.plotW + 0.5, layout.priceTop);
    ctx.lineTo(layout.leftX + layout.plotW + 0.5, layout.bottomAxisY);
    ctx.moveTo(layout.leftX, layout.bottomAxisY + 0.5);
    ctx.lineTo(width, layout.bottomAxisY + 0.5);
    ctx.stroke();

    // SUB-PANE: RSI
    if (settings.showRsi && layout.rsiTop >= 0) {
      const top = layout.rsiTop;
      const h = layout.rsiH;
      ctx.strokeStyle = divider;
      ctx.beginPath();
      ctx.moveTo(layout.leftX, top - 0.5);
      ctx.lineTo(width, top - 0.5);
      ctx.stroke();

      // 30 / 50 / 70 bands
      const bandTop = priceToY(70, 0, 100, top, h);
      const bandBot = priceToY(30, 0, 100, top, h);
      ctx.fillStyle = isDark ? 'rgba(148, 163, 184, 0.06)' : 'rgba(100, 116, 139, 0.05)';
      ctx.fillRect(layout.leftX, bandTop, layout.plotW, bandBot - bandTop);

      [70, 50, 30].forEach((lvl) => {
        const y = priceToY(lvl, 0, 100, top, h);
        ctx.save();
        ctx.strokeStyle = grid;
        ctx.setLineDash(lvl === 50 ? [2, 3] : [4, 4]);
        ctx.beginPath();
        ctx.moveTo(layout.leftX, y);
        ctx.lineTo(layout.leftX + layout.plotW, y);
        ctx.stroke();
        ctx.restore();

        ctx.fillStyle = axisText;
        ctx.font = '500 10px "JetBrains Mono", monospace';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(lvl), layout.leftX + layout.plotW + 8, y);
      });

      ctx.strokeStyle = '#a855f7';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      let started = false;
      for (let i = 0; i < visibleCount; i++) {
        const val = series.rsi[start + i];
        if (val === null) {
          started = false;
          continue;
        }
        const x = indexToX(i, visibleCount, layout.leftX, layout.plotW);
        const y = priceToY(val, 0, 100, top, h);
        if (!started) {
          ctx.moveTo(x, y);
          started = true;
        } else {
          ctx.lineTo(x, y);
        }
      }
      ctx.stroke();

      const lastRsi = series.rsi[Math.min(candles.length - 1, end - 1)];
      ctx.fillStyle = axisText;
      ctx.font = '600 10px "JetBrains Mono", monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(
        `RSI(${settings.rsiPeriod}) ${lastRsi !== null ? lastRsi.toFixed(1) : '—'}`,
        layout.leftX + 6,
        top + 4
      );
    }

    // SUB-PANE: MACD
    if (settings.showMacd && layout.macdTop >= 0) {
      const top = layout.macdTop;
      const h = layout.macdH;
      ctx.strokeStyle = divider;
      ctx.beginPath();
      ctx.moveTo(layout.leftX, top - 0.5);
      ctx.lineTo(width, top - 0.5);
      ctx.stroke();

      let maxAbs = 0.0001;
      for (let i = start; i < end; i++) {
        const m = series.macd[i];
        const s = series.macdSignal[i];
        const hs = series.macdHist[i];
        if (m !== null) maxAbs = Math.max(maxAbs, Math.abs(m));
        if (s !== null) maxAbs = Math.max(maxAbs, Math.abs(s));
        if (hs !== null) maxAbs = Math.max(maxAbs, Math.abs(hs));
      }
      maxAbs *= 1.15;

      const zeroY = priceToY(0, -maxAbs, maxAbs, top, h);
      ctx.strokeStyle = divider;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(layout.leftX, zeroY);
      ctx.lineTo(layout.leftX + layout.plotW, zeroY);
      ctx.stroke();

      // Histogram
      const histW = Math.max(1.5, Math.min(12, stepX * 0.55));
      for (let i = 0; i < visibleCount; i++) {
        const val = series.macdHist[start + i];
        if (val === null) continue;
        const x = indexToX(i, visibleCount, layout.leftX, layout.plotW);
        const y = priceToY(val, -maxAbs, maxAbs, top, h);
        ctx.fillStyle =
          val >= 0
            ? isDark
              ? 'rgba(22, 163, 74, 0.55)'
              : 'rgba(22, 163, 74, 0.45)'
            : isDark
            ? 'rgba(220, 38, 38, 0.55)'
            : 'rgba(220, 38, 38, 0.45)';
        ctx.fillRect(x - histW / 2, Math.min(y, zeroY), histW, Math.max(1, Math.abs(y - zeroY)));
      }

      const drawMacdLine = (arr: (number | null)[], color: string) => {
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        let started = false;
        for (let i = 0; i < visibleCount; i++) {
          const val = arr[start + i];
          if (val === null) {
            started = false;
            continue;
          }
          const x = indexToX(i, visibleCount, layout.leftX, layout.plotW);
          const y = priceToY(val, -maxAbs, maxAbs, top, h);
          if (!started) {
            ctx.moveTo(x, y);
            started = true;
          } else {
            ctx.lineTo(x, y);
          }
        }
        ctx.stroke();
      };

      drawMacdLine(series.macd, accentBlue);
      drawMacdLine(series.macdSignal, '#f59e0b');

      ctx.fillStyle = axisText;
      ctx.font = '500 10px "JetBrains Mono", monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(maxAbs.toFixed(2), layout.leftX + layout.plotW + 8, top + 10);
      ctx.fillText('0.00', layout.leftX + layout.plotW + 8, zeroY);

      const li = Math.min(candles.length - 1, end - 1);
      const lm = series.macd[li];
      const ls = series.macdSignal[li];
      ctx.font = '600 10px "JetBrains Mono", monospace';
      ctx.textBaseline = 'top';
      ctx.fillText(
        `MACD(${settings.macdFast},${settings.macdSlow},${settings.macdSignal}) ${lm !== null ? lm.toFixed(2) : '—'} / ${ls !== null ? ls.toFixed(2) : '—'}`,
        layout.leftX + 6,
        top + 4
      );
    }

    // Crosshair + price/time readout pills
    const hover = hoverRef.current;
    if (hover && hover.x >= layout.leftX && hover.x <= layout.leftX + layout.plotW && hover.y >= layout.priceTop && hover.y <= layout.bottomAxisY) {
      const idxInView = xToIndex(hover.x, visibleCount, layout.leftX, layout.plotW);
      const snapX = indexToX(idxInView, visibleCount, layout.leftX, layout.plotW);

      ctx.save();
      ctx.strokeStyle = crosshairColor;
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(snapX, layout.priceTop);
      ctx.lineTo(snapX, layout.bottomAxisY);
      ctx.moveTo(layout.leftX, hover.y);
      ctx.lineTo(layout.leftX + layout.plotW, hover.y);
      ctx.stroke();
      ctx.restore();

      // Y-axis crosshair price tag
      if (hover.y >= layout.priceTop && hover.y <= layout.priceTop + layout.priceH) {
        const hoverPrice = yToPrice(hover.y, minP, maxP, layout.priceTop, layout.priceH);
        ctx.fillStyle = badgeBg;
        ctx.fillRect(layout.leftX + layout.plotW, hover.y - 9, layout.rightAxisW, 18);
        ctx.fillStyle = badgeText;
        ctx.font = '600 10px "JetBrains Mono", monospace';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(formatChartPrice(hoverPrice, symbol), layout.leftX + layout.plotW + 6, hover.y);
      }

      // X-axis crosshair date tag
      const hoverCandle = candles[start + idxInView];
      if (hoverCandle) {
        const dateText = hoverCandle.date.slice(0, 16);
        ctx.font = '600 10px "JetBrains Mono", monospace';
        const tw = ctx.measureText(dateText).width + 12;
        const bx = Math.max(layout.leftX, Math.min(layout.leftX + layout.plotW - tw, snapX - tw / 2));
        ctx.fillStyle = badgeBg;
        ctx.fillRect(bx, layout.bottomAxisY + 2, tw, 20);
        ctx.fillStyle = badgeText;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(dateText, bx + tw / 2, layout.bottomAxisY + 12);
      }
    }

    // Subtle volume legend inside price pane bottom left
    if (settings.showVolume && candles.length > 0) {
      const li = Math.min(candles.length - 1, end - 1);
      ctx.fillStyle = axisText;
      ctx.font = '500 10px "JetBrains Mono", monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      ctx.fillText(`Vol ${formatCompactVolume(candles[li].volume)}`, layout.leftX + 6, layout.priceTop + layout.priceH - 4);
    }
  }, [series, chartStyle, settings, viewport, drawings, drawingTool, isDark, timeframeId, symbol, getLayout, getPriceBounds]);

  const scheduleDraw = useCallback(() => {
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      draw();
    });
  }, [draw]);

  useEffect(() => {
    scheduleDraw();
  }, [scheduleDraw]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      sizeRef.current = {
        width: Math.max(100, entry.contentRect.width),
        height: Math.max(240, entry.contentRect.height),
      };
      scheduleDraw();
    });
    ro.observe(el);
    return () => {
      ro.disconnect();
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, [scheduleDraw]);

  // Cancel unfinished trendline on Escape or tool switch
  useEffect(() => {
    if (drawingTool !== 'trendline') {
      pendingTrendRef.current = null;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && pendingTrendRef.current) {
        pendingTrendRef.current = null;
        scheduleDraw();
        onCancelDrawing?.();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawingTool, onCancelDrawing, scheduleDraw]);

  const getPointerCoords = (clientX: number, clientY: number) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return { x: clientX - rect.left, y: clientY - rect.top };
  };

  const handlePlaceDrawing = (x: number, y: number) => {
    const { width, height } = sizeRef.current;
    const layout = getLayout(width, height);
    if (x < layout.leftX || x > layout.leftX + layout.plotW || y < layout.priceTop || y > layout.priceTop + layout.priceH) {
      return;
    }
    const { minP, maxP } = getPriceBounds();
    const price = Number(yToPrice(y, minP, maxP, layout.priceTop, layout.priceH).toFixed(4));
    const idxInView = xToIndex(x, Math.max(1, viewport.visibleCount), layout.leftX, layout.plotW);
    const absIdx = Math.max(0, Math.min(series.candles.length - 1, viewport.startIndex + idxInView));
    const candle = series.candles[absIdx];
    if (!candle) return;

    if (drawingTool === 'hline') {
      onAddDrawing({
        id: `hl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        type: 'hline',
        price,
        label: `Level ${symbol ? formatAssetPrice(price, symbol, currency) : `$${formatChartPrice(price)}`}`,
        color: isDark ? '#60a5fa' : '#2563eb',
      });
      return;
    }

    if (drawingTool === 'trendline') {
      const pt: TrendlinePoint = { date: candle.date, price, fallbackIndex: absIdx };
      if (!pendingTrendRef.current) {
        pendingTrendRef.current = pt;
        scheduleDraw();
      } else {
        onAddDrawing({
          id: `tl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          type: 'trendline',
          p1: pendingTrendRef.current,
          p2: pt,
          color: '#f59e0b',
        });
        pendingTrendRef.current = null;
        scheduleDraw();
      }
    }
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const { x, y } = getPointerCoords(e.clientX, e.clientY);
    hoverRef.current = { x, y };

    const { width, height } = sizeRef.current;
    const layout = getLayout(width, height);

    if (dragRef.current.active && drawingTool === 'cursor') {
      const dx = x - dragRef.current.startX;
      const barsPerPx = dragRef.current.startViewport.visibleCount / Math.max(1, layout.plotW);
      const deltaBars = Math.round(-dx * barsPerPx);
      onViewportChange(
        clampViewport(
          series.candles.length,
          dragRef.current.startViewport.startIndex + deltaBars,
          dragRef.current.startViewport.visibleCount
        )
      );
      return;
    }

    const idxInView = xToIndex(x, Math.max(1, viewport.visibleCount), layout.leftX, layout.plotW);
    const absIdx = Math.max(0, Math.min(series.candles.length - 1, viewport.startIndex + idxInView));
    const bar = series.candles[absIdx];
    if (bar && x >= layout.leftX && x <= layout.leftX + layout.plotW) {
      onHoverBar({ bar, index: absIdx });
    }
    scheduleDraw();
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    if (series.candles.length < 12) return;
    e.preventDefault();
    const { x } = getPointerCoords(e.clientX, e.clientY);
    const layout = getLayout(sizeRef.current.width, sizeRef.current.height);
    const anchorRatio = Math.max(0, Math.min(1, (x - layout.leftX) / Math.max(1, layout.plotW)));
    const factor = e.deltaY < 0 ? 0.85 : 1.18;
    const anchorBar = viewport.startIndex + viewport.visibleCount * anchorRatio;
    const nextVisible = Math.max(12, Math.min(series.candles.length, Math.round(viewport.visibleCount * factor)));
    const nextStart = anchorBar - nextVisible * anchorRatio;
    onViewportChange(clampViewport(series.candles.length, nextStart, nextVisible));
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLCanvasElement>) => {
    if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      pinchRef.current = { active: true, startDist: Math.hypot(dx, dy), startViewport: viewport };
      dragRef.current.active = false;
      return;
    }
    if (e.touches.length === 1) {
      const { x, y } = getPointerCoords(e.touches[0].clientX, e.touches[0].clientY);
      hoverRef.current = { x, y };
      if (drawingTool === 'cursor') {
        dragRef.current = { active: true, startX: x, startViewport: viewport };
      } else {
        handlePlaceDrawing(x, y);
      }
    }
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLCanvasElement>) => {
    if (pinchRef.current.active && e.touches.length === 2) {
      e.preventDefault();
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const dist = Math.max(10, Math.hypot(dx, dy));
      const scale = pinchRef.current.startDist / dist;
      const nextVisible = Math.round(pinchRef.current.startViewport.visibleCount * scale);
      onViewportChange(clampViewport(series.candles.length, pinchRef.current.startViewport.startIndex, nextVisible));
      return;
    }
    if (dragRef.current.active && e.touches.length === 1 && drawingTool === 'cursor') {
      const { x, y } = getPointerCoords(e.touches[0].clientX, e.touches[0].clientY);
      hoverRef.current = { x, y };
      const layout = getLayout(sizeRef.current.width, sizeRef.current.height);
      const deltaBars = Math.round((-(x - dragRef.current.startX) * dragRef.current.startViewport.visibleCount) / Math.max(1, layout.plotW));
      onViewportChange(
        clampViewport(
          series.candles.length,
          dragRef.current.startViewport.startIndex + deltaBars,
          dragRef.current.startViewport.visibleCount
        )
      );
    }
  };

  return (
    <div
      ref={containerRef}
      className="relative w-full h-full min-h-[340px] select-none touch-none overflow-hidden"
    >
      <canvas
        ref={canvasRef}
        data-testid="market-terminal-canvas"
        aria-label="Interactive market price and indicator chart"
        className={`block w-full h-full ${
          drawingTool !== 'cursor' ? 'cursor-crosshair' : 'cursor-grab active:cursor-grabbing'
        }`}
        onMouseDown={(e) => {
          const { x, y } = getPointerCoords(e.clientX, e.clientY);
          if (drawingTool !== 'cursor') {
            handlePlaceDrawing(x, y);
            return;
          }
          dragRef.current = { active: true, startX: x, startViewport: viewport };
        }}
        onMouseUp={() => {
          dragRef.current.active = false;
        }}
        onMouseLeave={() => {
          dragRef.current.active = false;
          hoverRef.current = null;
          onHoverBar(null);
          scheduleDraw();
        }}
        onMouseMove={handleMouseMove}
        onWheel={handleWheel}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={() => {
          dragRef.current.active = false;
          pinchRef.current.active = false;
        }}
      />
    </div>
  );
}
