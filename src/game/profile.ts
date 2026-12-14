import { KNIGHTS, STARTER_KNIGHT_IDS } from './data/knights'
import type { KnightId, KnightProgress, PlayerProfile, StageBest } from './types'

const STORAGE_KEY = 'knightfall_profile_v1'

export function xpForNextLevel(level: number): number {
  return Math.round(90 + level * 45 + level * level * 8)
}

export function createDefaultKnightProgress(id: KnightId): KnightProgress {
  const def = KNIGHTS[id]
  return {
    level: 1,
    xp: 0,
    unspentPoints: 0,
    stats: {
      str: id === 'orange' || id === 'blacksmith' ? 3 : 2,
      mag: id === 'red' || id === 'blue' || id === 'necro' ? 3 : 2,
      def: id === 'royal' || id === 'blue' ? 3 : 2,
      agi: id === 'green' || id === 'pink' ? 3 : 2,
    },
    weaponId: def.defaultWeapon,
    orbId: 'owlet',
  }
}

export function createDefaultProfile(
  playerId = `guest_${Math.floor(1000 + Math.random() * 9000)}`,
  handle = `knight_${Math.floor(100 + Math.random() * 900)}`,
  displayName?: string,
): PlayerProfile {
  const knights = {} as Record<KnightId, KnightProgress>
  for (const id of Object.keys(KNIGHTS) as KnightId[]) {
    knights[id] = createDefaultKnightProgress(id)
  }
  return {
    playerId,
    handle,
    displayName: displayName ?? handle,
    selectedKnight: 'red',
    gold: 140,
    potions: 3,
    sandwiches: 1,
    bombs: 2,
    clearedChapters: [],
    unlockedKnights: [...STARTER_KNIGHT_IDS],
    unlockedWeapons: ['broadsword', 'frostblade', 'barbarian_axe', 'emerald_fang'],
    unlockedOrbs: ['owlet'],
    knights,
    dailyStreak: 1,
    lastDailyDate: null,
    dailyBestScore: 0,
    arenaWins: 0,
    arenaKos: 0,
    totalKills: 0,
    highestCombo: 0,
    stageBests: {},
    soundMuted: false,
    musicMuted: false,
    updatedAt: 0,
  }
}

export function grantKnightXp(progress: KnightProgress, xpDelta: number): {
  leveledUp: boolean
  levelsGained: number
} {
  if (xpDelta <= 0) return { leveledUp: false, levelsGained: 0 }
  progress.xp += Math.round(xpDelta)
  let levelsGained = 0
  while (progress.level < 99) {
    const needed = xpForNextLevel(progress.level)
    if (progress.xp < needed) break
    progress.xp -= needed
    progress.level += 1
    progress.unspentPoints += 4
    levelsGained += 1
  }
  return { leveledUp: levelsGained > 0, levelsGained }
}

export function allocateStatPoint(
  progress: KnightProgress,
  stat: 'str' | 'mag' | 'def' | 'agi',
): boolean {
  if (progress.unspentPoints <= 0) return false
  if (progress.stats[stat] >= 25) return false
  progress.stats[stat] += 1
  progress.unspentPoints -= 1
  return true
}

/** The guest's local save (and every save made before accounts had their own). */
export const GUEST_PROFILE_KEY = STORAGE_KEY

/** A signed-in Freebuff account's local copy, kept apart from the guest's. */
export function accountProfileKey(playerId: string): string {
  return `${STORAGE_KEY}:${playerId}`
}

export function loadLocalProfile(key: string = GUEST_PROFILE_KEY): PlayerProfile | null {
  try {
    const raw = window.localStorage.getItem(key)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<PlayerProfile>
    return mergeProfile(createDefaultProfile(), parsed)
  } catch {
    return null
  }
}

export function saveLocalProfile(profile: PlayerProfile, key: string = GUEST_PROFILE_KEY): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(profile))
  } catch {
    // Sandboxed iframe storage may be disabled; ignore gracefully.
  }
}

export function clearLocalProfile(key: string): void {
  try {
    window.localStorage.removeItem(key)
  } catch {
    // Ignore storage errors in restricted frames.
  }
}

/** True when a save holds anything worth carrying to an account. */
export function hasProgress(profile: PlayerProfile | null): profile is PlayerProfile {
  if (!profile) return false
  return (
    profile.updatedAt > 0 ||
    profile.clearedChapters.length > 0 ||
    profile.totalKills > 0 ||
    Object.values(profile.knights).some((k) => k.level > 1 || k.xp > 0)
  )
}

/**
 * Folds a guest's save into a Freebuff account when the guest signs in. Progress is unioned
 * as in `mergeProfile`. Gold and supplies keep the larger purse rather than adding up, so
 * claiming fresh guests can never mint gold. The account keeps its own knight and settings.
 */
export function absorbGuestProfile(
  account: PlayerProfile,
  guest: Partial<PlayerProfile> | null | undefined,
): PlayerProfile {
  if (!guest || typeof guest !== 'object') return account
  const g = mergeProfile(createDefaultProfile(account.playerId, account.handle), guest)
  const merged = mergeProfile(account, { ...g, updatedAt: 0 })
  return {
    ...merged,
    playerId: account.playerId,
    handle: account.handle,
    displayName: account.displayName,
    gold: Math.max(account.gold, g.gold),
    potions: Math.max(account.potions, g.potions),
    sandwiches: Math.max(account.sandwiches, g.sandwiches),
    bombs: Math.max(account.bombs, g.bombs),
    selectedKnight: account.selectedKnight,
    soundMuted: account.soundMuted,
    musicMuted: account.musicMuted,
    updatedAt: Math.max(account.updatedAt, g.updatedAt),
  }
}

function num(value: unknown, fallback: number, min: number, max: number): number {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.max(min, Math.min(max, n))
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : []
}

function sanitizeKnight(
  raw: unknown,
  fallback: KnightProgress,
): KnightProgress | null {
  if (!raw || typeof raw !== 'object') return null
  const k = raw as Partial<KnightProgress>
  return {
    level: Math.round(num(k.level, 1, 1, 99)),
    xp: Math.round(num(k.xp, 0, 0, 1e9)),
    unspentPoints: Math.round(num(k.unspentPoints, 0, 0, 400)),
    stats: {
      str: Math.round(num(k.stats?.str, 2, 1, 25)),
      mag: Math.round(num(k.stats?.mag, 2, 1, 25)),
      def: Math.round(num(k.stats?.def, 2, 1, 25)),
      agi: Math.round(num(k.stats?.agi, 2, 1, 25)),
    },
    weaponId: typeof k.weaponId === 'string' ? k.weaponId : fallback.weaponId,
    orbId: typeof k.orbId === 'string' ? k.orbId : k.orbId === null ? null : fallback.orbId,
  }
}

function aheadOf(a: KnightProgress, b: KnightProgress): boolean {
  return a.level !== b.level ? a.level > b.level : a.xp > b.xp
}

function sanitizeStageBests(raw: unknown): Record<string, StageBest> {
  const out: Record<string, StageBest> = {}
  if (!raw || typeof raw !== 'object') return out
  for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!/^[a-z0-9_-]{1,24}$/.test(id) || !value || typeof value !== 'object') continue
    const v = value as Partial<StageBest>
    const timeMs = Number(v.timeMs)
    out[id] = {
      score: Math.round(num(v.score, 0, 0, 1e7)),
      timeMs: Number.isFinite(timeMs) && timeMs > 0 ? Math.round(timeMs) : null,
    }
  }
  return out
}

function mergeStageBests(
  a: Record<string, StageBest>,
  b: Record<string, StageBest>,
): Record<string, StageBest> {
  const out: Record<string, StageBest> = { ...a }
  for (const [id, best] of Object.entries(b)) {
    const prev = out[id]
    if (!prev) {
      out[id] = best
      continue
    }
    const times = [prev.timeMs, best.timeMs].filter((t): t is number => t !== null)
    out[id] = {
      score: Math.max(prev.score, best.score),
      timeMs: times.length > 0 ? Math.min(...times) : null,
    }
  }
  return out
}

/**
 * Merges two copies of a profile (local and server, or server and client) without losing
 * progress from either. Progress only grows: cleared stages and unlocks are unioned, each knight
 * keeps its further-along copy, and counters and personal bests keep the larger (or faster) value.
 * Gold, supplies, the selected knight and settings go up and down, so they come from the copy
 * changed last; `incoming` wins a tie. Identity fields come from `incoming` when it has them.
 */
export function mergeProfile(
  base: PlayerProfile,
  incoming: Partial<PlayerProfile> | null | undefined,
): PlayerProfile {
  if (!incoming || typeof incoming !== 'object') return base
  const incomingUpdatedAt = num(incoming.updatedAt, 0, 0, 8.64e15)
  const incomingIsNewer = incomingUpdatedAt >= base.updatedAt
  const newer = <T,>(fromIncoming: T | undefined, fromBase: T): T =>
    incomingIsNewer && fromIncoming !== undefined ? fromIncoming : fromBase

  const knights = { ...base.knights }
  const incomingKnights = (incoming.knights ?? {}) as Partial<Record<KnightId, unknown>>
  for (const id of Object.keys(KNIGHTS) as KnightId[]) {
    const theirs = sanitizeKnight(incomingKnights[id], base.knights[id])
    if (!theirs) continue
    const ours = base.knights[id]
    const tie = theirs.level === ours.level && theirs.xp === ours.xp
    if (aheadOf(theirs, ours) || (tie && incomingIsNewer)) knights[id] = theirs
  }

  const unlockedKnights = Array.from(
    new Set([...base.unlockedKnights, ...strings(incoming.unlockedKnights)]),
  ).filter((k): k is KnightId => k in KNIGHTS)
  const wantedKnight = newer(incoming.selectedKnight, base.selectedKnight)
  const selectedKnight = unlockedKnights.includes(wantedKnight as KnightId)
    ? (wantedKnight as KnightId)
    : base.selectedKnight

  const incomingLastDaily =
    typeof incoming.lastDailyDate === 'string' ? incoming.lastDailyDate : null
  const lastDailyDate =
    [base.lastDailyDate, incomingLastDaily]
      .filter((d): d is string => typeof d === 'string')
      .sort()
      .pop() ?? null

  return {
    ...base,
    playerId: typeof incoming.playerId === 'string' ? incoming.playerId : base.playerId,
    handle: typeof incoming.handle === 'string' ? incoming.handle : base.handle,
    displayName: typeof incoming.displayName === 'string' ? incoming.displayName : base.displayName,
    selectedKnight,
    gold: Math.round(newer(num(incoming.gold, base.gold, 0, 1e9), base.gold)),
    potions: Math.round(newer(num(incoming.potions, base.potions, 0, 9), base.potions)),
    sandwiches: Math.round(newer(num(incoming.sandwiches, base.sandwiches, 0, 9), base.sandwiches)),
    bombs: Math.round(newer(num(incoming.bombs, base.bombs, 0, 9), base.bombs)),
    clearedChapters: Array.from(new Set([...base.clearedChapters, ...strings(incoming.clearedChapters)])),
    unlockedKnights,
    unlockedWeapons: Array.from(new Set([...base.unlockedWeapons, ...strings(incoming.unlockedWeapons)])),
    unlockedOrbs: Array.from(new Set([...base.unlockedOrbs, ...strings(incoming.unlockedOrbs)])),
    knights,
    dailyStreak: Math.max(base.dailyStreak, Math.round(num(incoming.dailyStreak, 1, 1, 100_000))),
    lastDailyDate,
    dailyBestScore: Math.max(base.dailyBestScore, Math.round(num(incoming.dailyBestScore, 0, 0, 1e7))),
    arenaWins: Math.max(base.arenaWins, Math.round(num(incoming.arenaWins, 0, 0, 1e7))),
    arenaKos: Math.max(base.arenaKos, Math.round(num(incoming.arenaKos, 0, 0, 1e8))),
    totalKills: Math.max(base.totalKills, Math.round(num(incoming.totalKills, 0, 0, 1e9))),
    highestCombo: Math.max(base.highestCombo, Math.round(num(incoming.highestCombo, 0, 0, 1e5))),
    stageBests: mergeStageBests(base.stageBests, sanitizeStageBests(incoming.stageBests)),
    soundMuted: newer(
      typeof incoming.soundMuted === 'boolean' ? incoming.soundMuted : undefined,
      base.soundMuted,
    ),
    musicMuted: newer(
      typeof incoming.musicMuted === 'boolean' ? incoming.musicMuted : undefined,
      base.musicMuted,
    ),
    updatedAt: Math.max(base.updatedAt, incomingUpdatedAt),
  }
}
