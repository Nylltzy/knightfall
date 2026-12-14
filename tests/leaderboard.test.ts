import { describe, expect, it } from 'bun:test'
import { createApp, type WorkerEnv } from '../src/worker/index'
import { STAGE_IDS, dailyBoard, stageScoreBoard, stageTimeBoard } from '../src/game/leaderboards'
import { createDefaultProfile } from '../src/game/profile'
import { createTestD1 } from './d1'

const ORIGIN = 'http://127.0.0.1:5185'
const DAY = '2026-12-11'
const START = Date.parse(`${DAY}T12:00:00Z`)

function harness() {
  const { db, sqlite } = createTestD1()
  let clock = START
  const app = createApp({ nowMs: () => clock })
  const env: WorkerEnv = { APP_ORIGIN: ORIGIN, DB: db }
  const call = (path: string, init?: { method?: string; token?: string; body?: unknown }) =>
    app.fetch(
      new Request(`${ORIGIN}${path}`, {
        method: init?.method ?? 'GET',
        headers: {
          'Content-Type': 'application/json',
          Origin: ORIGIN,
          ...(init?.token ? { Authorization: `Bearer ${init.token}` } : {}),
        },
        body: init?.body === undefined ? undefined : JSON.stringify(init.body),
      }),
      env,
    )
  const guest = async (handle: string, displayName?: string, resumeToken?: string) => {
    const res = await call('/api/session', { method: 'POST', body: { handle, displayName, resumeToken } })
    expect(res.status).toBe(200)
    return (await res.json()) as { token: string; playerId: string; handle: string }
  }
  const post = (token: string, board: string, score: number, meta?: unknown) =>
    call('/api/leaderboard', { method: 'POST', token, body: { board, score, meta } })
  const board = async (id: string, token?: string) => {
    const res = await call(`/api/leaderboard?board=${id}`, { token })
    expect(res.status).toBe(200)
    return (await res.json()) as {
      kind: string
      unit: string
      entries: Array<Record<string, unknown> & { rank: number; handle: string; score: number; isMe: boolean }>
      me: { rank: number; score: number } | null
    }
  }
  const advance = (ms: number) => {
    clock += ms
  }
  return { sqlite, call, guest, post, board, advance }
}

describe('Knight Conquest leaderboards', () => {
  it('returns no invented rows: every board starts empty', async () => {
    const h = harness()
    const me = await h.guest('fresh_knight')
    const ids = [
      ...STAGE_IDS.map(stageScoreBoard),
      ...STAGE_IDS.map(stageTimeBoard),
      'arena',
      'arena-kos',
      dailyBoard(DAY),
    ]
    for (const id of ids) {
      const data = await h.board(id, me.token)
      expect(data.entries).toEqual([])
      expect(data.me).toBeNull()
    }
  })

  it('refuses unknown boards, out-of-range scores and stale daily dates', async () => {
    const h = harness()
    const me = await h.guest('bounds_knight')
    expect((await h.post(me.token, 'global', 500)).status).toBe(400)
    expect((await h.post(me.token, stageScoreBoard('ch1'), 0)).status).toBe(400)
    expect((await h.post(me.token, stageScoreBoard('ch1'), 99_999_999)).status).toBe(400)
    expect((await h.post(me.token, stageTimeBoard('ch1'), 3_000)).status).toBe(400)
    expect((await h.post(me.token, 'arena', 2)).status).toBe(400)
    expect((await h.post(me.token, 'arena-kos', 500)).status).toBe(400)
    expect((await h.post(me.token, dailyBoard('2026-12-01'), 1_000)).status).toBe(400)
    expect((await h.call(`/api/leaderboard?board=${dailyBoard('2026-12-01')}`)).status).toBe(400)
    // Nothing above was stored.
    expect(h.sqlite.query('SELECT COUNT(*) AS n FROM scores').get()).toEqual({ n: 0 })
  })

  it('requires a session to post a score', async () => {
    const h = harness()
    const res = await h.call('/api/leaderboard', { method: 'POST', body: { board: stageScoreBoard('ch1'), score: 100 } })
    expect(res.status).toBe(401)
  })

  it("keeps each player's best: highest score, fastest time, one row per player", async () => {
    const h = harness()
    const me = await h.guest('best_knight')
    const scoreBoard = stageScoreBoard('ch2')
    const timeBoard = stageTimeBoard('ch2')

    let res = (await (await h.post(me.token, scoreBoard, 5_000, { knightId: 'blue', level: 4 })).json()) as {
      best: number
      improved: boolean
      rank: number
    }
    expect(res).toMatchObject({ best: 5_000, improved: true, rank: 1 })
    h.advance(10_000)
    res = (await (await h.post(me.token, scoreBoard, 3_000)).json()) as typeof res
    expect(res).toMatchObject({ best: 5_000, improved: false })
    h.advance(10_000)
    res = (await (await h.post(me.token, scoreBoard, 7_500)).json()) as typeof res
    expect(res).toMatchObject({ best: 7_500, improved: true })

    await h.post(me.token, timeBoard, 95_000)
    h.advance(10_000)
    await h.post(me.token, timeBoard, 120_000)
    h.advance(10_000)
    const fastest = (await (await h.post(me.token, timeBoard, 80_000)).json()) as typeof res
    expect(fastest.best).toBe(80_000)

    const rows = h.sqlite
      .query('SELECT board, COUNT(*) AS n, MAX(score) AS best FROM scores GROUP BY board ORDER BY board')
      .all()
    expect(rows).toEqual([
      { board: scoreBoard, n: 1, best: 7_500 },
      { board: timeBoard, n: 1, best: 80_000 },
    ])
  })

  it('adds arena wins and KOs to a running total', async () => {
    const h = harness()
    const me = await h.guest('arena_knight')
    await h.post(me.token, 'arena', 1)
    await h.post(me.token, 'arena-kos', 3)
    h.advance(30_000)
    const wins = (await (await h.post(me.token, 'arena', 1)).json()) as { best: number }
    const kos = (await (await h.post(me.token, 'arena-kos', 4)).json()) as { best: number }
    expect(wins.best).toBe(2)
    expect(kos.best).toBe(7)
  })

  it('rate limits repeat posts to the same board', async () => {
    const h = harness()
    const me = await h.guest('spam_knight')
    expect((await h.post(me.token, 'arena', 1)).status).toBe(200)
    expect((await h.post(me.token, 'arena', 1)).status).toBe(429)
    h.advance(9_000)
    expect((await h.post(me.token, 'arena', 1)).status).toBe(200)
    const data = await h.board('arena', me.token)
    expect(data.me).toEqual({ rank: 1, score: 2 })
  })

  it("shows another player's score, handles only, with ranks and the viewer's own row", async () => {
    const h = harness()
    const alice = await h.guest('alice_k', 'alice@example.com')
    const bob = await h.guest('bob_k', 'Bob Realname')
    const id = stageScoreBoard('ch1')
    await h.post(alice.token, id, 9_000, { knightId: 'red', level: 7 })
    await h.post(bob.token, id, 4_000, { knightId: 'not-a-knight', level: 500 })

    const seenByBob = await h.board(id, bob.token)
    expect(seenByBob.entries.map((e) => [e.rank, e.handle, e.score, e.isMe])).toEqual([
      [1, 'alice_k', 9_000, false],
      [2, 'bob_k', 4_000, true],
    ])
    expect(seenByBob.entries[0]).toMatchObject({ knightId: 'red', level: 7 })
    expect(seenByBob.entries[1]).toMatchObject({ knightId: null, level: null })
    expect(seenByBob.me).toEqual({ rank: 2, score: 4_000 })
    const body = JSON.stringify(seenByBob)
    expect(body).not.toContain('example.com')
    expect(body).not.toContain('Realname')
    expect(body).not.toContain(alice.playerId)

    const anonymous = await h.board(id)
    expect(anonymous.me).toBeNull()
    expect(anonymous.entries.every((e) => e.isMe === false)).toBe(true)
  })

  it('ranks clear times fastest first', async () => {
    const h = harness()
    const a = await h.guest('slow_k')
    const b = await h.guest('quick_k')
    await h.post(a.token, stageTimeBoard('ch3'), 140_000)
    await h.post(b.token, stageTimeBoard('ch3'), 62_500)
    const data = await h.board(stageTimeBoard('ch3'), a.token)
    expect(data.kind).toBe('low')
    expect(data.entries.map((e) => e.handle)).toEqual(['quick_k', 'slow_k'])
    expect(data.me).toEqual({ rank: 2, score: 140_000 })
  })
})

describe('Knight Conquest saved progress', () => {
  it('round-trips a profile through the server', async () => {
    const h = harness()
    const me = await h.guest('save_knight')
    const profile = createDefaultProfile('local_id', 'save_knight')
    profile.gold = 960
    profile.clearedChapters = ['ch1', 'ch2']
    profile.knights.red.level = 6
    profile.stageBests = { ch1: { score: 8_100, timeMs: 71_000 } }
    profile.updatedAt = START

    const saved = await h.call('/api/profile', { method: 'POST', token: me.token, body: { profile } })
    expect(saved.status).toBe(200)
    const loaded = (await (await h.call('/api/profile', { token: me.token })).json()) as {
      profile: typeof profile
    }
    expect(loaded.profile.playerId).toBe(me.playerId)
    expect(loaded.profile.gold).toBe(960)
    expect(loaded.profile.clearedChapters).toEqual(['ch1', 'ch2'])
    expect(loaded.profile.knights.red.level).toBe(6)
    expect(loaded.profile.stageBests.ch1).toEqual({ score: 8_100, timeMs: 71_000 })
  })

  it('never lets a stale copy erase progress saved from elsewhere', async () => {
    const h = harness()
    const me = await h.guest('two_devices')
    const ahead = createDefaultProfile('x', 'two_devices')
    ahead.clearedChapters = ['ch1', 'ch2', 'ch3']
    ahead.unlockedKnights.push('pink')
    ahead.knights.blue.level = 9
    ahead.arenaWins = 4
    ahead.gold = 300
    ahead.updatedAt = START
    await h.call('/api/profile', { method: 'POST', token: me.token, body: { profile: ahead } })

    const stale = createDefaultProfile('x', 'two_devices')
    stale.clearedChapters = ['ch1']
    stale.gold = 50
    stale.updatedAt = START + 5_000 // spent gold later on another device
    const res = (await (
      await h.call('/api/profile', { method: 'POST', token: me.token, body: { profile: stale } })
    ).json()) as { profile: typeof ahead }
    expect(res.profile.clearedChapters).toEqual(['ch1', 'ch2', 'ch3'])
    expect(res.profile.unlockedKnights).toContain('pink')
    expect(res.profile.knights.blue.level).toBe(9)
    expect(res.profile.arenaWins).toBe(4)
    // Gold is spendable: the copy changed last wins.
    expect(res.profile.gold).toBe(50)
  })

  it('lets a guest resume the same identity after a reload', async () => {
    const h = harness()
    const first = await h.guest('knight_ab12')
    await h.post(first.token, stageScoreBoard('ch1'), 2_000)
    const again = await h.guest('knight_ab12', undefined, first.token)
    expect(again.playerId).toBe(first.playerId)
    expect(again.token).toBe(first.token)
    const data = await h.board(stageScoreBoard('ch1'), again.token)
    expect(data.me).toEqual({ rank: 1, score: 2_000 })

    const forged = await h.guest('knight_zz99', undefined, 'fbs_not-a-real-session')
    expect(forged.playerId).not.toBe(first.playerId)
  })
})
