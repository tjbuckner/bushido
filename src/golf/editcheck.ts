/**
 * The editor's "Run checks" (a Web Worker, so the page stays responsive): the same checks tests/golf.ts runs
 * on the course, on the hole being edited. Posts a message as each one finishes.
 */
import { fromFile, type HoleFile } from './holefile';
import { bestRoute, hasAce, shotPath, teeShotFaults } from './plan';
import type { Vec2 } from './physics';

const ctx = self as unknown as { onmessage: ((e: MessageEvent<HoleFile>) => void) | null; postMessage: (m: unknown) => void };
ctx.onmessage = (e) => {
  const h = fromFile(e.data);
  // Where tee shots stop (every line in a fan, every power) and the bot's route: the editor draws both.
  const ends: Vec2[] = [];
  ctx.postMessage({ check: 'tee', ...teeShotFaults(h, ends), ends: ends.map((p) => [Math.round(p.x * 100) / 100, Math.round(p.z * 100) / 100]) });
  const route = bestRoute(h);
  ctx.postMessage({ check: 'par', best: route?.shots.length ?? null, paths: route?.shots.map((s) => shotPath(h, s).map((p) => [p.x, p.z])) ?? [] });
  ctx.postMessage({ check: 'ace', ace: hasAce(h) });
};
