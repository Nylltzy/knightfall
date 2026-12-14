import type { ElementType, SimEvent } from '../types'

class KnightfallAudio {
  private ctx: AudioContext | null = null
  private sfxMuted = false
  private musicMuted = false
  private musicTimer: ReturnType<typeof setInterval> | null = null
  private beatStep = 0

  unlock(): void {
    if (typeof window === 'undefined') return
    if (!this.ctx) {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      if (AC) this.ctx = new AC()
    }
    if (this.ctx?.state === 'suspended') {
      void this.ctx.resume().catch(() => {})
    }
    if (!this.musicMuted && !this.musicTimer) {
      this.startMusicLoop()
    }
  }

  setSfxMuted(muted: boolean): void {
    this.sfxMuted = muted
  }

  setMusicMuted(muted: boolean): void {
    this.musicMuted = muted
    if (muted) {
      this.stopMusicLoop()
    } else if (this.ctx) {
      this.startMusicLoop()
    }
  }

  isSfxMuted(): boolean {
    return this.sfxMuted
  }

  isMusicMuted(): boolean {
    return this.musicMuted
  }

  private playTone(
    freq: number,
    endFreq: number,
    duration: number,
    type: OscillatorType,
    gainPeak: number,
  ): void {
    if (this.sfxMuted || !this.ctx || this.ctx.state !== 'running') return
    const now = this.ctx.currentTime
    const osc = this.ctx.createOscillator()
    const gain = this.ctx.createGain()
    osc.type = type
    osc.frequency.setValueAtTime(freq, now)
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration)
    gain.gain.setValueAtTime(gainPeak, now)
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration)
    osc.connect(gain)
    gain.connect(this.ctx.destination)
    osc.start(now)
    osc.stop(now + duration)
  }

  playEvent(ev: SimEvent): void {
    if (this.sfxMuted || !this.ctx || this.ctx.state !== 'running') return
    switch (ev.type) {
      case 'hit':
        this.playTone(ev.heavy ? 185 : 310, ev.heavy ? 58 : 110, ev.heavy ? 0.13 : 0.08, ev.heavy ? 'sawtooth' : 'triangle', ev.heavy ? 0.18 : 0.12)
        break
      case 'crit':
        this.playTone(540, 140, 0.16, 'sawtooth', 0.2)
        this.playTone(980, 620, 0.11, 'square', 0.1)
        break
      case 'parry':
        // Metallic shield clang!
        this.playTone(1380, 920, 0.18, 'triangle', 0.22)
        this.playTone(1960, 1520, 0.14, 'sine', 0.16)
        break
      case 'magic':
        this.playMagic(ev.element ?? 'storm')
        break
      case 'coin':
        this.playTone(988, 1318, 0.09, 'sine', 0.12)
        break
      case 'pickup':
        this.playTone(523, 784, 0.14, 'triangle', 0.14)
        break
      case 'jump':
        this.playTone(220, 440, 0.09, 'sine', 0.08)
        break
      case 'throw':
        this.playTone(340, 140, 0.15, 'triangle', 0.14)
        break
      case 'level_up':
        [523, 659, 784, 1046].forEach((note, idx) => {
          setTimeout(() => this.playTone(note, note * 1.02, 0.18, 'square', 0.12), idx * 75)
        })
        break
      case 'boss_intro':
        // Deep war horn blast!
        this.playTone(110, 98, 0.55, 'sawtooth', 0.22)
        this.playTone(165, 148, 0.52, 'triangle', 0.16)
        break
      case 'boss_defeat':
      case 'chapter_clear':
        [392, 523, 659, 784, 1046].forEach((note, idx) => {
          setTimeout(() => this.playTone(note, note, 0.22, 'triangle', 0.14), idx * 90)
        })
        break
      case 'beefy':
        this.playTone(140, 320, 0.28, 'sawtooth', 0.2)
        break
      case 'revive':
        this.playTone(440, 880, 0.2, 'sine', 0.15)
        break
      case 'death':
        this.playTone(320, 95, 0.25, 'sawtooth', 0.15)
        break
      default:
        break
    }
  }

  private playMagic(element: ElementType): void {
    switch (element) {
      case 'storm':
        this.playTone(880, 210, 0.18, 'sawtooth', 0.16)
        this.playTone(1240, 420, 0.12, 'square', 0.1)
        break
      case 'frost':
        this.playTone(1480, 880, 0.18, 'sine', 0.14)
        this.playTone(1980, 1280, 0.12, 'triangle', 0.1)
        break
      case 'flame':
        this.playTone(220, 75, 0.24, 'sawtooth', 0.18)
        break
      case 'venom':
        this.playTone(460, 190, 0.22, 'triangle', 0.14)
        break
      case 'love':
        this.playTone(659, 988, 0.16, 'sine', 0.14)
        this.playTone(880, 1318, 0.16, 'triangle', 0.1)
        break
      default:
        this.playTone(540, 260, 0.18, 'square', 0.14)
    }
  }

  private startMusicLoop(): void {
    if (this.musicTimer) return
    // Upbeat medieval-chiptune adventure melody (D minor / Dorian heroic bounce)
    const melody = [
      293.66, 0, 349.23, 392.0, 440.0, 0, 392.0, 349.23,
      329.63, 293.66, 261.63, 293.66, 349.23, 0, 329.63, 0,
      440.0, 0, 523.25, 587.33, 523.25, 440.0, 392.0, 349.23,
      392.0, 440.0, 349.23, 329.63, 293.66, 0, 293.66, 0,
    ]
    const bass = [
      146.83, 146.83, 174.61, 174.61, 196.0, 196.0, 164.81, 164.81,
    ]
    this.musicTimer = setInterval(() => {
      if (this.musicMuted || !this.ctx || this.ctx.state !== 'running') return
      const now = this.ctx.currentTime
      const m = melody[this.beatStep % melody.length]!
      if (m > 0) {
        const osc = this.ctx.createOscillator()
        const g = this.ctx.createGain()
        osc.type = 'square'
        osc.frequency.setValueAtTime(m, now)
        g.gain.setValueAtTime(0.032, now)
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.15)
        osc.connect(g)
        g.connect(this.ctx.destination)
        osc.start(now)
        osc.stop(now + 0.15)
      }
      if (this.beatStep % 4 === 0) {
        const b = bass[Math.floor(this.beatStep / 4) % bass.length]!
        const osc = this.ctx.createOscillator()
        const g = this.ctx.createGain()
        osc.type = 'triangle'
        osc.frequency.setValueAtTime(b, now)
        g.gain.setValueAtTime(0.045, now)
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.28)
        osc.connect(g)
        g.connect(this.ctx.destination)
        osc.start(now)
        osc.stop(now + 0.28)
      }
      this.beatStep += 1
    }, 175)
  }

  private stopMusicLoop(): void {
    if (this.musicTimer) {
      clearInterval(this.musicTimer)
      this.musicTimer = null
    }
  }
}

export const soundEngine = new KnightfallAudio()
