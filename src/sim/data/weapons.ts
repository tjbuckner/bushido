import type { WeaponDef } from '../types';
import { KATANA } from './katana';
import { NINJATO } from './ninjato';

/** Every playable weapon by id (a character's look names its weapon; the sim plays this data). */
export const WEAPONS: Record<string, WeaponDef> = { katana: KATANA, ninjato: NINJATO };
export const weaponById = (id: string): WeaponDef => WEAPONS[id] ?? KATANA;
