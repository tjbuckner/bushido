import { DEFAULT_RULES, type Ruleset } from '../sim/rules';

/**
 * Rule presets for the Rules menu. Beginner keeps the core duel (move, stance, the two cuts,
 * sidestep, catch/shove, blade lock, the one-cut kill) and turns off the moves that take learning:
 * throws, dive kick, slide, roll and turn, stance flick, charged cuts, leg wounds, the bare-hand catch, dirt kick.
 * Full is everything (the shipped defaults). Editing any rule makes it Custom.
 */
export const RULE_PRESETS = {
  Beginner: {
    ...DEFAULT_RULES,
    throws: false, diveKick: false, slide: false, rollPast: false, stanceFlick: false, chargedCuts: false,
    legWounds: false, barehandCatch: false, swordArmSwitch: false, dirtKick: false, sheathe: false,
  } as Ruleset,
  Full: { ...DEFAULT_RULES } as Ruleset,
};
export type PresetName = keyof typeof RULE_PRESETS;
export const PRESET_NAMES = Object.keys(RULE_PRESETS) as PresetName[];
export const PRESET_INFO: Record<PresetName, string> = {
  Beginner: 'The core duel: stance, two cuts, sidestep, catch. Advanced moves off.',
  Full: 'Everything on: throws, dive kick, slide, roll past, stance flick, charged cuts…',
};

/** Which preset these rules match, or 'Custom'. */
export function presetOf(r: Ruleset): PresetName | 'Custom' {
  for (const n of PRESET_NAMES) {
    const p = RULE_PRESETS[n] as unknown as Record<string, unknown>, q = r as unknown as Record<string, unknown>;
    if ([...new Set([...Object.keys(p), ...Object.keys(q)])].every((k) => (p[k] ?? false) === (q[k] ?? false))) return n;
  }
  return 'Custom';
}

const KEY = 'chanbara.rules.preset';
/** The saved preset (Full until chosen). */
export function savedPreset(): PresetName {
  const v = localStorage.getItem(KEY);
  return v && v in RULE_PRESETS ? v as PresetName : 'Full';
}
export function savePreset(n: PresetName): void { try { localStorage.setItem(KEY, n); } catch { /* private mode */ } }
