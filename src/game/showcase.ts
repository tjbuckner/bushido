/**
 * Attract-mode camera director: cuts between cinematic shots of whatever the fighters are doing,
 * like an arcade cabinet's demo loop. Presentation only: it reads fighter positions and returns a
 * camera position + target; it never touches the sim, and Math.random is fine here.
 *
 * Reuse: anything with fighters (demo mode now; title screen, character select, replays later).
 */

export interface Vec { x: number; y: number; z: number }
export interface ShotInput {
  fighters: readonly { pos: Vec; facing: number; dead: boolean; body?: Vec }[];
  killCam: boolean;          // slow-motion moment after a kill
  winner: number | null;     // fighter index doing a victory pose
}

type ShotKind = 'orbit' | 'side' | 'low' | 'close' | 'over';
interface Shot { kind: ShotKind; t: number; len: number; who: number; dir: 1 | -1; start: number }

const ORDER: ShotKind[] = ['orbit', 'close', 'side', 'low', 'over', 'orbit', 'close', 'low'];

export class ShowcaseCamera {
  readonly pos: Vec = { x: 0, y: 1.6, z: -5 };
  readonly target: Vec = { x: 0, y: 1, z: 0 };
  private shot: Shot;
  private n = 0;
  private cut = true;
  private beat = 0;          // 0 fighting, 1 kill, 2 victory        // snap (hard cut) on the next update instead of easing

  constructor() { this.shot = this.next(); }

  private next(kind?: ShotKind): Shot {
    const k = kind ?? ORDER[this.n++ % ORDER.length]!;
    return {
      kind: k, t: 0, len: k === 'orbit' ? 7 : 4.5 + Math.random() * 2,
      who: Math.random() < 0.5 ? 0 : 1, dir: Math.random() < 0.5 ? 1 : -1, start: (Math.random() - 0.5) * 1.6,
    };
  }

  update(dt: number, s: ShotInput): void {
    const fs = s.fighters;
    if (!fs.length) return;
    // Story beats override the rotation: the kill and the victory pose get their own shots.
    const victim = fs.findIndex((f) => f.dead);
    const beat = s.killCam && victim >= 0 ? 1 : s.winner !== null ? 2 : 0;
    if (beat && beat !== this.beat) { this.shot = { ...this.next('close'), len: 99 }; this.cut = true; }
    else if (!beat && this.beat) { this.shot = this.next(); this.cut = true; }
    else if (this.shot.t > this.shot.len && !s.killCam && s.winner === null) {
      this.shot = this.next(); this.cut = true;
    }
    this.beat = beat;
    const sh = this.shot;
    sh.t += dt;

    const xs = fs.map((f) => f.pos.x);
    const mid = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: 0, z: fs.reduce((a, f) => a + f.pos.z, 0) / fs.length };
    const gap = Math.max(...xs) - Math.min(...xs);
    const who = fs[sh.who] ?? fs[0]!;
    let p: Vec, t: Vec;
    // Rules for every shot: stay on the audience side of the stage (z < 0, never "backstage"),
    // and outside the story beats keep both fighters in frame (distance grows with their gap).
    const fit = (min: number) => Math.max(min, gap * 0.95 + 1.8);
    const kind = s.killCam && victim >= 0 ? 'kill' : s.winner !== null ? 'victory' : sh.kind;
    switch (kind) {
      case 'kill': {           // the victim's body going over backwards: side-on, low, a step ahead of where it lands
        const v = fs[victim]!;
        const b = v.body ?? { x: v.pos.x - v.facing * 0.7, y: 0.6, z: v.pos.z };
        p = { x: b.x + v.facing * 0.7, y: 0.85 + sh.t * 0.05, z: b.z - 2.9 + sh.t * 0.08 };
        t = { x: b.x, y: Math.max(0.35, b.y * 0.8), z: b.z };
        break;
      }
      case 'victory': {        // the winner, three-quarter front, slow push-in
        const w = fs[s.winner!] ?? who;
        const r = 2.5 - Math.min(sh.t, 6) * 0.06;
        p = { x: w.pos.x + w.facing * r * 0.5, y: 1.3, z: w.pos.z - r * 0.87 };
        t = { x: w.pos.x + w.facing * 0.1, y: 1.15, z: w.pos.z };
        break;
      }
      case 'orbit': {          // slow circle around the action (or the winner)
        // Swings back and forth across the front (at most ~60 degrees off the side view), never behind.
        const a = Math.max(-1.05, Math.min(1.05, sh.start * 0.5 + sh.dir * Math.sin(sh.t * 0.22) * 1.0));
        const r = fit(3.6);
        p = { x: mid.x + Math.sin(a) * r, y: 1.55 + 0.25 * Math.sin(sh.t * 0.4), z: mid.z - Math.cos(a) * r };
        t = { x: mid.x, y: 1.0, z: mid.z };
        break;
      }
      case 'side':             // the gameplay framing, drifting sideways
        p = { x: mid.x + sh.dir * (sh.t * 0.15 - 0.4), y: 1.35, z: -Math.max(4, gap * 0.85 + 3) };
        t = { x: mid.x, y: 1.0, z: 0 };
        break;
      case 'low': {            // hero angle: low and close behind one fighter, looking up past them
        const a = sh.start * 0.6 - who.facing * 0.5;
        p = { x: who.pos.x - who.facing * 1.4 + Math.sin(a) * 0.8, y: 0.45 + sh.t * 0.04, z: Math.min(-1.2, who.pos.z - fit(2.2) - sh.t * 0.08) };
        t = { x: mid.x, y: 1.3, z: mid.z };
        break;
      }
      case 'over': {           // over the shoulder of one fighter, toward the other
        const other = fs.find((_, i) => i !== sh.who) ?? who;
        p = { x: who.pos.x - who.facing * 1.6, y: 1.85, z: who.pos.z - 1.0 - gap * 0.35 - sh.t * 0.05 };
        t = { x: other.pos.x, y: 1.15, z: other.pos.z };
        break;
      }
      default: {               // close: tight three-quarter two-shot from one fighter's side, slow push-in
        const a = who.facing * (0.55 + sh.start * 0.25);
        const r = fit(2.2) - sh.t * 0.05;
        const c = { x: mid.x * 0.7 + who.pos.x * 0.3, z: mid.z };
        p = { x: c.x + Math.sin(a) * r, y: 1.45, z: c.z - Math.cos(a) * r };
        t = { x: c.x, y: 1.25, z: c.z };
      }
    }
    const k = this.cut ? 1 : 1 - Math.exp(-dt * 3);
    this.cut = false;
    for (const ax of ['x', 'y', 'z'] as const) {
      this.pos[ax] += (p[ax] - this.pos[ax]) * k;
      this.target[ax] += (t[ax] - this.target[ax]) * k;
    }
  }
}
