/**
 * Every leaderboard Knight Conquest keeps. The worker validates submissions against this table and
 * the home screen builds its board picker from it, so both always agree on ids and bounds.
 */

export const STAGE_IDS = ['ch1', 'ch2', 'ch3', 'ch4', 'ch5', 'ch6', 'ch7'] as const
export type StageId = (typeof STAGE_IDS)[number]

/**
 * high: a player's best is their highest value. low: their lowest (a clear time).
 * total: the server adds each submission to the player's running total (wins, KOs).
 */
export type BoardKind = 'high' | 'low' | 'total'

export interface BoardDef {
  id: string
  kind: BoardKind
  unit: 'points' | 'ms' | 'count'
  /** Smallest accepted value (for total boards: the smallest single addition). */
  min: number
  /** Largest accepted value (for total boards: the largest single addition). */
  max: number
}

/** Earlier builds stored arena wins under `arena`; the id is kept so those wins still count. */
export const ARENA_WINS_BOARD = 'arena'
export const ARENA_KOS_BOARD = 'arena-kos'

export function stageScoreBoard(stage: StageId): string {
  return `stage-${stage}`
}

export function stageTimeBoard(stage: StageId): string {
  return `time-${stage}`
}

export function dailyBoard(isoDate: string): string {
  return `daily-${isoDate}`
}

export function isStageId(value: unknown): value is StageId {
  return typeof value === 'string' && (STAGE_IDS as readonly string[]).includes(value)
}

// Bounds come from simulated clears: the best single run seen scores under 20k on a stage and
// under 60k on the Daily Gauntlet; four maxed knights clear a stage in ~16 s.
const STAGE_SCORE_MAX = 150_000
const DAILY_SCORE_MAX = 300_000
const STAGE_TIME_MIN_MS = 10_000
const STAGE_TIME_MAX_MS = 3 * 3_600_000
const ARENA_KOS_PER_MATCH_MAX = 60

const DAY_MS = 86_400_000

function utcDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10)
}

/** The Daily Gauntlet dates a submission may target: today, or yesterday for a run begun before midnight UTC. */
export function acceptedDailyDates(nowMs: number): string[] {
  return [utcDate(nowMs), utcDate(nowMs - DAY_MS)]
}

export function resolveBoard(id: string, nowMs: number): BoardDef | null {
  if (id === ARENA_WINS_BOARD) return { id, kind: 'total', unit: 'count', min: 1, max: 1 }
  if (id === ARENA_KOS_BOARD) {
    return { id, kind: 'total', unit: 'count', min: 1, max: ARENA_KOS_PER_MATCH_MAX }
  }
  const stageScore = /^stage-(ch[1-7])$/.exec(id)
  if (stageScore && isStageId(stageScore[1])) {
    return { id, kind: 'high', unit: 'points', min: 1, max: STAGE_SCORE_MAX }
  }
  const stageTime = /^time-(ch[1-7])$/.exec(id)
  if (stageTime && isStageId(stageTime[1])) {
    return { id, kind: 'low', unit: 'ms', min: STAGE_TIME_MIN_MS, max: STAGE_TIME_MAX_MS }
  }
  const daily = /^daily-(\d{4}-\d{2}-\d{2})$/.exec(id)
  if (daily && acceptedDailyDates(nowMs).includes(daily[1]!)) {
    return { id, kind: 'high', unit: 'points', min: 1, max: DAILY_SCORE_MAX }
  }
  return null
}

/** `1:42.3` for clear times, `12,340` for points and counts. */
export function formatBoardValue(unit: BoardDef['unit'], value: number): string {
  if (unit === 'ms') {
    const tenths = Math.round(value / 100)
    const minutes = Math.floor(tenths / 600)
    const seconds = Math.floor((tenths % 600) / 10)
    return `${minutes}:${String(seconds).padStart(2, '0')}.${tenths % 10}`
  }
  return Math.round(value).toLocaleString('en-US')
}
