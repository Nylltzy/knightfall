import { describe, expect, it } from 'bun:test'
import { createApp, type WorkerEnv } from '../src/worker/index'
import { createDefaultProfile } from '../src/game/profile'
import type { PlayerProfile } from '../src/game/types'
import {
  FREEBUFF_GAME_TOKEN_ISSUER,
  FREEBUFF_GAME_TOKEN_TYP,
  type PublicRsaJwk,
} from '../src/worker/verify-game-token'
import { createTestD1 } from './d1'

const ORIGIN = 'https://knightfall.freebuff.site'
const START = Date.parse('2026-12-11T12:00:00Z')

function b64url(bytes: Uint8Array): string {
  let s = ''
  for (const b of bytes) s += String.fromCharCode(b)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** A test signing key and a minter for Community-style bridge tokens (never a real key). */
async function testSigner() {
  const pair = await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify'],
  )
  const pub = (await crypto.subtle.exportKey('jwk', pair.publicKey)) as PublicRsaJwk
  const kid = 'kb-test'
  const jwks = { keys: [{ kty: 'RSA', kid, use: 'sig', alg: 'RS256', n: pub.n, e: pub.e } as PublicRsaJwk] }
  const mint = async (claims: { sub: string; handle: string; name: string }, nowMs: number) => {
    const iat = Math.floor(nowMs / 1000) - 5
    const enc = (v: unknown) => b64url(new TextEncoder().encode(JSON.stringify(v)))
    const head = enc({ alg: 'RS256', typ: FREEBUFF_GAME_TOKEN_TYP, kid })
    const body = enc({
      iss: FREEBUFF_GAME_TOKEN_ISSUER,
      aud: ORIGIN,
      postId: '11111111-1111-4111-8111-111111111111',
      iat,
      exp: iat + 600,
      ...claims,
    })
    const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, new TextEncoder().encode(`${head}.${body}`))
    return `${head}.${body}.${b64url(new Uint8Array(sig))}`
  }
  return { jwks, mint }
}

async function harness() {
  const { db, sqlite } = createTestD1()
  const signer = await testSigner()
  let clock = START
  const app = createApp({ jwks: signer.jwks, nowMs: () => clock })
  const env: WorkerEnv = { APP_ORIGIN: ORIGIN, DB: db }
  const call = async (path: string, init?: { method?: string; token?: string; body?: unknown }) => {
    const res = await app.fetch(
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
    return { status: res.status, json: (await res.json()) as Record<string, unknown> }
  }
  const session = async (body: Record<string, unknown>) => {
    const res = await call('/api/session', { method: 'POST', body })
    expect(res.status).toBe(200)
    return res.json as { token: string; playerId: string; handle: string; authenticated: boolean }
  }
  const signIn = async (sub: string, handle: string, name: string) =>
    session({ bridgeToken: await signer.mint({ sub, handle, name }, clock) })
  const post = (token: string, board: string, score: number) =>
    call('/api/leaderboard', { method: 'POST', token, body: { board, score, meta: { knightId: 'red', level: 3 } } })
  const board = async (id: string, token?: string) =>
    (await call(`/api/leaderboard?board=${id}`, { token })).json as {
      entries: Array<{ handle: string; score: number; isMe: boolean }>
      me: { rank: number; score: number } | null
    }
  const advance = (ms: number) => {
    clock += ms
  }
  return { sqlite, call, session, signIn, post, board, advance }
}

describe('Knight Conquest with a Freebuff account', () => {
  it('a bridged session saves and ranks under the Freebuff name', async () => {
    const h = await harness()
    const me = await h.signIn('pairwiseSub_Ada', 'ada_lovelace', 'Ada L.')
    expect(me).toMatchObject({ playerId: 'fb:pairwiseSub_Ada', handle: 'ada_lovelace', authenticated: true })

    const profile = createDefaultProfile('local', 'knight_1234')
    profile.clearedChapters = ['ch1']
    profile.updatedAt = START
    const saved = await h.call('/api/profile', { method: 'POST', token: me.token, body: { profile } })
    expect(saved.status).toBe(200)
    const loaded = (await h.call('/api/profile', { token: me.token })).json.profile as PlayerProfile
    expect(loaded).toMatchObject({ playerId: 'fb:pairwiseSub_Ada', handle: 'ada_lovelace', clearedChapters: ['ch1'] })

    await h.post(me.token, 'stage-ch1', 4_200)
    const data = await h.board('stage-ch1')
    expect(data.entries).toEqual([expect.objectContaining({ handle: 'ada_lovelace', score: 4_200 })])
    // The real name stays private.
    expect(JSON.stringify(data)).not.toContain('Ada L.')
  })

  it("moves a guest's progress and scores to the account once, losing neither side", async () => {
    const h = await harness()
    const guest = await h.session({ handle: 'knight_g001' })
    const guestSave = createDefaultProfile('x', 'knight_g001')
    guestSave.clearedChapters = ['ch1', 'ch2']
    guestSave.knights.red.level = 7
    guestSave.unlockedOrbs.push('bitey_bat')
    guestSave.stageBests = { ch1: { score: 6_000, timeMs: 50_000 } }
    guestSave.gold = 520
    guestSave.updatedAt = START
    await h.call('/api/profile', { method: 'POST', token: guest.token, body: { profile: guestSave } })
    await h.post(guest.token, 'stage-ch1', 6_000)
    await h.post(guest.token, 'time-ch1', 50_000)
    await h.post(guest.token, 'arena', 1)
    h.advance(10_000)
    await h.post(guest.token, 'arena', 1)

    const account = await h.signIn('pairwiseSub_Bo', 'bo_knight', 'Bo')
    const accountSave = createDefaultProfile('fb:pairwiseSub_Bo', 'bo_knight')
    accountSave.clearedChapters = ['ch3']
    accountSave.knights.blue.level = 4
    accountSave.stageBests = { ch1: { score: 9_000, timeMs: 70_000 } }
    accountSave.gold = 300
    accountSave.selectedKnight = 'blue'
    accountSave.updatedAt = START + 1
    await h.call('/api/profile', { method: 'POST', token: account.token, body: { profile: accountSave } })
    await h.post(account.token, 'stage-ch1', 9_000)
    await h.post(account.token, 'time-ch1', 70_000)
    await h.post(account.token, 'arena', 1)

    const claim = await h.call('/api/profile/claim-guest', {
      method: 'POST',
      token: account.token,
      body: { guestToken: guest.token },
    })
    expect(claim.status).toBe(200)
    expect(claim.json).toMatchObject({ claimed: true, moved: true })
    const merged = claim.json.profile as PlayerProfile
    expect(merged.playerId).toBe('fb:pairwiseSub_Bo')
    expect(merged.handle).toBe('bo_knight')
    expect([...merged.clearedChapters].sort()).toEqual(['ch1', 'ch2', 'ch3'])
    expect(merged.knights.red.level).toBe(7)
    expect(merged.knights.blue.level).toBe(4)
    expect(merged.unlockedOrbs).toContain('bitey_bat')
    expect(merged.stageBests.ch1).toEqual({ score: 9_000, timeMs: 50_000 })
    expect(merged.gold).toBe(520) // the larger purse; claiming can never mint gold
    expect(merged.selectedKnight).toBe('blue')

    // Scores: the better best on each board, totals added, and the guest's rows gone.
    expect((await h.board('stage-ch1', account.token)).me).toEqual({ rank: 1, score: 9_000 })
    expect((await h.board('time-ch1', account.token)).me).toEqual({ rank: 1, score: 50_000 })
    expect((await h.board('arena', account.token)).me).toEqual({ rank: 1, score: 3 })
    expect(h.sqlite.query('SELECT COUNT(*) AS n FROM scores WHERE player_id = ?').get(guest.playerId)).toEqual({ n: 0 })
    expect((await h.board('stage-ch1')).entries.map((e) => e.handle)).toEqual(['bo_knight'])

    // Claiming the same guest again adds nothing twice.
    await h.call('/api/profile/claim-guest', { method: 'POST', token: account.token, body: { guestToken: guest.token } })
    expect((await h.board('arena', account.token)).me).toEqual({ rank: 1, score: 3 })

    // A guest belongs to the first account that claims it.
    const other = await h.signIn('pairwiseSub_Cy', 'cy_knight', 'Cy')
    const stolen = await h.call('/api/profile/claim-guest', {
      method: 'POST',
      token: other.token,
      body: { guestToken: guest.token },
    })
    expect(stolen.json.claimed).toBe(false)
    expect((stolen.json.profile as PlayerProfile).clearedChapters).toEqual([])
  })

  it("folds in a device's local guest save even without a guest session", async () => {
    const h = await harness()
    const account = await h.signIn('pairwiseSub_Di', 'di_knight', 'Di')
    const local = createDefaultProfile('guest_1234', 'knight_old')
    local.clearedChapters = ['ch1', 'ch2', 'ch3', 'ch4']
    local.arenaWins = 6
    local.updatedAt = START - 86_400_000
    const res = await h.call('/api/profile/claim-guest', {
      method: 'POST',
      token: account.token,
      body: { guestProfile: local },
    })
    expect(res.json).toMatchObject({ claimed: false, moved: true })
    const merged = res.json.profile as PlayerProfile
    expect(merged.clearedChapters).toEqual(['ch1', 'ch2', 'ch3', 'ch4'])
    expect(merged.arenaWins).toBe(6)
    expect(merged.handle).toBe('di_knight')
  })

  it('says nothing moved when the guest never played', async () => {
    const h = await harness()
    const guest = await h.session({ handle: 'knight_new' })
    const account = await h.signIn('pairwiseSub_Ed', 'ed_knight', 'Ed')
    const res = await h.call('/api/profile/claim-guest', { method: 'POST', token: account.token, body: { guestToken: guest.token } })
    expect(res.json).toMatchObject({ claimed: true, moved: false })
  })

  it('only a signed-in Freebuff player can claim a guest', async () => {
    const h = await harness()
    const a = await h.session({ handle: 'knight_a' })
    const b = await h.session({ handle: 'knight_b' })
    const res = await h.call('/api/profile/claim-guest', { method: 'POST', token: b.token, body: { guestToken: a.token } })
    expect(res.status).toBe(403)
  })
})
