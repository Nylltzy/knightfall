import { KNIGHTS, KNIGHT_LIST } from '../data/knights'
import { ORBS } from '../data/orbs'
import { WEAPONS } from '../data/weapons'
import type { KnightId, OrbDef, WeaponDef } from '../types'

const INK = '#16131a'

function createCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return c
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.lineTo(x + w - r, y)
  ctx.quadraticCurveTo(x + w, y, x + w, y + r)
  ctx.lineTo(x + w, y + h - r)
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h)
  ctx.lineTo(x + r, y + h)
  ctx.quadraticCurveTo(x, y + h, x, y + h - r)
  ctx.lineTo(x, y + r)
  ctx.quadraticCurveTo(x, y, x + r, y)
  ctx.closePath()
}

function renderWeaponSprite(w: WeaponDef): HTMLCanvasElement {
  const c = createCanvas(96, 48)
  const ctx = c.getContext('2d')!
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  const cy = 24
  ctx.strokeStyle = INK
  ctx.lineWidth = 3.2

  // Hilt & grip (always near left-center at x=16 so hand pivot aligns cleanly)
  ctx.fillStyle = '#5c3a21'
  drawRoundedRect(ctx, 8, cy - 3.5, 16, 7, 2)
  ctx.fill()
  ctx.stroke()

  switch (w.shape) {
    case 'mace': {
      // Shaft
      ctx.fillStyle = '#78716c'
      drawRoundedRect(ctx, 20, cy - 3.5, 34, 7, 2)
      ctx.fill()
      ctx.stroke()
      // Iconic Sawblade / Spiked Mace head (matching screenshot!)
      ctx.fillStyle = w.primaryColor
      ctx.beginPath()
      ctx.arc(64, cy, 14, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
      // Cel-shaded inner bevel
      ctx.fillStyle = w.accentColor
      ctx.beginPath()
      ctx.arc(64, cy, 6.5, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
      // Saw teeth
      ctx.fillStyle = w.primaryColor
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2
        const tx = 64 + Math.cos(a) * 16.5
        const ty = cy + Math.sin(a) * 16.5
        ctx.beginPath()
        ctx.arc(tx, ty, 3, 0, Math.PI * 2)
        ctx.fill()
        ctx.stroke()
      }
      break
    }

    case 'lollipop': {
      // Stick
      ctx.fillStyle = '#f8fafc'
      drawRoundedRect(ctx, 18, cy - 3, 36, 6, 2)
      ctx.fill()
      ctx.stroke()
      // Swirly peppermint head with bite mark!
      ctx.fillStyle = w.primaryColor
      ctx.beginPath()
      ctx.arc(64, cy, 15, 0.25, Math.PI * 2 - 0.25)
      ctx.lineTo(64, cy)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      // Swirl stripes
      ctx.strokeStyle = w.accentColor
      ctx.lineWidth = 3.2
      ctx.beginPath()
      ctx.arc(64, cy, 9, 0.5, Math.PI * 1.65)
      ctx.stroke()
      ctx.beginPath()
      ctx.arc(64, cy, 4.5, 0.7, Math.PI * 1.9)
      ctx.stroke()
      break
    }

    case 'axe': {
      ctx.fillStyle = '#78350f'
      drawRoundedRect(ctx, 18, cy - 3.5, 44, 7, 2)
      ctx.fill()
      ctx.stroke()
      // Curved barbarian axe blade
      ctx.fillStyle = w.primaryColor
      ctx.beginPath()
      ctx.moveTo(46, cy - 4)
      ctx.quadraticCurveTo(58, cy - 18, 72, cy - 15)
      ctx.quadraticCurveTo(64, cy, 72, cy + 15)
      ctx.quadraticCurveTo(58, cy + 18, 46, cy + 4)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      // Highlight edge
      ctx.strokeStyle = '#ffffff'
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.moveTo(67, cy - 12)
      ctx.quadraticCurveTo(61, cy, 67, cy + 12)
      ctx.stroke()
      break
    }

    case 'hammer': {
      ctx.fillStyle = '#78350f'
      drawRoundedRect(ctx, 16, cy - 4, 42, 8, 2)
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = w.primaryColor
      drawRoundedRect(ctx, 50, cy - 16, 24, 32, 6)
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = w.accentColor
      drawRoundedRect(ctx, 55, cy - 12, 14, 7, 2)
      ctx.fill()
      ctx.stroke()
      break
    }

    case 'scythe': {
      ctx.fillStyle = '#312e81'
      drawRoundedRect(ctx, 14, cy - 3.5, 58, 7, 2)
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = w.primaryColor
      ctx.beginPath()
      ctx.moveTo(62, cy - 4)
      ctx.quadraticCurveTo(86, cy - 14, 76, cy + 19)
      ctx.quadraticCurveTo(68, cy + 5, 54, cy + 2)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      break
    }

    case 'scepter': {
      ctx.fillStyle = w.primaryColor
      drawRoundedRect(ctx, 16, cy - 3.5, 44, 7, 2)
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = w.accentColor
      ctx.beginPath()
      ctx.moveTo(62, cy - 13)
      ctx.lineTo(75, cy)
      ctx.lineTo(62, cy + 13)
      ctx.lineTo(52, cy)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      break
    }

    case 'spear': {
      ctx.fillStyle = '#92400e'
      drawRoundedRect(ctx, 12, cy - 3, 52, 6, 2)
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = w.primaryColor
      ctx.beginPath()
      ctx.moveTo(60, cy - 9)
      ctx.lineTo(88, cy)
      ctx.lineTo(60, cy + 9)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      break
    }

    case 'cleaver': {
      ctx.fillStyle = w.primaryColor
      ctx.beginPath()
      ctx.moveTo(22, cy - 6)
      ctx.lineTo(76, cy - 13)
      ctx.lineTo(80, cy + 9)
      ctx.lineTo(22, cy + 7)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = w.accentColor
      ctx.beginPath()
      ctx.arc(64, cy - 3, 4, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
      break
    }

    case 'dagger': {
      // Crossguard
      ctx.fillStyle = w.accentColor
      drawRoundedRect(ctx, 21, cy - 10, 6, 20, 2)
      ctx.fill()
      ctx.stroke()
      // Short nimble blade
      ctx.fillStyle = w.primaryColor
      ctx.beginPath()
      ctx.moveTo(26, cy - 6)
      ctx.lineTo(58, cy - 3)
      ctx.lineTo(66, cy)
      ctx.lineTo(58, cy + 4)
      ctx.lineTo(26, cy + 6)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      break
    }

    case 'greatsword': {
      ctx.fillStyle = w.accentColor
      drawRoundedRect(ctx, 20, cy - 13, 8, 26, 3)
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = w.primaryColor
      ctx.beginPath()
      ctx.moveTo(28, cy - 9)
      ctx.lineTo(78, cy - 7)
      ctx.lineTo(90, cy)
      ctx.lineTo(78, cy + 7)
      ctx.lineTo(28, cy + 9)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      ctx.strokeStyle = '#ffffff'
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.moveTo(32, cy - 3)
      ctx.lineTo(76, cy - 2)
      ctx.stroke()
      break
    }

    case 'sword':
    default: {
      // Crossguard
      ctx.fillStyle = w.accentColor
      drawRoundedRect(ctx, 21, cy - 11, 7, 22, 2.5)
      ctx.fill()
      ctx.stroke()
      // Blade
      ctx.fillStyle = w.primaryColor
      ctx.beginPath()
      ctx.moveTo(28, cy - 7)
      ctx.lineTo(68, cy - 5)
      ctx.lineTo(80, cy)
      ctx.lineTo(68, cy + 5)
      ctx.lineTo(28, cy + 7)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      // Rim sheen
      ctx.strokeStyle = '#ffffff'
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.moveTo(32, cy - 2.5)
      ctx.lineTo(66, cy - 1.5)
      ctx.stroke()
      break
    }
  }

  return c
}

function renderOrbSprite(orb: OrbDef): HTMLCanvasElement {
  const c = createCanvas(44, 44)
  const ctx = c.getContext('2d')!
  const cx = 22
  const cy = 23
  ctx.strokeStyle = INK
  ctx.lineWidth = 2.8

  // Plump floating Animal Orb body (inspired by Owlet in Castle Crashers screenshot!)
  ctx.fillStyle = orb.bodyColor
  ctx.beginPath()
  ctx.arc(cx, cy, 13.5, 0, Math.PI * 2)
  ctx.fill()
  ctx.stroke()

  // Belly / face patch
  ctx.fillStyle = orb.accentColor
  ctx.beginPath()
  ctx.ellipse(cx + 2, cy + 2, 8.5, 7.5, 0, 0, Math.PI * 2)
  ctx.fill()

  // Species flair
  if (orb.species === 'ram') {
    ctx.fillStyle = '#a16207'
    ctx.beginPath()
    ctx.arc(cx - 10, cy - 6, 5, 0, Math.PI * 2)
    ctx.arc(cx + 10, cy - 6, 5, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
  } else if (orb.species === 'bat') {
    ctx.fillStyle = '#3b0764'
    ctx.beginPath()
    ctx.moveTo(cx - 12, cy)
    ctx.lineTo(cx - 20, cy - 8)
    ctx.lineTo(cx - 16, cy + 4)
    ctx.closePath()
    ctx.fill()
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(cx + 12, cy)
    ctx.lineTo(cx + 20, cy - 8)
    ctx.lineTo(cx + 16, cy + 4)
    ctx.closePath()
    ctx.fill()
    ctx.stroke()
  } else if (orb.species === 'owl' || orb.species === 'hawk' || orb.species === 'cardinal') {
    // Little wings
    ctx.fillStyle = orb.bodyColor
    ctx.beginPath()
    ctx.ellipse(cx - 12, cy + 1, 4, 6.5, -0.3, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
  }

  // Expressive big cartoon eyes!
  if (orb.species === 'beholder') {
    ctx.fillStyle = '#ffffff'
    ctx.beginPath()
    ctx.arc(cx + 2, cy - 1, 7, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = '#dc2626'
    ctx.beginPath()
    ctx.arc(cx + 4, cy - 1, 3, 0, Math.PI * 2)
    ctx.fill()
  } else {
    ctx.fillStyle = '#ffffff'
    ctx.beginPath()
    ctx.arc(cx - 2, cy - 2, 4.2, 0, Math.PI * 2)
    ctx.arc(cx + 7, cy - 2, 4.2, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = INK
    ctx.beginPath()
    ctx.arc(cx - 1, cy - 2, 1.9, 0, Math.PI * 2)
    ctx.arc(cx + 8, cy - 2, 1.9, 0, Math.PI * 2)
    ctx.fill()

    // Cute beak / snout
    ctx.fillStyle = orb.species === 'pig' ? '#f472b6' : '#f59e0b'
    ctx.beginPath()
    ctx.moveTo(cx + 1, cy + 1)
    ctx.lineTo(cx + 6, cy + 3)
    ctx.lineTo(cx + 1, cy + 6)
    ctx.closePath()
    ctx.fill()
    ctx.stroke()
  }

  return c
}

function renderKnightPortrait(id: KnightId): HTMLCanvasElement {
  const def = KNIGHTS[id]
  const c = createCanvas(64, 64)
  const ctx = c.getContext('2d')!

  // Comic framed backdrop
  const bg = ctx.createLinearGradient(0, 0, 0, 64)
  bg.addColorStop(0, '#334155')
  bg.addColorStop(1, '#0f172a')
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, 64, 64)

  // Subtle magic aura
  ctx.fillStyle = def.magicColor + '33'
  ctx.beginPath()
  ctx.arc(32, 34, 24, 0, Math.PI * 2)
  ctx.fill()

  // Cylindrical Castle Crashers Helmet
  ctx.strokeStyle = INK
  ctx.lineWidth = 3.2
  ctx.fillStyle = def.primaryColor
  drawRoundedRect(ctx, 14, 10, 36, 44, 7)
  ctx.fill()

  // Cel shadow right half
  ctx.fillStyle = def.secondaryColor
  ctx.fillRect(36, 12, 12, 40)

  // White T-cross lower faceplate (signature Castle Crashers visor!)
  ctx.fillStyle = '#f8fafc'
  ctx.fillRect(16, 31, 32, 22)
  ctx.fillRect(28, 12, 8, 22)

  // Pink knight forehead heart!
  if (id === 'pink') {
    ctx.fillStyle = '#fda4af'
    ctx.beginPath()
    ctx.arc(29, 19, 4, 0, Math.PI * 2)
    ctx.arc(35, 19, 4, 0, Math.PI * 2)
    ctx.moveTo(25.5, 21)
    ctx.lineTo(32, 28)
    ctx.lineTo(38.5, 21)
    ctx.fill()
  }

  // Re-stroke helmet outline crisp on top
  drawRoundedRect(ctx, 14, 10, 36, 44, 7)
  ctx.stroke()

  // Visor horizontal slit & expressive eyes
  ctx.fillStyle = INK
  ctx.fillRect(17, 32, 30, 6)
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(21, 33.5, 7, 3.2)
  ctx.fillRect(36, 33.5, 7, 3.2)

  // Vertical breathing cross on lower faceplate
  ctx.fillStyle = INK
  ctx.fillRect(30.5, 38, 3, 12)
  ctx.fillRect(26, 44, 12, 2.5)

  return c
}

function renderCrateSprite(): HTMLCanvasElement {
  const c = createCanvas(56, 56)
  const ctx = c.getContext('2d')!
  ctx.strokeStyle = INK
  ctx.lineWidth = 3
  ctx.fillStyle = '#a16207'
  drawRoundedRect(ctx, 6, 8, 44, 42, 4)
  ctx.fill()
  ctx.stroke()
  ctx.fillStyle = '#ca8a04'
  ctx.fillRect(11, 13, 34, 32)
  ctx.strokeRect(11, 13, 34, 32)
  ctx.beginPath()
  ctx.moveTo(11, 13)
  ctx.lineTo(45, 45)
  ctx.moveTo(45, 13)
  ctx.lineTo(11, 45)
  ctx.stroke()
  return c
}

function renderBarrelSprite(): HTMLCanvasElement {
  const c = createCanvas(52, 58)
  const ctx = c.getContext('2d')!
  ctx.strokeStyle = INK
  ctx.lineWidth = 3
  ctx.fillStyle = '#92400e'
  ctx.beginPath()
  ctx.ellipse(26, 30, 18, 22, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.stroke()
  // Iron hoops
  ctx.fillStyle = '#475569'
  ctx.fillRect(9, 18, 34, 5)
  ctx.strokeRect(9, 18, 34, 5)
  ctx.fillRect(9, 36, 34, 5)
  ctx.strokeRect(9, 36, 34, 5)
  return c
}

export class SpriteAtlas {
  readonly weapons = new Map<string, HTMLCanvasElement>()
  readonly orbs = new Map<string, HTMLCanvasElement>()
  readonly portraits = new Map<KnightId, HTMLCanvasElement>()
  readonly portraitUrls = new Map<KnightId, string>()
  readonly crate: HTMLCanvasElement
  readonly barrel: HTMLCanvasElement

  constructor() {
    for (const w of WEAPONS) {
      this.weapons.set(w.id, renderWeaponSprite(w))
    }
    for (const o of ORBS) {
      this.orbs.set(o.id, renderOrbSprite(o))
    }
    for (const k of KNIGHT_LIST) {
      const canvas = renderKnightPortrait(k.id)
      this.portraits.set(k.id, canvas)
      try {
        this.portraitUrls.set(k.id, canvas.toDataURL('image/png'))
      } catch {
        this.portraitUrls.set(k.id, '')
      }
    }
    this.crate = renderCrateSprite()
    this.barrel = renderBarrelSprite()
  }
}

let cachedAtlas: SpriteAtlas | null = null

export function getSpriteAtlas(): SpriteAtlas | null {
  if (typeof document === 'undefined') return null
  if (!cachedAtlas) cachedAtlas = new SpriteAtlas()
  return cachedAtlas
}

export function getKnightPortraitUrl(id: KnightId): string {
  const atlas = getSpriteAtlas()
  return atlas?.portraitUrls.get(id) ?? ''
}
