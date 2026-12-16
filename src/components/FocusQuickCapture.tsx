import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Check,
  NotebookPen,
  Pause,
  Play,
  RotateCcw,
  Timer,
  X,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { type NoteCategory, prependQuickNote } from '../utils/opsStorage';

const TIMER_PRESETS: Array<{ label: string; minutes: number }> = [
  { label: '25m Deep', minutes: 25 },
  { label: '15m Sprint', minutes: 15 },
  { label: '5m Break', minutes: 5 },
];

const QUICK_CATEGORIES: NoteCategory[] = ['Idea', 'Brand', 'Trading', 'Client'];

function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function playSoftChime() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(587.33, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.18);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.45);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.45);
  } catch {
    // Audio unavailable or blocked
  }
}

export function FocusQuickCapture() {
  const { setActiveView } = useWorkspace();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  // Focus timer state
  const [presetMinutes, setPresetMinutes] = useState(25);
  const [secondsLeft, setSecondsLeft] = useState(25 * 60);
  const [isRunning, setIsRunning] = useState(false);
  const [justFinished, setJustFinished] = useState(false);

  // Quick note capture state
  const [noteTitle, setNoteTitle] = useState('');
  const [noteBody, setNoteBody] = useState('');
  const [noteCategory, setNoteCategory] = useState<NoteCategory>('Idea');
  const [savedFeedback, setSavedFeedback] = useState(false);

  useEffect(() => {
    if (!isRunning) return;
    const interval = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          setIsRunning(false);
          setJustFinished(true);
          playSoftChime();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(interval);
  }, [isRunning]);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const selectPreset = (minutes: number) => {
    setIsRunning(false);
    setJustFinished(false);
    setPresetMinutes(minutes);
    setSecondsLeft(minutes * 60);
  };

  const resetTimer = () => {
    setIsRunning(false);
    setJustFinished(false);
    setSecondsLeft(presetMinutes * 60);
  };

  const handleSaveQuickNote = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const created = prependQuickNote({
      title: noteTitle,
      content: noteBody,
      category: noteCategory,
    });
    if (!created) return;
    setNoteTitle('');
    setNoteBody('');
    setSavedFeedback(true);
    window.setTimeout(() => setSavedFeedback(false), 2200);
  };

  const timerModified = isRunning || secondsLeft !== presetMinutes * 60;

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-label="Open Focus Timer and Quick Capture"
        className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
          isRunning
            ? 'border-blue-600/70 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
            : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-200 hover:border-blue-500/60'
        }`}
      >
        <Timer className="w-3.5 h-3.5 shrink-0 text-blue-600 dark:text-blue-400" aria-hidden="true" />
        <span className="font-mono tabular-nums">
          {timerModified ? formatCountdown(secondsLeft) : 'Focus'}
        </span>
        <span className="hidden md:inline text-slate-400" aria-hidden="true">·</span>
        <NotebookPen className="hidden md:inline w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" aria-hidden="true" />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Focus Sprint and Quick Note Capture"
          className="absolute right-0 mt-2 w-[min(22.5rem,calc(100vw-2rem))] rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl p-4 z-50 space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Focus &amp; Quick Capture
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Run a sprint timer or save a thought from any tab
              </p>
            </div>
            <button
              type="button"
              aria-label="Close Focus and Quick Capture"
              onClick={() => setOpen(false)}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          {/* Focus Sprint Timer */}
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Focus Sprint Timer
              </span>
              {justFinished && (
                <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
                  Sprint complete
                </span>
              )}
            </div>

            <div className="flex items-center justify-between gap-3">
              <span className="text-2xl font-bold font-mono tabular-nums tracking-tight text-slate-900 dark:text-slate-100">
                {formatCountdown(secondsLeft)}
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setJustFinished(false);
                    if (secondsLeft === 0) setSecondsLeft(presetMinutes * 60);
                    setIsRunning((prev) => !prev);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-medium hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
                >
                  {isRunning ? (
                    <>
                      <Pause className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Pause</span>
                    </>
                  ) : (
                    <>
                      <Play className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Start</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={resetTimer}
                  aria-label="Reset timer"
                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="flex items-center gap-1.5 p-1 rounded-lg bg-slate-100 dark:bg-slate-950">
              {TIMER_PRESETS.map((preset) => (
                <button
                  key={preset.minutes}
                  type="button"
                  onClick={() => selectPreset(preset.minutes)}
                  className={`flex-1 px-2 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    presetMinutes === preset.minutes
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          {/* Quick Note Capture */}
          <form
            onSubmit={handleSaveQuickNote}
            className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Quick Note to Ops Hub
              </span>
              <button
                type="button"
                onClick={() => {
                  setActiveView('hub');
                  setOpen(false);
                }}
                className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
              >
                <span>Open Notes Hub</span>
                <ArrowUpRight className="w-3 h-3" aria-hidden="true" />
              </button>
            </div>

            <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-950">
              {QUICK_CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setNoteCategory(cat)}
                  className={`flex-1 px-2 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    noteCategory === cat
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>

            <input
              type="text"
              value={noteTitle}
              onChange={(e) => setNoteTitle(e.target.value)}
              placeholder="Title (optional)"
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />

            <textarea
              rows={3}
              value={noteBody}
              onChange={(e) => setNoteBody(e.target.value)}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && noteBody.trim()) {
                  e.preventDefault();
                  handleSaveQuickNote();
                }
              }}
              placeholder="Jot down an idea, trade thesis, or reminder..."
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 resize-none"
            />

            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                {savedFeedback ? 'Saved to Notes, Email & Ops' : '⌘/Ctrl + Enter to save'}
              </span>
              <button
                type="submit"
                disabled={!noteBody.trim()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-blue-600 text-white text-xs font-medium hover:bg-slate-800 dark:hover:bg-blue-700 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
              >
                {savedFeedback ? (
                  <>
                    <Check className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Saved</span>
                  </>
                ) : (
                  <span>Save Note</span>
                )}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
