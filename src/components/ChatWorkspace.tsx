import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUp,
  BookOpen,
  Check,
  CheckSquare,
  Copy,
  Download,
  FileDown,
  FileText,
  Film,
  Image as ImageIcon,
  Loader2,
  Mic,
  MicOff,
  Music,
  Paperclip,
  Play,
  Sparkles,
  Square,
  Upload,
  Volume2,
  Wand2,
  X,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { authFetch } from '../utils/apiClient';
import { sanitizeText } from '../utils/brivsHelpers';
import {
  buildFallbackStoryboard,
  extractVideoContactSheet,
  normalizeStoryboard,
  renderMotionVideo,
  type VideoAspectRatio,
  type VideoStoryboard,
} from '../utils/motionVideo';
import { BrivsLogo } from './BrivsLogo';
import { HomeDashboardSections } from './HomeDashboardSections';
import { MarkdownContent } from './MarkdownContent';

type ComposerMode = 'chat' | 'image' | 'video';

interface ChatAttachment {
  kind: 'image' | 'video' | 'audio' | 'pdf' | 'text';
  name: string;
  mimeType: string;
  sizeLabel: string;
  base64?: string;
  textContent?: string;
  previewUrl?: string;
  videoMeta?: { durationSec: number; width: number; height: number };
}

interface InlineGeneratedChatImage {
  prompt: string;
  kind: 'svg' | 'raster';
  src: string;
  svg?: string;
  width: number;
  height: number;
}

interface InlineGeneratedVideo {
  prompt: string;
  url: string;
  extension: 'mp4' | 'webm';
  width: number;
  height: number;
  durationSec: number;
  aspectRatio: VideoAspectRatio;
  title: string;
}

const INLINE_IMAGES_STORAGE_KEY = 'brivs_chat_inline_images_v1';
const TEXT_FILE_EXT_RE = /\.(txt|md|markdown|csv|tsv|json|xml|yaml|yml|log|ini|env\.example|ts|tsx|js|jsx|mjs|cjs|py|rb|go|rs|java|kt|swift|sql|html|htm|css|scss|sh)$/i;

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function getTimeGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

function loadInlineImages(): Record<string, InlineGeneratedChatImage> {
  try {
    const raw = localStorage.getItem(INLINE_IMAGES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, InlineGeneratedChatImage>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function isExplicitImageGenerationPrompt(text: string): boolean {
  const lower = text.trim().toLowerCase();
  if (/^(?:(?:can\s+(?:you|u)|please|could\s+you)\s+)?(?:draw|paint|sketch|illustrate)\s+(?:me\s+)?\S+/i.test(lower)) {
    return true;
  }
  if (/^(?:can\s+(?:you|u)|please|could\s+you)?\s*(?:generate|create|make)\s+(?:me\s+)?(?:an?\s+)?(?:image|iamge|picture|pic|photo)\s*\??$/i.test(lower)) {
    return false;
  }
  return /^(?:(?:can\s+(?:you|u)|please|could\s+you)\s+)?(?:generate|create|make|design|render)\s+(?:me\s+)?(?:an?\s+)?(?:image|iamge|picture|pic|photo|logo|illustration|icon|graphic|artwork|banner|poster|emblem|avatar|crest)\b/i.test(
    lower
  );
}

function isExplicitVideoGenerationPrompt(text: string): boolean {
  const lower = text.trim().toLowerCase();
  return /^(?:(?:can\s+(?:you|u)|please|could\s+you)\s+)?(?:generate|create|make|render|build|produce)\s+(?:me\s+)?(?:a|an)?\s*(?:\d+\s*(?:s|sec|second)s?\s+)?(?:short\s+|promo\s+|motion\s+|vertical\s+|social\s+|intro\s+)?(?:video|clip|reel|animation|promo)\b/i.test(
    lower
  );
}

const STARTER_ACTIONS: Array<{ label: string; sub: string; prompt: string; mode?: ComposerMode }> = [
  {
    label: 'Analyze SPY setup',
    sub: 'Trend, levels & RSI',
    prompt: 'Break down what to look for on SPY right now using moving averages, RSI, and key support/resistance levels.',
  },
  {
    label: 'Pre-market checklist',
    sub: 'Risk & execution plan',
    prompt: 'Give me a disciplined 5-point pre-market trading checklist with strict position sizing and stop-loss rules.',
  },
  {
    label: 'Compare NVDA vs AMD',
    sub: 'Momentum & catalysts',
    prompt: 'Compare NVDA and AMD as swing-trade setups: what key catalysts, volatility risks, and price levels matter most?',
  },
  {
    label: 'Plan my day',
    sub: 'Everyday AI assistant',
    prompt: 'Help me build a clean, focused plan for today around my top 3 priorities.',
  },
];

const PROMPT_LIBRARY: Array<{ category: string; title: string; prompt: string; mode?: ComposerMode }> = [
  {
    category: 'Trading',
    title: 'Pre-Market Checklist',
    prompt: 'Give me a disciplined 5-point pre-market checklist for swing trading equities with strict risk rules.',
  },
  {
    category: 'Trading',
    title: 'Trade Post-Mortem',
    prompt: 'Walk me through a structured post-trade review covering entry thesis, execution, risk sizing, and one lesson to keep.',
  },
  {
    category: 'Trading',
    title: 'Risk Sizing Check',
    prompt: 'Explain how to size a trade risking 1% of a $5,000 account with a 4% stop loss and a 2.5R target.',
  },
  {
    category: 'Research',
    title: 'Earnings Game Plan',
    prompt: 'Build a concise pre-earnings checklist covering implied move, key revenue drivers, and post-report scenarios.',
  },
  {
    category: 'Writing',
    title: 'Client Proposal Email',
    prompt: 'Draft a concise proposal follow-up email that summarizes scope, timeline, and next step cleanly.',
  },
  {
    category: 'Visuals',
    title: 'Clean Chart Graphic',
    prompt: 'Create a minimalist geometric crest logo with deep navy, gold, and crisp white accents.',
    mode: 'image',
  },
];

export function ChatWorkspace() {
  const {
    conversations,
    activeConversationId,
    saveConversationTurn,
    saveWorkflow,
    setActiveView,
    pendingChatPrompt,
    setPendingChatPrompt,
    incrementUsage,
    launchMakeWithIdea,
    launchImageWithPrompt,
    personalProfile,
    user,
  } = useWorkspace();

  const activeConv = conversations.find((c) => c.id === activeConversationId) ?? null;
  const greeting = useMemo(() => {
    const base = getTimeGreeting();
    const firstName = user?.displayName?.trim().split(/\s+/)[0];
    return firstName ? `${base}, ${firstName}` : base;
  }, [user?.displayName]);

  const [input, setInput] = useState('');
  const [depth, setDepth] = useState<'fast' | 'deep' | 'plan'>('fast');
  const [composerMode, setComposerMode] = useState<ComposerMode>('chat');
  const [videoAspect, setVideoAspect] = useState<VideoAspectRatio>('16:9');
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [attachment, setAttachment] = useState<ChatAttachment | null>(null);
  const [isPreparingFile, setIsPreparingFile] = useState(false);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [inlineImages, setInlineImages] = useState<Record<string, InlineGeneratedChatImage>>(() => loadInlineImages());
  const [inlineVideos, setInlineVideos] = useState<Record<string, InlineGeneratedVideo>>({});
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingUserMsg, setStreamingUserMsg] = useState<string | null>(null);
  const [streamingReply, setStreamingReply] = useState('');
  const [videoRenderPct, setVideoRenderPct] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedTurnId, setCopiedTurnId] = useState<string | null>(null);
  const [speakingTurnId, setSpeakingTurnId] = useState<string | null>(null);
  const [savedWorkflowTurnId, setSavedWorkflowTurnId] = useState<string | null>(null);
  const [isEnhancingPrompt, setIsEnhancingPrompt] = useState(false);
  const [isListeningVoice, setIsListeningVoice] = useState(false);

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const sentPendingRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);
  const dragDepthRef = useRef(0);

  const speechSupported =
    typeof window !== 'undefined' &&
    Boolean(
      (window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown }).SpeechRecognition ||
        (window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown }).webkitSpeechRecognition
    );

  const hasMessages = Boolean((activeConv && activeConv.messages.length > 0) || streamingUserMsg);

  useEffect(() => {
    try {
      const entries = Object.entries(inlineImages).slice(-24);
      localStorage.setItem(INLINE_IMAGES_STORAGE_KEY, JSON.stringify(Object.fromEntries(entries)));
    } catch {
      // Ignore storage quota limits
    }
  }, [inlineImages]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [input]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // Ignore cleanup errors
        }
      }
    };
  }, []);

  const stopGenerating = () => {
    abortRef.current?.abort();
    abortRef.current = null;
  };

  const toggleVoiceInput = () => {
    if (isListeningVoice && recognitionRef.current) {
      recognitionRef.current.stop();
      setIsListeningVoice(false);
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => {
        continuous: boolean;
        interimResults: boolean;
        lang: string;
        onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        continuous: boolean;
        interimResults: boolean;
        lang: string;
        onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
    };

    const RecognitionCtor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!RecognitionCtor) {
      setErrorMsg('Voice dictation is not supported in this browser.');
      return;
    }

    try {
      const recognition = new RecognitionCtor();
      recognition.continuous = false;
      recognition.interimResults = false;
      recognition.lang = 'en-US';
      recognition.onresult = (event) => {
        const transcript = Array.from(event.results)
          .map((r) => r[0]?.transcript || '')
          .join(' ')
          .trim();
        if (transcript) {
          setInput((prev) => (prev.trim() ? `${prev.trim()} ${transcript}` : transcript));
        }
      };
      recognition.onerror = () => setIsListeningVoice(false);
      recognition.onend = () => setIsListeningVoice(false);
      recognitionRef.current = recognition;
      setErrorMsg(null);
      setIsListeningVoice(true);
      recognition.start();
    } catch {
      setIsListeningVoice(false);
      setErrorMsg('Microphone permission is unavailable right now.');
    }
  };

  const handleEnhanceInputPrompt = async () => {
    const trimmed = input.trim();
    if (!trimmed || isEnhancingPrompt || isStreaming) return;
    setErrorMsg(null);
    setIsEnhancingPrompt(true);
    try {
      const res = await authFetch('/api/ai/enhance-prompt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: trimmed,
          mode: composerMode === 'image' ? 'image' : composerMode === 'video' ? 'graphic' : 'chat',
        }),
      });
      const data = (await res.json()) as { improvedPrompt?: string; error?: string };
      if (!res.ok) throw new Error(data.error || 'Unable to polish prompt right now.');
      if (data.improvedPrompt) setInput(data.improvedPrompt);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to polish prompt.');
    } finally {
      setIsEnhancingPrompt(false);
    }
  };

  const toggleSpeakTurn = (turnId: string, content: string) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    if (speakingTurnId === turnId) {
      setSpeakingTurnId(null);
      return;
    }
    const cleanSpeech = content.replace(/```[\s\S]*?```/g, '').replace(/[#*_`>]/g, '').slice(0, 2400);
    const utterance = new SpeechSynthesisUtterance(cleanSpeech);
    utterance.rate = 1.02;
    utterance.onend = () => setSpeakingTurnId(null);
    utterance.onerror = () => setSpeakingTurnId(null);
    setSpeakingTurnId(turnId);
    window.speechSynthesis.speak(utterance);
  };

  const handleExportConversation = () => {
    if (!activeConv) return;
    const mdLines = [
      `# ${activeConv.title}`,
      '',
      ...activeConv.messages.map((m) => `### ${m.role === 'user' ? 'You' : 'BRIVS AI'} (${m.createdAtLabel})\n\n${m.content}\n`),
    ].join('\n');
    const blob = new Blob([mdLines], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeConv.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) || 'brivs-chat'}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const downloadInlinePng = async (item: InlineGeneratedChatImage) => {
    if (item.kind === 'raster') {
      const a = document.createElement('a');
      a.href = item.src;
      a.download = `brivs-chat-image-${Date.now()}.png`;
      a.click();
      return;
    }
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Failed to render PNG'));
      img.src = item.src;
    });
    const canvas = document.createElement('canvas');
    canvas.width = item.width * 2;
    canvas.height = item.height * 2;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    a.download = `brivs-chat-graphic-${Date.now()}.png`;
    a.click();
  };

  const downloadInlineVideo = (vid: InlineGeneratedVideo) => {
    const a = document.createElement('a');
    a.href = vid.url;
    a.download = `${vid.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 36) || 'brivs-video'}.${vid.extension}`;
    a.click();
  };

  const readFileAsDataUrl = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
      reader.onerror = () => reject(new Error('Could not read file.'));
      reader.readAsDataURL(file);
    });

  const processAttachmentFile = async (file: File) => {
    setErrorMsg(null);
    const lowerName = file.name.toLowerCase();
    const mime = (file.type || '').toLowerCase();
    const sizeLabel = formatBytes(file.size);

    // 1. Images
    if (mime.startsWith('image/')) {
      if (file.size > 6 * 1024 * 1024) {
        setErrorMsg('Image must be smaller than 6 MB.');
        return;
      }
      setIsPreparingFile(true);
      try {
        const dataUrl = await readFileAsDataUrl(file);
        const commaIdx = dataUrl.indexOf(',');
        if (commaIdx === -1) return;
        setAttachment({
          kind: 'image',
          name: file.name || 'image.png',
          mimeType: mime,
          sizeLabel,
          base64: dataUrl.slice(commaIdx + 1),
          previewUrl: dataUrl,
        });
      } catch {
        setErrorMsg('Could not load that image.');
      } finally {
        setIsPreparingFile(false);
      }
      return;
    }

    // 2. Videos (extract keyframe contact sheet so even large videos analyze reliably)
    if (mime.startsWith('video/') || /\.(mp4|webm|mov|m4v|ogv)$/i.test(lowerName)) {
      if (file.size > 60 * 1024 * 1024) {
        setErrorMsg('Video must be smaller than 60 MB.');
        return;
      }
      setIsPreparingFile(true);
      try {
        const sheet = await extractVideoContactSheet(file);
        setAttachment({
          kind: 'video',
          name: file.name || 'video.mp4',
          mimeType: sheet.mimeType,
          sizeLabel,
          base64: sheet.base64,
          previewUrl: sheet.previewUrl,
          videoMeta: {
            durationSec: sheet.durationSec,
            width: sheet.width,
            height: sheet.height,
          },
          textContent: `Video metadata: "${file.name}", duration ${sheet.durationSec}s, resolution ${sheet.width}x${sheet.height}, size ${sizeLabel}. The attached image is a chronological contact sheet of evenly spaced frames with timestamps.`,
        });
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Could not read video frames.');
      } finally {
        setIsPreparingFile(false);
      }
      return;
    }

    // 3. Audio clips
    if (mime.startsWith('audio/') || /\.(mp3|wav|m4a|ogg|aac|flac)$/i.test(lowerName)) {
      if (file.size > 6 * 1024 * 1024) {
        setErrorMsg('Audio clip must be smaller than 6 MB.');
        return;
      }
      setIsPreparingFile(true);
      try {
        const dataUrl = await readFileAsDataUrl(file);
        const commaIdx = dataUrl.indexOf(',');
        if (commaIdx === -1) return;
        const normalizedMime = mime === 'audio/mp3' ? 'audio/mpeg' : mime || 'audio/mpeg';
        setAttachment({
          kind: 'audio',
          name: file.name || 'audio.mp3',
          mimeType: normalizedMime,
          sizeLabel,
          base64: dataUrl.slice(commaIdx + 1),
          previewUrl: dataUrl,
        });
      } catch {
        setErrorMsg('Could not read that audio file.');
      } finally {
        setIsPreparingFile(false);
      }
      return;
    }

    // 4. PDF documents
    if (mime === 'application/pdf' || lowerName.endsWith('.pdf')) {
      if (file.size > 6 * 1024 * 1024) {
        setErrorMsg('PDF must be smaller than 6 MB.');
        return;
      }
      setIsPreparingFile(true);
      try {
        const dataUrl = await readFileAsDataUrl(file);
        const commaIdx = dataUrl.indexOf(',');
        if (commaIdx === -1) return;
        setAttachment({
          kind: 'pdf',
          name: file.name || 'document.pdf',
          mimeType: 'application/pdf',
          sizeLabel,
          base64: dataUrl.slice(commaIdx + 1),
        });
      } catch {
        setErrorMsg('Could not read that PDF file.');
      } finally {
        setIsPreparingFile(false);
      }
      return;
    }

    // 5. Text, CSV, Markdown, JSON, Code files
    if (mime.startsWith('text/') || mime === 'application/json' || TEXT_FILE_EXT_RE.test(lowerName)) {
      if (file.size > 2 * 1024 * 1024) {
        setErrorMsg('Text or code file must be smaller than 2 MB.');
        return;
      }
      setIsPreparingFile(true);
      try {
        const text = await file.text();
        setAttachment({
          kind: 'text',
          name: file.name || 'file.txt',
          mimeType: mime || 'text/plain',
          sizeLabel,
          textContent: text.slice(0, 24000),
        });
      } catch {
        setErrorMsg('Could not read that text file.');
      } finally {
        setIsPreparingFile(false);
      }
      return;
    }

    setErrorMsg('Supported files: images, videos (MP4/WebM/MOV), audio, PDFs, CSV, JSON, Markdown, TXT, and code.');
  };

  const handleCopyTurn = async (turnId: string, content: string) => {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedTurnId(turnId);
      setTimeout(() => setCopiedTurnId(null), 1800);
    } catch {
      // Clipboard blocked
    }
  };

  const handleSaveReplyToWorkflow = async (turnId: string, content: string) => {
    const rawLines = content
      .split('\n')
      .map((line) => line.replace(/^[-*\d.)\s#]+/, '').trim())
      .filter((line) => line.length >= 6 && line.length <= 220);

    const stepLines = rawLines.slice(0, 8);
    if (stepLines.length === 0) stepLines.push(sanitizeText(content, 200));

    await saveWorkflow({
      id: `wf_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      title: sanitizeText(stepLines[0], 70) || 'AI Action Checklist',
      goal: sanitizeText(content, 300),
      category: 'AI Checklist',
      steps: stepLines.map((title, idx) => ({
        id: `s_${Date.now()}_${idx}`,
        title: sanitizeText(title, 220),
        done: false,
      })),
    });
    setSavedWorkflowTurnId(turnId);
    setTimeout(() => setSavedWorkflowTurnId(null), 2500);
  };

  const generateVideoInChat = useCallback(
    async (
      videoPrompt: string,
      options?: { aspect?: VideoAspectRatio; backgroundImageSrc?: string; labelPrefix?: string }
    ) => {
      if (isStreaming) return;
      const ratio = options?.aspect ?? videoAspect;
      const displayUserMsg = options?.labelPrefix
        ? `${options.labelPrefix}\n${videoPrompt}`
        : `[Motion video · ${ratio}]\n${videoPrompt}`;

      setErrorMsg(null);
      setInput('');
      setTemplatesOpen(false);
      setIsStreaming(true);
      setStreamingUserMsg(displayUserMsg);
      setStreamingReply('Directing storyboard…');
      setVideoRenderPct(0);

      const controller = new AbortController();
      abortRef.current = controller;

      try {
        let rawStoryboard: Partial<VideoStoryboard> | null = null;
        try {
          const res = await authFetch('/api/ai/video-storyboard', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: controller.signal,
            body: JSON.stringify({
              prompt: videoPrompt,
              aspectRatio: ratio,
              personalization: personalProfile,
            }),
          });
          if (res.ok) {
            const data = (await res.json()) as { storyboard?: Partial<VideoStoryboard> | null };
            rawStoryboard = data.storyboard ?? null;
          }
        } catch (sbErr) {
          if (sbErr instanceof DOMException && sbErr.name === 'AbortError') throw sbErr;
        }

        const storyboard = rawStoryboard
          ? normalizeStoryboard(rawStoryboard, videoPrompt, ratio)
          : buildFallbackStoryboard(videoPrompt, ratio);

        setStreamingReply(`Rendering ${storyboard.title}…`);
        const rendered = await renderMotionVideo({
          storyboard,
          backgroundImageSrc: options?.backgroundImageSrc,
          signal: controller.signal,
          onProgress: (pct) => {
            setVideoRenderPct(pct);
            setStreamingReply(`Rendering ${storyboard.title} (${pct}%)…`);
          },
        });

        const summaryText = `Created ${rendered.durationSec}s motion video "${storyboard.title}" (${ratio} · ${rendered.width}×${rendered.height}). Play or download it below.`;
        const convId = await saveConversationTurn(activeConversationId, displayUserMsg, summaryText, 'chat');
        setInlineVideos((prev) => ({
          ...prev,
          [`${convId}:${summaryText}`]: {
            prompt: videoPrompt,
            url: rendered.url,
            extension: rendered.extension,
            width: rendered.width,
            height: rendered.height,
            durationSec: rendered.durationSec,
            aspectRatio: ratio,
            title: storyboard.title,
          },
        }));
        setComposerMode('chat');
        void incrementUsage('analysis');
      } catch (err) {
        if (!(err instanceof DOMException && err.name === 'AbortError')) {
          setErrorMsg(err instanceof Error ? err.message : 'Unable to render video right now.');
        }
      } finally {
        abortRef.current = null;
        setVideoRenderPct(null);
        setIsStreaming(false);
        setStreamingUserMsg(null);
        setStreamingReply('');
      }
    },
    [activeConversationId, incrementUsage, isStreaming, personalProfile, saveConversationTurn, videoAspect]
  );

  const sendMessage = useCallback(
    async (
      textToSend: string,
      depthOverride?: 'fast' | 'deep' | 'plan',
      modeOverride?: ComposerMode
    ) => {
      const trimmed = textToSend.trim();
      const currentAttachment = attachment;
      if ((!trimmed && !currentAttachment) || isStreaming) return;

      let effectiveDepth: 'fast' | 'deep' | 'plan' = depthOverride ?? depth;
      let effectiveMode: ComposerMode = modeOverride ?? composerMode;
      let cleanedText = trimmed;

      if (/^\/deep\s+/i.test(cleanedText)) {
        effectiveDepth = 'deep';
        setDepth('deep');
        cleanedText = cleanedText.replace(/^\/deep\s+/i, '').trim();
      } else if (/^\/plan\s+/i.test(cleanedText)) {
        effectiveDepth = 'plan';
        setDepth('plan');
        cleanedText = cleanedText.replace(/^\/plan\s+/i, '').trim();
      } else if (/^\/image\s+/i.test(cleanedText)) {
        effectiveMode = 'image';
        cleanedText = cleanedText.replace(/^\/image\s+/i, '').trim();
      } else if (/^\/video\s+/i.test(cleanedText)) {
        effectiveMode = 'video';
        cleanedText = cleanedText.replace(/^\/video\s+/i, '').trim();
      }

      const defaultPromptForFile =
        currentAttachment?.kind === 'video'
          ? 'Describe what happens across these video frames, note the pacing and visuals, and suggest practical improvements.'
          : currentAttachment?.kind === 'audio'
          ? 'Summarize and transcribe the key points from this audio clip.'
          : currentAttachment?.kind === 'pdf' || currentAttachment?.kind === 'text'
          ? 'Summarize this file clearly and highlight the most important details.'
          : 'Analyze this attached image clearly and helpfully.';

      const userPrompt = cleanedText || defaultPromptForFile;

      // Inline Motion Video generation
      if (effectiveMode === 'video' || (!currentAttachment && isExplicitVideoGenerationPrompt(userPrompt))) {
        const bgImageSrc = currentAttachment?.kind === 'image' ? currentAttachment.previewUrl : undefined;
        setAttachment(null);
        await generateVideoInChat(userPrompt, {
          aspect: videoAspect,
          backgroundImageSrc: bgImageSrc,
          labelPrefix: bgImageSrc ? `[Animate image · ${videoAspect}]` : undefined,
        });
        return;
      }

      const badge = currentAttachment
        ? `[${currentAttachment.kind.toUpperCase()}: ${currentAttachment.name}${
            currentAttachment.videoMeta ? ` · ${currentAttachment.videoMeta.durationSec}s` : ''
          }]\n`
        : '';
      const storedUserText = `${badge}${userPrompt}`;

      setErrorMsg(null);
      setInput('');
      setAttachment(null);
      setTemplatesOpen(false);
      setIsStreaming(true);
      setStreamingUserMsg(storedUserText);
      setStreamingReply('');

      const shouldGenerateInlineImage =
        !currentAttachment && (effectiveMode === 'image' || isExplicitImageGenerationPrompt(userPrompt));

      const controller = new AbortController();
      abortRef.current = controller;

      if (shouldGenerateInlineImage) {
        try {
          setStreamingReply('Creating your image…');
          const res = await authFetch('/api/ai/generate-image', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: controller.signal,
            body: JSON.stringify({
              prompt: userPrompt,
              mode: 'photo',
              fallbackToGraphic: true,
              style: 'Studio Graphic & Illustration',
              aspectRatio: '1:1',
              personalization: personalProfile,
            }),
          });
          const data = (await res.json()) as {
            kind?: 'svg' | 'raster';
            svg?: string;
            dataUrl?: string;
            width?: number;
            height?: number;
            error?: string;
          };
          if (!res.ok) throw new Error(data.error || 'Could not generate image.');
          const kind = data.kind === 'raster' ? 'raster' : 'svg';
          const src =
            kind === 'raster' && data.dataUrl
              ? data.dataUrl
              : `data:image/svg+xml;charset=utf-8,${encodeURIComponent(data.svg || '')}`;
          const summaryText = `Generated ${kind === 'raster' ? 'image' : 'graphic'} for: "${userPrompt}". Download PNG, animate into a motion video, or refine in Media Studio.`;

          const convId = await saveConversationTurn(activeConversationId, storedUserText, summaryText, 'chat');
          setInlineImages((prev) => ({
            ...prev,
            [`${convId}:${summaryText}`]: {
              prompt: userPrompt,
              kind,
              src,
              svg: data.svg,
              width: data.width || 1024,
              height: data.height || 1024,
            },
          }));
          setComposerMode('chat');
          void incrementUsage('analysis');
        } catch (err) {
          if (!(err instanceof DOMException && err.name === 'AbortError')) {
            setErrorMsg(err instanceof Error ? err.message : 'Unable to generate image right now.');
          }
        } finally {
          abortRef.current = null;
          setIsStreaming(false);
          setStreamingUserMsg(null);
          setStreamingReply('');
        }
        return;
      }

      const history = (activeConv?.messages ?? []).map((m) => ({
        role: m.role,
        content: m.content,
      }));

      let fullText = '';
      try {
        const res = await authFetch('/api/ai/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            messages: history,
            message: userPrompt,
            depth: effectiveDepth,
            personalization: personalProfile,
            ...(currentAttachment
              ? {
                  attachmentName: currentAttachment.name,
                  attachmentMimeType: currentAttachment.mimeType,
                  ...(currentAttachment.base64 ? { attachmentBase64: currentAttachment.base64 } : {}),
                  ...(currentAttachment.textContent ? { attachmentText: currentAttachment.textContent } : {}),
                }
              : {}),
          }),
        });

        if (!res.ok) {
          const errData = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(errData.error || 'Unable to get a response right now.');
        }

        const reader = res.body?.getReader();
        if (!reader) throw new Error('Streaming connection unavailable.');

        const decoder = new TextDecoder();
        let buffer = '';

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const parts = buffer.split('\n\n');
          buffer = parts.pop() || '';

          for (const part of parts) {
            const line = part.trim();
            if (!line.startsWith('data:')) continue;
            const payloadStr = line.slice(5).trim();
            if (!payloadStr) continue;
            const payload = JSON.parse(payloadStr) as { delta?: string; done?: boolean; error?: string };
            if (payload.error) throw new Error(payload.error);
            if (payload.delta) {
              fullText += payload.delta;
              setStreamingReply(fullText);
            }
          }
        }

        const finalReply = fullText.trim() || 'Done — no text was returned.';
        await saveConversationTurn(activeConversationId, storedUserText, finalReply, 'chat');
        void incrementUsage('message');
      } catch (err) {
        const errName = err instanceof Error ? err.name : '';
        const errText = err instanceof Error ? err.message : '';
        const isTimeout =
          errName === 'TimeoutError' ||
          /\b(timeout|timed out|504|gateway timeout|took longer than expected)\b/i.test(errText);
        if (isTimeout) {
          setErrorMsg(
            'That response timed out before finishing. Your prompt is safe — try again in a moment or switch to Fast mode for quicker answers.'
          );
        } else if (err instanceof DOMException && err.name === 'AbortError') {
          if (fullText.trim()) {
            await saveConversationTurn(activeConversationId, storedUserText, fullText.trim(), 'chat');
            void incrementUsage('message');
          }
        } else {
          setErrorMsg(err instanceof Error ? err.message : 'Something went wrong while chatting.');
        }
      } finally {
        abortRef.current = null;
        setIsStreaming(false);
        setStreamingUserMsg(null);
        setStreamingReply('');
      }
    },
    [
      activeConv,
      activeConversationId,
      attachment,
      composerMode,
      depth,
      generateVideoInChat,
      incrementUsage,
      isStreaming,
      personalProfile,
      saveConversationTurn,
      videoAspect,
    ]
  );

  useEffect(() => {
    if (pendingChatPrompt && !sentPendingRef.current) {
      sentPendingRef.current = true;
      const prompt = pendingChatPrompt;
      setPendingChatPrompt(null);
      void sendMessage(prompt).finally(() => {
        sentPendingRef.current = false;
      });
    }
  }, [pendingChatPrompt, sendMessage, setPendingChatPrompt]);

  useEffect(() => {
    if (hasMessages) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [activeConv?.messages.length, streamingReply, hasMessages]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void sendMessage(input);
  };

  const handleDragEnter = (e: React.DragEvent) => {
    if (!Array.from(e.dataTransfer.types).includes('Files')) return;
    e.preventDefault();
    dragDepthRef.current += 1;
    setIsDraggingFile(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setIsDraggingFile(false);
  };

  const handleDragOver = (e: React.DragEvent) => {
    if (!Array.from(e.dataTransfer.types).includes('Files')) return;
    e.preventDefault();
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    dragDepthRef.current = 0;
    setIsDraggingFile(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void processAttachmentFile(file);
  };

  const composerPlaceholder =
    composerMode === 'image'
      ? 'Describe the image or logo to create…'
      : composerMode === 'video'
      ? 'Describe your video — or attach a photo to animate it…'
      : 'Ask anything, or drop an image, video, audio, PDF, or file…';

  const composer = (
    <div className="w-full max-w-4xl mx-auto space-y-2.5">
      {templatesOpen && (
        <div className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-[#131926] p-3 space-y-2 shadow-sm">
          <div className="flex items-center justify-between px-1">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Prompt Library
            </span>
            <button
              type="button"
              onClick={() => setTemplatesOpen(false)}
              className="text-xs text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
            >
              Close
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5">
            {PROMPT_LIBRARY.map((tpl) => (
              <button
                key={tpl.title}
                type="button"
                onClick={() => {
                  setInput(tpl.prompt);
                  setComposerMode(tpl.mode ?? 'chat');
                  setTemplatesOpen(false);
                  textareaRef.current?.focus();
                }}
                className="text-left p-2.5 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800/70 transition-colors"
              >
                <p className="text-[11px] text-slate-500 dark:text-slate-400">{tpl.category}</p>
                <p className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                  {tpl.title}
                </p>
              </button>
            ))}
          </div>
        </div>
      )}

      {isPreparingFile && (
        <div className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white dark:bg-[#131926] border border-slate-200/90 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300">
          <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600" aria-hidden="true" />
          <span>Preparing file &amp; extracting frames…</span>
        </div>
      )}

      {attachment && (
        <div className="flex items-center justify-between gap-3 px-3 py-2 rounded-xl bg-white dark:bg-[#131926] border border-slate-200/90 dark:border-slate-800">
          <div className="flex items-center gap-3 min-w-0">
            {attachment.kind === 'image' && attachment.previewUrl ? (
              <img
                src={attachment.previewUrl}
                alt={attachment.name}
                className="w-10 h-10 rounded-lg object-cover shrink-0"
              />
            ) : attachment.kind === 'video' && attachment.previewUrl ? (
              <div className="relative w-14 h-10 rounded-lg overflow-hidden shrink-0 bg-slate-900">
                <img
                  src={attachment.previewUrl}
                  alt={`${attachment.name} frames`}
                  className="w-full h-full object-cover"
                />
                <span className="absolute inset-0 flex items-center justify-center bg-black/25">
                  <Play className="w-3.5 h-3.5 text-white fill-white" aria-hidden="true" />
                </span>
              </div>
            ) : (
              <div className="w-10 h-10 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0 text-slate-600 dark:text-slate-300">
                {attachment.kind === 'audio' ? (
                  <Music className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <FileText className="w-4 h-4" aria-hidden="true" />
                )}
              </div>
            )}
            <div className="min-w-0">
              <p className="text-xs font-medium text-slate-800 dark:text-slate-100 truncate">
                {attachment.name}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {attachment.kind === 'video' && attachment.videoMeta
                  ? `Video · ${attachment.videoMeta.durationSec}s · ${attachment.videoMeta.width}×${attachment.videoMeta.height}`
                  : `${attachment.kind.toUpperCase()} · ${attachment.sizeLabel}`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {attachment.kind === 'image' && (
              <button
                type="button"
                onClick={() => setComposerMode('video')}
                className="px-2 py-1 rounded-md text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/50 whitespace-nowrap"
              >
                Animate
              </button>
            )}
            <button
              type="button"
              aria-label="Remove attachment"
              onClick={() => setAttachment(null)}
              className="p-1 rounded-md text-slate-500 hover:text-red-600"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-[#131926] shadow-xs focus-within:border-slate-400 dark:focus-within:border-slate-600 transition-colors overflow-hidden"
      >
        <div className="px-4 pt-4 pb-2.5">
          <label htmlFor="chat-message-input" className="sr-only">
            Message BRIVS AI
          </label>
          <textarea
            ref={textareaRef}
            id="chat-message-input"
            rows={hasMessages ? 1 : 2}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onPaste={(e) => {
              const fileItem = Array.from(e.clipboardData.items).find((i) => i.kind === 'file');
              const file = fileItem?.getAsFile();
              if (file) void processAttachmentFile(file);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void sendMessage(input);
              }
            }}
            placeholder={composerPlaceholder}
            className="w-full resize-none bg-transparent text-[15px] leading-relaxed text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none max-h-[180px]"
          />
        </div>

        <div className="flex items-center justify-between gap-2 px-3 py-2 bg-slate-50/70 dark:bg-slate-900/50 border-t border-slate-100 dark:border-slate-800/70">
          <div className="flex items-center gap-1 flex-wrap">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,video/*,audio/*,.pdf,.txt,.md,.csv,.tsv,.json,.xml,.yaml,.yml,.ts,.tsx,.js,.jsx,.py,.sql,.html,.css"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void processAttachmentFile(file);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              aria-label="Attach image, video, audio, or file"
              title="Attach image, video, audio, PDF, CSV, or code"
              onClick={() => fileInputRef.current?.click()}
              className="h-8 w-8 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100 inline-flex items-center justify-center transition-colors"
            >
              <Paperclip className="w-4 h-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              aria-label="Prompt library"
              title="Prompt library"
              onClick={() => setTemplatesOpen((prev) => !prev)}
              className={`h-8 w-8 rounded-lg inline-flex items-center justify-center transition-colors ${
                templatesOpen
                  ? 'bg-slate-200/80 dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                  : 'text-slate-500 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <BookOpen className="w-4 h-4" aria-hidden="true" />
            </button>

            <div className="h-4 w-px bg-slate-200 dark:bg-slate-800 mx-0.5 hidden sm:block" aria-hidden="true" />

            <button
              type="button"
              aria-label="Toggle image generation mode"
              aria-pressed={composerMode === 'image'}
              title="Create image"
              onClick={() => setComposerMode((prev) => (prev === 'image' ? 'chat' : 'image'))}
              className={`h-8 px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1 transition-colors whitespace-nowrap ${
                composerMode === 'image'
                  ? 'bg-blue-600/10 dark:bg-blue-500/20 text-blue-700 dark:text-blue-300'
                  : 'text-slate-500 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <ImageIcon className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Image</span>
            </button>

            <button
              type="button"
              aria-label="Toggle motion video mode"
              aria-pressed={composerMode === 'video'}
              title="Create motion video"
              onClick={() => setComposerMode((prev) => (prev === 'video' ? 'chat' : 'video'))}
              className={`h-8 px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1 transition-colors whitespace-nowrap ${
                composerMode === 'video'
                  ? 'bg-blue-600/10 dark:bg-blue-500/20 text-blue-700 dark:text-blue-300'
                  : 'text-slate-500 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <Film className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Video</span>
            </button>

            {composerMode === 'video' && (
              <div className="inline-flex items-center gap-0.5 ml-0.5 text-[11px]">
                {(['16:9', '9:16', '1:1'] as VideoAspectRatio[]).map((ratio) => (
                  <button
                    key={ratio}
                    type="button"
                    onClick={() => setVideoAspect(ratio)}
                    className={`px-1.5 py-1 rounded-md font-mono transition-colors ${
                      videoAspect === ratio
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-2xs'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    {ratio}
                  </button>
                ))}
              </div>
            )}

            {speechSupported && (
              <button
                type="button"
                aria-label={isListeningVoice ? 'Stop voice dictation' : 'Start voice dictation'}
                title={isListeningVoice ? 'Stop listening' : 'Voice input'}
                onClick={toggleVoiceInput}
                className={`h-8 w-8 rounded-lg inline-flex items-center justify-center transition-colors ${
                  isListeningVoice
                    ? 'bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400'
                    : 'text-slate-500 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {isListeningVoice ? (
                  <MicOff className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <Mic className="w-4 h-4" aria-hidden="true" />
                )}
              </button>
            )}

            {composerMode === 'chat' && (
              <>
                <div className="h-4 w-px bg-slate-200 dark:bg-slate-800 mx-0.5 hidden md:block" aria-hidden="true" />
                <div className="inline-flex items-center gap-0.5 text-xs">
                  {(
                    [
                      { id: 'fast', label: 'Fast' },
                      { id: 'deep', label: 'Deep' },
                      { id: 'plan', label: 'Plan' },
                    ] as const
                  ).map((modeOpt) => (
                    <button
                      key={modeOpt.id}
                      type="button"
                      onClick={() => setDepth(modeOpt.id)}
                      className={`px-2 py-1 rounded-md font-medium transition-colors whitespace-nowrap ${
                        depth === modeOpt.id
                          ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-2xs'
                          : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                      }`}
                    >
                      {modeOpt.label}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {input.trim().length > 0 && !isStreaming && (
              <button
                type="button"
                onClick={() => void handleEnhanceInputPrompt()}
                disabled={isEnhancingPrompt}
                title="Polish prompt before sending"
                className="h-8 px-2 rounded-lg text-xs font-medium text-slate-500 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100 inline-flex items-center gap-1 transition-colors whitespace-nowrap disabled:opacity-50"
              >
                {isEnhancingPrompt ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Wand2 className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span className="hidden md:inline">Polish</span>
              </button>
            )}

            {isStreaming ? (
              <button
                type="button"
                onClick={stopGenerating}
                aria-label="Stop generating"
                title="Stop generating"
                className="h-8 w-8 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 inline-flex items-center justify-center hover:opacity-90 transition-opacity"
              >
                <Square className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={!input.trim() && !attachment}
                aria-label="Send message"
                className="h-8 w-8 rounded-lg bg-blue-600 text-white inline-flex items-center justify-center hover:bg-blue-700 disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
              >
                <ArrowUp className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </form>
    </div>
  );

  return (
    <div
      className="relative h-[calc(100vh-3.25rem)] flex flex-col bg-[#FAF9F7] dark:bg-[#0B0F17]"
      onDragEnter={handleDragEnter}
      onDragLeave={handleDragLeave}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
    >
      {isDraggingFile && (
        <div className="pointer-events-none absolute inset-4 z-40 rounded-3xl border-2 border-dashed border-blue-500 bg-blue-500/8 backdrop-blur-[2px] flex flex-col items-center justify-center gap-2 text-blue-700 dark:text-blue-300">
          <Upload className="w-7 h-7" aria-hidden="true" />
          <p className="text-sm font-medium">Drop images, videos, audio, PDFs, or code files</p>
        </div>
      )}

      {!hasMessages ? (
        /* Spacious Big-Screen Empty State */
        <div className="flex-1 flex flex-col items-center px-4 md:px-10 py-6 sm:py-8 overflow-y-auto">
          <div className="w-full max-w-4xl my-auto space-y-6 sm:space-y-7">
            <div className="text-center space-y-2.5">
              <div className="inline-flex items-center justify-center mb-1">
                <BrivsLogo className="w-9 h-9" />
              </div>
              <h1 className="text-3xl md:text-[2.4rem] font-medium tracking-[-0.02em] text-slate-900 dark:text-slate-100 [text-wrap:balance]">
                {greeting}
              </h1>
              <p className="text-sm md:text-[15px] text-slate-500 dark:text-slate-400">
                Grounded AI chart analysis on live markets — plus everyday chat when you need it.
              </p>
            </div>

            {composer}

            <HomeDashboardSections
              onAskTicker={(prompt) => void sendMessage(prompt, undefined, 'chat')}
              onOpenMarkets={() => setActiveView('trading')}
              starterPrompts={
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 pt-1">
              {STARTER_ACTIONS.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => void sendMessage(item.prompt, undefined, item.mode)}
                  className="text-left px-4 py-3 rounded-xl border border-slate-200/80 dark:border-slate-800/90 bg-white/75 dark:bg-[#131926]/70 hover:bg-white dark:hover:bg-[#131926] hover:border-slate-300 dark:hover:border-slate-700 transition-colors"
                >
                  <p className="text-[13px] font-medium text-slate-800 dark:text-slate-100">
                    {item.label}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    {item.sub}
                  </p>
                </button>
              ))}
                </div>
              }
            />

            {errorMsg && (
              <div
                role="alert"
                className="max-w-xl mx-auto rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-4 py-2.5 text-sm text-red-700 dark:text-red-300 text-center"
              >
                {errorMsg}
              </div>
            )}
          </div>
        </div>
      ) : (
        /* Active Big-Screen Editorial Conversation */
        <>
          <div className="flex-1 overflow-y-auto px-4 md:px-10 py-6">
            <div className="max-w-4xl mx-auto space-y-8">
              {(activeConv?.messages ?? []).map((turn, idx, arr) => {
                const isLastAssistant = turn.role === 'assistant' && idx === arr.length - 1 && !isStreaming;
                const turnKey = activeConv ? `${activeConv.id}:${turn.content}` : '';
                const imgAsset = turnKey ? inlineImages[turnKey] : undefined;
                const vidAsset = turnKey ? inlineVideos[turnKey] : undefined;

                return (
                  <div
                    key={turn.id}
                    className={`flex ${turn.role === 'user' ? 'justify-end' : 'justify-start'}`}
                  >
                    {turn.role === 'user' ? (
                      <div className="max-w-[82%] rounded-2xl px-4 py-2.5 bg-slate-200/75 dark:bg-slate-800/90 text-slate-900 dark:text-slate-100">
                        <p className="text-[15px] leading-relaxed whitespace-pre-wrap">{turn.content}</p>
                      </div>
                    ) : (
                      <div className="w-full space-y-3 text-slate-800 dark:text-slate-200">
                        <MarkdownContent content={turn.content} />

                        {imgAsset && (
                          <div className="pt-2 space-y-2.5">
                            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131926] p-3 flex items-center justify-center">
                              <img
                                src={imgAsset.src}
                                alt={imgAsset.prompt}
                                className="max-h-96 w-auto object-contain rounded-lg"
                              />
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                onClick={() => void downloadInlinePng(imgAsset)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-medium hover:bg-blue-700 whitespace-nowrap"
                              >
                                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>Download PNG</span>
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  void generateVideoInChat(imgAsset.prompt, {
                                    aspect: '16:9',
                                    backgroundImageSrc: imgAsset.src,
                                    labelPrefix: '[Animate generated image]',
                                  })
                                }
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131926] text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                              >
                                <Film className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>Animate into Video</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => launchImageWithPrompt(imgAsset.prompt)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                              >
                                <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>Media Studio</span>
                              </button>
                            </div>
                          </div>
                        )}

                        {vidAsset && (
                          <div className="pt-2 space-y-2.5">
                            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-950 p-2 flex items-center justify-center overflow-hidden">
                              <video
                                src={vidAsset.url}
                                controls
                                loop
                                playsInline
                                className={`rounded-xl bg-black ${
                                  vidAsset.aspectRatio === '9:16' ? 'max-h-[480px] w-auto' : 'w-full max-h-[460px]'
                                }`}
                              />
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                onClick={() => downloadInlineVideo(vidAsset)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-medium hover:bg-blue-700 whitespace-nowrap"
                              >
                                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>Download .{vidAsset.extension.toUpperCase()}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  void generateVideoInChat(vidAsset.prompt, {
                                    aspect: vidAsset.aspectRatio === '16:9' ? '9:16' : '16:9',
                                  })
                                }
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                              >
                                <Film className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>Render {vidAsset.aspectRatio === '16:9' ? '9:16 vertical' : '16:9 wide'}</span>
                              </button>
                            </div>
                          </div>
                        )}

                        <div className="flex flex-wrap items-center gap-3 pt-1 text-xs text-slate-500 dark:text-slate-400">
                          <button
                            type="button"
                            onClick={() => void handleCopyTurn(turn.id, turn.content)}
                            className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100 whitespace-nowrap"
                          >
                            {copiedTurnId === turn.id ? (
                              <Check className="w-3.5 h-3.5 text-green-600" aria-hidden="true" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                            )}
                            <span>{copiedTurnId === turn.id ? 'Copied' : 'Copy'}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => toggleSpeakTurn(turn.id, turn.content)}
                            className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100 whitespace-nowrap"
                          >
                            {speakingTurnId === turn.id ? (
                              <Square className="w-3 h-3 text-blue-600" aria-hidden="true" />
                            ) : (
                              <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                            )}
                            <span>{speakingTurnId === turn.id ? 'Stop' : 'Listen'}</span>
                          </button>

                          {isLastAssistant && !imgAsset && !vidAsset && (
                            <>
                              <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">·</span>
                              <button
                                type="button"
                                onClick={() =>
                                  void sendMessage(
                                    'Tighten your previous response into crisp bullet points while keeping every key fact.',
                                    'fast',
                                    'chat'
                                  )
                                }
                                className="hover:text-slate-900 dark:hover:text-slate-100 whitespace-nowrap"
                              >
                                Shorter
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setDepth('deep');
                                  void sendMessage(
                                    'Go deeper on your previous response with concrete examples, trade-offs, and key numbers.',
                                    'deep',
                                    'chat'
                                  );
                                }}
                                className="hover:text-slate-900 dark:hover:text-slate-100 whitespace-nowrap"
                              >
                                Deeper
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleSaveReplyToWorkflow(turn.id, turn.content)}
                                className="inline-flex items-center gap-1 hover:text-blue-600 dark:hover:text-blue-400 whitespace-nowrap"
                              >
                                <CheckSquare className="w-3 h-3" aria-hidden="true" />
                                <span>{savedWorkflowTurnId === turn.id ? 'Saved' : 'Save checklist'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => launchMakeWithIdea(turn.content.slice(0, 1200))}
                                className="hover:text-blue-600 dark:hover:text-blue-400 whitespace-nowrap"
                              >
                                Make Project
                              </button>
                              {savedWorkflowTurnId === turn.id && (
                                <button
                                  type="button"
                                  onClick={() => setActiveView('workflows')}
                                  className="text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap"
                                >
                                  Open →
                                </button>
                              )}
                            </>
                          )}

                          {isLastAssistant && activeConv && (
                            <button
                              type="button"
                              onClick={handleExportConversation}
                              className="inline-flex items-center gap-1 ml-auto hover:text-slate-900 dark:hover:text-slate-100 whitespace-nowrap"
                            >
                              <FileDown className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Export</span>
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}

              {streamingUserMsg && (
                <div className="flex justify-end">
                  <div className="max-w-[82%] rounded-2xl px-4 py-2.5 bg-slate-200/75 dark:bg-slate-800/90 text-slate-900 dark:text-slate-100">
                    <p className="text-[15px] leading-relaxed whitespace-pre-wrap">{streamingUserMsg}</p>
                  </div>
                </div>
              )}

              {isStreaming && (
                <div className="w-full space-y-2.5 text-slate-800 dark:text-slate-200">
                  {videoRenderPct !== null ? (
                    <div className="max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131926] p-4 space-y-2.5">
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2 text-sm font-medium text-slate-800 dark:text-slate-100 min-w-0">
                          <Loader2 className="w-4 h-4 animate-spin text-blue-600 shrink-0" aria-hidden="true" />
                          <span className="truncate">{streamingReply || 'Rendering motion video…'}</span>
                        </div>
                        <button
                          type="button"
                          onClick={stopGenerating}
                          className="text-xs text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 shrink-0"
                        >
                          Cancel
                        </button>
                      </div>
                      <progress
                        value={Math.max(4, videoRenderPct)}
                        max={100}
                        aria-label="Video render progress"
                        className="w-full h-1.5 rounded-full overflow-hidden accent-blue-600 bg-slate-100 dark:bg-slate-800"
                      />
                    </div>
                  ) : streamingReply ? (
                    <MarkdownContent content={streamingReply} />
                  ) : (
                    <div className="inline-flex items-center gap-2 text-sm text-slate-500 dark:text-slate-400">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                      <span>Thinking…</span>
                    </div>
                  )}
                </div>
              )}

              {errorMsg && (
                <div
                  role="alert"
                  className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-4 py-2.5 text-sm text-red-700 dark:text-red-300"
                >
                  {errorMsg}
                </div>
              )}

              <div ref={bottomRef} />
            </div>
          </div>

          <div className="px-4 md:px-10 pb-4 pt-2 bg-[#FAF9F7] dark:bg-[#0B0F17]">
            {composer}
            <p className="text-center text-[11px] text-slate-400 dark:text-slate-500 mt-2">
              BRIVS AI can make mistakes — verify key market figures in Market Workspace.
            </p>
          </div>
        </>
      )}
    </div>
  );
}
