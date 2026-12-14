import { useEffect, useState } from 'react'
import { Crown, Trophy } from 'lucide-react'
import { CHAPTERS } from '../game/data/chapters'
import { KNIGHTS } from '../game/data/knights'
import {
  ARENA_KOS_BOARD,
  ARENA_WINS_BOARD,
  STAGE_IDS,
  dailyBoard,
  formatBoardValue,
  stageScoreBoard,
  stageTimeBoard,
  type BoardDef,
  type StageId,
} from '../game/leaderboards'
import type { KnightId } from '../game/types'
import { gameSdk, type LeaderboardPage } from '../sdk/freebuff-game-sdk'

export type BoardGroup = StageId | 'arena' | 'daily'
type Group = BoardGroup
type StageMetric = 'score' | 'time'
type ArenaMetric = 'wins' | 'kos'

interface HomeLeaderboardsProps {
  /** Changes whenever scores may have changed (a run ended, the session became ready). */
  refreshKey: number
  /** The board shown first: the mode or stage the player just left, else their latest cleared stage. */
  initialGroup: BoardGroup
}

const ROWS = 8

function todayUtc(): string {
  return new Date().toISOString().slice(0, 10)
}

function describe(group: Group, stageMetric: StageMetric, arenaMetric: ArenaMetric) {
  if (group === 'arena') {
    return arenaMetric === 'wins'
      ? { id: ARENA_WINS_BOARD, unit: 'count' as BoardDef['unit'], title: 'Arena wins', empty: 'No arena wins yet.' }
      : { id: ARENA_KOS_BOARD, unit: 'count' as BoardDef['unit'], title: 'Arena KOs', empty: 'No arena KOs yet.' }
  }
  if (group === 'daily') {
    return { id: dailyBoard(todayUtc()), unit: 'points' as BoardDef['unit'], title: "Today's Daily Gauntlet", empty: 'No runs today yet.' }
  }
  const chapter = CHAPTERS.find((c) => c.id === group)
  const name = chapter ? chapter.name : group
  return stageMetric === 'score'
    ? { id: stageScoreBoard(group), unit: 'points' as BoardDef['unit'], title: name, empty: 'No scores yet.' }
    : { id: stageTimeBoard(group), unit: 'ms' as BoardDef['unit'], title: name, empty: 'No solo clears yet.' }
}

export function HomeLeaderboards({ refreshKey, initialGroup }: HomeLeaderboardsProps) {
  const [group, setGroup] = useState<Group>(initialGroup)
  const [stageMetric, setStageMetric] = useState<StageMetric>('score')
  const [arenaMetric, setArenaMetric] = useState<ArenaMetric>('wins')
  const [page, setPage] = useState<(LeaderboardPage & { id: string }) | null>(null)

  const board = describe(group, stageMetric, arenaMetric)

  useEffect(() => {
    let cancelled = false
    void gameSdk.fetchLeaderboard(board.id, ROWS).then((res) => {
      if (!cancelled) setPage({ ...res, id: board.id })
    })
    return () => {
      cancelled = true
    }
  }, [board.id, refreshKey])

  const loading = !page || page.id !== board.id
  const entries = loading ? [] : page.entries
  const me = loading ? null : page.me

  return (
    <section className="kf-board" aria-label="Leaderboards">
      <header className="kf-board-head">
        <Trophy size={16} />
        <h2>Hall of Champions</h2>
      </header>

      <div className="kf-board-picks" role="tablist" aria-label="Leaderboard">
        {STAGE_IDS.map((id, idx) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={group === id}
            title={`Stage ${idx + 1}: ${CHAPTERS.find((c) => c.id === id)?.name ?? ''}`}
            className="kf-board-pick"
            onClick={() => setGroup(id)}
          >
            {idx + 1}
          </button>
        ))}
        <button
          type="button"
          role="tab"
          aria-selected={group === 'arena'}
          className="kf-board-pick is-wide"
          onClick={() => setGroup('arena')}
        >
          Arena
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={group === 'daily'}
          className="kf-board-pick is-wide"
          onClick={() => setGroup('daily')}
        >
          Daily
        </button>
      </div>

      <div className="kf-board-sub">
        <span className="kf-board-title">{board.title}</span>
        {group === 'arena' ? (
          <span className="kf-board-metric" role="group" aria-label="Arena ranking">
            <button type="button" aria-pressed={arenaMetric === 'wins'} onClick={() => setArenaMetric('wins')}>
              Wins
            </button>
            <button type="button" aria-pressed={arenaMetric === 'kos'} onClick={() => setArenaMetric('kos')}>
              KOs
            </button>
          </span>
        ) : group === 'daily' ? null : (
          <span className="kf-board-metric" role="group" aria-label="Stage ranking">
            <button type="button" aria-pressed={stageMetric === 'score'} onClick={() => setStageMetric('score')}>
              Score
            </button>
            <button type="button" aria-pressed={stageMetric === 'time'} onClick={() => setStageMetric('time')}>
              Fastest solo
            </button>
          </span>
        )}
      </div>

      <ol className="kf-board-list">
        {loading && <li className="kf-board-empty">Loading…</li>}
        {!loading && !page.ok && <li className="kf-board-empty">Leaderboard unavailable right now.</li>}
        {!loading && page.ok && entries.length === 0 && <li className="kf-board-empty">{board.empty}</li>}
        {entries.map((e) => {
          const knight = e.knightId && e.knightId in KNIGHTS ? KNIGHTS[e.knightId as KnightId] : null
          return (
            <li key={`${e.rank}-${e.handle}`} className={`kf-board-row ${e.isMe ? 'is-me' : ''} ${e.rank === 1 ? 'is-first' : ''}`}>
              <span className="kf-board-rank fb-num">{e.rank === 1 ? <Crown size={14} /> : e.rank}</span>
              <span className="kf-board-dot" style={{ background: knight?.primaryColor ?? '#8a6a45' }} />
              <span className="kf-board-handle">{e.handle}</span>
              <span className="kf-board-value fb-num">{formatBoardValue(board.unit, e.score)}</span>
            </li>
          )
        })}
      </ol>

      <footer className="kf-board-me">
        {me ? (
          <span>
            You: <strong className="fb-num">#{me.rank}</strong> · {formatBoardValue(board.unit, me.score)}
          </span>
        ) : (
          <span>{loading ? ' ' : 'Your best shows here once you post one.'}</span>
        )}
      </footer>
    </section>
  )
}
