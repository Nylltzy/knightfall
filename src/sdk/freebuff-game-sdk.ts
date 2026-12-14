import type { PlayerProfile } from '../game/types'

export const FREEBUFF_GAME_PROTOCOL = 'fb-game-v1' as const
export const GAME_ID = 'knightfall'
export const GAME_VERSION = '1.0.0'

const ALLOWED_PARAM_KEYS = new Set([
  'room',
  'code',
  'mode',
  'level',
  'world',
  'team',
  'seed',
  'autofs',
])
const SAFE_PARAM_VALUE = /^[A-Za-z0-9_-]{1,32}$/

export interface BridgePlayer {
  authenticated: boolean
  userId: string | null
  handle: string
  displayName: string
  avatarUrl: string | null
  league: 'bronze' | 'silver' | 'gold' | null
  token: string | null
  tokenExpiresAt: number | null
}

export interface BridgeInitState {
  ready: boolean
  embedded: boolean
  postId: string | null
  communityUrl: string | null
  params: Record<string, string>
  subscribed: boolean
  fullscreen: boolean
  wantsAutoFullscreen: boolean
  player: BridgePlayer
  apiToken: string | null
  /** True once the worker has verified a Freebuff identity for this session (not a guest). */
  signedIn: boolean
}

export interface LeaderboardEntry {
  rank: number
  handle: string
  score: number
  knightId: string | null
  level: number | null
  isMe: boolean
}

export interface LeaderboardPage {
  ok: boolean
  entries: LeaderboardEntry[]
  me: { rank: number; score: number } | null
}

export interface ScorePostResult {
  board: string
  best: number
  improved: boolean
  rank: number
}

export type RemoteProfileResult =
  | { ok: true; profile: Partial<PlayerProfile> | null }
  | { ok: false }

/** A guest's worker session token, kept so the same guest id comes back after a reload. */
const GUEST_SESSION_KEY = 'knightfall_session_v1'

function readGuestSession(): string | null {
  try {
    return window.localStorage.getItem(GUEST_SESSION_KEY)
  } catch {
    return null
  }
}

function writeGuestSession(token: string | null): void {
  try {
    if (token) window.localStorage.setItem(GUEST_SESSION_KEY, token)
    else window.localStorage.removeItem(GUEST_SESSION_KEY)
  } catch {
    // Storage may be blocked in a sandboxed frame; the guest just gets a fresh id next time.
  }
}

export interface RoomInfo {
  room: string
  mode: string
  level: string
  players: number
  bots: number
  maxPlayers: number
  updatedAt: number
}

function isAllowedHostOrigin(origin: string): boolean {
  try {
    const u = new URL(origin)
    if (u.protocol === 'https:') {
      return u.hostname === 'freebuff.com' || u.hostname.endsWith('.freebuff.com')
    }
    if (u.protocol === 'http:') {
      return (
        u.hostname === 'localhost' ||
        u.hostname === '127.0.0.1' ||
        u.hostname === '[::1]'
      )
    }
    return false
  } catch {
    return false
  }
}

export function sanitizeParams(
  raw: Record<string, string | undefined | null> | URLSearchParams,
): Record<string, string> {
  const out: Record<string, string> = {}
  const entries =
    raw instanceof URLSearchParams ? Array.from(raw.entries()) : Object.entries(raw)
  for (const [k, v] of entries) {
    if (!ALLOWED_PARAM_KEYS.has(k) || typeof v !== 'string') continue
    const trimmed = v.trim()
    if (!SAFE_PARAM_VALUE.test(trimmed)) continue
    out[k] = trimmed
  }
  return out
}

export class FreebuffGameSDK {
  private state: BridgeInitState
  private hostOrigin: string | null = null
  private listeners = new Set<(state: BridgeInitState) => void>()
  private copyWaiter: ((res: { ok: boolean; url: string }) => void) | null = null
  private sessionId =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `sess_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
  private telemetryQueue: Array<{
    name: string
    at: number
    data: Record<string, string | number | boolean>
  }> = []
  private telemetryTimer: ReturnType<typeof setInterval> | null = null
  private refreshTimer: ReturnType<typeof setTimeout> | null = null
  private bootPromise: Promise<BridgeInitState> | null = null

  constructor() {
    const guestId = this.readStoredGuestId()
    const initialParams = this.extractInitialUrlAndHash()
    this.state = {
      ready: false,
      embedded: typeof window !== 'undefined' && window.parent !== window,
      postId: initialParams.postId,
      communityUrl: null,
      params: initialParams.params,
      subscribed: false,
      fullscreen: false,
      wantsAutoFullscreen: initialParams.wantsAutoFs,
      player: {
        authenticated: Boolean(initialParams.hashToken),
        userId: guestId,
        handle: `knight_${guestId.slice(-4)}`,
        displayName: `Knight ${guestId.slice(-4)}`,
        avatarUrl: null,
        league: null,
        token: initialParams.hashToken,
        tokenExpiresAt: initialParams.hashToken ? Date.now() + 14 * 60_000 : null,
      },
      apiToken: null,
      signedIn: false,
    }
  }

  private readStoredGuestId(): string {
    try {
      const existing = window.localStorage.getItem('knightfall_guest_id')
      if (existing && existing.length >= 6) return existing
      const created = `guest_${Math.random().toString(36).slice(2, 10)}`
      window.localStorage.setItem('knightfall_guest_id', created)
      return created
    } catch {
      return `guest_${Math.random().toString(36).slice(2, 10)}`
    }
  }

  /** Extracts #fb_auth, #fs=1, #post and immediately strips #fb_auth via history.replaceState! */
  private extractInitialUrlAndHash(): {
    params: Record<string, string>
    hashToken: string | null
    postId: string | null
    wantsAutoFs: boolean
  } {
    if (typeof window === 'undefined') {
      return { params: {}, hashToken: null, postId: null, wantsAutoFs: false }
    }
    const query = sanitizeParams(new URLSearchParams(window.location.search))
    let hashToken: string | null = null
    let postId: string | null = null
    let wantsAutoFs = query.autofs === '1'

    if (window.location.hash && window.location.hash.length > 1) {
      const hashParams = new URLSearchParams(window.location.hash.slice(1))
      const rawToken = hashParams.get('fb_auth')
      if (rawToken) hashToken = rawToken
      const rawPost = hashParams.get('post')
      if (rawPost && SAFE_PARAM_VALUE.test(rawPost)) postId = rawPost
      if (hashParams.get('fs') === '1') wantsAutoFs = true

      const hashRoom = hashParams.get('room')
      if (hashRoom && SAFE_PARAM_VALUE.test(hashRoom) && !query.room) {
        query.room = hashRoom
      }

      // Immediately strip sensitive #fb_auth from URL bar and history!
      if (rawToken || hashParams.has('fs') || hashParams.has('post')) {
        try {
          const cleanUrl = `${window.location.pathname}${window.location.search}`
          window.history.replaceState(null, '', cleanUrl)
        } catch {
          // Ignore if sandboxed history restricts replaceState
        }
      }
    }

    return { params: query, hashToken, postId, wantsAutoFs }
  }

  getState(): BridgeInitState {
    return this.state
  }

  getAuthToken(): string | null {
    return this.state.apiToken ?? this.state.player.token
  }

  subscribe(fn: (state: BridgeInitState) => void): () => void {
    this.listeners.add(fn)
    fn(this.state)
    return () => this.listeners.delete(fn)
  }

  private emit(): void {
    for (const fn of this.listeners) fn(this.state)
  }

  private postToHost(payload: Record<string, unknown>): void {
    if (typeof window === 'undefined' || window.parent === window) return
    try {
      window.parent.postMessage(
        { protocol: FREEBUFF_GAME_PROTOCOL, ...payload },
        this.hostOrigin ?? '*',
      )
    } catch {
      // Standalone or blocked parent
    }
  }

  boot(): Promise<BridgeInitState> {
    if (this.bootPromise) return this.bootPromise
    this.bootPromise = new Promise<BridgeInitState>((resolve) => {
      if (typeof window === 'undefined') {
        this.state = { ...this.state, ready: true }
        resolve(this.state)
        return
      }

      let settled = false
      const finish = async () => {
        if (settled) return
        settled = true
        await this.ensureWorkerSession(true)
        this.state = { ...this.state, ready: true }
        this.emit()
        this.startTelemetryInterval()
        this.trackEvent('session_start', {
          embedded: this.state.embedded,
          authenticated: this.state.player.authenticated,
        })
        resolve(this.state)
      }

      const onMessage = (event: MessageEvent) => {
        if (!isAllowedHostOrigin(event.origin)) return
        const data = event.data as Record<string, unknown> | null
        if (!data || data.protocol !== FREEBUFF_GAME_PROTOCOL || typeof data.type !== 'string') {
          return
        }
        this.hostOrigin = event.origin

        if (data.type === 'fb:init') {
          const p = (data.player ?? {}) as Partial<BridgePlayer>
          // Signed out, Community sends the placeholder handle 'guest': keep this device's own
          // guest handle instead, so guests stay told apart on the leaderboards.
          const signedIn = Boolean(p.authenticated)
          const incomingParams = sanitizeParams(
            (data.params as Record<string, string>) ?? {},
          )
          this.state = {
            ...this.state,
            embedded: true,
            postId: typeof data.postId === 'string' ? data.postId : this.state.postId,
            communityUrl:
              typeof data.communityUrl === 'string' ? data.communityUrl : null,
            params: { ...this.state.params, ...incomingParams },
            subscribed: Boolean(data.subscribed),
            fullscreen: Boolean(data.fullscreen),
            player: {
              authenticated: signedIn,
              userId: signedIn && typeof p.userId === 'string' ? p.userId : this.state.player.userId,
              handle: signedIn && typeof p.handle === 'string' && p.handle ? p.handle : this.state.player.handle,
              displayName:
                signedIn && typeof p.displayName === 'string' && p.displayName
                  ? p.displayName
                  : this.state.player.displayName,
              avatarUrl: typeof p.avatarUrl === 'string' ? p.avatarUrl : null,
              league:
                p.league === 'bronze' || p.league === 'silver' || p.league === 'gold'
                  ? p.league
                  : null,
              token: typeof p.token === 'string' ? p.token : this.state.player.token,
              tokenExpiresAt:
                typeof p.tokenExpiresAt === 'number' ? p.tokenExpiresAt : null,
            },
          }
          this.scheduleTokenRefresh()
          if (settled && this.state.player.token) {
            // The host answered after the standalone fallback started a guest session: sign in now.
            void this.ensureWorkerSession(true).then(() => this.emit())
          }
          void finish()
        } else if (data.type === 'fb:token') {
          this.state = {
            ...this.state,
            player: {
              ...this.state.player,
              token: typeof data.token === 'string' ? data.token : this.state.player.token,
              tokenExpiresAt:
                typeof data.tokenExpiresAt === 'number'
                  ? data.tokenExpiresAt
                  : this.state.player.tokenExpiresAt,
            },
          }
          this.scheduleTokenRefresh()
          void this.ensureWorkerSession()
          this.emit()
        } else if (data.type === 'fb:copy-result') {
          if (this.copyWaiter) {
            const cb = this.copyWaiter
            this.copyWaiter = null
            cb({
              ok: Boolean(data.ok),
              url: typeof data.url === 'string' ? data.url : '',
            })
          }
        } else if (data.type === 'fb:fullscreen-change') {
          this.state = { ...this.state, fullscreen: Boolean(data.fullscreen) }
          this.emit()
        } else if (data.type === 'fb:subscribed') {
          this.state = { ...this.state, subscribed: Boolean(data.subscribed) }
          this.emit()
        }
      }

      window.addEventListener('message', onMessage)

      if (window.parent !== window) {
        this.postToHost({
          type: 'fb:ready',
          gameId: GAME_ID,
          version: GAME_VERSION,
          capabilities: [
            'multiplayer',
            'fullscreen',
            'scores',
            'feedback',
            'notifications',
          ],
        })
        // 600 ms fallback so standalone or slow hosts NEVER block instant play!
        setTimeout(() => void finish(), 600)
      } else {
        void finish()
      }
    })
    return this.bootPromise
  }

  private scheduleTokenRefresh(): void {
    if (this.refreshTimer) clearTimeout(this.refreshTimer)
    const exp = this.state.player.tokenExpiresAt
    if (!exp || !this.state.embedded) return
    const msUntilRefresh = Math.max(30_000, exp - Date.now() - 3 * 60_000)
    this.refreshTimer = setTimeout(() => {
      this.postToHost({ type: 'fb:refresh-token' })
    }, msUntilRefresh)
  }

  private async postSession(body: Record<string, unknown>): Promise<{
    playerId?: string
    handle?: string
    displayName?: string
    authenticated?: boolean
    token?: string
  } | null> {
    const res = await fetch('/api/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    if (!res.ok) return null
    return (await res.json()) as {
      playerId?: string
      handle?: string
      displayName?: string
      authenticated?: boolean
      token?: string
    }
  }

  /**
   * Exchanges the Freebuff bridge token (signed in) or the saved guest token (signed out) for a
   * worker session. With `allowGuestFallback`, a bridge token the worker refuses still leaves
   * the player a working guest session, so the game saves either way.
   */
  private async ensureWorkerSession(allowGuestFallback = false): Promise<void> {
    if (typeof fetch === 'undefined') return
    try {
      const bridgeToken = this.state.player.token ?? undefined
      const guestBody = {
        handle: this.state.player.handle,
        displayName: this.state.player.displayName,
        resumeToken: readGuestSession() ?? undefined,
      }
      let data = await this.postSession(
        bridgeToken
          ? { bridgeToken, handle: this.state.player.handle, displayName: this.state.player.displayName }
          : guestBody,
      )
      if (!data && bridgeToken && allowGuestFallback && !this.state.apiToken) {
        data = await this.postSession(guestBody)
      }
      if (!data?.token) return
      const authenticated = Boolean(data.authenticated)
      if (!authenticated) writeGuestSession(data.token)
      this.state = {
        ...this.state,
        apiToken: data.token,
        signedIn: authenticated,
        player: {
          ...this.state.player,
          authenticated,
          userId: data.playerId ?? this.state.player.userId,
          handle: data.handle ?? this.state.player.handle,
          displayName: data.displayName ?? this.state.player.displayName,
        },
      }
    } catch {
      // Offline / static dev fallback — gameplay remains 100% playable!
    }
  }

  /** True when this device has a guest session a Freebuff account can claim. */
  hasGuestSession(): boolean {
    return Boolean(readGuestSession())
  }

  /**
   * Signed in: moves this device's guest progress and scores to the account (once; the guest
   * token is dropped afterwards). Returns the account's merged save.
   */
  async claimGuestProgress(
    guestProfile: PlayerProfile | null,
  ): Promise<{ ok: true; moved: boolean; profile: Partial<PlayerProfile> | null } | { ok: false }> {
    if (!this.state.signedIn || !this.getAuthToken()) return { ok: false }
    try {
      const res = await fetch('/api/profile/claim-guest', {
        method: 'POST',
        headers: this.authHeaders(),
        body: JSON.stringify({ guestToken: readGuestSession() ?? undefined, guestProfile: guestProfile ?? undefined }),
      })
      if (!res.ok) return { ok: false }
      const data = (await res.json()) as { moved?: boolean; profile?: Partial<PlayerProfile> | null }
      writeGuestSession(null)
      return { ok: true, moved: Boolean(data.moved), profile: data.profile ?? null }
    } catch {
      return { ok: false }
    }
  }

  private authHeaders(): Record<string, string> {
    const h: Record<string, string> = { 'Content-Type': 'application/json' }
    const token = this.getAuthToken()
    if (token) h.Authorization = `Bearer ${token}`
    return h
  }

  syncParams(params: Record<string, string | undefined>): void {
    const clean = sanitizeParams(params)
    this.state = { ...this.state, params: clean }
    this.emit()

    if (this.state.embedded) {
      this.postToHost({ type: 'fb:sync-params', params: clean })
    } else if (typeof window !== 'undefined') {
      try {
        const url = new URL(window.location.href)
        for (const k of ALLOWED_PARAM_KEYS) {
          if (k !== 'autofs') url.searchParams.delete(k)
        }
        for (const [k, v] of Object.entries(clean)) {
          if (k !== 'autofs') url.searchParams.set(k, v)
        }
        window.history.replaceState(null, '', `${url.pathname}${url.search}`)
      } catch {
        // Ignore
      }
    }
  }

  buildInviteUrl(params: Record<string, string | undefined>): string {
    const clean = sanitizeParams(params)
    delete clean.autofs
    const base =
      this.state.communityUrl ??
      (typeof window !== 'undefined' ? `${window.location.origin}/` : 'https://freebuff.com/')
    try {
      const url = new URL(base)
      for (const [k, v] of Object.entries(clean)) {
        url.searchParams.set(k, v)
      }
      return url.toString()
    } catch {
      return base
    }
  }

  async copyInvite(
    params: Record<string, string | undefined>,
  ): Promise<{ ok: boolean; url: string }> {
    const clean = sanitizeParams(params)
    const fallbackUrl = this.buildInviteUrl(clean)
    this.trackEvent('invite_copied', { room: clean.room ?? '', mode: clean.mode ?? 'coop' })

    if (this.state.embedded) {
      const hostRes = await new Promise<{ ok: boolean; url: string } | null>((resolve) => {
        const timer = setTimeout(() => {
          this.copyWaiter = null
          resolve(null)
        }, 500)
        this.copyWaiter = (res) => {
          clearTimeout(timer)
          resolve(res)
        }
        this.postToHost({ type: 'fb:copy-invite', params: clean })
      })
      if (hostRes?.ok) return hostRes
    }

    // Standalone or clipboard fallback
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(fallbackUrl)
        return { ok: true, url: fallbackUrl }
      }
    } catch {
      // Fallback to hidden textarea copy
    }

    try {
      const ta = document.createElement('textarea')
      ta.value = fallbackUrl
      ta.style.position = 'fixed'
      ta.style.opacity = '0'
      document.body.appendChild(ta)
      ta.select()
      const ok = document.execCommand('copy')
      document.body.removeChild(ta)
      return { ok, url: fallbackUrl }
    } catch {
      return { ok: false, url: fallbackUrl }
    }
  }

  requestFullscreen(mode: 'inline' | 'new-tab' = 'inline'): void {
    if (this.state.embedded) {
      this.postToHost({ type: 'fb:request-fullscreen', mode })
      return
    }
    if (typeof document !== 'undefined') {
      if (document.fullscreenElement) {
        void document.exitFullscreen().catch(() => {})
      } else {
        void document.documentElement.requestFullscreen?.().catch(() => {})
      }
    }
  }

  async reportScore(input: {
    board: string
    /** Sent to the worker. On a running-total board it is this run's addition. */
    score: number
    /** Sent to the Freebuff host instead of `score` when they differ (the running total itself). */
    hostScore?: number
    sortOrder?: 'desc' | 'asc'
    metricLabel?: string
    meta?: Record<string, string | number | boolean>
  }): Promise<ScorePostResult | null> {
    this.postToHost({
      type: 'fb:report-score',
      board: input.board,
      score: Math.round(input.hostScore ?? input.score),
      sortOrder: input.sortOrder ?? 'desc',
      metricLabel: input.metricLabel ?? 'Score',
      meta: input.meta,
    })
    try {
      const res = await fetch('/api/leaderboard', {
        method: 'POST',
        headers: this.authHeaders(),
        body: JSON.stringify({
          board: input.board,
          score: Math.round(input.score),
          meta: input.meta,
        }),
      })
      if (!res.ok) return null
      return (await res.json()) as ScorePostResult
    } catch {
      return null
    }
  }

  reportProgress(input: {
    chapter?: string
    level?: string
    completed?: boolean
    xpDelta?: number
    playSeconds?: number
    prizeId?: string
    prizeLabel?: string
  }): void {
    this.postToHost({
      type: 'fb:report-progress',
      ...input,
    })
  }

  async submitFeedback(input: {
    context: string
    vote: 'up' | 'down'
    tags?: string[]
    note?: string
  }): Promise<boolean> {
    this.postToHost({
      type: 'fb:feedback',
      context: input.context,
      vote: input.vote,
      tags: input.tags,
      note: input.note?.slice(0, 240),
    })
    try {
      const res = await fetch('/api/feedback', {
        method: 'POST',
        headers: this.authHeaders(),
        body: JSON.stringify({
          context: input.context,
          vote: input.vote,
          tags: input.tags ?? [],
          note: input.note?.slice(0, 240) ?? '',
        }),
      })
      return res.ok
    } catch {
      return false
    }
  }

  promptSubscribe(reason: string): void {
    this.postToHost({
      type: 'fb:subscribe-prompt',
      reason: reason.slice(0, 140),
    })
    if (!this.state.embedded) {
      this.state = { ...this.state, subscribed: true }
      this.emit()
    }
  }

  trackEvent(
    name:
      | 'session_start'
      | 'level_start'
      | 'level_complete'
      | 'level_fail'
      | 'match_end'
      | 'invite_copied'
      | 'invite_joined'
      | 'perf_sample'
      | 'human_style',
    data: Record<string, string | number | boolean>,
  ): void {
    this.telemetryQueue.push({ name, at: Date.now(), data })
    if (this.telemetryQueue.length >= 16) {
      void this.flushTelemetry()
    }
  }

  async flushTelemetry(): Promise<void> {
    if (this.telemetryQueue.length === 0) return
    const batch = this.telemetryQueue.splice(0, 32)
    this.postToHost({
      type: 'fb:telemetry',
      sessionId: this.sessionId,
      events: batch,
    })
    try {
      await fetch('/api/telemetry', {
        method: 'POST',
        headers: this.authHeaders(),
        body: JSON.stringify({
          sessionId: this.sessionId,
          events: batch,
        }),
      })
    } catch {
      // Best-effort
    }
  }

  private startTelemetryInterval(): void {
    if (this.telemetryTimer) return
    this.telemetryTimer = setInterval(() => {
      void this.flushTelemetry()
    }, 30_000)
  }

  async loadRemoteProfile(): Promise<RemoteProfileResult> {
    if (!this.getAuthToken()) return { ok: false }
    try {
      const res = await fetch('/api/profile', {
        headers: this.authHeaders(),
      })
      if (!res.ok) return { ok: false }
      const data = (await res.json()) as { profile?: Partial<PlayerProfile> | null }
      return { ok: true, profile: data.profile ?? null }
    } catch {
      return { ok: false }
    }
  }

  /** Saves to the server, which merges with its copy and returns the result. */
  async saveRemoteProfile(profile: PlayerProfile, keepalive = false): Promise<RemoteProfileResult> {
    if (!this.getAuthToken()) return { ok: false }
    try {
      const res = await fetch('/api/profile', {
        method: 'POST',
        headers: this.authHeaders(),
        body: JSON.stringify({ profile }),
        keepalive,
      })
      if (!res.ok) return { ok: false }
      const data = (await res.json()) as { profile?: Partial<PlayerProfile> | null }
      return { ok: true, profile: data.profile ?? null }
    } catch {
      return { ok: false }
    }
  }

  async fetchLeaderboard(board: string, limit = 10): Promise<LeaderboardPage> {
    try {
      const res = await fetch(
        `/api/leaderboard?board=${encodeURIComponent(board)}&limit=${limit}`,
        { headers: this.authHeaders() },
      )
      if (!res.ok) return { ok: false, entries: [], me: null }
      const data = (await res.json()) as Omit<LeaderboardPage, 'ok'>
      return { ok: true, entries: data.entries ?? [], me: data.me ?? null }
    } catch {
      return { ok: false, entries: [], me: null }
    }
  }

  async fetchRooms(): Promise<RoomInfo[]> {
    try {
      const res = await fetch('/api/rooms', { headers: this.authHeaders() })
      if (!res.ok) return []
      const data = (await res.json()) as { rooms?: RoomInfo[] }
      return data.rooms ?? []
    } catch {
      return []
    }
  }
}

export const gameSdk = new FreebuffGameSDK()
