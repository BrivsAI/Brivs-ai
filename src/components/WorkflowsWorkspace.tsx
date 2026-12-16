import React, { useState } from 'react';
import { CheckCircle2, Circle, Loader2, Plus, Trash2 } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { authFetch } from '../utils/apiClient';
import type { WorkflowItem } from '../utils/brivsHelpers';
import { MarkdownContent } from './MarkdownContent';

export function WorkflowsWorkspace() {
  const { workflows, saveWorkflow, deleteWorkflow, incrementUsage } = useWorkspace();

  const [selectedId, setSelectedId] = useState<string>(workflows[0]?.id ?? '');
  const [goalInput, setGoalInput] = useState('');
  const [categoryInput, setCategoryInput] = useState('Business & Brand');
  const [isGenerating, setIsGenerating] = useState(false);
  const [newStepText, setNewStepText] = useState('');
  const [assistingStepId, setAssistingStepId] = useState<string | null>(null);
  const [stepGuidance, setStepGuidance] = useState<Record<string, string>>({});
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const selectedWorkflow = workflows.find((w) => w.id === selectedId) ?? workflows[0] ?? null;

  const handleGenerateWorkflow = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!goalInput.trim()) return;
    setErrorMsg(null);
    setIsGenerating(true);

    try {
      const res = await authFetch('/api/ai/workflow-generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ goal: goalInput.trim(), category: categoryInput }),
      });
      const data = (await res.json()) as {
        title?: string;
        category?: string;
        steps?: string[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Could not generate workflow.');
      }

      const created: WorkflowItem = {
        id: `wf_${Date.now()}`,
        title: data.title || goalInput.trim().slice(0, 60),
        goal: goalInput.trim(),
        category: data.category || categoryInput,
        steps: (data.steps || []).slice(0, 15).map((s, idx) => ({
          id: `step_${Date.now()}_${idx}`,
          title: s,
          done: false,
        })),
      };

      await saveWorkflow(created);
      setSelectedId(created.id);
      setGoalInput('');
      await incrementUsage('analysis');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to generate workflow.');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleToggleStep = async (stepId: string) => {
    if (!selectedWorkflow) return;
    const updated: WorkflowItem = {
      ...selectedWorkflow,
      steps: selectedWorkflow.steps.map((s) =>
        s.id === stepId ? { ...s, done: !s.done } : s
      ),
    };
    await saveWorkflow(updated);
  };

  const handleAddStep = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedWorkflow || !newStepText.trim()) return;
    if (selectedWorkflow.steps.length >= 20) {
      setErrorMsg('Workflows can have up to 20 steps.');
      return;
    }
    const updated: WorkflowItem = {
      ...selectedWorkflow,
      steps: [
        ...selectedWorkflow.steps,
        { id: `step_${Date.now()}`, title: newStepText.trim(), done: false },
      ],
    };
    setNewStepText('');
    await saveWorkflow(updated);
  };

  const handleAssistStep = async (stepId: string, stepTitle: string) => {
    if (!selectedWorkflow) return;
    setAssistingStepId(stepId);
    setErrorMsg(null);
    try {
      const res = await authFetch('/api/ai/workflow-step', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workflowTitle: selectedWorkflow.title,
          workflowGoal: selectedWorkflow.goal,
          stepTitle,
        }),
      });
      const data = (await res.json()) as { guidance?: string; error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Could not draft guidance for this step.');
      }
      setStepGuidance((prev) => ({ ...prev, [stepId]: data.guidance || '' }));
      await incrementUsage('message');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to assist on this step.');
    } finally {
      setAssistingStepId(null);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-6 py-8 space-y-8">
      <div className="space-y-1.5">
        <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
          Get Things Done
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Create repeatable step-by-step checklists from any goal, track your progress, and let BRIVS AI draft any step for you.
        </p>
      </div>

      {/* Generate New Workflow Bar */}
      <form
        onSubmit={handleGenerateWorkflow}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col md:flex-row gap-3 items-stretch md:items-center"
      >
        <label htmlFor="new-workflow-goal" className="sr-only">
          Describe a goal to turn into a workflow
        </label>
        <input
          id="new-workflow-goal"
          type="text"
          value={goalInput}
          onChange={(e) => setGoalInput(e.target.value)}
          placeholder="Describe a goal (e.g. Prepare a weekend pop-up shop or learn basic chart reading)"
          className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
        />
        <label htmlFor="new-workflow-category" className="sr-only">
          Workflow category
        </label>
        <select
          id="new-workflow-category"
          value={categoryInput}
          onChange={(e) => setCategoryInput(e.target.value)}
          className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-600"
        >
          <option value="Business & Brand">Business & Brand</option>
          <option value="Personal Productivity">Personal Productivity</option>
          <option value="Content & Marketing">Content & Marketing</option>
          <option value="Learning & Study">Learning & Study</option>
        </select>
        <button
          type="submit"
          disabled={isGenerating || !goalInput.trim()}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          {isGenerating ? (
            <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
          ) : (
            <Plus className="w-4 h-4" aria-hidden="true" />
          )}
          <span>{isGenerating ? 'Building...' : 'Build Workflow'}</span>
        </button>
      </form>

      {errorMsg && (
        <div role="alert" className="text-sm text-red-600 dark:text-red-400">
          {errorMsg}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Saved Workflows List */}
        <div className="lg:col-span-4 space-y-2">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 px-1">
            Your Workflows
          </h2>
          <div className="space-y-2">
            {workflows.map((wf) => {
              const doneCount = wf.steps.filter((s) => s.done).length;
              const isSelected = selectedWorkflow?.id === wf.id;
              return (
                <div
                  key={wf.id}
                  className={`flex items-center justify-between gap-2 rounded-xl border p-3.5 transition-colors ${
                    isSelected
                      ? 'bg-white dark:bg-slate-900 border-blue-600'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setSelectedId(wf.id)}
                    className="flex-1 text-left min-w-0"
                  >
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {wf.title}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {wf.category} · <span className="font-mono">{doneCount}/{wf.steps.length}</span> done
                    </p>
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete workflow ${wf.title}`}
                    onClick={() => void deleteWorkflow(wf.id)}
                    className="p-1.5 rounded text-slate-400 hover:text-red-600 dark:hover:text-red-400 shrink-0"
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        {/* Active Checklist */}
        <div className="lg:col-span-8">
          {!selectedWorkflow ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center text-sm text-slate-500">
              Create a workflow above to get started.
            </div>
          ) : (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
              <div className="space-y-1 pb-4 border-b border-slate-200 dark:border-slate-800">
                <p className="text-xs font-medium text-blue-600 dark:text-blue-400">
                  {selectedWorkflow.category}
                </p>
                <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
                  {selectedWorkflow.title}
                </h2>
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  {selectedWorkflow.goal}
                </p>
              </div>

              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {selectedWorkflow.steps.map((step) => (
                  <li key={step.id} className="py-3 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => void handleToggleStep(step.id)}
                        className="flex items-start gap-3 text-left flex-1 group"
                      >
                        {step.done ? (
                          <CheckCircle2 className="w-5 h-5 text-green-600 shrink-0 mt-0.5" aria-hidden="true" />
                        ) : (
                          <Circle className="w-5 h-5 text-slate-400 group-hover:text-blue-600 shrink-0 mt-0.5" aria-hidden="true" />
                        )}
                        <span
                          className={`text-sm leading-relaxed ${
                            step.done
                              ? 'line-through text-slate-400 dark:text-slate-500'
                              : 'text-slate-800 dark:text-slate-200'
                          }`}
                        >
                          {step.title}
                        </span>
                      </button>

                      <button
                        type="button"
                        disabled={assistingStepId === step.id}
                        onClick={() => void handleAssistStep(step.id, step.title)}
                        className="px-3 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                      >
                        {assistingStepId === step.id ? 'Drafting...' : 'Draft with AI'}
                      </button>
                    </div>

                    {stepGuidance[step.id] && (
                      <div className="ml-8 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-4">
                        <MarkdownContent content={stepGuidance[step.id]} />
                      </div>
                    )}
                  </li>
                ))}
              </ul>

              <form onSubmit={handleAddStep} className="flex gap-2 pt-2">
                <label htmlFor="add-workflow-step" className="sr-only">
                  Add a step to this workflow
                </label>
                <input
                  id="add-workflow-step"
                  type="text"
                  value={newStepText}
                  onChange={(e) => setNewStepText(e.target.value)}
                  placeholder="Add another step..."
                  className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
                <button
                  type="submit"
                  disabled={!newStepText.trim()}
                  className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
                >
                  Add Step
                </button>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
