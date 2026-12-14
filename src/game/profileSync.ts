import { mergeProfile } from './profile'
import type { PlayerProfile } from './types'

export type RemoteResult = { ok: true; profile: Partial<PlayerProfile> | null } | { ok: false }

export interface ProfileSyncDeps {
  load: () => Promise<RemoteResult>
  save: (profile: PlayerProfile, keepalive: boolean) => Promise<RemoteResult>
  /** Called with the server's merged copy when it holds progress this device has not seen. */
  adopt: (serverCopy: PlayerProfile) => void
  delayMs?: number
  setTimer?: (fn: () => void, ms: number) => unknown
  clearTimer?: (handle: unknown) => void
}

/**
 * Keeps the server copy of the profile in step with this device. Saves are debounced; nothing is
 * written until the server copy has been read once and merged in, so a device that could not
 * load it never overwrites progress made elsewhere.
 */
export class ProfileSync {
  private pending: PlayerProfile | null = null
  private timer: unknown = null
  private remoteKnown = false
  private chain: Promise<void> = Promise.resolve()
  private readonly delayMs: number
  private readonly setTimer: (fn: () => void, ms: number) => unknown
  private readonly clearTimer: (handle: unknown) => void

  constructor(private readonly deps: ProfileSyncDeps) {
    this.delayMs = deps.delayMs ?? 1500
    this.setTimer = deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms))
    this.clearTimer = deps.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>))
  }

  /** Reads the server copy and merges it into `local` (the server wins ties). Null when unreachable. */
  async pull(local: PlayerProfile): Promise<PlayerProfile | null> {
    const res = await this.deps.load()
    if (!res.ok) return null
    this.remoteKnown = true
    return mergeProfile(local, res.profile)
  }

  /** Forgets everything about the previous player: the session now belongs to someone else. */
  reset(): void {
    if (this.timer !== null) this.clearTimer(this.timer)
    this.timer = null
    this.pending = null
    this.remoteKnown = false
  }

  /** Queues a save of `profile` after the debounce delay. */
  schedule(profile: PlayerProfile, delayMs = this.delayMs): void {
    this.pending = profile
    if (this.timer !== null) this.clearTimer(this.timer)
    this.timer = this.setTimer(() => {
      this.timer = null
      void this.flush()
    }, delayMs)
  }

  /** Saves the queued profile now (end of a run, page hide). */
  flush(keepalive = false): Promise<void> {
    if (this.timer !== null) {
      this.clearTimer(this.timer)
      this.timer = null
    }
    this.chain = this.chain.then(() => this.saveNow(keepalive))
    return this.chain
  }

  private async saveNow(keepalive: boolean): Promise<void> {
    const queued = this.pending
    if (!queued) return
    if (!this.remoteKnown) {
      const merged = await this.pull(queued)
      if (!merged) {
        this.retryLater(queued)
        return
      }
      // A newer copy may have been queued while the read was in flight: merge it on top.
      this.pending = mergeProfile(merged, this.pending ?? queued)
      this.deps.adopt(this.pending)
    }
    const toSave = this.pending ?? queued
    this.pending = null
    const res = await this.deps.save(toSave, keepalive)
    if (!res.ok) {
      this.retryLater(toSave)
      return
    }
    if (res.profile) this.deps.adopt(mergeProfile(toSave, res.profile))
  }

  private retryLater(fallback: PlayerProfile): void {
    this.schedule(this.pending ?? fallback, this.delayMs * 4)
  }
}
