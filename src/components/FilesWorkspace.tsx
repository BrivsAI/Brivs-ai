import React, { useState } from 'react';
import { FileText, Loader2, Trash2, Upload } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { authFetch } from '../utils/apiClient';
import { SAMPLE_FILE_CONTENT } from '../utils/brivsHelpers';
import { MarkdownContent } from './MarkdownContent';

interface LoadedFile {
  name: string;
  mimeType: string;
  sizeLabel: string;
  textContent?: string;
  base64Data?: string;
}

const QUICK_ACTIONS = [
  'Explain this document in simple, everyday language.',
  'Extract the 5 most important takeaways and decisions.',
  'List every action item and open question from this file.',
];

export function FilesWorkspace() {
  const { projects, saveArtifact, deleteArtifact, incrementUsage } = useWorkspace();
  const savedFileSummaries = projects.filter((p) => p.kind === 'file-summary');
  const [loadedFile, setLoadedFile] = useState<LoadedFile | null>(null);
  const [question, setQuestion] = useState('');
  const [analysis, setAnalysis] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);

  const handleLoadSample = () => {
    setErrorMsg(null);
    setAnalysis('');
    setSavedNotice(false);
    setLoadedFile({
      name: 'brivs-q4-launch-notes.txt',
      mimeType: 'text/plain',
      sizeLabel: `${SAMPLE_FILE_CONTENT.length} chars`,
      textContent: SAMPLE_FILE_CONTENT,
    });
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    setAnalysis('');
    setSavedNotice(false);

    if (file.size > 6 * 1024 * 1024) {
      setErrorMsg('Please select a file smaller than 6 MB.');
      return;
    }

    const isText =
      file.type.startsWith('text/') ||
      /\.(txt|md|csv|json|log)$/i.test(file.name);

    const reader = new FileReader();
    if (isText) {
      reader.onload = () => {
        setLoadedFile({
          name: file.name,
          mimeType: file.type || 'text/plain',
          sizeLabel: `${Math.max(1, Math.round(file.size / 1024))} KB`,
          textContent: String(reader.result || ''),
        });
      };
      reader.readAsText(file);
    } else {
      reader.onload = () => {
        const result = String(reader.result || '');
        const base64 = result.includes(',') ? result.split(',')[1] : result;
        setLoadedFile({
          name: file.name,
          mimeType: file.type || 'application/pdf',
          sizeLabel: `${Math.max(1, Math.round(file.size / 1024))} KB`,
          base64Data: base64,
        });
      };
      reader.readAsDataURL(file);
    }
  };

  const analyzeFile = async (promptToAsk: string) => {
    if (!loadedFile) {
      setErrorMsg('Upload a file or load the sample document first.');
      return;
    }
    setErrorMsg(null);
    setSavedNotice(false);
    setIsLoading(true);

    try {
      const res = await authFetch('/api/ai/analyze-file', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileName: loadedFile.name,
          mimeType: loadedFile.mimeType,
          textContent: loadedFile.textContent,
          base64Data: loadedFile.base64Data,
          question: promptToAsk.trim() || QUICK_ACTIONS[0],
        }),
      });
      const data = (await res.json()) as { analysis?: string; error?: string };
      if (!res.ok) throw new Error(data.error || 'Could not analyze file.');
      setAnalysis(data.analysis || '');
      await incrementUsage('analysis');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to analyze this file.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleSaveSummary = async () => {
    if (!loadedFile || !analysis) return;
    await saveArtifact({
      kind: 'file-summary',
      title: `File Summary: ${loadedFile.name}`,
      summary: question || 'Plain-English summary and takeaways',
      content: analysis,
    });
    setSavedNotice(true);
  };

  return (
    <div className="max-w-5xl mx-auto px-6 py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
            Work With Files
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Upload notes, spreadsheets, PDFs, or images and ask BRIVS AI to explain, summarize, or pull out next steps.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={handleLoadSample}
            className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            Load Sample Document
          </button>
          <label className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 cursor-pointer whitespace-nowrap">
            <Upload className="w-4 h-4" aria-hidden="true" />
            <span>Upload File</span>
            <input
              type="file"
              accept=".txt,.md,.csv,.json,.pdf,image/*"
              onChange={handleFileChange}
              className="sr-only"
            />
          </label>
        </div>
      </div>

      {errorMsg && (
        <div role="alert" className="text-sm text-red-600 dark:text-red-400">
          {errorMsg}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* File Preview */}
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          {!loadedFile ? (
            <div className="py-10 text-center space-y-2">
              <FileText className="w-8 h-8 text-slate-400 mx-auto" aria-hidden="true" />
              <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                No file selected
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Supports TXT, MD, CSV, JSON, PDF, and PNG/JPG images.
              </p>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
                <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {loadedFile.name}
                </span>
                <span className="text-xs font-mono text-slate-500 dark:text-slate-400 shrink-0">
                  {loadedFile.sizeLabel}
                </span>
              </div>

              {loadedFile.textContent ? (
                <pre className="max-h-72 overflow-y-auto text-xs font-mono text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-950 rounded-lg p-3 whitespace-pre-wrap leading-relaxed">
                  {loadedFile.textContent.slice(0, 4000)}
                </pre>
              ) : loadedFile.mimeType.startsWith('image/') && loadedFile.base64Data ? (
                <img
                  src={`data:${loadedFile.mimeType};base64,${loadedFile.base64Data}`}
                  alt={loadedFile.name}
                  className="max-h-72 w-full object-contain rounded-lg bg-slate-50 dark:bg-slate-950"
                />
              ) : (
                <p className="text-sm text-slate-600 dark:text-slate-400 py-6 text-center">
                  Ready for BRIVS AI document analysis ({loadedFile.mimeType}).
                </p>
              )}
            </>
          )}
        </div>

        {/* Question & AI Analysis */}
        <div className="lg:col-span-7 space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="space-y-2">
              <span className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                One-click actions
              </span>
              <div className="flex flex-wrap gap-2">
                {QUICK_ACTIONS.map((action, idx) => (
                  <button
                    key={idx}
                    type="button"
                    disabled={isLoading}
                    onClick={() => {
                      setQuestion(action);
                      void analyzeFile(action);
                    }}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
                  >
                    {idx === 0 ? 'Explain Simply' : idx === 1 ? 'Key Takeaways' : 'Action Items'}
                  </button>
                ))}
              </div>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void analyzeFile(question);
              }}
              className="flex flex-col sm:flex-row gap-2.5"
            >
              <label htmlFor="file-question" className="sr-only">
                Ask a question about this file
              </label>
              <input
                id="file-question"
                type="text"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="Ask a specific question about this file..."
                className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              <button
                type="submit"
                disabled={isLoading || !loadedFile}
                className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap"
              >
                {isLoading && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                <span>{isLoading ? 'Analyzing...' : 'Ask About File'}</span>
              </button>
            </form>
          </div>

          {analysis && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  BRIVS AI File Analysis
                </h2>
                <button
                  type="button"
                  onClick={() => void handleSaveSummary()}
                  className="px-3 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  {savedNotice ? 'Saved' : 'Save Summary'}
                </button>
              </div>
              <MarkdownContent content={analysis} />
            </div>
          )}

          {savedFileSummaries.length > 0 && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Saved File Summaries
              </h3>
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {savedFileSummaries.map((item) => (
                  <li key={item.id} className="py-2.5 flex items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => setAnalysis(item.content)}
                      className="text-left min-w-0 flex-1"
                    >
                      <p className="text-sm font-medium text-slate-900 dark:text-slate-100 hover:text-blue-600 dark:hover:text-blue-400 truncate">
                        {item.title}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        {item.summary}
                      </p>
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete summary ${item.title}`}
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
      </div>
    </div>
  );
}
