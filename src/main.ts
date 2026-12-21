import { InputManager, P1_KEYS, P2_KEYS } from './input/input';
import type { Fighter } from './sim/fighter';
import { TICK_RATE } from './sim/fighter';
import { KATANA } from './sim/data/katana';
import type { Intent } from './sim/types';
import { createDuel, stepWorld } from './sim/world';

const world = createDuel(KATANA, KATANA);
const input = new InputManager();

const STEP_MS = 1000 / TICK_RATE;
let acc = 0;
let last = performance.now();
let lastIntents: Intent[] | null = null;

// Temporary text readout so the deployed page is useful for checking input on each device.
// Replaced by the Babylon renderer, which receives the world plus alpha (0..1) for
// interpolating between the last two sim states.
const hud = document.getElementById('hud')!;
function describe(f: Fighter, i: Intent | undefined): string {
  const s = f.state;
  const state = s.t === 'attack' ? `attack ${s.move.id} f${Math.floor(s.frame)}`
    : s.t === 'stagger' ? `stagger ${s.frame}/${s.duration}` : s.t;
  const wounds = Object.entries(f.wounds).filter(([, v]) => v > 0).map(([z, v]) => `${z}:${v}`).join(' ') || 'none';
  const held = i ? Object.entries(i).filter(([, v]) => v === true).map(([k]) => k).join(' ') : '';
  return `P${f.id + 1}  pos (${f.pos.x.toFixed(2)}, ${f.pos.y.toFixed(2)}, ${f.pos.z.toFixed(2)})  stance ${f.stance}${f.crouching ? ' crouch' : ''}\n` +
    `    state ${state}\n    wounds ${wounds}${f.disarmed ? '  DISARMED' : ''}\n` +
    `    input move (${i?.moveX.toFixed(2)}, ${i?.moveY.toFixed(2)}) ${held}\n`;
}
function render(w: typeof world, _alpha: number): void {
  const pads = [...navigator.getGamepads()].filter((p): p is Gamepad => p !== null)
    .map((p) => `  [${p.index}] ${p.id} (${p.mapping || 'non-standard'})`).join('\n') || '  none (press a button on the pad)';
  hud.textContent =
    `BUSHIDO  sim test build  tick ${w.tick}\n\n` +
    `P1 keys: A/D move, W/S stance, J normal, K reverse, Space jump, L dodge\n` +
    `P2 keys: arrows move/stance, comma normal, period reverse, / jump, RShift dodge\n` +
    `Pad: stick/d-pad move+stance, Square/X normal, Triangle/Y reverse, Cross/A jump, Circle/B or R1 dodge\n\n` +
    w.fighters.map((f, i) => describe(f, lastIntents?.[i])).join('\n') +
    `\ngamepads:\n${pads}\n`;
}

function frame(now: number): void {
  acc += Math.min(now - last, 250); // clamp so a background tab doesn't spiral
  last = now;
  while (acc >= STEP_MS) {
    // Pad 0 -> P1, pad 1 -> P2. Keyboard works for both until pads are connected.
    lastIntents = [input.read(P1_KEYS, 0), input.read(P2_KEYS, 1)];
    stepWorld(world, lastIntents);
    input.endTick();
    acc -= STEP_MS;
  }
  render(world, acc / STEP_MS);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
