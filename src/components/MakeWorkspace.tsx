import React, { useEffect, useState } from 'react';
import { Check, Download, Image as ImageIcon, Loader2, Trash2 } from 'lucide-react';
import { useWorkspace, type SavedArtifactItem } from '../context/WorkspaceContext';
import { authFetch } from '../utils/apiClient';
import { MarkdownContent } from './MarkdownContent';

interface BlueprintSection {
  heading: string;
  body: string;
  bullets: string[];
}

interface GeneratedBlueprint {
  title: string;
  tagline: string;
  summary: string;
  sections: BlueprintSection[];
  nextSteps: string[];
}

const MAKE_CATEGORIES = [
  'Brand & Business Plan',
  'Content & Social Copy',
  'Presentation Outline',
  'Product Launch Checklist',
];

export function MakeWorkspace() {
  const {
    projects,
    saveArtifact,
    deleteArtifact,
    saveWorkflow,
    setActiveView,
    launchImageWithPrompt,
    incrementUsage,
    pendingMakeIdea,
    setPendingMakeIdea,
    personalProfile,
  } = useWorkspace();

  const [category, setCategory] = useState(MAKE_CATEGORIES[0]);
  const [idea, setIdea] = useState('');
  const [audience, setAudience] = useState('');
  const [tone, setTone] = useState('Clean, modern, approachable');
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [blueprint, setBlueprint] = useState<GeneratedBlueprint | null>(null);
  const [selectedSaved, setSelectedSaved] = useState<SavedArtifactItem | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);

  const savedProjects = projects.filter((p) => p.kind === 'brand-project');

  useEffect(() => {
    if (pendingMakeIdea) {
      setIdea(pendingMakeIdea);
      setSelectedSaved(null);
      setPendingMakeIdea(null);
    }
  }, [pendingMakeIdea, setPendingMakeIdea]);

  const fillExample = () => {
    setCategory('Brand & Business Plan');
    setIdea('A minimalist streetwear clothing brand focused on heavyweight hoodies and clean essentials');
    setAudience('Young creatives and everyday commuters who like subtle, high-quality basics');
    setTone('Confident, understated, studio-grade');
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!idea.trim()) {
      setErrorMsg('Please describe what you want to create.');
      return;
    }

    setErrorMsg(null);
    setSavedNotice(false);
    setSelectedSaved(null);
    setIsLoading(true);

    try {
      const res = await authFetch('/api/ai/make', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category,
          idea,
          audience,
          tone,
          personalization: personalProfile,
        }),
      });

      const data = (await res.json()) as GeneratedBlueprint & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Could not generate project blueprint.');
      }

      setBlueprint(data);
      await incrementUsage('analysis');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to build project right now.');
    } finally {
      setIsLoading(false);
    }
  };

  const blueprintToMarkdown = (bp: GeneratedBlueprint) => {
    const lines = [
      `# ${bp.title}`,
      `*${bp.tagline}*`,
      '',
      bp.summary,
      '',
      ...bp.sections.flatMap((sec) => [
        `## ${sec.heading}`,
        sec.body,
        ...sec.bullets.map((b) => `- ${b}`),
        '',
      ]),
      '## Recommended Next Steps',
      ...bp.nextSteps.map((s, idx) => `${idx + 1}. ${s}`),
    ];
    return lines.join('\n');
  };

  const handleSaveProject = async () => {
    if (!blueprint) return;
    await saveArtifact({
      kind: 'brand-project',
      title: blueprint.title,
      summary: blueprint.tagline || blueprint.summary,
      content: blueprintToMarkdown(blueprint),
    });
    setSavedNotice(true);
  };

  const handleSendToWorkflow = async () => {
    if (!blueprint) return;
    await saveWorkflow({
      id: `wf_${Date.now()}`,
      title: blueprint.title,
      goal: blueprint.summary,
      category,
      steps: blueprint.nextSteps.slice(0, 12).map((step, idx) => ({
        id: `s_${idx}_${Date.now()}`,
        title: step,
        done: false,
      })),
    });
    setActiveView('workflows');
  };

  const handleDownload = () => {
    if (!blueprint) return;
    const blob = new Blob([blueprintToMarkdown(blueprint)], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${blueprint.title.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'brivs-project'}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="max-w-5xl mx-auto px-6 py-8 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1.5">
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
            Make Something
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Turn a simple idea into a structured plan, brand direction, or launch checklist—no prompt writing required.
          </p>
        </div>
        <button
          type="button"
          onClick={fillExample}
          className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
        >
          Try Example: Clothing Brand
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Form */}
        <form
          onSubmit={handleGenerate}
          className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
        >
          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-slate-600 dark:text-slate-400">
              What are you making?
            </span>
            <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
              {MAKE_CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategory(cat)}
                  className={`px-2.5 py-2 rounded-md text-xs font-medium transition-colors truncate ${
                    category === cat
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="make-idea" className="block text-sm font-medium text-slate-800 dark:text-slate-200">
              Describe your idea
            </label>
            <textarea
              id="make-idea"
              rows={4}
              value={idea}
              onChange={(e) => setIdea(e.target.value)}
              placeholder="e.g. I want to start a streetwear clothing brand with clean essentials and launch my online store."
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="make-audience" className="block text-sm font-medium text-slate-800 dark:text-slate-200">
              Who is it for? (optional)
            </label>
            <input
              id="make-audience"
              type="text"
              value={audience}
              onChange={(e) => setAudience(e.target.value)}
              placeholder="e.g. Friends, college students, small business owners"
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="make-tone" className="block text-sm font-medium text-slate-800 dark:text-slate-200">
              Style or vibe
            </label>
            <input
              id="make-tone"
              type="text"
              value={tone}
              onChange={(e) => setTone(e.target.value)}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          {errorMsg && (
            <p role="alert" className="text-sm text-red-600 dark:text-red-400">
              {errorMsg}
            </p>
          )}

          <button
            type="submit"
            disabled={isLoading}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 disabled:opacity-60 transition-colors"
          >
            {isLoading && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
            <span>{isLoading ? 'Building Blueprint...' : 'Build Project Blueprint'}</span>
          </button>
        </form>

        {/* Right Output */}
        <div className="lg:col-span-7 space-y-6">
          {!blueprint && !selectedSaved && !isLoading ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center space-y-3">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Your project blueprint will appear here
              </h2>
              <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                Enter an idea on the left—or click Try Example—to generate a name, direction, plan sections, and immediate next steps.
              </p>
            </div>
          ) : !blueprint && selectedSaved && !isLoading ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
                <div>
                  <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
                    {selectedSaved.title}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Saved blueprint · {selectedSaved.createdAtLabel}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      launchImageWithPrompt(
                        `Brand visual concept for ${selectedSaved.title}: ${selectedSaved.summary}`
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                  >
                    <ImageIcon className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Create Visual</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const blob = new Blob([selectedSaved.content], { type: 'text/markdown' });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = `${selectedSaved.title.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'brivs-project'}.md`;
                      a.click();
                      URL.revokeObjectURL(url);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Download</span>
                  </button>
                </div>
              </div>
              <MarkdownContent content={selectedSaved.content} />
            </div>
          ) : isLoading ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 space-y-4">
              <div className="h-6 w-2/3 bg-slate-100 dark:bg-slate-800 rounded animate-pulse" />
              <div className="h-4 w-full bg-slate-100 dark:bg-slate-800 rounded animate-pulse" />
              <div className="h-4 w-5/6 bg-slate-100 dark:bg-slate-800 rounded animate-pulse" />
              <div className="h-32 w-full bg-slate-100 dark:bg-slate-800 rounded animate-pulse" />
            </div>
          ) : (
            blueprint && (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
                  <div className="space-y-1">
                    <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
                      {blueprint.title}
                    </h2>
                    <p className="text-sm text-blue-600 dark:text-blue-400 font-medium">
                      {blueprint.tagline}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleSaveProject()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                    >
                      {savedNotice ? <Check className="w-3.5 h-3.5 text-green-600" /> : null}
                      <span>{savedNotice ? 'Saved' : 'Save Project'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        launchImageWithPrompt(
                          `Studio brand graphic and visual emblem for ${blueprint.title} (${blueprint.tagline}): ${blueprint.summary}`
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                    >
                      <ImageIcon className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Create Visual</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleSendToWorkflow()}
                      className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium hover:opacity-90 whitespace-nowrap"
                    >
                      Send to Workflows
                    </button>
                    <button
                      type="button"
                      onClick={handleDownload}
                      aria-label="Download blueprint"
                      className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      <Download className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                  {blueprint.summary}
                </p>

                <div className="space-y-5">
                  {blueprint.sections.map((sec, idx) => (
                    <div key={idx} className="space-y-2 pt-4 border-t border-slate-100 dark:border-slate-800">
                      <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                        {sec.heading}
                      </h3>
                      <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                        {sec.body}
                      </p>
                      {sec.bullets && sec.bullets.length > 0 && (
                        <ul className="list-disc pl-5 space-y-1 text-sm text-slate-700 dark:text-slate-300">
                          {sec.bullets.map((b, bIdx) => (
                            <li key={bIdx}>{b}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  ))}
                </div>

                <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Next Steps
                  </h3>
                  <ol className="list-decimal pl-5 space-y-1.5 text-sm text-slate-700 dark:text-slate-300">
                    {blueprint.nextSteps.map((step, sIdx) => (
                      <li key={sIdx}>{step}</li>
                    ))}
                  </ol>
                </div>
              </div>
            )
          )}

          {/* Saved Projects List */}
          {savedProjects.length > 0 && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Saved Project Blueprints
              </h3>
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {savedProjects.map((proj) => (
                  <li key={proj.id} className="py-2.5 flex items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setBlueprint(null);
                        setSelectedSaved(proj);
                      }}
                      className="text-left min-w-0 flex-1"
                    >
                      <p className="text-sm font-medium text-slate-900 dark:text-slate-100 hover:text-blue-600 dark:hover:text-blue-400 truncate">
                        {proj.title}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        {proj.summary}
                      </p>
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete project ${proj.title}`}
                      onClick={() => {
                        if (selectedSaved?.id === proj.id) setSelectedSaved(null);
                        void deleteArtifact(proj.id);
                      }}
                      className="p-1.5 rounded text-slate-400 hover:text-red-600 dark:hover:text-red-400"
                    >
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
