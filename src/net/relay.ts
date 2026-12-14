import type { FighterInput, KnightId, WorldSnapshot } from '../game/types'
import {
  CHAT_COOLDOWN_MS,
  decodePacket,
  encodePacket,
  estimateFrameBytes,
  filterProfanity,
  FRAME_BYTES,
  Inbox,
  KEYFRAME_MS,
  Outbox,
} from './wire'

/** A peer asks a stream's sender to restart it (offset 0, fresh keyframe) at most this often. */
const SYNC_REQUEST_MS = 1_000

export interface RelayMember {
  connectionId: string
  userId: string
  data: unknown
}

export interface PeerPresence {
  session: string
  generation: string
  revision: number
  joinedAt: number
  handle: string
  knightId: KnightId
  level: number
  // Profile gold when joining: the host starts this player's fighter with it, so the
  // player's own end-of-stage payout (fighter gold minus profile gold) counts pickups.
  gold: number
}

export type RelayInbound =
  | { type: 'ready'; connectionId: string; userId: string }
  | { type: 'presence'; members: RelayMember[] }
  | {
      type: 'broadcast'
      connectionId: string | null
      userId: string | null
      event: string
      data: unknown
    }

export interface RealtimeTransport {
  broadcast(event: string, data: unknown): boolean
  presence(data: unknown): boolean
  close(): void
}

export type GamePacket =
  | { t: 'keyframe'; snap: WorldSnapshot }
  | { t: 'delta'; snap: WorldSnapshot }
  | { t: 'input'; from: string; input: Partial<FighterInput> }

export interface RelayCallbacks {
  onHostChanged?: (isHost: boolean, hostConnectionId: string | null, lastKeyframe: WorldSnapshot | null) => void
  onSnapshot?: (snap: WorldSnapshot, isKeyframe: boolean) => void
  onPeerInput?: (peerId: string, handle: string, knightId: KnightId, input: Partial<FighterInput>) => void
  onChat?: (msg: { handle: string; knightId: KnightId; text: string; at: number }) => void
  onPeersChanged?: (peers: Array<{ connectionId: string; userId: string; presence: PeerPresence }>) => void
}

function parsePresence(raw: unknown): PeerPresence | null {
  if (!raw || typeof raw !== 'object') return null
  const d = raw as Partial<PeerPresence>
  if (
    typeof d.session !== 'string' ||
    typeof d.generation !== 'string' ||
    typeof d.revision !== 'number' ||
    typeof d.joinedAt !== 'number' ||
    typeof d.handle !== 'string' ||
    typeof d.knightId !== 'string'
  ) {
    return null
  }
  return {
    session: d.session,
    generation: d.generation,
    revision: d.revision,
    joinedAt: d.joinedAt,
    handle: d.handle.slice(0, 24),
    knightId: d.knightId as KnightId,
    level: typeof d.level === 'number' ? d.level : 1,
    gold: typeof d.gold === 'number' && Number.isFinite(d.gold) ? Math.max(0, Math.floor(d.gold)) : 0,
  }
}

/**
 * Deterministic Host Election:
 * Lowest `joinedAt` wins; tie-breaker is lexicographical `connectionId`.
 * Deduplicates rapid 5-minute ticket renewals by `(userId, session)` keeping highest `revision`.
 */
export function electHost(
  members: RelayMember[],
): {
  host: { connectionId: string; userId: string; presence: PeerPresence } | null
  active: Array<{ connectionId: string; userId: string; presence: PeerPresence }>
} {
  const dedup = new Map<
    string,
    { connectionId: string; userId: string; presence: PeerPresence }
  >()
  for (const m of members) {
    const p = parsePresence(m.data)
    if (!p) continue
    const k = `${m.userId}::${p.session}`
    const prev = dedup.get(k)
    if (!prev || prev.presence.revision < p.revision) {
      dedup.set(k, { connectionId: m.connectionId, userId: m.userId, presence: p })
    }
  }
  const active = Array.from(dedup.values())
  if (active.length === 0) return { host: null, active }

  active.sort((a, b) => {
    if (a.presence.joinedAt !== b.presence.joinedAt) {
      return a.presence.joinedAt - b.presence.joinedAt
    }
    return a.connectionId.localeCompare(b.connectionId)
  })
  return { host: active[0]!, active }
}

/**
 * Knightfall Realtime Action Relay with:
 * - Deterministic Host Election & Seamless Automatic Host Migration (<500ms)
 * - Compact <=12 KiB framing flushed at 12 Hz + full keyframe every 2 seconds
 * - Seamless 5-minute ticket renewal (keeps session, joinedAt, and lastKeyframe!)
 * - Rate-limited, profanity-filtered in-game room chat
 */
export class KnightfallRelay {
  readonly session: string
  readonly joinedAt: number
  private generation = ''
  private revision = 0
  private selfConnectionId = ''
  private selfUserId = ''
  private connected = false
  private announced = false
  // Optimistic local host until presence confirms an earlier-joined host,
  // ensuring gameplay never freezes while connecting or offline.
  private isHost = true
  private currentHostId: string | null = null
  private peers: Array<{ connectionId: string; userId: string; presence: PeerPresence }> = []
  private lastKeyframe: WorldSnapshot | null = null
  private lastKeyframeSentAt = 0
  private lastChatSentAt = 0
  private outbox = new Outbox()
  private peerInboxes = new Map<string, Inbox>()
  private knownPeerIds = new Set<string>()
  private lastSyncRequestAt = new Map<string, number>()
  // Non-host input is coalesced per flush: buttons OR'd so a tap shorter than a flush is never lost.
  private pendingInput: Partial<FighterInput> | null = null

  constructor(
    private info: { handle: string; knightId: KnightId; level: number; gold?: number },
    private transport: RealtimeTransport,
    private callbacks: RelayCallbacks = {},
    private now: () => number = Date.now,
    seedJoinedAt?: number,
  ) {
    this.session =
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `s_${Math.random().toString(36).slice(2)}`
    this.joinedAt = seedJoinedAt ?? now()
  }

  get hosting(): boolean {
    return this.isHost
  }

  get hostConnectionId(): string | null {
    return this.currentHostId
  }

  get latestKeyframe(): WorldSnapshot | null {
    return this.lastKeyframe
  }

  get activePeers(): Array<{ connectionId: string; userId: string; presence: PeerPresence }> {
    return this.peers
  }

  /** Realtime user id of this player, the id the host gives this player's fighter. */
  get userId(): string {
    return this.selfUserId
  }

  /** Other players in the room (one per user), the humans a host must simulate. */
  get remotePeers(): Array<{ connectionId: string; userId: string; presence: PeerPresence }> {
    const seen = new Set<string>([this.selfUserId])
    return this.peers.filter((p) => {
      if (p.connectionId === this.selfConnectionId || seen.has(p.userId)) return false
      seen.add(p.userId)
      return true
    })
  }

  updateSelfInfo(info: Partial<{ handle: string; knightId: KnightId; level: number }>): void {
    this.info = { ...this.info, ...info }
    if (this.connected) {
      this.announced = false
    }
  }

  receive(msg: RelayInbound): void {
    if (msg.type === 'ready') {
      // Survive 5-minute ticket renewal without losing session, joinedAt, or match snapshot!
      this.selfConnectionId = msg.connectionId
      this.selfUserId = msg.userId
      this.generation = `${this.revision + 1}_${Math.random().toString(36).slice(2, 10)}`
      this.revision += 1
      this.connected = true
      this.announced = false
      this.restartStream()
      this.peerInboxes.clear()
      this.knownPeerIds.clear()
      this.announcePresence()
      return
    }

    if (!this.connected) return

    if (msg.type === 'presence') {
      const { host, active } = electHost(msg.members)
      this.peers = active
      this.callbacks.onPeersChanged?.(active)

      const nextHostId = host?.connectionId ?? null
      const nextIsHost = Boolean(host && host.connectionId === this.selfConnectionId)

      const peerIds = new Set(
        active.map((p) => p.connectionId).filter((id) => id !== this.selfConnectionId),
      )
      const someoneJoined = [...peerIds].some((id) => !this.knownPeerIds.has(id))
      this.knownPeerIds = peerIds

      if (nextIsHost !== this.isHost || nextHostId !== this.currentHostId) {
        this.isHost = nextIsHost
        this.currentHostId = nextHostId
        this.peerInboxes.clear()
        this.restartStream()
        this.callbacks.onHostChanged?.(this.isHost, this.currentHostId, this.lastKeyframe)
      } else if (this.isHost && someoneJoined) {
        // A joiner's inbox starts at offset 0: restart the stream with a keyframe for them.
        this.restartStream()
      }
      return
    }

    if (msg.type === 'broadcast') {
      if (msg.connectionId === this.selfConnectionId) return

      if (msg.event === 'chat' && msg.data && typeof msg.data === 'object') {
        const d = msg.data as { handle?: string; knightId?: string; text?: string }
        if (typeof d.text === 'string' && d.text.trim()) {
          this.callbacks.onChat?.({
            handle: typeof d.handle === 'string' ? d.handle.slice(0, 24) : 'Knight',
            knightId: (typeof d.knightId === 'string' ? d.knightId : 'red') as KnightId,
            text: filterProfanity(d.text),
            at: this.now(),
          })
        }
        return
      }

      if (msg.event === 'sync' && msg.data && typeof msg.data === 'object') {
        // A peer missed part of our stream (late join, dropped broadcast): restart it.
        if ((msg.data as { to?: unknown }).to === this.selfConnectionId) this.restartStream()
        return
      }

      if (msg.event === 'game' && msg.connectionId && Array.isArray(msg.data)) {
        // Non-host peers only accept authoritative state from the elected Host!
        if (!this.isHost && msg.connectionId !== this.currentHostId) return

        let inbox = this.peerInboxes.get(msg.connectionId)
        if (!inbox) {
          inbox = new Inbox()
          this.peerInboxes.set(msg.connectionId, inbox)
        }

        const senderPeer = this.peers.find((p) => p.connectionId === msg.connectionId)

        for (const frag of msg.data) {
          if (!Array.isArray(frag) || frag.length !== 2) continue
          const [offset, chunk] = frag as [number, string]
          if (offset !== 0 && offset !== inbox.nextOffset) {
            // Broadcasts have no replay: a gap never heals by itself, so ask the sender to restart.
            this.requestSync(msg.connectionId)
            continue
          }
          const lines = inbox.read(offset, chunk)
          for (const line of lines) {
            try {
              const pkt = decodePacket<GamePacket>(line)
              if (pkt.t === 'keyframe' || pkt.t === 'delta') {
                if (this.isHost) continue
                this.lastKeyframe = pkt.snap
                this.callbacks.onSnapshot?.(pkt.snap, pkt.t === 'keyframe')
              } else if (pkt.t === 'input' && this.isHost && senderPeer) {
                this.callbacks.onPeerInput?.(
                  senderPeer.userId,
                  senderPeer.presence.handle,
                  senderPeer.presence.knightId,
                  pkt.input,
                )
              }
            } catch {
              // Drop malformed untrusted peer packet
            }
          }
        }
      }
    }
  }

  announcePresence(): boolean {
    if (!this.connected) return false
    const payload: PeerPresence = {
      session: this.session,
      generation: this.generation,
      revision: this.revision,
      joinedAt: this.joinedAt,
      handle: this.info.handle.slice(0, 24),
      knightId: this.info.knightId,
      level: this.info.level,
      gold: this.info.gold ?? 0,
    }
    this.announced = this.transport.presence(payload)
    return this.announced
  }

  queueSnapshot(snap: WorldSnapshot): void {
    if (!this.connected || !this.isHost) return
    this.lastKeyframe = snap
    const now = this.now()
    const isKeyframe = now - this.lastKeyframeSentAt >= KEYFRAME_MS
    if (isKeyframe) this.lastKeyframeSentAt = now
    const packet: GamePacket = { t: isKeyframe ? 'keyframe' : 'delta', snap }
    const encoded = encodePacket(packet)
    // Ensure single encoded snapshot never exceeds safe frame cap
    if (encoded.length <= FRAME_BYTES - 512) {
      this.outbox.push(encoded)
    }
  }

  queueInput(input: Partial<FighterInput>): void {
    if (!this.connected || this.isHost) return
    const merged: Record<string, unknown> = { ...this.pendingInput }
    for (const [key, value] of Object.entries(input)) {
      merged[key] = typeof value === 'boolean' ? Boolean(merged[key]) || value : value
    }
    this.pendingInput = merged as Partial<FighterInput>
  }

  /** Restarts our outgoing stream at offset 0; the host's next snapshot is a keyframe. */
  private restartStream(): void {
    this.outbox = new Outbox()
    this.lastKeyframeSentAt = 0
    this.pendingInput = null
  }

  private requestSync(senderConnectionId: string): void {
    const now = this.now()
    const last = this.lastSyncRequestAt.get(senderConnectionId) ?? -Infinity
    if (now - last < SYNC_REQUEST_MS) return
    if (this.transport.broadcast('sync', { to: senderConnectionId })) {
      this.lastSyncRequestAt.set(senderConnectionId, now)
    }
  }

  sendChat(rawText: string): { ok: boolean; text: string } {
    const clean = filterProfanity(rawText)
    if (!clean) return { ok: false, text: '' }
    const now = this.now()
    if (now - this.lastChatSentAt < CHAT_COOLDOWN_MS) {
      return { ok: false, text: clean }
    }
    this.lastChatSentAt = now
    if (this.connected) {
      this.transport.broadcast('chat', {
        handle: this.info.handle,
        knightId: this.info.knightId,
        text: clean,
      })
    }
    return { ok: true, text: clean }
  }

  /** Flushes at most one <=12 KiB broadcast frame (called at ~12 Hz). */
  flush(): boolean {
    if (!this.connected) return false
    if (!this.announced) return this.announcePresence()
    if (this.pendingInput && !this.isHost) {
      const packet: GamePacket = { t: 'input', from: this.session, input: this.pendingInput }
      this.outbox.push(encodePacket(packet))
      this.pendingInput = null
    }
    if (this.outbox.pendingBytes === 0) return false

    const budget = FRAME_BYTES - 512
    const [offset, chunk] = this.outbox.peek(budget)
    if (!chunk.length) return false
    const frame = [[offset, chunk]]
    if (estimateFrameBytes(frame) > FRAME_BYTES) {
      const smaller = chunk.slice(0, Math.floor(chunk.length * 0.7))
      if (!smaller.length) return false
      if (this.transport.broadcast('game', [[offset, smaller]])) {
        this.outbox.consume(smaller.length)
        return true
      }
      return false
    }
    if (this.transport.broadcast('game', frame)) {
      this.outbox.consume(chunk.length)
      return true
    }
    return false
  }

  close(): void {
    this.connected = false
    this.transport.close()
  }
}
