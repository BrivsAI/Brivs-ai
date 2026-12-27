import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Camera,
  Check,
  CheckSquare,
  Copy,
  Download,
  ExternalLink,
  Loader2,
  MessageSquare,
  Monitor,
  PictureInPicture2,
  Play,
  RefreshCw,
  Send,
  Share2,
  ShieldCheck,
  Square,
  Terminal,
  Upload,
  Wallet,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { authFetch } from '../utils/apiClient';
import {
  buildHudUrl,
  publishHudState,
  subscribeHudState,
  type LiveHudSnapshot,
} from '../utils/hudSync';
import {
  analyzeMarketData,
  computeMarketPlaybook,
  type MarketCandle,
} from '../utils/tradingEngine';
import { MarkdownContent } from './MarkdownContent';
import { downloadAnalysisShareCard } from '../utils/shareAnalysisCard';

function normalizeLiveSymbol(raw: string): string {
  const s = raw.trim().toUpperCase().replace(/\s+/g, '');
  if (s === 'XAUUSD' || s === 'XAU/USD' || s === 'GOLD') return 'GC=F';
  if (s === 'XAGUSD' || s === 'SILVER') return 'SI=F';
  if (s === 'WTI' || s === 'USOIL' || s === 'OIL') return 'CL=F';
  if (s === 'BTC' || s === 'BTCUSD') return 'BTC-USD';
  if (s === 'ETH' || s === 'ETHUSD') return 'ETH-USD';
  if (s === 'SOL' || s === 'SOLUSD') return 'SOL-USD';
  if (s === 'SPX' || s === 'US500') return '^GSPC';
  if (s === 'NDX' || s === 'NAS100') return '^NDX';
  return s;
}

interface TradeReadResult {
  bias: string;
  convictionPct: number;
  setupGrade: string;
  entryZone: string;
  invalidation: string;
  targets: string;
  ifThenPlan: string;
  trapWarning: string;
}

interface ScreenAnalysisResult {
  summary: string;
  observations: string[];
  nextActions: string[];
  workflowTitle: string;
  workflowSteps: string[];
  tradeRead?: TradeReadResult;
  capturedAtLabel: string;
}

interface FrameHistoryEntry {
  id: string;
  previewUrl: string;
  base64: string;
  mimeType: string;
  analysis: ScreenAnalysisResult;
  followUps: Array<{ q: string; a: string }>;
}

const LOCAL_BRIDGE_STARTER = `#!/usr/bin/env node
/**
 * BRIVS Local Desktop Bridge (Starter)
 * ------------------------------------------------------------
 * Hosted web apps run inside the browser security sandbox and cannot
 * directly control your OS mouse/keyboard.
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
const ALLOWED_ORIGIN = process.env.BRIVS_ORIGIN || process.env.BASE_URL || 'https://your-domain.com';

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

interface CopilotWorkspaceProps {
  embedded?: boolean;
  onSendToPaper?: (symbol: string) => void;
}

export function CopilotWorkspace({ embedded = false, onSendToPaper }: CopilotWorkspaceProps = {}) {
  const { saveWorkflow, setActiveView, incrementUsage, launchChatWithPrompt } = useWorkspace();

  const [activeTab, setActiveTab] = useState<'screen' | 'desktop'>('screen');
  const [focusMode, setFocusMode] = useState<'assist' | 'trading' | 'tasks'>('trading');
  const [goal, setGoal] = useState('');
  const [isSharing, setIsSharing] = useState(false);
  const [autoWatch, setAutoWatch] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<ScreenAnalysisResult | null>(null);
  const [lastPreviewUrl, setLastPreviewUrl] = useState<string | null>(null);
  const [lastImagePayload, setLastImagePayload] = useState<{ base64: string; mimeType: string } | null>(null);
  const [frameHistory, setFrameHistory] = useState<FrameHistoryEntry[]>([]);
  const [activeFrameId, setActiveFrameId] = useState<string | null>(null);
  const [checkedActions, setCheckedActions] = useState<Record<number, boolean>>({});
  const [followUpInput, setFollowUpInput] = useState('');
  const [isAskingFollowUp, setIsAskingFollowUp] = useState(false);
  const [followUps, setFollowUps] = useState<Array<{ q: string; a: string }>>([]);
  const [copiedBridge, setCopiedBridge] = useState(false);
  const [copiedHudLink, setCopiedHudLink] = useState(false);
  const [pipNotice, setPipNotice] = useState<string | null>(null);
  const [pipActive, setPipActive] = useState(false);
  const [watchIntervalSec, setWatchIntervalSec] = useState<20 | 30 | 60>(30);
  const [liveTickerInput, setLiveTickerInput] = useState('GC=F');
  const [isSyncingTicker, setIsSyncingTicker] = useState(false);
  const [autoRetryNote, setAutoRetryNote] = useState<string | null>(null);

  const [bridgeCheckResult, setBridgeCheckResult] = useState<string | null>(null);
  const [checkingBridge, setCheckingBridge] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const pipWindowRef = useRef<Window | null>(null);

  const renderPipContent = useCallback(
    (snap: LiveHudSnapshot | null) => {
      const pipWin = pipWindowRef.current;
      if (!pipWin || pipWin.closed) return;
      const doc = pipWin.document;
      const root = doc.getElementById('brivs-pip-root');
      if (!root) return;

      const clearChildren = (el: HTMLElement) => {
        while (el.firstChild) el.removeChild(el.firstChild);
      };
      clearChildren(root);

      const mk = <K extends keyof HTMLElementTagNameMap>(
        tag: K,
        text?: string,
        style?: Partial<CSSStyleDeclaration>
      ) => {
        const el = doc.createElement(tag);
        if (text !== undefined) el.textContent = text;
        if (style) Object.assign(el.style, style);
        return el;
      };

      const header = mk('div', undefined, {
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: '8px',
        paddingBottom: '6px',
        borderBottom: '1px solid #1e293b',
      });
      header.appendChild(
        mk('strong', 'BRIVS Live HUD', { fontSize: '12px', color: '#f8fafc' })
      );
      header.appendChild(
        mk('span', snap ? snap.capturedAtLabel : 'Waiting', {
          fontSize: '11px',
          color: snap ? '#4ade80' : '#94a3b8',
          fontFamily: 'ui-monospace, monospace',
        })
      );
      root.appendChild(header);

      if (!snap) {
        root.appendChild(
          mk(
            'p',
            'Click Analyze Frame Now on BRIVS AI to stream live levels here over your chart.',
            { fontSize: '12px', color: '#cbd5e1', lineHeight: '1.45' }
          )
        );
        return;
      }

      if (snap.tradeRead) {
        const tr = snap.tradeRead;
        const lower = tr.bias.toLowerCase();
        const biasColor = lower.includes('bull')
          ? '#4ade80'
          : lower.includes('bear')
          ? '#f87171'
          : '#e2e8f0';

        const verdictRow = mk('div', undefined, {
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'baseline',
          marginBottom: '8px',
        });
        verdictRow.appendChild(
          mk('span', `${tr.bias} · ${tr.setupGrade}`, {
            fontSize: '16px',
            fontWeight: '700',
            color: biasColor,
          })
        );
        verdictRow.appendChild(
          mk('span', `${tr.convictionPct}%`, {
            fontSize: '16px',
            fontWeight: '700',
            fontFamily: 'ui-monospace, monospace',
            color: '#f8fafc',
          })
        );
        root.appendChild(verdictRow);

        const grid = mk('div', undefined, {
          display: 'grid',
          gridTemplateColumns: '1fr 1fr',
          gap: '6px',
          marginBottom: '8px',
        });
        const makeTile = (label: string, val: string, labelColor: string) => {
          const box = mk('div', undefined, {
            background: '#0f172a',
            border: '1px solid #1e293b',
            borderRadius: '6px',
            padding: '6px 8px',
          });
          box.appendChild(
            mk('div', label, { fontSize: '10px', color: labelColor, marginBottom: '2px' })
          );
          box.appendChild(
            mk('div', val, {
              fontSize: '11px',
              fontWeight: '600',
              fontFamily: 'ui-monospace, monospace',
              color: '#f8fafc',
            })
          );
          return box;
        };
        grid.appendChild(makeTile('Entry / Trigger', tr.entryZone, '#94a3b8'));
        grid.appendChild(makeTile('Stop / Invalid', tr.invalidation, '#f87171'));
        root.appendChild(grid);
        root.appendChild(makeTile('Targets (T1 / T2)', tr.targets, '#4ade80'));

        if (tr.trapWarning) {
          root.appendChild(
            mk('div', `Trap: ${tr.trapWarning}`, {
              marginTop: '8px',
              fontSize: '11px',
              color: '#fcd34d',
              background: 'rgba(120,53,15,0.28)',
              border: '1px solid rgba(217,119,6,0.45)',
              borderRadius: '6px',
              padding: '6px 8px',
              lineHeight: '1.35',
            })
          );
        }
      } else {
        root.appendChild(
          mk('p', snap.summary, {
            fontSize: '12px',
            color: '#e2e8f0',
            lineHeight: '1.45',
            marginBottom: '6px',
          })
        );
        if (snap.nextActions[0]) {
          root.appendChild(
            mk('p', `Next: ${snap.nextActions[0]}`, {
              fontSize: '11px',
              color: '#93c5fd',
              lineHeight: '1.4',
            })
          );
        }
      }
    },
    []
  );

  const openFloatingHud = useCallback(async () => {
    setPipNotice(null);
    const pipApi = (
      window as Window & {
        documentPictureInPicture?: {
          requestWindow: (opts?: { width?: number; height?: number }) => Promise<Window>;
        };
      }
    ).documentPictureInPicture;

    if (!pipApi) {
      setPipNotice(
        'Always-on-top floating window requires Chrome or Edge in a regular browser tab. Use "Open Monitor 2 HUD" right beside it instead!'
      );
      return;
    }

    try {
      const pipWin = await pipApi.requestWindow({ width: 340, height: 320 });
      pipWindowRef.current = pipWin;
      pipWin.document.title = 'BRIVS Live HUD';
      pipWin.document.body.style.margin = '0';
      pipWin.document.body.style.background = '#020617';
      pipWin.document.body.style.color = '#f8fafc';
      pipWin.document.body.style.fontFamily =
        'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      const root = pipWin.document.createElement('div');
      root.id = 'brivs-pip-root';
      root.style.padding = '12px';
      pipWin.document.body.appendChild(root);
      setPipActive(true);

      pipWin.addEventListener('pagehide', () => {
        pipWindowRef.current = null;
        setPipActive(false);
      });

      const currentSnap: LiveHudSnapshot | null = analysis
        ? {
            updatedAt: Date.now(),
            capturedAtLabel: analysis.capturedAtLabel,
            focusMode,
            goal,
            summary: analysis.summary,
            observations: analysis.observations,
            nextActions: analysis.nextActions,
            checkedActions,
            tradeRead: analysis.tradeRead,
            previewUrl: lastPreviewUrl,
          }
        : null;
      renderPipContent(currentSnap);
    } catch {
      setPipNotice(
        'Could not pop out the floating window in this frame. Click "Open Monitor 2 HUD" to put it on your second screen.'
      );
    }
  }, [analysis, checkedActions, focusMode, goal, lastPreviewUrl, renderPipContent]);

  useEffect(() => {
    const unsub = subscribeHudState((incoming) => {
      setCheckedActions(incoming.checkedActions || {});
    });
    return () => {
      unsub();
      if (pipWindowRef.current && !pipWindowRef.current.closed) {
        pipWindowRef.current.close();
      }
    };
  }, []);

  useEffect(() => {
    if (!analysis) return;
    const snap: LiveHudSnapshot = {
      updatedAt: Date.now(),
      capturedAtLabel: analysis.capturedAtLabel,
      focusMode,
      goal,
      summary: analysis.summary,
      observations: analysis.observations,
      nextActions: analysis.nextActions,
      checkedActions,
      tradeRead: analysis.tradeRead,
      previewUrl: lastPreviewUrl,
    };
    publishHudState(snap);
    renderPipContent(snap);
  }, [analysis, checkedActions, focusMode, goal, lastPreviewUrl, renderPipContent]);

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
      setLastImagePayload({ base64, mimeType });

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

        const nextResult: ScreenAnalysisResult = {
          summary: data.summary || 'Screen snapshot analyzed.',
          observations: Array.isArray(data.observations) ? data.observations : [],
          nextActions: Array.isArray(data.nextActions) ? data.nextActions : [],
          workflowTitle: data.workflowTitle || 'Screen Copilot Action Plan',
          workflowSteps: Array.isArray(data.workflowSteps) ? data.workflowSteps : [],
          tradeRead:
            data.tradeRead && typeof data.tradeRead === 'object'
              ? {
                  bias: String(data.tradeRead.bias || 'Stand Aside'),
                  convictionPct: Number.isFinite(Number(data.tradeRead.convictionPct))
                    ? Math.max(0, Math.min(100, Math.round(Number(data.tradeRead.convictionPct))))
                    : 50,
                  setupGrade: String(data.tradeRead.setupGrade || 'Wait'),
                  entryZone: String(data.tradeRead.entryZone || '—'),
                  invalidation: String(data.tradeRead.invalidation || '—'),
                  targets: String(data.tradeRead.targets || '—'),
                  ifThenPlan: String(data.tradeRead.ifThenPlan || ''),
                  trapWarning: String(data.tradeRead.trapWarning || ''),
                }
              : undefined,
          capturedAtLabel: new Date().toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
          }),
        };

        const frameId = `frame_${Date.now()}`;
        setAnalysis(nextResult);
        setLastImagePayload({ base64, mimeType });
        setCheckedActions({});
        setFollowUps([]);
        setActiveFrameId(frameId);
        setFrameHistory((prev) =>
          [
            {
              id: frameId,
              previewUrl,
              base64,
              mimeType,
              analysis: nextResult,
              followUps: [],
            },
            ...prev,
          ].slice(0, 5)
        );

        await incrementUsage('analysis');
        setAutoRetryNote(null);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to analyze shared screen.';
        setErrorMsg(msg);
        // Keep Auto-Watch alive on temporary free-provider busy blips so it recovers automatically.
        if (autoWatch && /busy|503|rate limit|timeout|momentarily/i.test(msg)) {
          setAutoRetryNote(`Free vision model busy — will retry automatically in ${watchIntervalSec}s (or click Sync Live Ticker below for instant quant levels).`);
        } else {
          setAutoWatch(false);
          setAutoRetryNote(null);
        }
      } finally {
        setIsAnalyzing(false);
      }
    },
    [autoWatch, focusMode, goal, incrementUsage, isAnalyzing, watchIntervalSec]
  );

  const handleSyncLiveTickerToHud = useCallback(
    async (symbolOverride?: string) => {
      const displaySym = (symbolOverride ?? liveTickerInput).trim().toUpperCase();
      if (!displaySym || isSyncingTicker) return;
      const querySym = normalizeLiveSymbol(displaySym);
      setErrorMsg(null);
      setAutoRetryNote(null);
      setIsSyncingTicker(true);
      try {
        const res = await authFetch(
          `/api/market/chart?symbol=${encodeURIComponent(querySym)}&range=3mo&interval=1d`
        );
        const data = (await res.json()) as {
          symbol?: string;
          candles?: MarketCandle[];
          error?: string;
        };
        if (!res.ok || !Array.isArray(data.candles) || data.candles.length < 15) {
          throw new Error(data.error || `Could not load live candles for ${displaySym}.`);
        }
        const summary = analyzeMarketData(data.candles);
        const pb = computeMarketPlaybook(summary);
        const nowLabel = new Date().toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        });
        const label = data.symbol || querySym;
        const result: ScreenAnalysisResult = {
          summary: `${label} live at $${summary.latestClose.toFixed(2)} (${summary.periodChangePct >= 0 ? '+' : ''}${summary.periodChangePct.toFixed(2)}% 3M). ${pb.bias} (${pb.confluenceScore >= 0 ? '+' : ''}${pb.confluenceScore}/100, Grade ${pb.grade}).`,
          observations: pb.factors
            .slice(0, 4)
            .map((f) => `${f.name} (${f.score >= 0 ? '+' : ''}${f.score}): ${f.detail}`),
          nextActions: pb.executionRules,
          workflowTitle: `${label} ${pb.direction} Trade Plan (${pb.grade})`,
          workflowSteps: pb.executionRules,
          tradeRead: {
            bias: pb.direction === 'Long' ? 'Bullish' : pb.direction === 'Short' ? 'Bearish' : 'Stand Aside',
            convictionPct: pb.confidencePct,
            setupGrade: pb.grade,
            entryZone: `$${pb.entryLow.toFixed(2)} – $${pb.entryHigh.toFixed(2)}`,
            invalidation: `$${pb.stopLoss.toFixed(2)}`,
            targets: `$${pb.target1.toFixed(2)} / $${pb.target2.toFixed(2)}`,
            ifThenPlan: pb.actionHeadline,
            trapWarning: pb.trapWarning,
          },
          capturedAtLabel: `${label} · ${nowLabel}`,
        };
        setAnalysis(result);
        setCheckedActions({});
        if (symbolOverride) setLiveTickerInput(symbolOverride);
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : 'Unable to fetch live ticker data right now.'
        );
      } finally {
        setIsSyncingTicker(false);
      }
    },
    [isSyncingTicker, liveTickerInput]
  );

  const handleSelectHistoryFrame = (entry: FrameHistoryEntry) => {
    stopScreenShare();
    setActiveFrameId(entry.id);
    setLastPreviewUrl(entry.previewUrl);
    setLastImagePayload({ base64: entry.base64, mimeType: entry.mimeType });
    setAnalysis(entry.analysis);
    setFollowUps(entry.followUps);
    setCheckedActions({});
    setErrorMsg(null);
  };

  const handleFollowUpQuestion = async (questionOverride?: string) => {
    const q = (questionOverride ?? followUpInput).trim();
    if (!q || !analysis || isAskingFollowUp) return;
    setErrorMsg(null);
    setIsAskingFollowUp(true);
    if (!questionOverride) setFollowUpInput('');

    try {
      const res = await authFetch('/api/ai/screen-followup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: lastImagePayload?.base64,
          mimeType: lastImagePayload?.mimeType,
          question: q,
          priorSummary: analysis.summary,
          goal,
        }),
      });
      const data = (await res.json()) as { answer?: string; error?: string };
      if (!res.ok) throw new Error(data.error || 'Could not answer screen question.');
      const answerText = data.answer || 'No details returned.';
      const nextFollowUps = [...followUps, { q, a: answerText }];
      setFollowUps(nextFollowUps);
      if (activeFrameId) {
        setFrameHistory((prev) =>
          prev.map((f) => (f.id === activeFrameId ? { ...f, followUps: nextFollowUps } : f))
        );
      }
      await incrementUsage('analysis');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not answer follow-up.');
    } finally {
      setIsAskingFollowUp(false);
    }
  };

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

    const maxWidth = 1024;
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
    const dataUrl = canvas.toDataURL('image/jpeg', 0.72);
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
    }, watchIntervalSec * 1000);
    return () => window.clearInterval(timer);
  }, [autoWatch, captureAndAnalyze, isSharing, watchIntervalSec]);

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

  const hudUrl = buildHudUrl();
  const [sharedCard, setSharedCard] = useState(false);

  const prevFrameDiff = (() => {
    if (!analysis || frameHistory.length < 2) return null;
    const activeIdx = frameHistory.findIndex((f) => f.id === activeFrameId);
    const prevEntry =
      activeIdx >= 0 && activeIdx + 1 < frameHistory.length
        ? frameHistory[activeIdx + 1]
        : activeIdx === -1
        ? frameHistory[1]
        : null;
    if (!prevEntry) return null;
    const curTr = analysis.tradeRead;
    const oldTr = prevEntry.analysis.tradeRead;
    const notes: string[] = [];
    if (curTr && oldTr) {
      if (curTr.bias !== oldTr.bias) {
        notes.push(`Bias shifted ${oldTr.bias} → ${curTr.bias}`);
      } else {
        notes.push(`Bias held ${curTr.bias}`);
      }
      const delta = curTr.convictionPct - oldTr.convictionPct;
      if (delta !== 0) {
        notes.push(`Conviction ${delta > 0 ? '+' : ''}${delta}% (${oldTr.convictionPct}% → ${curTr.convictionPct}%)`);
      }
      if (curTr.setupGrade !== oldTr.setupGrade) {
        notes.push(`Grade ${oldTr.setupGrade} → ${curTr.setupGrade}`);
      }
    } else if (prevEntry.analysis.capturedAtLabel) {
      notes.push(`Compared to capture at ${prevEntry.analysis.capturedAtLabel}`);
    }
    return notes.length > 0 ? { at: prevEntry.analysis.capturedAtLabel, notes } : null;
  })();

  const handleShareLensCard = () => {
    if (!analysis) return;
    const tr = analysis.tradeRead;
    const lowerBias = (tr?.bias || '').toLowerCase();
    const normBias: 'bullish' | 'bearish' | 'neutral' = lowerBias.includes('bull')
      ? 'bullish'
      : lowerBias.includes('bear')
      ? 'bearish'
      : 'neutral';
    downloadAnalysisShareCard({
      symbol: (liveTickerInput || 'SCREEN').toUpperCase(),
      timeframe: focusMode === 'trading' ? 'Live Lens' : 'Screen Read',
      title: 'BRIVS Live Lens Readout',
      bias: normBias,
      confidenceLabel: tr ? `${tr.convictionPct}% · Grade ${tr.setupGrade}` : undefined,
      summary: analysis.summary,
      highlights: analysis.observations.slice(0, 4),
      levels: tr
        ? [
            { label: 'Entry', price: tr.entryZone, tone: 'neutral' as const },
            { label: 'Stop', price: tr.invalidation, tone: 'resistance' as const },
            { label: 'Targets', price: tr.targets, tone: 'support' as const },
          ]
        : [],
      invalidation: tr?.trapWarning || undefined,
      sourceLabel: 'BRIVS Live Lens',
      date: new Date(),
    });
    setSharedCard(true);
    window.setTimeout(() => setSharedCard(false), 2200);
  };

  return (
    <div className={embedded ? 'space-y-5' : 'max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-5'}>
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="space-y-1.5 min-w-0">
          {embedded ? (
            <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
              Live Lens
            </h2>
          ) : (
            <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
              Live Lens
            </h1>
          )}
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Share TradingView, a broker tab, or any screenshot for instant AI chart reads, live Monitor 2 HUD sync, and frame-by-frame diffs.
          </p>
        </div>

        <div className="inline-flex p-1 rounded-lg bg-slate-100 dark:bg-slate-800 shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('screen')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
              activeTab === 'screen'
                ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            Live Lens
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('desktop')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
              activeTab === 'desktop'
                ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            Desktop Bridge
          </button>
        </div>
      </div>

      {activeTab === 'screen' ? (
        <div
          className="space-y-4"
          onPaste={(e) => {
            const item = Array.from(e.clipboardData.items).find((i) => i.type.startsWith('image/'));
            const file = item?.getAsFile();
            if (file) handleScreenshotFile(file);
          }}
        >
          {/* Dual-Screen Live Display Toolbar */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-3 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="space-y-0.5 min-w-0">
              <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Display Live on Both Screens
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Keep your chart on Monitor 1 and sync live bias, entries, stops, targets, and trap warnings onto Monitor 2 or a floating window.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <a
                href={hudUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-medium hover:bg-blue-700 whitespace-nowrap"
              >
                <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Open Monitor 2 HUD</span>
              </a>
              <button
                type="button"
                onClick={() => void openFloatingHud()}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium whitespace-nowrap ${
                  pipActive
                    ? 'border-green-500/60 text-green-600 dark:text-green-400 bg-green-50/50 dark:bg-green-950/30'
                    : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                <PictureInPicture2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{pipActive ? 'Floating HUD Active' : 'Float Over Chart'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard.writeText(hudUrl).then(() => {
                    setCopiedHudLink(true);
                    window.setTimeout(() => setCopiedHudLink(false), 2000);
                  });
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                {copiedHudLink ? (
                  <Check className="w-3.5 h-3.5 text-green-600" aria-hidden="true" />
                ) : (
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>{copiedHudLink ? 'Link Copied' : 'Copy HUD Link'}</span>
              </button>
            </div>
          </div>

          {pipNotice && (
            <p className="text-xs text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 rounded-lg px-3 py-2">
              {pipNotice}
            </p>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-12 gap-5 items-start">
          {/* Left: Screen Capture & Live Video */}
          <div className="min-w-0 xl:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-4">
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

            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const file = e.dataTransfer.files?.[0];
                if (file) handleScreenshotFile(file);
              }}
              className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-950 overflow-hidden aspect-video max-h-[260px] w-full flex items-center justify-center"
            >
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
                    Click Share Screen / Tab, drag and drop a screenshot here, or press Ctrl+V to inspect any screen or chart immediately.
                  </p>
                </div>
              )}
            </div>

            {frameHistory.length > 0 && (
              <div className="space-y-1.5">
                <span className="block text-xs font-medium text-slate-500 dark:text-slate-400">
                  Recent Captures ({frameHistory.length}/5)
                </span>
                <div className="flex items-center gap-2 overflow-x-auto pb-1">
                  {frameHistory.map((entry) => (
                    <button
                      key={entry.id}
                      type="button"
                      onClick={() => handleSelectHistoryFrame(entry)}
                      className={`shrink-0 rounded-lg border overflow-hidden w-24 h-14 bg-slate-950 transition-colors ${
                        activeFrameId === entry.id
                          ? 'border-blue-600 ring-1 ring-blue-600'
                          : 'border-slate-200 dark:border-slate-800 opacity-75 hover:opacity-100'
                      }`}
                    >
                      <img
                        src={entry.previewUrl}
                        alt={`Capture at ${entry.analysis.capturedAtLabel}`}
                        className="w-full h-full object-cover"
                      />
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                  Focus Mode
                </span>
                <div className="inline-flex p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800">
                  {(
                    [
                      { id: 'trading', label: 'Trading Charts' },
                      { id: 'assist', label: 'General' },
                      { id: 'tasks', label: 'Tasks' },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setFocusMode(m.id)}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap ${
                        focusMode === m.id
                          ? m.id === 'trading'
                            ? 'bg-blue-600 text-white shadow-sm'
                            : 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-700 dark:text-slate-200">
                <label className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoWatch}
                    disabled={!isSharing}
                    onChange={(e) => setAutoWatch(e.target.checked)}
                    className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                  />
                  <span>Auto-watch &amp; sync both screens while sharing</span>
                </label>
                <select
                  value={watchIntervalSec}
                  onChange={(e) => setWatchIntervalSec(Number(e.target.value) as 20 | 30 | 60)}
                  aria-label="Auto-watch interval"
                  className="rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-[11px] font-mono text-slate-800 dark:text-slate-200"
                >
                  <option value={20}>Every 20s</option>
                  <option value={30}>Every 30s (Recommended)</option>
                  <option value={60}>Every 60s</option>
                </select>
              </div>
            </div>

            {/* Instant Zero-Downtime Live Ticker Quant Sync */}
            <div className="rounded-lg border border-blue-200 dark:border-blue-900/70 bg-blue-50/40 dark:bg-slate-950 p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-blue-700 dark:text-blue-400">
                    Instant Live Quant Sync (Never Waits on Vision AI)
                  </p>
                  <p className="text-[11px] text-slate-600 dark:text-slate-400">
                    Type any chart ticker (XAUUSD, SPY, NVDA, BTC) to push live Entry, Stop, Targets &amp; Trap Warning to both screens in under 1 second.
                  </p>
                </div>
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleSyncLiveTickerToHud();
                }}
                className="flex flex-wrap items-center gap-2"
              >
                <input
                  type="text"
                  value={liveTickerInput}
                  onChange={(e) => setLiveTickerInput(e.target.value.toUpperCase())}
                  placeholder="XAUUSD, SPY, NVDA, BTC"
                  aria-label="Live ticker symbol for HUD sync"
                  className="w-36 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-mono uppercase text-slate-900 dark:text-slate-100"
                />
                <button
                  type="submit"
                  disabled={isSyncingTicker || !liveTickerInput.trim()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-medium hover:bg-blue-700 disabled:opacity-60 whitespace-nowrap"
                >
                  {isSyncingTicker ? (
                    <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                  ) : (
                    <Activity className="w-3 h-3" aria-hidden="true" />
                  )}
                  <span>{isSyncingTicker ? 'Syncing...' : 'Sync Live Levels'}</span>
                </button>
                <div className="flex flex-wrap items-center gap-1 ml-auto">
                  {['XAUUSD', 'SPY', 'QQQ', 'NVDA', 'BTC'].map((sym) => (
                    <button
                      key={sym}
                      type="button"
                      disabled={isSyncingTicker}
                      onClick={() => void handleSyncLiveTickerToHud(sym)}
                      className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[10px] font-mono text-slate-600 dark:text-slate-300 hover:border-blue-500/60 hover:text-blue-600 dark:hover:text-blue-400"
                    >
                      {sym}
                    </button>
                  ))}
                </div>
              </form>
            </div>

            {autoRetryNote && (
              <p className="text-xs text-amber-700 dark:text-amber-300">
                {autoRetryNote}
              </p>
            )}

            <div className="space-y-1.5">
              <label htmlFor="copilot-goal" className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                What are you trying to do on that screen? (optional)
              </label>
              <input
                id="copilot-goal"
                type="text"
                value={goal}
                onChange={(e) => setGoal(e.target.value)}
                placeholder="e.g. Call out XAUUSD key levels, fakeout traps, and best entry/stop"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            {errorMsg && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
              >
                <p className="text-xs text-red-700 dark:text-red-300 leading-relaxed min-w-0 break-words">
                  {errorMsg}
                </p>
                {(isSharing || lastImagePayload) && (
                  <button
                    type="button"
                    disabled={isAnalyzing}
                    onClick={() => {
                      if (isSharing) {
                        void captureAndAnalyze();
                      } else if (lastImagePayload && lastPreviewUrl) {
                        void analyzeImagePayload(
                          lastImagePayload.base64,
                          lastImagePayload.mimeType,
                          lastPreviewUrl
                        );
                      }
                    }}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-md bg-red-600 text-white text-xs font-medium hover:bg-red-700 disabled:opacity-60 whitespace-nowrap shrink-0"
                  >
                    <RefreshCw className={`w-3 h-3 ${isAnalyzing ? 'animate-spin' : ''}`} aria-hidden="true" />
                    <span>Retry Now</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Right: Structured Copilot Output */}
          <div className="min-w-0 xl:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  2. Live Guidance &amp; Actions
                </h2>
              </div>
              {analysis && (
                <div className="flex items-center gap-2">
                  <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {analysis.capturedAtLabel}
                  </span>
                  <button
                    type="button"
                    onClick={handleShareLensCard}
                    title="Download branded brivsai.com PNG card"
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
                  >
                    {sharedCard ? (
                      <>
                        <Check className="w-3 h-3 text-emerald-600" aria-hidden="true" />
                        <span>Saved</span>
                      </>
                    ) : (
                      <>
                        <Share2 className="w-3 h-3" aria-hidden="true" />
                        <span>Share</span>
                      </>
                    )}
                  </button>
                </div>
              )}
            </div>

            {!analysis ? (
              <div className="py-12 text-center space-y-2">
                <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                  Waiting for your first screen capture
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xs mx-auto">
                  Start sharing a screen or tab, upload a screenshot, or press Ctrl+V to inspect what is visible with Live Lens.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {prevFrameDiff && (
                  <div className="rounded-lg border border-blue-200/80 dark:border-blue-900/60 bg-blue-50/60 dark:bg-blue-950/25 px-3 py-2 space-y-0.5">
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-blue-700 dark:text-blue-300">
                      Since last capture ({prevFrameDiff.at})
                    </p>
                    <p className="text-xs text-slate-700 dark:text-slate-200 tabular-nums">
                      {prevFrameDiff.notes.join(' · ')}
                    </p>
                  </div>
                )}

                {analysis.tradeRead && (
                  <div className="rounded-lg border border-blue-200 dark:border-blue-900/70 bg-blue-50/50 dark:bg-slate-950 p-4 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-0.5">
                        <p className="text-[11px] font-medium text-blue-700 dark:text-blue-400">
                          Trading Vision Verdict
                        </p>
                        <div className="flex items-baseline gap-2.5 flex-wrap">
                          <span
                            className={`text-base font-bold ${
                              analysis.tradeRead.bias.toLowerCase().includes('bull')
                                ? 'text-green-700 dark:text-green-400'
                                : analysis.tradeRead.bias.toLowerCase().includes('bear')
                                ? 'text-red-700 dark:text-red-400'
                                : 'text-slate-900 dark:text-slate-100'
                            }`}
                          >
                            {analysis.tradeRead.bias}
                          </span>
                          <span className="text-xs font-mono font-semibold text-slate-700 dark:text-slate-300 tabular-nums">
                            Grade {analysis.tradeRead.setupGrade}
                          </span>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">Conviction</p>
                        <p className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                          {analysis.tradeRead.convictionPct}%
                        </p>
                      </div>
                    </div>

                    <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${
                          analysis.tradeRead.bias.toLowerCase().includes('bull')
                            ? 'bg-green-600'
                            : analysis.tradeRead.bias.toLowerCase().includes('bear')
                            ? 'bg-red-600'
                            : 'bg-blue-600'
                        }`}
                        style={{ width: `${analysis.tradeRead.convictionPct}%` }}
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                      <div className="rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2.5">
                        <p className="text-[10px] font-medium text-slate-500 dark:text-slate-400">Entry / Trigger</p>
                        <p className="text-xs font-mono font-semibold text-slate-900 dark:text-slate-100 mt-0.5 tabular-nums">
                          {analysis.tradeRead.entryZone}
                        </p>
                      </div>
                      <div className="rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2.5">
                        <p className="text-[10px] font-medium text-red-600 dark:text-red-400">Stop / Invalidation</p>
                        <p className="text-xs font-mono font-semibold text-slate-900 dark:text-slate-100 mt-0.5 tabular-nums">
                          {analysis.tradeRead.invalidation}
                        </p>
                      </div>
                      <div className="rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2.5">
                        <p className="text-[10px] font-medium text-green-600 dark:text-green-400">Targets (T1 / T2)</p>
                        <p className="text-xs font-mono font-semibold text-slate-900 dark:text-slate-100 mt-0.5 tabular-nums">
                          {analysis.tradeRead.targets}
                        </p>
                      </div>
                    </div>

                    {analysis.tradeRead.ifThenPlan && (
                      <p className="text-xs text-slate-800 dark:text-slate-200 leading-relaxed">
                        <span className="font-semibold">Game Plan: </span>
                        {analysis.tradeRead.ifThenPlan}
                      </p>
                    )}

                    {analysis.tradeRead.trapWarning && (
                      <div className="flex items-start gap-2 rounded-md border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 p-2.5 text-xs text-amber-900 dark:text-amber-200">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                        <span>
                          <strong className="font-semibold">Trap Warning: </strong>
                          {analysis.tradeRead.trapWarning}
                        </span>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <span className="text-[10px] text-slate-500 dark:text-slate-400">
                        Educational decision support — size with hard stops.
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {onSendToPaper && (
                          <button
                            type="button"
                            onClick={() => onSendToPaper(normalizeLiveSymbol(liveTickerInput || 'SPY'))}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 text-[11px] font-medium hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400 whitespace-nowrap"
                          >
                            <Wallet className="w-3 h-3" aria-hidden="true" />
                            <span>Paper Trade</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setActiveView('trading')}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-blue-600 text-white text-[11px] font-medium hover:bg-blue-700 whitespace-nowrap"
                        >
                          <BarChart3 className="w-3 h-3" aria-hidden="true" />
                          <span>Open Terminal</span>
                        </button>
                      </div>
                    </div>
                  </div>
                )}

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
                    <div className="space-y-1.5">
                      {analysis.nextActions.map((act, idx) => {
                        const done = Boolean(checkedActions[idx]);
                        return (
                          <label
                            key={idx}
                            className="flex items-start gap-2.5 text-sm text-slate-800 dark:text-slate-200 cursor-pointer"
                          >
                            <input
                              type="checkbox"
                              checked={done}
                              onChange={(e) =>
                                setCheckedActions((prev) => ({ ...prev, [idx]: e.target.checked }))
                              }
                              className="mt-1 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                            />
                            <span className={done ? 'line-through text-slate-400 dark:text-slate-500' : ''}>
                              {act}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Interactive Follow-Up Q&A on Active Frame */}
                <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Ask Live Lens About This Screen
                    </h3>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {(focusMode === 'trading'
                      ? [
                          'Exact entry, stop & target?',
                          'Challenge this read — argue the other side',
                          'Where is the trap/fakeout?',
                          'Bull vs Bear odds?',
                        ]
                      : [
                          'What should I click next?',
                          'Spot any risks or errors',
                          'Draft a reply for this screen',
                        ]
                    ).map((chip) => (
                      <button
                        key={chip}
                        type="button"
                        disabled={isAskingFollowUp}
                        onClick={() => void handleFollowUpQuestion(chip)}
                        className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:border-blue-500/60 hover:text-blue-600 dark:hover:text-blue-400 disabled:opacity-50"
                      >
                        {chip}
                      </button>
                    ))}
                  </div>

                  {followUps.length > 0 && (
                    <div className="space-y-2.5 max-h-56 overflow-y-auto pr-1">
                      {followUps.map((item, idx) => (
                        <div
                          key={idx}
                          className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3 space-y-1.5"
                        >
                          <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                            Q: {item.q}
                          </p>
                          <MarkdownContent content={item.a} />
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={followUpInput}
                      onChange={(e) => setFollowUpInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void handleFollowUpQuestion();
                        }
                      }}
                      placeholder="Ask a follow-up about what is on screen..."
                      className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                    <button
                      type="button"
                      disabled={isAskingFollowUp || !followUpInput.trim()}
                      onClick={() => void handleFollowUpQuestion()}
                      aria-label="Send screen question"
                      className="inline-flex items-center justify-center h-8 w-8 rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 shrink-0"
                    >
                      {isAskingFollowUp ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <Send className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>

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
                        `Here is what BRIVS Live Lens saw on my screen:\nSummary: ${analysis.summary}\nNext actions: ${analysis.nextActions.join('; ')}\nHelp me walk through step 1 in detail.`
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
                In your browser, BRIVS AI can already watch any shared screen, trading chart, or browser tab using Groq Vision, diagnose what is on screen, guide your clicks step-by-step, and turn those observations into live workflows inside your workspace.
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
                  onClick={() => {
                    void navigator.clipboard.writeText(LOCAL_BRIDGE_STARTER).then(() => {
                      setCopiedBridge(true);
                      setTimeout(() => setCopiedBridge(false), 2000);
                    });
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  {copiedBridge ? (
                    <Check className="w-3.5 h-3.5 text-green-600" aria-hidden="true" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  <span>{copiedBridge ? 'Copied Script' : 'Copy Script'}</span>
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
