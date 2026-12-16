import React, { useEffect, useState } from 'react';
import { SlidersHorizontal, X } from 'lucide-react';
import { useWorkspace, type ReplyStyleOption } from '../context/WorkspaceContext';

const STYLE_OPTIONS: Array<{
  id: ReplyStyleOption;
  label: string;
  hint: string;
}> = [
  {
    id: 'balanced',
    label: 'Balanced & Clear',
    hint: 'Natural everyday explanations with actionable takeaways.',
  },
  {
    id: 'step-by-step',
    label: 'Step-by-Step Guide',
    hint: 'Numbered walkthroughs made for learning or executing tasks.',
  },
  {
    id: 'concise',
    label: 'Short & Direct',
    hint: 'Fast, straight-to-the-point answers without extra fluff.',
  },
  {
    id: 'creative',
    label: 'Creative Partner',
    hint: 'Brainstorming angles, branding ideas, and bold options.',
  },
];

export function PersonalizeModal() {
  const {
    personalProfile,
    updatePersonalProfile,
    personalizeOpen,
    setPersonalizeOpen,
  } = useWorkspace();

  const [replyStyle, setReplyStyle] = useState<ReplyStyleOption>(personalProfile.replyStyle);
  const [focusContext, setFocusContext] = useState(personalProfile.focusContext);

  useEffect(() => {
    if (personalizeOpen) {
      setReplyStyle(personalProfile.replyStyle);
      setFocusContext(personalProfile.focusContext);
    }
  }, [personalizeOpen, personalProfile]);

  useEffect(() => {
    if (!personalizeOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPersonalizeOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [personalizeOpen, setPersonalizeOpen]);

  if (!personalizeOpen) return null;

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    updatePersonalProfile({ replyStyle, focusContext: focusContext.trim().slice(0, 400) });
    setPersonalizeOpen(false);
  };

  const handleReset = () => {
    const defaults = { replyStyle: 'balanced' as ReplyStyleOption, focusContext: '' };
    setReplyStyle(defaults.replyStyle);
    setFocusContext(defaults.focusContext);
    updatePersonalProfile(defaults);
    setPersonalizeOpen(false);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) setPersonalizeOpen(false);
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="personalize-dialog-title"
        className="w-full max-w-lg rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-5 shadow-lg"
      >
        <div className="flex items-start justify-between gap-4 pb-3 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <SlidersHorizontal className="w-5 h-5 text-blue-600 shrink-0" aria-hidden="true" />
            <div>
              <h2
                id="personalize-dialog-title"
                className="text-lg font-bold text-slate-900 dark:text-slate-100"
              >
                Personalize Your BRIVS AI
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Set how BRIVS AI talks and what it remembers about your goals across chats.
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close personalize preferences"
            onClick={() => setPersonalizeOpen(false)}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSave} className="space-y-5">
          <div className="space-y-2">
            <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Default Reply Style
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {STYLE_OPTIONS.map((opt) => {
                const selected = replyStyle === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setReplyStyle(opt.id)}
                    className={`text-left rounded-lg border p-3 transition-colors ${
                      selected
                        ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/40'
                        : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {opt.label}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                      {opt.hint}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="personal-focus-context"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
            >
              What should BRIVS AI keep in mind about you?
            </label>
            <textarea
              id="personal-focus-context"
              rows={3}
              maxLength={400}
              value={focusContext}
              onChange={(e) => setFocusContext(e.target.value)}
              placeholder="e.g. I'm building a streetwear brand, selling digital tools on Fourthwall, and practicing disciplined swing trading."
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Saved privately in your browser so you never have to repeat your background.
            </p>
          </div>

          <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={handleReset}
              className="text-xs font-medium text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
            >
              Reset to Default
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPersonalizeOpen(false)}
                className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-medium hover:bg-blue-700"
              >
                Save Preferences
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
