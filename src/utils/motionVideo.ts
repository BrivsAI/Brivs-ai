export type VideoAspectRatio = '16:9' | '9:16' | '1:1';

export type MotionStyle = 'zoom-in' | 'zoom-out' | 'pan-left' | 'pan-right';

export interface StoryboardScene {
  kicker: string;
  headline: string;
  subline: string;
  durationSec: number;
  motionStyle: MotionStyle;
  accent: 'bars' | 'orbit' | 'grid' | 'pulse' | 'spark';
}

export interface VideoStoryboard {
  title: string;
  aspectRatio: VideoAspectRatio;
  palette: {
    bgStart: string;
    bgEnd: string;
    accent: string;
    accentSecondary: string;
    text: string;
    muted: string;
  };
  scenes: StoryboardScene[];
}

export interface RenderedVideoResult {
  blob: Blob;
  url: string;
  mimeType: string;
  extension: 'mp4' | 'webm';
  width: number;
  height: number;
  durationSec: number;
  storyboard: VideoStoryboard;
}

export function resolveVideoDimensions(aspect: VideoAspectRatio): { width: number; height: number } {
  if (aspect === '9:16') return { width: 720, height: 1280 };
  if (aspect === '1:1') return { width: 720, height: 720 };
  return { width: 1280, height: 720 };
}

function clampText(value: unknown, maxLen: number, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const cleaned = value.replace(/\s+/g, ' ').trim();
  if (!cleaned) return fallback;
  return cleaned.length > maxLen ? `${cleaned.slice(0, maxLen - 1).trim()}…` : cleaned;
}

function safeHex(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  return /^#[0-9a-fA-F]{6}$/.test(trimmed) ? trimmed : fallback;
}

const VALID_MOTIONS: MotionStyle[] = ['zoom-in', 'zoom-out', 'pan-left', 'pan-right'];
const VALID_ACCENTS: StoryboardScene['accent'][] = ['bars', 'orbit', 'grid', 'pulse', 'spark'];

export function normalizeStoryboard(
  raw: Partial<VideoStoryboard> | null | undefined,
  prompt: string,
  aspectRatio: VideoAspectRatio
): VideoStoryboard {
  const defaultPalette = {
    bgStart: '#0B1120',
    bgEnd: '#172554',
    accent: '#3B82F6',
    accentSecondary: '#38BDF8',
    text: '#F8FAFC',
    muted: '#CBD5E1',
  };

  const rawPalette = raw?.palette;
  const palette = {
    bgStart: safeHex(rawPalette?.bgStart, defaultPalette.bgStart),
    bgEnd: safeHex(rawPalette?.bgEnd, defaultPalette.bgEnd),
    accent: safeHex(rawPalette?.accent, defaultPalette.accent),
    accentSecondary: safeHex(rawPalette?.accentSecondary, defaultPalette.accentSecondary),
    text: safeHex(rawPalette?.text, defaultPalette.text),
    muted: safeHex(rawPalette?.muted, defaultPalette.muted),
  };

  const rawScenes = Array.isArray(raw?.scenes) ? raw.scenes : [];
  const scenes: StoryboardScene[] = rawScenes
    .slice(0, 5)
    .map((s, idx) => {
      const durNum = Number(s?.durationSec);
      const durationSec = Number.isFinite(durNum) ? Math.min(6, Math.max(2, Math.round(durNum * 10) / 10)) : 3;
      const motion = VALID_MOTIONS.includes(s?.motionStyle as MotionStyle)
        ? (s!.motionStyle as MotionStyle)
        : VALID_MOTIONS[idx % VALID_MOTIONS.length];
      const accent = VALID_ACCENTS.includes(s?.accent as StoryboardScene['accent'])
        ? (s!.accent as StoryboardScene['accent'])
        : VALID_ACCENTS[idx % VALID_ACCENTS.length];
      return {
        kicker: clampText(s?.kicker, 36, `Scene ${idx + 1}`),
        headline: clampText(s?.headline, 72, clampText(prompt, 64, 'Highlight')),
        subline: clampText(s?.subline, 110, ''),
        durationSec,
        motionStyle: motion,
        accent,
      };
    })
    .filter((s) => s.headline.length > 0);

  if (scenes.length === 0) {
    return buildFallbackStoryboard(prompt, aspectRatio);
  }

  return {
    title: clampText(raw?.title, 60, clampText(prompt, 48, 'Motion Video')),
    aspectRatio,
    palette,
    scenes,
  };
}

export function buildFallbackStoryboard(prompt: string, aspectRatio: VideoAspectRatio): VideoStoryboard {
  const clean = clampText(prompt, 56, 'Your Story');
  return {
    title: clean,
    aspectRatio,
    palette: {
      bgStart: '#0B1120',
      bgEnd: '#1E293B',
      accent: '#2563EB',
      accentSecondary: '#38BDF8',
      text: '#F8FAFC',
      muted: '#CBD5E1',
    },
    scenes: [
      {
        kicker: 'Overview',
        headline: clean,
        subline: 'Built in seconds with smooth motion graphics.',
        durationSec: 3,
        motionStyle: 'zoom-in',
        accent: 'orbit',
      },
      {
        kicker: 'Key Focus',
        headline: 'Clarity, pacing, and visual impact.',
        subline: 'Clean typography and subtle animated depth.',
        durationSec: 3,
        motionStyle: 'pan-right',
        accent: 'bars',
      },
      {
        kicker: 'Finish',
        headline: 'Ready to share anywhere.',
        subline: 'Exported straight from BRIVS AI.',
        durationSec: 3,
        motionStyle: 'zoom-out',
        accent: 'spark',
      },
    ],
  };
}

export function pickSupportedRecorderMime(): { mimeType: string; extension: 'mp4' | 'webm' } {
  if (typeof MediaRecorder === 'undefined') {
    return { mimeType: 'video/webm', extension: 'webm' };
  }
  const candidates: Array<{ mimeType: string; extension: 'mp4' | 'webm' }> = [
    { mimeType: 'video/mp4;codecs=avc1.42E01E', extension: 'mp4' },
    { mimeType: 'video/mp4', extension: 'mp4' },
    { mimeType: 'video/webm;codecs=vp9', extension: 'webm' },
    { mimeType: 'video/webm;codecs=vp8', extension: 'webm' },
    { mimeType: 'video/webm', extension: 'webm' },
  ];
  for (const c of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(c.mimeType)) return c;
    } catch {
      // Ignore browser check errors
    }
  }
  return { mimeType: 'video/webm', extension: 'webm' };
}

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function drawSceneMotif(
  ctx: CanvasRenderingContext2D,
  scene: StoryboardScene,
  width: number,
  height: number,
  localT: number,
  accent: string,
  accentSecondary: string
) {
  ctx.save();
  const minDim = Math.min(width, height);
  const drift = (localT - 0.5) * 40;

  if (scene.accent === 'orbit') {
    ctx.strokeStyle = `${accentSecondary}33`;
    ctx.lineWidth = Math.max(2, minDim * 0.004);
    for (let i = 1; i <= 3; i++) {
      ctx.beginPath();
      ctx.arc(width * 0.5 + drift * i * 0.25, height * 0.5, minDim * (0.18 + i * 0.11 + localT * 0.025), 0, Math.PI * 2);
      ctx.stroke();
    }
  } else if (scene.accent === 'bars') {
    const count = 9;
    const barW = Math.max(8, width * 0.032);
    const gap = barW * 0.9;
    const startX = width * 0.5 - ((count * barW + (count - 1) * gap) / 2);
    for (let i = 0; i < count; i++) {
      const wave = 0.45 + 0.55 * Math.sin(localT * Math.PI * 1.8 + i * 0.7);
      const barH = minDim * (0.09 + 0.22 * wave);
      ctx.fillStyle = i % 2 === 0 ? `${accent}30` : `${accentSecondary}24`;
      ctx.beginPath();
      ctx.roundRect(startX + i * (barW + gap), height * 0.88 - barH, barW, barH, barW / 2);
      ctx.fill();
    }
  } else if (scene.accent === 'grid') {
    const step = Math.round(minDim * 0.09);
    ctx.strokeStyle = `${accentSecondary}18`;
    ctx.lineWidth = 1;
    const offsetX = (localT * step * 0.5) % step;
    for (let x = -step; x < width + step; x += step) {
      ctx.beginPath();
      ctx.moveTo(x + offsetX, 0);
      ctx.lineTo(x + offsetX, height);
      ctx.stroke();
    }
    for (let y = 0; y < height; y += step) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }
  } else if (scene.accent === 'pulse') {
    const r = minDim * (0.16 + localT * 0.28);
    const grad = ctx.createRadialGradient(width * 0.5, height * 0.46, 0, width * 0.5, height * 0.46, r);
    grad.addColorStop(0, `${accent}44`);
    grad.addColorStop(0.6, `${accentSecondary}1A`);
    grad.addColorStop(1, 'transparent');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(width * 0.5, height * 0.46, r, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // spark
    const points = 12;
    for (let i = 0; i < points; i++) {
      const angle = (i / points) * Math.PI * 2 + localT * 0.6;
      const dist = minDim * (0.22 + (i % 3) * 0.09);
      const px = width * 0.5 + Math.cos(angle) * dist;
      const py = height * 0.5 + Math.sin(angle) * dist * 0.65;
      ctx.fillStyle = i % 2 === 0 ? `${accentSecondary}55` : `${accent}44`;
      ctx.beginPath();
      ctx.arc(px, py, Math.max(2.5, minDim * (0.004 + (i % 2) * 0.003)), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.restore();
}

function drawMotionImageBackground(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  width: number,
  height: number,
  localT: number,
  motion: MotionStyle
) {
  const imgRatio = img.naturalWidth / Math.max(1, img.naturalHeight);
  const canvasRatio = width / Math.max(1, height);
  let drawW = width;
  let drawH = height;
  if (imgRatio > canvasRatio) {
    drawH = height;
    drawW = height * imgRatio;
  } else {
    drawW = width;
    drawH = width / imgRatio;
  }

  const eased = localT < 0.5 ? 2 * localT * localT : 1 - Math.pow(-2 * localT + 2, 2) / 2;
  const scale =
    motion === 'zoom-in'
      ? 1.02 + eased * 0.1
      : motion === 'zoom-out'
      ? 1.12 - eased * 0.1
      : 1.08;
  const panX =
    motion === 'pan-left'
      ? (0.5 - eased) * width * 0.06
      : motion === 'pan-right'
      ? (eased - 0.5) * width * 0.06
      : 0;

  const w = drawW * scale;
  const h = drawH * scale;
  ctx.drawImage(img, (width - w) / 2 + panX, (height - h) / 2, w, h);
}

export async function renderMotionVideo(options: {
  storyboard: VideoStoryboard;
  backgroundImageSrc?: string;
  onProgress?: (pct: number) => void;
  signal?: AbortSignal;
}): Promise<RenderedVideoResult> {
  const { storyboard, backgroundImageSrc, onProgress, signal } = options;
  const { width, height } = resolveVideoDimensions(storyboard.aspectRatio);
  const isVertical = height > width;
  const fps = 30;
  const totalSec = storyboard.scenes.reduce((acc, s) => acc + s.durationSec, 0);

  let bgImg: HTMLImageElement | null = null;
  if (backgroundImageSrc) {
    bgImg = await new Promise<HTMLImageElement | null>((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = backgroundImageSrc;
    });
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas rendering is unavailable in this browser.');

  if (typeof MediaRecorder === 'undefined' || typeof canvas.captureStream !== 'function') {
    throw new Error('This browser does not support in-browser video export. Try Chrome, Edge, or Firefox.');
  }

  const { mimeType, extension } = pickSupportedRecorderMime();
  const stream = canvas.captureStream(fps);
  let recorder: MediaRecorder;
  let actualMime = mimeType;
  try {
    recorder = new MediaRecorder(stream, {
      mimeType,
      videoBitsPerSecond: isVertical || width === 720 ? 3_000_000 : 4_200_000,
    });
  } catch {
    recorder = new MediaRecorder(stream);
    actualMime = recorder.mimeType || 'video/webm';
  }

  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };

  const stopPromise = new Promise<Blob>((resolve, reject) => {
    recorder.onstop = () => resolve(new Blob(chunks, { type: actualMime }));
    recorder.onerror = () => reject(new Error('Video recording failed.'));
  });

  const renderAtTime = (elapsedSec: number) => {
    let cursor = 0;
    let sceneIdx = storyboard.scenes.length - 1;
    let localSec = 0;
    for (let i = 0; i < storyboard.scenes.length; i++) {
      const dur = storyboard.scenes[i].durationSec;
      if (elapsedSec <= cursor + dur || i === storyboard.scenes.length - 1) {
        sceneIdx = i;
        localSec = Math.max(0, Math.min(dur, elapsedSec - cursor));
        break;
      }
      cursor += dur;
    }

    const scene = storyboard.scenes[sceneIdx];
    const localT = localSec / Math.max(0.1, scene.durationSec);
    const enterEase = 1 - Math.pow(1 - Math.min(1, localSec / 0.45), 3);
    const exitAlpha = scene.durationSec - localSec < 0.35 ? Math.max(0, (scene.durationSec - localSec) / 0.35) : 1;
    const textAlpha = Math.min(enterEase, exitAlpha);

    // Background gradient or animated photo
    if (bgImg) {
      drawMotionImageBackground(ctx, bgImg, width, height, localT, scene.motionStyle);
      const overlay = ctx.createLinearGradient(0, 0, 0, height);
      overlay.addColorStop(0, 'rgba(9,13,24,0.30)');
      overlay.addColorStop(0.48, 'rgba(9,13,24,0.56)');
      overlay.addColorStop(1, 'rgba(9,13,24,0.84)');
      ctx.fillStyle = overlay;
      ctx.fillRect(0, 0, width, height);
    } else {
      const bgGrad = ctx.createLinearGradient(
        width * (0.1 + localT * 0.2),
        0,
        width * (0.9 - localT * 0.15),
        height
      );
      bgGrad.addColorStop(0, storyboard.palette.bgStart);
      bgGrad.addColorStop(1, storyboard.palette.bgEnd);
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, width, height);

      // Soft ambient corner glow
      const glow = ctx.createRadialGradient(
        width * (0.25 + 0.5 * localT),
        height * 0.32,
        0,
        width * (0.25 + 0.5 * localT),
        height * 0.32,
        Math.max(width, height) * 0.55
      );
      glow.addColorStop(0, `${storyboard.palette.accent}38`);
      glow.addColorStop(1, 'transparent');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, width, height);

      drawSceneMotif(
        ctx,
        scene,
        width,
        height,
        localT,
        storyboard.palette.accent,
        storyboard.palette.accentSecondary
      );
    }

    // Typography layout
    const padX = isVertical ? width * 0.1 : width * 0.12;
    const maxTextWidth = width - padX * 2;
    const centerX = width / 2;
    const yOffset = (1 - enterEase) * 28;

    ctx.save();
    ctx.globalAlpha = textAlpha;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // Kicker
    const kickerSize = Math.round(Math.min(width, height) * (isVertical ? 0.032 : 0.028));
    ctx.font = `600 ${kickerSize}px system-ui, -apple-system, sans-serif`;
    ctx.fillStyle = storyboard.palette.accentSecondary;
    const kickerText = scene.kicker.toUpperCase();
    const headlineSize = Math.round(Math.min(width, height) * (isVertical ? 0.072 : 0.074));
    ctx.font = `700 ${headlineSize}px system-ui, -apple-system, sans-serif`;
    const headlineLines = wrapLines(ctx, scene.headline, maxTextWidth).slice(0, 3);
    const headlineLineH = headlineSize * 1.15;

    const subSize = Math.round(Math.min(width, height) * (isVertical ? 0.034 : 0.032));
    ctx.font = `400 ${subSize}px system-ui, -apple-system, sans-serif`;
    const subLines = scene.subline ? wrapLines(ctx, scene.subline, maxTextWidth * 0.92).slice(0, 2) : [];
    const subLineH = subSize * 1.38;

    const blockHeight =
      kickerSize * 1.8 + headlineLines.length * headlineLineH + (subLines.length ? subLines.length * subLineH + 22 : 0);
    let cursorY = height * (bgImg ? 0.62 : 0.5) - blockHeight / 2 + yOffset;

    // Draw kicker
    ctx.font = `600 ${kickerSize}px system-ui, -apple-system, sans-serif`;
    ctx.fillStyle = storyboard.palette.accentSecondary;
    ctx.fillText(kickerText, centerX, cursorY);
    cursorY += kickerSize * 2.1;

    // Draw headline
    ctx.font = `700 ${headlineSize}px system-ui, -apple-system, sans-serif`;
    ctx.fillStyle = storyboard.palette.text;
    for (const line of headlineLines) {
      ctx.fillText(line, centerX, cursorY);
      cursorY += headlineLineH;
    }

    // Draw subline
    if (subLines.length) {
      cursorY += 16;
      ctx.font = `400 ${subSize}px system-ui, -apple-system, sans-serif`;
      ctx.fillStyle = storyboard.palette.muted;
      for (const line of subLines) {
        ctx.fillText(line, centerX, cursorY);
        cursorY += subLineH;
      }
    }

    ctx.restore();

    // Subtle progress bar at bottom
    const barH = Math.max(4, height * 0.006);
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.fillRect(0, height - barH, width, barH);
    ctx.fillStyle = storyboard.palette.accentSecondary;
    ctx.fillRect(0, height - barH, width * Math.min(1, elapsedSec / Math.max(0.1, totalSec)), barH);

    // Subtle scene dots top center
    const dotY = Math.round(height * 0.055);
    const dotCount = storyboard.scenes.length;
    const dotGap = 14;
    const startDotX = width / 2 - ((dotCount - 1) * dotGap) / 2;
    for (let i = 0; i < dotCount; i++) {
      ctx.fillStyle = i === sceneIdx ? storyboard.palette.text : 'rgba(255,255,255,0.32)';
      ctx.beginPath();
      ctx.arc(startDotX + i * dotGap, dotY, i === sceneIdx ? 4.5 : 3, 0, Math.PI * 2);
      ctx.fill();
    }
  };

  renderAtTime(0);
  recorder.start(120);

  const startedAt = performance.now();
  await new Promise<void>((resolve, reject) => {
    const tick = () => {
      if (signal?.aborted) {
        try {
          recorder.stop();
        } catch {
          // ignore
        }
        stream.getTracks().forEach((t) => t.stop());
        reject(new DOMException('Video rendering canceled.', 'AbortError'));
        return;
      }
      const elapsedSec = (performance.now() - startedAt) / 1000;
      renderAtTime(elapsedSec);
      onProgress?.(Math.min(99, Math.round((elapsedSec / Math.max(0.1, totalSec)) * 100)));
      if (elapsedSec >= totalSec) {
        resolve();
        return;
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });

  onProgress?.(100);
  if (recorder.state !== 'inactive') {
    recorder.stop();
  }
  const blob = await stopPromise;
  stream.getTracks().forEach((t) => t.stop());
  const url = URL.createObjectURL(blob);

  return {
    blob,
    url,
    mimeType,
    extension,
    width,
    height,
    durationSec: totalSec,
    storyboard,
  };
}

/**
 * Extracts a compact JPEG contact sheet (up to 6 evenly spaced keyframes) from any
 * user-attached video so AI models can inspect visual content reliably even for large files.
 */
export async function extractVideoContactSheet(file: File): Promise<{
  base64: string;
  mimeType: string;
  previewUrl: string;
  durationSec: number;
  width: number;
  height: number;
}> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.src = objectUrl;

    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error('Could not read video metadata.')), 10_000);
      video.onloadedmetadata = () => {
        window.clearTimeout(timer);
        resolve();
      };
      video.onerror = () => {
        window.clearTimeout(timer);
        reject(new Error('Unsupported video codec. Try MP4 or WebM.'));
      };
    });

    const durationSec = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 1;
    const width = video.videoWidth || 640;
    const height = video.videoHeight || 360;
    const frameCount = durationSec < 2 ? 2 : durationSec < 6 ? 4 : 6;
    const cols = frameCount <= 2 ? 2 : 3;
    const rows = Math.ceil(frameCount / cols);
    const tileW = 360;
    const tileH = Math.max(180, Math.min(360, Math.round(tileW * (height / Math.max(1, width)))));

    const canvas = document.createElement('canvas');
    canvas.width = cols * tileW;
    canvas.height = rows * tileH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable.');
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    for (let i = 0; i < frameCount; i++) {
      const targetTime = Math.min(
        Math.max(0.05, durationSec - 0.1),
        (durationSec * (i + 0.5)) / frameCount
      );
      await new Promise<void>((resolve) => {
        const timer = window.setTimeout(resolve, 2500);
        video.onseeked = () => {
          window.clearTimeout(timer);
          resolve();
        };
        video.currentTime = targetTime;
      });
      const col = i % cols;
      const row = Math.floor(i / cols);
      const x = col * tileW;
      const y = row * tileH;
      ctx.drawImage(video, x, y, tileW, tileH);

      // Small timestamp label on frame corner
      const mins = Math.floor(targetTime / 60);
      const secs = Math.floor(targetTime % 60);
      const label = `${mins}:${secs.toString().padStart(2, '0')}`;
      ctx.fillStyle = 'rgba(0,0,0,0.65)';
      ctx.fillRect(x + 8, y + tileH - 26, 48, 20);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '600 12px monospace';
      ctx.fillText(label, x + 16, y + tileH - 12);
    }

    const previewUrl = canvas.toDataURL('image/jpeg', 0.82);
    const commaIdx = previewUrl.indexOf(',');
    return {
      base64: commaIdx >= 0 ? previewUrl.slice(commaIdx + 1) : '',
      mimeType: 'image/jpeg',
      previewUrl,
      durationSec: Math.round(durationSec * 10) / 10,
      width,
      height,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
