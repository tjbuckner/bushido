import type { Ruleset } from '../sim/rules';

/**
 * The cheat sheet ("The basics", pause menu and main menu) and the one-line tips on the VS screen.
 * Built from the rules in play, so it only lists moves that are switched on (Beginner hides the rest).
 */
const B = (glyph: string, color: string, key: string) => `<span class="cs-btn" style="--c:${color}"><b>${glyph}</b>${key}</span>`;
const TRI = B('△', '#4fc29a', 'I'), SQ = B('□', '#e07ab3', 'J'), CI = B('○', '#e2605a', 'K'), X = B('✕', '#6f9ee6', 'M'), L1 = B('L1', '#c9c2b4', 'U'), R1 = B('R1', '#c9c2b4', 'O');
const UPDN = '<span class="cs-btn"><b>↑↓</b>W/S</span>', FWD = '<span class="cs-btn"><b>→</b>toward</span>', BACK = '<span class="cs-btn"><b>←</b>away</span>';

interface Row { jp: string; title: string; lines: string[] }

export function basicsRows(r: Ruleset): Row[] {
  const rows: Row[] = [
    { jp: '一撃', title: 'ONE CUT KILLS', lines: [
      'No health bars. A clean cut to the <b>head or body</b> kills.',
      'Arms: a cut weakens or disarms.' + (r.legWounds ? ' Legs: a cut slows you, two put you on your knees.' : ''),
    ] },
    { jp: '構え', title: 'STANCE AND THE TWO CUTS', lines: [
      `${UPDN} change stance: high · mid · low. Your cuts come from your stance.`,
      `${SQ} horizontal cut · ${TRI} vertical cut.`,
      'Meet their cut with the <b>other button</b> in the <b>same stance</b>: <b>Perfect Defense</b>, they are left open.',
    ] },
    { jp: '守り', title: 'DEFENCE', lines: [
      `${CI} sidestep out of the way.${r.perfectDodge ? ' Right as the cut lands: <b>perfect dodge</b>, they freeze.' : ''}`,
      ...(r.guardBlocks ? ['Standing still with your sword out blocks some cuts.'] : []),
      ...(r.catches ? [`${L1} catch a cut at your stance's height (just as it lands)${r.holdBlock ? '; <b>hold</b> it to block that height' : ''}. ${L1}+${FWD} shove: beats a catch, knocks down.`] : []),
    ] },
  ];
  const more: string[] = [];
  if (r.bladeLock) more.push(`Swings meet at the same moment: <b>blade lock</b>. Mash ${SQ}/${TRI}; the loser is left open.`);
  if (r.chargedCuts) more.push(`Hold a cut to <b>charge</b> it: wins clashes, breaks catches.`);
  if (r.throws) more.push(r.throwButton ? `${R1} <b>throw</b> your short sword, then your katana.` : `${L1}+${BACK} <b>throw</b> your short sword, then your katana.`);
  if (r.stanceFlick) more.push(`Blades crossed: change stance to <b>flick</b> their sword away.`);
  if (r.rollPast) more.push(`${CI}+${FWD} <b>roll past</b> the enemy in your way.`);
  if (r.stickyFacing) more.push(`${CI}+${BACK} <b>turn round</b> to an enemy behind you.`);
  if (r.diveKick) more.push(`In a jump (${X}), ↓ + a cut: <b>dive kick</b>.`);
  if (r.slide) more.push(`Sprinting (double-tap toward), ↓: <b>slide</b> under high cuts.`);
  if (r.barehandCatch) more.push(`No sword? ${L1} still catches a cut: <b>take their blade</b>.`);
  if (more.length) rows.push({ jp: '奥義', title: 'MORE', lines: more });
  return rows;
}

export function basicsHtml(r: Ruleset): string {
  const sec = (row: Row) => `<section><h3><b>${row.jp}</b>${row.title}</h3>${row.lines.map((l) => `<p>${l}</p>`).join('')}</section>`;
  const rows = basicsRows(r), more = rows.find((x) => x.title === 'MORE');
  return `<div class="cheatsheet${more ? ' two' : ''}"><div>${rows.filter((x) => x !== more).map(sec).join('')}</div>${more ? `<div>${sec(more)}</div>` : ''}
<style>
  .cheatsheet { max-width: 760px; margin: 0 auto; text-align: left; font: 14px/1.45 'Trebuchet MS', sans-serif; color: #f4ecd8; }
  .cheatsheet.two { display: grid; grid-template-columns: 1.15fr 1fr; gap: 0 22px; font-size: 12.5px; line-height: 1.4; }
  .cheatsheet.two > div + div { border-left: 1px solid #3a352d; padding-left: 18px; }
  .cheatsheet section { margin: 0 0 12px; }
  .cheatsheet h3 { margin: 0 0 4px; font: bold 14px 'Trebuchet MS', sans-serif; letter-spacing: 3px; color: #b8ac94; }
  .cheatsheet h3 b { color: #e8383f; font: 900 20px 'Yu Mincho', serif; margin-right: 10px; letter-spacing: 0; }
  .cheatsheet p { margin: 2px 0; } .cheatsheet p > b { color: #fff; }
  .cheatsheet .cs-btn { display: inline-flex; align-items: center; gap: 3px; padding: 0 5px; margin: 0 1px; border: 1px solid #5a5248; border-radius: 3px; background: #1b1916; font-size: 12px; color: #b9b09c; }
  .cheatsheet .cs-btn b { color: var(--c, #fff); font-size: 15px; }
</style></div>`;
}

/** One-line tips (VS screen), only for moves that are on. Plain text. */
export function tips(r: Ruleset): string[] {
  const t = [
    'One clean cut to the head or body kills. There are no health bars.',
    'Perfect Defense: meet their cut with the other cut button, in the same stance.',
    'Sidestep right as a cut lands for a perfect dodge: the attacker freezes.',
    'Change stance with up and down: your cuts come from where your sword is.',
    'A cut to the arm can make them drop their sword.',
  ];
  if (r.catches) t.push('Catch a cut at your stance\u2019s height, just as it lands. A shove beats a catch.');
  if (r.catches && r.holdBlock) t.push('Hold the catch button to block at your stance\u2019s height. Change height and they\u2019re open.');
  if (r.bladeLock) t.push('Blade lock: mash the cut buttons. Whoever loses is left wide open.');
  if (r.chargedCuts) t.push('Hold a cut to charge it: a full charge wins a clash.');
  if (r.throws) t.push((r.throwButton ? 'R1 (O) throws your short sword. Then your katana, if you dare.' : 'Catch + away throws your short sword. Then your katana, if you dare.'));
  if (r.rollPast) t.push('Sidestep + toward rolls you past the enemy.');
  return t;
}
