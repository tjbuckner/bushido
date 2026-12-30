/**
 * The editor's "Run checks" (a Web Worker, so the page stays responsive): the same checks tests/golf.ts runs
 * on the course, on the hole being edited. Posts a message as each one finishes.
 */
import { fromFile, type HoleFile } from './holefile';
import { bestScore, hasAce, teeShotFaults } from './plan';

const ctx = self as unknown as { onmessage: ((e: MessageEvent<HoleFile>) => void) | null; postMessage: (m: unknown) => void };
ctx.onmessage = (e) => {
  const h = fromFile(e.data);
  ctx.postMessage({ check: 'tee', ...teeShotFaults(h) });
  ctx.postMessage({ check: 'par', best: bestScore(h) });
  ctx.postMessage({ check: 'ace', ace: hasAce(h) });
};
