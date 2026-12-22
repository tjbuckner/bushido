/**
 * ?tune=1: an in-game feel panel. Sliders edit the live feel numbers (rules, hitstop, knockback,
 * back-step, charge, catch/shove, katana speeds and every move's frame data) while you play, so a
 * change can be felt at once. Offline only: online peers must agree on every number.
 * "Copy changes" puts the edited values on the clipboard as JSON for pasting into rules.ts /
 * katana.ts. Nothing is saved; a reload restores the shipped values.
 */
import { BACKSTEP, CATCH, CHARGE, HITSTOP, KNOCK, SHOVE, SPRINT, type Ruleset } from '../sim/rules';
import { KATANA } from '../sim/data/katana';
import { clearBotCaches } from '../bot/bot';

type Num = Record<string, number | boolean | string>;
interface Field { group: string; obj: () => Num; key: string; min: number; max: number; step: number }

const RULE_NUMS: [keyof Ruleset, number, number, number][] = [
  ['parryWindow', 0, 16, 1], ['dodgeRecovery', 0, 30, 1], ['stanceFrames', 0, 20, 1], ['crossReach', 0, 1.5, 0.05], ['startGap', 2, 8, 0.1],
];
const RULE_BOOLS: (keyof Ruleset)[] = ['perfectDodge', 'catches', 'knockback', 'guardBlocks', 'legWounds', 'chargedCuts', 'throws', 'stanceFlick', 'swordArmSwitch', 'disabledLimbsPassThrough', 'armPassThrough'];

export function openTunePanel(rules: () => Ruleset[]): void {
  const fields: Field[] = [];
  const add = (group: string, obj: () => Num, keys: string[], range: (v: number) => [number, number, number]) => {
    for (const key of keys) { const v = obj()[key] as number; const [min, max, step] = range(v); fields.push({ group, obj, key, min, max, step }); }
  };
  const asNum = (o: object) => o as unknown as Num;
  const frames = (v: number): [number, number, number] => [0, Math.max(10, Math.ceil(v * 3)), 1];
  const metres = (v: number): [number, number, number] => [0, Math.max(1, v * 3), 0.05];
  add('hitstop (frames)', () => asNum(HITSTOP), Object.keys(HITSTOP), frames);
  add('knockback (m)', () => asNum(KNOCK), Object.keys(KNOCK), metres);
  add('back-step', () => asNum(BACKSTEP), Object.keys(BACKSTEP), (v) => (Number.isInteger(v) ? frames(v) : metres(v)));
  add('sprint', () => asNum(SPRINT), Object.keys(SPRINT), (v) => (Number.isInteger(v) ? frames(v) : [0, 2, 0.05]));
  add('charged cut (frames)', () => asNum(CHARGE), Object.keys(CHARGE), frames);
  add('catch (frames)', () => asNum(CATCH), Object.keys(CATCH), frames);
  add('shove', () => asNum(SHOVE), Object.keys(SHOVE), (v) => (Number.isInteger(v) ? frames(v) : metres(v)));
  add('katana', () => asNum(KATANA), ['walkSpeed', 'runSpeed'], (v) => [0, v * 3, 0.1]);
  add('katana', () => asNum(KATANA), ['staggerFrames', 'recoilFrames'], frames);
  for (const m of KATANA.moves) {
    add(`${m.stance} ${m.name ?? m.id}`, () => asNum(m), ['startup', 'active', 'recovery'], (v) => [1, Math.max(10, v * 3), 1]);
    add(`${m.stance} ${m.name ?? m.id}`, () => asNum(m), ['lunge'], () => [0, 1.5, 0.05]);
  }
  const initial = new Map(fields.map((f) => [f, f.obj()[f.key] as number]));
  const rule0 = { ...rules()[0] };

  const css = document.createElement('style');
  css.textContent = `
    #tune { position: fixed; z-index: 20; right: 0; top: 0; bottom: 0; width: 300px; overflow-y: auto; box-sizing: border-box; padding: 10px 12px;
      background: rgba(14, 12, 10, .94); border-left: 1px solid #2a2622; color: #e8e2d0; font: 11px/1.3 ui-monospace, Consolas, monospace; }
    #tune h3 { margin: 0 0 4px; font-size: 13px; color: #fbf7ee; } #tune h4 { margin: 10px 0 3px; color: #d0101a; font-size: 10px; text-transform: uppercase; letter-spacing: .08em; }
    #tune label { display: grid; grid-template-columns: 110px 1fr 42px; gap: 6px; align-items: center; margin: 1px 0; }
    #tune label.changed span:first-child { color: #d8b56a; } #tune input[type=range] { width: 100%; } #tune output { text-align: right; }
    #tune .row { display: flex; gap: 6px; margin: 6px 0; } #tune button { font: inherit; color: #e8e2d0; background: #1b1916; border: 1px solid #3a352d; padding: 3px 8px; cursor: pointer; }
    #tune .chk { display: flex; gap: 6px; align-items: center; } #tune p { color: #8a8273; margin: 2px 0 6px; }`;
  document.head.appendChild(css);
  const panel = document.createElement('div');
  panel.id = 'tune';
  panel.innerHTML = `<h3>Feel tuning</h3><p>Live, offline only. Changes last until reload. Bots re-read them at once.</p>
    <div class="row"><button data-a="copy">Copy changes</button><button data-a="reset">Reset all</button><button data-a="hide">Hide (T)</button></div><div id="tune-body"></div>`;
  document.body.appendChild(panel);
  const body = panel.querySelector('#tune-body')!;

  // Rules: numbers and switches, applied to every live Ruleset (settings + the running match).
  const rh = document.createElement('h4'); rh.textContent = 'rules'; body.appendChild(rh);
  for (const [key, min, max, step] of RULE_NUMS) {
    const lab = document.createElement('label');
    const v = rules()[0]![key] as number;
    lab.innerHTML = `<span>${key}</span><input type="range" min="${min}" max="${max}" step="${step}" value="${v}"><output>${v}</output>`;
    const input = lab.querySelector('input')!, out = lab.querySelector('output')!;
    input.oninput = () => {
      const n = Number(input.value);
      for (const r of rules()) (r as unknown as Num)[key] = n;
      out.textContent = String(n); lab.classList.toggle('changed', n !== rule0[key]); clearBotCaches();
    };
    body.appendChild(lab);
  }
  for (const key of RULE_BOOLS) {
    const lab = document.createElement('label'); lab.className = 'chk';
    lab.innerHTML = `<input type="checkbox" ${rules()[0]![key] ? 'checked' : ''}><span>${key}</span>`;
    const input = lab.querySelector('input')!;
    input.onchange = () => { for (const r of rules()) (r as unknown as Num)[key] = input.checked; lab.classList.toggle('changed', input.checked !== rule0[key]); clearBotCaches(); };
    body.appendChild(lab);
  }

  let group = '';
  const inputs: [Field, HTMLInputElement, HTMLElement][] = [];
  for (const f of fields) {
    if (f.group !== group) { group = f.group; const h = document.createElement('h4'); h.textContent = group; body.appendChild(h); }
    const lab = document.createElement('label');
    const v = f.obj()[f.key] as number;
    lab.innerHTML = `<span>${f.key}</span><input type="range" min="${f.min}" max="${f.max}" step="${f.step}" value="${v}"><output>${v}</output>`;
    const input = lab.querySelector('input')!, out = lab.querySelector('output')!;
    input.oninput = () => {
      const n = Number(input.value);
      f.obj()[f.key] = n;
      out.textContent = String(n); lab.classList.toggle('changed', n !== initial.get(f)); clearBotCaches();
    };
    inputs.push([f, input, lab]);
    body.appendChild(lab);
  }

  panel.onclick = (e) => {
    const a = (e.target as HTMLElement).dataset.a;
    if (a === 'hide') panel.style.display = 'none';
    if (a === 'reset') {
      for (const [f, input, lab] of inputs) { const v = initial.get(f)!; f.obj()[f.key] = v; input.value = String(v); lab.querySelector('output')!.textContent = String(v); lab.classList.remove('changed'); }
      for (const r of rules()) Object.assign(r, rule0);
      panel.querySelectorAll('label').forEach((l) => l.classList.remove('changed'));
      clearBotCaches();
    }
    if (a === 'copy') {
      const out: Record<string, Record<string, number | boolean>> = {};
      for (const [f] of inputs) { const v = f.obj()[f.key] as number; if (v !== initial.get(f)) (out[f.group] ??= {})[f.key] = v; }
      const r = rules()[0]!;
      for (const k of Object.keys(rule0) as (keyof Ruleset)[]) if (r[k] !== rule0[k]) (out.rules ??= {})[k] = r[k] as number | boolean;
      void navigator.clipboard?.writeText(JSON.stringify(out, null, 2));
      (e.target as HTMLElement).textContent = 'Copied';
      setTimeout(() => { (e.target as HTMLElement).textContent = 'Copy changes'; }, 1200);
    }
  };
  window.addEventListener('keydown', (e) => { if (e.code === 'KeyT') panel.style.display = panel.style.display === 'none' ? '' : 'none'; });
}
