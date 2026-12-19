import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Film,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import { authFetch } from '../utils/apiClient';
import { FEEDBACK_EMAIL } from '../utils/brivsHelpers';

interface AdScene {
  kicker: string;
  headline: string;
  subline: string;
  visualType: 'origin' | 'chat' | 'trading' | 'ops' | 'cta';
}

const DEFAULT_SCENES: AdScene[] = [
  {
    kicker: 'Built by Brivs',
    headline: 'I built an AI that replaces 6 apps.',
    subline: 'Chat, charts, images, notes, screen copilot — one workspace.',
    visualType: 'origin',
  },
  {
    kicker: '01 · Ask Anything',
    headline: 'Speak, polish, and get real answers.',
    subline: 'Voice dictation, 1-click prompt polish, and zero filler.',
    visualType: 'chat',
  },
  {
    kicker: '02 · Trading & Screen Copilot',
    headline: 'Live market charts & screen analysis.',
    subline: 'Check setups, position risk, options payoffs, or share any tab.',
    visualType: 'trading',
  },
  {
    kicker: '03 · Create & Ship Faster',
    headline: 'Graphics, emails & focus sprints built in.',
    subline: 'Draft client outreach, design brand marks, and save quick notes.',
    visualType: 'ops',
  },
  {
    kicker: 'Try BRIVS AI Tonight',
    headline: 'Start free in seconds.',
    subline: `Instant Pro Pass via QR · Feedback: ${FEEDBACK_EMAIL}`,
    visualType: 'cta',
  },
];

const VEO_AD_PROMPT = `Sleek tech founder product launch video (9:16 vertical, 15 seconds):
0-3s: Close-up of hands typing on a dark modern laptop in a softly lit midnight studio; geometric cobalt blue 'B' emblem illuminates the screen.
3-7s: Smooth over-the-shoulder glide showing a clean multi-panel AI workspace switching effortlessly from voice chat to live candlestick trading charts and crisp brand logo graphics.
7-11s: Dynamic screen-share copilot highlight scanning a webpage and drafting an email in one click.
11-15s: Clean slate-and-cobalt end card revealing the BRIVS AI logo mark with crisp minimalist typography: "One AI Workstation. Try BRIVS AI Free." Studio rim lighting, 4K commercial quality, smooth camera motion.`;

const SOCIAL_CAPTION = `I built BRIVS AI so you don't have to bounce between 6 different apps every day.

Inside one fast workspace:
• Ask Anything + voice dictation & 1-click prompt polish
• Live market charts, position sizing & options payoff lab
• Instant brand graphics & downloadable promo reels
• Screen Copilot, notes, client emails & focus timer

Try it free today and let me know what you want built next at brivs-ai@foundable.app`;

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
  align: CanvasTextAlign = 'center'
): number {
  ctx.textAlign = align;
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && current) {
      lines.push(current);
      current = word;
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);

  lines.forEach((line, idx) => {
    ctx.fillText(line, x, y + idx * lineHeight);
  });

  return lines.length * lineHeight;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawBrivsMark(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number) {
  const half = size / 2;
  const x = cx - half;
  const y = cy - half;
  const r = size * 0.25;

  const grad = ctx.createLinearGradient(x, y, x + size, y + size);
  grad.addColorStop(0, '#0f172a');
  grad.addColorStop(0.55, '#172554');
  grad.addColorStop(1, '#2563eb');

  drawRoundedRect(ctx, x, y, size, size, r);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.strokeStyle = 'rgba(96, 165, 250, 0.55)';
  ctx.lineWidth = Math.max(2, size * 0.03);
  ctx.stroke();

  ctx.fillStyle = '#f8fafc';
  ctx.font = `800 ${Math.round(size * 0.58)}px "Plus Jakarta Sans", system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('B', cx - size * 0.04, cy + size * 0.03);

  // Subtle corner spark
  const sx = x + size * 0.78;
  const sy = y + size * 0.24;
  const sr = size * 0.09;
  ctx.fillStyle = '#38bdf8';
  ctx.beginPath();
  ctx.moveTo(sx, sy - sr);
  ctx.lineTo(sx + sr * 0.3, sy - sr * 0.3);
  ctx.lineTo(sx + sr, sy);
  ctx.lineTo(sx + sr * 0.3, sy + sr * 0.3);
  ctx.lineTo(sx, sy + sr);
  ctx.lineTo(sx - sr * 0.3, sy + sr * 0.3);
  ctx.lineTo(sx - sr, sy);
  ctx.lineTo(sx - sr * 0.3, sy - sr * 0.3);
  ctx.closePath();
  ctx.fill();
  ctx.textBaseline = 'alphabetic';
}

function renderAdFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  elapsedSec: number,
  scenes: AdScene[],
  ctaUrl: string
) {
  const sceneDuration = 3;
  const totalSec = scenes.length * sceneDuration;
  const clamped = Math.max(0, Math.min(elapsedSec, totalSec - 0.001));
  const sceneIndex = Math.min(scenes.length - 1, Math.floor(clamped / sceneDuration));
  const localT = (clamped - sceneIndex * sceneDuration) / sceneDuration;
  const ease = 1 - Math.pow(1 - Math.min(1, localT * 2.2), 3);
  const scene = scenes[sceneIndex];
  const isVertical = height > width;

  // Deep Slate-Cobalt Gradient Backdrop
  const bg = ctx.createLinearGradient(0, 0, width, height);
  bg.addColorStop(0, '#020617');
  bg.addColorStop(0.5, '#0f172a');
  bg.addColorStop(1, '#172554');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  // Subtle architectural grid lines
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.06)';
  ctx.lineWidth = 1;
  const step = Math.round(Math.min(width, height) / 10);
  for (let gx = 0; gx < width; gx += step) {
    ctx.beginPath();
    ctx.moveTo(gx, 0);
    ctx.lineTo(gx, height);
    ctx.stroke();
  }
  for (let gy = 0; gy < height; gy += step) {
    ctx.beginPath();
    ctx.moveTo(0, gy);
    ctx.lineTo(width, gy);
    ctx.stroke();
  }

  // Ambient radial glow behind centerpiece
  const glow = ctx.createRadialGradient(
    width * 0.5,
    height * (isVertical ? 0.48 : 0.5),
    10,
    width * 0.5,
    height * 0.5,
    Math.max(width, height) * 0.48
  );
  glow.addColorStop(0, 'rgba(37, 99, 235, 0.28)');
  glow.addColorStop(1, 'rgba(2, 6, 23, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);

  // Top progress segments
  const barPad = width * 0.07;
  const barGap = 8;
  const barTotalW = width - barPad * 2 - barGap * (scenes.length - 1);
  const segW = barTotalW / scenes.length;
  const barY = height * 0.045;
  scenes.forEach((_, idx) => {
    const sx = barPad + idx * (segW + barGap);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
    drawRoundedRect(ctx, sx, barY, segW, 5, 3);
    ctx.fill();

    let fillRatio = 0;
    if (idx < sceneIndex) fillRatio = 1;
    else if (idx === sceneIndex) fillRatio = localT;

    if (fillRatio > 0) {
      ctx.fillStyle = '#60a5fa';
      drawRoundedRect(ctx, sx, barY, Math.max(4, segW * fillRatio), 5, 3);
      ctx.fill();
    }
  });

  // Top brand watermark
  const logoSize = Math.round(Math.min(width, height) * 0.055);
  drawBrivsMark(ctx, barPad + logoSize / 2, height * 0.105, logoSize);
  ctx.fillStyle = '#f8fafc';
  ctx.font = `700 ${Math.round(logoSize * 0.48)}px "Plus Jakarta Sans", system-ui, sans-serif`;
  ctx.textAlign = 'left';
  ctx.fillText('BRIVS AI', barPad + logoSize + 14, height * 0.105 + logoSize * 0.15);

  ctx.save();
  ctx.globalAlpha = ease;
  const slideOffset = (1 - ease) * 28;

  // Scene-specific motion visual card in center/lower half
  const cardW = isVertical ? width * 0.84 : width * 0.56;
  const cardH = isVertical ? height * 0.34 : height * 0.42;
  const cardX = (width - cardW) / 2;
  const cardY = (isVertical ? height * 0.46 : height * 0.44) + slideOffset;

  // Kicker + Headline + Subline above visual card
  const textMaxW = isVertical ? width * 0.84 : width * 0.78;
  ctx.fillStyle = '#60a5fa';
  ctx.font = `600 ${Math.round(width * (isVertical ? 0.032 : 0.017))}px "Plus Jakarta Sans", system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillText(scene.kicker, width / 2, (isVertical ? height * 0.21 : height * 0.2) + slideOffset);

  ctx.fillStyle = '#ffffff';
  const headlineSize = Math.round(width * (isVertical ? 0.064 : 0.036));
  ctx.font = `800 ${headlineSize}px "Plus Jakarta Sans", system-ui, sans-serif`;
  const usedHeadlineH = wrapCanvasText(
    ctx,
    scene.headline,
    width / 2,
    (isVertical ? height * 0.265 : height * 0.265) + slideOffset,
    textMaxW,
    headlineSize * 1.15,
    'center'
  );

  ctx.fillStyle = '#cbd5e1';
  const subSize = Math.round(width * (isVertical ? 0.034 : 0.0185));
  ctx.font = `400 ${subSize}px "Plus Jakarta Sans", system-ui, sans-serif`;
  wrapCanvasText(
    ctx,
    scene.subline,
    width / 2,
    (isVertical ? height * 0.265 : height * 0.265) + usedHeadlineH + 14 + slideOffset,
    textMaxW,
    subSize * 1.35,
    'center'
  );

  // Visual card container
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 22);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(96, 165, 250, 0.35)';
  ctx.lineWidth = 2;
  ctx.stroke();

  if (scene.visualType === 'origin') {
    const bigLogo = Math.round(Math.min(cardW, cardH) * 0.36);
    drawBrivsMark(ctx, width / 2, cardY + cardH * 0.38, bigLogo);

    const pills = ['Ask Anything', 'Trading Lab', 'Image Studio', 'Notes & CRM', 'Screen Copilot'];
    const pFont = Math.round(cardW * 0.032);
    ctx.font = `600 ${pFont}px "Plus Jakarta Sans", system-ui, sans-serif`;
    ctx.fillStyle = '#93c5fd';
    ctx.textAlign = 'center';
    ctx.fillText(pills.join('  ·  '), width / 2, cardY + cardH * 0.74);

    ctx.fillStyle = '#e2e8f0';
    ctx.font = `500 ${Math.round(pFont * 0.95)}px "JetBrains Mono", monospace`;
    ctx.fillText('Created from scratch for real daily work', width / 2, cardY + cardH * 0.85);
  } else if (scene.visualType === 'chat') {
    // Animated user bubble + AI streaming lines
    const pad = cardW * 0.07;
    drawRoundedRect(ctx, cardX + cardW * 0.32, cardY + cardH * 0.14, cardW * 0.61, cardH * 0.19, 14);
    ctx.fillStyle = '#2563eb';
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = `500 ${Math.round(cardW * 0.036)}px "Plus Jakarta Sans", system-ui, sans-serif`;
    ctx.textAlign = 'left';
    ctx.fillText('Build my launch plan + brand mark', cardX + cardW * 0.36, cardY + cardH * 0.255);

    drawRoundedRect(ctx, cardX + pad, cardY + cardH * 0.42, cardW - pad * 2, cardH * 0.46, 14);
    ctx.fillStyle = 'rgba(30, 41, 59, 0.95)';
    ctx.fill();
    ctx.fillStyle = '#60a5fa';
    ctx.font = `700 ${Math.round(cardW * 0.031)}px "Plus Jakarta Sans", system-ui, sans-serif`;
    ctx.fillText('BRIVS AI · Polished & Ready', cardX + pad + 18, cardY + cardH * 0.54);

    const lineWidths = [0.76, 0.68, 0.52];
    lineWidths.forEach((ratio, idx) => {
      const reveal = Math.max(0.1, Math.min(1, localT * 1.8 - idx * 0.25));
      ctx.fillStyle = '#cbd5e1';
      drawRoundedRect(
        ctx,
        cardX + pad + 18,
        cardY + cardH * (0.62 + idx * 0.09),
        (cardW - pad * 2 - 36) * ratio * reveal,
        Math.max(8, cardH * 0.035),
        4
      );
      ctx.fill();
    });
  } else if (scene.visualType === 'trading') {
    // Animated candlestick bars + SMA line
    const padX = cardW * 0.08;
    const baseLineY = cardY + cardH * 0.78;
    const bars = [
      { o: 0.35, c: 0.44, up: true },
      { o: 0.44, c: 0.4, up: false },
      { o: 0.4, c: 0.55, up: true },
      { o: 0.55, c: 0.62, up: true },
      { o: 0.62, c: 0.57, up: false },
      { o: 0.57, c: 0.74, up: true },
      { o: 0.74, c: 0.86, up: true },
      { o: 0.86, c: 0.92, up: true },
    ];
    const plotW = cardW - padX * 2;
    const plotH = cardH * 0.52;
    const slotW = plotW / bars.length;

    ctx.fillStyle = '#94a3b8';
    ctx.font = `600 ${Math.round(cardW * 0.032)}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'left';
    ctx.fillText('NVDA · 1D  |  RSI 61.4  |  R:R 2.8x', cardX + padX, cardY + cardH * 0.16);

    const visibleBars = Math.max(2, Math.ceil(localT * 1.4 * bars.length));
    bars.slice(0, visibleBars).forEach((b, idx) => {
      const bx = cardX + padX + idx * slotW + slotW * 0.25;
      const bw = slotW * 0.5;
      const top = baseLineY - Math.max(b.o, b.c) * plotH;
      const bottom = baseLineY - Math.min(b.o, b.c) * plotH;
      ctx.strokeStyle = b.up ? '#22c55e' : '#ef4444';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(bx + bw / 2, top - 12);
      ctx.lineTo(bx + bw / 2, bottom + 12);
      ctx.stroke();

      ctx.fillStyle = b.up ? '#22c55e' : '#ef4444';
      drawRoundedRect(ctx, bx, top, bw, Math.max(10, bottom - top), 4);
      ctx.fill();
    });

    ctx.fillStyle = '#38bdf8';
    ctx.font = `600 ${Math.round(cardW * 0.031)}px "Plus Jakarta Sans", system-ui, sans-serif`;
    ctx.fillText('Position Sizing · Options Payoff · Screen Copilot', cardX + padX, cardY + cardH * 0.9);
  } else if (scene.visualType === 'ops') {
    const pad = cardW * 0.06;
    const colW = (cardW - pad * 3) / 2;
    const boxY = cardY + cardH * 0.16;
    const boxH = cardH * 0.68;

    drawRoundedRect(ctx, cardX + pad, boxY, colW, boxH, 14);
    ctx.fillStyle = 'rgba(30, 41, 59, 0.9)';
    ctx.fill();
    drawBrivsMark(ctx, cardX + pad + colW / 2, boxY + boxH * 0.42, Math.min(colW, boxH) * 0.44);
    ctx.fillStyle = '#e2e8f0';
    ctx.font = `600 ${Math.round(cardW * 0.031)}px "Plus Jakarta Sans", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText('Brand Graphics', cardX + pad + colW / 2, boxY + boxH * 0.82);

    drawRoundedRect(ctx, cardX + pad * 2 + colW, boxY, colW, boxH, 14);
    ctx.fillStyle = 'rgba(30, 41, 59, 0.9)';
    ctx.fill();
    ctx.fillStyle = '#60a5fa';
    ctx.font = `700 ${Math.round(cardW * 0.031)}px "JetBrains Mono", monospace`;
    ctx.fillText('25:00 FOCUS', cardX + pad * 2 + colW + colW / 2, boxY + boxH * 0.36);
    ctx.fillStyle = '#f8fafc';
    ctx.font = `600 ${Math.round(cardW * 0.03)}px "Plus Jakarta Sans", system-ui, sans-serif`;
    ctx.fillText('Notes & Client', cardX + pad * 2 + colW + colW / 2, boxY + boxH * 0.58);
    ctx.fillText('Email Drafts', cardX + pad * 2 + colW + colW / 2, boxY + boxH * 0.74);
  } else {
    const bigLogo = Math.round(Math.min(cardW, cardH) * 0.34);
    drawBrivsMark(ctx, width / 2, cardY + cardH * 0.34, bigLogo);

    const pillW = cardW * 0.72;
    const pillH = cardH * 0.22;
    drawRoundedRect(ctx, width / 2 - pillW / 2, cardY + cardH * 0.6, pillW, pillH, 14);
    ctx.fillStyle = '#2563eb';
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.font = `700 ${Math.round(cardW * 0.04)}px "Plus Jakarta Sans", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText('Try BRIVS AI Free', width / 2, cardY + cardH * 0.735);

    ctx.fillStyle = '#93c5fd';
    ctx.font = `500 ${Math.round(cardW * 0.028)}px "JetBrains Mono", monospace`;
    ctx.fillText(ctaUrl || 'Built by Brivs · Open 24/7', width / 2, cardY + cardH * 0.91);
  }

  ctx.restore();

  // Footer timer readout
  ctx.fillStyle = 'rgba(148, 163, 184, 0.7)';
  ctx.font = `500 ${Math.round(Math.min(width, height) * 0.02)}px "JetBrains Mono", monospace`;
  ctx.textAlign = 'center';
  ctx.fillText(
    `BRIVS AI  ·  ${clamped.toFixed(1)}s / ${totalSec.toFixed(0)}.0s`,
    width / 2,
    height * 0.955
  );
}

export function PromoVideoAdStudio() {
  const [format, setFormat] = useState<'9:16' | '16:9'>('9:16');
  const [scenes, setScenes] = useState<AdScene[]>(DEFAULT_SCENES);
  const [ctaUrl, setCtaUrl] = useState(() =>
    typeof window !== 'undefined' ? window.location.origin.replace(/^https?:\/\//, '') : 'brivs-ai'
  );
  const [isPlaying, setIsPlaying] = useState(true);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [isExporting, setIsExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState(0);
  const [rewritingIndex, setRewritingIndex] = useState<number | null>(null);
  const [copiedKey, setCopiedKey] = useState<'caption' | 'veo' | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const totalSec = scenes.length * 3;
  const dims = format === '9:16' ? { w: 720, h: 1280 } : { w: 1280, h: 720 };

  const drawNow = useCallback(
    (timeSec: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      renderAdFrame(ctx, canvas.width, canvas.height, timeSec, scenes, ctaUrl);
    },
    [scenes, ctaUrl]
  );

  useEffect(() => {
    drawNow(elapsedSec);
  }, [drawNow, elapsedSec, format]);

  useEffect(() => {
    if (!isPlaying || isExporting) return;
    let frameId = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const dt = (now - lastTs) / 1000;
      lastTs = now;
      setElapsedSec((prev) => (prev + dt) % totalSec);
      frameId = requestAnimationFrame(tick);
    };

    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, [isPlaying, isExporting, totalSec]);

  const updateScene = (index: number, patch: Partial<AdScene>) => {
    setScenes((prev) => prev.map((s, i) => (i === index ? { ...s, ...patch } : s)));
  };

  const handleRewriteScene = async (index: number) => {
    const target = scenes[index];
    if (!target) return;
    setErrorMsg(null);
    setRewritingIndex(index);
    try {
      const res = await authFetch('/api/ai/enhance-prompt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'chat',
          prompt: `Write a punchy 6-word TikTok/Reels video ad headline (no quotes, no emojis) replacing "${target.headline}" for BRIVS AI (${target.subline}).`,
        }),
      });
      const data = (await res.json()) as { improvedPrompt?: string; enhancedPrompt?: string; error?: string };
      if (!res.ok) throw new Error(data.error || 'Could not rewrite headline.');
      const nextText = (data.improvedPrompt || data.enhancedPrompt || '').trim();
      if (nextText) {
        updateScene(index, { headline: nextText.slice(0, 85) });
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to rewrite headline.');
    } finally {
      setRewritingIndex(null);
    }
  };

  const handleExportVideo = async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (typeof MediaRecorder === 'undefined' || typeof canvas.captureStream !== 'function') {
      setErrorMsg('Video export requires a modern desktop or mobile Chrome/Edge/Firefox browser.');
      return;
    }

    setErrorMsg(null);
    setIsPlaying(false);
    setIsExporting(true);
    setExportProgress(0);

    try {
      const mimeTypes = [
        'video/mp4;codecs=avc1',
        'video/webm;codecs=vp9',
        'video/webm;codecs=vp8',
        'video/webm',
      ];
      const chosenMime = mimeTypes.find((t) => MediaRecorder.isTypeSupported(t)) || '';
      const stream = canvas.captureStream(30);
      const recorder = chosenMime
        ? new MediaRecorder(stream, { mimeType: chosenMime, videoBitsPerSecond: 4_500_000 })
        : new MediaRecorder(stream);

      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunks.push(e.data);
      };

      const donePromise = new Promise<Blob>((resolve) => {
        recorder.onstop = () => {
          resolve(new Blob(chunks, { type: chosenMime || 'video/webm' }));
        };
      });

      recorder.start(200);
      const startTime = performance.now();

      await new Promise<void>((resolve) => {
        const stepRender = (now: number) => {
          const sec = (now - startTime) / 1000;
          if (sec >= totalSec) {
            drawNow(totalSec - 0.01);
            setElapsedSec(totalSec - 0.01);
            setExportProgress(100);
            resolve();
            return;
          }
          drawNow(sec);
          setElapsedSec(sec);
          setExportProgress(Math.round((sec / totalSec) * 100));
          requestAnimationFrame(stepRender);
        };
        requestAnimationFrame(stepRender);
      });

      recorder.stop();
      const blob = await donePromise;
      const ext = chosenMime.includes('mp4') ? 'mp4' : 'webm';
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `brivs-ai-launch-ad-${format.replace(':', 'x')}.${ext}`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Video export failed.');
    } finally {
      setIsExporting(false);
    }
  };

  const handleCopy = async (key: 'caption' | 'veo', text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      // Clipboard blocked
    }
  };

  const activeSceneIdx = Math.min(scenes.length - 1, Math.floor(elapsedSec / 3));

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Video Canvas Preview + Export Controls */}
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                15-Second Launch Ad Preview
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Exports ready for TikTok, Reels, Shorts, or X
              </p>
            </div>
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
              {(['9:16', '16:9'] as const).map((ratio) => (
                <button
                  key={ratio}
                  type="button"
                  disabled={isExporting}
                  onClick={() => {
                    setFormat(ratio);
                    setElapsedSec(0);
                  }}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    format === ratio
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {ratio === '9:16' ? '9:16 Vertical' : '16:9 Wide'}
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-xl bg-slate-950 border border-slate-800 p-3 flex items-center justify-center">
            <canvas
              ref={canvasRef}
              width={dims.w}
              height={dims.h}
              className={`rounded-lg shadow-lg ${
                format === '9:16' ? 'max-h-[420px] w-auto' : 'w-full h-auto'
              }`}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={isExporting}
                onClick={() => setIsPlaying((p) => !p)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                {isPlaying ? (
                  <>
                    <Pause className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Pause</span>
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Play</span>
                  </>
                )}
              </button>
              <button
                type="button"
                disabled={isExporting}
                onClick={() => {
                  setElapsedSec(0);
                  setIsPlaying(true);
                }}
                aria-label="Restart preview"
                className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>

            <button
              type="button"
              disabled={isExporting}
              onClick={() => void handleExportVideo()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-medium hover:bg-blue-700 disabled:opacity-60 transition-colors whitespace-nowrap"
            >
              {isExporting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  <span className="font-mono tabular-nums">Rendering {exportProgress}%</span>
                </>
              ) : (
                <>
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Render &amp; Download Video</span>
                </>
              )}
            </button>
          </div>

          {errorMsg && (
            <div className="rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/60 px-3 py-2 text-xs text-red-700 dark:text-red-300">
              {errorMsg}
            </div>
          )}
        </div>

        {/* Scene Script Editor + AI Social Copy */}
        <div className="lg:col-span-7 space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  5-Scene Storyboard (3s per scene)
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Customize any line or let BRIVS AI punch up your ad hook
                </p>
              </div>
              <div className="flex items-center gap-2">
                <label htmlFor="ad-cta-url" className="text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                  Your Link:
                </label>
                <input
                  id="ad-cta-url"
                  type="text"
                  value={ctaUrl}
                  onChange={(e) => setCtaUrl(e.target.value)}
                  className="w-44 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1 text-xs font-mono text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="space-y-2.5">
              {scenes.map((scene, idx) => {
                const active = activeSceneIdx === idx;
                return (
                  <div
                    key={scene.visualType}
                    onClick={() => setElapsedSec(idx * 3 + 0.1)}
                    className={`rounded-xl border p-3.5 transition-colors cursor-pointer space-y-2 ${
                      active
                        ? 'border-blue-600/70 bg-blue-50/40 dark:bg-blue-950/20'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/60 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-blue-600 dark:text-blue-400 font-mono">
                        Scene {idx + 1} · {idx * 3}–{(idx + 1) * 3}s
                      </span>
                      <button
                        type="button"
                        disabled={rewritingIndex !== null}
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleRewriteScene(idx);
                        }}
                        className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 disabled:opacity-50 whitespace-nowrap"
                      >
                        {rewritingIndex === idx ? (
                          <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                        ) : (
                          <Sparkles className="w-3 h-3" aria-hidden="true" />
                        )}
                        <span>AI Punch Up</span>
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <input
                        type="text"
                        value={scene.kicker}
                        onChange={(e) => updateScene(idx, { kicker: e.target.value })}
                        placeholder="Kicker"
                        className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                      />
                      <input
                        type="text"
                        value={scene.headline}
                        onChange={(e) => updateScene(idx, { headline: e.target.value })}
                        placeholder="Headline"
                        className="sm:col-span-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <input
                      type="text"
                      value={scene.subline}
                      onChange={(e) => updateScene(idx, { subline: e.target.value })}
                      placeholder="Supporting line"
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-700 dark:text-slate-300"
                    />
                  </div>
                );
              })}
            </div>
          </div>

          {/* Ready-to-Post Social Caption & Veo Prompt */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Post Caption (TikTok / IG / X)
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopy('caption', SOCIAL_CAPTION)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap"
                >
                  {copiedKey === 'caption' ? (
                    <Check className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  <span>{copiedKey === 'caption' ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
              <pre className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-400 whitespace-pre-wrap font-sans max-h-40 overflow-y-auto">
                {SOCIAL_CAPTION}
              </pre>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                  <Film className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" aria-hidden="true" />
                  <span>Cinematic B-Roll Prompt (Veo / Sora)</span>
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopy('veo', VEO_AD_PROMPT)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap"
                >
                  {copiedKey === 'veo' ? (
                    <Check className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  <span>{copiedKey === 'veo' ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
              <pre className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-400 whitespace-pre-wrap font-sans max-h-40 overflow-y-auto">
                {VEO_AD_PROMPT}
              </pre>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
