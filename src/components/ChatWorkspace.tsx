import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  BookOpen,
  Check,
  CheckSquare,
  Copy,
  Download,
  FileDown,
  Image as ImageIcon,
  Loader2,
  Mic,
  MicOff,
  Paperclip,
  Plus,
  Search,
  SlidersHorizontal,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  Wand2,
  X,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { authFetch } from '../utils/apiClient';
import { sanitizeText } from '../utils/brivsHelpers';
import { MarkdownContent } from './MarkdownContent';

interface AttachedChatImage {
  name: string;
  mimeType: string;
  base64: string;
  previewUrl: string;
}

interface InlineGeneratedChatImage {
  prompt: string;
  kind: 'svg' | 'raster';
  src: string;
  svg?: string;
  width: number;
  height: number;
}

const INLINE_IMAGES_STORAGE_KEY = 'brivs_chat_inline_images_v1';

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
  if (
    /^(?:(?:can\s+(?:you|u)|please|could\s+you)\s+)?(?:generate|create|make|design|render)\s+(?:me\s+)?(?:an?\s+)?(?:image|iamge|picture|pic|photo|logo|illustration|icon|graphic|artwork|banner|poster|emblem|avatar|crest)\b/i.test(
      lower
    )
  ) {
    return true;
  }
  return false;
}

const STARTER_PROMPTS = [
  'I want to start a clothing brand. Walk me through naming, first pieces, and launch steps.',
  'Explain how moving averages and RSI work in plain English.',
  'Help me plan a realistic, stress-free weekly schedule.',
  'Draw a minimalist geometric gold and slate crest logo for Brivs Studio.',
];

const PROMPT_LIBRARY: Array<{ category: string; title: string; prompt: string }> = [
  {
    category: 'Brand & Launch',
    title: 'Product Launch Plan',
    prompt: 'Create a 14-day launch roadmap for my new digital product with daily outreach and content steps.',
  },
  {
    category: 'Brand & Launch',
    title: 'Landing Page Copy',
    prompt: 'Write crisp, high-converting hero copy and 3 value pillars for an AI productivity tool.',
  },
  {
    category: 'Trading',
    title: 'Pre-Market Checklist',
    prompt: 'Give me a disciplined 5-point pre-market checklist for swing trading equities with strict risk rules.',
  },
  {
    category: 'Visuals',
    title: 'Geometric Brand Crest',
    prompt: 'Create a minimalist geometric crest logo with deep navy, gold, and crisp white accents.',
  },
  {
    category: 'Client Ops',
    title: 'Client Proposal Email',
    prompt: 'Draft a concise proposal follow-up email that summarizes scope, timeline, and next step cleanly.',
  },
  {
    category: 'Learning',
    title: 'Explain Like I Am New',
    prompt: 'Break down how options delta and implied volatility affect option pricing in everyday language.',
  },
];

export function ChatWorkspace() {
  const {
    conversations,
    activeConversationId,
    setActiveConversationId,
    startNewConversation,
    saveConversationTurn,
    deleteConversation,
    saveWorkflow,
    setActiveView,
    pendingChatPrompt,
    setPendingChatPrompt,
    incrementUsage,
    launchMakeWithIdea,
    launchImageWithPrompt,
    personalProfile,
    setPersonalizeOpen,
  } = useWorkspace();

  const activeConv = conversations.find((c) => c.id === activeConversationId) ?? null;

  const [input, setInput] = useState('');
  const [depth, setDepth] = useState<'fast' | 'deep' | 'plan'>('fast');
  const [imageMode, setImageMode] = useState(false);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [attachedImage, setAttachedImage] = useState<AttachedChatImage | null>(null);
  const [inlineImages, setInlineImages] = useState<Record<string, InlineGeneratedChatImage>>(() => loadInlineImages());
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingUserMsg, setStreamingUserMsg] = useState<string | null>(null);
  const [streamingReply, setStreamingReply] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedTurnId, setCopiedTurnId] = useState<string | null>(null);
  const [speakingTurnId, setSpeakingTurnId] = useState<string | null>(null);
  const [savedWorkflowTurnId, setSavedWorkflowTurnId] = useState<string | null>(null);
  const [chatSearch, setChatSearch] = useState('');
  const [isEnhancingPrompt, setIsEnhancingPrompt] = useState(false);
  const [isListeningVoice, setIsListeningVoice] = useState(false);

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const sentPendingRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);

  const speechSupported =
    typeof window !== 'undefined' &&
    Boolean(
      (window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown })
        .SpeechRecognition ||
        (window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown })
          .webkitSpeechRecognition
    );

  useEffect(() => {
    try {
      const entries = Object.entries(inlineImages).slice(-24);
      localStorage.setItem(INLINE_IMAGES_STORAGE_KEY, JSON.stringify(Object.fromEntries(entries)));
    } catch {
      // Ignore storage quota limits
    }
  }, [inlineImages]);

  useEffect(() => {
    return () => {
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
      setErrorMsg('Voice dictation is not supported in this browser. Try Chrome, Edge, or Safari.');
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
          mode: imageMode ? 'image' : 'chat',
        }),
      });
      const data = (await res.json()) as { improvedPrompt?: string; error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Unable to enhance prompt right now.');
      }
      if (data.improvedPrompt) {
        setInput(data.improvedPrompt);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to enhance prompt.');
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
    const cleanSpeech = content
      .replace(/```[\s\S]*?```/g, '')
      .replace(/[#*_`>]/g, '')
      .slice(0, 2400);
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

  const readImageFile = (file: File) => {
    if (!file.type.startsWith('image/')) {
      setErrorMsg('Please attach a valid image file (PNG, JPG, WEBP).');
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      setErrorMsg('Image must be smaller than 4 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      if (commaIdx === -1) return;
      setAttachedImage({
        name: file.name || 'pasted-image.png',
        mimeType: file.type,
        base64: result.slice(commaIdx + 1),
        previewUrl: result,
      });
      setErrorMsg(null);
    };
    reader.readAsDataURL(file);
  };

  const handleCopyTurn = async (turnId: string, content: string) => {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedTurnId(turnId);
      setTimeout(() => setCopiedTurnId(null), 2000);
    } catch {
      // Clipboard blocked in non-HTTPS contexts
    }
  };

  const handleSaveReplyToWorkflow = async (turnId: string, content: string) => {
    const rawLines = content
      .split('\n')
      .map((line) => line.replace(/^[-*\d.)\s#]+/, '').trim())
      .filter((line) => line.length >= 6 && line.length <= 220);

    const stepLines = rawLines.slice(0, 8);
    if (stepLines.length === 0) {
      stepLines.push(sanitizeText(content, 200));
    }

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

  const sendMessage = useCallback(
    async (textToSend: string, depthOverride?: 'fast' | 'deep' | 'plan') => {
      const trimmed = textToSend.trim();
      const imagePayload = attachedImage;
      if ((!trimmed && !imagePayload) || isStreaming) return;

      let effectiveDepth: 'fast' | 'deep' | 'plan' = depthOverride ?? depth;
      let forceImageSlash = false;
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
        forceImageSlash = true;
        cleanedText = cleanedText.replace(/^\/image\s+/i, '').trim();
      }

      const userPrompt = cleanedText || 'Analyze this attached image clearly and helpfully.';
      const storedUserText = imagePayload
        ? `[Image: ${imagePayload.name}]\n${userPrompt}`
        : userPrompt;

      setErrorMsg(null);
      setInput('');
      setAttachedImage(null);
      setIsStreaming(true);
      setStreamingUserMsg(storedUserText);
      setStreamingReply('');

      const shouldGenerateInlineImage =
        !imagePayload && (imageMode || forceImageSlash || isExplicitImageGenerationPrompt(userPrompt));

      if (shouldGenerateInlineImage) {
        try {
          setStreamingReply('Creating your image right now...');
          const res = await authFetch('/api/ai/generate-image', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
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
          if (!res.ok) {
            throw new Error(data.error || 'Could not generate image.');
          }
          const kind = data.kind === 'raster' ? 'raster' : 'svg';
          const src =
            kind === 'raster' && data.dataUrl
              ? data.dataUrl
              : `data:image/svg+xml;charset=utf-8,${encodeURIComponent(data.svg || '')}`;
          const summaryText = `Generated ${kind === 'raster' ? 'raster image' : 'vector graphic'} for: "${userPrompt}". You can download it as a PNG below or open it in Image Studio to customize the aspect ratio and style.`;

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
          setImageMode(false);
          await incrementUsage('analysis');
        } catch (err) {
          setErrorMsg(err instanceof Error ? err.message : 'Unable to generate image right now.');
        } finally {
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

      try {
        const res = await authFetch('/api/ai/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            messages: history,
            message: userPrompt,
            depth: effectiveDepth,
            personalization: personalProfile,
            ...(imagePayload
              ? { imageBase64: imagePayload.base64, imageMimeType: imagePayload.mimeType }
              : {}),
          }),
        });

        if (!res.ok) {
          const errData = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(errData.error || 'Unable to get a response right now.');
        }

        const reader = res.body?.getReader();
        if (!reader) {
          throw new Error('Streaming connection unavailable.');
        }

        const decoder = new TextDecoder();
        let buffer = '';
        let fullText = '';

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
            if (payload.error) {
              throw new Error(payload.error);
            }
            if (payload.delta) {
              fullText += payload.delta;
              setStreamingReply(fullText);
            }
          }
        }

        const finalReply = fullText.trim() || 'I finished processing your request, though no text was returned.';
        await saveConversationTurn(activeConversationId, storedUserText, finalReply, 'chat');
        await incrementUsage('message');
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Something went wrong while chatting.');
      } finally {
        setIsStreaming(false);
        setStreamingUserMsg(null);
        setStreamingReply('');
      }
    },
    [activeConv, activeConversationId, attachedImage, depth, imageMode, incrementUsage, isStreaming, personalProfile, saveConversationTurn]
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
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeConv?.messages.length, streamingReply]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void sendMessage(input);
  };

  return (
    <div className="h-[calc(100vh-3.5rem)] flex flex-col lg:flex-row">
      {/* Conversation History Rail */}
      <aside
        className={`lg:w-64 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 flex-col gap-3 shrink-0 ${
          conversations.length === 0 ? 'hidden lg:flex' : 'flex'
        }`}
      >
        <div className="hidden lg:flex flex-col gap-2">
          <button
            type="button"
            onClick={() => {
              startNewConversation();
              setErrorMsg(null);
            }}
            className="inline-flex w-full items-center justify-center gap-2 px-3.5 py-2 rounded-lg bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 transition-colors whitespace-nowrap"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>New Conversation</span>
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setTemplatesOpen((prev) => !prev)}
              className={`flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
                templatesOpen
                  ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Prompts</span>
            </button>
            {activeConv && (
              <button
                type="button"
                onClick={handleExportConversation}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
              >
                <FileDown className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Export</span>
              </button>
            )}
          </div>
        </div>

        {conversations.length > 0 && (
          <div className="hidden lg:block relative">
            <Search
              className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              value={chatSearch}
              onChange={(e) => setChatSearch(e.target.value)}
              placeholder="Filter chats..."
              aria-label="Filter conversations"
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pl-8 pr-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-blue-600"
            />
          </div>
        )}

        <div className="flex lg:flex-col gap-1.5 overflow-x-auto lg:overflow-y-auto lg:flex-1">
          {conversations.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 px-2 py-2 hidden lg:block">
              Your conversation history will appear here.
            </p>
          ) : (
            conversations
              .filter((c) => {
                const q = chatSearch.trim().toLowerCase();
                return !q || c.title.toLowerCase().includes(q) || c.preview.toLowerCase().includes(q);
              })
              .map((conv) => {
              const isSelected = conv.id === activeConversationId;
              return (
                <div
                  key={conv.id}
                  className={`group flex items-center justify-between gap-1 rounded-lg px-2.5 py-2 text-sm transition-colors shrink-0 max-w-[220px] lg:max-w-none ${
                    isSelected
                      ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-medium'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setActiveConversationId(conv.id);
                      setErrorMsg(null);
                    }}
                    className="flex-1 text-left truncate"
                  >
                    {conv.title}
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete conversation ${conv.title}`}
                    onClick={() => void deleteConversation(conv.id)}
                    className="p-1 rounded text-slate-400 hover:text-red-600 dark:hover:text-red-400 opacity-70 lg:opacity-0 lg:group-hover:opacity-100 transition-opacity"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </aside>

      {/* Main Chat Canvas */}
      <div className="flex-1 flex flex-col min-w-0 bg-slate-50 dark:bg-slate-950">
        <div className="flex-1 overflow-y-auto px-4 md:px-8 py-6">
          <div className="max-w-3xl mx-auto space-y-6">
            {!activeConv && !streamingUserMsg ? (
              <div className="py-8 md:py-14 space-y-8">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                  <div className="space-y-2">
                    <h2 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
                      Ask BRIVS AI anything
                    </h2>
                    <p className="text-sm text-slate-600 dark:text-slate-400">
                      Ask a question, test an idea, or pick one of these starters to see how BRIVS AI guides you step by step.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPersonalizeOpen(true)}
                    className="self-start inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Personalize AI</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {STARTER_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => void sendMessage(prompt)}
                      className="text-left p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-500/60 dark:hover:border-blue-500/60 text-sm text-slate-700 dark:text-slate-300 leading-relaxed transition-colors"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <>
                {(activeConv?.messages ?? []).map((turn, idx, arr) => {
                  const isLastAssistant =
                    turn.role === 'assistant' && idx === arr.length - 1 && !isStreaming;
                  return (
                  <div
                    key={turn.id}
                    className={`flex ${turn.role === 'user' ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`max-w-[85%] rounded-2xl px-4 py-3 ${
                        turn.role === 'user'
                          ? 'bg-blue-600 text-white'
                          : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200 w-full'
                      }`}
                    >
                      {turn.role === 'user' ? (
                        <p className="text-[15px] leading-relaxed whitespace-pre-wrap">{turn.content}</p>
                      ) : (
                        <div className="space-y-3">
                          <div className="flex items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
                            <span>BRIVS AI · {turn.createdAtLabel}</span>
                            <div className="flex flex-wrap items-center gap-3 shrink-0">
                              <button
                                type="button"
                                onClick={() => toggleSpeakTurn(turn.id, turn.content)}
                                className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 whitespace-nowrap"
                              >
                                {speakingTurnId === turn.id ? (
                                  <Square className="w-3 h-3 text-blue-600" aria-hidden="true" />
                                ) : (
                                  <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                                )}
                                <span>{speakingTurnId === turn.id ? 'Stop' : 'Listen'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleCopyTurn(turn.id, turn.content)}
                                className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 whitespace-nowrap"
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
                                onClick={() => launchMakeWithIdea(turn.content.slice(0, 1200))}
                                className="text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap"
                              >
                                Turn into Project
                              </button>
                              <button
                                type="button"
                                onClick={() => launchImageWithPrompt(turn.content.slice(0, 400))}
                                className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 whitespace-nowrap"
                              >
                                <ImageIcon className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>Create Image</span>
                              </button>
                            </div>
                          </div>
                          <MarkdownContent content={turn.content} />
                          {activeConv && inlineImages[`${activeConv.id}:${turn.content}`] && (
                            <div className="pt-2 space-y-2.5 border-t border-slate-100 dark:border-slate-800">
                              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3 flex items-center justify-center">
                                <img
                                  src={inlineImages[`${activeConv.id}:${turn.content}`].src}
                                  alt={inlineImages[`${activeConv.id}:${turn.content}`].prompt}
                                  className="max-h-72 w-auto object-contain rounded"
                                />
                              </div>
                              <div className="flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() =>
                                    void downloadInlinePng(inlineImages[`${activeConv.id}:${turn.content}`])
                                  }
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-medium hover:bg-blue-700 whitespace-nowrap"
                                >
                                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>Download PNG</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    launchImageWithPrompt(inlineImages[`${activeConv.id}:${turn.content}`].prompt)
                                  }
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                                >
                                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>Customize in Image Studio</span>
                                </button>
                              </div>
                            </div>
                          )}
                          {isLastAssistant && !inlineImages[`${activeConv?.id ?? ''}:${turn.content}`] && (
                            <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-2">
                              <span className="text-[11px] text-slate-400 mr-1">Refine:</span>
                              <button
                                type="button"
                                onClick={() =>
                                  void sendMessage(
                                    'Tighten your previous response into crisp bullet points while keeping every key fact.',
                                    'fast'
                                  )
                                }
                                className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                              >
                                Make Shorter
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setDepth('deep');
                                  void sendMessage(
                                    'Go deeper on your previous response with concrete examples, trade-offs, and key numbers.',
                                    'deep'
                                  );
                                }}
                                className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                              >
                                Go Deeper
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setDepth('plan');
                                  void sendMessage(
                                    'Turn your previous answer into an ordered execution checklist with quick wins first.',
                                    'plan'
                                  );
                                }}
                                className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                              >
                                Action Checklist
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleSaveReplyToWorkflow(turn.id, turn.content)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/30 whitespace-nowrap"
                              >
                                <CheckSquare className="w-3 h-3" aria-hidden="true" />
                                <span>
                                  {savedWorkflowTurnId === turn.id ? 'Saved to Workflows' : 'Save to Workflows'}
                                </span>
                              </button>
                              {savedWorkflowTurnId === turn.id && (
                                <button
                                  type="button"
                                  onClick={() => setActiveView('workflows')}
                                  className="text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap"
                                >
                                  Open Workflows →
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                  );
                })}

                {streamingUserMsg && (
                  <div className="flex justify-end">
                    <div className="max-w-[85%] rounded-2xl px-4 py-3 bg-blue-600 text-white">
                      <p className="text-[15px] leading-relaxed whitespace-pre-wrap">{streamingUserMsg}</p>
                    </div>
                  </div>
                )}

                {isStreaming && (
                  <div className="flex justify-start">
                    <div className="w-full rounded-2xl px-4 py-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                      <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 mb-2">
                        <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                        <span>BRIVS AI is thinking</span>
                      </div>
                      {streamingReply ? (
                        <MarkdownContent content={streamingReply} />
                      ) : (
                        <p className="text-sm text-slate-400">Preparing a clear answer...</p>
                      )}
                    </div>
                  </div>
                )}
              </>
            )}

            {errorMsg && (
              <div
                role="alert"
                className="rounded-xl border border-red-300 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-sm text-red-700 dark:text-red-300"
              >
                {errorMsg}
              </div>
            )}

            <div ref={bottomRef} />
          </div>
        </div>

        {/* Chat Input Bar */}
        <div className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 md:px-8 py-3">
          <div className="max-w-3xl mx-auto space-y-2">
            {templatesOpen && (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Prompt Library — click to fill input
                  </span>
                  <button
                    type="button"
                    onClick={() => setTemplatesOpen(false)}
                    className="text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                  >
                    Close
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {PROMPT_LIBRARY.map((tpl) => (
                    <button
                      key={tpl.title}
                      type="button"
                      onClick={() => {
                        setInput(tpl.prompt);
                        if (tpl.category === 'Visuals') setImageMode(true);
                        setTemplatesOpen(false);
                      }}
                      className="text-left p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-blue-500/60 transition-colors"
                    >
                      <p className="text-[11px] font-medium text-blue-600 dark:text-blue-400">
                        {tpl.category}
                      </p>
                      <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {tpl.title}
                      </p>
                    </button>
                  ))}
                </div>
              </div>
            )}
            {attachedImage && (
              <div className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                <div className="flex items-center gap-2.5 min-w-0">
                  <img
                    src={attachedImage.previewUrl}
                    alt={attachedImage.name}
                    className="w-10 h-10 rounded object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                  />
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-200 truncate">
                    {attachedImage.name}
                  </span>
                </div>
                <button
                  type="button"
                  aria-label="Remove attached image"
                  onClick={() => setAttachedImage(null)}
                  className="p-1 rounded text-slate-500 hover:text-red-600"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            )}

              <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
                <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800">
                  {(
                    [
                      { id: 'fast', label: 'Fast Reply' },
                      { id: 'deep', label: 'Deep Analysis' },
                      { id: 'plan', label: 'Action Plan' },
                    ] as const
                  ).map((modeOpt) => (
                    <button
                      key={modeOpt.id}
                      type="button"
                      onClick={() => setDepth(modeOpt.id)}
                      className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                        depth === modeOpt.id
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                      }`}
                    >
                      {modeOpt.label}
                    </button>
                  ))}
                </div>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  {imageMode
                    ? 'Inline image mode active'
                    : depth === 'deep'
                    ? 'Structured breakdown, trade-offs & edge cases'
                    : depth === 'plan'
                    ? 'Phased timeline, owners & execution checklist'
                    : 'Direct, high-signal answers'}
                </span>
              </div>
              <form onSubmit={handleSubmit} className="flex items-end gap-2.5">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) readImageFile(file);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                aria-label="Attach image"
                onClick={() => fileInputRef.current?.click()}
                className="h-10 w-10 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0"
              >
                <Paperclip className="w-4 h-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label="Toggle image generation mode"
                aria-pressed={imageMode}
                onClick={() => setImageMode((prev) => !prev)}
                className={`h-10 px-3 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                  imageMode
                    ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                    : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <ImageIcon className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">{imageMode ? 'Image: On' : 'Create Image'}</span>
              </button>
              {speechSupported && (
                <button
                  type="button"
                  aria-label={isListeningVoice ? 'Stop voice dictation' : 'Start voice dictation'}
                  title={isListeningVoice ? 'Stop listening' : 'Speak prompt'}
                  onClick={toggleVoiceInput}
                  className={`h-10 w-10 rounded-xl border flex items-center justify-center transition-colors shrink-0 ${
                    isListeningVoice
                      ? 'border-red-500 bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {isListeningVoice ? (
                    <MicOff className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <Mic className="w-4 h-4" aria-hidden="true" />
                  )}
                </button>
              )}
              {input.trim().length > 0 && (
                <button
                  type="button"
                  onClick={() => void handleEnhanceInputPrompt()}
                  disabled={isEnhancingPrompt || isStreaming}
                  title="Polish & strengthen your prompt before sending"
                  className="h-10 px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  {isEnhancingPrompt ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Wand2 className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" aria-hidden="true" />
                  )}
                  <span className="hidden md:inline">Polish</span>
                </button>
              )}
              <label htmlFor="chat-message-input" className="sr-only">
                Message BRIVS AI
              </label>
              <textarea
                id="chat-message-input"
                rows={1}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onPaste={(e) => {
                  const item = Array.from(e.clipboardData.items).find((i) => i.type.startsWith('image/'));
                  const file = item?.getAsFile();
                  if (file) readImageFile(file);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void sendMessage(input);
                  }
                }}
                placeholder={
                  imageMode
                    ? 'Describe the image or logo you want BRIVS AI to create...'
                    : 'Ask anything, paste a screenshot, or type /deep, /plan, or /image...'
                }
                className="flex-1 resize-none rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-4 py-2.5 text-sm md:text-base text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              <button
                type="submit"
                disabled={isStreaming || (!input.trim() && !attachedImage)}
                aria-label="Send message"
                className="h-10 w-10 rounded-xl bg-blue-600 text-white flex items-center justify-center hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors shrink-0"
              >
                {isStreaming ? (
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                ) : (
                  <ArrowUp className="w-4 h-4" aria-hidden="true" />
                )}
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
