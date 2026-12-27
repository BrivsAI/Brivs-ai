import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Pause,
  Play,
  SkipForward,
  X,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';

export const TOUR_STORAGE_KEY = 'brivs_first_visit_tour_done_v2';

interface FilmChapter {
  durationSec: number;
  tag: string;
  title: string;
  caption: string;
  image: string;
  actionLabel: string;
  onAction: (ctx: {
    setActiveView: (v: any) => void;
    setPendingTradingTab: (t: string | null) => void;
    setBackupOpen: (open: boolean) => void;
  }) => void;
}

const FILM_CHAPTERS: FilmChapter[] = [
  {
    durationSec: 6,
    tag: '01 · Live Markets',
    title: 'Grounded AI reads on real candles',
    caption:
      'Auto-marked PDH, PDL, and PDC levels on live charts, a no-signup sample demo, and the Challenge Idea button that argues the opposite side.',
    image: '/guides/analyzer.jpg',
    actionLabel: 'Open Terminal',
    onAction: ({ setActiveView, setPendingTradingTab }) => {
      setPendingTradingTab('analyzer');
      setActiveView('trading');
    },
  },
  {
    durationSec: 6,
    tag: '02 · Chart Replay',
    title: 'Practice setups with zero AI cost',
    caption:
      'Hide the next candles, call Up or Down, watch the reveal, build your streak, and download branded PNG result cards.',
    image: '/guides/replay.jpg',
    actionLabel: 'Try Replay',
    onAction: ({ setActiveView, setPendingTradingTab }) => {
      setPendingTradingTab('replay');
      setActiveView('trading');
    },
  },
  {
    durationSec: 6,
    tag: '03 · Track Record',
    title: 'Honest hit-rate scoring & Paper Trading',
    caption:
      'Log directional calls against live prices and practice risk-free with custom virtual starting equity from $100 to $100M.',
    image: '/guides/trackrecord.jpg',
    actionLabel: 'Open Paper Trading',
    onAction: ({ setActiveView, setPendingTradingTab }) => {
      setPendingTradingTab('paper');
      setActiveView('trading');
    },
  },
  {
    durationSec: 6,
    tag: '04 · Team Plan',
    title: 'Built for desks, teams & daily prep',
    caption:
      'Collaborate with up to 5 seats in Team Hub ($75/mo · $15/seat) using shared playbooks, renewal tracking, and one-click desk briefings.',
    image: '/guides/plans.jpg',
    actionLabel: 'View Plans',
    onAction: ({ setActiveView }) => setActiveView('plans'),
  },
];

interface FirstVisitTourProps {
  open: boolean;
  onClose: () => void;
  onOpenBackup: () => void;
}

export function FirstVisitTour({ open, onClose, onOpenBackup }: FirstVisitTourProps) {
  const { setActiveView, setPendingTradingTab } = useWorkspace();
  const [chapterIdx, setChapterIdx] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);
  const [elapsedMs, setElapsedMs] = useState(0);

  const chapter = FILM_CHAPTERS[chapterIdx];
  const chapterDurationMs = chapter.durationSec * 1000;
  const isLast = chapterIdx === FILM_CHAPTERS.length - 1;

  const handleComplete = () => {
    try {
      localStorage.setItem(TOUR_STORAGE_KEY, '1');
    } catch {
      // Ignore storage error
    }
    onClose();
  };

  useEffect(() => {
    if (!open) return;
    setChapterIdx(0);
    setElapsedMs(0);
    setIsPlaying(true);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handleComplete();
      if (e.key === ' ') {
        e.preventDefault();
        setIsPlaying((p) => !p);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Smooth auto-advancing filmstrip reel timer
  useEffect(() => {
    if (!open || !isPlaying) return;
    const tickMs = 80;
    const id = window.setInterval(() => {
      setElapsedMs((prev) => {
        const next = prev + tickMs;
        if (next >= chapterDurationMs) {
          if (chapterIdx < FILM_CHAPTERS.length - 1) {
            setChapterIdx((i) => i + 1);
            return 0;
          }
          setIsPlaying(false);
          return chapterDurationMs;
        }
        return next;
      });
    }, tickMs);
    return () => window.clearInterval(id);
  }, [open, isPlaying, chapterIdx, chapterDurationMs]);

  if (!open) return null;

  const progressPct = Math.min(100, (elapsedMs / chapterDurationMs) * 100);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="BRIVS AI Quick Film Tour"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/75 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleComplete();
      }}
    >
      <div className="w-full max-w-2xl rounded-2xl border border-slate-700/80 bg-slate-950 text-white shadow-2xl overflow-hidden">
        {/* Top segmented film scrubber bar + prominent Skip */}
        <div className="px-4 pt-3.5 pb-2 space-y-2.5">
          <div className="grid grid-cols-4 gap-1.5" aria-label="Tour chapters">
            {FILM_CHAPTERS.map((c, idx) => {
              const fill =
                idx < chapterIdx ? 100 : idx === chapterIdx ? progressPct : 0;
              return (
                <button
                  key={c.tag}
                  type="button"
                  aria-label={`Jump to chapter ${idx + 1}: ${c.title}`}
                  onClick={() => {
                    setChapterIdx(idx);
                    setElapsedMs(0);
                  }}
                  className="h-1.5 rounded-full bg-white/20 overflow-hidden cursor-pointer"
                >
                  <div
                    className="h-full bg-blue-500 transition-[width] duration-75"
                    style={{ width: `${fill}%` }}
                  />
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-mono text-blue-400 tracking-wide">
              {chapter.tag} · Quick Tour ({chapterIdx + 1}/{FILM_CHAPTERS.length})
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleComplete}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white/10 hover:bg-white/20 text-white font-medium"
              >
                <SkipForward className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Skip tour</span>
              </button>
              <button
                type="button"
                aria-label="Close film tour"
                onClick={handleComplete}
                className="p-1 rounded-md text-slate-400 hover:text-white hover:bg-white/10"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>

        {/* Visual Film Stage */}
        <div className="relative aspect-[16/9] bg-black overflow-hidden border-y border-white/10">
          <img
            key={chapter.image}
            src={chapter.image}
            alt={chapter.title}
            className={`w-full h-full object-cover object-top transition-transform duration-[6000ms] ease-out ${
              isPlaying ? 'scale-105' : 'scale-100'
            }`}
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/25 to-transparent" />
          <div className="absolute bottom-0 inset-x-0 p-5 sm:p-6 space-y-1.5">
            <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-white">
              {chapter.title}
            </h2>
            <p className="text-xs sm:text-sm text-slate-200 leading-relaxed max-w-xl">
              {chapter.caption}
            </p>
          </div>
        </div>

        {/* Transport Controls */}
        <div className="px-4 sm:px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label={isPlaying ? 'Pause tour' : 'Play tour'}
              onClick={() => setIsPlaying((p) => !p)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-medium text-white"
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
              onClick={() => {
                chapter.onAction({
                  setActiveView,
                  setPendingTradingTab,
                  setBackupOpen: (openState) => {
                    if (openState) onOpenBackup();
                  },
                });
                handleComplete();
              }}
              className="text-xs font-semibold text-blue-400 hover:underline px-2 py-1"
            >
              {chapter.actionLabel} →
            </button>
          </div>

          <div className="flex items-center gap-2">
            {chapterIdx > 0 && (
              <button
                type="button"
                onClick={() => {
                  setChapterIdx((i) => Math.max(0, i - 1));
                  setElapsedMs(0);
                }}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-white/15 text-xs font-medium text-slate-200 hover:bg-white/10"
              >
                <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Back</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                if (isLast) {
                  handleComplete();
                } else {
                  setChapterIdx((i) => i + 1);
                  setElapsedMs(0);
                }
              }}
              className="inline-flex items-center gap-1 px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
            >
              <span>{isLast ? 'Start Using BRIVS' : 'Next'}</span>
              {!isLast && <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
