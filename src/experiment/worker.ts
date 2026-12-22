/// <reference lib="webworker" />
/** Runs experiment variants off the main thread; posts one summary per finished variant. */
import { MATCHUPS, VARIANTS, runVariant, summarize } from './core';

self.onmessage = (e: MessageEvent<{ variants: string[]; rounds: number }>) => {
  const { variants, rounds } = e.data;
  for (const name of variants) {
    const rules = VARIANTS[name];
    if (!rules) continue;
    const t0 = performance.now();
    const rows = runVariant(name, rules, rounds, MATCHUPS, (done) => self.postMessage({ type: 'progress', name, done, of: MATCHUPS.length }));
    self.postMessage({ type: 'result', name, summary: summarize(rows), ms: performance.now() - t0 });
  }
  self.postMessage({ type: 'done' });
};
