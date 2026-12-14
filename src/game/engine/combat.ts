import { getOrb } from '../data/orbs'
import { getWeapon } from '../data/weapons'
import type { Fighter, KnightStats } from '../types'

export const VIEW_WIDTH = 960
export const VIEW_HEIGHT = 540
export const Z_MIN = 295
export const Z_MAX = 475
export const GRAVITY = 1280
export const PARRY_WINDOW_SEC = 0.14 // 140 ms timed parry window
export const BEEFY_DURATION_SEC = 10.0

export const EMPTY_INPUT = {
  moveX: 0,
  moveZ: 0,
  run: false,
  jump: false,
  light: false,
  heavy: false,
  block: false,
  magicSplash: false,
  magicProjectile: false,
  magicJump: false,
  bow: false,
  boomerang: false,
  useBomb: false,
  usePotion: false,
  useSandwich: false,
  emote: false,
}

export function getEffectiveStats(fighter: Pick<Fighter, 'stats' | 'weaponId' | 'orbId'>): KnightStats {
  const weapon = getWeapon(fighter.weaponId)
  const orb = getOrb(fighter.orbId)
  return {
    str: Math.max(1, fighter.stats.str + weapon.strBonus + (orb?.strBonus ?? 0)),
    mag: Math.max(1, fighter.stats.mag + weapon.magBonus + (orb?.magBonus ?? 0)),
    def: Math.max(1, fighter.stats.def + weapon.defBonus + (orb?.defBonus ?? 0)),
    agi: Math.max(1, fighter.stats.agi + weapon.agiBonus + (orb?.agiBonus ?? 0)),
  }
}

export function computeMaxHp(stats: KnightStats, level: number): number {
  return Math.round(130 + (level - 1) * 14 + stats.def * 12)
}

export function computeMaxMp(stats: KnightStats, level: number): number {
  return Math.round(70 + (level - 1) * 5 + stats.mag * 8)
}

export function computeMoveSpeed(stats: KnightStats): number {
  return 205 + stats.agi * 7.5
}

export function computeMeleeDamage(
  stats: KnightStats,
  comboMultiplier: number,
  beefy: boolean,
): number {
  const base = 13 + stats.str * 2.5
  return Math.max(4, Math.round(base * comboMultiplier * (beefy ? 1.85 : 1)))
}

export function computeMagicDamage(stats: KnightStats, scale = 1): number {
  // Magic unlocks bonus spell scaling at Magic lvl 5 / 10 / 15
  const tierBonus =
    stats.mag >= 15 ? 1.38 : stats.mag >= 10 ? 1.24 : stats.mag >= 5 ? 1.12 : 1.0
  return Math.max(8, Math.round((19 + stats.mag * 3.1) * scale * tierBonus))
}

export function computeBowDamage(stats: KnightStats): number {
  return Math.max(6, Math.round(10 + stats.agi * 2.2))
}

export function computeArmorReduction(stats: KnightStats, beefy: boolean): number {
  const base = Math.min(0.55, stats.def * 0.022)
  return beefy ? Math.min(0.75, base + 0.25) : base
}

export function computeMpRegenPerSec(stats: KnightStats, orbId: string | null): number {
  const orbBonus = orbId === 'beholder' ? 5.5 : 0
  return 7.5 + stats.mag * 1.1 + orbBonus
}

export function magicTierFor(stats: KnightStats): 0 | 1 | 2 | 3 {
  if (stats.mag >= 15) return 3
  if (stats.mag >= 10) return 2
  if (stats.mag >= 5) return 1
  return 0
}

/** Number of cascading elemental splash pillars scales with Magic tier (2 -> 3 -> 4 -> 5). */
export function splashPillarCountFor(stats: KnightStats): number {
  return 2 + magicTierFor(stats)
}

export function clampZ(z: number): number {
  return Math.max(Z_MIN, Math.min(Z_MAX, z))
}

export function inDepthBand(z1: number, z2: number, tolerance = 34): boolean {
  return Math.abs(z1 - z2) <= tolerance
}
