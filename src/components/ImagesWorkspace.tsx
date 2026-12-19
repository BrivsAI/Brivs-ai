import React, { useEffect, useState } from 'react';
import {
  Download,
  Film,
  Image as ImageIcon,
  Loader2,
  MessageSquare,
  Sparkles,
  Trash2,
  Wand2,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { authFetch } from '../utils/apiClient';
import { PromoVideoAdStudio } from './PromoVideoAdStudio';

interface GeneratedArtwork {
  id: string;
  prompt: string;
  mode: 'graphic' | 'photo';
  style: string;
  palette: string;
  aspectRatio: string;
  kind: 'svg' | 'raster';
  svg?: string;
  dataUrl?: string;
  width: number;
  height: number;
  createdAtLabel: string;
}

const GALLERY_STORAGE_KEY = 'brivs_image_gallery_v1';

const STYLE_PRESETS = [
  'Brand Logo & Mark',
  'Apparel & Product Concept',
  'Editorial Illustration',
  'Social Banner & Poster',
  'Market Infographic',
];

const PALETTE_PRESETS = [
  'Deep slate, electric blue, crisp white, subtle gold',
  'Midnight obsidian, warm amber, bone white',
  'Emerald green, charcoal carbon, silver mist',
  'Warm terracotta, cream paper, espresso ink',
  'Monochrome studio black, cool gray, pure white',
];

const ASPECT_OPTIONS: Array<{ value: string; label: string }> = [
  { value: '1:1', label: '1:1 Square' },
  { value: '16:9', label: '16:9 Wide' },
  { value: '4:3', label: '4:3 Classic' },
  { value: '9:16', label: '9:16 Vertical' },
];

function svgToDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function loadGallery(): GeneratedArtwork[] {
  try {
    const raw = localStorage.getItem(GALLERY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as GeneratedArtwork[]) : [];
  } catch {
    return [];
  }
}

export function ImagesWorkspace() {
  const {
    pendingImagePrompt,
    setPendingImagePrompt,
    personalProfile,
    incrementUsage,
    launchChatWithPrompt,
  } = useWorkspace();

  const [studioTab, setStudioTab] = useState<'images' | 'video'>('images');
  const [mode, setMode] = useState<'graphic' | 'photo'>('graphic');
  const [prompt, setPrompt] = useState('');
  const [style, setStyle] = useState(STYLE_PRESETS[0]);
  const [palette, setPalette] = useState(PALETTE_PRESETS[0]);
  const [aspectRatio, setAspectRatio] = useState('1:1');

  const [gallery, setGallery] = useState<GeneratedArtwork[]>(() => loadGallery());
  const [activeId, setActiveId] = useState<string | null>(() => loadGallery()[0]?.id ?? null);
  const [remixInstruction, setRemixInstruction] = useState('');

  const [isEnhancing, setIsEnhancing] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const activeArtwork = gallery.find((item) => item.id === activeId) ?? gallery[0] ?? null;

  useEffect(() => {
    if (pendingImagePrompt) {
      setPrompt(pendingImagePrompt);
      setPendingImagePrompt(null);
      setErrorMsg(null);
    }
  }, [pendingImagePrompt, setPendingImagePrompt]);

  useEffect(() => {
    try {
      localStorage.setItem(GALLERY_STORAGE_KEY, JSON.stringify(gallery.slice(0, 12)));
    } catch {
      // Ignore storage quota limits for large raster images
    }
  }, [gallery]);

  const fillExample = () => {
    setMode('graphic');
    setStyle('Brand Logo & Mark');
    setPalette('Deep slate, electric blue, crisp white, subtle gold');
    setAspectRatio('1:1');
    setPrompt(
      'A sleek geometric emblem for BRIVS Studio featuring crisp architectural lines, layered radial lighting, and balanced symmetry on a dark slate badge'
    );
    setErrorMsg(null);
  };

  const handleEnhancePrompt = async () => {
    if (!prompt.trim()) {
      setErrorMsg('Enter a short idea first so BRIVS AI can expand it.');
      return;
    }
    setErrorMsg(null);
    setIsEnhancing(true);
    try {
      const res = await authFetch('/api/ai/enhance-prompt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          idea: prompt,
          style,
          mode,
        }),
      });
      const data = (await res.json()) as { enhancedPrompt?: string; error?: string };
      if (!res.ok) throw new Error(data.error || 'Could not enhance prompt.');
      if (data.enhancedPrompt) {
        setPrompt(data.enhancedPrompt);
      }
      await incrementUsage('message');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to enhance prompt.');
    } finally {
      setIsEnhancing(false);
    }
  };

  const runImageGeneration = async (targetPrompt: string) => {
    const cleanPrompt = targetPrompt.trim();
    if (!cleanPrompt) {
      setErrorMsg('Describe what you want to create.');
      return;
    }
    setErrorMsg(null);
    setIsGenerating(true);

    try {
      const res = await authFetch('/api/ai/generate-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: cleanPrompt,
          mode,
          style,
          aspectRatio,
          palette,
          personalization: personalProfile,
        }),
      });
      const data = (await res.json()) as {
        kind?: 'svg' | 'raster';
        svg?: string;
        dataUrl?: string;
        width?: number;
        height?: number;
        aspectRatio?: string;
        error?: string;
      };

      if (!res.ok) {
        throw new Error(data.error || 'Image generation failed.');
      }

      const item: GeneratedArtwork = {
        id: `img_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        prompt: cleanPrompt,
        mode,
        style,
        palette,
        aspectRatio: data.aspectRatio || aspectRatio,
        kind: data.kind === 'raster' ? 'raster' : 'svg',
        svg: data.svg,
        dataUrl: data.dataUrl,
        width: data.width || 1024,
        height: data.height || 1024,
        createdAtLabel: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };

      setGallery((prev) => [item, ...prev].slice(0, 12));
      setActiveId(item.id);
      await incrementUsage('analysis');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to generate image right now.');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    await runImageGeneration(prompt);
  };

  const handleRemix = async (overrideInstruction?: string) => {
    if (!activeArtwork) return;
    const tweak = (overrideInstruction ?? remixInstruction).trim();
    if (!tweak) return;
    const mergedPrompt = `${activeArtwork.prompt}. Variation: ${tweak}`;
    setPrompt(mergedPrompt);
    setRemixInstruction('');
    await runImageGeneration(mergedPrompt);
  };

  const handleDownloadSvg = (item: GeneratedArtwork) => {
    if (!item.svg) return;
    const blob = new Blob([item.svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `brivs-artwork-${item.id}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadPng = async (item: GeneratedArtwork) => {
    if (item.kind === 'raster' && item.dataUrl) {
      const a = document.createElement('a');
      a.href = item.dataUrl;
      a.download = `brivs-photo-${item.id}.png`;
      a.click();
      return;
    }

    if (!item.svg) return;
    try {
      const img = new Image();
      const url = svgToDataUrl(item.svg);
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('Failed to rasterize SVG'));
        img.src = url;
      });
      const scale = 2;
      const canvas = document.createElement('canvas');
      canvas.width = item.width * scale;
      canvas.height = item.height * scale;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const pngUrl = canvas.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = pngUrl;
      a.download = `brivs-graphic-${item.id}.png`;
      a.click();
    } catch {
      setErrorMsg('Could not export PNG from this vector graphic. Try Download SVG instead.');
    }
  };

  const handleDeleteArtwork = (id: string) => {
    setGallery((prev) => {
      const next = prev.filter((item) => item.id !== id);
      if (activeId === id) {
        setActiveId(next[0]?.id ?? null);
      }
      return next;
    });
  };

  return (
    <div className="max-w-6xl mx-auto px-6 py-8 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1.5">
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
            Image &amp; Ad Studio
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            {studioTab === 'images'
              ? 'Create downloadable PNG & SVG graphics right away at $0 with Groq or OpenRouter, or render raster diffusion photos with OpenRouter credits or HF_TOKEN.'
              : 'Preview, customize, and export a 15-second launch promo video ad ready for TikTok, Reels, Shorts, or X.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
            <button
              type="button"
              onClick={() => setStudioTab('images')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                studioTab === 'images'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <ImageIcon className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Image Generator</span>
            </button>
            <button
              type="button"
              onClick={() => setStudioTab('video')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                studioTab === 'video'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <Film className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Promo Video Ad</span>
            </button>
          </div>

          {studioTab === 'images' && (
            <button
              type="button"
              onClick={fillExample}
              className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              Try Example: Brand Mark
            </button>
          )}
        </div>
      </div>

      {studioTab === 'video' ? (
        <PromoVideoAdStudio />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Controls Panel */}
        <form
          onSubmit={handleGenerate}
          className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
        >
          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-slate-600 dark:text-slate-400">
              Creation Engine
            </span>
            <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
              <button
                type="button"
                onClick={() => setMode('graphic')}
                className={`px-3 py-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                  mode === 'graphic'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                AI Graphic · $0 Ready
              </button>
              <button
                type="button"
                onClick={() => setMode('photo')}
                className={`px-3 py-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                  mode === 'photo'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                AI Photo · OpenRouter / HF
              </button>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {mode === 'graphic'
                ? 'Uses Groq/OpenRouter/Gemini vector craft and exports high-res PNG & SVG files.'
                : 'Uses HF_TOKEN (FLUX.1-schnell) or OPENROUTER_API_KEY (FLUX / Seedream with credits).'}
            </p>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label htmlFor="image-prompt" className="block text-sm font-medium text-slate-800 dark:text-slate-200">
                What do you want to see?
              </label>
              <button
                type="button"
                onClick={() => void handleEnhancePrompt()}
                disabled={isEnhancing || !prompt.trim()}
                className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline disabled:opacity-50 whitespace-nowrap"
              >
                {isEnhancing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Wand2 className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>Enhance Prompt</span>
              </button>
            </div>
            <textarea
              id="image-prompt"
              rows={4}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="e.g. Clean streetwear hoodie graphic with bold geometric sun emblem and crisp linework"
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="image-style" className="block text-xs font-medium text-slate-600 dark:text-slate-400">
              Visual Style
            </label>
            <select
              id="image-style"
              value={style}
              onChange={(e) => setStyle(e.target.value)}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              {STYLE_PRESETS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="image-palette" className="block text-xs font-medium text-slate-600 dark:text-slate-400">
              Color Direction
            </label>
            <select
              id="image-palette"
              value={palette}
              onChange={(e) => setPalette(e.target.value)}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              {PALETTE_PRESETS.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-slate-600 dark:text-slate-400">
              Aspect Ratio
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
              {ASPECT_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setAspectRatio(opt.value)}
                  className={`px-2 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
                    aspectRatio === opt.value
                      ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  {opt.value}
                </button>
              ))}
            </div>
          </div>

          {errorMsg && (
            <p role="alert" className="text-sm text-red-600 dark:text-red-400">
              {errorMsg}
            </p>
          )}

          <button
            type="submit"
            disabled={isGenerating}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 disabled:opacity-60 transition-colors whitespace-nowrap"
          >
            {isGenerating ? (
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            ) : (
              <Sparkles className="w-4 h-4" aria-hidden="true" />
            )}
            <span>{isGenerating ? 'Creating Artwork...' : 'Generate Image'}</span>
          </button>
        </form>

        {/* Right Preview & Recent Gallery */}
        <div className="lg:col-span-7 space-y-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            {isGenerating ? (
              <div className="aspect-square max-h-[420px] w-full rounded-lg bg-slate-100 dark:bg-slate-800 flex flex-col items-center justify-center gap-3">
                <Loader2 className="w-6 h-6 animate-spin text-blue-600" aria-hidden="true" />
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  Rendering your {mode === 'graphic' ? 'vector graphic' : 'FLUX image'}...
                </p>
              </div>
            ) : activeArtwork ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {activeArtwork.style} · {activeArtwork.aspectRatio}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {activeArtwork.kind === 'svg' ? 'Vector Graphic' : 'Diffusion Photo'} · {activeArtwork.createdAtLabel}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleDownloadPng(activeArtwork)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-medium hover:bg-blue-700 whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Download PNG</span>
                    </button>
                    {activeArtwork.kind === 'svg' && (
                      <button
                        type="button"
                        onClick={() => handleDownloadSvg(activeArtwork)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                      >
                        <Download className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>SVG</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        launchChatWithPrompt(
                          `I generated a ${activeArtwork.style} image with prompt: "${activeArtwork.prompt}". Suggest 3 ways to iterate on the composition or use it for a client campaign.`
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                    >
                      <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Refine in Chat</span>
                    </button>
                  </div>
                </div>

                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-950 p-4 flex items-center justify-center overflow-hidden">
                  <img
                    src={
                      activeArtwork.kind === 'raster' && activeArtwork.dataUrl
                        ? activeArtwork.dataUrl
                        : svgToDataUrl(activeArtwork.svg || '')
                    }
                    alt={activeArtwork.prompt}
                    className="max-h-[440px] w-auto object-contain rounded"
                  />
                </div>

                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  Prompt: {activeArtwork.prompt}
                </p>

                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      Remix / Iterate This Image
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {[
                        'Higher contrast and dramatic rim lighting',
                        'Dark luxury obsidian and gold palette',
                        'Minimalist geometric flat lines',
                        'Rich layered gradients and texture',
                      ].map((tweak) => (
                        <button
                          key={tweak}
                          type="button"
                          disabled={isGenerating}
                          onClick={() => void handleRemix(tweak)}
                          className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:border-blue-500/60 hover:text-blue-600 dark:hover:text-blue-400 disabled:opacity-50"
                        >
                          {tweak.split(' ').slice(0, 2).join(' ')}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={remixInstruction}
                      onChange={(e) => setRemixInstruction(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void handleRemix();
                        }
                      }}
                      placeholder="e.g. Keep subject, shift lighting to electric cyan and gold..."
                      className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                    <button
                      type="button"
                      disabled={isGenerating || !remixInstruction.trim()}
                      onClick={() => void handleRemix()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium hover:opacity-90 disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      <Wand2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Remix</span>
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <div className="py-16 text-center space-y-3">
                <div className="w-10 h-10 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 flex items-center justify-center mx-auto">
                  <ImageIcon className="w-5 h-5" aria-hidden="true" />
                </div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  No artwork generated yet
                </h2>
                <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                  Describe a logo, product graphic, or banner on the left—or click Try Example—to generate crisp PNG and SVG assets.
                </p>
              </div>
            )}
          </div>

          {gallery.length > 0 && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Recent Studio Creations
                </h3>
                <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                  {gallery.length}/12 saved locally
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                {gallery.map((item) => {
                  const selected = activeArtwork?.id === item.id;
                  const src =
                    item.kind === 'raster' && item.dataUrl
                      ? item.dataUrl
                      : svgToDataUrl(item.svg || '');
                  return (
                    <div
                      key={item.id}
                      className={`group relative rounded-lg border overflow-hidden bg-slate-50 dark:bg-slate-950 ${
                        selected
                          ? 'border-blue-600 ring-1 ring-blue-600'
                          : 'border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setActiveId(item.id)}
                        className="block w-full aspect-square p-2"
                      >
                        <img
                          src={src}
                          alt={item.prompt}
                          className="w-full h-full object-contain"
                        />
                      </button>
                      <button
                        type="button"
                        aria-label="Delete artwork"
                        onClick={() => handleDeleteArtwork(item.id)}
                        className="absolute top-1.5 right-1.5 p-1 rounded bg-white/90 dark:bg-slate-900/90 text-slate-500 hover:text-red-600 opacity-0 group-hover:opacity-100 transition-opacity"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
      )}
    </div>
  );
}
