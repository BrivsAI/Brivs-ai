export type ShareBias = 'bullish' | 'bearish' | 'neutral';

export interface ShareKeyLevel {
  label: string;
  price: string;
  tone: 'support' | 'resistance' | 'neutral';
}

export interface ShareAnalysisCardData {
  symbol: string;
  timeframe?: string;
  title?: string;
  bias: ShareBias;
  confidenceLabel?: string;
  summary: string;
  highlights?: string[];
  levels?: ShareKeyLevel[];
  invalidation?: string;
  sourceLabel?: string;
  date?: Date | string;
}

export const SHARE_CARD_WIDTH = 1200;
export const SHARE_CARD_HEIGHT = 675;
export const SHARE_CARD_BRAND = 'brivsai.com';
export const SHARE_CARD_DISCLAIMER =
  'Educational analysis only — not financial advice. Always verify levels and manage your own risk.';

export function sanitizeShareText(input: string, maxLen = 600): string {
  const cleaned = (input || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/^#+\s*/gm, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();

  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, maxLen - 1).trimEnd()}…`;
}

export function extractHighlightsFromMarkdown(markdown: string, maxLines = 4): {
  summary: string;
  highlights: string[];
} {
  const rawLines = (markdown || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !/^[-*_]{3,}$/.test(line));

  const bullets: string[] = [];
  const paragraphs: string[] = [];

  for (const line of rawLines) {
    if (/^[-*•]\s+/.test(line) || /^\d+\.\s+/.test(line)) {
      const text = sanitizeShareText(line.replace(/^([-*•]|\d+\.)\s+/, ''), 140);
      if (text) bullets.push(text);
    } else if (!line.startsWith('|')) {
      const text = sanitizeShareText(line.replace(/^#+\s*/, ''), 220);
      if (text && text.length > 16) paragraphs.push(text);
    }
  }

  const summary =
    paragraphs[0] || bullets[0] || sanitizeShareText(markdown, 240) || 'Market analysis snapshot generated with BRIVS AI.';
  const remainingBullets = bullets.filter((b) => b !== summary).slice(0, maxLines);

  return {
    summary: sanitizeShareText(summary, 280),
    highlights: remainingBullets,
  };
}

export function formatShareDate(dateInput?: Date | string): string {
  const d = dateInput ? new Date(dateInput) : new Date();
  if (Number.isNaN(d.getTime())) {
    return new Date().toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  }
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function buildShareCardFilename(symbol: string, timeframe?: string, dateInput?: Date | string): string {
  const cleanSym = (symbol || 'MARKET')
    .toUpperCase()
    .replace(/[^A-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'MARKET';
  const cleanTf = timeframe
    ? timeframe.replace(/[^A-Za-z0-9]+/g, '').toUpperCase().slice(0, 8)
    : '';
  const d = dateInput ? new Date(dateInput) : new Date();
  const safeDate = Number.isNaN(d.getTime()) ? new Date() : d;
  const isoDate = safeDate.toISOString().slice(0, 10);

  return cleanTf
    ? `brivsai-${cleanSym}-${cleanTf}-${isoDate}.png`
    : `brivsai-${cleanSym}-${isoDate}.png`;
}

export function wrapTextLines(
  text: string,
  maxWidth: number,
  measureWidth: (s: string) => number,
  maxLines = 4
): string[] {
  const words = sanitizeShareText(text, 900).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];

  const lines: string[] = [];
  let current = words[0];

  for (let i = 1; i < words.length; i += 1) {
    const candidate = `${current} ${words[i]}`;
    if (measureWidth(candidate) <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i];
      if (lines.length >= maxLines - 1) break;
    }
  }

  const consumedWords = lines.join(' ').split(/\s+/).filter(Boolean).length;
  const remainingWords = words.slice(consumedWords);
  if (remainingWords.length > 0 && lines.length < maxLines) {
    let last = remainingWords.join(' ');
    if (measureWidth(last) > maxWidth) {
      while (last.length > 1 && measureWidth(`${last}…`) > maxWidth) {
        last = last.slice(0, -1).trimEnd();
      }
      last = `${last}…`;
    }
    lines.push(last);
  } else if (lines.length === maxLines && measureWidth(lines[maxLines - 1]) > maxWidth) {
    let last = lines[maxLines - 1];
    while (last.length > 1 && measureWidth(`${last}…`) > maxWidth) {
      last = last.slice(0, -1).trimEnd();
    }
    lines[maxLines - 1] = `${last}…`;
  }

  return lines.slice(0, maxLines);
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

export function renderAnalysisShareCard(
  ctx: CanvasRenderingContext2D,
  data: ShareAnalysisCardData
): void {
  const W = SHARE_CARD_WIDTH;
  const H = SHARE_CARD_HEIGHT;
  const PAD = 56;
  const dateLabel = formatShareDate(data.date);
  const symbolLabel = (data.symbol || 'MARKET').toUpperCase();

  // Background gradient
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#070b14');
  bg.addColorStop(0.55, '#0c1322');
  bg.addColorStop(1, '#09111f');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Subtle ambient glow tied to bias
  const glowColor =
    data.bias === 'bullish'
      ? 'rgba(16, 185, 129, 0.14)'
      : data.bias === 'bearish'
      ? 'rgba(239, 68, 68, 0.14)'
      : 'rgba(59, 130, 246, 0.13)';
  const glow = ctx.createRadialGradient(W - 180, 120, 40, W - 180, 120, 460);
  glow.addColorStop(0, glowColor);
  glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  // Crisp subtle grid lines
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.055)';
  ctx.lineWidth = 1;
  for (let gx = 0; gx <= W; gx += 60) {
    ctx.beginPath();
    ctx.moveTo(gx, 0);
    ctx.lineTo(gx, H);
    ctx.stroke();
  }
  for (let gy = 0; gy <= H; gy += 60) {
    ctx.beginPath();
    ctx.moveTo(0, gy);
    ctx.lineTo(W, gy);
    ctx.stroke();
  }

  // Outer frame border
  drawRoundedRect(ctx, 20, 20, W - 40, H - 40, 24);
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Top Header Row: Brand + brivsai.com + Date
  drawRoundedRect(ctx, PAD, 48, 40, 40, 10);
  const logoGrad = ctx.createLinearGradient(PAD, 48, PAD + 40, 88);
  logoGrad.addColorStop(0, '#2563eb');
  logoGrad.addColorStop(1, '#1d4ed8');
  ctx.fillStyle = logoGrad;
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.font = '700 22px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.fillText('B', PAD + 20, 69);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#f8fafc';
  ctx.font = '700 20px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText('BRIVS AI', PAD + 54, 62);

  ctx.fillStyle = '#60a5fa';
  ctx.font = '600 14px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
  ctx.fillText(SHARE_CARD_BRAND, PAD + 54, 81);

  // Date & Source right-aligned
  ctx.textAlign = 'right';
  ctx.fillStyle = '#e2e8f0';
  ctx.font = '600 15px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
  ctx.fillText(dateLabel, W - PAD, 62);
  ctx.fillStyle = '#94a3b8';
  ctx.font = '500 13px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText(data.sourceLabel || 'AI Market Analysis', W - PAD, 82);

  // Divider below header
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.18)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(PAD, 108);
  ctx.lineTo(W - PAD, 108);
  ctx.stroke();

  // Symbol Hero Row
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 54px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText(symbolLabel, PAD, 178);
  const symbolWidth = ctx.measureText(symbolLabel).width;

  let badgeX = PAD + symbolWidth + 20;

  if (data.timeframe) {
    ctx.font = '600 16px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
    const tfText = data.timeframe.toUpperCase();
    const tfW = ctx.measureText(tfText).width + 24;
    drawRoundedRect(ctx, badgeX, 143, tfW, 34, 8);
    ctx.fillStyle = 'rgba(30, 41, 59, 0.9)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = '#cbd5e1';
    ctx.textBaseline = 'middle';
    ctx.fillText(tfText, badgeX + 12, 160);
    badgeX += tfW + 14;
  }

  // Bias Badge (right side of hero row)
  const biasText = data.bias.toUpperCase();
  const biasStyle =
    data.bias === 'bullish'
      ? { bg: 'rgba(16, 185, 129, 0.18)', border: 'rgba(52, 211, 153, 0.55)', text: '#6ee7b7' }
      : data.bias === 'bearish'
      ? { bg: 'rgba(239, 68, 68, 0.18)', border: 'rgba(248, 113, 113, 0.55)', text: '#fca5a5' }
      : { bg: 'rgba(148, 163, 184, 0.18)', border: 'rgba(148, 163, 184, 0.45)', text: '#e2e8f0' };

  ctx.font = '700 16px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
  const biasW = ctx.measureText(biasText).width + 34;
  const biasBoxX = W - PAD - biasW;
  drawRoundedRect(ctx, biasBoxX, 138, biasW, 42, 10);
  ctx.fillStyle = biasStyle.bg;
  ctx.fill();
  ctx.strokeStyle = biasStyle.border;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = biasStyle.text;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(biasText, biasBoxX + biasW / 2, 159);

  if (data.confidenceLabel) {
    ctx.textAlign = 'right';
    ctx.fillStyle = '#94a3b8';
    ctx.font = '500 13px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
    ctx.fillText(data.confidenceLabel.toUpperCase(), W - PAD, 198);
  }

  // Optional subtitle/title
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  if (data.title) {
    ctx.fillStyle = '#93c5fd';
    ctx.font = '600 15px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillText(sanitizeShareText(data.title, 70), PAD, 206);
  }

  // Two-column main content area
  const hasLevels = Array.isArray(data.levels) && data.levels.length > 0;
  const leftW = hasLevels ? 680 : W - PAD * 2;
  const rightX = PAD + leftW + 36;
  const rightW = W - PAD - rightX;
  const contentTop = 236;

  // Left card panel: Summary & Highlights
  drawRoundedRect(ctx, PAD, contentTop, leftW, 326, 16);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
  ctx.lineWidth = 1;
  ctx.stroke();

  let cursorY = contentTop + 34;
  ctx.fillStyle = '#64748b';
  ctx.font = '700 12px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
  ctx.fillText('ANALYSIS SUMMARY', PAD + 26, cursorY);
  cursorY += 28;

  ctx.fillStyle = '#f1f5f9';
  ctx.font = '500 20px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  const summaryLines = wrapTextLines(
    data.summary,
    leftW - 52,
    (s) => ctx.measureText(s).width,
    4
  );
  for (const line of summaryLines) {
    ctx.fillText(line, PAD + 26, cursorY);
    cursorY += 29;
  }

  const highlights = (data.highlights || []).slice(0, 3);
  if (highlights.length > 0 && cursorY < contentTop + 265) {
    cursorY += 12;
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
    ctx.beginPath();
    ctx.moveTo(PAD + 26, cursorY);
    ctx.lineTo(PAD + leftW - 26, cursorY);
    ctx.stroke();
    cursorY += 26;

    ctx.fillStyle = '#64748b';
    ctx.font = '700 11px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
    ctx.fillText('KEY EVIDENCE', PAD + 26, cursorY);
    cursorY += 24;

    ctx.font = '400 16px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    for (const bullet of highlights) {
      if (cursorY > contentTop + 302) break;
      const lines = wrapTextLines(bullet, leftW - 72, (s) => ctx.measureText(s).width, 2);
      ctx.fillStyle = '#60a5fa';
      ctx.fillText('•', PAD + 26, cursorY);
      ctx.fillStyle = '#cbd5e1';
      for (let i = 0; i < lines.length; i += 1) {
        if (cursorY > contentTop + 306) break;
        ctx.fillText(lines[i], PAD + 44, cursorY);
        cursorY += 22;
      }
      cursorY += 4;
    }
  }

  // Right card panel: Key Levels & Invalidation
  if (hasLevels && data.levels) {
    drawRoundedRect(ctx, rightX, contentTop, rightW, 326, 16);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
    ctx.lineWidth = 1;
    ctx.stroke();

    let ry = contentTop + 34;
    ctx.fillStyle = '#64748b';
    ctx.font = '700 12px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
    ctx.fillText('KEY LEVELS', rightX + 24, ry);
    ry += 22;

    const visibleLevels = data.levels.slice(0, 5);
    for (const lvl of visibleLevels) {
      if (ry + 36 > contentTop + 236) break;
      drawRoundedRect(ctx, rightX + 20, ry, rightW - 40, 34, 8);
      ctx.fillStyle =
        lvl.tone === 'support'
          ? 'rgba(16, 185, 129, 0.11)'
          : lvl.tone === 'resistance'
          ? 'rgba(239, 68, 68, 0.11)'
          : 'rgba(30, 41, 59, 0.7)';
      ctx.fill();

      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      ctx.fillStyle = '#94a3b8';
      ctx.font = '600 13px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.fillText(sanitizeShareText(lvl.label, 22), rightX + 32, ry + 17);

      ctx.textAlign = 'right';
      ctx.fillStyle =
        lvl.tone === 'support'
          ? '#6ee7b7'
          : lvl.tone === 'resistance'
          ? '#fca5a5'
          : '#f8fafc';
      ctx.font = '700 15px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
      ctx.fillText(lvl.price, rightX + rightW - 32, ry + 17);

      ctx.textBaseline = 'alphabetic';
      ctx.textAlign = 'left';
      ry += 42;
    }

    if (data.invalidation) {
      const invTop = contentTop + 238;
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
      ctx.beginPath();
      ctx.moveTo(rightX + 24, invTop);
      ctx.lineTo(rightX + rightW - 24, invTop);
      ctx.stroke();

      ctx.fillStyle = '#fbbf24';
      ctx.font = '700 11px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
      ctx.fillText('INVALIDATION', rightX + 24, invTop + 24);

      ctx.fillStyle = '#cbd5e1';
      ctx.font = '400 13px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      const invLines = wrapTextLines(
        data.invalidation,
        rightW - 48,
        (s) => ctx.measureText(s).width,
        2
      );
      invLines.forEach((line, idx) => {
        ctx.fillText(line, rightX + 24, invTop + 46 + idx * 18);
      });
    }
  }

  // Footer with brivsai.com + Disclaimer
  const footerLineY = H - 82;
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.18)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(PAD, footerLineY);
  ctx.lineTo(W - PAD, footerLineY);
  ctx.stroke();

  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#93c5fd';
  ctx.font = '700 15px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
  ctx.fillText(SHARE_CARD_BRAND, PAD, H - 51);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#94a3b8';
  ctx.font = '500 12.5px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText(SHARE_CARD_DISCLAIMER, W - PAD, H - 51);
}

export function downloadAnalysisShareCard(data: ShareAnalysisCardData): {
  filename: string;
  width: number;
  height: number;
} {
  const canvas = document.createElement('canvas');
  canvas.width = SHARE_CARD_WIDTH;
  canvas.height = SHARE_CARD_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize canvas for sharing.');
  }

  renderAnalysisShareCard(ctx, data);
  const filename = buildShareCardFilename(data.symbol, data.timeframe, data.date);
  const dataUrl = canvas.toDataURL('image/png');
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  return {
    filename,
    width: SHARE_CARD_WIDTH,
    height: SHARE_CARD_HEIGHT,
  };
}
