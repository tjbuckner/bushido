import type { Match } from './match';

/**
 * Logs of games humans play, for reference afterwards ("I hit him a ton before he died": now we
 * can look). Each match keeps every round's summary plus a timeline of hits, clashes, catches and
 * the like. Saved to localStorage (last 30 matches; Extras > Download game logs) and, on the dev
 * server, written to logs/play/<id>.json (see the playLog plugin in vite.config.ts).
 */

export interface PlayEvent { tick: number; round: number; type: string; by?: number; on?: number; zone?: string; clean?: boolean; fatal?: boolean; note?: string }
export interface PlayLog {
  id: string; date: string; mode: string; structure: string; stage: string;
  players: string[]; rules: unknown; rounds: unknown[]; events: PlayEvent[]; score: number[];
}

const KEY = 'chanbara.playlogs';
let cur: PlayLog | null = null;
let curMatch: Match | null = null;
let savedRounds = 0;

export function startLog(m: Match, mode: string, stage: string): void {
  curMatch = m; savedRounds = 0;
  const id = new Date().toISOString().replace(/[:.]/g, '-');
  cur = { id, date: new Date().toISOString(), mode, structure: m.structure, stage, players: m.sides.map((s) => `${s.name} (${s.look.name})`),
    rules: { ...m.world.rules }, rounds: [], events: [], score: m.sides.map(() => 0) };
}

/** Call after each fresh (not re-simulated) tick of a logged match. */
export function logTick(m: Match): void {
  if (!cur || m !== curMatch) return;
  for (const e of m.world.events) {
    const base = { tick: m.world.tick, round: m.round };
    if (e.type === 'hit') cur.events.push({ ...base, type: e.blunt ? 'punch' : 'hit', by: e.attacker, on: e.defender, zone: e.zone, clean: e.clean, fatal: e.fatal });
    else if (e.type === 'clash') cur.events.push({ ...base, type: e.block ? 'block' : e.perfect ? 'perfect' : 'clash', by: e.by, note: `${e.a} vs ${e.b}` });
    else if (e.type === 'catch') cur.events.push({ ...base, type: e.critical ? 'riposte' : 'deflect', by: e.catcher, on: e.attacker });
    else if (e.type === 'evade') cur.events.push({ ...base, type: 'perfect-dodge', by: e.defender, on: e.attacker });
    else if (e.type === 'shove') cur.events.push({ ...base, type: 'shove', by: e.shover, on: e.target });
    else if (e.type === 'disarm') cur.events.push({ ...base, type: 'disarm', on: e.fighter });
    else if (e.type === 'pickup') cur.events.push({ ...base, type: 'pickup', by: e.fighter });
    else if (e.type === 'throw') cur.events.push({ ...base, type: 'throw', by: e.fighter, note: e.kind });
    else if (e.type === 'deflect') cur.events.push({ ...base, type: e.caught ? 'throw-caught' : 'throw-deflected', by: e.by, on: e.owner, note: e.kind });
    else if (e.type === 'kick') cur.events.push({ ...base, type: e.caught ? 'kick-caught' : 'kick', by: e.kicker, on: e.target });
    else if (e.type === 'hazard') cur.events.push({ ...base, type: `hazard-${e.kind}`, note: e.hit.length ? `hit ${e.hit.join(',')}` : 'missed' });
    else if (e.type === 'ringout') cur.events.push({ ...base, type: 'ringout', on: e.fighter, fatal: true });
  }
  if (m.log.length > savedRounds) {
    savedRounds = m.log.length;
    cur.rounds = m.log.map((r) => ({ ...r }));
    cur.score = m.sides.map((s) => s.wins);
    save(cur);
  }
}

/** A presentation note (e.g. kill replay decisions) in the current match's timeline. */
export function logNote(m: Match, type: string, note: string): void {
  if (!cur || m !== curMatch) return;
  cur.events.push({ tick: m.world.tick, round: m.round, type, note });
}

function save(log: PlayLog): void {
  try {
    const all = (JSON.parse(localStorage.getItem(KEY) ?? '[]') as PlayLog[]).filter((l) => l.id !== log.id);
    all.push(log);
    localStorage.setItem(KEY, JSON.stringify(all.slice(-30)));
  } catch { /* storage full or private mode */ }
  if (import.meta.env.DEV) void fetch('/__playlog', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(log) }).catch(() => {});
}

/** Download every saved log as one JSON file. */
export function downloadLogs(): void {
  const blob = new Blob([localStorage.getItem(KEY) ?? '[]'], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `chanbara-games-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
