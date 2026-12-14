// Compact framing below Freebuff Sites Realtime's 16 KiB frame cap & 20 fps rate cap.
export const FRAME_BYTES = 12_000
export const MAX_BUFFER = 256_000
export const FLUSH_MS = 83 // ~12 Hz broadcast flush
export const KEYFRAME_MS = 2_000 // full snapshot every 2 seconds for <500ms host migration
export const MAX_PLAYERS = 4
export const CHAT_COOLDOWN_MS = 1_500
export const CHAT_MAX_LEN = 140

const BLOCKED_WORDS = [
  'fuck',
  'shit',
  'bitch',
  'asshole',
  'cunt',
  'dick',
  'bastard',
  'slut',
  'whore',
  'nigger',
  'faggot',
]

export function filterProfanity(raw: string): string {
  let clean = raw.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, CHAT_MAX_LEN)
  for (const word of BLOCKED_WORDS) {
    const re = new RegExp(`\\b${word}\\w*\\b`, 'gi')
    clean = clean.replace(re, (m) => '*'.repeat(m.length))
  }
  return clean
}

export function encodePacket(payload: unknown): string {
  const json = JSON.stringify(payload)
  const bytes = new TextEncoder().encode(json)
  let binary = ''
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]!)
  return btoa(binary) + '\n'
}

export function decodePacket<T = unknown>(line: string): T {
  const binary = atob(line)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  const json = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  return JSON.parse(json) as T
}

export class Outbox {
  private text = ''
  private offset = 0

  push(text: string): boolean {
    if (this.text.length + text.length > MAX_BUFFER) {
      // Drop stale queued frames cleanly rather than crashing live co-op
      this.text = ''
    }
    this.text += text
    return true
  }

  peek(size: number): [number, string] {
    return [this.offset, this.text.slice(0, size)]
  }

  consume(size: number): void {
    this.text = this.text.slice(size)
    this.offset += size
  }

  get pendingBytes(): number {
    return this.text.length
  }
}

export class Inbox {
  private text = ''
  private offset = 0

  read(offset: number, data: string): string[] {
    if (typeof data !== 'string' || data.length > FRAME_BYTES) return []
    // Tolerate stream reset on reconnect / host migration
    if (offset === 0 && this.offset !== 0) {
      this.text = ''
      this.offset = 0
    }
    if (offset !== this.offset || this.text.length + data.length > MAX_BUFFER) {
      return []
    }
    this.offset += data.length
    this.text += data
    const lines = this.text.split('\n')
    this.text = lines.pop()!
    return lines.filter((l) => l.length > 0)
  }

  /** The offset the next fragment must start at; a fragment elsewhere (other than 0) is a gap. */
  get nextOffset(): number {
    return this.offset
  }

  reset(): void {
    this.text = ''
    this.offset = 0
  }
}

export function estimateFrameBytes(frame: unknown): number {
  return new TextEncoder().encode(JSON.stringify(frame)).length
}
