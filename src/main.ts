import { InputManager, P1_KEYS, P2_KEYS } from './input/input';
import { TICK_RATE } from './sim/fighter';
import { KATANA } from './sim/data/katana';
import { createWorld, stepWorld } from './sim/world';

const world = createWorld(KATANA, KATANA);
const input = new InputManager();

const STEP_MS = 1000 / TICK_RATE;
let acc = 0;
let last = performance.now();

// Swap this for a Babylon/Three renderer. It receives the world plus alpha (0..1)
// for interpolating between the last two sim states.
function render(_w: typeof world, _alpha: number): void {}

function frame(now: number): void {
  acc += Math.min(now - last, 250); // clamp so a background tab doesn't spiral
  last = now;
  while (acc >= STEP_MS) {
    // Pad 0 -> P1, pad 1 -> P2. Keyboard works for both until pads are connected.
    stepWorld(world, input.read(P1_KEYS, 0), input.read(P2_KEYS, 1));
    acc -= STEP_MS;
  }
  render(world, acc / STEP_MS);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
