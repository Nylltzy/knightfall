import { KNIGHTS } from '../data/knights'
import { VIEW_HEIGHT, VIEW_WIDTH } from '../engine/combat'
import type { GameSimulation } from '../engine/simulation'
import type { Enemy, Fighter, HazardZone, MagicEffect, Pickup, Projectile, StageProp } from '../types'
import { drawStageBackground } from './backgrounds'
import { getSpriteAtlas, type SpriteAtlas } from './spriteAtlas'

const INK = '#16131a'

interface Drawable {
  z: number
  draw: (ctx: CanvasRenderingContext2D) => void
}

export class GameRenderer {
  private atlas: SpriteAtlas | null = null

  render(ctx: CanvasRenderingContext2D, sim: GameSimulation): void {
    if (!this.atlas) this.atlas = getSpriteAtlas()
    const atlas = this.atlas

    ctx.save()

    // Subtle micro-thump camera shake (strictly damped, <= 2.2px)
    if (sim.shakeTimer > 0) {
      const mag = Math.min(2.2, sim.shakeIntensity) * Math.min(1, sim.shakeTimer / 0.12)
      const ox = Math.sin(sim.elapsedSec * 48) * mag
      const oy = Math.cos(sim.elapsedSec * 40) * mag * 0.4
      ctx.translate(ox, oy)
    }

    // 1. Multi-layer Dan Paladin Parallax Background
    drawStageBackground(ctx, sim.chapter, sim.cameraX, sim.elapsedSec)

    // 2. Ground Hazard Telegraph Rings
    for (const h of sim.hazards) {
      this.drawHazard(ctx, h, sim.cameraX, sim.elapsedSec)
    }

    // 3. Collect all 2.5D entities for Y-sorted Painter's Order (sorted by Z!)
    const drawables: Drawable[] = []

    for (const prop of sim.props) {
      if (prop.hp <= 0 && prop.destructible) continue
      drawables.push({
        z: prop.z,
        draw: (c) => this.drawProp(c, prop, sim.cameraX, atlas),
      })
    }

    for (const p of sim.pickups) {
      drawables.push({
        z: p.z,
        draw: (c) => this.drawPickup(c, p, sim.cameraX),
      })
    }

    for (const fx of sim.magicEffects) {
      drawables.push({
        z: fx.z + 1,
        draw: (c) => this.drawMagicEffect(c, fx, sim.cameraX, sim.elapsedSec),
      })
    }

    for (const e of sim.enemies) {
      drawables.push({
        z: e.z,
        draw: (c) => this.drawEnemy(c, e, sim.cameraX),
      })
    }

    for (const f of sim.fighters) {
      drawables.push({
        z: f.z,
        draw: (c) =>
          this.drawFighter(c, f, sim.cameraX, sim.crownHolderId === f.id, sim.phase === 'victory', atlas),
      })
      if (f.orbId && f.state !== 'downed') {
        drawables.push({
          z: f.orbZ,
          draw: (c) => this.drawOrb(c, f, sim.cameraX, sim.elapsedSec, atlas),
        })
      }
    }

    for (const proj of sim.projectiles) {
      drawables.push({
        z: proj.z + 2,
        draw: (c) => this.drawProjectile(c, proj, sim.cameraX, sim.elapsedSec),
      })
    }

    drawables.sort((a, b) => a.z - b.z)
    for (const item of drawables) {
      item.draw(ctx)
    }

    // 4. Particles
    for (const pt of sim.particles) {
      const sx = pt.x - sim.cameraX
      const sy = pt.z - pt.y
      ctx.save()
      ctx.globalAlpha = pt.alpha
      ctx.translate(sx, sy)
      ctx.rotate(pt.rotation)
      ctx.fillStyle = pt.color
      ctx.strokeStyle = pt.outline ?? INK
      ctx.lineWidth = 2
      if (pt.shape === 'star') {
        this.drawStar(ctx, 0, 0, 5, pt.size, pt.size * 0.45)
        ctx.fill()
        ctx.stroke()
      } else {
        ctx.beginPath()
        ctx.arc(0, 0, pt.size * 0.65, 0, Math.PI * 2)
        ctx.fill()
        ctx.stroke()
      }
      ctx.restore()
    }

    // 5. Floating Damage Numbers & POW!/CRIT!/BOOM! Comic Starbursts
    for (const ft of sim.floatingTexts) {
      const margin = ft.text.length > 6 ? 96 : 44
      const sx = Math.max(margin, Math.min(VIEW_WIDTH - margin, ft.x - sim.cameraX))
      const sy = Math.max(36, ft.z - ft.y)
      const alpha = Math.min(1, ft.life / (ft.maxLife * 0.45))
      ctx.save()
      ctx.globalAlpha = alpha
      ctx.translate(sx, sy)

      if (ft.kind === 'burst') {
        ctx.fillStyle = '#fde047'
        ctx.strokeStyle = INK
        ctx.lineWidth = 3
        this.drawStar(ctx, 0, -4, 9, 32 * ft.scale, 18 * ft.scale)
        ctx.fill()
        ctx.stroke()
      }

      ctx.font = `900 ${Math.round(18 * ft.scale)}px "Trebuchet MS", Impact, sans-serif`
      ctx.textAlign = 'center'
      ctx.lineJoin = 'round'
      ctx.lineWidth = 5
      ctx.strokeStyle = INK
      ctx.strokeText(ft.text, 0, 0)
      ctx.fillStyle = ft.color
      ctx.fillText(ft.text, 0, 0)
      ctx.restore()
    }

    // 6. Dramatic Pulsing "GO! →" Comic Arrow
    if (sim.goArrowActive && sim.mode !== 'title') {
      this.drawGoArrow(ctx, sim.elapsedSec)
    }

    // 7. Crown Kiss-Off Mini-Brawl Banner
    if (sim.phase === 'crown_brawl') {
      this.drawCrownBrawlHud(ctx, sim.crownTimer)
    }

    ctx.restore()
  }

  private drawShadow(
    ctx: CanvasRenderingContext2D,
    sx: number,
    sz: number,
    rx: number,
    ry: number,
    height: number,
  ): void {
    const scale = Math.max(0.42, 1 - height / 290)
    ctx.fillStyle = 'rgba(15, 14, 22, 0.38)'
    ctx.beginPath()
    ctx.ellipse(sx, sz + 3, rx * scale, ry * scale, 0, 0, Math.PI * 2)
    ctx.fill()
  }

  private drawFighter(
    ctx: CanvasRenderingContext2D,
    f: Fighter,
    cameraX: number,
    hasCrown: boolean,
    isVictory: boolean,
    atlas: SpriteAtlas | null,
  ): void {
    const sx = f.x - cameraX
    const sz = f.z
    const kDef = KNIGHTS[f.knightId]
    const beefyScale = f.beefyTimer > 0 ? 1.42 : 1.0

    this.drawShadow(ctx, sx, sz, 22 * beefyScale, 8.5 * beefyScale, f.y)

    ctx.save()
    ctx.translate(sx, sz - f.y)
    // Apply Dan Paladin elastic squash-and-stretch around the knight's ground pivot!
    ctx.scale(f.facing * beefyScale * f.squashX, beefyScale * f.squashY)

    // Sprint / attack lean & air-spin windmill motion
    const walking = f.state === 'walk' || f.state === 'run'
    const runLean =
      f.state === 'run' || f.state === 'dash_attack'
        ? 0.16
        : f.state === 'attack_heavy'
          ? 0.12
          : f.state === 'hurt'
            ? -0.22
            : 0
    if (f.state === 'downed') {
      ctx.rotate(-Math.PI / 2)
      ctx.translate(-12, 16)
    } else if (f.state === 'airborne') {
      ctx.translate(0, -30)
      ctx.rotate(-f.animTime * 10)
      ctx.translate(0, 30)
    } else {
      ctx.rotate(runLean)
    }

    // Energetic Castle Crashers walk/run bounce & oval boot cycle
    const cycleRate = f.state === 'run' ? 18 : 12
    const bob = walking
      ? Math.abs(Math.sin(f.animTime * cycleRate)) * (f.state === 'run' ? 8 : 5.5)
      : Math.sin(f.animTime * 3.2) * 1.6
    const stride = walking ? Math.sin(f.animTime * cycleRate) * (f.state === 'run' ? 11 : 7) : 0
    const footLiftA = walking ? Math.max(0, Math.cos(f.animTime * cycleRate)) * 5 : 0
    const footLiftB = walking ? Math.max(0, -Math.cos(f.animTime * cycleRate)) * 5 : 0
    ctx.translate(0, -bob)

    ctx.strokeStyle = INK
    ctx.lineWidth = 3
    ctx.lineJoin = 'round'

    // Multi-segment fluttering cloth cape streaming dynamically behind the knight!
    const capeWave1 = Math.sin(f.animTime * 12 + f.slot) * 4.5
    const capeWave2 = Math.cos(f.animTime * 12 + f.slot) * 5.5
    const capeStretch = f.state === 'run' || f.state === 'dash_attack' ? 11 : walking ? 5 : 0
    ctx.fillStyle = kDef.capeColor
    ctx.beginPath()
    ctx.moveTo(-10, -34)
    ctx.quadraticCurveTo(-18 - capeStretch * 0.5, -22 + capeWave1, -24 - capeStretch, -7 + capeWave2)
    ctx.lineTo(-10 - capeStretch * 0.4, -4 + capeWave1 * 0.5)
    ctx.lineTo(-4, -9)
    ctx.closePath()
    ctx.fill()
    ctx.stroke()

    // Detached rounded oval cartoon boots (signature Flash puppet style!)
    ctx.fillStyle = '#334155'
    ctx.beginPath()
    ctx.ellipse(-7 - stride, -4 - footLiftA, 6.5, 4.5, walking ? -0.2 : 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
    ctx.beginPath()
    ctx.ellipse(7 + stride, -4 - footLiftB, 6.5, 4.5, walking ? 0.2 : 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()

    // White Armored Tunic with cel-shade shadow side & colored Cross Emblem
    ctx.fillStyle = f.hitFlash > 0 ? '#ffffff' : '#f1f5f9'
    ctx.beginPath()
    ctx.roundRect(-13, -34, 26, 25, 6)
    ctx.fill()
    ctx.fillStyle = 'rgba(15, 23, 42, 0.14)'
    ctx.fillRect(-13, -32, 7, 22)
    ctx.beginPath()
    ctx.roundRect(-13, -34, 26, 25, 6)
    ctx.stroke()
    // Royal tunic cross
    ctx.fillStyle = kDef.primaryColor
    ctx.fillRect(-3, -30, 6, 16)
    ctx.fillRect(-7, -25, 14, 5)
    // Leather waist belt + gold buckle
    ctx.fillStyle = '#451a03'
    ctx.fillRect(-13, -15, 26, 5)
    ctx.strokeRect(-13, -15, 26, 5)
    ctx.fillStyle = '#facc15'
    ctx.fillRect(-3, -15, 6, 5)

    // Floating Shield Hand (back arm)
    const blocking = f.state === 'block' || f.state === 'parry_flash'
    const shieldX = blocking ? 16 : -14 + Math.sin(f.animTime * 8) * 1.5
    const shieldY = blocking ? -27 : -21
    ctx.fillStyle = kDef.secondaryColor
    ctx.beginPath()
    ctx.roundRect(shieldX - 6.5, shieldY - 10, 13, 20, 5)
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = kDef.visorAccent
    ctx.beginPath()
    ctx.arc(shieldX, shieldY, 3.2, 0, Math.PI * 2)
    ctx.fill()

    // Tall Cylindrical Flat-Top Castle Crashers Helmet with rim highlight!
    ctx.fillStyle = f.hitFlash > 0 ? '#ffffff' : kDef.primaryColor
    ctx.beginPath()
    ctx.roundRect(-14, -65, 28, 35, 6)
    ctx.fill()
    // Left cel-shadow band & right rim highlight
    ctx.fillStyle = kDef.secondaryColor
    ctx.fillRect(-13, -63, 7, 31)
    ctx.fillStyle = 'rgba(255,255,255,0.22)'
    ctx.fillRect(8, -63, 4, 30)
    // White lower faceplate & vertical cross stripe
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(-12, -46, 24, 15)
    ctx.fillRect(-3, -63, 7, 18)
    // Pink Knight forehead heart!
    if (f.knightId === 'pink') {
      ctx.fillStyle = '#fda4af'
      ctx.beginPath()
      ctx.arc(-2, -57, 3.2, 0, Math.PI * 2)
      ctx.arc(3, -57, 3.2, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.beginPath()
    ctx.roundRect(-14, -65, 28, 35, 6)
    ctx.stroke()

    // Expressive Helmet Visor Eyes (reacting to combat, pain, dizzy, victory, blinking!)
    ctx.fillStyle = INK
    ctx.fillRect(-10, -45, 22, 6)
    this.drawKnightEyes(ctx, f, isVictory)

    // Helmet Plume swaying dynamically
    ctx.fillStyle = kDef.magicColor
    ctx.beginPath()
    ctx.moveTo(-4, -65)
    ctx.quadraticCurveTo(-15, -76, -22, -64 + capeWave1 * 0.5)
    ctx.lineTo(-4, -60)
    ctx.closePath()
    ctx.fill()
    ctx.stroke()

    // Golden Trophy Crown during Crown Kiss-Off
    if (hasCrown) {
      ctx.fillStyle = '#facc15'
      ctx.beginPath()
      ctx.moveTo(-11, -66)
      ctx.lineTo(-13, -80)
      ctx.lineTo(-5, -73)
      ctx.lineTo(0, -83)
      ctx.lineTo(5, -73)
      ctx.lineTo(13, -80)
      ctx.lineTo(11, -66)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
    }

    // Floating Detached Weapon Hand + Weapon Sprite + Crescent Smear Arcs!
    const swingAngle =
      f.state === 'air_spin'
        ? f.animTime * 28
        : f.state === 'attack_light' || f.state === 'air_attack'
          ? -1.15 + (1 - f.stateTimer / 0.2) * 2.45
          : f.state === 'attack_heavy' || f.state === 'dash_attack'
            ? -1.6 + (1 - f.stateTimer / 0.3) * 3.1
            : f.state === 'magic' || f.state === 'magic_jump'
              ? -1.25
              : Math.sin(f.animTime * 4.5) * 0.09

    const handX =
      f.state === 'attack_light' || f.state === 'attack_heavy' || f.state === 'dash_attack'
        ? 15
        : 11
    const handY = f.state === 'magic' ? -30 : -22

    // Smear Arc VFX (Dan Paladin crescent swoosh!)
    if (f.slashSmearTimer > 0) {
      this.drawSlashSmear(ctx, f)
    }

    ctx.save()
    ctx.translate(handX, handY)
    ctx.rotate(swingAngle)
    const weaponImg = atlas?.weapons.get(f.weaponId)
    if (weaponImg) {
      ctx.drawImage(weaponImg, -14, -24, 68, 34)
    } else {
      ctx.fillStyle = '#cbd5e1'
      ctx.fillRect(0, -4, 38, 8)
      ctx.strokeRect(0, -4, 38, 8)
    }
    // Floating gloved hand gripping the hilt!
    ctx.fillStyle = '#f1f5f9'
    ctx.strokeStyle = INK
    ctx.lineWidth = 2.6
    ctx.beginPath()
    ctx.arc(2, 0, 5.5, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
    ctx.restore()

    // Parry / Magic Glow Ring & Frozen Block
    if (f.state === 'parry_flash' || f.parryBuffTimer > 0) {
      ctx.strokeStyle = '#38bdf8'
      ctx.lineWidth = 3.5
      ctx.beginPath()
      ctx.arc(0, -34, 35, 0, Math.PI * 2)
      ctx.stroke()
    }
    if (f.frozenTimer > 0) {
      ctx.fillStyle = 'rgba(103, 232, 249, 0.45)'
      ctx.strokeStyle = '#0284c7'
      ctx.lineWidth = 2.5
      ctx.fillRect(-20, -68, 40, 72)
      ctx.strokeRect(-20, -68, 40, 72)
    }

    ctx.restore()

    // Unflipped Overhead Overlays (CPR bar, Emote bubble, Human Pointer)
    if (f.state === 'downed') {
      ctx.save()
      const bx = sx - 28
      const by = sz - 56
      ctx.fillStyle = '#111827'
      ctx.fillRect(bx, by, 56, 10)
      ctx.fillStyle = '#4ade80'
      ctx.fillRect(bx + 2, by + 2, 52 * Math.min(1, f.reviveProgress), 6)
      ctx.font = '900 11px sans-serif'
      ctx.textAlign = 'center'
      ctx.fillStyle = '#fef08a'
      ctx.strokeStyle = INK
      ctx.lineWidth = 3
      ctx.strokeText('CPR!', sx, by - 4)
      ctx.fillText('CPR!', sx, by - 4)
      ctx.restore()
    } else if (f.emoteText) {
      ctx.save()
      ctx.font = '800 11px sans-serif'
      const tw = ctx.measureText(f.emoteText).width + 14
      ctx.fillStyle = '#ffffff'
      ctx.strokeStyle = INK
      ctx.lineWidth = 2.5
      ctx.beginPath()
      ctx.roundRect(sx - tw / 2, sz - f.y - 98 * beefyScale, tw, 22, 8)
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = INK
      ctx.textAlign = 'center'
      ctx.fillText(f.emoteText, sx, sz - f.y - 83 * beefyScale)
      ctx.restore()
    } else if (f.isHuman) {
      ctx.save()
      ctx.fillStyle = '#fde047'
      ctx.strokeStyle = INK
      ctx.lineWidth = 2
      const py = sz - f.y - 80 * beefyScale
      ctx.beginPath()
      ctx.moveTo(sx, py + 7)
      ctx.lineTo(sx - 6, py)
      ctx.lineTo(sx + 6, py)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      ctx.restore()
    }
  }

  private drawKnightEyes(ctx: CanvasRenderingContext2D, f: Fighter, isVictory: boolean): void {
    const angry =
      f.state === 'attack_light' ||
      f.state === 'attack_heavy' ||
      f.state === 'dash_attack' ||
      f.state === 'air_spin' ||
      f.state === 'magic' ||
      f.beefyTimer > 0
    const hurt = f.state === 'hurt' || f.state === 'airborne'

    if (f.state === 'downed') {
      // Cartoon X X dizzy eyes!
      ctx.strokeStyle = '#f87171'
      ctx.lineWidth = 1.8
      for (const ex of [-3.5, 6.5]) {
        ctx.beginPath()
        ctx.moveTo(ex - 2.5, -44)
        ctx.lineTo(ex + 2.5, -40)
        ctx.moveTo(ex + 2.5, -44)
        ctx.lineTo(ex - 2.5, -40)
        ctx.stroke()
      }
      return
    }

    if (isVictory) {
      // Happy ^ ^ squinting eyes!
      ctx.strokeStyle = '#fef08a'
      ctx.lineWidth = 2
      for (const ex of [-3.5, 6.5]) {
        ctx.beginPath()
        ctx.moveTo(ex - 3, -41)
        ctx.lineTo(ex, -44)
        ctx.lineTo(ex + 3, -41)
        ctx.stroke()
      }
      return
    }

    if (hurt) {
      // Wide shocked round eyes!
      ctx.fillStyle = '#ffffff'
      ctx.beginPath()
      ctx.arc(-3.5, -42, 3, 0, Math.PI * 2)
      ctx.arc(6.5, -42, 3, 0, Math.PI * 2)
      ctx.fill()
      return
    }

    if (angry) {
      // Fierce angled Castle Crashers battle eyes!
      ctx.fillStyle = f.beefyTimer > 0 ? '#fde047' : '#ffffff'
      ctx.beginPath()
      ctx.moveTo(-7, -44.5)
      ctx.lineTo(-0.5, -42.5)
      ctx.lineTo(-0.5, -40.5)
      ctx.lineTo(-7, -41.5)
      ctx.closePath()
      ctx.fill()
      ctx.beginPath()
      ctx.moveTo(10, -44.5)
      ctx.lineTo(3.5, -42.5)
      ctx.lineTo(3.5, -40.5)
      ctx.lineTo(10, -41.5)
      ctx.closePath()
      ctx.fill()
      return
    }

    // Crisp idle/walk eyes with natural periodic blink!
    const blinking = Math.sin(f.animTime * 1.9 + f.slot * 2.1) > 0.96
    ctx.fillStyle = '#ffffff'
    if (blinking) {
      ctx.fillRect(-6, -42, 5.5, 1.2)
      ctx.fillRect(4, -42, 5.5, 1.2)
    } else {
      ctx.fillRect(-6, -44, 5.5, 3.4)
      ctx.fillRect(4, -44, 5.5, 3.4)
    }
  }

  private drawSlashSmear(ctx: CanvasRenderingContext2D, f: Fighter): void {
    const t = Math.max(0, Math.min(1, f.slashSmearTimer / Math.max(0.01, f.slashSmearDuration)))
    ctx.save()
    ctx.globalAlpha = t * 0.85

    if (f.slashSmearKind === 'spin') {
      // 360-degree XYY Air-Spin Hover Windmill Ring!
      ctx.strokeStyle = f.slashSmearColor
      ctx.lineWidth = 10 * t
      ctx.beginPath()
      ctx.ellipse(2, -26, 46, 22, 0, 0, Math.PI * 2)
      ctx.stroke()
      ctx.strokeStyle = '#ffffff'
      ctx.lineWidth = 4 * t
      ctx.beginPath()
      ctx.ellipse(2, -26, 42, 18, 0.2, 0, Math.PI * 1.45)
      ctx.stroke()
    } else if (f.slashSmearKind === 'uppercut') {
      // Rising Launcher Crescent Arc!
      ctx.strokeStyle = f.slashSmearColor
      ctx.lineWidth = 13 * t
      ctx.lineCap = 'round'
      ctx.beginPath()
      ctx.arc(14, -30, 44, -1.65, 0.55)
      ctx.stroke()
      ctx.strokeStyle = '#ffffff'
      ctx.lineWidth = 5 * t
      ctx.beginPath()
      ctx.arc(14, -30, 40, -1.5, 0.35)
      ctx.stroke()
    } else {
      // Sweeping Horizontal/Diagonal Comic Smear Swoosh!
      ctx.strokeStyle = f.slashSmearColor
      ctx.lineWidth = (f.slashSmearKind === 'slam' ? 15 : 11) * t
      ctx.lineCap = 'round'
      ctx.beginPath()
      ctx.arc(8, -24, f.slashSmearKind === 'slam' ? 48 : 40, -1.15, 0.85)
      ctx.stroke()
      ctx.strokeStyle = '#ffffff'
      ctx.lineWidth = 4.5 * t
      ctx.beginPath()
      ctx.arc(8, -24, f.slashSmearKind === 'slam' ? 44 : 37, -0.95, 0.65)
      ctx.stroke()
    }
    ctx.restore()
  }

  private drawOrb(
    ctx: CanvasRenderingContext2D,
    f: Fighter,
    cameraX: number,
    timeSec: number,
    atlas: SpriteAtlas | null,
  ): void {
    const sx = f.orbX - cameraX
    const sy = f.orbZ - f.orbY
    this.drawShadow(ctx, sx, f.orbZ, 10, 4, f.orbY)
    const img = f.orbId ? atlas?.orbs.get(f.orbId) : null
    if (img) {
      ctx.save()
      ctx.translate(sx, sy)
      const tilt = Math.sin(timeSec * 8 + f.slot) * 0.14
      ctx.rotate(tilt)
      const flapScaleY = 1 + Math.sin(timeSec * 16 + f.slot) * 0.06
      ctx.scale(f.facing < 0 ? -1 : 1, flapScaleY)
      ctx.drawImage(img, -19, -19, 38, 38)
      ctx.restore()
    }
  }

  private drawMagicEffect(
    ctx: CanvasRenderingContext2D,
    fx: MagicEffect,
    cameraX: number,
    timeSec: number,
  ): void {
    const sx = fx.x - cameraX
    const sy = fx.z - fx.y
    const alpha = Math.max(0, Math.min(1, fx.life / fx.maxLife))

    ctx.save()
    ctx.globalAlpha = alpha
    ctx.strokeStyle = INK
    ctx.lineWidth = 3

    if (fx.kind === 'dust_puff') {
      const expand = 1 + (1 - alpha) * 1.15
      ctx.fillStyle = fx.color
      ctx.beginPath()
      ctx.arc(sx - 14 * expand, sy - 4, 10 * alpha, 0, Math.PI * 2)
      ctx.arc(sx + 14 * expand, sy - 4, 10 * alpha, 0, Math.PI * 2)
      ctx.fill()
      ctx.restore()
      return
    }

    if (fx.kind === 'jump_burst' || fx.kind === 'bomb_blast') {
      const r = fx.radius * (0.45 + (1 - alpha) * 0.75)
      ctx.fillStyle = fx.color + '66'
      ctx.strokeStyle = fx.glow
      ctx.lineWidth = 4
      ctx.beginPath()
      ctx.ellipse(sx, sy, r, r * 0.44, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()

      if (fx.kind === 'bomb_blast') {
        ctx.fillStyle = '#fde047'
        ctx.strokeStyle = INK
        ctx.lineWidth = 3
        this.drawStar(ctx, sx, sy - 28, 10, r * 0.78, r * 0.44)
        ctx.fill()
        ctx.stroke()
      }
      ctx.restore()
      return
    }

    // Towering Elemental Splash Magic Pillar!
    const h = fx.height * Math.min(1, (1 - alpha) * 4 + 0.35)
    if (fx.element === 'storm') {
      // Jagged Storm Lightning Bolt crashing from sky!
      ctx.strokeStyle = fx.color
      ctx.lineWidth = 12 * alpha
      ctx.beginPath()
      ctx.moveTo(sx + Math.sin(timeSec * 40) * 8, sy - h - 75)
      ctx.lineTo(sx - 12, sy - h * 0.65)
      ctx.lineTo(sx + 14, sy - h * 0.32)
      ctx.lineTo(sx, sy)
      ctx.stroke()
      ctx.strokeStyle = '#ffffff'
      ctx.lineWidth = 4.5 * alpha
      ctx.stroke()
    } else if (fx.element === 'frost') {
      // Jagged Translucent Frost Icicle Spire bursting up!
      ctx.fillStyle = fx.color
      ctx.beginPath()
      ctx.moveTo(sx - 20, sy + 4)
      ctx.lineTo(sx - 10, sy - h * 0.65)
      ctx.lineTo(sx, sy - h)
      ctx.lineTo(sx + 12, sy - h * 0.58)
      ctx.lineTo(sx + 20, sy + 4)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = '#ffffffaa'
      ctx.beginPath()
      ctx.moveTo(sx - 4, sy)
      ctx.lineTo(sx, sy - h * 0.85)
      ctx.lineTo(sx + 6, sy)
      ctx.closePath()
      ctx.fill()
    } else if (fx.element === 'love') {
      // Sparkling Pink Knight Rainbow & Heart Pillar!
      ctx.fillStyle = '#f472b6'
      ctx.beginPath()
      ctx.arc(sx - 9, sy - h * 0.55, 11, 0, Math.PI * 2)
      ctx.arc(sx + 9, sy - h * 0.55, 11, 0, Math.PI * 2)
      ctx.moveTo(sx - 19, sy - h * 0.5)
      ctx.lineTo(sx, sy - h * 0.12)
      ctx.lineTo(sx + 19, sy - h * 0.5)
      ctx.fill()
      ctx.stroke()
    } else {
      // Roaring Volcanic Flame / Venom / Arcane Column!
      ctx.fillStyle = fx.color
      ctx.beginPath()
      ctx.moveTo(sx - 22, sy + 4)
      ctx.quadraticCurveTo(sx - 28, sy - h * 0.55, sx, sy - h)
      ctx.quadraticCurveTo(sx + 28, sy - h * 0.55, sx + 22, sy + 4)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = fx.glow
      ctx.beginPath()
      ctx.moveTo(sx - 10, sy)
      ctx.quadraticCurveTo(sx - 12, sy - h * 0.4, sx, sy - h * 0.72)
      ctx.quadraticCurveTo(sx + 12, sy - h * 0.4, sx + 10, sy)
      ctx.closePath()
      ctx.fill()
    }

    ctx.restore()
  }

  private drawEnemy(ctx: CanvasRenderingContext2D, e: Enemy, cameraX: number): void {
    const sx = e.x - cameraX
    const sz = e.z
    const s = e.scale

    this.drawShadow(ctx, sx, sz, 22 * s, 8 * s, e.y)

    ctx.save()
    ctx.translate(sx, sz - e.y)
    if (e.state === 'dead' || e.state === 'knockdown') {
      ctx.rotate(e.facing * 1.45)
      ctx.globalAlpha = e.state === 'dead' ? Math.max(0.2, e.stateTimer / 0.65) : 1
    } else if (e.state === 'airborne') {
      ctx.translate(0, -24 * s)
      ctx.rotate(e.animTime * 9 * -e.facing)
      ctx.translate(0, 24 * s)
    }
    ctx.scale(e.facing * s * e.squashX, s * e.squashY)

    const bob = e.state === 'chase' ? Math.abs(Math.sin(e.animTime * 9.5)) * 5.5 : 0
    ctx.translate(0, -bob)
    ctx.strokeStyle = INK
    ctx.lineWidth = 2.8 / Math.sqrt(s) + 0.8
    ctx.lineJoin = 'round'

    if (e.archetype === 'boss_barbehemoth') {
      this.drawBarbehemoth(ctx, e)
    } else if (e.archetype === 'boss_catfish') {
      this.drawCatfishBoss(ctx, e)
    } else if (e.archetype === 'boss_crystal_wizard' || e.archetype === 'boss_necromancer') {
      this.drawWizardBoss(ctx, e)
    } else if (e.archetype === 'boss_cyclops') {
      this.drawCyclopsBoss(ctx, e)
    } else {
      this.drawStandardEnemy(ctx, e)
    }

    // Authentic Evil Crystal Wizard Blue (Magic-Only) / Red (Melee-Only) Energy Bubble!
    if (e.elementalShield !== 'none') {
      const bubbleColor = e.elementalShield === 'magic_only' ? '#38bdf8' : '#ef4444'
      ctx.fillStyle = e.elementalShield === 'magic_only' ? 'rgba(56, 189, 248, 0.24)' : 'rgba(239, 68, 68, 0.24)'
      ctx.strokeStyle = bubbleColor
      ctx.lineWidth = 3.2 / s
      ctx.beginPath()
      ctx.arc(0, -40, 44, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
    }

    // Frozen Ice Block Overlay
    if (e.frozenTimer > 0) {
      ctx.fillStyle = 'rgba(103, 232, 249, 0.5)'
      ctx.strokeStyle = '#0284c7'
      ctx.lineWidth = 2.4
      ctx.fillRect(-20, -64, 40, 68)
      ctx.strokeRect(-20, -64, 40, 68)
    }
    // Stunned spinning stars!
    if (e.stunTimer > 0 || e.state === 'stunned') {
      ctx.fillStyle = '#fde047'
      for (let i = 0; i < 3; i++) {
        const a = e.animTime * 6 + (i * Math.PI * 2) / 3
        ctx.beginPath()
        ctx.arc(Math.cos(a) * 16, -68 + Math.sin(a) * 5, 4, 0, Math.PI * 2)
        ctx.fill()
        ctx.stroke()
      }
    }

    ctx.restore()

    // Non-boss mini HP bar when damaged
    if (!e.isBoss && e.hp < e.maxHp && e.state !== 'dead') {
      const bw = 38 * Math.min(1.4, s)
      const by = sz - e.y - 68 * s
      ctx.fillStyle = INK
      ctx.fillRect(sx - bw / 2 - 1, by - 1, bw + 2, 7)
      ctx.fillStyle = '#ef4444'
      ctx.fillRect(sx - bw / 2, by, bw * Math.max(0, e.hp / e.maxHp), 5)
    }

    // Boss special telegraph ring under target
    if (e.isBoss && e.state === 'special_windup' && e.telegraphRadius > 0) {
      ctx.save()
      ctx.strokeStyle = '#ef4444'
      ctx.fillStyle = 'rgba(239, 68, 68, 0.24)'
      ctx.lineWidth = 3
      ctx.beginPath()
      ctx.ellipse(
        e.telegraphX - cameraX,
        e.telegraphZ,
        e.telegraphRadius,
        e.telegraphRadius * 0.45,
        0,
        0,
        Math.PI * 2,
      )
      ctx.fill()
      ctx.stroke()
      ctx.restore()
    }
  }

  private drawBarbehemoth(ctx: CanvasRenderingContext2D, e: Enemy): void {
    const flash = e.hitFlash > 0
    // Stomping armored boots
    const stomp = Math.sin(e.animTime * 8) * 5
    ctx.fillStyle = '#292524'
    ctx.beginPath()
    ctx.ellipse(-12 - stomp, -4, 9, 5.5, 0, 0, Math.PI * 2)
    ctx.ellipse(12 + stomp, -4, 9, 5.5, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()

    // Jagged Shaggy Fur Shoulders & Hulking Torso (inspired directly by castle-crashers-barbarians.jpg!)
    ctx.fillStyle = flash ? '#ffffff' : '#8b4e27'
    ctx.beginPath()
    ctx.moveTo(-26, -12)
    ctx.lineTo(-32, -28)
    ctx.lineTo(-27, -36)
    ctx.lineTo(-33, -46)
    ctx.lineTo(-20, -58)
    ctx.lineTo(-10, -64)
    ctx.lineTo(0, -68)
    ctx.lineTo(10, -64)
    ctx.lineTo(22, -58)
    ctx.lineTo(32, -45)
    ctx.lineTo(26, -34)
    ctx.lineTo(31, -24)
    ctx.lineTo(24, -12)
    ctx.quadraticCurveTo(0, -4, -26, -12)
    ctx.closePath()
    ctx.fill()
    ctx.stroke()

    // Cel-shade highlight fur tufts on shoulders
    ctx.fillStyle = '#a86538'
    ctx.beginPath()
    ctx.ellipse(10, -44, 14, 12, 0.2, 0, Math.PI * 2)
    ctx.fill()

    // Riveted Diagonal Leather Chest Bandolier Strap
    ctx.fillStyle = '#5c4b37'
    ctx.beginPath()
    ctx.moveTo(-24, -50)
    ctx.lineTo(-11, -55)
    ctx.lineTo(23, -16)
    ctx.lineTo(10, -11)
    ctx.closePath()
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = '#cbd5e1'
    for (const [rx, ry] of [[-12, -45], [-2, -34], [8, -23]]) {
      ctx.beginPath()
      ctx.arc(rx, ry, 2.2, 0, Math.PI * 2)
      ctx.fill()
    }

    // Segmented Curved Giant Bone Horns!
    ctx.fillStyle = '#e5dec3'
    ctx.beginPath()
    ctx.moveTo(-14, -56)
    ctx.quadraticCurveTo(-34, -68, -24, -85)
    ctx.quadraticCurveTo(-12, -68, -6, -60)
    ctx.closePath()
    ctx.fill()
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(14, -56)
    ctx.quadraticCurveTo(34, -68, 24, -85)
    ctx.quadraticCurveTo(12, -68, 6, -60)
    ctx.closePath()
    ctx.fill()
    ctx.stroke()

    // Iconic Multi-Holed Iron Mask + Glowing Square Slit Eyes + Gritted Teeth Grin!
    ctx.fillStyle = flash ? '#ffffff' : '#858066'
    ctx.beginPath()
    ctx.roundRect(-14, -65, 28, 32, 8)
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = '#fef9c3'
    ctx.fillRect(-10, -54, 8, 4.5)
    ctx.fillRect(2, -54, 8, 4.5)
    ctx.strokeRect(-10, -54, 8, 4.5)
    ctx.strokeRect(2, -54, 8, 4.5)
    // Beard fringe beneath jaw
    ctx.fillStyle = '#3b2416'
    ctx.fillRect(-13, -36, 26, 6)
    // Gritted teeth mouth
    ctx.fillStyle = '#f8fafc'
    ctx.fillRect(-11, -43, 22, 7.5)
    ctx.strokeRect(-11, -43, 22, 7.5)
    ctx.beginPath()
    ctx.moveTo(-4, -43)
    ctx.lineTo(-4, -35.5)
    ctx.moveTo(4, -43)
    ctx.lineTo(4, -35.5)
    ctx.stroke()

    // Detached Giant Fist & Iron-Spiked Tree-Trunk Club with Swing Smear!
    const swing =
      e.state === 'windup' || e.state === 'special_windup'
        ? -1.45
        : e.state === 'attack' || e.state === 'special'
          ? 0.9
          : -0.25
    ctx.save()
    ctx.translate(19, -28)
    ctx.rotate(swing)
    if (e.state === 'attack' || e.state === 'special') {
      ctx.strokeStyle = 'rgba(253, 224, 71, 0.7)'
      ctx.lineWidth = 6
      ctx.beginPath()
      ctx.arc(0, 0, 42, -1.6, 0.2)
      ctx.stroke()
    }
    ctx.fillStyle = '#5c3a21'
    ctx.strokeStyle = INK
    ctx.lineWidth = 2.4
    ctx.beginPath()
    ctx.roundRect(-4, -9, 44, 18, 7)
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = '#cbd5e1'
    ctx.beginPath()
    ctx.arc(28, -10, 4.5, 0, Math.PI * 2)
    ctx.arc(38, 0, 4.5, 0, Math.PI * 2)
    ctx.arc(28, 10, 4.5, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
    // Detached giant fist gripping club
    ctx.fillStyle = '#7c4422'
    ctx.beginPath()
    ctx.arc(0, 0, 7, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
    ctx.restore()
  }

  private drawCyclopsBoss(ctx: CanvasRenderingContext2D, e: Enemy): void {
    const flash = e.hitFlash > 0
    // Groom Cyclops wearing black wedding tuxedo + white ruffled shirt + red bow tie!
    ctx.fillStyle = flash ? '#ffffff' : '#1f2937'
    ctx.beginPath()
    ctx.roundRect(-18, -42, 36, 36, 7)
    ctx.fill()
    ctx.stroke()
    // Crisp white wedding shirt V + crimson bow tie
    ctx.fillStyle = '#f8fafc'
    ctx.beginPath()
    ctx.moveTo(-7, -42)
    ctx.lineTo(0, -24)
    ctx.lineTo(7, -42)
    ctx.closePath()
    ctx.fill()
    ctx.fillStyle = '#dc2626'
    ctx.beginPath()
    ctx.moveTo(-7, -40)
    ctx.lineTo(7, -34)
    ctx.lineTo(7, -40)
    ctx.lineTo(-7, -34)
    ctx.closePath()
    ctx.fill()
    ctx.stroke()

    // Giant round Cyclops head + single glowing crimson eye
    ctx.fillStyle = flash ? '#ffffff' : '#94a3b8'
    ctx.beginPath()
    ctx.arc(0, -54, 16, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = '#ffffff'
    ctx.beginPath()
    ctx.arc(3, -55, 7, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = '#ef4444'
    ctx.beginPath()
    ctx.arc(5, -55, 3.5, 0, Math.PI * 2)
    ctx.fill()

    // Giant serrated cleaver
    const swing = e.state === 'windup' ? -1.2 : e.state === 'attack' ? 0.95 : -0.2
    ctx.save()
    ctx.translate(16, -26)
    ctx.rotate(swing)
    ctx.fillStyle = '#cbd5e1'
    ctx.fillRect(0, -6, 34, 12)
    ctx.strokeRect(0, -6, 34, 12)
    ctx.restore()
  }

  private drawCatfishBoss(ctx: CanvasRenderingContext2D, e: Enemy): void {
    const flash = e.hitFlash > 0
    ctx.fillStyle = flash ? '#ffffff' : '#64748b'
    ctx.beginPath()
    ctx.ellipse(0, -30, 36, 25, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
    // Glossy belly & flapping side fin
    ctx.fillStyle = '#cbd5e1'
    ctx.beginPath()
    ctx.ellipse(4, -22, 24, 13, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#475569'
    ctx.beginPath()
    ctx.ellipse(-6, -22 + Math.sin(e.animTime * 12) * 3, 12, 6, -0.4, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
    // Long curling whiskers
    ctx.lineWidth = 2.6
    ctx.beginPath()
    ctx.moveTo(24, -26)
    ctx.quadraticCurveTo(44, -34, 48, -20)
    ctx.moveTo(24, -19)
    ctx.quadraticCurveTo(42, -14, 46, -5)
    ctx.stroke()
    // Goofy huge yellow eye
    ctx.fillStyle = '#fde047'
    ctx.beginPath()
    ctx.arc(14, -38, 6.5, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = INK
    ctx.beginPath()
    ctx.arc(16, -38, 2.6, 0, Math.PI * 2)
    ctx.fill()
  }

  private drawWizardBoss(ctx: CanvasRenderingContext2D, e: Enemy): void {
    const isNecro = e.archetype === 'boss_necromancer'
    const flash = e.hitFlash > 0
    const hover = Math.sin(e.animTime * 5) * 6
    ctx.translate(0, hover)

    // Flowing tattered robe
    ctx.fillStyle = flash ? '#ffffff' : isNecro ? '#1f2937' : '#581c87'
    ctx.beginPath()
    ctx.moveTo(-20, -2)
    ctx.lineTo(-14, -44)
    ctx.lineTo(14, -44)
    ctx.lineTo(20, -2)
    ctx.lineTo(10, -8)
    ctx.lineTo(0, -1)
    ctx.lineTo(-10, -8)
    ctx.closePath()
    ctx.fill()
    ctx.stroke()

    // Hood / Pointed Wizard Hat
    ctx.fillStyle = isNecro ? '#111827' : '#7e22ce'
    ctx.beginPath()
    ctx.moveTo(-17, -42)
    ctx.lineTo(0, -80)
    ctx.lineTo(17, -42)
    ctx.closePath()
    ctx.fill()
    ctx.stroke()

    // Glowing Evil Eyes
    ctx.fillStyle = isNecro ? '#f43f5e' : '#38bdf8'
    ctx.fillRect(-8, -48, 5, 4)
    ctx.fillRect(3, -48, 5, 4)

    // Orbiting Radiant Crystal / Necro Blade
    ctx.fillStyle = isNecro ? '#c084fc' : '#f472b6'
    ctx.beginPath()
    ctx.moveTo(24, -64)
    ctx.lineTo(34, -48)
    ctx.lineTo(24, -32)
    ctx.lineTo(14, -48)
    ctx.closePath()
    ctx.fill()
    ctx.stroke()
  }

  private drawStandardEnemy(ctx: CanvasRenderingContext2D, e: Enemy): void {
    const flash = e.hitFlash > 0
    const arch = e.archetype

    const bodyColor = flash
      ? '#ffffff'
      : arch === 'troll' || arch === 'boss_troll_mother'
        ? '#1f2937'
        : arch === 'frost_minion' || arch === 'boss_frost_sovereign'
          ? '#0284c7'
          : arch === 'conehead'
            ? '#64748b'
            : arch === 'thief_archer'
              ? '#4d7c0f'
              : arch === 'skeleton'
                ? '#e7e5e4'
                : arch === 'fresh_barbarian'
                  ? '#1d4ed8'
                  : '#92400e'

    const stride = e.state === 'chase' ? Math.sin(e.animTime * 11) * 6 : 0
    // Detached bouncing oval boots
    ctx.fillStyle = '#292524'
    ctx.beginPath()
    ctx.ellipse(-6 - stride, -4, 5.5, 4, 0, 0, Math.PI * 2)
    ctx.ellipse(6 + stride, -4, 5.5, 4, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()

    const isBarbarian =
      arch === 'barbarian' ||
      arch === 'fresh_barbarian' ||
      arch === 'shield_barbarian' ||
      arch === 'boss_war_captain'

    if (arch === 'troll' || arch === 'boss_troll_mother') {
      // Iconic Castle Crashers Shaggy Spiky Ink-Black Fur-Ball Troll!
      ctx.fillStyle = flash ? '#ffffff' : '#18181b'
      ctx.beginPath()
      const spikes = 14
      for (let i = 0; i < spikes; i++) {
        const a = (i / spikes) * Math.PI * 2
        const r = i % 2 === 0 ? 27 : 20
        const px = Math.cos(a) * r
        const py = -34 + Math.sin(a) * (r * 0.96)
        if (i === 0) ctx.moveTo(px, py)
        else ctx.lineTo(px, py)
      }
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      // Giant expressive glowing yellow Troll eyes!
      ctx.fillStyle = '#fde047'
      ctx.beginPath()
      ctx.ellipse(-7, -38, 6.2, 7.2, -0.1, 0, Math.PI * 2)
      ctx.ellipse(7, -38, 6.2, 7.2, 0.1, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = INK
      ctx.beginPath()
      ctx.arc(-5.5, -37.5, 2.3, 0, Math.PI * 2)
      ctx.arc(8.5, -37.5, 2.3, 0, Math.PI * 2)
      ctx.fill()
      // Cheeky white fang grin
      ctx.fillStyle = '#f8fafc'
      ctx.beginPath()
      ctx.moveTo(-9, -24)
      ctx.lineTo(-5, -18)
      ctx.lineTo(-1, -24)
      ctx.lineTo(3, -24)
      ctx.lineTo(7, -18)
      ctx.lineTo(10, -24)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      return
    }

    if (arch === 'skeleton') {
      // Iconic Castle Crashers Grinning Skull & Ribcage Skeleton!
      ctx.fillStyle = '#18181b'
      ctx.beginPath()
      ctx.roundRect(-10, -34, 20, 24, 5)
      ctx.fill()
      ctx.stroke()
      // White spine + 3 curved bone ribs
      ctx.strokeStyle = flash ? '#ffffff' : '#f5f5f4'
      ctx.lineWidth = 3.2
      ctx.beginPath()
      ctx.moveTo(0, -33)
      ctx.lineTo(0, -12)
      for (const ry of [-29, -23, -17]) {
        ctx.moveTo(-8, ry)
        ctx.quadraticCurveTo(0, ry - 2, 8, ry)
      }
      ctx.stroke()
      ctx.strokeStyle = INK
      ctx.lineWidth = 2.8

      // Rounded Comic Skull + Prominent Jaw + Dark Hollow Sockets!
      ctx.fillStyle = flash ? '#ffffff' : '#f5f5f4'
      ctx.beginPath()
      ctx.arc(0, -50, 14, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
      ctx.fillRect(-9, -41, 18, 8)
      ctx.strokeRect(-9, -41, 18, 8)
      // Skull eye sockets & nose triangle
      ctx.fillStyle = INK
      ctx.beginPath()
      ctx.ellipse(-4.5, -50, 3.6, 4.4, -0.1, 0, Math.PI * 2)
      ctx.ellipse(5.5, -50, 3.6, 4.4, 0.1, 0, Math.PI * 2)
      ctx.fill()
      ctx.beginPath()
      ctx.moveTo(0.5, -46)
      ctx.lineTo(-2, -42.5)
      ctx.lineTo(3, -42.5)
      ctx.closePath()
      ctx.fill()
      // Teeth dividers
      ctx.beginPath()
      ctx.moveTo(-3, -41)
      ctx.lineTo(-3, -33)
      ctx.moveTo(3, -41)
      ctx.lineTo(3, -33)
      ctx.stroke()
    } else if (arch === 'bear_rider') {
      // Iconic Castle Crashers Fuzzy Bear Warrior!
      ctx.fillStyle = flash ? '#ffffff' : '#783f1d'
      ctx.beginPath()
      ctx.roundRect(-15, -36, 30, 28, 8)
      ctx.fill()
      ctx.stroke()
      // Viking leather chest harness
      ctx.fillStyle = '#451a03'
      ctx.beginPath()
      ctx.moveTo(-13, -34)
      ctx.lineTo(-5, -34)
      ctx.lineTo(13, -10)
      ctx.lineTo(5, -10)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      // Round fuzzy bear ears
      ctx.fillStyle = flash ? '#ffffff' : '#783f1d'
      ctx.beginPath()
      ctx.arc(-12, -60, 6, 0, Math.PI * 2)
      ctx.arc(12, -60, 6, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = '#d6a374'
      ctx.beginPath()
      ctx.arc(-12, -60, 3, 0, Math.PI * 2)
      ctx.arc(12, -60, 3, 0, Math.PI * 2)
      ctx.fill()
      // Bear head + cream snout + shiny button nose!
      ctx.fillStyle = flash ? '#ffffff' : '#8b4e27'
      ctx.beginPath()
      ctx.ellipse(0, -49, 15, 14, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = '#e7c39c'
      ctx.beginPath()
      ctx.ellipse(3, -45, 9, 6.5, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = INK
      ctx.beginPath()
      ctx.ellipse(5, -47.5, 3.6, 2.5, 0, 0, Math.PI * 2)
      ctx.fill()
      // Fierce brow & shiny beady eyes
      ctx.fillStyle = '#ffffff'
      ctx.beginPath()
      ctx.arc(-4.5, -52.5, 2.8, 0, Math.PI * 2)
      ctx.arc(6.5, -52.5, 2.8, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = INK
      ctx.fillRect(-4, -53, 2, 2.2)
      ctx.fillRect(6.5, -53, 2, 2.2)
    } else if (arch === 'frost_minion' || arch === 'boss_frost_sovereign') {
      // Iconic Castle Crashers Iceskimo Parka Warrior & Frost Sovereign!
      const isKing = arch === 'boss_frost_sovereign'
      ctx.fillStyle = flash ? '#ffffff' : isKing ? '#0369a1' : '#0284c7'
      ctx.beginPath()
      ctx.roundRect(-14, -36, 28, 28, 7)
      ctx.fill()
      ctx.stroke()
      // Puffy white snow-fur trim along parka hem
      ctx.fillStyle = '#f8fafc'
      ctx.beginPath()
      ctx.roundRect(-15, -14, 30, 8, 4)
      ctx.fill()
      ctx.stroke()

      // Puffy hooded parka head with white fur ring!
      ctx.fillStyle = flash ? '#ffffff' : isKing ? '#0369a1' : '#0284c7'
      ctx.beginPath()
      ctx.arc(0, -49, 15, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = '#f8fafc'
      ctx.beginPath()
      ctx.ellipse(2, -48, 12, 12.5, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = '#0f172a'
      ctx.beginPath()
      ctx.ellipse(3, -48, 8.5, 9, 0, 0, Math.PI * 2)
      ctx.fill()
      // Glowing icy mischievous eyes!
      ctx.fillStyle = isKing ? '#67e8f9' : '#fef08a'
      ctx.fillRect(-1.5, -50, 4.2, 3.2)
      ctx.fillRect(5.2, -50, 4.2, 3.2)

      // Jagged Translucent Crystal Crown for Frost Sovereign Boss!
      if (isKing) {
        ctx.fillStyle = '#a5f3fc'
        ctx.beginPath()
        ctx.moveTo(-12, -61)
        ctx.lineTo(-14, -77)
        ctx.lineTo(-5, -67)
        ctx.lineTo(0, -83)
        ctx.lineTo(5, -67)
        ctx.lineTo(14, -77)
        ctx.lineTo(12, -61)
        ctx.closePath()
        ctx.fill()
        ctx.stroke()
      }
    } else if (arch === 'thief_archer') {
      // Iconic Castle Crashers Forest Thief Hooded Cloak & Quiver!
      // Arrow quiver on back
      ctx.fillStyle = '#78350f'
      ctx.save()
      ctx.translate(-12, -26)
      ctx.rotate(-0.35)
      ctx.fillRect(-4, -14, 8, 22)
      ctx.strokeRect(-4, -14, 8, 22)
      ctx.restore()
      // Slouchy green tunic + belt
      ctx.fillStyle = flash ? '#ffffff' : '#3f6212'
      ctx.beginPath()
      ctx.roundRect(-13, -35, 26, 26, 6)
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = '#713f12'
      ctx.fillRect(-13, -20, 26, 5)
      ctx.strokeRect(-13, -20, 26, 5)
      // Pointy drooping Thief Hood + shadowed mask with sly yellow eyes!
      ctx.fillStyle = flash ? '#ffffff' : '#4d7c0f'
      ctx.beginPath()
      ctx.moveTo(-14, -36)
      ctx.quadraticCurveTo(-18, -56, -24, -52)
      ctx.quadraticCurveTo(-10, -68, 12, -58)
      ctx.quadraticCurveTo(16, -46, 13, -36)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = '#0f172a'
      ctx.beginPath()
      ctx.ellipse(3, -46, 8.5, 7, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = '#fde047'
      ctx.fillRect(-1, -48, 4.2, 2.6)
      ctx.fillRect(5.2, -48, 4.2, 2.6)
    } else {
      // Barbarians, Coneheads & Bomb Engineers
      ctx.fillStyle = bodyColor
      ctx.beginPath()
      ctx.roundRect(-13, -35, 26, 26, 6)
      ctx.fill()
      ctx.stroke()

      if (isBarbarian) {
        // Diagonal barbarian fur sash across chest
        ctx.fillStyle = '#e7e5d2'
        ctx.beginPath()
        ctx.moveTo(-11, -33)
        ctx.lineTo(-4, -33)
        ctx.lineTo(11, -11)
        ctx.lineTo(4, -11)
        ctx.closePath()
        ctx.fill()
        ctx.stroke()

        // Curved Viking Horns
        ctx.fillStyle = '#e7e5d2'
        ctx.beginPath()
        ctx.moveTo(-12, -52)
        ctx.lineTo(-22, -65)
        ctx.lineTo(-8, -58)
        ctx.closePath()
        ctx.fill()
        ctx.stroke()
        ctx.beginPath()
        ctx.moveTo(12, -52)
        ctx.lineTo(22, -65)
        ctx.lineTo(8, -58)
        ctx.closePath()
        ctx.fill()
        ctx.stroke()

        // Oval Multi-Holed Barbarian Mask!
        ctx.fillStyle = flash ? '#ffffff' : '#b7b08d'
        ctx.beginPath()
        ctx.ellipse(0, -48, 12, 15, 0, 0, Math.PI * 2)
        ctx.fill()
        ctx.stroke()
        ctx.fillStyle = INK
        for (const [hx, hy] of [
          [-4, -52],
          [4, -52],
          [-5, -46],
          [0, -46],
          [5, -46],
          [-3, -41],
          [3, -41],
        ]) {
          ctx.beginPath()
          ctx.arc(hx, hy, 1.5, 0, Math.PI * 2)
          ctx.fill()
        }
      } else {
        // Conehead Knight / Bomb Engineer tall riveted conical steel helm!
        ctx.fillStyle = flash ? '#ffffff' : '#94a3b8'
        ctx.beginPath()
        ctx.moveTo(-14, -36)
        ctx.lineTo(0, -70)
        ctx.lineTo(14, -36)
        ctx.closePath()
        ctx.fill()
        ctx.stroke()
        ctx.fillStyle = INK
        ctx.fillRect(-8, -47, 16, 4.5)
        // Glowing red eyes peeking through conehead visor
        ctx.fillStyle = '#ef4444'
        ctx.fillRect(-5, -46, 3.5, 2.5)
        ctx.fillRect(2, -46, 3.5, 2.5)
      }
    }

    if (e.shielded) {
      ctx.fillStyle = '#78350f'
      ctx.beginPath()
      ctx.arc(13, -24, 11, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = '#cbd5e1'
      ctx.beginPath()
      ctx.arc(13, -24, 4, 0, Math.PI * 2)
      ctx.fill()
    }

    const swing = e.state === 'windup' ? -1.15 : e.state === 'attack' ? 0.95 : -0.15
    ctx.save()
    ctx.translate(10, -24)
    ctx.rotate(swing)
    if (arch === 'thief_archer') {
      // Curved Wooden Recurve Bow!
      ctx.strokeStyle = '#78350f'
      ctx.lineWidth = 3.5
      ctx.beginPath()
      ctx.arc(4, 0, 15, -1.2, 1.2)
      ctx.stroke()
      ctx.strokeStyle = '#e7e5e4'
      ctx.lineWidth = 1.5
      ctx.beginPath()
      ctx.moveTo(9, -14)
      ctx.lineTo(9, 14)
      ctx.stroke()
    } else if (arch === 'bomb_engineer') {
      // Sizzling Round Black Cartoon Bomb!
      ctx.fillStyle = '#1e293b'
      ctx.strokeStyle = INK
      ctx.lineWidth = 2.4
      ctx.beginPath()
      ctx.arc(12, -2, 10, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = '#fde047'
      ctx.beginPath()
      ctx.arc(19, -12, 4, 0, Math.PI * 2)
      ctx.fill()
    } else if (arch === 'skeleton') {
      // Curved Skeleton Scimitar!
      ctx.fillStyle = '#e2e8f0'
      ctx.beginPath()
      ctx.moveTo(0, -3)
      ctx.quadraticCurveTo(18, -8, 28, -2)
      ctx.quadraticCurveTo(18, 4, 0, 3)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
    } else {
      ctx.fillStyle = arch === 'bear_rider' ? '#78350f' : '#cbd5e1'
      ctx.fillRect(0, -3.5, 24, 7)
      ctx.strokeRect(0, -3.5, 24, 7)
    }
    ctx.restore()
  }

  private drawProp(
    ctx: CanvasRenderingContext2D,
    prop: StageProp,
    cameraX: number,
    atlas: SpriteAtlas | null,
  ): void {
    const sx = prop.x - cameraX
    const sy = prop.z
    if (sx < -160 || sx > VIEW_WIDTH + 160) return

    ctx.save()
    ctx.strokeStyle = INK
    ctx.lineWidth = 3

    if (prop.kind === 'battering_ram') {
      // Richly Carved Arrow-Studded Wooden Battering Ram matching castle-crashers-gameplay.jpg!
      this.drawShadow(ctx, sx, sy + 8, 98, 22, 0)
      // Crooked Wooden Siege Ladder behind it
      ctx.fillStyle = '#92400e'
      ctx.save()
      ctx.translate(sx - 34, sy - 68)
      ctx.rotate(-0.34)
      ctx.fillRect(-16, -62, 7, 88)
      ctx.strokeRect(-16, -62, 7, 88)
      ctx.fillRect(10, -62, 7, 88)
      ctx.strokeRect(10, -62, 7, 88)
      for (let r = 0; r < 6; r++) {
        ctx.fillRect(-12, -52 + r * 14, 24, 4.5)
        ctx.strokeRect(-12, -52 + r * 14, 24, 4.5)
      }
      ctx.restore()

      // Wooden Log Wheels with spiral rings
      for (const wx of [-48, 0, 48]) {
        ctx.fillStyle = '#a16207'
        ctx.beginPath()
        ctx.arc(sx + wx, sy - 6, 17, 0, Math.PI * 2)
        ctx.fill()
        ctx.stroke()
        ctx.fillStyle = '#d97706'
        ctx.beginPath()
        ctx.arc(sx + wx, sy - 6, 10, 0, Math.PI * 2)
        ctx.fill()
        ctx.stroke()
        ctx.fillStyle = '#5c3a21'
        ctx.beginPath()
        ctx.arc(sx + wx, sy - 6, 4, 0, Math.PI * 2)
        ctx.fill()
      }

      // Huge Carved Timber Log Body with cel shadow, wood grain & splintered carved snout!
      ctx.fillStyle = '#854d0e'
      ctx.beginPath()
      ctx.moveTo(sx - 102, sy - 42)
      ctx.lineTo(sx - 56, sy - 80)
      ctx.lineTo(sx + 68, sy - 76)
      ctx.quadraticCurveTo(sx + 92, sy - 42, sx + 68, sy - 13)
      ctx.lineTo(sx - 56, sy - 11)
      ctx.closePath()
      ctx.fill()
      // Darker belly shade
      ctx.fillStyle = '#6b3a0c'
      ctx.beginPath()
      ctx.moveTo(sx - 92, sy - 38)
      ctx.lineTo(sx + 74, sy - 32)
      ctx.lineTo(sx + 68, sy - 13)
      ctx.lineTo(sx - 56, sy - 11)
      ctx.closePath()
      ctx.fill()
      // Re-stroke bold ink silhouette
      ctx.beginPath()
      ctx.moveTo(sx - 102, sy - 42)
      ctx.lineTo(sx - 56, sy - 80)
      ctx.lineTo(sx + 68, sy - 76)
      ctx.quadraticCurveTo(sx + 92, sy - 42, sx + 68, sy - 13)
      ctx.lineTo(sx - 56, sy - 11)
      ctx.closePath()
      ctx.stroke()
      // Bark grain cracks & carved snout line
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.moveTo(sx - 54, sy - 78)
      ctx.quadraticCurveTo(sx - 44, sy - 44, sx - 54, sy - 13)
      ctx.moveTo(sx - 22, sy - 58)
      ctx.lineTo(sx + 46, sy - 54)
      ctx.moveTo(sx - 8, sy - 30)
      ctx.lineTo(sx + 58, sy - 27)
      ctx.stroke()
      // Feathered Siege Arrows stuck in the top of the ram!
      ctx.lineWidth = 2.8
      for (const [ax, ay] of [[4, -76], [38, -74]]) {
        ctx.beginPath()
        ctx.moveTo(sx + ax, sy + ay)
        ctx.lineTo(sx + ax - 14, sy + ay - 26)
        ctx.stroke()
        ctx.fillStyle = '#e7e5e4'
        ctx.beginPath()
        ctx.moveTo(sx + ax - 14, sy + ay - 26)
        ctx.lineTo(sx + ax - 21, sy + ay - 20)
        ctx.lineTo(sx + ax - 9, sy + ay - 16)
        ctx.closePath()
        ctx.fill()
        ctx.stroke()
      }
    } else if (prop.kind === 'crate' && atlas) {
      this.drawShadow(ctx, sx, sy, 22, 8, 0)
      ctx.drawImage(atlas.crate, sx - 26, sy - 48, 52, 52)
    } else if (prop.kind === 'barrel' && atlas) {
      this.drawShadow(ctx, sx, sy, 18, 7, 0)
      ctx.drawImage(atlas.barrel, sx - 22, sy - 50, 44, 52)
    } else if (prop.kind === 'bush') {
      // Single Continuous Scalloped Hand-Inked Berry Bush (ZERO Venn-diagram circle lines!)
      this.drawShadow(ctx, sx, sy, 26, 9, 0)
      const traceBush = () => {
        ctx.beginPath()
        ctx.moveTo(sx - 24, sy - 4)
        ctx.quadraticCurveTo(sx - 30, sy - 22, sx - 14, sy - 24)
        ctx.quadraticCurveTo(sx - 12, sy - 42, sx + 2, sy - 40)
        ctx.quadraticCurveTo(sx + 16, sy - 42, sx + 16, sy - 24)
        ctx.quadraticCurveTo(sx + 30, sy - 22, sx + 24, sy - 4)
        ctx.quadraticCurveTo(sx, sy + 2, sx - 24, sy - 4)
        ctx.closePath()
      }
      ctx.fillStyle = '#15803d'
      traceBush()
      ctx.fill()
      // Clipped 2-tone cel highlight & bottom shade
      ctx.save()
      traceBush()
      ctx.clip()
      ctx.fillStyle = '#14532d'
      ctx.beginPath()
      ctx.ellipse(sx + 6, sy - 4, 28, 12, 0.1, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = '#22c55e'
      ctx.beginPath()
      ctx.ellipse(sx - 7, sy - 29, 14, 9, -0.2, 0, Math.PI * 2)
      ctx.fill()
      ctx.restore()
      traceBush()
      ctx.stroke()
      // Glossy red berries (like Castle Crashers Owl bushes!)
      for (const [bx, by] of [[-9, -18], [8, -14], [1, -27]]) {
        ctx.fillStyle = '#ef4444'
        ctx.beginPath()
        ctx.arc(sx + bx, sy + by, 3.2, 0, Math.PI * 2)
        ctx.fill()
        ctx.stroke()
        ctx.fillStyle = '#fecaca'
        ctx.fillRect(sx + bx - 1.2, sy + by - 1.5, 1.5, 1.5)
      }
    } else if (prop.kind === 'treasure_x') {
      ctx.strokeStyle = prop.revealed ? '#facc15' : 'rgba(22,19,26,0.45)'
      ctx.lineWidth = 4
      ctx.beginPath()
      ctx.moveTo(sx - 12, sy - 8)
      ctx.lineTo(sx + 12, sy + 8)
      ctx.moveTo(sx + 12, sy - 8)
      ctx.lineTo(sx - 12, sy + 8)
      ctx.stroke()
    } else if (prop.kind === 'mushroom') {
      // Hand-drawn Spotted Glowing Forest Toadstool!
      this.drawShadow(ctx, sx, sy, 20, 7, 0)
      ctx.fillStyle = '#fef3c7'
      ctx.beginPath()
      ctx.moveTo(sx - 8, sy - 2)
      ctx.quadraticCurveTo(sx - 6, sy - 24, sx - 9, sy - 30)
      ctx.lineTo(sx + 9, sy - 30)
      ctx.quadraticCurveTo(sx + 6, sy - 24, sx + 8, sy - 2)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = '#84cc16'
      ctx.beginPath()
      ctx.ellipse(sx, sy - 30, 22, 15, 0, Math.PI, Math.PI * 2)
      ctx.quadraticCurveTo(sx, sy - 24, sx - 22, sy - 30)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = '#fef08a'
      ctx.beginPath()
      ctx.arc(sx - 9, sy - 36, 3.5, 0, Math.PI * 2)
      ctx.arc(sx + 5, sy - 39, 4, 0, Math.PI * 2)
      ctx.arc(sx + 12, sy - 33, 2.5, 0, Math.PI * 2)
      ctx.fill()
    } else if (prop.kind === 'ice_pillar') {
      // Jagged Faceted Translucent Glacier Crystal Cluster!
      this.drawShadow(ctx, sx, sy, 22, 8, 0)
      const spires: Array<[number, number, number]> = [
        [-12, 34, 9],
        [10, 38, 10],
        [0, 54, 13],
      ]
      for (const [ox, h, w] of spires) {
        ctx.fillStyle = '#7dd3fc'
        ctx.beginPath()
        ctx.moveTo(sx + ox - w, sy - 2)
        ctx.lineTo(sx + ox - w * 0.65, sy - h * 0.72)
        ctx.lineTo(sx + ox, sy - h)
        ctx.lineTo(sx + ox + w * 0.7, sy - h * 0.7)
        ctx.lineTo(sx + ox + w, sy - 2)
        ctx.closePath()
        ctx.fill()
        // White crystalline specular left facet
        ctx.fillStyle = '#e0f2fe'
        ctx.beginPath()
        ctx.moveTo(sx + ox - w, sy - 2)
        ctx.lineTo(sx + ox - w * 0.65, sy - h * 0.72)
        ctx.lineTo(sx + ox, sy - h)
        ctx.lineTo(sx + ox, sy - 2)
        ctx.closePath()
        ctx.fill()
        ctx.beginPath()
        ctx.moveTo(sx + ox - w, sy - 2)
        ctx.lineTo(sx + ox - w * 0.65, sy - h * 0.72)
        ctx.lineTo(sx + ox, sy - h)
        ctx.lineTo(sx + ox + w * 0.7, sy - h * 0.7)
        ctx.lineTo(sx + ox + w, sy - 2)
        ctx.closePath()
        ctx.stroke()
      }
    } else {
      // Medieval Wooden Weapon Rack holding tilted swords & axes!
      this.drawShadow(ctx, sx, sy, 22, 7, 0)
      ctx.fillStyle = '#78350f'
      ctx.fillRect(sx - 18, sy - 42, 6, 42)
      ctx.strokeRect(sx - 18, sy - 42, 6, 42)
      ctx.fillRect(sx + 12, sy - 42, 6, 42)
      ctx.strokeRect(sx + 12, sy - 42, 6, 42)
      ctx.fillRect(sx - 20, sy - 34, 40, 7)
      ctx.strokeRect(sx - 20, sy - 34, 40, 7)
      // Tilted iron broadsword & battleaxe mounted on rack
      ctx.fillStyle = '#cbd5e1'
      ctx.fillRect(sx - 9, sy - 50, 5, 36)
      ctx.strokeRect(sx - 9, sy - 50, 5, 36)
      ctx.fillRect(sx + 3, sy - 48, 5, 34)
      ctx.strokeRect(sx + 3, sy - 48, 5, 34)
      ctx.fillStyle = '#facc15'
      ctx.fillRect(sx - 13, sy - 24, 13, 4)
      ctx.strokeRect(sx - 13, sy - 24, 13, 4)
    }

    ctx.restore()
  }

  private drawPickup(ctx: CanvasRenderingContext2D, p: Pickup, cameraX: number): void {
    const sx = p.x - cameraX
    const sy = p.z - p.y - Math.sin(p.bobPhase) * 4
    this.drawShadow(ctx, sx, p.z, 11, 4.5, p.y)

    ctx.save()
    ctx.strokeStyle = INK
    ctx.lineWidth = 2.4
    if (p.kind === 'coin') {
      ctx.fillStyle = '#facc15'
      ctx.beginPath()
      ctx.arc(sx, sy - 8, 9, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = '#fef08a'
      ctx.fillRect(sx - 2, sy - 12, 4, 8)
    } else if (p.kind === 'gem') {
      ctx.fillStyle = '#38bdf8'
      ctx.beginPath()
      ctx.moveTo(sx, sy - 20)
      ctx.lineTo(sx + 10, sy - 10)
      ctx.lineTo(sx, sy)
      ctx.lineTo(sx - 10, sy - 10)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
    } else if (p.kind === 'drumstick') {
      ctx.fillStyle = '#f8fafc'
      ctx.fillRect(sx - 12, sy - 11, 14, 5)
      ctx.strokeRect(sx - 12, sy - 11, 14, 5)
      ctx.fillStyle = '#b45309'
      ctx.beginPath()
      ctx.ellipse(sx + 4, sy - 9, 10, 7, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
    } else if (p.kind === 'sandwich') {
      ctx.fillStyle = '#f59e0b'
      ctx.beginPath()
      ctx.roundRect(sx - 12, sy - 16, 24, 13, 4)
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = '#22c55e'
      ctx.fillRect(sx - 10, sy - 10, 20, 3)
    } else if (p.kind === 'weapon_drop') {
      ctx.fillStyle = '#38bdf8'
      ctx.beginPath()
      ctx.arc(sx, sy - 12, 13, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = '#ffffff'
      ctx.font = '900 12px sans-serif'
      ctx.textAlign = 'center'
      ctx.fillText('W', sx, sy - 7)
    } else {
      ctx.fillStyle = '#ef4444'
      ctx.beginPath()
      ctx.arc(sx, sy - 9, 8.5, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
    }
    ctx.restore()
  }

  private drawProjectile(
    ctx: CanvasRenderingContext2D,
    p: Projectile,
    cameraX: number,
    timeSec: number,
  ): void {
    const sx = p.x - cameraX
    const sy = p.z - p.y
    ctx.save()
    ctx.translate(sx, sy)
    ctx.strokeStyle = INK
    ctx.lineWidth = 2.6

    if (p.kind === 'boomerang') {
      ctx.rotate(p.spinAngle ?? timeSec * 22)
      ctx.fillStyle = '#d97706'
      ctx.beginPath()
      ctx.moveTo(-14, -8)
      ctx.quadraticCurveTo(0, -16, 14, -8)
      ctx.quadraticCurveTo(4, -2, 12, 10)
      ctx.quadraticCurveTo(0, 2, -12, 10)
      ctx.quadraticCurveTo(-4, -2, -14, -8)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
    } else if (p.kind === 'bomb') {
      // Sizzling round iron cartoon bomb with flashing red fuse!
      const blink = Math.sin(timeSec * 32) > 0
      ctx.fillStyle = blink ? '#dc2626' : '#1e293b'
      ctx.beginPath()
      ctx.arc(0, 0, 12, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
      ctx.strokeStyle = '#fde68a'
      ctx.lineWidth = 2.5
      ctx.beginPath()
      ctx.moveTo(0, -12)
      ctx.quadraticCurveTo(6, -20, 11, -17)
      ctx.stroke()
      ctx.fillStyle = '#facc15'
      ctx.beginPath()
      ctx.arc(11, -17, 4, 0, Math.PI * 2)
      ctx.fill()
    } else if (p.kind === 'arrow') {
      const dir = Math.sign(p.vx || 1)
      ctx.scale(dir, 1)
      ctx.beginPath()
      ctx.moveTo(-14, 0)
      ctx.lineTo(14, 0)
      ctx.stroke()
      ctx.fillStyle = p.color
      ctx.beginPath()
      ctx.moveTo(16, 0)
      ctx.lineTo(8, -5)
      ctx.lineTo(8, 5)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
    } else if (p.kind === 'lightning') {
      ctx.strokeStyle = '#38bdf8'
      ctx.lineWidth = 5
      ctx.beginPath()
      ctx.moveTo(-18, -5)
      ctx.lineTo(-4, 6)
      ctx.lineTo(8, -6)
      ctx.lineTo(20, 4)
      ctx.stroke()
      ctx.strokeStyle = '#fef08a'
      ctx.lineWidth = 2
      ctx.stroke()
    } else {
      ctx.fillStyle = p.deflected ? '#fde047' : p.color
      ctx.beginPath()
      ctx.arc(0, 0, Math.min(17, p.radius * 0.74), 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
    }
    ctx.restore()
  }

  private drawHazard(
    ctx: CanvasRenderingContext2D,
    h: HazardZone,
    cameraX: number,
    timeSec: number,
  ): void {
    const sx = h.x - cameraX
    const sy = h.z
    ctx.save()
    const pulse = 0.85 + Math.sin(timeSec * 18) * 0.15
    const color =
      h.element === 'frost'
        ? '#38bdf8'
        : h.element === 'venom'
          ? '#4ade80'
          : h.kind === 'crystal_beam'
            ? '#f472b6'
            : '#ef4444'

    ctx.fillStyle = h.triggered ? `${color}88` : `${color}2e`
    ctx.strokeStyle = color
    ctx.lineWidth = h.triggered ? 4 : 3
    ctx.beginPath()
    ctx.ellipse(sx, sy, h.radius * pulse, h.radius * 0.44 * pulse, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()

    if (
      h.triggered &&
      (h.kind === 'crystal_beam' || h.kind === 'lava_vent' || h.kind === 'lightning_strike')
    ) {
      ctx.fillStyle = `${color}aa`
      ctx.fillRect(sx - h.radius * 0.45, 0, h.radius * 0.9, sy)
    }
    ctx.restore()
  }

  private drawGoArrow(ctx: CanvasRenderingContext2D, timeSec: number): void {
    const pulse = 1 + Math.sin(timeSec * 9) * 0.1
    ctx.save()
    ctx.translate(VIEW_WIDTH - 96, 150)
    ctx.scale(pulse, pulse)

    ctx.fillStyle = '#facc15'
    ctx.strokeStyle = INK
    ctx.lineWidth = 4
    ctx.beginPath()
    ctx.moveTo(-42, -16)
    ctx.lineTo(10, -16)
    ctx.lineTo(10, -32)
    ctx.lineTo(48, 0)
    ctx.lineTo(10, 32)
    ctx.lineTo(10, 16)
    ctx.lineTo(-42, 16)
    ctx.closePath()
    ctx.fill()
    ctx.stroke()

    ctx.font = '900 22px "Trebuchet MS", Impact, sans-serif'
    ctx.textAlign = 'center'
    ctx.fillStyle = INK
    ctx.fillText('GO!', -8, 8)
    ctx.restore()
  }

  private drawCrownBrawlHud(ctx: CanvasRenderingContext2D, timer: number): void {
    ctx.save()
    ctx.fillStyle = 'rgba(15, 23, 42, 0.85)'
    ctx.strokeStyle = '#facc15'
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.roundRect(VIEW_WIDTH / 2 - 190, 68, 380, 52, 12)
    ctx.fill()
    ctx.stroke()
    ctx.font = '900 19px "Trebuchet MS", Impact, sans-serif'
    ctx.textAlign = 'center'
    ctx.fillStyle = '#fde047'
    ctx.fillText(`CROWN KISS-OFF! ${timer.toFixed(1)}s`, VIEW_WIDTH / 2, 100)
    ctx.restore()
  }

  private drawStar(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    spikes: number,
    outerR: number,
    innerR: number,
  ): void {
    let rot = (Math.PI / 2) * 3
    const step = Math.PI / spikes
    ctx.beginPath()
    ctx.moveTo(cx, cy - outerR)
    for (let i = 0; i < spikes; i++) {
      ctx.lineTo(cx + Math.cos(rot) * outerR, cy + Math.sin(rot) * outerR)
      rot += step
      ctx.lineTo(cx + Math.cos(rot) * innerR, cy + Math.sin(rot) * innerR)
      rot += step
    }
    ctx.closePath()
  }
}

export { VIEW_HEIGHT, VIEW_WIDTH }
