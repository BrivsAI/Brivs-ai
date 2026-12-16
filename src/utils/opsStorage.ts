export type NoteCategory = 'Idea' | 'Meeting' | 'Brand' | 'Trading' | 'Client';
export type ClientStage = 'Lead' | 'Proposal' | 'Active' | 'Won';

export interface NoteItem {
  id: string;
  title: string;
  category: NoteCategory;
  pinned: boolean;
  content: string;
  updatedAtLabel: string;
}

export interface EmailDraftItem {
  id: string;
  recipientName: string;
  recipientEmail: string;
  recipientContext: string;
  goal: string;
  tone: string;
  subject: string;
  body: string;
  updatedAtLabel: string;
}

export interface ClientItem {
  id: string;
  name: string;
  company: string;
  email: string;
  stage: ClientStage;
  valueUsd: number;
  nextFollowUp: string;
  notes: string;
}

export interface OpsHubSnapshot {
  notes: NoteItem[];
  drafts: EmailDraftItem[];
  clients: ClientItem[];
}

export const OPS_STORAGE_KEY = 'brivs_ops_hub_v1';
export const OPS_SYNC_EVENT = 'brivs:ops-sync';

export const DEFAULT_HUB_DATA: OpsHubSnapshot = {
  notes: [
    {
      id: 'note-launch',
      title: 'Q4 Storefront & Membership Notes',
      category: 'Brand',
      pinned: true,
      content:
        'Focus on simple onboarding for everyday friends and first-time AI users.\n\nKey highlights:\n- Showcase Image Studio PNG/SVG exports alongside Ask Anything.\n- Invite 5 creators to test Email Studio & Notes workflows.\n- Keep checkout and access code redemption smooth.',
      updatedAtLabel: 'Starter note',
    },
    {
      id: 'note-trading-rules',
      title: 'Pre-Session Trading Checklist',
      category: 'Trading',
      pinned: false,
      content:
        '1. Check higher-timeframe trend (20/50 SMA) before looking at 15m entries.\n2. Always define invalidation first and cap risk at 1% in Position & Risk.\n3. Never enter right before major macro releases without sizing down.',
      updatedAtLabel: 'Starter note',
    },
  ],
  drafts: [
    {
      id: 'draft-welcome',
      recipientName: 'Alex Rivera',
      recipientEmail: 'alex@example.com',
      recipientContext: 'Apparel store founder testing AI product descriptions and branding',
      goal: 'Follow up after sharing the BRIVS AI workspace demo and offer to build their first launch checklist',
      tone: 'Warm & Direct',
      subject: 'Quick follow-up + your brand launch checklist',
      body: 'Hi Alex,\n\nGreat connecting earlier. I put together a clean brand launch outline and a few starter visuals inside BRIVS AI so you can review everything in one spot.\n\nLet me know if you want to walk through the first 3 pieces together this week.\n\nBest,\nBrivs',
      updatedAtLabel: 'Starter draft',
    },
  ],
  clients: [
    {
      id: 'client-1',
      name: 'Alex Rivera',
      company: 'Northside Essentials',
      email: 'alex@example.com',
      stage: 'Proposal',
      valueUsd: 1200,
      nextFollowUp: '2026-12-18',
      notes: 'Interested in custom brand graphics and launch email sequence.',
    },
    {
      id: 'client-2',
      name: 'Jordan Lee',
      company: 'Apex Swing Group',
      email: 'jordan@example.com',
      stage: 'Active',
      valueUsd: 590,
      nextFollowUp: '2026-12-20',
      notes: 'Testing backtesting tools and weekly journal reviews.',
    },
  ],
};

export function loadOpsSnapshot(): OpsHubSnapshot {
  try {
    const raw = localStorage.getItem(OPS_STORAGE_KEY);
    if (!raw) return DEFAULT_HUB_DATA;
    const parsed = JSON.parse(raw) as Partial<OpsHubSnapshot>;
    return {
      notes: Array.isArray(parsed.notes) && parsed.notes.length > 0 ? parsed.notes : DEFAULT_HUB_DATA.notes,
      drafts: Array.isArray(parsed.drafts) ? parsed.drafts : DEFAULT_HUB_DATA.drafts,
      clients: Array.isArray(parsed.clients) ? parsed.clients : DEFAULT_HUB_DATA.clients,
    };
  } catch {
    return DEFAULT_HUB_DATA;
  }
}

export function prependQuickNote(input: {
  title?: string;
  content: string;
  category: NoteCategory;
}): NoteItem | null {
  const cleanContent = input.content.trim();
  if (!cleanContent) return null;

  const snapshot = loadOpsSnapshot();
  const autoTitle =
    input.title?.trim() ||
    cleanContent.split('\n')[0].slice(0, 48).trim() ||
    'Quick Note';

  const newNote: NoteItem = {
    id: `note_${Date.now()}`,
    title: autoTitle,
    category: input.category,
    pinned: false,
    content: cleanContent,
    updatedAtLabel: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
  };

  const nextSnapshot: OpsHubSnapshot = {
    ...snapshot,
    notes: [newNote, ...snapshot.notes],
  };

  try {
    localStorage.setItem(OPS_STORAGE_KEY, JSON.stringify(nextSnapshot));
    window.dispatchEvent(new CustomEvent(OPS_SYNC_EVENT, { detail: { noteId: newNote.id } }));
  } catch {
    // Ignore storage quota limits
  }

  return newNote;
}
