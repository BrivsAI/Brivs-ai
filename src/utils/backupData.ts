import type {
  ChatTurn,
  ConversationThread,
  PersonalAiProfile,
  ReplyStyleOption,
  SavedArtifactItem,
} from '../context/WorkspaceContext';
import type { WorkflowItem } from './brivsHelpers';
import type { PaperTradeRecord } from './tradingEngine';

export interface BrivsBackupPayload {
  format: 'brivs-ai-backup';
  version: 1;
  exportedAt: string;
  theme: 'light' | 'dark' | 'oled';
  personalProfile: PersonalAiProfile;
  conversations: ConversationThread[];
  workflows: WorkflowItem[];
  trades: PaperTradeRecord[];
  projects: SavedArtifactItem[];
  localExtras?: Record<string, string>;
}

export interface BackupSummary {
  conversations: number;
  messages: number;
  workflows: number;
  trades: number;
  projects: number;
}

const VALID_STYLES: ReplyStyleOption[] = ['balanced', 'step-by-step', 'concise', 'creative'];
const VALID_CONV_MODES = new Set<ConversationThread['mode']>(['chat', 'make', 'research', 'files']);
const VALID_ARTIFACT_KINDS = new Set<SavedArtifactItem['kind']>([
  'brand-project',
  'research-brief',
  'market-report',
  'file-summary',
]);

function safeStr(value: unknown, maxLen: number): string {
  return typeof value === 'string' ? value.trim().slice(0, maxLen) : '';
}

function safeNum(value: unknown, fallback = 0): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export function buildBackupPayload(input: {
  theme: 'light' | 'dark' | 'oled';
  personalProfile: PersonalAiProfile;
  conversations: ConversationThread[];
  workflows: WorkflowItem[];
  trades: PaperTradeRecord[];
  projects: SavedArtifactItem[];
  localExtras?: Record<string, string>;
}): BrivsBackupPayload {
  return {
    format: 'brivs-ai-backup',
    version: 1,
    exportedAt: new Date().toISOString(),
    theme: input.theme === 'oled' ? 'oled' : input.theme === 'dark' ? 'dark' : 'light',
    ...(input.localExtras ? { localExtras: input.localExtras } : {}),
    personalProfile: {
      replyStyle: VALID_STYLES.includes(input.personalProfile.replyStyle)
        ? input.personalProfile.replyStyle
        : 'balanced',
      focusContext: safeStr(input.personalProfile.focusContext, 400),
    },
    conversations: input.conversations.slice(0, 100).map((c) => ({
      id: safeStr(c.id, 128),
      title: safeStr(c.title, 160) || 'Conversation',
      mode: VALID_CONV_MODES.has(c.mode) ? c.mode : 'chat',
      preview: safeStr(c.preview, 300),
      messageCount: Math.max(0, Math.round(safeNum(c.messageCount, c.messages.length))),
      messages: (Array.isArray(c.messages) ? c.messages : []).slice(0, 120).map((m) => ({
        id: safeStr(m.id, 128),
        role: m.role === 'assistant' ? 'assistant' : 'user',
        content: safeStr(m.content, 25000),
        createdAtLabel: safeStr(m.createdAtLabel, 40) || 'Saved',
      })),
    })),
    workflows: input.workflows.slice(0, 100).map((w) => ({
      id: safeStr(w.id, 128),
      title: safeStr(w.title, 160),
      goal: safeStr(w.goal, 500),
      category: safeStr(w.category, 80) || 'General',
      steps: (Array.isArray(w.steps) ? w.steps : []).slice(0, 20).map((s, idx) => ({
        id: safeStr(s.id, 64) || `s${idx + 1}`,
        title: safeStr(s.title, 240),
        done: Boolean(s.done),
        ...(s.note ? { note: safeStr(s.note, 1000) } : {}),
      })),
    })),
    trades: input.trades.slice(0, 250).map((t) => ({
      id: safeStr(t.id, 128),
      symbol: safeStr(t.symbol, 20).toUpperCase(),
      direction: t.direction === 'Short' ? 'Short' : 'Long',
      entryPrice: safeNum(t.entryPrice, 0),
      exitPrice: safeNum(t.exitPrice, 0),
      quantity: safeNum(t.quantity, 0),
      pnl: safeNum(t.pnl, 0),
      setup: safeStr(t.setup, 120),
      notes: safeStr(t.notes, 2000),
      tradeDate: safeStr(t.tradeDate, 32),
    })),
    projects: input.projects.slice(0, 100).map((p) => ({
      id: safeStr(p.id, 128),
      kind: VALID_ARTIFACT_KINDS.has(p.kind) ? p.kind : 'brand-project',
      title: safeStr(p.title, 200),
      summary: safeStr(p.summary, 1000),
      content: safeStr(p.content, 30000),
      createdAtLabel: safeStr(p.createdAtLabel, 40) || 'Restored',
    })),
  };
}

export function parseBackupJson(rawJson: string): {
  ok: true;
  payload: BrivsBackupPayload;
  summary: BackupSummary;
} | {
  ok: false;
  error: string;
} {
  if (!rawJson || rawJson.length > 8_000_000) {
    return { ok: false, error: 'Backup file is empty or exceeds the 8 MB safety limit.' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return { ok: false, error: 'File is not valid JSON.' };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, error: 'Backup format is invalid.' };
  }

  const obj = parsed as Record<string, unknown>;
  if (obj.format !== 'brivs-ai-backup' || obj.version !== 1) {
    return { ok: false, error: 'Unrecognized backup file. Please choose a BRIVS AI backup (.json).' };
  }

  const rawConvs = Array.isArray(obj.conversations) ? obj.conversations : [];
  const rawWorkflows = Array.isArray(obj.workflows) ? obj.workflows : [];
  const rawTrades = Array.isArray(obj.trades) ? obj.trades : [];
  const rawProjects = Array.isArray(obj.projects) ? obj.projects : [];

  const conversations: ConversationThread[] = rawConvs
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .slice(0, 100)
    .map((c, idx) => {
      const msgs: ChatTurn[] = (Array.isArray(c.messages) ? c.messages : [])
        .filter((m): m is Record<string, unknown> => Boolean(m && typeof m === 'object'))
        .slice(0, 120)
        .map((m, mIdx): ChatTurn => ({
          id: safeStr(m.id, 128) || `msg_restored_${idx}_${mIdx}`,
          role: m.role === 'assistant' ? 'assistant' : 'user',
          content: safeStr(m.content, 25000),
          createdAtLabel: safeStr(m.createdAtLabel, 40) || 'Restored',
        }))
        .filter((m) => m.content.length > 0);
      return {
        id: safeStr(c.id, 128) || `conv_restored_${idx}`,
        title: safeStr(c.title, 160) || 'Restored Chat',
        mode: VALID_CONV_MODES.has(c.mode as ConversationThread['mode'])
          ? (c.mode as ConversationThread['mode'])
          : 'chat',
        preview: safeStr(c.preview, 300),
        messageCount: msgs.length,
        messages: msgs,
      };
    })
    .filter((c) => c.messages.length > 0);

  const workflows: WorkflowItem[] = rawWorkflows
    .filter((w): w is Record<string, unknown> => Boolean(w && typeof w === 'object'))
    .slice(0, 100)
    .map((w, idx) => ({
      id: safeStr(w.id, 128) || `wf_restored_${idx}`,
      title: safeStr(w.title, 160),
      goal: safeStr(w.goal, 500),
      category: safeStr(w.category, 80) || 'General',
      steps: (Array.isArray(w.steps) ? w.steps : [])
        .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === 'object'))
        .slice(0, 20)
        .map((s, sIdx) => ({
          id: safeStr(s.id, 64) || `s${sIdx + 1}`,
          title: safeStr(s.title, 240),
          done: Boolean(s.done),
          ...(typeof s.note === 'string' && s.note.trim() ? { note: safeStr(s.note, 1000) } : {}),
        }))
        .filter((s) => s.title.length > 0),
    }))
    .filter((w) => w.title.length > 0);

  const trades: PaperTradeRecord[] = rawTrades
    .filter((t): t is Record<string, unknown> => Boolean(t && typeof t === 'object'))
    .slice(0, 250)
    .map((t, idx): PaperTradeRecord => ({
      id: safeStr(t.id, 128) || `trade_restored_${idx}`,
      symbol: safeStr(t.symbol, 20).toUpperCase(),
      direction: t.direction === 'Short' ? 'Short' : 'Long',
      entryPrice: safeNum(t.entryPrice, 0),
      exitPrice: safeNum(t.exitPrice, 0),
      quantity: safeNum(t.quantity, 0),
      pnl: safeNum(t.pnl, 0),
      setup: safeStr(t.setup, 120),
      notes: safeStr(t.notes, 2000),
      tradeDate: safeStr(t.tradeDate, 32),
    }))
    .filter((t) => t.symbol.length > 0);

  const projects: SavedArtifactItem[] = rawProjects
    .filter((p): p is Record<string, unknown> => Boolean(p && typeof p === 'object'))
    .slice(0, 100)
    .map((p, idx) => ({
      id: safeStr(p.id, 128) || `proj_restored_${idx}`,
      kind: VALID_ARTIFACT_KINDS.has(p.kind as SavedArtifactItem['kind'])
        ? (p.kind as SavedArtifactItem['kind'])
        : 'brand-project',
      title: safeStr(p.title, 200),
      summary: safeStr(p.summary, 1000),
      content: safeStr(p.content, 30000),
      createdAtLabel: safeStr(p.createdAtLabel, 40) || 'Restored',
    }))
    .filter((p) => p.title.length > 0);

  const rawProfile = obj.personalProfile && typeof obj.personalProfile === 'object'
    ? (obj.personalProfile as Record<string, unknown>)
    : {};

  const rawExtras =
    obj.localExtras && typeof obj.localExtras === 'object' && !Array.isArray(obj.localExtras)
      ? (obj.localExtras as Record<string, unknown>)
      : null;
  const localExtras: Record<string, string> | undefined = rawExtras
    ? Object.fromEntries(
        Object.entries(rawExtras)
          .filter((entry): entry is [string, string] => {
            const [k, v] = entry;
            return k.startsWith('brivs_') && typeof v === 'string' && v.length < 500_000;
          })
          .slice(0, 12)
      )
    : undefined;

  const payload: BrivsBackupPayload = {
    format: 'brivs-ai-backup',
    version: 1,
    exportedAt: safeStr(obj.exportedAt, 64) || new Date().toISOString(),
    theme: obj.theme === 'oled' ? 'oled' : obj.theme === 'dark' ? 'dark' : 'light',
    personalProfile: {
      replyStyle: VALID_STYLES.includes(rawProfile.replyStyle as ReplyStyleOption)
        ? (rawProfile.replyStyle as ReplyStyleOption)
        : 'balanced',
      focusContext: safeStr(rawProfile.focusContext, 400),
    },
    conversations,
    workflows,
    trades,
    projects,
    ...(localExtras ? { localExtras } : {}),
  };

  return {
    ok: true,
    payload,
    summary: {
      conversations: conversations.length,
      messages: conversations.reduce((acc, c) => acc + c.messages.length, 0),
      workflows: workflows.length,
      trades: trades.length,
      projects: projects.length,
    },
  };
}

export function mergeById<T extends { id: string }>(primary: T[], secondary: T[]): T[] {
  const seen = new Set(primary.map((item) => item.id));
  const extras = secondary.filter((item) => item.id && !seen.has(item.id));
  return [...primary, ...extras];
}

export function isDemoTradeId(id: string): boolean {
  return id === 'demo-trade-1' || id === 'demo-trade-2';
}
