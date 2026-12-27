export type LoginAttemptOutcome = 'success' | 'failed' | 'blocked' | 'cancelled' | 'unauthorized_admin';

export interface LoginAttemptRecord {
  id: string;
  at: string;
  email: string;
  method: 'google' | 'admin_gate' | 'session';
  outcome: LoginAttemptOutcome;
  reason?: string;
  ip?: string;
  deviceSummary: string;
}

export interface TeamAdminEntry {
  email: string;
  addedAt: string;
  addedBy: string;
  role: 'owner' | 'team_admin';
}

export const OWNER_ADMIN_EMAIL = 'azelaicacid14@gmail.com';
const MAX_ATTEMPTS = 250;

export function normalizeEmail(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().toLowerCase().slice(0, 200);
}

export function isValidEmail(email: string): boolean {
  return /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(email.trim());
}

export function summarizeUserAgent(ua?: string): string {
  const s = (ua || '').slice(0, 300);
  if (!s) return 'Unknown device';
  const os = /iPhone|iPad/i.test(s)
    ? 'iOS'
    : /Android/i.test(s)
    ? 'Android'
    : /Mac OS X|Macintosh/i.test(s)
    ? 'macOS'
    : /Windows/i.test(s)
    ? 'Windows'
    : /Linux/i.test(s)
    ? 'Linux'
    : 'Web';
  const browser = /Edg\//i.test(s)
    ? 'Edge'
    : /Chrome\//i.test(s)
    ? 'Chrome'
    : /Safari\//i.test(s)
    ? 'Safari'
    : /Firefox\//i.test(s)
    ? 'Firefox'
    : 'Browser';
  return `${browser} · ${os}`;
}

export function parseEnvTeamAdmins(raw = process.env.ADMIN_TEAM_EMAILS || ''): string[] {
  return raw
    .split(',')
    .map((e) => normalizeEmail(e))
    .filter((e) => e && isValidEmail(e) && e !== OWNER_ADMIN_EMAIL);
}

export class SecurityLogStore {
  private readonly attempts: LoginAttemptRecord[] = [];
  private readonly teamAdmins = new Map<string, TeamAdminEntry>();
  private seq = 1;

  constructor(ownerEmail = OWNER_ADMIN_EMAIL, extraEmails: string[] = []) {
    const ownerNorm = normalizeEmail(ownerEmail);
    this.teamAdmins.set(ownerNorm, {
      email: ownerNorm,
      addedAt: new Date().toISOString(),
      addedBy: 'system',
      role: 'owner',
    });
    for (const email of extraEmails) {
      const norm = normalizeEmail(email);
      if (norm && isValidEmail(norm) && !this.teamAdmins.has(norm)) {
        this.teamAdmins.set(norm, {
          email: norm,
          addedAt: new Date().toISOString(),
          addedBy: 'env',
          role: 'team_admin',
        });
      }
    }
  }

  isAuthorizedAdmin(email?: string | null): boolean {
    const norm = normalizeEmail(email);
    if (!norm) return false;
    return this.teamAdmins.has(norm);
  }

  isOwnerAdmin(email?: string | null): boolean {
    const norm = normalizeEmail(email);
    if (!norm) return false;
    return this.teamAdmins.get(norm)?.role === 'owner';
  }

  listTeamAdmins(): TeamAdminEntry[] {
    return Array.from(this.teamAdmins.values()).sort((a, b) => {
      if (a.role !== b.role) return a.role === 'owner' ? -1 : 1;
      return a.email.localeCompare(b.email);
    });
  }

  addTeamAdmin(email: string, addedBy: string): { ok: true; entry: TeamAdminEntry } | { ok: false; error: string } {
    const norm = normalizeEmail(email);
    if (!isValidEmail(norm)) {
      return { ok: false, error: 'Please enter a valid team email address.' };
    }
    const existing = this.teamAdmins.get(norm);
    if (existing) {
      return { ok: false, error: 'That email already has team admin access.' };
    }
    if (this.teamAdmins.size >= 25) {
      return { ok: false, error: 'Maximum of 25 team admin accounts reached.' };
    }
    const entry: TeamAdminEntry = {
      email: norm,
      addedAt: new Date().toISOString(),
      addedBy: normalizeEmail(addedBy) || OWNER_ADMIN_EMAIL,
      role: 'team_admin',
    };
    this.teamAdmins.set(norm, entry);
    return { ok: true, entry };
  }

  removeTeamAdmin(email: string): { ok: true } | { ok: false; error: string } {
    const norm = normalizeEmail(email);
    const existing = this.teamAdmins.get(norm);
    if (!existing) {
      return { ok: false, error: 'Team admin email not found.' };
    }
    if (existing.role === 'owner') {
      return { ok: false, error: 'The owner account cannot be removed.' };
    }
    this.teamAdmins.delete(norm);
    return { ok: true };
  }

  syncExternalTeamAdmins(emails: string[], addedBy = 'firestore'): void {
    // Keep owner and env-seeded admins; merge valid entries
    for (const raw of emails) {
      const norm = normalizeEmail(raw);
      if (norm && isValidEmail(norm) && !this.teamAdmins.has(norm) && this.teamAdmins.size < 25) {
        this.teamAdmins.set(norm, {
          email: norm,
          addedAt: new Date().toISOString(),
          addedBy,
          role: 'team_admin',
        });
      }
    }
  }

  recordAttempt(params: {
    email?: string;
    method?: LoginAttemptRecord['method'];
    outcome: LoginAttemptOutcome;
    reason?: string;
    ip?: string;
    userAgent?: string;
    at?: string;
  }): LoginAttemptRecord {
    const email = normalizeEmail(params.email) || 'anonymous';
    const record: LoginAttemptRecord = {
      id: `la-${Date.now().toString(36)}-${this.seq++}`,
      at: params.at || new Date().toISOString(),
      email,
      method: params.method || 'google',
      outcome: params.outcome,
      reason: params.reason ? String(params.reason).trim().slice(0, 160) : undefined,
      ip: params.ip ? String(params.ip).slice(0, 64) : undefined,
      deviceSummary: summarizeUserAgent(params.userAgent),
    };
    this.attempts.unshift(record);
    if (this.attempts.length > MAX_ATTEMPTS) {
      this.attempts.length = MAX_ATTEMPTS;
    }
    return record;
  }

  listAttempts(limit = 100): LoginAttemptRecord[] {
    return this.attempts.slice(0, Math.max(1, Math.min(MAX_ATTEMPTS, limit)));
  }

  clearNonSuccess(): number {
    const before = this.attempts.length;
    const kept = this.attempts.filter((a) => a.outcome === 'success');
    this.attempts.length = 0;
    this.attempts.push(...kept);
    return before - kept.length;
  }

  getSummary() {
    let successCount = 0;
    let failedCount = 0;
    let blockedCount = 0;
    let unauthorizedCount = 0;
    for (const a of this.attempts) {
      if (a.outcome === 'success') successCount += 1;
      else if (a.outcome === 'failed' || a.outcome === 'cancelled') failedCount += 1;
      else if (a.outcome === 'blocked') blockedCount += 1;
      else if (a.outcome === 'unauthorized_admin') unauthorizedCount += 1;
    }
    return {
      total: this.attempts.length,
      successCount,
      failedCount,
      blockedCount,
      unauthorizedCount,
    };
  }
}
