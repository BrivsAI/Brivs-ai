export interface HudTradeRead {
  bias: string;
  convictionPct: number;
  setupGrade: string;
  entryZone: string;
  invalidation: string;
  targets: string;
  ifThenPlan: string;
  trapWarning: string;
}

export interface LiveHudSnapshot {
  updatedAt: number;
  capturedAtLabel: string;
  focusMode: 'assist' | 'trading' | 'tasks';
  goal: string;
  summary: string;
  observations: string[];
  nextActions: string[];
  checkedActions: Record<number, boolean>;
  tradeRead?: HudTradeRead;
  previewUrl?: string | null;
}

export const HUD_CHANNEL_NAME = 'brivs_hud_channel_v1';
export const HUD_STORAGE_KEY = 'brivs_live_hud_state_v1';

function createChannel(): BroadcastChannel | null {
  try {
    if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
      return new BroadcastChannel(HUD_CHANNEL_NAME);
    }
  } catch {
    // BroadcastChannel may be blocked in restricted contexts; localStorage handles fallback.
  }
  return null;
}

export function loadHudState(): LiveHudSnapshot | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(HUD_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LiveHudSnapshot;
    if (!parsed || typeof parsed.summary !== 'string') return null;
    return parsed;
  } catch {
    return null;
  }
}

export function publishHudState(snapshot: LiveHudSnapshot): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      // Avoid blowing localStorage quota with multi-megabyte data URLs.
      const safePreview =
        snapshot.previewUrl && snapshot.previewUrl.length < 900_000 ? snapshot.previewUrl : null;
      const toStore: LiveHudSnapshot = { ...snapshot, previewUrl: safePreview };
      window.localStorage.setItem(HUD_STORAGE_KEY, JSON.stringify(toStore));
    }
  } catch {
    try {
      const stripped: LiveHudSnapshot = { ...snapshot, previewUrl: null };
      window.localStorage.setItem(HUD_STORAGE_KEY, JSON.stringify(stripped));
    } catch {
      // Ignore storage quota errors cleanly.
    }
  }

  const ch = createChannel();
  if (ch) {
    try {
      ch.postMessage({ type: 'hud_update', payload: snapshot });
    } catch {
      // Ignore post errors cleanly.
    } finally {
      ch.close();
    }
  }
}

export function subscribeHudState(
  onUpdate: (snapshot: LiveHudSnapshot) => void
): () => void {
  const ch = createChannel();
  const handleMessage = (event: MessageEvent) => {
    const data = event.data as { type?: string; payload?: LiveHudSnapshot } | null;
    if (data?.type === 'hud_update' && data.payload) {
      onUpdate(data.payload);
    }
  };
  if (ch) {
    ch.addEventListener('message', handleMessage);
  }

  const handleStorage = (event: StorageEvent) => {
    if (event.key !== HUD_STORAGE_KEY || !event.newValue) return;
    try {
      const parsed = JSON.parse(event.newValue) as LiveHudSnapshot;
      if (parsed && typeof parsed.summary === 'string') {
        onUpdate(parsed);
      }
    } catch {
      // Ignore malformed storage payload.
    }
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', handleStorage);
  }

  return () => {
    if (ch) {
      ch.removeEventListener('message', handleMessage);
      ch.close();
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', handleStorage);
    }
  };
}

export function buildHudUrl(): string {
  if (typeof window === 'undefined') return '?hud=1';
  const url = new URL(window.location.href);
  url.searchParams.set('hud', '1');
  url.hash = '';
  return url.toString();
}
