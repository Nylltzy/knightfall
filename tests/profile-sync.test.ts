import { describe, expect, it } from 'bun:test'
import { createDefaultProfile, mergeProfile } from '../src/game/profile'
import { ProfileSync, type RemoteResult } from '../src/game/profileSync'
import type { PlayerProfile } from '../src/game/types'

function profile(edit: (p: PlayerProfile) => void): PlayerProfile {
  const p = createDefaultProfile('guest:1', 'knight_1')
  edit(p)
  return p
}

describe('mergeProfile', () => {
  const ahead = profile((p) => {
    p.clearedChapters = ['ch1', 'ch2']
    p.unlockedOrbs.push('bitey_bat')
    p.knights.red.level = 8
    p.knights.red.xp = 40
    p.arenaWins = 3
    p.stageBests = { ch1: { score: 9_000, timeMs: 80_000 } }
    p.gold = 400
    p.updatedAt = 1_000
  })
  const behind = profile((p) => {
    p.clearedChapters = ['ch1']
    p.knights.blue.level = 5
    p.stageBests = { ch1: { score: 7_000, timeMs: 64_000 }, ch2: { score: 3_000, timeMs: null } }
    p.gold = 90
    p.soundMuted = true
    p.updatedAt = 2_000
  })

  it('keeps progress from both copies, whichever way round they merge', () => {
    for (const merged of [mergeProfile(ahead, behind), mergeProfile(behind, ahead)]) {
      expect(merged.clearedChapters.sort()).toEqual(['ch1', 'ch2'])
      expect(merged.unlockedOrbs).toContain('bitey_bat')
      expect(merged.knights.red.level).toBe(8)
      expect(merged.knights.blue.level).toBe(5)
      expect(merged.arenaWins).toBe(3)
      expect(merged.stageBests).toEqual({
        ch1: { score: 9_000, timeMs: 64_000 },
        ch2: { score: 3_000, timeMs: null },
      })
      // Gold and settings come from the copy changed last.
      expect(merged.gold).toBe(90)
      expect(merged.soundMuted).toBe(true)
      expect(merged.updatedAt).toBe(2_000)
    }
  })

  it('reads an old saved profile with none of the new fields', () => {
    const legacy = { gold: 220, clearedChapters: ['ch1'], arenaWins: 2 } as Partial<PlayerProfile>
    const merged = mergeProfile(createDefaultProfile(), legacy)
    expect(merged.gold).toBe(220)
    expect(merged.clearedChapters).toEqual(['ch1'])
    expect(merged.stageBests).toEqual({})
    expect(merged.arenaKos).toBe(0)
  })
})

function fakeTimers() {
  const pending = new Map<number, () => void>()
  let next = 1
  return {
    setTimer: (fn: () => void) => {
      pending.set(next, fn)
      return next++
    },
    clearTimer: (h: unknown) => {
      pending.delete(h as number)
    },
    fire() {
      const fns = [...pending.values()]
      pending.clear()
      for (const fn of fns) fn()
    },
    get count() {
      return pending.size
    },
  }
}

describe('ProfileSync', () => {
  it('never writes before it has read and merged the server copy', async () => {
    const server = profile((p) => {
      p.clearedChapters = ['ch1', 'ch2', 'ch3']
      p.updatedAt = 50
    })
    let loadOk = false
    const saved: PlayerProfile[] = []
    const adopted: PlayerProfile[] = []
    const timers = fakeTimers()
    const sync = new ProfileSync({
      load: async (): Promise<RemoteResult> => (loadOk ? { ok: true, profile: server } : { ok: false }),
      save: async (p) => {
        saved.push(p)
        return { ok: true, profile: mergeProfile(server, p) }
      },
      adopt: (p) => adopted.push(p),
      setTimer: timers.setTimer,
      clearTimer: timers.clearTimer,
    })

    const local = profile((p) => {
      p.clearedChapters = ['ch1']
      p.updatedAt = 100
    })
    sync.schedule(local)
    await sync.flush()
    expect(saved).toEqual([]) // the server could not be read: nothing written
    expect(timers.count).toBe(1) // a retry is queued

    loadOk = true
    await sync.flush()
    expect(saved.length).toBe(1)
    expect(saved[0]!.clearedChapters.sort()).toEqual(['ch1', 'ch2', 'ch3'])
    expect(adopted[0]!.clearedChapters.sort()).toEqual(['ch1', 'ch2', 'ch3'])
  })

  it('coalesces quick changes into one save', async () => {
    const saved: PlayerProfile[] = []
    const timers = fakeTimers()
    const sync = new ProfileSync({
      load: async () => ({ ok: true, profile: null }),
      save: async (p) => {
        saved.push(p)
        return { ok: true, profile: p }
      },
      adopt: () => {},
      setTimer: timers.setTimer,
      clearTimer: timers.clearTimer,
    })
    await sync.pull(createDefaultProfile())
    for (let gold = 1; gold <= 5; gold++) sync.schedule(profile((p) => (p.gold = gold)))
    expect(timers.count).toBe(1)
    timers.fire()
    await sync.flush()
    expect(saved.map((p) => p.gold)).toEqual([5])
  })
})
