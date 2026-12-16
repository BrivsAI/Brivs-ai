import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckSquare,
  Download,
  Loader2,
  MessageSquare,
  Monitor,
  Play,
  ShieldCheck,
  Square,
  Terminal,
  Upload,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { authFetch } from '../utils/apiClient';

interface ScreenAnalysisResult {
  summary: string;
  observations: string[];
  nextActions: string[];
  workflowTitle: string;
  workflowSteps: string[];
  capturedAtLabel: string;
}

const LOCAL_BRIDGE_STARTER = `#!/usr/bin/env node
/**
 * BRIVS Local Desktop Bridge (Starter)
 * ------------------------------------------------------------
 * Hosted web apps (like brivs-ai.onrender.com) run inside the browser
 * security sandbox and cannot directly control your OS mouse/keyboard.
 *
 * Run this companion server locally on your own machine when you want
 * OS-level automation (via Playwright or nut.js) with explicit approval.
 *
 * Quick start:
 *   node brivs-desktop-bridge.mjs
 */
import http from 'node:http';
import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';

const PORT = 4789;
const ALLOWED_ORIGIN = process.env.BRIVS_ORIGIN || 'https://brivs-ai.onrender.com';

const rl = readline.createInterface({ input, output });

const server = http.createServer(async (req, res) => {
  const origin = req.headers.origin || '';
  if (origin === ALLOWED_ORIGIN || origin.startsWith('http://localhost:') || origin.startsWith('http://127.0.0.1:')) {
    res.setHeader('Access-Control-Allow-Origin', origin);
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  if (req.url === '/health' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, mode: 'human-in-the-loop', port: PORT }));
    return;
  }

  if (req.url === '/execute-step' && req.method === 'POST') {
    let body = '';
    for await (const chunk of req) body += chunk;
    const payload = JSON.parse(body || '{}');

    console.log('\\n[BRIVS Bridge] Requested action:', payload.action, payload.target || '');
    const answer = await rl.question('Approve this desktop step? (yes/no): ');
    const approved = answer.trim().toLowerCase() === 'yes';

    if (!approved) {
      res.writeHead(403, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, status: 'declined_by_user' }));
      return;
    }

    // Plug in Playwright (browser automation) or @nut-tree-fork/nut-js (OS mouse/keyboard) here.
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, status: 'approved_dry_run', action: payload.action }));
    return;
  }

  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: 'Not found' }));
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(\`BRIVS Local Desktop Bridge listening on http://127.0.0.1:\${PORT}\`);
  console.log('Press Ctrl+C at any time to stop immediately.');
});
`;

export function CopilotWorkspace() {
  const { saveWorkflow, setActiveView, incrementUsage, launchChatWithPrompt } = useWorkspace();

  const [activeTab, setActiveTab] = useState<'screen' | 'desktop'>('screen');
  const [focusMode, setFocusMode] = useState<'assist' | 'trading' | 'tasks'>('assist');
  const [goal, setGoal] = useState('');
  const [isSharing, setIsSharing] = useState(false);
  const [autoWatch, setAutoWatch] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<ScreenAnalysisResult | null>(null);
  const [lastPreviewUrl, setLastPreviewUrl] = useState<string | null>(null);

  const [bridgeCheckResult, setBridgeCheckResult] = useState<string | null>(null);
  const [checkingBridge, setCheckingBridge] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const stopScreenShare = useCallback(() => {
    setAutoWatch(false);
    setIsSharing(false);
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      stopScreenShare();
    };
  }, [stopScreenShare]);

  const analyzeImagePayload = useCallback(
    async (base64: string, mimeType: string, previewUrl: string) => {
      if (!base64 || isAnalyzing) return;
      setErrorMsg(null);
      setIsAnalyzing(true);
      setLastPreviewUrl(previewUrl);

      try {
        const res = await authFetch('/api/ai/analyze-screen', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            imageBase64: base64,
            mimeType,
            focusMode,
            goal,
          }),
        });
        const data = (await res.json()) as Partial<ScreenAnalysisResult> & { error?: string };
        if (!res.ok) {
          throw new Error(data.error || 'Could not analyze screen frame.');
        }

        setAnalysis({
          summary: data.summary || 'Screen snapshot analyzed.',
          observations: Array.isArray(data.observations) ? data.observations : [],
          nextActions: Array.isArray(data.nextActions) ? data.nextActions : [],
          workflowTitle: data.workflowTitle || 'Screen Copilot Action Plan',
          workflowSteps: Array.isArray(data.workflowSteps) ? data.workflowSteps : [],
          capturedAtLabel: new Date().toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
          }),
        });

        await incrementUsage('analysis');
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to analyze shared screen.');
        setAutoWatch(false);
      } finally {
        setIsAnalyzing(false);
      }
    },
    [focusMode, goal, incrementUsage, isAnalyzing]
  );

  const handleScreenshotFile = useCallback(
    (file: File) => {
      if (!file.type.startsWith('image/')) {
        setErrorMsg('Please select an image screenshot (PNG, JPG, WEBP).');
        return;
      }
      if (file.size > 5 * 1024 * 1024) {
        setErrorMsg('Screenshot must be smaller than 5 MB.');
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        const result = typeof reader.result === 'string' ? reader.result : '';
        const commaIdx = result.indexOf(',');
        if (commaIdx === -1) return;
        stopScreenShare();
        void analyzeImagePayload(result.slice(commaIdx + 1), file.type, result);
      };
      reader.readAsDataURL(file);
    },
    [analyzeImagePayload, stopScreenShare]
  );

  const startScreenShare = async () => {
    setErrorMsg(null);
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getDisplayMedia !== 'function') {
      setErrorMsg(
        'Live screen sharing is not available in this embedded frame or browser. Open the app in a full browser tab, or click Upload Screenshot / press Ctrl+V below.'
      );
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 10, max: 15 } },
        audio: false,
      });
      streamRef.current = stream;
      setIsSharing(true);

      const [videoTrack] = stream.getVideoTracks();
      if (videoTrack) {
        videoTrack.onended = () => {
          stopScreenShare();
        };
      }

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
    } catch (err) {
      const inIframe = typeof window !== 'undefined' && window.self !== window.top;
      if (err instanceof Error && err.name === 'NotAllowedError') {
        setErrorMsg(
          inIframe
            ? 'Live screen capture is blocked by the preview iframe or cancelled. Open your live site in a full browser tab for live video sharing—or use Upload Screenshot / Ctrl+V right here.'
            : 'Screen share permission was cancelled or denied in OS privacy settings. You can still Upload Screenshot or press Ctrl+V right here.'
        );
      } else {
        setErrorMsg(
          err instanceof Error
            ? `${err.message} You can also Upload Screenshot or press Ctrl+V below.`
            : 'Unable to start screen sharing. Try Upload Screenshot or Ctrl+V below.'
        );
      }
      stopScreenShare();
    }
  };

  useEffect(() => {
    if (isSharing && videoRef.current && streamRef.current && videoRef.current.srcObject !== streamRef.current) {
      videoRef.current.srcObject = streamRef.current;
      void videoRef.current.play().catch(() => {});
    }
  }, [isSharing]);

  const captureAndAnalyze = useCallback(async () => {
    const video = videoRef.current;
    if (!video || !streamRef.current || video.videoWidth === 0 || video.videoHeight === 0) {
      setErrorMsg('Share a browser tab/screen first, or upload/paste a screenshot.');
      return;
    }
    if (isAnalyzing) return;

    const maxWidth = 1280;
    const scale = Math.min(1, maxWidth / video.videoWidth);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      setErrorMsg('Could not prepare frame buffer.');
      return;
    }

    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.78);
    const commaIdx = dataUrl.indexOf(',');
    const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : '';
    if (!base64) {
      setErrorMsg('Empty screen capture.');
      return;
    }

    await analyzeImagePayload(base64, 'image/jpeg', dataUrl);
  }, [analyzeImagePayload, isAnalyzing]);

  useEffect(() => {
    if (!isSharing || !autoWatch) return;
    const timer = window.setInterval(() => {
      void captureAndAnalyze();
    }, 15000);
    return () => window.clearInterval(timer);
  }, [autoWatch, captureAndAnalyze, isSharing]);

  const handleTurnIntoWorkflow = async () => {
    if (!analysis) return;
    const stepsSource =
      analysis.workflowSteps.length > 0 ? analysis.workflowSteps : analysis.nextActions;
    if (stepsSource.length === 0) return;

    await saveWorkflow({
      id: `wf_${Date.now()}`,
      title: analysis.workflowTitle || 'Screen Copilot Plan',
      goal: analysis.summary,
      category: focusMode === 'trading' ? 'Trading & Markets' : 'Screen Copilot',
      steps: stepsSource.slice(0, 12).map((step, idx) => ({
        id: `sc_${idx}_${Date.now()}`,
        title: step,
        done: false,
      })),
    });
    setActiveView('workflows');
  };

  const downloadLocalBridge = () => {
    const blob = new Blob([LOCAL_BRIDGE_STARTER], { type: 'text/javascript;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'brivs-desktop-bridge.mjs';
    a.click();
    URL.revokeObjectURL(url);
  };

  const checkLocalBridge = async () => {
    setCheckingBridge(true);
    setBridgeCheckResult(null);
    try {
      const controller = new AbortController();
      const id = window.setTimeout(() => controller.abort(), 2500);
      const res = await fetch('http://127.0.0.1:4789/health', { signal: controller.signal });
      window.clearTimeout(id);
      if (!res.ok) throw new Error('Bridge returned non-OK status');
      const data = (await res.json()) as { mode?: string };
      setBridgeCheckResult(`Connected to local bridge on 127.0.0.1:4789 (${data.mode || 'ready'}).`);
    } catch {
      setBridgeCheckResult(
        'No local bridge detected on http://127.0.0.1:4789. Download and run brivs-desktop-bridge.mjs on your computer if you want OS-level control.'
      );
    } finally {
      setCheckingBridge(false);
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-6 py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1.5">
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
            Screen Copilot & Desktop Control
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Share any browser tab, chart window, or desktop app for real-time AI vision guidance, or explore how far desktop takeover can reach.
          </p>
        </div>

        <div className="inline-flex p-1 rounded-lg bg-slate-100 dark:bg-slate-800 shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('screen')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
              activeTab === 'screen'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            Live Screen Copilot
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('desktop')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
              activeTab === 'desktop'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            Desktop Takeover Guide
          </button>
        </div>
      </div>

      {activeTab === 'screen' ? (
        <div
          className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start"
          onPaste={(e) => {
            const item = Array.from(e.clipboardData.items).find((i) => i.type.startsWith('image/'));
            const file = item?.getAsFile();
            if (file) handleScreenshotFile(file);
          }}
        >
          {/* Left: Screen Capture & Live Video */}
          <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                1. Share Screen or Upload Screenshot
              </h2>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) handleScreenshotFile(file);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isAnalyzing}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap"
                >
                  <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Upload Screenshot</span>
                </button>
                {!isSharing ? (
                  <button
                    type="button"
                    onClick={() => void startScreenShare()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 text-white text-xs font-medium hover:bg-blue-700 whitespace-nowrap"
                  >
                    <Play className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Share Screen / Tab</span>
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => void captureAndAnalyze()}
                      disabled={isAnalyzing}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 text-white text-xs font-medium hover:bg-blue-700 disabled:opacity-60 whitespace-nowrap"
                    >
                      {isAnalyzing ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                      <span>{isAnalyzing ? 'Analyzing Frame...' : 'Analyze Frame Now'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={stopScreenShare}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                    >
                      <Square className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Stop</span>
                    </button>
                  </>
                )}
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-950 overflow-hidden aspect-video flex items-center justify-center">
              {isSharing ? (
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className="w-full h-full object-contain"
                />
              ) : lastPreviewUrl ? (
                <img
                  src={lastPreviewUrl}
                  alt="Last analyzed screen frame"
                  className="w-full h-full object-contain opacity-90"
                />
              ) : (
                <div className="text-center px-6 space-y-2">
                  <Monitor className="w-8 h-8 text-slate-500 mx-auto" aria-hidden="true" />
                  <p className="text-sm font-medium text-slate-300">
                    Nothing shared yet
                  </p>
                  <p className="text-xs text-slate-400 max-w-sm mx-auto">
                    Click Share Screen / Tab (works on full browser tabs like your Render site), or press Ctrl+V / click Upload Screenshot anywhere here to analyze a snapshot instantly.
                  </p>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-100 dark:border-slate-800">
              <div className="space-y-1.5">
                <label htmlFor="copilot-mode" className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                  Copilot Focus Mode
                </label>
                <select
                  id="copilot-mode"
                  value={focusMode}
                  onChange={(e) => setFocusMode(e.target.value as 'assist' | 'trading' | 'tasks')}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  <option value="assist">General Step-by-Step Guidance</option>
                  <option value="trading">Trading Chart & Levels Vision</option>
                  <option value="tasks">Extract Tasks & Action Items</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <span className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                  Auto-Watch Interval
                </span>
                <label className="flex items-center gap-2.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-700 dark:text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoWatch}
                    disabled={!isSharing}
                    onChange={(e) => setAutoWatch(e.target.checked)}
                    className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                  />
                  <span>Check screen every 15s while sharing</span>
                </label>
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="copilot-goal" className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                What are you trying to do on that screen? (optional)
              </label>
              <input
                id="copilot-goal"
                type="text"
                value={goal}
                onChange={(e) => setGoal(e.target.value)}
                placeholder="e.g. Tell me where key resistance sits on this chart, or guide me through this settings page"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            {errorMsg && (
              <p role="alert" className="text-sm text-red-600 dark:text-red-400">
                {errorMsg}
              </p>
            )}
          </div>

          {/* Right: Structured Copilot Output */}
          <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-5">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                2. Live Guidance & Actions
              </h2>
              {analysis && (
                <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                  {analysis.capturedAtLabel}
                </span>
              )}
            </div>

            {!analysis ? (
              <div className="py-12 text-center space-y-2">
                <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                  Waiting for your first screen capture
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xs mx-auto">
                  Start sharing a screen or tab, then press Analyze Frame Now to inspect what is visible and get guided next actions.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1">
                  <p className="text-xs font-medium text-blue-600 dark:text-blue-400">
                    What BRIVS Sees
                  </p>
                  <p className="text-sm text-slate-800 dark:text-slate-200 leading-relaxed">
                    {analysis.summary}
                  </p>
                </div>

                {analysis.observations.length > 0 && (
                  <div className="space-y-1.5">
                    <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Key Observations
                    </h3>
                    <ul className="list-disc pl-5 space-y-1 text-sm text-slate-600 dark:text-slate-400">
                      {analysis.observations.map((obs, idx) => (
                        <li key={idx}>{obs}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {analysis.nextActions.length > 0 && (
                  <div className="space-y-1.5">
                    <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Recommended Next Steps
                    </h3>
                    <ol className="list-decimal pl-5 space-y-1.5 text-sm text-slate-800 dark:text-slate-200">
                      {analysis.nextActions.map((act, idx) => (
                        <li key={idx}>{act}</li>
                      ))}
                    </ol>
                  </div>
                )}

                <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void handleTurnIntoWorkflow()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium hover:opacity-90 whitespace-nowrap"
                  >
                    <CheckSquare className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Turn into Workflow</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      launchChatWithPrompt(
                        `Here is what BRIVS Screen Copilot saw on my screen:\nSummary: ${analysis.summary}\nNext actions: ${analysis.nextActions.join('; ')}\nHelp me walk through step 1 in detail.`
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                  >
                    <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Discuss in Chat</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
        /* Desktop Takeover Roadmap & Local Companion Bridge */
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-3">
              <div className="flex items-center gap-2 text-blue-600 dark:text-blue-400 text-xs font-semibold">
                <Monitor className="w-4 h-4" aria-hidden="true" />
                <span>Stage 1 · Live in Your Browser Today</span>
              </div>
              <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                Screen & Tab Vision Copilot
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                On <span className="font-mono text-xs">brivs-ai.onrender.com</span>, BRIVS AI can already watch any shared screen, trading chart, or browser tab using Groq Vision, diagnose what is on screen, guide your clicks step-by-step, and turn those observations into live workflows inside your workspace.
              </p>
              <ul className="list-disc pl-5 space-y-1 text-sm text-slate-700 dark:text-slate-300">
                <li>Works in Chrome, Edge, and Firefox with zero local install</li>
                <li>Captures frames only while you explicitly share your screen</li>
                <li>Inside BRIVS AI, tabs can launch tasks, images, and trade setups automatically</li>
              </ul>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-3">
              <div className="flex items-center gap-2 text-slate-700 dark:text-slate-300 text-xs font-semibold">
                <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                <span>Stage 2 · OS-Level Mouse & Keyboard Control</span>
              </div>
              <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                Why True Desktop Takeover Needs a Local Bridge
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                Every web browser enforces a strict security sandbox: a website hosted on Render cannot take over your OS cursor, type into another app, or submit brokerage orders on your desktop. To reach full hands-free desktop or browser automation safely, you pair BRIVS AI with a tiny local companion app running on your own computer.
              </p>
              <ul className="list-disc pl-5 space-y-1 text-sm text-slate-700 dark:text-slate-300">
                <li>Browser automation: pair the bridge with Playwright to fill forms or fetch tabs</li>
                <li>Desktop cursor/keys: pair the bridge with nut.js or Electron</li>
                <li>Safety first: requires local step confirmation + instant Ctrl+C kill switch</li>
              </ul>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                  <Terminal className="w-4 h-4 text-blue-600" aria-hidden="true" />
                  <span>Starter Local Companion Bridge (Node.js)</span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Run locally on <span className="font-mono">127.0.0.1:4789</span> when you want to wire Playwright or desktop control with human approval before every action.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={downloadLocalBridge}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 text-white text-xs font-medium hover:bg-blue-700 whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Download brivs-desktop-bridge.mjs</span>
                </button>
                <button
                  type="button"
                  onClick={() => void checkLocalBridge()}
                  disabled={checkingBridge}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  {checkingBridge && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                  <span>Test Local Bridge</span>
                </button>
              </div>
            </div>

            {bridgeCheckResult && (
              <p className="text-xs text-slate-700 dark:text-slate-300 px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                {bridgeCheckResult}
              </p>
            )}

            <div className="text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-1 text-slate-700 dark:text-slate-300">
              <p># 1. Download brivs-desktop-bridge.mjs and run it in your terminal:</p>
              <p>node brivs-desktop-bridge.mjs</p>
              <p className="pt-1"># 2. Click Test Local Bridge above to verify 127.0.0.1:4789 responds.</p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
