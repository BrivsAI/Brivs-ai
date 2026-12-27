import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Download, ExternalLink, Loader2, Search, Trash2 } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { authFetch } from '../utils/apiClient';
import { MarkdownContent } from './MarkdownContent';

interface ResearchSource {
  url: string;
  title: string;
}

const SAMPLE_TOPICS = [
  'Compare print-on-demand vs bulk blanks for a small clothing brand',
  'How do beginner investors compare S&P 500 index ETFs?',
  'Best ways to grow a $10–$50/mo AI tool membership organically',
];

export function ResearchWorkspace() {
  const {
    projects,
    saveArtifact,
    deleteArtifact,
    incrementUsage,
    pendingResearchTopic,
    setPendingResearchTopic,
  } = useWorkspace();
  const [topic, setTopic] = useState('');
  const [angle, setAngle] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [report, setReport] = useState('');
  const [sources, setSources] = useState<ResearchSource[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);
  const ranPendingRef = useRef(false);

  const savedBriefs = projects.filter((p) => p.kind === 'research-brief');

  const runResearch = useCallback(
    async (topicQuery: string) => {
      const cleanTopic = topicQuery.trim();
      if (!cleanTopic) return;
      setErrorMsg(null);
      setSavedNotice(false);
      setIsLoading(true);
      setTopic(cleanTopic);

      try {
        const res = await authFetch('/api/ai/research', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ topic: cleanTopic, angle }),
        });
        const data = (await res.json()) as {
          report?: string;
          sources?: ResearchSource[];
          error?: string;
        };
        if (!res.ok) throw new Error(data.error || 'Could not complete research.');
        setReport(data.report || '');
        setSources(Array.isArray(data.sources) ? data.sources : []);
        await incrementUsage('analysis');
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to run research right now.');
      } finally {
        setIsLoading(false);
      }
    },
    [angle, incrementUsage]
  );

  useEffect(() => {
    if (pendingResearchTopic && !ranPendingRef.current) {
      ranPendingRef.current = true;
      const queuedTopic = pendingResearchTopic;
      setPendingResearchTopic(null);
      void runResearch(queuedTopic).finally(() => {
        ranPendingRef.current = false;
      });
    }
  }, [pendingResearchTopic, runResearch, setPendingResearchTopic]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void runResearch(topic);
  };

  const handleSave = async () => {
    if (!report) return;
    await saveArtifact({
      kind: 'research-brief',
      title: topic || 'Research Brief',
      summary: `${sources.length} cited web sources`,
      content: report,
    });
    setSavedNotice(true);
  };

  const handleDownload = () => {
    if (!report) return;
    const sourcesMd =
      sources.length > 0
        ? `\n\n## Sources\n${sources.map((s) => `- [${s.title}](${s.url})`).join('\n')}`
        : '';
    const blob = new Blob([`# ${topic}\n\n${report}${sourcesMd}`], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `brivs-research-${Date.now()}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="max-w-5xl mx-auto px-6 py-8 space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
          Research Anything
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Investigate any subject with live web search and receive an organized, easy-to-read brief with cited sources.
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
      >
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-7 space-y-1">
            <label htmlFor="research-topic" className="block text-xs font-medium text-slate-600 dark:text-slate-400">
              Topic or question
            </label>
            <input
              id="research-topic"
              type="text"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="What do you want BRIVS AI to research?"
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
          <div className="md:col-span-5 space-y-1">
            <label htmlFor="research-angle" className="block text-xs font-medium text-slate-600 dark:text-slate-400">
              Specific angle (optional)
            </label>
            <input
              id="research-angle"
              type="text"
              value={angle}
              onChange={(e) => setAngle(e.target.value)}
              placeholder="e.g. Costs, pros & cons, beginner guide"
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {SAMPLE_TOPICS.map((sample) => (
              <button
                key={sample}
                type="button"
                onClick={() => void runResearch(sample)}
                className="text-xs text-slate-600 dark:text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 underline underline-offset-2 text-left"
              >
                {sample}
              </button>
            ))}
          </div>
          <button
            type="submit"
            disabled={isLoading || !topic.trim()}
            className="inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {isLoading ? (
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            ) : (
              <Search className="w-4 h-4" aria-hidden="true" />
            )}
            <span>{isLoading ? 'Researching...' : 'Run Research'}</span>
          </button>
        </div>
      </form>

      {errorMsg && (
        <div role="alert" className="text-sm text-red-600 dark:text-red-400">
          {errorMsg}
        </div>
      )}

      {report && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
            <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
              {topic}
            </h2>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleSave()}
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                {savedNotice ? 'Saved' : 'Save Brief'}
              </button>
              <button
                type="button"
                onClick={handleDownload}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Download</span>
              </button>
            </div>
          </div>

          <MarkdownContent content={report} />

          {sources.length > 0 && (
            <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2">
              <h3 className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                Web Sources
              </h3>
              <ul className="space-y-1.5">
                {sources.map((src) => (
                  <li key={src.url}>
                    <a
                      href={src.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-sm text-blue-600 dark:text-blue-400 hover:underline break-all"
                    >
                      <span>{src.title}</span>
                      <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {savedBriefs.length > 0 && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Saved Research Briefs
          </h3>
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {savedBriefs.map((item) => (
              <li key={item.id} className="py-2.5 flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setTopic(item.title);
                    setReport(item.content);
                    setSources([]);
                  }}
                  className="text-left min-w-0 flex-1"
                >
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                    {item.title}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    {item.summary}
                  </p>
                </button>
                <button
                  type="button"
                  aria-label={`Delete brief ${item.title}`}
                  onClick={() => void deleteArtifact(item.id)}
                  className="p-1.5 text-slate-400 hover:text-red-600 dark:hover:text-red-400"
                >
                  <Trash2 className="w-4 h-4" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
