import { describe, expect, it } from 'bun:test'
import { createApp, type WorkerEnv } from '../src/worker/index'
import {
  FREEBUFF_GAME_TOKEN_ISSUER,
  FREEBUFF_GAME_TOKEN_TYP,
  type PublicRsaJwk,
} from '../src/worker/verify-game-token'

const TEST_ORIGIN = 'http://127.0.0.1:5185'
const PROD_ORIGIN = 'https://knightfall.freebuff.site'
const OTHER_SITE_ORIGIN = 'https://metro-mogul.freebuff.site'

function makeEnv(overrides: Partial<WorkerEnv> = {}): WorkerEnv {
  return {
    APP_ORIGIN: TEST_ORIGIN,
    ...overrides,
  }
}

function toB64Url(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]!)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

async function makeSignedBridgeToken(aud: string, kid = 'kf-k1') {
  const pair = await crypto.subtle.generateKey(
    {
      name: 'RSASSA-PKCS1-v1_5',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256',
    },
    true,
    ['sign', 'verify'],
  )
  const pub = (await crypto.subtle.exportKey('jwk', pair.publicKey)) as PublicRsaJwk
  const publicJwk: PublicRsaJwk = { kty: 'RSA', kid, use: 'sig', alg: 'RS256', n: pub.n, e: pub.e }
  const signForAud = async (targetAud: string) => {
    const nowSec = Math.floor(Date.now() / 1000)
    const head = toB64Url(
      new TextEncoder().encode(JSON.stringify({ alg: 'RS256', typ: FREEBUFF_GAME_TOKEN_TYP, kid })),
    )
    const body = toB64Url(
      new TextEncoder().encode(
        JSON.stringify({
          iss: FREEBUFF_GAME_TOKEN_ISSUER,
          aud: targetAud,
          sub: 'pairwiseSub_Knight001',
          postId: '11111111-1111-4111-8111-111111111111',
          handle: 'sir_victor',
          name: 'Sir Victor',
          iat: nowSec - 10,
          exp: nowSec + 890,
        }),
      ),
    )
    const input = new TextEncoder().encode(`${head}.${body}`)
    const buf = new Uint8Array(new ArrayBuffer(input.byteLength))
    buf.set(input)
    const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, buf)
    return `${head}.${body}.${toB64Url(new Uint8Array(sig))}`
  }
  return {
    token: await signForAud(aud),
    signForAud,
    jwks: { keys: [publicJwk] },
  }
}

describe('Knightfall Worker API Auth, Framing Headers & Validation', () => {
  const app = createApp()

  it('returns healthy status and iframe-safe CSP without X-Frame-Options', async () => {
    const res = await app.fetch(new Request(`${TEST_ORIGIN}/healthz`), makeEnv())
    expect(res.status).toBe(200)
    expect(res.headers.get('x-frame-options')).toBeNull()
    expect(res.headers.get('content-security-policy')).toContain('frame-ancestors')
    expect(res.headers.get('content-security-policy')).toContain('https://freebuff.com')
    const data = (await res.json()) as { ok: boolean; gameId: string }
    expect(data.ok).toBe(true)
    expect(data.gameId).toBe('knightfall')
  })

  it('mints Bearer session tokens via POST /api/session and enforces Bearer auth on protected routes', async () => {
    const env = makeEnv()

    // Unauthenticated write refused with 401
    const unauth = await app.fetch(
      new Request(`${TEST_ORIGIN}/api/leaderboard`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: TEST_ORIGIN },
        body: JSON.stringify({ board: 'stage-ch1', score: 1500 }),
      }),
      env,
    )
    expect(unauth.status).toBe(401)

    // Cross-origin POST refused with 403
    const xorigin = await app.fetch(
      new Request(`${TEST_ORIGIN}/api/session`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' },
        body: JSON.stringify({ handle: 'attacker' }),
      }),
      env,
    )
    expect(xorigin.status).toBe(403)

    // Same-origin POST /api/session mints valid Bearer token (no cookies needed!)
    const sessRes = await app.fetch(
      new Request(`${TEST_ORIGIN}/api/session`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: TEST_ORIGIN },
        body: JSON.stringify({ handle: 'sir_victor', displayName: 'Sir Victor' }),
      }),
      env,
    )
    expect(sessRes.status).toBe(200)
    const session = (await sessRes.json()) as {
      token: string
      handle: string
      playerId: string
      authenticated: boolean
    }
    expect(session.token.startsWith('fbs_')).toBe(true)
    expect(session.playerId.startsWith('guest:')).toBe(true)
    expect(session.authenticated).toBe(false)
    expect(session.handle).toBe('sir_victor')

    // An out-of-range score is refused outright, never clamped to the board's cap
    const scoreRes = await app.fetch(
      new Request(`${TEST_ORIGIN}/api/leaderboard`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: TEST_ORIGIN,
          Authorization: `Bearer ${session.token}`,
        },
        body: JSON.stringify({ board: 'stage-ch1', score: 99_999_999 }),
      }),
      env,
    )
    expect(scoreRes.status).toBe(400)

    // Feedback & Telemetry succeed with Bearer token
    const fbRes = await app.fetch(
      new Request(`${TEST_ORIGIN}/api/feedback`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: TEST_ORIGIN,
          Authorization: `Bearer ${session.token}`,
        },
        body: JSON.stringify({
          context: 'level:ch1',
          vote: 'up',
          tags: ['Awesome!', 'Great boss'],
          note: 'Love the sawblade mace!',
        }),
      }),
      env,
    )
    expect(fbRes.status).toBe(200)

    const telRes = await app.fetch(
      new Request(`${TEST_ORIGIN}/api/telemetry`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: TEST_ORIGIN,
          Authorization: `Bearer ${session.token}`,
        },
        body: JSON.stringify({
          sessionId: 'sess-123',
          events: [{ name: 'human_style', at: Date.now(), data: { avgCombo: 14, parryRate: 0.4 } }],
        }),
      }),
      env,
    )
    expect(telRes.status).toBe(200)
  })

  it('validates room names on POST /api/realtime/ticket and lists public rooms without invented players', async () => {
    const fakeRealtime = {
      idFromName: () => 'hub',
      get: () => ({
        fetch: async () =>
          Response.json({
            ticket: 'a'.repeat(64),
            expiresAt: Date.now() + 30_000,
            websocketUrl: 'ws://127.0.0.1:8788/.well-known/freebuff/realtime?ticket=abc',
          }),
      }),
    } as unknown as DurableObjectNamespace

    const env = makeEnv({ REALTIME: fakeRealtime })
    const sess = (await (
      await app.fetch(
        new Request(`${TEST_ORIGIN}/api/session`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Origin: TEST_ORIGIN },
          body: JSON.stringify({ handle: 'knight_test' }),
        }),
        env,
      )
    ).json()) as { token: string }

    // Bad room name rejected with 400
    const badRoom = await app.fetch(
      new Request(`${TEST_ORIGIN}/api/realtime/ticket`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: TEST_ORIGIN,
          Authorization: `Bearer ${sess.token}`,
        },
        body: JSON.stringify({ room: 'bad room!!' }),
      }),
      env,
    )
    expect(badRoom.status).toBe(400)

    // Valid friend room code accepted and loopback WS URL rewritten cleanly
    const goodRoom = await app.fetch(
      new Request(`${TEST_ORIGIN}/api/realtime/ticket`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: TEST_ORIGIN,
          Authorization: `Bearer ${sess.token}`,
        },
        body: JSON.stringify({ room: 'room-K7M2', mode: 'coop', level: 'ch2' }),
      }),
      env,
    )
    expect(goodRoom.status).toBe(200)
    const ticket = (await goodRoom.json()) as { websocketUrl: string }
    expect(ticket.websocketUrl).toContain('ws://127.0.0.1:5185/.well-known/freebuff/realtime')

    // The four public rooms are listed, but nobody is claimed to be in them
    const rooms = (await (await app.fetch(new Request(`${TEST_ORIGIN}/api/rooms`), env)).json()) as {
      rooms: Array<{ players: number; bots: number }>
    }
    expect(rooms.rooms.length).toBeGreaterThanOrEqual(4)
    expect(rooms.rooms.every((r) => r.players === 0 && r.bots === 0)).toBe(true)

    // Leaderboards hold only real scores: with no database there are none, and no seeded rows
    const lb = (await (
      await app.fetch(new Request(`${TEST_ORIGIN}/api/leaderboard?board=stage-ch1`), env)
    ).json()) as { entries: unknown[] }
    expect(lb.entries).toEqual([])
    const unknownBoard = await app.fetch(new Request(`${TEST_ORIGIN}/api/leaderboard?board=global`), env)
    expect(unknownBoard.status).toBe(400)

    const metrics = (await (
      await app.fetch(
        new Request(`${TEST_ORIGIN}/api/admin/metrics`, { headers: { 'x-metrics-secret': 'metrics-secret' } }),
        { ...env, METRICS_SECRET: 'metrics-secret' },
      )
    ).json()) as { gameId: string }
    expect(metrics.gameId).toBe('knightfall')
  })

  it('answers GET /api/admin/metrics only when METRICS_SECRET is set and x-metrics-secret matches it', async () => {
    const read = (env: WorkerEnv, secret?: string) =>
      app.fetch(
        new Request(`${TEST_ORIGIN}/api/admin/metrics`, {
          headers: secret ? { 'x-metrics-secret': secret } : {},
        }),
        env,
      )

    const unset = makeEnv()
    expect((await read(unset)).status).toBe(401)
    expect((await read(unset, 'anything')).status).toBe(401)

    const env = makeEnv({ METRICS_SECRET: 'metrics-secret' })
    expect((await read(env)).status).toBe(401)
    expect((await read(env, 'wrong-secret')).status).toBe(401)
    expect((await read(env, 'metrics-secre')).status).toBe(401)
    const ok = await read(env, 'metrics-secret')
    expect(ok.status).toBe(200)
    expect(((await ok.json()) as { gameId: string }).gameId).toBe('knightfall')
  })

  it('cryptographically verifies RS256 bridge JWTs locked strictly to knightfall origin and rejects forged/other-site tokens', async () => {
    const valid = await makeSignedBridgeToken(PROD_ORIGIN)
    const otherSiteToken = await valid.signForAud(OTHER_SITE_ORIGIN)
    const prodApp = createApp({ jwks: valid.jwks })
    const prodEnv: WorkerEnv = { APP_ORIGIN: PROD_ORIGIN }

    // Valid RS256 token for knightfall exchanges cleanly into an authenticated fb: session.
    const okRes = await prodApp.fetch(
      new Request(`${PROD_ORIGIN}/api/session`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: PROD_ORIGIN },
        body: JSON.stringify({ bridgeToken: valid.token }),
      }),
      prodEnv,
    )
    expect(okRes.status).toBe(200)
    const okData = (await okRes.json()) as {
      playerId: string
      handle: string
      authenticated: boolean
      token: string
    }
    expect(okData.playerId).toBe('fb:pairwiseSub_Knight001')
    expect(okData.handle).toBe('sir_victor')
    expect(okData.authenticated).toBe(true)
    expect(okData.token.startsWith('fbs_')).toBe(true)

    // Valid RS256 token signed by the SAME Freebuff key for ANOTHER game (metro-mogul) MUST be rejected with 401.
    const wrongSiteRes = await prodApp.fetch(
      new Request(`${PROD_ORIGIN}/api/session`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: PROD_ORIGIN },
        body: JSON.stringify({ bridgeToken: otherSiteToken }),
      }),
      prodEnv,
    )
    expect(wrongSiteRes.status).toBe(401)

    // Unsigned/forged bridge token MUST be rejected with 401.
    const forgedRes = await prodApp.fetch(
      new Request(`${PROD_ORIGIN}/api/session`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: PROD_ORIGIN },
        body: JSON.stringify({
          bridgeToken: 'eyJhbGciOiJub25lIiwidHlwIjoiZmItZ2FtZStqd3QifQ.eyJzdWIiOiJmYWtlIn0.sig',
        }),
      }),
      prodEnv,
    )
    expect(forgedRes.status).toBe(401)
  })
})
