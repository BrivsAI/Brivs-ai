export const TEAM_MAX_SEATS = 5;
export const TEAM_ANNUAL_PRICE_USD = 250;

export interface TeamSeatMember {
  email: string;
  name: string;
  role: 'Owner' | 'Analyst' | 'Trader';
  addedAt: string;
}

export interface TeamPlaybookSetup {
  id: string;
  symbol: string;
  bias: 'Bullish' | 'Bearish' | 'Neutral';
  timeframe: string;
  entryZone: string;
  target: string;
  invalidation: string;
  note: string;
  author: string;
  updatedAt: string;
}

export interface TeamWorkspaceData {
  teamName: string;
  seats: TeamSeatMember[];
  setups: TeamPlaybookSetup[];
}

export function createDefaultTeamData(ownerEmail?: string | null, ownerName?: string | null): TeamWorkspaceData {
  const email = (ownerEmail || 'team-owner@brivsai.com').trim().toLowerCase();
  const name = (ownerName || 'Desk Lead').trim() || 'Desk Lead';
  return {
    teamName: 'BRIVS Trading Desk',
    seats: [
      {
        email,
        name,
        role: 'Owner',
        addedAt: new Date().toISOString().slice(0, 10),
      },
    ],
    setups: [
      {
        id: 'setup-spy-opening',
        symbol: 'SPY',
        bias: 'Bullish',
        timeframe: '1D',
        entryZone: 'Hold above PDH / VWAP reclaim',
        target: '+1.0% prior swing high',
        invalidation: 'Clean close below PDC',
        note: 'Wait for first 15m candle confirmation before sizing in. Skip chop if VIX spikes above 20.',
        author: name,
        updatedAt: new Date().toISOString().slice(0, 10),
      },
      {
        id: 'setup-nvda-pullback',
        symbol: 'NVDA',
        bias: 'Neutral',
        timeframe: '4H',
        entryZone: 'Wait for EMA20 test & bounce',
        target: 'Range high liquidity sweep',
        invalidation: 'Break below weekly demand low',
        note: 'Check semiconductor peer momentum (AMD/SMH) before opening risk.',
        author: name,
        updatedAt: new Date().toISOString().slice(0, 10),
      },
    ],
  };
}

export function addTeamSeat(
  current: TeamSeatMember[],
  email: string,
  name: string,
  role: 'Analyst' | 'Trader'
): { ok: true; seats: TeamSeatMember[] } | { ok: false; error: string } {
  const cleanEmail = email.trim().toLowerCase();
  if (!/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(cleanEmail)) {
    return { ok: false, error: 'Enter a valid teammate email address.' };
  }
  if (current.length >= TEAM_MAX_SEATS) {
    return { ok: false, error: `Team Annual includes up to ${TEAM_MAX_SEATS} seats. Remove a seat first.` };
  }
  if (current.some((s) => s.email.toLowerCase() === cleanEmail)) {
    return { ok: false, error: 'That teammate is already on your team roster.' };
  }
  const cleanName = name.trim().slice(0, 60) || cleanEmail.split('@')[0];
  return {
    ok: true,
    seats: [
      ...current,
      {
        email: cleanEmail,
        name: cleanName,
        role,
        addedAt: new Date().toISOString().slice(0, 10),
      },
    ],
  };
}

export function removeTeamSeat(current: TeamSeatMember[], email: string): TeamSeatMember[] {
  const target = email.trim().toLowerCase();
  return current.filter((s) => s.role === 'Owner' || s.email.toLowerCase() !== target);
}

export function buildTeamBriefingMarkdown(data: TeamWorkspaceData, dateLabel = new Date().toISOString().slice(0, 10)): string {
  const lines: string[] = [
    `# ${data.teamName} — Daily Desk Briefing`,
    `Date: ${dateLabel} · Active Seats: ${data.seats.length}/${TEAM_MAX_SEATS}`,
    '',
    '## Shared Playbook Setups',
  ];
  if (data.setups.length === 0) {
    lines.push('_No active setups queued yet._');
  } else {
    for (const s of data.setups) {
      lines.push(
        `### ${s.symbol} (${s.bias} · ${s.timeframe})`,
        `- Entry Zone: ${s.entryZone || '—'}`,
        `- Target: ${s.target || '—'}`,
        `- Invalidation: ${s.invalidation || '—'}`,
        `- Notes: ${s.note || '—'} _(by ${s.author})_`,
        ''
      );
    }
  }
  lines.push('---', '_Generated inside BRIVS AI Team Annual ($250/yr) — educational desk prep, not financial advice._');
  return lines.join('\n');
}
