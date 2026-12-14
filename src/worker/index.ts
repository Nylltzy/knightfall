import { Hono } from 'hono'
import { createRealtimeTicket } from '../../freebuff-realtime/server.js'
import { KNIGHTS } from '../game/data/knights'
import { resolveBoard, type BoardDef } from '../game/leaderboards'
import { absorbGuestProfile, createDefaultProfile, hasProgress, mergeProfile } from '../game/profile'
import type { PlayerProfile } from '../game/types'
import {
  FREEBUFF_FRAME_ANCESTORS_CSP,
  createGameSessionStore,
  isLoopbackRequest,
  isSameOriginWrite,
  resolveExpectedOrigin,
  type GameSessionUser,
  type JwkSet,
} from './verify-game-token'

export interface WorkerEnv {
  ASSETS?: Fetcher
  DB?: D1Database
  REALTIME?: DurableObjectNamespace
  APP_ORIGIN?: string
  METRICS_SECRET?: string
}

type AppContext = {
  Bindings: WorkerEnv
  Variables: { user: GameSessionUser | null }
}

const REALTIME_PATH = '/.well-known/freebuff/realtime'
const ROOM_REGEX = /^(public-[1-8]|room-[A-Z0-9]{4,8}|world-[a-z0-9-]{2,24})$/
const FRAME_ANCESTORS_CSP = FREEBUFF_FRAME_ANCESTORS_CSP

/** A player may post to one board at most once per this many ms (a stage or match takes longer). */
const SCORE_BOARD_INTERVAL_MS = 8_000
/** And at most this many score posts per minute across all boards. */
const SCORE_POSTS_PER_MINUTE = 20
const LEADERBOARD_PAGE = 10

const initializedDbs = new WeakMap<D1Database, Promise<unknown>>()

function ensureDb(db: D1Database): Promise<unknown> {
  let pending = initializedDbs.get(db)
  if (!pending) {
    pending = db
      .batch([
        db.prepare(
          'CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, player_id TEXT NOT NULL, handle TEXT NOT NULL, display_name TEXT NOT NULL, authenticated INTEGER NOT NULL DEFAULT 0, expires_at INTEGER NOT NULL)',
        ),
        db.prepare(
          'CREATE TABLE IF NOT EXISTS profiles (player_id TEXT PRIMARY KEY, handle TEXT NOT NULL, data TEXT NOT NULL, updated_at INTEGER NOT NULL)',
        ),
        db.prepare(
          'CREATE TABLE IF NOT EXISTS scores (id INTEGER PRIMARY KEY AUTOINCREMENT, board TEXT NOT NULL, player_id TEXT NOT NULL, handle TEXT NOT NULL, display_name TEXT NOT NULL, score INTEGER NOT NULL, meta TEXT, created_at INTEGER NOT NULL)',
        ),
        db.prepare(
          'CREATE INDEX IF NOT EXISTS scores_board_idx ON scores(board, score DESC, created_at DESC)',
        ),
        db.prepare('CREATE INDEX IF NOT EXISTS scores_player_idx ON scores(board, player_id)'),
        db.prepare(
          'CREATE TABLE IF NOT EXISTS guest_claims (guest_player_id TEXT PRIMARY KEY, account_player_id TEXT NOT NULL, claimed_at INTEGER NOT NULL)',
        ),
        db.prepare(
          'CREATE TABLE IF NOT EXISTS score_rate (player_id TEXT NOT NULL, board TEXT NOT NULL, window_start INTEGER NOT NULL, count INTEGER NOT NULL, last_at INTEGER NOT NULL, PRIMARY KEY (player_id, board))',
        ),
        db.prepare(
          'CREATE TABLE IF NOT EXISTS rooms (room TEXT PRIMARY KEY, mode TEXT NOT NULL, level TEXT NOT NULL, players INTEGER NOT NULL, bots INTEGER NOT NULL, updated_at INTEGER NOT NULL)',
        ),
        db.prepare(
          'CREATE TABLE IF NOT EXISTS feedback (id INTEGER PRIMARY KEY AUTOINCREMENT, player_id TEXT NOT NULL, context TEXT NOT NULL, vote TEXT NOT NULL, tags TEXT NOT NULL, note TEXT NOT NULL, created_at INTEGER NOT NULL)',
        ),
        db.prepare(
          'CREATE TABLE IF NOT EXISTS telemetry_events (id INTEGER PRIMARY KEY AUTOINCREMENT, session_id TEXT NOT NULL, player_id TEXT NOT NULL, name TEXT NOT NULL, data TEXT NOT NULL, created_at INTEGER NOT NULL)',
        ),
        db.prepare(
          'CREATE INDEX IF NOT EXISTS telemetry_name_idx ON telemetry_events(name, created_at DESC)',
        ),
      ])
      .catch((err) => {
        initializedDbs.delete(db)
        throw err
      })
    initializedDbs.set(db, pending)
  }
  return pending
}

function applyFramingHeaders(res: Response): Response {
  const headers = new Headers(res.headers)
  // NEVER send X-Frame-Options: DENY or SAMEORIGIN!
  headers.delete('X-Frame-Options')
  headers.set('Content-Security-Policy', FRAME_ANCESTORS_CSP)
  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  })
}

/** False unless the secret is set and matches; compared as SHA-256 digests, in constant time. */
async function metricsSecretMatches(
  provided: string | null | undefined,
  secret: string | undefined,
): Promise<boolean> {
  if (!secret || !provided) return false
  const encoder = new TextEncoder()
  const [a, b] = await Promise.all([
    crypto.subtle.digest('SHA-256', encoder.encode(provided)),
    crypto.subtle.digest('SHA-256', encoder.encode(secret)),
  ])
  const x = new Uint8Array(a)
  const y = new Uint8Array(b)
  let diff = 0
  for (let i = 0; i < x.length; i++) diff |= x[i]! ^ y[i]!
  return diff === 0
}

type ScoreMeta = { knightId?: string; level?: number }

function sanitizeScoreMeta(raw: unknown): ScoreMeta {
  const meta: ScoreMeta = {}
  if (!raw || typeof raw !== 'object') return meta
  const m = raw as Record<string, unknown>
  if (typeof m.knightId === 'string' && Object.hasOwn(KNIGHTS, m.knightId)) meta.knightId = m.knightId
  const level = Number(m.level)
  if (Number.isInteger(level) && level >= 1 && level <= 99) meta.level = level
  return meta
}

function parseScoreMeta(raw: string | null): ScoreMeta {
  try {
    return sanitizeScoreMeta(raw ? JSON.parse(raw) : null)
  } catch {
    return {}
  }
}

/** The SQL aggregate that picks a player's best on this board. */
function bestOf(def: BoardDef): 'MIN' | 'MAX' {
  return def.kind === 'low' ? 'MIN' : 'MAX'
}

async function readPlayerBest(db: D1Database, def: BoardDef, playerId: string): Promise<number | null> {
  const row = await db
    .prepare(`SELECT ${bestOf(def)}(score) AS best FROM scores WHERE board = ? AND player_id = ?`)
    .bind(def.id, playerId)
    .first<{ best: number | null }>()
  return row?.best ?? null
}

/** 1 + the number of players whose best beats `value`, so tied players share a rank. */
async function rankOf(db: D1Database, def: BoardDef, value: number): Promise<number> {
  const beats = def.kind === 'low' ? '<' : '>'
  const row = await db
    .prepare(
      `SELECT COUNT(*) AS n FROM (SELECT ${bestOf(def)}(score) AS best FROM scores WHERE board = ? GROUP BY player_id) WHERE best ${beats} ?`,
    )
    .bind(def.id, value)
    .first<{ n: number }>()
  return (row?.n ?? 0) + 1
}

/** Records a score post, or returns false when the player is posting too often. */
async function allowScorePost(db: D1Database, playerId: string, board: string, nowMs: number): Promise<boolean> {
  const rows = await db
    .prepare('SELECT board, window_start, count, last_at FROM score_rate WHERE player_id = ? AND board IN (?, ?)')
    .bind(playerId, board, '*')
    .all<{ board: string; window_start: number; count: number; last_at: number }>()
  const sameBoard = rows.results.find((r) => r.board === board)
  if (sameBoard && nowMs - sameBoard.last_at < SCORE_BOARD_INTERVAL_MS) return false
  const all = rows.results.find((r) => r.board === '*')
  const windowOpen = Boolean(all && nowMs - all.window_start < 60_000)
  if (all && windowOpen && all.count >= SCORE_POSTS_PER_MINUTE) return false
  const upsert =
    'INSERT OR REPLACE INTO score_rate (player_id, board, window_start, count, last_at) VALUES (?, ?, ?, ?, ?)'
  await db.batch([
    db.prepare(upsert).bind(playerId, board, nowMs, 1, nowMs),
    db
      .prepare(upsert)
      .bind(playerId, '*', all && windowOpen ? all.window_start : nowMs, all && windowOpen ? all.count + 1 : 1, nowMs),
  ])
  return true
}

function parseStoredProfile(raw: string | undefined): Partial<PlayerProfile> | null {
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as unknown
    return parsed && typeof parsed === 'object' ? (parsed as Partial<PlayerProfile>) : null
  } catch {
    return null
  }
}

/**
 * Moves a guest's leaderboard rows onto the account that claimed it: on each board the account
 * keeps the better of the two bests (or, on a total board, the sum), then the guest rows go.
 */
async function moveGuestScores(
  db: D1Database,
  guestId: string,
  account: { playerId: string; handle: string },
  nowMs: number,
): Promise<number> {
  const rows = await db
    .prepare('SELECT board, score, meta FROM scores WHERE player_id = ?')
    .bind(guestId)
    .all<{ board: string; score: number; meta: string | null }>()
  if (rows.results.length === 0) return 0
  const byBoard = new Map<string, { def: BoardDef; best: number; meta: string | null }>()
  for (const r of rows.results) {
    // Boards no longer listed (an old day's Daily Gauntlet, pre-Knight Conquest boards) keep their highest.
    const def = resolveBoard(r.board, nowMs) ?? { id: r.board, kind: 'high', unit: 'points', min: 0, max: Infinity }
    const seen = byBoard.get(r.board)
    const better = !seen || (def.kind === 'low' ? r.score < seen.best : r.score > seen.best)
    if (better) byBoard.set(r.board, { def, best: r.score, meta: r.meta })
  }
  const statements: D1PreparedStatement[] = []
  for (const [board, guest] of byBoard) {
    const mine = await readPlayerBest(db, guest.def, account.playerId)
    const best =
      guest.def.kind === 'total'
        ? (mine ?? 0) + guest.best
        : mine === null || (guest.def.kind === 'low' ? guest.best < mine : guest.best > mine)
          ? guest.best
          : mine
    if (best === mine) continue
    statements.push(
      db.prepare('DELETE FROM scores WHERE board = ? AND player_id = ?').bind(board, account.playerId),
      db
        .prepare(
          'INSERT INTO scores (board, player_id, handle, display_name, score, meta, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        )
        .bind(board, account.playerId, account.handle, account.handle, best, guest.meta ?? '{}', nowMs),
    )
  }
  statements.push(db.prepare('DELETE FROM scores WHERE player_id = ?').bind(guestId))
  await db.batch(statements)
  return rows.results.length
}

export interface CreateAppOptions {
  jwks?: JwkSet
  fetchImpl?: typeof fetch
  nowMs?: () => number
}

export function createApp(options?: CreateAppOptions) {
  const app = new Hono<AppContext>()
  const sessionStore = createGameSessionStore({
    guestPrefix: 'knight',
    jwks: options?.jwks,
    fetchImpl: options?.fetchImpl,
    nowMs: options?.nowMs,
  })
  const now = () => options?.nowMs?.() ?? Date.now()

  // Ensure every API response has framing headers & no-store cache control
  app.use('*', async (c, next) => {
    await next()
    c.header('Content-Security-Policy', FRAME_ANCESTORS_CSP)
  })

  app.get('/healthz', (c) => {
    return c.json({
      ok: true,
      gameId: 'knightfall',
      version: '1.0.0',
      realtime: Boolean(c.env?.REALTIME),
      db: Boolean(c.env?.DB),
    })
  })

  // Loopback WebSocket proxy for local dev (matches bedwars worker pattern)
  app.get(REALTIME_PATH, async (c) => {
    if (
      isLoopbackRequest(c.req.raw) &&
      c.env?.REALTIME &&
      c.req.header('upgrade')?.toLowerCase() === 'websocket'
    ) {
      return c.env.REALTIME.get(c.env.REALTIME.idFromName('hub')).fetch(c.req.raw)
    }
    return c.json({ error: 'Realtime upgrade unavailable.' }, 404)
  })

  // Bearer authentication middleware for /api/* (NO cookie dependency for cross-origin iframes!)
  app.use('/api/*', async (c, next) => {
    c.header('Cache-Control', 'private, no-store')
    const expectedOrigin = resolveExpectedOrigin(c.req.raw, c.env)
    if (c.req.method !== 'GET' && !isSameOriginWrite(c.req.raw, expectedOrigin)) {
      return c.json({ error: 'Cross-origin request refused.' }, 403)
    }

    if (c.env?.DB) {
      await ensureDb(c.env.DB)
    }

    const user = await sessionStore.authenticateRequest(c.req.raw, expectedOrigin, c.env?.DB)
    c.set('user', user)
    await next()
  })

  app.post('/api/session', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      bridgeToken?: string
      handle?: string
      displayName?: string
      resumeToken?: string
    }

    const expectedOrigin = resolveExpectedOrigin(c.req.raw, c.env)
    const issued = await sessionStore.issueSession(
      {
        bridgeToken: typeof body.bridgeToken === 'string' ? body.bridgeToken : undefined,
        handle: typeof body.handle === 'string' ? body.handle : undefined,
        displayName: typeof body.displayName === 'string' ? body.displayName : undefined,
        resumeToken: typeof body.resumeToken === 'string' ? body.resumeToken : undefined,
      },
      expectedOrigin,
      c.env?.DB,
    )
    if (!issued.ok) {
      return c.json({ error: issued.error }, issued.status)
    }

    return c.json({
      playerId: issued.user.playerId,
      handle: issued.user.handle,
      displayName: issued.user.displayName,
      authenticated: issued.user.authenticated,
      token: issued.token,
    })
  })

  app.post('/api/realtime/ticket', async (c) => {
    const user = c.get('user')
    if (!user) return c.json({ error: 'Authorization Bearer token required.' }, 401)
    if (!c.env?.REALTIME) {
      return c.json({ error: 'Realtime unavailable in this environment.' }, 503)
    }

    const body = (await c.req.json().catch(() => null)) as {
      room?: string
      mode?: string
      level?: string
    } | null
    if (!body || typeof body.room !== 'string' || !ROOM_REGEX.test(body.room)) {
      return c.json({ error: 'Invalid room name.' }, 400)
    }

    const origin = resolveExpectedOrigin(c.req.raw, c.env)
    if (!origin) {
      return c.json({ error: 'Untrusted site origin.' }, 403)
    }
    let ticket: { websocketUrl: string; ticket: string; expiresAt: number }
    try {
      ticket = (await createRealtimeTicket(c.env, {
        room: body.room,
        userId: user.playerId,
        origin,
        publish: true,
        presence: true,
      })) as { websocketUrl: string; ticket: string; expiresAt: number }
    } catch {
      return c.json({ error: 'Realtime is temporarily unavailable. Try again shortly.' }, 503)
    }

    if (isLoopbackRequest(c.req.raw)) {
      const sock = new URL(ticket.websocketUrl)
      const appUrl = new URL(origin)
      sock.protocol = appUrl.protocol === 'https:' ? 'wss:' : 'ws:'
      sock.host = appUrl.host
      ticket.websocketUrl = sock.href
    }

    // Record public room heartbeat in D1 so GET /api/rooms stays live
    if (c.env.DB && body.room.startsWith('public-')) {
      const mode = typeof body.mode === 'string' ? body.mode.slice(0, 24) : 'coop'
      const level = typeof body.level === 'string' ? body.level.slice(0, 24) : 'ch1'
      await c.env.DB.prepare(
        'INSERT OR REPLACE INTO rooms (room, mode, level, players, bots, updated_at) VALUES (?, ?, ?, 1, 0, ?)',
      )
        .bind(body.room, mode, level, Date.now())
        .run()
    }

    return c.json(ticket)
  })

  app.get('/api/rooms', async (c) => {
    const liveRooms: Array<{
      room: string
      mode: string
      level: string
      players: number
      bots: number
      maxPlayers: number
      updatedAt: number
    }> = []

    if (c.env?.DB) {
      const rows = await c.env.DB.prepare(
        'SELECT room, mode, level, players, bots, updated_at FROM rooms WHERE updated_at > ? ORDER BY updated_at DESC LIMIT 8',
      )
        .bind(now() - 300_000)
        .all<{
          room: string
          mode: string
          level: string
          players: number
          bots: number
          updated_at: number
        }>()
      for (const r of rows.results) {
        liveRooms.push({
          room: r.room,
          mode: r.mode,
          level: r.level,
          players: r.players,
          bots: r.bots,
          maxPlayers: 4,
          updatedAt: r.updated_at,
        })
      }
    }

    // The four public rooms are always listed so anyone can open one; a room nobody has joined in
    // the last five minutes shows zero players.
    const seen = new Set(liveRooms.map((r) => r.room))
    const defaults = [
      { room: 'public-1', mode: 'coop', level: 'ch1', players: 0, bots: 0, maxPlayers: 4, updatedAt: 0 },
      { room: 'public-2', mode: 'coop', level: 'ch2', players: 0, bots: 0, maxPlayers: 4, updatedAt: 0 },
      { room: 'public-3', mode: 'arena_ffa', level: 'arena', players: 0, bots: 0, maxPlayers: 4, updatedAt: 0 },
      { room: 'public-4', mode: 'daily_gauntlet', level: 'daily', players: 0, bots: 0, maxPlayers: 4, updatedAt: 0 },
    ]
    for (const d of defaults) {
      if (!seen.has(d.room)) liveRooms.push(d)
    }

    return c.json({ rooms: liveRooms })
  })

  app.get('/api/leaderboard', async (c) => {
    const def = resolveBoard(c.req.query('board') ?? '', now())
    if (!def) return c.json({ error: 'Unknown leaderboard.' }, 400)
    const limit = Math.max(1, Math.min(25, Math.round(Number(c.req.query('limit')) || LEADERBOARD_PAGE)))
    const user = c.get('user')
    const db = c.env?.DB
    const empty = { board: def.id, kind: def.kind, unit: def.unit, entries: [], me: null }
    if (!db) return c.json(empty)

    const rows = await db
      .prepare(
        `SELECT player_id, handle, ${bestOf(def)}(score) AS best, meta, created_at FROM scores WHERE board = ? GROUP BY player_id ORDER BY best ${def.kind === 'low' ? 'ASC' : 'DESC'}, created_at ASC LIMIT ?`,
      )
      .bind(def.id, limit)
      .all<{ player_id: string; handle: string; best: number; meta: string | null; created_at: number }>()

    let rank = 0
    let prev: number | null = null
    const entries = rows.results.map((r, idx) => {
      if (r.best !== prev) rank = idx + 1
      prev = r.best
      const meta = parseScoreMeta(r.meta)
      return {
        rank,
        handle: r.handle,
        score: r.best,
        knightId: meta.knightId ?? null,
        level: meta.level ?? null,
        isMe: user?.playerId === r.player_id,
      }
    })

    let me: { rank: number; score: number } | null = null
    if (user) {
      const best = await readPlayerBest(db, def, user.playerId)
      if (best !== null) me = { rank: await rankOf(db, def, best), score: best }
    }
    return c.json({ ...empty, entries, me })
  })

  app.post('/api/leaderboard', async (c) => {
    const user = c.get('user')
    if (!user) return c.json({ error: 'Authorization Bearer token required.' }, 401)
    const body = (await c.req.json().catch(() => null)) as {
      board?: unknown
      score?: unknown
      meta?: unknown
    } | null
    const nowMs = now()
    const def = typeof body?.board === 'string' ? resolveBoard(body.board, nowMs) : null
    if (!body || !def) return c.json({ error: 'Unknown leaderboard.' }, 400)
    const value = typeof body.score === 'number' ? Math.round(body.score) : Number.NaN
    // Out-of-range scores are refused, not clamped: clamping would hand a tampered client the cap.
    if (!Number.isFinite(value) || value < def.min || value > def.max) {
      return c.json({ error: 'Score out of range for this leaderboard.' }, 400)
    }
    const db = c.env?.DB
    if (!db) return c.json({ error: 'Leaderboards are unavailable right now.' }, 503)
    if (!(await allowScorePost(db, user.playerId, def.id, nowMs))) {
      return c.json({ error: 'Too many scores at once. Try again in a moment.' }, 429)
    }

    // One row per player per board: their best (or, on a total board, their running total).
    const previous = await readPlayerBest(db, def, user.playerId)
    const best =
      def.kind === 'total'
        ? (previous ?? 0) + value
        : previous === null || (def.kind === 'low' ? value < previous : value > previous)
          ? value
          : previous
    const improved = best !== previous
    if (improved) {
      await db.batch([
        db.prepare('DELETE FROM scores WHERE board = ? AND player_id = ?').bind(def.id, user.playerId),
        db
          .prepare(
            'INSERT INTO scores (board, player_id, handle, display_name, score, meta, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
          )
          // Boards show handles only, so the display-name column stores the handle too.
          .bind(def.id, user.playerId, user.handle, user.handle, best, JSON.stringify(sanitizeScoreMeta(body.meta)), nowMs),
      ])
    }
    return c.json({ ok: true, board: def.id, best, improved, rank: await rankOf(db, def, best) })
  })

  app.get('/api/profile', async (c) => {
    const user = c.get('user')
    if (!user) return c.json({ error: 'Authorization Bearer token required.' }, 401)
    if (!c.env?.DB) return c.json({ profile: null })
    const row = await c.env.DB.prepare('SELECT data FROM profiles WHERE player_id = ?')
      .bind(user.playerId)
      .first<{ data: string }>()
    return c.json({ profile: parseStoredProfile(row?.data) })
  })

  app.post('/api/profile', async (c) => {
    const user = c.get('user')
    if (!user) return c.json({ error: 'Authorization Bearer token required.' }, 401)
    const body = (await c.req.json().catch(() => null)) as { profile?: unknown } | null
    if (!body || !body.profile || typeof body.profile !== 'object' || Array.isArray(body.profile)) {
      return c.json({ error: 'Invalid profile payload.' }, 400)
    }
    if (JSON.stringify(body.profile).length > 32_768) {
      return c.json({ error: 'Profile payload too large.' }, 413)
    }
    const db = c.env?.DB
    if (!db) return c.json({ error: 'Saving is unavailable right now.' }, 503)

    // Merge with the stored copy instead of overwriting it, so a stale device or tab can never
    // erase progress made elsewhere.
    const row = await db.prepare('SELECT data FROM profiles WHERE player_id = ?')
      .bind(user.playerId)
      .first<{ data: string }>()
    const fresh = createDefaultProfile(user.playerId, user.handle, user.displayName)
    const stored = mergeProfile(fresh, parseStoredProfile(row?.data))
    const merged: PlayerProfile = {
      ...mergeProfile(stored, body.profile as Partial<PlayerProfile>),
      playerId: user.playerId,
      handle: user.handle,
      displayName: user.displayName,
    }
    await db.prepare(
      'INSERT OR REPLACE INTO profiles (player_id, handle, data, updated_at) VALUES (?, ?, ?, ?)',
    )
      .bind(user.playerId, user.handle, JSON.stringify(merged), now())
      .run()
    return c.json({ ok: true, profile: merged })
  })

  // A guest who signs in to Freebuff brings their guest progress and scores to the account. A
  // guest is claimed by one account only; claiming again is harmless (bests and saves merge,
  // and the guest's score rows are already gone).
  app.post('/api/profile/claim-guest', async (c) => {
    const user = c.get('user')
    if (!user) return c.json({ error: 'Authorization Bearer token required.' }, 401)
    if (!user.authenticated) {
      return c.json({ error: 'Sign in to Freebuff to keep guest progress on an account.' }, 403)
    }
    const body = (await c.req.json().catch(() => null)) as {
      guestToken?: unknown
      guestProfile?: unknown
    } | null
    const db = c.env?.DB
    if (!db) return c.json({ error: 'Saving is unavailable right now.' }, 503)
    const nowMs = now()
    const expectedOrigin = resolveExpectedOrigin(c.req.raw, c.env)

    let guestId: string | null = null
    if (typeof body?.guestToken === 'string' && body.guestToken.startsWith('fbs_')) {
      const guest = await sessionStore.authenticateRequest(
        new Request(c.req.url, { headers: { Authorization: `Bearer ${body.guestToken}` } }),
        expectedOrigin,
        db,
      )
      if (guest && !guest.authenticated) {
        await db
          .prepare('INSERT OR IGNORE INTO guest_claims (guest_player_id, account_player_id, claimed_at) VALUES (?, ?, ?)')
          .bind(guest.playerId, user.playerId, nowMs)
          .run()
        const owner = await db
          .prepare('SELECT account_player_id FROM guest_claims WHERE guest_player_id = ?')
          .bind(guest.playerId)
          .first<{ account_player_id: string }>()
        if (owner?.account_player_id === user.playerId) guestId = guest.playerId
      }
    }

    const accountRow = await db.prepare('SELECT data FROM profiles WHERE player_id = ?')
      .bind(user.playerId)
      .first<{ data: string }>()
    let merged = mergeProfile(
      createDefaultProfile(user.playerId, user.handle, user.displayName),
      parseStoredProfile(accountRow?.data),
    )
    // Whether the guest brought anything (a save with progress or a score), for the player's note.
    let moved = false
    if (guestId) {
      const guestRow = await db.prepare('SELECT data FROM profiles WHERE player_id = ?')
        .bind(guestId)
        .first<{ data: string }>()
      const guestSave = parseStoredProfile(guestRow?.data)
      merged = absorbGuestProfile(merged, guestSave)
      moved = hasProgress(mergeProfile(createDefaultProfile(), guestSave))
      if ((await moveGuestScores(db, guestId, user, nowMs)) > 0) moved = true
    }
    // The guest's save on this device may hold progress the server never saw.
    const local = body?.guestProfile
    if (local && typeof local === 'object' && !Array.isArray(local) && JSON.stringify(local).length <= 32_768) {
      merged = absorbGuestProfile(merged, local as Partial<PlayerProfile>)
      if (hasProgress(mergeProfile(createDefaultProfile(), local as Partial<PlayerProfile>))) moved = true
    }
    merged = { ...merged, playerId: user.playerId, handle: user.handle, displayName: user.displayName }
    await db.prepare(
      'INSERT OR REPLACE INTO profiles (player_id, handle, data, updated_at) VALUES (?, ?, ?, ?)',
    )
      .bind(user.playerId, user.handle, JSON.stringify(merged), nowMs)
      .run()
    return c.json({ ok: true, claimed: guestId !== null, moved, profile: merged })
  })

  app.post('/api/feedback', async (c) => {
    const user = c.get('user')
    if (!user) return c.json({ error: 'Authorization Bearer token required.' }, 401)
    const body = (await c.req.json().catch(() => null)) as {
      context?: string
      vote?: string
      tags?: string[]
      note?: string
    } | null
    if (
      !body ||
      typeof body.context !== 'string' ||
      (body.vote !== 'up' && body.vote !== 'down')
    ) {
      return c.json({ error: 'Invalid feedback payload.' }, 400)
    }
    const context = body.context.slice(0, 80)
    const tags = Array.isArray(body.tags)
      ? body.tags.filter((t) => typeof t === 'string').slice(0, 8)
      : []
    const note = typeof body.note === 'string' ? body.note.slice(0, 240) : ''

    if (c.env?.DB) {
      await c.env.DB.prepare(
        'INSERT INTO feedback (player_id, context, vote, tags, note, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      )
        .bind(user.playerId, context, body.vote, JSON.stringify(tags), note, Date.now())
        .run()
    }
    return c.json({ ok: true })
  })

  app.post('/api/telemetry', async (c) => {
    const user = c.get('user')
    if (!user) return c.json({ error: 'Authorization Bearer token required.' }, 401)
    const body = (await c.req.json().catch(() => null)) as {
      sessionId?: string
      events?: Array<{ name?: string; at?: number; data?: Record<string, unknown> }>
    } | null
    if (!body || typeof body.sessionId !== 'string' || !Array.isArray(body.events)) {
      return c.json({ error: 'Invalid telemetry payload.' }, 400)
    }

    const sessionId = body.sessionId.slice(0, 64)
    const events = body.events.slice(0, 32)
    if (c.env?.DB && events.length > 0) {
      const stmts = events
        .filter((e) => typeof e.name === 'string')
        .map((e) =>
          c.env!.DB!.prepare(
            'INSERT INTO telemetry_events (session_id, player_id, name, data, created_at) VALUES (?, ?, ?, ?, ?)',
          ).bind(
            sessionId,
            user.playerId,
            String(e.name).slice(0, 48),
            JSON.stringify(e.data ?? {}).slice(0, 1024),
            typeof e.at === 'number' ? e.at : Date.now(),
          ),
        )
      if (stmts.length > 0) await c.env.DB.batch(stmts)
    }

    return c.json({ ok: true, accepted: events.length })
  })

  app.get('/api/admin/metrics', async (c) => {
    if (!(await metricsSecretMatches(c.req.header('x-metrics-secret'), c.env?.METRICS_SECRET))) {
      return c.json({ error: 'Unauthorized metrics request.' }, 401)
    }

    const since = Date.now() - 86_400_000
    if (!c.env?.DB) {
      return c.json({
        gameId: 'knightfall',
        windowHours: 24,
        plays24h: 0,
        uniquePlayers24h: 0,
        feedbackByContext: {},
        levelFunnel: {},
        humanStyleAvg: {},
      })
    }

    await ensureDb(c.env.DB)

    const playsRow = await c.env.DB.prepare(
      "SELECT COUNT(*) AS plays, COUNT(DISTINCT player_id) AS uniques FROM telemetry_events WHERE name = 'session_start' AND created_at >= ?",
    )
      .bind(since)
      .first<{ plays: number; uniques: number }>()

    const fbRows = await c.env.DB.prepare(
      'SELECT context, vote, COUNT(*) AS cnt FROM feedback WHERE created_at >= ? GROUP BY context, vote',
    )
      .bind(since)
      .all<{ context: string; vote: string; cnt: number }>()

    const feedbackByContext: Record<string, { up: number; down: number }> = {}
    for (const r of fbRows.results) {
      feedbackByContext[r.context] ??= { up: 0, down: 0 }
      if (r.vote === 'up') feedbackByContext[r.context]!.up += r.cnt
      else feedbackByContext[r.context]!.down += r.cnt
    }

    const funnelRows = await c.env.DB.prepare(
      "SELECT name, COUNT(*) AS cnt FROM telemetry_events WHERE name IN ('level_start', 'level_complete', 'level_fail') AND created_at >= ? GROUP BY name",
    )
      .bind(since)
      .all<{ name: string; cnt: number }>()

    const levelFunnel: Record<string, number> = {}
    for (const r of funnelRows.results) levelFunnel[r.name] = r.cnt

    return c.json({
      gameId: 'knightfall',
      windowHours: 24,
      plays24h: playsRow?.plays ?? 0,
      uniquePlayers24h: playsRow?.uniques ?? 0,
      feedbackByContext,
      levelFunnel,
    })
  })

  app.notFound(async (c) => {
    if (c.req.path.startsWith('/api/')) {
      return c.json({ error: 'Not found.' }, 404)
    }
    if (c.env?.ASSETS) {
      const assetRes = await c.env.ASSETS.fetch(c.req.raw)
      return applyFramingHeaders(assetRes)
    }
    return c.text('Not found.', 404)
  })

  return app
}

const app = createApp()

export default {
  fetch(request: Request, env: WorkerEnv, ctx: ExecutionContext) {
    return app.fetch(request, env, ctx)
  },
}
