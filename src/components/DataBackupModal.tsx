import React, { useRef, useState } from 'react';
import {
  CheckCircle2,
  Cloud,
  CloudOff,
  Download,
  HardDrive,
  Loader2,
  Upload,
  X,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';

interface DataBackupModalProps {
  open: boolean;
  onClose: () => void;
}

export function DataBackupModal({ open, onClose }: DataBackupModalProps) {
  const {
    user,
    saveStatus,
    lastSavedLabel,
    syncError,
    conversations,
    workflows,
    trades,
    projects,
    exportBackupJson,
    importBackupJson,
    signIn,
    authError,
  } = useWorkspace();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [statusNotice, setStatusNotice] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);
  const [isImporting, setIsImporting] = useState(false);

  if (!open) return null;

  const totalMessages = conversations.reduce((sum, c) => sum + c.messages.length, 0);

  const handleDownloadBackup = () => {
    const json = exportBackupJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const dateStamp = new Date().toISOString().slice(0, 10);
    link.href = url;
    link.download = `brivs-ai-backup-${dateStamp}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setStatusNotice({
      type: 'ok',
      text: 'Backup downloaded. Keep this file anywhere safe to restore your workspace anytime.',
    });
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setIsImporting(true);
    setStatusNotice(null);
    try {
      const text = await file.text();
      const result = await importBackupJson(text);
      if (result.ok) {
        setStatusNotice({
          type: 'ok',
          text: `Restored ${result.summary.conversations} chats, ${result.summary.trades} trades, ${result.summary.workflows} workflows, and ${result.summary.projects} saved briefs.`,
        });
      } else {
        setStatusNotice({ type: 'err', text: result.error });
      }
    } catch {
      setStatusNotice({ type: 'err', text: 'Could not read the selected backup file.' });
    } finally {
      setIsImporting(false);
    }
  };

  const statusMeta =
    saveStatus === 'saving'
      ? { icon: Loader2, label: 'Saving changes…', tone: 'text-blue-600 dark:text-blue-400', spin: true }
      : saveStatus === 'synced'
      ? { icon: Cloud, label: 'Synced to cloud & saved on this device', tone: 'text-emerald-600 dark:text-emerald-400', spin: false }
      : saveStatus === 'offline-saved'
      ? { icon: CloudOff, label: 'Saved on this device — cloud sync pending', tone: 'text-amber-600 dark:text-amber-400', spin: false }
      : { icon: HardDrive, label: 'Saved automatically on this device', tone: 'text-slate-600 dark:text-slate-300', spin: false };

  const StatusIcon = statusMeta.icon;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Data Backup & Sync"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E131D] shadow-2xl overflow-hidden">
        <div className="flex items-start justify-between gap-4 px-6 pt-5 pb-4 border-b border-slate-100 dark:border-slate-800/80">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Data Backup &amp; Sync
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Every chat, workflow, trade log, and brief is always saved on this device — and backed up to your account when signed in.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close backup modal"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {/* Live Save Status */}
          <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-[#FAF9F7] dark:bg-[#0B0F17] p-4 flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <StatusIcon
                className={`w-4 h-4 mt-0.5 shrink-0 ${statusMeta.tone} ${statusMeta.spin ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <div className="space-y-0.5">
                <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                  {statusMeta.label}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {user
                    ? `Signed in as ${user.email}`
                    : 'Guest mode — sign in to sync across phone and desktop.'}
                  {lastSavedLabel ? ` · Last saved ${lastSavedLabel}` : ''}
                </p>
                {syncError && (
                  <p className="text-xs text-amber-600 dark:text-amber-400 pt-1">
                    {syncError}
                  </p>
                )}
                {!user && authError && (
                  <p role="alert" className="text-xs text-red-600 dark:text-red-400 pt-1">
                    {authError}
                  </p>
                )}
              </div>
            </div>
            {!user && (
              <button
                type="button"
                onClick={() => void signIn()}
                className="shrink-0 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium hover:opacity-90 transition-opacity"
              >
                Sign in
              </button>
            )}
          </div>

          {/* Saved Inventory Counts */}
          <div className="grid grid-cols-4 gap-2.5 text-center">
            {[
              { label: 'Chats', value: conversations.length },
              { label: 'Messages', value: totalMessages },
              { label: 'Trades', value: trades.length },
              { label: 'Workflows', value: workflows.length },
            ].map((item) => (
              <div
                key={item.label}
                className="rounded-xl border border-slate-200/70 dark:border-slate-800/80 bg-white dark:bg-slate-900/50 py-3 px-2"
              >
                <p className="text-lg font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {item.value}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  {item.label}
                </p>
              </div>
            ))}
          </div>

          {/* Export / Import Actions */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={handleDownloadBackup}
              className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 transition-colors"
            >
              <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Export backup (.json)</span>
            </button>

            <button
              type="button"
              disabled={isImporting}
              onClick={() => fileInputRef.current?.click()}
              className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 text-sm font-medium hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors disabled:opacity-50"
            >
              {isImporting ? (
                <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
              ) : (
                <Upload className="w-4 h-4 shrink-0" aria-hidden="true" />
              )}
              <span>Restore backup</span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              onChange={(e) => void handleFileChange(e)}
              className="sr-only"
              aria-label="Import BRIVS AI backup file"
            />
          </div>

          {projects.length > 0 && (
            <p className="text-[11px] text-slate-500 dark:text-slate-400 text-center">
              Includes {projects.length} saved brief{projects.length === 1 ? '' : 's'} and your personal AI style preferences.
            </p>
          )}

          {statusNotice && (
            <div
              role="status"
              className={`rounded-xl border px-3.5 py-2.5 text-xs flex items-start gap-2 ${
                statusNotice.type === 'ok'
                  ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300'
                  : 'border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300'
              }`}
            >
              {statusNotice.type === 'ok' && (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              )}
              <span>{statusNotice.text}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
