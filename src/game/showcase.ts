/**
 * Attract-mode camera director: cuts between cinematic shots of whatever the fighters are doing,
 * like an arcade cabinet's demo loop. Presentation only: it reads fighter positions and returns a
 * camera position + target; it never touches the sim, and Math.random is fine here.
 *
 * Reuse: anything with fighters (demo mode now; title screen, character select, replays later).
 */

export interface Vec { x: number; y: number; z: number }
export interface ShotInput {
  fighters: readonly { pos: Vec; facing: number; dead: boolean }[];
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
  private cut = true;        // snap (hard cut) on the next update instead of easing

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
    if (s.killCam && victim >= 0 && !(this.shot.kind === 'close' && this.shot.who === victim)) {
      this.shot = { ...this.next('close'), who: victim, len: 99 }; this.cut = true;
    } else if (s.winner !== null && this.shot.kind !== 'orbit' && !s.killCam) {
      this.shot = { ...this.next('orbit'), who: s.winner, len: 99 }; this.cut = true;
    } else if (this.shot.t > this.shot.len && !s.killCam && s.winner === null) {
      this.shot = this.next(); this.cut = true;
    }
    const sh = this.shot;
    sh.t += dt;

    const xs = fs.map((f) => f.pos.x);
    const mid = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: 0, z: fs.reduce((a, f) => a + f.pos.z, 0) / fs.length };
    const gap = Math.max(...xs) - Math.min(...xs);
    const who = fs[sh.who] ?? fs[0]!;
    const focus = s.winner !== null ? (fs[s.winner] ?? who).pos : sh.kind === 'close' || sh.kind === 'low' || sh.kind === 'over' ? who.pos : mid;
    let p: Vec, t: Vec;
    switch (sh.kind) {
      case 'orbit': {          // slow circle around the action (or the winner)
        const a = sh.start + sh.dir * sh.t * 0.28;
        const r = s.winner !== null ? 2.6 : Math.max(3.6, gap * 0.8 + 2.6);
        p = { x: focus.x + Math.sin(a) * r, y: 1.55 + 0.25 * Math.sin(sh.t * 0.4), z: focus.z - Math.cos(a) * r };
        t = { x: focus.x, y: s.winner !== null ? 1.2 : 1.0, z: focus.z };
        break;
      }
      case 'side':             // the gameplay framing, drifting sideways
        p = { x: mid.x + sh.dir * (sh.t * 0.15 - 0.4), y: 1.35, z: -Math.max(4, gap * 0.85 + 3) };
        t = { x: mid.x, y: 1.0, z: 0 };
        break;
      case 'low': {            // hero angle: low and close behind one fighter, looking up past them
        const a = sh.start * 0.6 - who.facing * 0.5;
        p = { x: who.pos.x - who.facing * 1.4 + Math.sin(a) * 0.8, y: 0.45 + sh.t * 0.04, z: who.pos.z - 2.2 - sh.t * 0.08 };
        t = { x: mid.x, y: 1.3, z: mid.z };
        break;
      }
      case 'over': {           // over the shoulder of one fighter, toward the other
        const other = fs.find((_, i) => i !== sh.who) ?? who;
        p = { x: who.pos.x - who.facing * 1.6, y: 1.85, z: who.pos.z - 1.0 - sh.t * 0.05 };
        t = { x: other.pos.x, y: 1.15, z: other.pos.z };
        break;
      }
      default: {               // close: 3/4 portrait of one fighter's upper body, slow push-in
        const a = who.facing * (0.7 + sh.start * 0.3);
        const r = (s.killCam ? 2.4 : 1.9) - sh.t * 0.05;
        p = { x: focus.x + Math.sin(a) * r, y: 1.5, z: focus.z - Math.cos(a) * r };
        t = { x: focus.x, y: s.killCam ? 0.9 : 1.35, z: focus.z };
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
