import { describe, expect, it } from 'bun:test'
import { GameSimulation } from '../src/game/engine/simulation'
import { createDefaultProfile } from '../src/game/profile'
import type { WorldSnapshot } from '../src/game/types'
import {
  electHost,
  KnightfallRelay,
  type RealtimeTransport,
  type RelayInbound,
  type RelayMember,
} from '../src/net/relay'
import { estimateFrameBytes, filterProfanity, FRAME_BYTES } from '../src/net/wire'

function createMockTransport() {
  const broadcasts: Array<{ event: string; data: unknown }> = []
  const presences: unknown[] = []
  const transport: RealtimeTransport = {
    broadcast(event, data) {
      broadcasts.push({ event, data })
      return true
    },
    presence(data) {
      presences.push(data)
      return true
    },
    close() {},
  }
  return { transport, broadcasts, presences }
}

function asBroadcast(from: string, sent: { event: string; data: unknown }): RelayInbound {
  return { type: 'broadcast', connectionId: from, userId: `u_${from}`, event: sent.event, data: sent.data }
}

function frameOffset(sent: { data: unknown }): number {
  return (sent.data as Array<[number, string]>)[0]![0]
}

describe('Knightfall Realtime Relay: Host Election, Migration, <=12 KiB Framing & Ticket Renewal', () => {
  it('deterministically elects the lowest joinedAt peer and migrates seamlessly on host drop', () => {
    let clock = 10_000
    const hostMock = createMockTransport()
    const peerMock = createMockTransport()

    let peerBecameHost = false
    let migratedChapter = ''
    let migratedZone = -1

    const hostRelay = new KnightfallRelay(
      { handle: 'host_red', knightId: 'red', level: 5 },
      hostMock.transport,
      {},
      () => clock,
      1000, // joined earlier -> authoritative host
    )
    const peerRelay = new KnightfallRelay(
      { handle: 'peer_blue', knightId: 'blue', level: 4 },
      peerMock.transport,
      {
        onHostChanged: (isHost, _hostId, lastKf) => {
          if (isHost && lastKf) {
            peerBecameHost = true
            migratedChapter = lastKf.chapterId
            migratedZone = lastKf.zoneIndex
          }
        },
      },
      () => clock,
      2000, // joined later -> backup host
    )

    hostRelay.receive({ type: 'ready', connectionId: 'conn_a', userId: 'u_host' })
    peerRelay.receive({ type: 'ready', connectionId: 'conn_b', userId: 'u_peer' })
    // Before presence arrives, both relays run optimistically so offline rooms never freeze
    expect(hostRelay.hosting).toBe(true)
    expect(peerRelay.hosting).toBe(true)

    const members: RelayMember[] = [
      { connectionId: 'conn_a', userId: 'u_host', data: hostMock.presences.at(-1) },
      { connectionId: 'conn_b', userId: 'u_peer', data: peerMock.presences.at(-1) },
    ]

    hostRelay.receive({ type: 'presence', members })
    peerRelay.receive({ type: 'presence', members })

    expect(hostRelay.hosting).toBe(true)
    expect(peerRelay.hosting).toBe(false)
    expect(peerRelay.hostConnectionId).toBe('conn_a')

    // Host broadcasts a real Chapter 2 snapshot and ensures frame <= 12 KiB
    const sim = new GameSimulation({ mode: 'coop', chapterId: 'ch2', seed: 11, headless: true })
    sim.zoneIndex = 2
    sim.step(0.016)
    clock += 2500 // force keyframe interval
    hostRelay.queueSnapshot(sim.getSnapshot())
    expect(hostRelay.flush()).toBe(true)

    const sent = hostMock.broadcasts.at(-1)!
    expect(sent.event).toBe('game')
    expect(estimateFrameBytes(sent.data)).toBeLessThanOrEqual(FRAME_BYTES)

    // Deliver host frame to peer
    peerRelay.receive({
      type: 'broadcast',
      connectionId: 'conn_a',
      userId: 'u_host',
      event: sent.event,
      data: sent.data,
    })
    expect(peerRelay.latestKeyframe?.chapterId).toBe('ch2')
    expect(peerRelay.latestKeyframe?.zoneIndex).toBe(2)

    // Host drops! Presence now contains only peer -> automatic host migration!
    peerRelay.receive({
      type: 'presence',
      members: [{ connectionId: 'conn_b', userId: 'u_peer', data: peerMock.presences.at(-1) }],
    })

    expect(peerRelay.hosting).toBe(true)
    expect(peerBecameHost).toBe(true)
    expect(migratedChapter).toBe('ch2')
    expect(migratedZone).toBe(2)
  })

  it('survives 5-minute ticket renewal seamlessly without losing host seniority or keyframe', () => {
    let clock = 50_000
    const mock = createMockTransport()
    const relay = new KnightfallRelay(
      { handle: 'sir_kairo', knightId: 'orange', level: 8 },
      mock.transport,
      {},
      () => clock,
      5000,
    )

    relay.receive({ type: 'ready', connectionId: 'conn_1', userId: 'u1' })
    const p1 = mock.presences.at(-1) as { revision: number; joinedAt: number }
    expect(p1.revision).toBe(1)

    // Simulate 5-minute ticket renewal producing a brand-new connectionId for the same session
    clock += 300_000
    relay.receive({ type: 'ready', connectionId: 'conn_2', userId: 'u1' })
    const p2 = mock.presences.at(-1) as { revision: number; joinedAt: number }
    expect(p2.revision).toBe(2)
    expect(p2.joinedAt).toBe(5000) // preserved seniority!

    // Even if old TCP socket lingers in presence briefly, electHost deduplicates by (userId, session) keeping highest revision
    const elected = electHost([
      { connectionId: 'conn_1', userId: 'u1', data: p1 },
      { connectionId: 'conn_2', userId: 'u1', data: p2 },
    ])
    expect(elected.active.length).toBe(1)
    expect(elected.host?.connectionId).toBe('conn_2')
  })

  it('filters profanity and enforces chat rate limits', () => {
    let clock = 10_000
    const mock = createMockTransport()
    const relay = new KnightfallRelay(
      { handle: 'lulu_pink', knightId: 'pink', level: 7 },
      mock.transport,
      {},
      () => clock,
    )
    relay.receive({ type: 'ready', connectionId: 'c1', userId: 'u1' })

    expect(filterProfanity('what the fuck nice juggle')).toBe('what the **** nice juggle')

    const first = relay.sendChat('watch the catapult!')
    expect(first.ok).toBe(true)
    const spam = relay.sendChat('spam too fast')
    expect(spam.ok).toBe(false)

    clock += 2000
    const next = relay.sendChat('gg!')
    expect(next.ok).toBe(true)
  })

  it('restarts the host stream for a late joiner, on presence and on a sync request after a gap', () => {
    let clock = 10_000
    const hostMock = createMockTransport()
    const earlyMock = createMockTransport()
    const lateMock = createMockTransport()
    const earlySnaps: WorldSnapshot[] = []
    const lateSnaps: Array<{ snap: WorldSnapshot; keyframe: boolean }> = []

    const host = new KnightfallRelay({ handle: 'host', knightId: 'red', level: 3 }, hostMock.transport, {}, () => clock, 1000)
    const early = new KnightfallRelay(
      { handle: 'early', knightId: 'blue', level: 2 },
      earlyMock.transport,
      { onSnapshot: (snap) => earlySnaps.push(snap) },
      () => clock,
      2000,
    )
    const late = new KnightfallRelay(
      { handle: 'late', knightId: 'green', level: 1 },
      lateMock.transport,
      { onSnapshot: (snap, keyframe) => lateSnaps.push({ snap, keyframe }) },
      () => clock,
      3000,
    )
    host.receive({ type: 'ready', connectionId: 'a', userId: 'u_a' })
    early.receive({ type: 'ready', connectionId: 'b', userId: 'u_b' })
    const twoMembers: RelayMember[] = [
      { connectionId: 'a', userId: 'u_a', data: hostMock.presences.at(-1) },
      { connectionId: 'b', userId: 'u_b', data: earlyMock.presences.at(-1) },
    ]
    host.receive({ type: 'presence', members: twoMembers })
    early.receive({ type: 'presence', members: twoMembers })

    const sim = new GameSimulation({ mode: 'coop', chapterId: 'ch1', headless: true })
    const sendSnapshot = () => {
      clock += 100
      sim.step(0.1)
      host.queueSnapshot(sim.getSnapshot())
      expect(host.flush()).toBe(true)
      return hostMock.broadcasts.at(-1)!
    }
    for (let i = 0; i < 3; i++) early.receive(asBroadcast('a', sendSnapshot()))
    expect(earlySnaps.length).toBe(3)

    // The late joiner sees the host before the host sees it: mid-stream frames are a gap.
    late.receive({ type: 'ready', connectionId: 'c', userId: 'u_c' })
    const threeMembers: RelayMember[] = [
      ...twoMembers,
      { connectionId: 'c', userId: 'u_c', data: lateMock.presences.at(-1) },
    ]
    late.receive({ type: 'presence', members: threeMembers })
    expect(late.hosting).toBe(false)
    const midStream = sendSnapshot()
    expect(frameOffset(midStream)).toBeGreaterThan(0)
    late.receive(asBroadcast('a', midStream))
    expect(lateSnaps.length).toBe(0)
    const syncRequest = lateMock.broadcasts.at(-1)!
    expect(syncRequest).toEqual({ event: 'sync', data: { to: 'a' } })

    // The host restarts at offset 0 with a keyframe; everyone's inbox accepts it.
    host.receive(asBroadcast('c', syncRequest))
    const restarted = sendSnapshot()
    expect(frameOffset(restarted)).toBe(0)
    late.receive(asBroadcast('a', restarted))
    early.receive(asBroadcast('a', restarted))
    expect(lateSnaps.length).toBe(1)
    expect(lateSnaps[0]!.keyframe).toBe(true)
    expect(earlySnaps.length).toBe(4)
    late.receive(asBroadcast('a', sendSnapshot()))
    expect(lateSnaps.length).toBe(2)

    // A newcomer in presence also restarts the stream, without waiting for a sync request.
    sendSnapshot()
    host.receive({ type: 'presence', members: threeMembers })
    expect(frameOffset(sendSnapshot())).toBe(0)
  })

  it('gives each remote human a fighter on the host and keeps the joiner own fighter local', () => {
    const hostSim = new GameSimulation({ mode: 'coop', chapterId: 'ch1', includeBots: true, headless: true })
    expect(hostSim.fighters.length).toBe(4)
    hostSim.syncRemoteHumans([{ id: 'u_join', handle: 'joiner', knightId: 'blue', level: 4, gold: 140 }])
    const joinerOnHost = hostSim.fighters.find((f) => f.id === 'u_join')!
    expect(joinerOnHost).toMatchObject({ isHuman: true, isRemote: true, knightId: 'blue', level: 4, gold: 140 })
    expect(hostSim.fighters.length).toBe(4) // took a bot's place
    expect(new Set(hostSim.fighters.map((f) => f.slot)).size).toBe(4)

    // Peer input drives the joiner's knight
    hostSim.setInput('u_join', { moveX: 1 })
    const startX = joinerOnHost.x
    for (let i = 0; i < 20; i++) hostSim.step(0.016)
    expect(joinerOnHost.x).toBeGreaterThan(startX)

    // The joiner adopts the host world: its own fighter stays local, its own bots go
    const joinerSim = new GameSimulation({
      mode: 'coop',
      chapterId: 'ch1',
      includeBots: true,
      headless: true,
      profile: createDefaultProfile('u_join'),
    })
    joinerSim.applySnapshot(hostSim.getSnapshot(), 'u_join')
    expect(joinerSim.fighters.map((f) => f.id).sort()).toEqual(hostSim.fighters.map((f) => f.id).sort())
    expect(joinerSim.getLocalHuman()?.id).toBe('u_join')
    expect(joinerSim.fighters.filter((f) => !f.isRemote).length).toBe(1)

    // Untrusted presence: unknown knights fall back; a player who left loses their fighter
    hostSim.syncRemoteHumans([{ id: 'u_odd', handle: 'odd', knightId: 'toString', level: 1e9, gold: 0 }])
    expect(hostSim.fighters.some((f) => f.id === 'u_join')).toBe(false)
    expect(hostSim.fighters.find((f) => f.id === 'u_odd')).toMatchObject({ knightId: 'red', level: 99 })
  })

  it('coalesces non-host input per flush so a tap between flushes reaches the host', () => {
    const hostMock = createMockTransport()
    const peerMock = createMockTransport()
    const received: Array<Record<string, unknown>> = []
    const host = new KnightfallRelay({ handle: 'h', knightId: 'red', level: 1 }, hostMock.transport, {
      onPeerInput: (_id, _handle, _knight, input) => received.push(input),
    }, () => 0, 1000)
    const peer = new KnightfallRelay({ handle: 'p', knightId: 'blue', level: 1 }, peerMock.transport, {}, () => 0, 2000)
    host.receive({ type: 'ready', connectionId: 'a', userId: 'u_a' })
    peer.receive({ type: 'ready', connectionId: 'b', userId: 'u_b' })
    const members: RelayMember[] = [
      { connectionId: 'a', userId: 'u_a', data: hostMock.presences.at(-1) },
      { connectionId: 'b', userId: 'u_b', data: peerMock.presences.at(-1) },
    ]
    host.receive({ type: 'presence', members })
    peer.receive({ type: 'presence', members })

    // Five frames between flushes: a one-frame light attack, then movement
    peer.queueInput({ moveX: 0, light: true })
    for (let i = 0; i < 4; i++) peer.queueInput({ moveX: 1, light: false })
    expect(peer.flush()).toBe(true)
    host.receive(asBroadcast('b', peerMock.broadcasts.at(-1)!))
    expect(received).toEqual([expect.objectContaining({ moveX: 1, light: true })])
  })
})

