import { VIEW_HEIGHT, VIEW_WIDTH, Z_MIN } from '../engine/combat'
import type { ChapterDef } from '../types'

const INK = '#16131a'
const SOFT_INK = '#3a2e25'

/** Deterministic pseudo-random helper so hand-inked organic variation stays rock-steady per world X. */
function hash(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123
  return s - Math.floor(s)
}

/**
 * Draws a single continuous scalloped cloud/foliage blob silhouette (NEVER overlapping Venn-diagram circles!)
 * with 2-tone cel shading and warm rim highlights in Dan Paladin's Flash vector style.
 */
function drawScallopedCanopy(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  seed: number,
  baseColor: string,
  shadeColor: string,
  highlightColor: string,
  strokeColor = INK,
  lineWidth = 2.8,
): void {
  const lobes = 9
  const pts: Array<{ x: number; y: number }> = []
  for (let i = 0; i < lobes; i++) {
    const a = (i / lobes) * Math.PI * 2
    const jitter = 0.84 + hash(seed + i * 7.3) * 0.28
    pts.push({
      x: cx + Math.cos(a) * rx * jitter,
      y: cy + Math.sin(a) * ry * jitter,
    })
  }

  const traceLobes = (scaleX = 1, scaleY = 1, offX = 0, offY = 0) => {
    ctx.beginPath()
    for (let i = 0; i < lobes; i++) {
      const p0 = pts[i]!
      const p1 = pts[(i + 1) % lobes]!
      const mx = (p0.x + p1.x) * 0.5
      const my = (p0.y + p1.y) * 0.5
      const prev = pts[(i - 1 + lobes) % lobes]!
      const pmx = (prev.x + p0.x) * 0.5
      const pmy = (prev.y + p0.y) * 0.5
      // Pull control points outward for plump scalloped cartoon bumps
      const outX = cx + (p0.x - cx) * 1.18
      const outY = cy + (p0.y - cy) * 1.18
      const sx = cx + (pmx - cx) * scaleX + offX
      const sy = cy + (pmy - cy) * scaleY + offY
      const ex = cx + (mx - cx) * scaleX + offX
      const ey = cy + (my - cy) * scaleY + offY
      const qx = cx + (outX - cx) * scaleX + offX
      const qy = cy + (outY - cy) * scaleY + offY
      if (i === 0) ctx.moveTo(sx, sy)
      ctx.quadraticCurveTo(qx, qy, ex, ey)
    }
    ctx.closePath()
  }

  // 1. Opaque base fill
  ctx.fillStyle = baseColor
  traceLobes()
  ctx.fill()

  // 2. Clipped cel-shading (deep underside shadow + top-left sunlit rim)
  ctx.save()
  traceLobes()
  ctx.clip()

  ctx.fillStyle = shadeColor
  ctx.beginPath()
  ctx.ellipse(cx + rx * 0.14, cy + ry * 0.45, rx * 1.05, ry * 0.72, 0.12, 0, Math.PI * 2)
  ctx.fill()

  ctx.fillStyle = highlightColor
  ctx.beginPath()
  ctx.ellipse(cx - rx * 0.24, cy - ry * 0.34, rx * 0.58, ry * 0.38, -0.22, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()

  // 3. Single crisp outer silhouette ink stroke!
  ctx.strokeStyle = strokeColor
  ctx.lineWidth = lineWidth
  ctx.lineJoin = 'round'
  traceLobes()
  ctx.stroke()
}

/** Draws a puffy scalloped waterfall / wave foam cloud with opaque white fill & light cyan under-shade. */
function drawFoamCloud(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  seed: number,
  t: number,
): void {
  const pulse = 1 + Math.sin(t * 9 + seed) * 0.08
  drawScallopedCanopy(
    ctx,
    cx,
    cy,
    rx * pulse,
    ry * pulse,
    seed,
    '#f0f9ff',
    '#bae6fd',
    '#ffffff',
    '#0c4a6e',
    2,
  )
}

function drawHandInkedFlame(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  scale: number,
  t: number,
  seed: number,
): void {
  const sway = Math.sin(t * 14 + seed) * 4 * scale
  const stretch = Math.cos(t * 11 + seed * 1.7) * 3 * scale

  // Soft warm glow halo
  const halo = ctx.createRadialGradient(x, y - 14 * scale, 2, x, y - 14 * scale, 38 * scale)
  halo.addColorStop(0, 'rgba(251, 146, 60, 0.52)')
  halo.addColorStop(1, 'rgba(251, 146, 60, 0)')
  ctx.fillStyle = halo
  ctx.fillRect(x - 42 * scale, y - 54 * scale, 84 * scale, 70 * scale)

  // Outer orange flame
  ctx.fillStyle = '#f97316'
  ctx.strokeStyle = INK
  ctx.lineWidth = 2.2
  ctx.beginPath()
  ctx.moveTo(x - 10 * scale, y)
  ctx.quadraticCurveTo(x - 14 * scale, y - 16 * scale, x + sway, y - 32 * scale - stretch)
  ctx.quadraticCurveTo(x + 14 * scale, y - 16 * scale, x + 10 * scale, y)
  ctx.closePath()
  ctx.fill()
  ctx.stroke()

  // Inner bright yellow flame tongue
  ctx.fillStyle = '#fef08a'
  ctx.beginPath()
  ctx.moveTo(x - 5 * scale, y - 2 * scale)
  ctx.quadraticCurveTo(x - 6 * scale, y - 12 * scale, x + sway * 0.6, y - 20 * scale - stretch * 0.5)
  ctx.quadraticCurveTo(x + 6 * scale, y - 12 * scale, x + 5 * scale, y - 2 * scale)
  ctx.closePath()
  ctx.fill()
}

export function drawStageBackground(
  ctx: CanvasRenderingContext2D,
  chapter: ChapterDef,
  cameraX: number,
  timeSec: number,
): void {
  const horizonY = Z_MIN - 26

  switch (chapter.theme) {
    case 'castle_siege':
      drawCastleSiegeStage(ctx, cameraX, horizonY, timeSec)
      break
    case 'barbarian_camp':
      drawBarbarianCampStage(ctx, cameraX, horizonY, timeSec)
      break
    case 'thieves_forest':
      drawThievesForestStage(ctx, cameraX, horizonY, timeSec)
      break
    case 'catfish_rapids':
      drawCatfishRapidsStage(ctx, cameraX, horizonY, timeSec)
      break
    case 'lava_keep':
      drawLavaKeepStage(ctx, cameraX, horizonY, timeSec)
      break
    case 'frostbite_glacier':
      drawFrostbiteGlacierStage(ctx, cameraX, horizonY, timeSec)
      break
    case 'wizards_citadel':
      drawWizardsCitadelStage(ctx, cameraX, horizonY, timeSec)
      break
    case 'arena':
    default:
      drawArenaStage(ctx, horizonY, timeSec)
      break
  }
}

/* ============================================================================
 * CH 1: HOME CASTLE & DRAWBRIDGE SIEGE
 * Faithfully channels castle-crashers-gameplay.jpg: soft warm smoke sky,
 * un-outlined distant ochre hills, muted-ink charred palisade fence, rounded
 * beveled castle gatehouse masonry, mossy portcullis arch, splintered wooden
 * drawbridge with double sagging iron chains, scorch marks & flying arrows!
 * ========================================================================== */
function drawCastleSiegeStage(
  ctx: CanvasRenderingContext2D,
  cameraX: number,
  horizonY: number,
  t: number,
): void {
  // 1. Warm smoky amber-gold sky with sunlit haze
  const sky = ctx.createLinearGradient(0, 0, 0, horizonY)
  sky.addColorStop(0, '#c4ae6e')
  sky.addColorStop(0.5, '#e5d49a')
  sky.addColorStop(1, '#f0e3b8')
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, VIEW_WIDTH, horizonY + 12)

  // Glowing hazy siege sun peeking behind the towers
  const sunX = 350 - cameraX * 0.05
  const sunGrad = ctx.createRadialGradient(sunX, 26, 8, sunX, 26, 130)
  sunGrad.addColorStop(0, 'rgba(255, 250, 205, 0.96)')
  sunGrad.addColorStop(0.45, 'rgba(253, 224, 71, 0.34)')
  sunGrad.addColorStop(1, 'rgba(253, 224, 71, 0)')
  ctx.fillStyle = sunGrad
  ctx.fillRect(sunX - 140, 0, 280, 170)

  // Soft billowing Flash-style smoke clouds (zero harsh outlines on background atmosphere!)
  for (let i = 0; i < 7; i++) {
    const cx =
      (((i * 210 - cameraX * 0.08 + t * 8) % (VIEW_WIDTH + 260)) + VIEW_WIDTH + 260) %
        (VIEW_WIDTH + 260) -
      130
    const cy = 62 + hash(i * 13.7) * 76
    ctx.fillStyle = i % 2 === 0 ? 'rgba(176, 152, 110, 0.44)' : 'rgba(248, 240, 206, 0.5)'
    ctx.beginPath()
    ctx.ellipse(cx, cy, 56 + hash(i) * 24, 34, 0, 0, Math.PI * 2)
    ctx.ellipse(cx + 42, cy + 10, 44, 28, 0, 0, Math.PI * 2)
    ctx.ellipse(cx - 38, cy + 12, 38, 24, 0, 0, Math.PI * 2)
    ctx.fill()
  }

  // 2. Soft distant ochre hills (Dan Paladin leaves distant hills softly shaded without heavy black strokes!)
  ctx.fillStyle = '#a89272'
  ctx.beginPath()
  ctx.moveTo(-20, horizonY)
  for (let i = -1; i <= 5; i++) {
    const px = i * 310 - ((cameraX * 0.16) % 310)
    const h = 112 + hash(i * 5.2) * 68
    ctx.bezierCurveTo(px + 80, horizonY - h, px + 210, horizonY - h * 0.9, px + 310, horizonY)
  }
  ctx.lineTo(VIEW_WIDTH + 40, horizonY)
  ctx.closePath()
  ctx.fill()

  // Subtle shaded hillside ridge line
  ctx.strokeStyle = 'rgba(72, 58, 42, 0.35)'
  ctx.lineWidth = 2.2
  ctx.stroke()

  // Far burning watchtowers with softer sepia ink
  for (let i = 0; i < 4; i++) {
    const tx = i * 360 + 170 - ((cameraX * 0.22) % 360)
    const th = 78 + hash(i * 3.9) * 32
    ctx.fillStyle = '#7e7368'
    ctx.strokeStyle = SOFT_INK
    ctx.lineWidth = 2.2
    ctx.fillRect(tx, horizonY - th, 48, th)
    ctx.strokeRect(tx, horizonY - th, 48, th)
    for (let m = 0; m < 3; m++) {
      ctx.fillRect(tx - 3 + m * 20, horizonY - th - 11, 14, 12)
      ctx.strokeRect(tx - 3 + m * 20, horizonY - th - 11, 14, 12)
    }
    // Distant rising smoke plume + fire glow
    ctx.fillStyle = 'rgba(78, 68, 58, 0.34)'
    ctx.beginPath()
    ctx.ellipse(tx + 24 + Math.sin(t * 2 + i) * 6, horizonY - th - 36, 26, 16, -0.3, 0, Math.PI * 2)
    ctx.fill()
    drawHandInkedFlame(ctx, tx + 24, horizonY - th - 4, 0.55, t, i * 4.1)
  }

  // 3. Midground Jagged Charred Palisade & Shrubbery Line (muted brown-sepia ink, like reference art!)
  ctx.strokeStyle = '#3d2f22'
  ctx.lineWidth = 2.2
  for (let i = -1; i < 36; i++) {
    const sx = i * 34 - ((cameraX * 0.48) % 34)
    const sh = 26 + hash(i * 9.1) * 44
    const lean = (hash(i * 4.3) - 0.5) * 14
    ctx.fillStyle = i % 3 === 0 ? '#5c4632' : '#735a42'
    ctx.beginPath()
    ctx.moveTo(sx, horizonY + 2)
    ctx.lineTo(sx + 4 + lean * 0.5, horizonY - sh * 0.72)
    ctx.lineTo(sx + 9 + lean, horizonY - sh)
    ctx.lineTo(sx + 16 + lean * 0.4, horizonY - sh * 0.65)
    ctx.lineTo(sx + 20, horizonY + 2)
    ctx.closePath()
    ctx.fill()
    ctx.stroke()

    if (i % 4 === 1) {
      // Soft olive scrub bushes nestled at base of palisade
      drawScallopedCanopy(
        ctx,
        sx + 14,
        horizonY - 8,
        22,
        11,
        i * 3.1,
        '#4e6e36',
        '#354f22',
        '#6c8c4a',
        '#2c3f1d',
        1.8,
      )
    }
  }

  // 4. Arcing Siege Arrows slicing across the smoky sky
  for (let i = 0; i < 6; i++) {
    const prog = (t * 0.34 + i * 0.19) % 1
    const ax = VIEW_WIDTH + 40 - prog * (VIEW_WIDTH + 180)
    const ay = 18 + prog * 125 + Math.sin(prog * Math.PI) * -42 + (i % 3) * 20
    ctx.save()
    ctx.translate(ax, ay)
    ctx.rotate(-0.42 + prog * 0.52)
    ctx.strokeStyle = INK
    ctx.lineWidth = 2.4
    ctx.beginPath()
    ctx.moveTo(-16, 0)
    ctx.lineTo(14, 0)
    ctx.stroke()
    ctx.fillStyle = '#334155'
    ctx.beginPath()
    ctx.moveTo(-18, 0)
    ctx.lineTo(-10, -3.5)
    ctx.lineTo(-10, 3.5)
    ctx.closePath()
    ctx.fill()
    ctx.fillStyle = '#f8fafc'
    ctx.beginPath()
    ctx.moveTo(10, 0)
    ctx.lineTo(16, -4)
    ctx.lineTo(14, 0)
    ctx.lineTo(16, 4)
    ctx.closePath()
    ctx.fill()
    ctx.restore()
  }

  // 5. Walkable Sun-Baked Courtyard Dirt Ground + Rich Hand-Painted Details
  const groundGrad = ctx.createLinearGradient(0, horizonY, 0, VIEW_HEIGHT)
  groundGrad.addColorStop(0, '#9a8461')
  groundGrad.addColorStop(0.5, '#8a7352')
  groundGrad.addColorStop(1, '#715d40')
  ctx.fillStyle = groundGrad
  ctx.fillRect(0, horizonY, VIEW_WIDTH, VIEW_HEIGHT - horizonY)

  // Softly painted dirt patches, scorch craters, splintered boards & green grass tufts
  for (let i = -1; i < 11; i++) {
    const gx = i * 135 - (cameraX % 135)
    const gy = horizonY + 26 + hash(i * 19.3) * 195
    // Subtle sunlit sandy patches
    ctx.fillStyle = 'rgba(176, 152, 114, 0.25)'
    ctx.beginPath()
    ctx.ellipse(gx + 30, gy, 38 + hash(i) * 20, 10, 0, 0, Math.PI * 2)
    ctx.fill()

    // Sooty siege scorch crater (matching the dark blotch in castle-crashers-gameplay.jpg!)
    if (i % 3 === 0) {
      ctx.fillStyle = 'rgba(20, 16, 14, 0.56)'
      ctx.beginPath()
      ctx.ellipse(gx, gy + 16, 30, 8, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = 'rgba(20, 16, 14, 0.82)'
      ctx.beginPath()
      ctx.ellipse(gx + 4, gy + 16, 16, 4.5, 0, 0, Math.PI * 2)
      ctx.fill()
    }

    // Green courtyard grass tufts
    ctx.strokeStyle = '#3f6212'
    ctx.lineWidth = 2.2
    ctx.beginPath()
    ctx.moveTo(gx + 64, gy)
    ctx.lineTo(gx + 58, gy - 9)
    ctx.moveTo(gx + 64, gy)
    ctx.lineTo(gx + 65, gy - 11)
    ctx.moveTo(gx + 64, gy)
    ctx.lineTo(gx + 71, gy - 8)
    ctx.stroke()

    // Broken feathered arrows sticking out of the dirt!
    if (i % 2 === 1) {
      const ax = gx + 90
      const ay = horizonY + 88 + (i % 3) * 44
      ctx.strokeStyle = INK
      ctx.lineWidth = 2.5
      ctx.beginPath()
      ctx.moveTo(ax, ay)
      ctx.lineTo(ax - 9, ay - 22)
      ctx.stroke()
      ctx.fillStyle = '#e7e5e4'
      ctx.beginPath()
      ctx.moveTo(ax - 9, ay - 22)
      ctx.lineTo(ax - 15, ay - 16)
      ctx.lineTo(ax - 5, ay - 14)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
    }
  }

  // 6. Iconic Left Castle Gatehouse (Rounded Beveled Dan Paladin Masonry!) + Splintered Drawbridge!
  const castleRight = 188 - cameraX
  if (castleRight > -520) {
    // Moat shimmer tucked cleanly beneath the left wooden drawbridge planks (never sticking out into dirt!)
    const bridgeX = castleRight - 108
    ctx.fillStyle = '#5f8b8e'
    ctx.fillRect(Math.max(0, bridgeX - 24), horizonY + 12, 336, VIEW_HEIGHT - horizonY)

    // Hand-drawn splintered wooden drawbridge planks with bevelled wood grain & iron rivets!
    const plankCount = 12
    for (let p = 0; p < plankCount; p++) {
      const py = horizonY + 4 + p * 23
      const overhang = (hash(p * 7.7) - 0.3) * 28 + p * 4
      const pw = 350 + overhang
      ctx.fillStyle = p % 2 === 0 ? '#784c2c' : '#683f22'
      ctx.strokeStyle = INK
      ctx.lineWidth = 2.8
      ctx.beginPath()
      ctx.moveTo(bridgeX, py)
      ctx.lineTo(bridgeX + pw, py + 1)
      ctx.lineTo(bridgeX + pw - 9, py + 11)
      ctx.lineTo(bridgeX + pw + 3, py + 22)
      ctx.lineTo(bridgeX, py + 22)
      ctx.closePath()
      ctx.fill()
      // Subtle lower plank cel shadow
      ctx.fillStyle = 'rgba(28, 16, 10, 0.24)'
      ctx.fillRect(bridgeX, py + 15, pw - 4, 7)
      ctx.stroke()

      // Wood grain lines & hammered nails
      ctx.strokeStyle = 'rgba(34, 20, 12, 0.42)'
      ctx.lineWidth = 1.4
      ctx.beginPath()
      ctx.moveTo(bridgeX + 35, py + 9)
      ctx.quadraticCurveTo(bridgeX + pw * 0.5, py + 7 + (p % 2) * 3, bridgeX + pw - 45, py + 10)
      ctx.stroke()

      ctx.fillStyle = '#292524'
      ctx.beginPath()
      ctx.arc(bridgeX + pw - 22, py + 11, 2.4, 0, Math.PI * 2)
      ctx.fill()
    }

    // Castle Gatehouse Wall: Rounded Sculpted Beveled Stones (like castle-crashers-gameplay.jpg!)
    ctx.save()
    ctx.fillStyle = '#6c7a89'
    ctx.strokeStyle = INK
    ctx.lineWidth = 3.6
    ctx.beginPath()
    ctx.moveTo(castleRight - 260, -10)
    ctx.lineTo(castleRight + 16, -10)
    ctx.lineTo(castleRight + 4, horizonY + 6)
    ctx.lineTo(castleRight - 260, horizonY + 6)
    ctx.closePath()
    ctx.fill()
    ctx.stroke()

    // Clip rounded masonry stones inside the castle wall silhouette
    ctx.clip()
    const stoneRows = 9
    for (let r = 0; r < stoneRows; r++) {
      const sy = -4 + r * 36
      const rowOff = (r % 2) * 32
      for (let c = -1; c < 6; c++) {
        const sx = castleRight - 245 + c * 62 + rowOff
        const sw = 56 + hash(r * 13 + c * 5) * 8
        const sh = 32
        ctx.fillStyle = hash(r * 9 + c) > 0.5 ? '#7c8b9c' : '#657383'
        ctx.strokeStyle = '#334155'
        ctx.lineWidth = 2.6
        ctx.beginPath()
        ctx.roundRect(sx, sy, sw, sh, 8)
        ctx.fill()
        // Top bevel highlight + bottom shadow
        ctx.fillStyle = 'rgba(203, 213, 225, 0.25)'
        ctx.fillRect(sx + 5, sy + 3, sw - 12, 5)
        ctx.fillStyle = 'rgba(15, 23, 42, 0.22)'
        ctx.fillRect(sx + 4, sy + sh - 7, sw - 8, 5)
        ctx.stroke()
      }
    }
    ctx.restore()

    // Heavy Stone Archway + Recessed Dark Portcullis Gate
    ctx.fillStyle = '#242936'
    ctx.strokeStyle = INK
    ctx.lineWidth = 3.8
    ctx.beginPath()
    ctx.moveTo(castleRight - 146, horizonY + 5)
    ctx.lineTo(castleRight - 146, horizonY - 120)
    ctx.quadraticCurveTo(castleRight - 72, horizonY - 178, castleRight - 10, horizonY - 120)
    ctx.lineTo(castleRight - 10, horizonY + 5)
    ctx.closePath()
    ctx.fill()
    ctx.stroke()

    // Portcullis iron lattice bars peeking inside the dark gate
    ctx.strokeStyle = '#475569'
    ctx.lineWidth = 3
    for (let b = 0; b < 4; b++) {
      const bx = castleRight - 124 + b * 30
      ctx.beginPath()
      ctx.moveTo(bx, horizonY - 140)
      ctx.lineTo(bx, horizonY - 82)
      ctx.stroke()
    }
    ctx.beginPath()
    ctx.moveTo(castleRight - 142, horizonY - 108)
    ctx.lineTo(castleRight - 14, horizonY - 108)
    ctx.stroke()

    // Wall Torch Sconce with flickering flame on the castle pillar
    const torchX = castleRight - 24
    const torchY = horizonY - 144
    ctx.fillStyle = '#475569'
    ctx.strokeStyle = INK
    ctx.lineWidth = 2.4
    ctx.fillRect(torchX - 5, torchY, 10, 20)
    ctx.strokeRect(torchX - 5, torchY, 10, 20)
    drawHandInkedFlame(ctx, torchX, torchY + 2, 0.85, t, 1.5)

    // Heavy Double Sagging Iron Drawbridge Chains!
    drawIronChain(ctx, castleRight - 148, horizonY - 132, bridgeX + 275, horizonY + 236, 17)
    drawIronChain(ctx, castleRight - 18, horizonY - 102, bridgeX + 340, horizonY + 24, 14)
  }

  // Hand-drawn horizon border
  ctx.strokeStyle = SOFT_INK
  ctx.lineWidth = 2.8
  ctx.beginPath()
  ctx.moveTo(0, horizonY)
  ctx.lineTo(VIEW_WIDTH, horizonY)
  ctx.stroke()
}

function drawIronChain(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  links: number,
): void {
  const cx = (x0 + x1) * 0.45
  const cy = Math.max(y0, y1) + 28
  for (let i = 0; i <= links; i++) {
    const u = i / links
    const px = (1 - u) * (1 - u) * x0 + 2 * (1 - u) * u * cx + u * u * x1
    const py = (1 - u) * (1 - u) * y0 + 2 * (1 - u) * u * cy + u * u * y1
    const tx = 2 * (1 - u) * (cx - x0) + 2 * u * (x1 - cx)
    const ty = 2 * (1 - u) * (cy - y0) + 2 * u * (y1 - cy)
    const ang = Math.atan2(ty, tx)
    ctx.save()
    ctx.translate(px, py)
    ctx.rotate(ang)
    ctx.strokeStyle = INK
    ctx.lineWidth = 6
    ctx.beginPath()
    ctx.ellipse(0, 0, 10.5, i % 2 === 0 ? 5.6 : 3.2, 0, 0, Math.PI * 2)
    ctx.stroke()
    ctx.strokeStyle = i % 2 === 0 ? '#64748b' : '#475569'
    ctx.lineWidth = 2.6
    ctx.stroke()
    ctx.restore()
  }
}

/* ============================================================================
 * CH 2: BARBARIAN WAR CAMP
 * Fiery sunset sky, soft billowing battle smoke, jagged pine hills,
 * asymmetrical horned war pavilions + watchtowers + bubbling stew cauldrons!
 * ========================================================================== */
function drawBarbarianCampStage(
  ctx: CanvasRenderingContext2D,
  cameraX: number,
  horizonY: number,
  t: number,
): void {
  const sky = ctx.createLinearGradient(0, 0, 0, horizonY)
  sky.addColorStop(0, '#4a1414')
  sky.addColorStop(0.5, '#b45309')
  sky.addColorStop(1, '#f59e0b')
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, VIEW_WIDTH, horizonY + 10)

  // Glowing sunset orb + distant smoky clouds
  const glow = ctx.createRadialGradient(740, horizonY - 24, 10, 740, horizonY - 24, 240)
  glow.addColorStop(0, 'rgba(254, 240, 138, 0.78)')
  glow.addColorStop(1, 'rgba(245, 158, 11, 0)')
  ctx.fillStyle = glow
  ctx.fillRect(480, 0, 500, horizonY)

  for (let i = 0; i < 6; i++) {
    const cx = (((i * 220 - cameraX * 0.08 + t * 10) % (VIEW_WIDTH + 260)) + VIEW_WIDTH + 260) % (VIEW_WIDTH + 260) - 130
    const cy = 54 + hash(i * 6.3) * 65
    ctx.fillStyle = 'rgba(72, 24, 16, 0.34)'
    ctx.beginPath()
    ctx.ellipse(cx, cy, 62, 26, -0.1, 0, Math.PI * 2)
    ctx.ellipse(cx + 38, cy + 8, 44, 20, 0, 0, Math.PI * 2)
    ctx.fill()
  }

  // Far jagged mountain & pine silhouette ridge (0.2x)
  ctx.fillStyle = '#3b1510'
  ctx.beginPath()
  ctx.moveTo(0, horizonY)
  for (let i = -1; i < 30; i++) {
    const px = i * 40 - ((cameraX * 0.2) % 40)
    const ph = 42 + hash(i * 11.7) * 66
    ctx.lineTo(px + 12, horizonY - ph)
    ctx.lineTo(px + 25, horizonY - ph * 0.5)
    ctx.lineTo(px + 40, horizonY)
  }
  ctx.closePath()
  ctx.fill()

  // Midground Varied Barbarian Camp: Chieftain Tents, Timber Watchtowers, Bone Totems & Campfires (0.48x)
  const span = 290
  for (let i = -1; i < 6; i++) {
    const bx = i * span - ((cameraX * 0.48) % span)
    const variant = Math.abs(Math.floor((cameraX * 0.48) / span) + i) % 3

    // Spiked irregular timber palisade behind structures
    ctx.strokeStyle = SOFT_INK
    ctx.lineWidth = 2.2
    for (let p = 0; p < 8; p++) {
      const ph = 34 + hash(i * 19 + p * 5) * 26
      ctx.fillStyle = p % 2 === 0 ? '#5b3921' : '#4a2d18'
      ctx.beginPath()
      ctx.moveTo(bx + p * 22, horizonY + 2)
      ctx.lineTo(bx + p * 22 + 2, horizonY - ph + 8)
      ctx.lineTo(bx + p * 22 + 9, horizonY - ph)
      ctx.lineTo(bx + p * 22 + 16, horizonY - ph + 8)
      ctx.lineTo(bx + p * 22 + 18, horizonY + 2)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
    }

    if (variant === 1) {
      // Wooden Raider Watchtower with Blazing Brazier!
      ctx.strokeStyle = INK
      ctx.lineWidth = 2.8
      ctx.fillStyle = '#5c3a21'
      ctx.fillRect(bx + 115, horizonY - 122, 12, 124)
      ctx.strokeRect(bx + 115, horizonY - 122, 12, 124)
      ctx.fillRect(bx + 185, horizonY - 122, 12, 124)
      ctx.strokeRect(bx + 185, horizonY - 122, 12, 124)
      // Cross braces
      ctx.beginPath()
      ctx.moveTo(bx + 124, horizonY - 20)
      ctx.lineTo(bx + 186, horizonY - 82)
      ctx.moveTo(bx + 186, horizonY - 20)
      ctx.lineTo(bx + 124, horizonY - 82)
      ctx.stroke()
      // Watchtower platform & tattered war banner
      ctx.fillStyle = '#784621'
      ctx.fillRect(bx + 102, horizonY - 134, 108, 22)
      ctx.strokeRect(bx + 102, horizonY - 134, 108, 22)
      ctx.fillStyle = '#b91c1c'
      ctx.beginPath()
      ctx.moveTo(bx + 140, horizonY - 112)
      ctx.lineTo(bx + 172, horizonY - 112)
      ctx.lineTo(bx + 168 + Math.sin(t * 5 + i) * 4, horizonY - 56)
      ctx.lineTo(bx + 154, horizonY - 68)
      ctx.lineTo(bx + 142 + Math.sin(t * 5 + i) * 3, horizonY - 54)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      drawHandInkedFlame(ctx, bx + 156, horizonY - 134, 0.9, t, i * 2.7)
    } else {
      // Asymmetrical Horned Hide Tent (Tall Chieftain Pavilion vs Squat Raider Lean-To!)
      const tall = variant === 0
      const tw = tall ? 148 : 114
      const th = tall ? 124 : 88
      const lean = tall ? -6 : 8
      const tx = bx + 92

      // Rising campfire smoke curl from tent apex
      ctx.fillStyle = 'rgba(42, 24, 18, 0.25)'
      ctx.beginPath()
      ctx.ellipse(tx + tw * 0.5 + Math.sin(t * 2 + i) * 8, horizonY - th - 26, 22, 12, 0, 0, Math.PI * 2)
      ctx.fill()

      ctx.strokeStyle = INK
      ctx.lineWidth = 3
      ctx.fillStyle = tall ? '#7c3a1a' : '#8a5216'
      ctx.beginPath()
      ctx.moveTo(tx, horizonY + 2)
      ctx.quadraticCurveTo(tx + tw * 0.3, horizonY - th * 0.55, tx + tw * 0.5 + lean, horizonY - th)
      ctx.quadraticCurveTo(tx + tw * 0.72, horizonY - th * 0.55, tx + tw, horizonY + 2)
      ctx.closePath()
      ctx.fill()
      // Darker cel-shaded right half of tent hide
      ctx.fillStyle = 'rgba(28, 12, 6, 0.24)'
      ctx.beginPath()
      ctx.moveTo(tx + tw * 0.5 + lean, horizonY - th)
      ctx.quadraticCurveTo(tx + tw * 0.72, horizonY - th * 0.55, tx + tw, horizonY + 2)
      ctx.lineTo(tx + tw * 0.56, horizonY + 2)
      ctx.closePath()
      ctx.fill()
      // Re-stroke tent outline
      ctx.beginPath()
      ctx.moveTo(tx, horizonY + 2)
      ctx.quadraticCurveTo(tx + tw * 0.3, horizonY - th * 0.55, tx + tw * 0.5 + lean, horizonY - th)
      ctx.quadraticCurveTo(tx + tw * 0.72, horizonY - th * 0.55, tx + tw, horizonY + 2)
      ctx.closePath()
      ctx.stroke()

      // Stitched hide patch + crimson war stripe
      ctx.fillStyle = '#991b1b'
      ctx.beginPath()
      ctx.moveTo(tx + tw * 0.14, horizonY - 26)
      ctx.lineTo(tx + tw * 0.86, horizonY - 26)
      ctx.lineTo(tx + tw * 0.9, horizonY - 14)
      ctx.lineTo(tx + tw * 0.1, horizonY - 14)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()

      // Dark tent entrance flap
      ctx.fillStyle = '#1f0e08'
      ctx.beginPath()
      ctx.moveTo(tx + tw * 0.36, horizonY + 2)
      ctx.lineTo(tx + tw * 0.5 + lean * 0.4, horizonY - th * 0.44)
      ctx.lineTo(tx + tw * 0.64, horizonY + 2)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()

      // Giant Curved Bone Horns crowning the tent apex
      const ax = tx + tw * 0.5 + lean
      const ay = horizonY - th + 10
      ctx.fillStyle = '#fef3c7'
      ctx.beginPath()
      ctx.moveTo(ax - 6, ay)
      ctx.quadraticCurveTo(ax - 32, ay - 14, ax - 24, ay - 34)
      ctx.quadraticCurveTo(ax - 14, ay - 14, ax + 1, ay - 6)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      ctx.beginPath()
      ctx.moveTo(ax + 6, ay)
      ctx.quadraticCurveTo(ax + 32, ay - 14, ax + 24, ay - 34)
      ctx.quadraticCurveTo(ax + 14, ay - 14, ax - 1, ay - 6)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
    }

    // Flickering Campfire & Bubbling Iron Stew Cauldron beside each bay
    const fx = bx + 48
    drawHandInkedFlame(ctx, fx, horizonY + 2, 0.72, t, i * 3.3)
    ctx.fillStyle = '#334155'
    ctx.strokeStyle = INK
    ctx.lineWidth = 2.6
    ctx.beginPath()
    ctx.arc(fx, horizonY - 12, 13, 0, Math.PI)
    ctx.closePath()
    ctx.fill()
    ctx.stroke()
  }

  // Rising glowing embers floating across the camp sky
  ctx.fillStyle = '#fde047'
  for (let i = 0; i < 20; i++) {
    const ex = (((i * 73 + t * 28 - cameraX * 0.3) % VIEW_WIDTH) + VIEW_WIDTH) % VIEW_WIDTH
    const ey = horizonY - ((t * 34 + i * 47) % (horizonY - 18))
    ctx.beginPath()
    ctx.arc(ex, ey, 1.8 + (i % 2), 0, Math.PI * 2)
    ctx.fill()
  }

  // Trampled war-camp soil with wagon tracks, scattered rocks & tufts
  const gGrad = ctx.createLinearGradient(0, horizonY, 0, VIEW_HEIGHT)
  gGrad.addColorStop(0, '#8d6944')
  gGrad.addColorStop(1, '#5e4126')
  ctx.fillStyle = gGrad
  ctx.fillRect(0, horizonY, VIEW_WIDTH, VIEW_HEIGHT - horizonY)

  // Parallel dusty wagon wheel ruts
  ctx.strokeStyle = 'rgba(42, 24, 12, 0.25)'
  ctx.lineWidth = 9
  ctx.beginPath()
  ctx.moveTo(0, horizonY + 86)
  ctx.lineTo(VIEW_WIDTH, horizonY + 86)
  ctx.moveTo(0, horizonY + 142)
  ctx.lineTo(VIEW_WIDTH, horizonY + 142)
  ctx.stroke()

  for (let i = -1; i < 10; i++) {
    const rx = i * 150 - (cameraX % 150)
    const ry = horizonY + 34 + hash(i * 8.1) * 180
    ctx.fillStyle = '#6b533b'
    ctx.strokeStyle = SOFT_INK
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.ellipse(rx, ry, 10 + hash(i) * 8, 5, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
  }

  ctx.strokeStyle = SOFT_INK
  ctx.lineWidth = 2.8
  ctx.beginPath()
  ctx.moveTo(0, horizonY)
  ctx.lineTo(VIEW_WIDTH, horizonY)
  ctx.stroke()
}

/* ============================================================================
 * CH 3: THIEVES' FOREST & TROLL MARSH
 * ZERO Venn-diagram circles! Deep storybook woodland with volumetric sunbeams,
 * varied gnarled twisting ancient oak trunks, scalloped cel-shaded canopies,
 * hanging vines, blinking thief tree hollows, spotted toadstools & marsh pools!
 * ========================================================================== */
function drawThievesForestStage(
  ctx: CanvasRenderingContext2D,
  cameraX: number,
  horizonY: number,
  t: number,
): void {
  const sky = ctx.createLinearGradient(0, 0, 0, horizonY)
  sky.addColorStop(0, '#072222')
  sky.addColorStop(0.5, '#0e4933')
  sky.addColorStop(1, '#1d6f4c')
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, VIEW_WIDTH, horizonY + 10)

  // Distant atmospheric misty forest canopy layer (0.16x — soft, no black outline!)
  ctx.fillStyle = '#0a3326'
  for (let i = -1; i < 11; i++) {
    const tx = i * 125 - ((cameraX * 0.16) % 125)
    const w = 20 + hash(i * 4.1) * 24
    ctx.fillRect(tx + 36, 18, w, horizonY - 18)
    ctx.beginPath()
    ctx.ellipse(tx + 46, 38 + hash(i * 7.2) * 32, 68, 44, 0, 0, Math.PI * 2)
    ctx.fill()
  }

  // Diagonal dappled woodland sunbeams / moonbeams filtering down through branches!
  ctx.fillStyle = 'rgba(167, 243, 208, 0.11)'
  for (let i = 0; i < 5; i++) {
    const bx = i * 255 - ((cameraX * 0.22) % 255)
    ctx.beginPath()
    ctx.moveTo(bx + 50, 0)
    ctx.lineTo(bx + 135, 0)
    ctx.lineTo(bx + 18, horizonY + 34)
    ctx.lineTo(bx - 62, horizonY + 34)
    ctx.closePath()
    ctx.fill()
  }

  // Hanging looping forest vines spanning between mid-ground boughs (0.38x)
  ctx.strokeStyle = '#14532d'
  ctx.lineWidth = 3.5
  for (let i = -1; i < 7; i++) {
    const vx = i * 220 - ((cameraX * 0.38) % 220)
    const sway = Math.sin(t * 1.8 + i) * 7
    ctx.beginPath()
    ctx.moveTo(vx, 0)
    ctx.quadraticCurveTo(vx + 110 + sway, 108 + hash(i * 3.1) * 44, vx + 220, 0)
    ctx.stroke()
  }

  // Midground Gnarled Asymmetrical Ancient Trees with Flared Mossy Roots & Scalloped Canopies (0.5x)
  const treeStep = 215
  for (let i = -1; i < 7; i++) {
    const worldIdx = Math.floor((cameraX * 0.5) / treeStep) + i
    const tx = i * treeStep - ((cameraX * 0.5) % treeStep)
    const trunkW = 30 + hash(worldIdx * 11.3) * 28
    const canopyY = 42 + hash(worldIdx * 5.7) * 52
    const lean = (hash(worldIdx * 3.9) - 0.5) * 26
    const cx = tx + 64 + lean

    // Flared gnarled twisting oak trunk with bark cel-shadow
    ctx.fillStyle = '#4e3423'
    ctx.strokeStyle = INK
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.moveTo(tx + 24, horizonY + 4)
    ctx.quadraticCurveTo(tx + 46, horizonY - 40, cx - trunkW * 0.5, canopyY)
    ctx.lineTo(cx + trunkW * 0.5, canopyY)
    ctx.quadraticCurveTo(tx + 78, horizonY - 40, tx + 106, horizonY + 4)
    ctx.closePath()
    ctx.fill()

    // Warm sunlit bark edge + dark bark shadow + vertical grain grooves
    ctx.fillStyle = '#382417'
    ctx.beginPath()
    ctx.moveTo(cx + trunkW * 0.1, canopyY)
    ctx.lineTo(cx + trunkW * 0.5, canopyY)
    ctx.quadraticCurveTo(tx + 78, horizonY - 40, tx + 106, horizonY + 4)
    ctx.lineTo(tx + 76, horizonY + 4)
    ctx.closePath()
    ctx.fill()

    ctx.beginPath()
    ctx.moveTo(tx + 24, horizonY + 4)
    ctx.quadraticCurveTo(tx + 46, horizonY - 40, cx - trunkW * 0.5, canopyY)
    ctx.lineTo(cx + trunkW * 0.5, canopyY)
    ctx.quadraticCurveTo(tx + 78, horizonY - 40, tx + 106, horizonY + 4)
    ctx.closePath()
    ctx.stroke()

    // Bark wood lines
    ctx.strokeStyle = '#2b1b11'
    ctx.lineWidth = 1.8
    ctx.beginPath()
    ctx.moveTo(tx + 54, horizonY - 12)
    ctx.quadraticCurveTo(tx + 58, horizonY - 58, cx - 4, canopyY + 26)
    ctx.moveTo(tx + 72, horizonY - 6)
    ctx.quadraticCurveTo(tx + 70, horizonY - 44, cx + 6, canopyY + 42)
    ctx.stroke()

    // Comedic glowing yellow Thief eyes blinking inside OCCASIONAL hollowed tree knots!
    if (Math.abs(worldIdx) % 3 === 1) {
      const hx = (tx + 64 + cx) * 0.5
      const hy = horizonY - 66
      const blink = Math.sin(t * 2.1 + worldIdx) > -0.91
      ctx.fillStyle = '#090d16'
      ctx.strokeStyle = INK
      ctx.lineWidth = 2.4
      ctx.beginPath()
      ctx.ellipse(hx, hy, 11, 14, 0.1, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
      if (blink) {
        ctx.fillStyle = '#fde047'
        ctx.fillRect(hx - 6, hy - 2, 4.5, 3)
        ctx.fillRect(hx + 2, hy - 2, 4.5, 3)
      }
    }

    // Lush Single-Silhouette Scalloped Leafy Canopy (ZERO Venn-diagram overlaps!)
    drawScallopedCanopy(
      ctx,
      cx,
      canopyY - 12,
      64 + hash(worldIdx * 9.2) * 26,
      46 + hash(worldIdx * 2.4) * 18,
      worldIdx * 17.3,
      '#166534',
      '#0f3f22',
      '#228b45',
      INK,
      3,
    )

    // Spotted Hand-Drawn Forest Toadstools & Mossy Roots at trunk base
    const mx = tx + 114
    ctx.fillStyle = '#fef3c7'
    ctx.strokeStyle = INK
    ctx.lineWidth = 2.2
    ctx.fillRect(mx - 4, horizonY - 16, 8, 17)
    ctx.strokeRect(mx - 4, horizonY - 16, 8, 17)
    ctx.fillStyle = Math.abs(worldIdx) % 2 === 0 ? '#dc2626' : '#84cc16'
    ctx.beginPath()
    ctx.ellipse(mx, horizonY - 16, 16, 10, 0, Math.PI, Math.PI * 2)
    ctx.closePath()
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = '#fefce8'
    ctx.beginPath()
    ctx.arc(mx - 6, horizonY - 20, 2.3, 0, Math.PI * 2)
    ctx.arc(mx + 4, horizonY - 22, 2.6, 0, Math.PI * 2)
    ctx.arc(mx + 9, horizonY - 18, 1.8, 0, Math.PI * 2)
    ctx.fill()
  }

  // Drifting translucent marsh fog ribbon along the tree roots
  const fogGrad = ctx.createLinearGradient(0, horizonY - 34, 0, horizonY + 24)
  fogGrad.addColorStop(0, 'rgba(167, 243, 208, 0)')
  fogGrad.addColorStop(0.5, 'rgba(167, 243, 208, 0.24)')
  fogGrad.addColorStop(1, 'rgba(167, 243, 208, 0)')
  ctx.fillStyle = fogGrad
  ctx.fillRect(0, horizonY - 34, VIEW_WIDTH, 58)

  // Rich Mossy Forest Floor with Dirt Winding Trail, Ferns & Shimmering Marsh Puddles
  const gGrad = ctx.createLinearGradient(0, horizonY, 0, VIEW_HEIGHT)
  gGrad.addColorStop(0, '#3e6d36')
  gGrad.addColorStop(0.5, '#335c2c')
  gGrad.addColorStop(1, '#23421e')
  ctx.fillStyle = gGrad
  ctx.fillRect(0, horizonY, VIEW_WIDTH, VIEW_HEIGHT - horizonY)

  // Soft mossy dirt path down the center lane
  ctx.fillStyle = 'rgba(116, 94, 58, 0.34)'
  ctx.fillRect(0, horizonY + 62, VIEW_WIDTH, 96)

  for (let i = 0; i < 6; i++) {
    const px =
      (((i * 230 - cameraX) % (VIEW_WIDTH + 230)) + VIEW_WIDTH + 230) % (VIEW_WIDTH + 230) - 80
    const py = horizonY + 42 + (i % 3) * 62
    // Marsh puddle with bright water highlight crescent
    ctx.fillStyle = 'rgba(45, 165, 195, 0.35)'
    ctx.strokeStyle = 'rgba(14, 42, 34, 0.5)'
    ctx.lineWidth = 2.2
    ctx.beginPath()
    ctx.ellipse(px, py, 44, 13, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
    ctx.strokeStyle = 'rgba(207, 250, 254, 0.45)'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.ellipse(px - 6, py - 2, 26, 6, 0, 3.4, 5.8)
    ctx.stroke()
  }

  ctx.strokeStyle = INK
  ctx.lineWidth = 3
  ctx.beginPath()
  ctx.moveTo(0, horizonY)
  ctx.lineTo(VIEW_WIDTH, horizonY)
  ctx.stroke()
}

/* ============================================================================
 * CH 4: RAPIDS & CATFISH RIVER
 * ZERO bare gray trapezoids! Terraced terracotta/slate canyon bluffs crowned
 * with lush clifftop bushes, curving multi-stream waterfalls crashing into
 * frothy white splash clouds, V-wake river rocks & richly grained cedar raft!
 * ========================================================================== */
function drawCatfishRapidsStage(
  ctx: CanvasRenderingContext2D,
  cameraX: number,
  horizonY: number,
  t: number,
): void {
  const sky = ctx.createLinearGradient(0, 0, 0, horizonY)
  sky.addColorStop(0, '#0369a1')
  sky.addColorStop(0.55, '#38bdf8')
  sky.addColorStop(1, '#bae6fd')
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, VIEW_WIDTH, horizonY + 12)

  // Soft cartoon clouds drifting over the canyon
  for (let i = 0; i < 5; i++) {
    const cx = (((i * 250 - t * 24) % (VIEW_WIDTH + 220)) + VIEW_WIDTH + 220) % (VIEW_WIDTH + 220) - 110
    const cy = 42 + (i % 3) * 26
    ctx.fillStyle = 'rgba(255, 255, 255, 0.85)'
    ctx.beginPath()
    ctx.ellipse(cx, cy, 48, 22, 0, 0, Math.PI * 2)
    ctx.ellipse(cx + 30, cy + 5, 34, 17, 0, 0, Math.PI * 2)
    ctx.ellipse(cx - 28, cy + 6, 30, 15, 0, 0, Math.PI * 2)
    ctx.fill()
  }

  // Far misty canyon silhouettes (0.14x — un-stroked for crisp atmospheric depth)
  ctx.fillStyle = '#476b85'
  ctx.beginPath()
  ctx.moveTo(0, horizonY)
  for (let i = -1; i < 8; i++) {
    const mx = (((i * 200 - t * 22 - cameraX * 0.1) % 1600) + 1600) % 1600 - 200
    const mh = 115 + hash(i * 6.7) * 58
    ctx.lineTo(mx + 35, horizonY - mh)
    ctx.lineTo(mx + 145, horizonY - mh * 0.86)
    ctx.lineTo(mx + 200, horizonY)
  }
  ctx.lineTo(VIEW_WIDTH, horizonY)
  ctx.closePath()
  ctx.fill()

  // Midground Layered Jagged Canyon Bluffs + Clifftop Foliage + Roaring Waterfalls with Splash Clouds!
  const cliffSpan = 260
  for (let i = -1; i < 6; i++) {
    const rawShift = t * 72 + cameraX * 0.25
    const idx = Math.floor(rawShift / cliffSpan) + i
    const cx = i * cliffSpan - (rawShift % cliffSpan)
    const ch = 104 + hash(idx * 8.1) * 52

    // Craggy multi-facet cliff rock body
    ctx.fillStyle = Math.abs(idx) % 2 === 0 ? '#78716c' : '#64748b'
    ctx.strokeStyle = INK
    ctx.lineWidth = 2.8
    ctx.beginPath()
    ctx.moveTo(cx - 10, horizonY + 2)
    ctx.lineTo(cx + 18, horizonY - ch * 0.65)
    ctx.lineTo(cx + 42, horizonY - ch)
    ctx.lineTo(cx + 128, horizonY - ch + 8)
    ctx.lineTo(cx + 196, horizonY - ch * 0.85)
    ctx.lineTo(cx + 245, horizonY + 2)
    ctx.closePath()
    ctx.fill()

    // Faceted rock shadow plane + rocky crack ledges
    ctx.fillStyle = 'rgba(15, 23, 42, 0.28)'
    ctx.beginPath()
    ctx.moveTo(cx + 140, horizonY - ch + 6)
    ctx.lineTo(cx + 196, horizonY - ch * 0.85)
    ctx.lineTo(cx + 245, horizonY + 2)
    ctx.lineTo(cx + 158, horizonY + 2)
    ctx.closePath()
    ctx.fill()
    ctx.stroke()

    // Lush emerald bushes crowning the cliff rim
    drawScallopedCanopy(
      ctx,
      cx + 68,
      horizonY - ch - 4,
      36,
      16,
      idx * 4.3,
      '#15803d',
      '#14532d',
      '#22c55e',
      INK,
      2.4,
    )
    drawScallopedCanopy(
      ctx,
      cx + 174,
      horizonY - ch * 0.88,
      32,
      14,
      idx * 9.7,
      '#166534',
      '#14532d',
      '#4ade80',
      INK,
      2.4,
    )

    // Cascading Waterfall with animated stream streaks + billowing splash foam cloud at base!
    if (Math.abs(idx) % 2 === 0) {
      const wx = cx + 96
      const wy = horizonY - ch + 4
      const ww = 42
      const wfGrad = ctx.createLinearGradient(0, wy, 0, horizonY)
      wfGrad.addColorStop(0, '#bae6fd')
      wfGrad.addColorStop(0.45, '#e0f2fe')
      wfGrad.addColorStop(1, '#ffffff')
      ctx.fillStyle = wfGrad
      ctx.strokeStyle = '#0369a1'
      ctx.lineWidth = 2.4
      ctx.beginPath()
      ctx.moveTo(wx, wy)
      ctx.quadraticCurveTo(wx - 6, wy + (horizonY - wy) * 0.5, wx - 10, horizonY)
      ctx.lineTo(wx + ww + 8, horizonY)
      ctx.quadraticCurveTo(wx + ww + 4, wy + (horizonY - wy) * 0.5, wx + ww, wy)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()

      // Scrolling white foam vertical streaks inside the waterfall
      ctx.strokeStyle = '#ffffff'
      ctx.lineWidth = 3
      for (let s = 0; s < 3; s++) {
        const sy = wy + ((t * 140 + s * 38) % Math.max(20, horizonY - wy - 16))
        ctx.beginPath()
        ctx.moveTo(wx + 9 + s * 11, sy)
        ctx.lineTo(wx + 8 + s * 11, Math.min(horizonY, sy + 20))
        ctx.stroke()
      }

      // Billowing frothy white splash cloud where waterfall hits the river!
      drawFoamCloud(ctx, wx + ww * 0.5, horizonY - 2, 38, 16, idx * 5.5, t)
    }
  }

  // Rushing turquoise whitewater river surface
  const water = ctx.createLinearGradient(0, horizonY, 0, VIEW_HEIGHT)
  water.addColorStop(0, '#0284c7')
  water.addColorStop(0.45, '#0ea5e9')
  water.addColorStop(1, '#0369a1')
  ctx.fillStyle = water
  ctx.fillRect(0, horizonY, VIEW_WIDTH, VIEW_HEIGHT - horizonY)

  // Racing river wave ribbons & whitewater foam crests
  ctx.strokeStyle = 'rgba(224, 242, 254, 0.8)'
  ctx.lineWidth = 3.2
  for (let i = 0; i < 24; i++) {
    const fx = (((i * 85 - t * 340) % (VIEW_WIDTH + 140)) + VIEW_WIDTH + 140) % (VIEW_WIDTH + 140) - 70
    const fy = horizonY + 12 + ((i * 29) % (VIEW_HEIGHT - horizonY - 20))
    ctx.beginPath()
    ctx.moveTo(fx, fy)
    ctx.quadraticCurveTo(fx + 26, fy - 5, fx + 54, fy)
    ctx.stroke()
  }

  // Handcrafted Lashed Cedar Log Raft with bark grain, water reflection & frothy prow spray!
  const bob = Math.sin(t * 4.5) * 4
  const raftX = 34
  const raftW = VIEW_WIDTH - 68

  // Deep water shadow under raft
  ctx.fillStyle = 'rgba(7, 45, 78, 0.45)'
  ctx.beginPath()
  ctx.roundRect(raftX + 4, horizonY + 34 + bob, raftW + 4, 224, 18)
  ctx.fill()

  ctx.strokeStyle = INK
  ctx.lineWidth = 3
  for (let r = 0; r < 6; r++) {
    const ly = horizonY + 24 + r * 36 + bob
    ctx.fillStyle = r % 2 === 0 ? '#92400e' : '#7c3a14'
    ctx.beginPath()
    ctx.roundRect(raftX, ly, raftW, 34, 14)
    ctx.fill()
    // Top specular cedar highlight & bottom rounded log shade
    ctx.fillStyle = 'rgba(254, 215, 170, 0.16)'
    ctx.fillRect(raftX + 16, ly + 4, raftW - 44, 7)
    ctx.fillStyle = 'rgba(28, 12, 4, 0.25)'
    ctx.fillRect(raftX + 10, ly + 24, raftW - 30, 8)
    ctx.stroke()

    // Bark grain knots
    ctx.strokeStyle = 'rgba(42, 18, 6, 0.42)'
    ctx.lineWidth = 1.6
    ctx.beginPath()
    ctx.moveTo(raftX + 160 + r * 42, ly + 15)
    ctx.quadraticCurveTo(raftX + 260 + r * 42, ly + 11, raftX + 360 + r * 42, ly + 16)
    ctx.stroke()
    ctx.strokeStyle = INK
    ctx.lineWidth = 3

    // Spiral cedar log end-cap on the right prow
    ctx.fillStyle = '#d97706'
    ctx.beginPath()
    ctx.ellipse(raftX + raftW - 10, ly + 17, 10, 15, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
    ctx.strokeStyle = '#78350f'
    ctx.lineWidth = 1.6
    ctx.beginPath()
    ctx.arc(raftX + raftW - 10, ly + 17, 5, 0, Math.PI * 1.6)
    ctx.stroke()
    ctx.strokeStyle = INK
    ctx.lineWidth = 3
  }

  // Thick braided hemp rope lashings binding all 6 cedar logs
  for (const rx of [126, VIEW_WIDTH - 148]) {
    ctx.fillStyle = '#fde68a'
    ctx.fillRect(rx, horizonY + 24 + bob, 16, 214)
    ctx.strokeRect(rx, horizonY + 24 + bob, 16, 214)
    ctx.strokeStyle = '#92400e'
    ctx.lineWidth = 1.8
    for (let k = 0; k < 14; k++) {
      ctx.beginPath()
      ctx.moveTo(rx, horizonY + 34 + k * 15 + bob)
      ctx.lineTo(rx + 16, horizonY + 42 + k * 15 + bob)
      ctx.stroke()
    }
    ctx.strokeStyle = INK
    ctx.lineWidth = 3
  }

  // Frothy bow spray splash clouds breaking against the raft prow!
  for (let i = 0; i < 4; i++) {
    drawFoamCloud(
      ctx,
      raftX + raftW + 10,
      horizonY + 52 + i * 54 + Math.sin(t * 10 + i) * 5,
      18,
      14,
      i * 11.2,
      t,
    )
  }
}

/* ============================================================================
 * CH 5: CYCLOPS' FORTRESS & LAVA KEEP
 * ZERO floating unattached gears or straight zigzag lines!
 * Jagged erupting volcano clear of the HUD, interlocking Gothic basalt arches
 * with axle-mounted industrial gears & chains, carved gargoyle magma spouts
 * pouring into bubbling lava pools, and cracked basalt cobblestone floor!
 * ========================================================================== */
function drawLavaKeepStage(
  ctx: CanvasRenderingContext2D,
  cameraX: number,
  horizonY: number,
  t: number,
): void {
  const sky = ctx.createLinearGradient(0, 0, 0, horizonY)
  sky.addColorStop(0, '#1f0608')
  sky.addColorStop(0.5, '#7f1d1d')
  sky.addColorStop(1, '#ea580c')
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, VIEW_WIDTH, horizonY + 10)

  // Glowing volcanic haze & distant jagged erupting caldera (positioned clearly below top HUD!)
  const vx = 580 - cameraX * 0.12
  const glow = ctx.createRadialGradient(vx, 108, 12, vx, 108, 220)
  glow.addColorStop(0, 'rgba(253, 224, 71, 0.55)')
  glow.addColorStop(0.45, 'rgba(249, 115, 22, 0.28)')
  glow.addColorStop(1, 'rgba(234, 88, 12, 0)')
  ctx.fillStyle = glow
  ctx.fillRect(vx - 240, 0, 480, horizonY)

  // Billowing dark volcanic ash clouds drifting from caldera
  ctx.fillStyle = 'rgba(42, 16, 16, 0.52)'
  for (let c = 0; c < 4; c++) {
    const px = vx + c * 44 + Math.sin(t * 1.6 + c) * 8
    const py = 82 - c * 14
    ctx.beginPath()
    ctx.ellipse(px, py, 44 + c * 10, 22 + c * 4, -0.15, 0, Math.PI * 2)
    ctx.fill()
  }

  // Jagged asymmetrical volcano silhouette + glowing lava vein streams
  ctx.fillStyle = '#2b1111'
  ctx.strokeStyle = '#180808'
  ctx.lineWidth = 3
  ctx.beginPath()
  ctx.moveTo(vx - 210, horizonY)
  ctx.lineTo(vx - 118, horizonY - 82)
  ctx.lineTo(vx - 44, 102)
  ctx.lineTo(vx - 12, 110)
  ctx.lineTo(vx + 22, 106)
  ctx.lineTo(vx + 46, 100)
  ctx.lineTo(vx + 128, horizonY - 74)
  ctx.lineTo(vx + 220, horizonY)
  ctx.closePath()
  ctx.fill()
  ctx.stroke()

  // Glowing trickling lava veins down the volcano face
  ctx.strokeStyle = '#fb923c'
  ctx.lineWidth = 4
  ctx.beginPath()
  ctx.moveTo(vx - 8, 108)
  ctx.quadraticCurveTo(vx - 34, 152, vx - 24, horizonY - 40)
  ctx.moveTo(vx + 16, 107)
  ctx.quadraticCurveTo(vx + 42, 158, vx + 68, horizonY - 22)
  ctx.stroke()

  // Midground Interlocking Obsidian Fortress Arches, Axle-Mounted Gears & Gargoyle Magma Falls (0.45x)
  const baySpan = 240
  for (let i = -1; i < 6; i++) {
    const ax = i * baySpan - ((cameraX * 0.45) % baySpan)

    // Recessed dark volcanic forge alcove wall
    ctx.fillStyle = '#1f1515'
    ctx.fillRect(ax + 54, horizonY - 148, baySpan - 54, 148)

    // Heavy iron vertical support beams & horizontal axle anchoring the gear!
    ctx.fillStyle = '#3f3f46'
    ctx.strokeStyle = INK
    ctx.lineWidth = 2.6
    ctx.fillRect(ax + 152, horizonY - 146, 12, 146)
    ctx.strokeRect(ax + 152, horizonY - 146, 12, 146)
    ctx.fillRect(ax + 54, horizonY - 94, baySpan - 54, 10)
    ctx.strokeRect(ax + 54, horizonY - 94, baySpan - 54, 10)

    // Axle-Mounted Spinning Industrial Iron Gear (properly seated on its central hub!)
    ctx.save()
    ctx.translate(ax + 158, horizonY - 89)
    ctx.rotate(t * (i % 2 === 0 ? 0.75 : -0.75))
    ctx.fillStyle = '#475569'
    ctx.strokeStyle = INK
    ctx.lineWidth = 2.6
    for (let g = 0; g < 8; g++) {
      const a = (g / 8) * Math.PI * 2
      ctx.save()
      ctx.rotate(a)
      ctx.fillRect(28, -5, 11, 10)
      ctx.strokeRect(28, -5, 11, 10)
      ctx.restore()
    }
    ctx.beginPath()
    ctx.arc(0, 0, 31, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
    // Inner cutouts & riveted central axle bolt
    ctx.fillStyle = '#1f1515'
    for (let s = 0; s < 4; s++) {
      const a = (s / 4) * Math.PI * 2
      ctx.beginPath()
      ctx.arc(Math.cos(a) * 16, Math.sin(a) * 16, 6, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
    }
    ctx.fillStyle = '#94a3b8'
    ctx.beginPath()
    ctx.arc(0, 0, 8, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
    ctx.restore()

    // Organic Wavy Molten Magma Waterfall pouring from a carved stone spout into a bubbling pool!
    const lx = ax + 88
    const wave = Math.sin(t * 7 + i * 2) * 3
    ctx.fillStyle = '#ea580c'
    ctx.beginPath()
    ctx.moveTo(lx - 15, horizonY - 120)
    ctx.quadraticCurveTo(lx - 18 + wave, horizonY - 60, lx - 17, horizonY)
    ctx.lineTo(lx + 17, horizonY)
    ctx.quadraticCurveTo(lx + 18 - wave, horizonY - 60, lx + 15, horizonY - 120)
    ctx.closePath()
    ctx.fill()
    ctx.fillStyle = '#fde047'
    ctx.beginPath()
    ctx.moveTo(lx - 6, horizonY - 120)
    ctx.quadraticCurveTo(lx - 4 + wave, horizonY - 60, lx - 7, horizonY)
    ctx.lineTo(lx + 7, horizonY)
    ctx.quadraticCurveTo(lx + 4 - wave, horizonY - 60, lx + 6, horizonY - 120)
    ctx.closePath()
    ctx.fill()
    // Bubbling molten splash glow at base
    ctx.fillStyle = '#facc15'
    ctx.beginPath()
    ctx.ellipse(lx, horizonY - 2, 26 + Math.sin(t * 10 + i) * 4, 8, 0, Math.PI, Math.PI * 2)
    ctx.fill()
    // Carved iron gargoyle spout
    ctx.fillStyle = '#334155'
    ctx.strokeStyle = INK
    ctx.lineWidth = 2.6
    ctx.beginPath()
    ctx.roundRect(lx - 20, horizonY - 134, 40, 18, 4)
    ctx.fill()
    ctx.stroke()

    // Heavy Stone Battlement Arch & Beveled Obsidian Pillars framing each bay!
    ctx.fillStyle = '#292524'
    ctx.strokeStyle = INK
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.moveTo(ax, horizonY)
    ctx.lineTo(ax, horizonY - 156)
    ctx.lineTo(ax + baySpan, horizonY - 156)
    ctx.lineTo(ax + baySpan, horizonY)
    ctx.lineTo(ax + baySpan - 32, horizonY)
    ctx.lineTo(ax + baySpan - 32, horizonY - 104)
    ctx.quadraticCurveTo(ax + baySpan * 0.5, horizonY - 154, ax + 56, horizonY - 104)
    ctx.lineTo(ax + 56, horizonY)
    ctx.closePath()
    ctx.fill()
    ctx.stroke()

    // Top castle merlons & glowing iron torch sconce on pillar
    ctx.fillRect(ax + 8, horizonY - 172, 26, 18)
    ctx.strokeRect(ax + 8, horizonY - 172, 26, 18)
    drawHandInkedFlame(ctx, ax + 28, horizonY - 76, 0.7, t, i * 5.2)
  }

  // Cracked Volcanic Basalt Cobblestone Floor with Organic Glowing Magma Crevices!
  const gGrad = ctx.createLinearGradient(0, horizonY, 0, VIEW_HEIGHT)
  gGrad.addColorStop(0, '#3f3a36')
  gGrad.addColorStop(1, '#1c1917')
  ctx.fillStyle = gGrad
  ctx.fillRect(0, horizonY, VIEW_WIDTH, VIEW_HEIGHT - horizonY)

  // Glowing molten magma under-cracks + beveled irregular volcanic flagstones!
  const pulse = 0.55 + Math.sin(t * 4.5) * 0.25
  for (let row = 0; row < 4; row++) {
    const sy = horizonY + 6 + row * 68
    const shift = (row % 2) * 74
    for (let c = -1; c < 9; c++) {
      const idx = Math.floor(cameraX / 150) + c + row * 13
      const sx = c * 150 - (cameraX % 150) + shift
      const sw = 138
      const sh = 58
      // Molten lava peek glow under occasional cracks
      if (hash(idx * 7.3) > 0.55) {
        ctx.strokeStyle = `rgba(251, 146, 60, ${pulse})`
        ctx.lineWidth = 4.5
        ctx.beginPath()
        ctx.moveTo(sx + sw, sy + 4)
        ctx.lineTo(sx + sw + 6, sy + sh - 4)
        ctx.stroke()
      }
      ctx.fillStyle = hash(idx * 3.1) > 0.5 ? '#3b3532' : '#312c2a'
      ctx.strokeStyle = '#181414'
      ctx.lineWidth = 2.6
      ctx.beginPath()
      ctx.roundRect(sx + 4, sy + 3, sw - 6, sh - 6, 8)
      ctx.fill()
      ctx.stroke()
    }
  }

  ctx.strokeStyle = INK
  ctx.lineWidth = 3.2
  ctx.beginPath()
  ctx.moveTo(0, horizonY)
  ctx.lineTo(VIEW_WIDTH, horizonY)
  ctx.stroke()
}

/* ============================================================================
 * CH 6: FROSTBITE GLACIER & INDUSTRIAL CASTLE
 * ZERO identical triangles! Starry arctic twilight, shimmering multi-ribbon
 * Aurora Borealis, layered asymmetrical snow mountains, snow-laden jagged
 * pines, distant Industrial Castle smokestacks, drifting snowbanks & glossy ice!
 * ========================================================================== */
function drawFrostbiteGlacierStage(
  ctx: CanvasRenderingContext2D,
  cameraX: number,
  horizonY: number,
  t: number,
): void {
  const sky = ctx.createLinearGradient(0, 0, 0, horizonY)
  sky.addColorStop(0, '#0b1437')
  sky.addColorStop(0.55, '#1e3a8a')
  sky.addColorStop(1, '#7dd3fc')
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, VIEW_WIDTH, horizonY + 12)

  // Twinkling arctic stars
  ctx.fillStyle = 'rgba(240, 249, 255, 0.8)'
  for (let s = 0; s < 24; s++) {
    const sx = (hash(s * 17.3) * VIEW_WIDTH) % VIEW_WIDTH
    const sy = 12 + hash(s * 5.9) * 110
    const r = 1.1 + Math.abs(Math.sin(t * 2.5 + s)) * 1.4
    ctx.beginPath()
    ctx.arc(sx, sy, r, 0, Math.PI * 2)
    ctx.fill()
  }

  // Shimmering Dual-Band Emerald & Cyan Aurora Borealis Curtains!
  for (const [col, baseY, amp, freq] of [
    ['rgba(52, 211, 153, 0.28)', 64, 24, 0.008],
    ['rgba(103, 232, 249, 0.24)', 88, 18, 0.011],
  ] as const) {
    ctx.strokeStyle = col
    ctx.lineWidth = 28
    ctx.lineCap = 'round'
    ctx.beginPath()
    for (let x = -20; x <= VIEW_WIDTH + 20; x += 48) {
      const y = baseY + Math.sin(x * freq + t * 1.1) * amp
      if (x === -20) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    }
    ctx.stroke()
  }

  // Far Misty Snow-Capped Mountain Range (0.16x — soft un-stroked alpine depth!)
  ctx.fillStyle = '#3b64a8'
  ctx.beginPath()
  ctx.moveTo(-10, horizonY)
  for (let i = -1; i < 8; i++) {
    const mx = i * 210 - ((cameraX * 0.16) % 210)
    const mh = 110 + hash(i * 7.4) * 72
    ctx.lineTo(mx + 62, horizonY - mh)
    ctx.lineTo(mx + 128, horizonY - mh * 0.65)
    ctx.lineTo(mx + 210, horizonY)
  }
  ctx.lineTo(VIEW_WIDTH + 20, horizonY)
  ctx.closePath()
  ctx.fill()

  // Midground Varied Asymmetrical Faceted Glacier Crags, Industrial Castle Chimneys & Snow Pines (0.42x)
  const cragSpan = 225
  for (let i = -1; i < 7; i++) {
    const idx = Math.floor((cameraX * 0.42) / cragSpan) + i
    const gx = i * cragSpan - ((cameraX * 0.42) % cragSpan)
    const gh = 86 + hash(idx * 13.7) * 76
    const gw = 118 + hash(idx * 5.2) * 52
    const peakOff = gw * (0.36 + hash(idx * 8.9) * 0.28)

    if (Math.abs(idx) % 4 === 2) {
      // Distant Industrial Castle Citadel Wall with smoking chimney stack!
      ctx.fillStyle = '#334155'
      ctx.strokeStyle = INK
      ctx.lineWidth = 2.6
      ctx.fillRect(gx + 18, horizonY - 122, 114, 122)
      ctx.strokeRect(gx + 18, horizonY - 122, 114, 122)
      ctx.fillStyle = '#475569'
      ctx.fillRect(gx + 86, horizonY - 166, 26, 48)
      ctx.strokeRect(gx + 86, horizonY - 166, 26, 48)
      // Warm orange forge slit windows
      ctx.fillStyle = '#fb923c'
      ctx.fillRect(gx + 34, horizonY - 96, 18, 28)
      ctx.strokeRect(gx + 34, horizonY - 96, 18, 28)
      ctx.fillRect(gx + 64, horizonY - 96, 18, 28)
      ctx.strokeRect(gx + 64, horizonY - 96, 18, 28)
      // Chimney smoke puffs
      ctx.fillStyle = 'rgba(203, 213, 225, 0.42)'
      ctx.beginPath()
      ctx.ellipse(gx + 106 + Math.sin(t * 2 + idx) * 6, horizonY - 186, 28, 14, -0.2, 0, Math.PI * 2)
      ctx.fill()
    } else {
      // Asymmetrical multi-faceted crystal glacier peak!
      ctx.fillStyle = '#e0f2fe'
      ctx.strokeStyle = INK
      ctx.lineWidth = 2.6
      ctx.beginPath()
      ctx.moveTo(gx, horizonY)
      ctx.lineTo(gx + peakOff * 0.45, horizonY - gh * 0.56)
      ctx.lineTo(gx + peakOff, horizonY - gh)
      ctx.lineTo(gx + gw * 0.82, horizonY - gh * 0.44)
      ctx.lineTo(gx + gw, horizonY)
      ctx.closePath()
      ctx.fill()
      // Deep icy cyan shadow facet
      ctx.fillStyle = '#38bdf8'
      ctx.beginPath()
      ctx.moveTo(gx + peakOff, horizonY - gh)
      ctx.lineTo(gx + gw * 0.82, horizonY - gh * 0.44)
      ctx.lineTo(gx + gw, horizonY)
      ctx.lineTo(gx + peakOff + 14, horizonY)
      ctx.closePath()
      ctx.fill()
      ctx.beginPath()
      ctx.moveTo(gx, horizonY)
      ctx.lineTo(gx + peakOff * 0.45, horizonY - gh * 0.56)
      ctx.lineTo(gx + peakOff, horizonY - gh)
      ctx.lineTo(gx + gw * 0.82, horizonY - gh * 0.44)
      ctx.lineTo(gx + gw, horizonY)
      ctx.closePath()
      ctx.stroke()
    }

    // Snow-laden evergreen alpine pine beside the crag!
    const px = gx + gw - 8
    ctx.fillStyle = '#0f3f4a'
    ctx.strokeStyle = INK
    ctx.lineWidth = 2.4
    for (let tier = 0; tier < 3; tier++) {
      const ty = horizonY - 12 - tier * 24
      const tw = 34 - tier * 7
      ctx.beginPath()
      ctx.moveTo(px - tw, ty)
      ctx.lineTo(px, ty - 34)
      ctx.lineTo(px + tw, ty)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      // White snow cap perched on each pine bough
      ctx.fillStyle = '#f8fafc'
      ctx.beginPath()
      ctx.moveTo(px - tw * 0.55, ty - 16)
      ctx.lineTo(px, ty - 34)
      ctx.lineTo(px + tw * 0.55, ty - 16)
      ctx.quadraticCurveTo(px, ty - 11, px - tw * 0.55, ty - 16)
      ctx.fill()
      ctx.fillStyle = '#0f3f4a'
    }
  }

  // Glossy Frozen Glacier Shelf with Soft Drifted Snowbanks Along the Edge!
  const gGrad = ctx.createLinearGradient(0, horizonY, 0, VIEW_HEIGHT)
  gGrad.addColorStop(0, '#f0f9ff')
  gGrad.addColorStop(0.28, '#bae6fd')
  gGrad.addColorStop(0.75, '#7dd3fc')
  gGrad.addColorStop(1, '#38bdf8')
  ctx.fillStyle = gGrad
  ctx.fillRect(0, horizonY, VIEW_WIDTH, VIEW_HEIGHT - horizonY)

  // Soft rolling white snowdrifts along the top edge of the ice floor
  ctx.fillStyle = '#ffffff'
  ctx.beginPath()
  ctx.moveTo(0, horizonY)
  for (let i = -1; i < 8; i++) {
    const sx = i * 180 - (cameraX % 180)
    ctx.quadraticCurveTo(sx + 90, horizonY + 34, sx + 180, horizonY + 12)
  }
  ctx.lineTo(VIEW_WIDTH, horizonY)
  ctx.closePath()
  ctx.fill()

  // Diagonal specular ice sheen glints & delicate surface skate cracks
  ctx.fillStyle = 'rgba(255, 255, 255, 0.34)'
  for (let i = -1; i < 8; i++) {
    const ix = i * 195 - (cameraX % 195)
    ctx.beginPath()
    ctx.moveTo(ix, VIEW_HEIGHT)
    ctx.lineTo(ix + 48, VIEW_HEIGHT)
    ctx.lineTo(ix + 114, horizonY + 18)
    ctx.lineTo(ix + 74, horizonY + 18)
    ctx.closePath()
    ctx.fill()
  }

  // Gently drifting varied snowflakes
  ctx.fillStyle = '#ffffff'
  for (let i = 0; i < 32; i++) {
    const sx =
      (((i * 61 + Math.sin(t * 1.4 + i) * 22 - cameraX * 0.2) % VIEW_WIDTH) + VIEW_WIDTH) %
      VIEW_WIDTH
    const sy = (t * (38 + (i % 4) * 8) + i * 39) % VIEW_HEIGHT
    ctx.beginPath()
    ctx.arc(sx, sy, 1.8 + (i % 3), 0, Math.PI * 2)
    ctx.fill()
  }

  ctx.strokeStyle = '#0c4a6e'
  ctx.lineWidth = 3
  ctx.beginPath()
  ctx.moveTo(0, horizonY)
  ctx.lineTo(VIEW_WIDTH, horizonY)
  ctx.stroke()
}

/* ============================================================================
 * CH 7: WIZARD'S CITADEL (FINALE)
 * Dramatic swirling violet storm vortex, crooked asymmetrical gothic spires,
 * glowing stained-glass cathedral rose & lancet arches casting colored light
 * beams, tattered pennants, orbiting Radiant Crystal clusters, arcane hall
 * flagstones & royal crimson-gold velvet carpet runner!
 * ========================================================================== */
function drawWizardsCitadelStage(
  ctx: CanvasRenderingContext2D,
  cameraX: number,
  horizonY: number,
  t: number,
): void {
  const sky = ctx.createLinearGradient(0, 0, 0, horizonY)
  sky.addColorStop(0, '#09031c')
  sky.addColorStop(0.55, '#2e0854')
  sky.addColorStop(1, '#6b21a8')
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, VIEW_WIDTH, horizonY + 10)

  // Swirling Arcane Storm Vortex Glow centered behind the Evil Wizard's Citadel
  const vx = 520 - cameraX * 0.08
  const vortex = ctx.createRadialGradient(vx, 82, 12, vx, 82, 230)
  vortex.addColorStop(0, 'rgba(244, 114, 182, 0.5)')
  vortex.addColorStop(0.5, 'rgba(139, 92, 246, 0.25)')
  vortex.addColorStop(1, 'rgba(88, 28, 135, 0)')
  ctx.fillStyle = vortex
  ctx.fillRect(vx - 240, 0, 480, horizonY)

  // Periodic forked golden-cyan arcane lightning flashing across storm clouds
  if (Math.sin(t * 2.1) > 0.92) {
    ctx.strokeStyle = '#fef08a'
    ctx.lineWidth = 3.5
    ctx.beginPath()
    ctx.moveTo(vx + 60, 0)
    ctx.lineTo(vx + 28, 62)
    ctx.lineTo(vx + 66, 114)
    ctx.lineTo(vx + 32, 188)
    ctx.stroke()
  }

  // Far crooked cathedral turret skyline (0.2x)
  ctx.fillStyle = '#180c36'
  for (let i = -1; i < 9; i++) {
    const fx = i * 165 - ((cameraX * 0.2) % 165)
    const fh = 96 + hash(i * 9.3) * 86
    ctx.beginPath()
    ctx.moveTo(fx, horizonY)
    ctx.lineTo(fx + 14, horizonY - fh * 0.72)
    ctx.lineTo(fx + 32 + (hash(i) - 0.5) * 16, horizonY - fh)
    ctx.lineTo(fx + 52, horizonY - fh * 0.72)
    ctx.lineTo(fx + 66, horizonY)
    ctx.closePath()
    ctx.fill()
  }

  // Midground Grand Gothic Citadel Colonnade, Stained-Glass Cathedral Windows, Tattered Banners & Crystals (0.45x)
  const hallSpan = 260
  for (let i = -1; i < 6; i++) {
    const idx = Math.floor((cameraX * 0.45) / hallSpan) + i
    const sx = i * hallSpan - ((cameraX * 0.45) % hallSpan)

    // Gothic stone back wall & arched nave bay
    ctx.fillStyle = '#1e1342'
    ctx.strokeStyle = INK
    ctx.lineWidth = 3
    ctx.fillRect(sx, horizonY - 168, hallSpan, 168)

    // Towering Stained-Glass Cathedral Arch Window (glowing magenta/cyan/gold mosaic!)
    const wx = sx + 74
    const winCol = Math.abs(idx) % 2 === 0 ? '#f472b6' : '#38bdf8'
    const winGrad = ctx.createLinearGradient(0, horizonY - 150, 0, horizonY - 24)
    winGrad.addColorStop(0, winCol)
    winGrad.addColorStop(0.55, '#c084fc')
    winGrad.addColorStop(1, '#312e81')
    ctx.fillStyle = winGrad
    ctx.beginPath()
    ctx.moveTo(wx, horizonY - 22)
    ctx.lineTo(wx, horizonY - 108)
    ctx.quadraticCurveTo(wx + 42, horizonY - 166, wx + 84, horizonY - 108)
    ctx.lineTo(wx + 84, horizonY - 22)
    ctx.closePath()
    ctx.fill()
    ctx.stroke()

    // Ornate cathedral lead mullion tracery + stained-glass rose medallion!
    ctx.strokeStyle = '#1e1b4b'
    ctx.lineWidth = 2.6
    ctx.beginPath()
    ctx.moveTo(wx + 42, horizonY - 134)
    ctx.lineTo(wx + 42, horizonY - 22)
    ctx.moveTo(wx, horizonY - 82)
    ctx.lineTo(wx + 84, horizonY - 82)
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(wx + 42, horizonY - 106, 16, 0, Math.PI * 2)
    ctx.stroke()

    // Stone gothic buttress column with tattered purple wizard banner!
    ctx.fillStyle = '#2d1c5a'
    ctx.strokeStyle = INK
    ctx.lineWidth = 3
    ctx.fillRect(sx, horizonY - 178, 48, 178)
    ctx.strokeRect(sx, horizonY - 178, 48, 178)
    // Crooked spire cap
    ctx.beginPath()
    ctx.moveTo(sx - 6, horizonY - 176)
    ctx.lineTo(sx + 24, horizonY - 210)
    ctx.lineTo(sx + 54, horizonY - 176)
    ctx.closePath()
    ctx.fill()
    ctx.stroke()

    // Fluttering Royal Purple Wizard Pennant
    const wave = Math.sin(t * 4.5 + idx) * 4
    ctx.fillStyle = '#7e22ce'
    ctx.beginPath()
    ctx.moveTo(sx + 8, horizonY - 144)
    ctx.lineTo(sx + 40, horizonY - 144)
    ctx.lineTo(sx + 40 + wave, horizonY - 64)
    ctx.lineTo(sx + 24 + wave, horizonY - 82)
    ctx.lineTo(sx + 8 + wave, horizonY - 62)
    ctx.closePath()
    ctx.fill()
    ctx.stroke()
    // Gold rune diamond on banner
    ctx.fillStyle = '#facc15'
    ctx.beginPath()
    ctx.moveTo(sx + 24, horizonY - 126)
    ctx.lineTo(sx + 32, horizonY - 110)
    ctx.lineTo(sx + 24, horizonY - 94)
    ctx.lineTo(sx + 16, horizonY - 110)
    ctx.closePath()
    ctx.fill()

    // Orbiting Faceted Radiant Crystal Shard with glowing aura halo!
    const bob = Math.sin(t * 3 + idx * 1.4) * 10
    const cx = sx + 206
    const cy = horizonY - 102 + bob
    const cGlow = ctx.createRadialGradient(cx, cy, 4, cx, cy, 34)
    cGlow.addColorStop(0, 'rgba(103, 232, 249, 0.55)')
    cGlow.addColorStop(1, 'rgba(103, 232, 249, 0)')
    ctx.fillStyle = cGlow
    ctx.fillRect(cx - 34, cy - 34, 68, 68)

    ctx.fillStyle = '#67e8f9'
    ctx.beginPath()
    ctx.moveTo(cx, cy - 26)
    ctx.lineTo(cx + 15, cy)
    ctx.lineTo(cx, cy + 26)
    ctx.lineTo(cx - 15, cy)
    ctx.closePath()
    ctx.fill()
    ctx.fillStyle = '#e0f2fe'
    ctx.beginPath()
    ctx.moveTo(cx, cy - 26)
    ctx.lineTo(cx - 15, cy)
    ctx.lineTo(cx, cy)
    ctx.closePath()
    ctx.fill()
    ctx.stroke()
  }

  // Ornate Purple-Obsidian Cathedral Hall Floor + Stained-Glass Light Pools + Crimson Royal Carpet Runner!
  const gGrad = ctx.createLinearGradient(0, horizonY, 0, VIEW_HEIGHT)
  gGrad.addColorStop(0, '#36195c')
  gGrad.addColorStop(1, '#1a0a32')
  ctx.fillStyle = gGrad
  ctx.fillRect(0, horizonY, VIEW_WIDTH, VIEW_HEIGHT - horizonY)

  // Perspective gothic stone floor joints
  ctx.strokeStyle = 'rgba(192, 132, 252, 0.2)'
  ctx.lineWidth = 2
  for (let i = -1; i < 10; i++) {
    const rx = i * 130 - (cameraX % 130)
    ctx.beginPath()
    ctx.moveTo(rx, horizonY)
    ctx.lineTo(rx - 44, VIEW_HEIGHT)
    ctx.stroke()
  }
  for (let r = 1; r <= 3; r++) {
    ctx.beginPath()
    ctx.moveTo(0, horizonY + r * 66)
    ctx.lineTo(VIEW_WIDTH, horizonY + r * 66)
    ctx.stroke()
  }

  // Iconic Crimson Velvet Royal Carpet Runner with Gold Trim down the center combat lane!
  const rugY = horizonY + 72
  const rugH = 104
  ctx.fillStyle = '#7f1d1d'
  ctx.fillRect(0, rugY, VIEW_WIDTH, rugH)
  ctx.fillStyle = '#991b1b'
  ctx.fillRect(0, rugY + 12, VIEW_WIDTH, rugH - 24)
  ctx.fillStyle = '#facc15'
  ctx.fillRect(0, rugY + 5, VIEW_WIDTH, 5)
  ctx.fillRect(0, rugY + rugH - 10, VIEW_WIDTH, 5)
  ctx.strokeStyle = INK
  ctx.lineWidth = 2.6
  ctx.beginPath()
  ctx.moveTo(0, rugY)
  ctx.lineTo(VIEW_WIDTH, rugY)
  ctx.moveTo(0, rugY + rugH)
  ctx.lineTo(VIEW_WIDTH, rugY + rugH)
  ctx.stroke()

  // Colored stained-glass light beams falling obliquely across the stone floor!
  for (let i = -1; i < 6; i++) {
    const bx = i * hallSpan - ((cameraX * 0.45) % hallSpan) + 74
    ctx.fillStyle = i % 2 === 0 ? 'rgba(244, 114, 182, 0.08)' : 'rgba(56, 189, 248, 0.08)'
    ctx.beginPath()
    ctx.moveTo(bx, horizonY)
    ctx.lineTo(bx + 84, horizonY)
    ctx.lineTo(bx + 42, horizonY + 130)
    ctx.lineTo(bx - 42, horizonY + 130)
    ctx.closePath()
    ctx.fill()
  }

  ctx.strokeStyle = INK
  ctx.lineWidth = 3.2
  ctx.beginPath()
  ctx.moveTo(0, horizonY)
  ctx.lineTo(VIEW_WIDTH, horizonY)
  ctx.stroke()
}

/* ============================================================================
 * ARENA: ROYAL COLOSSEUM BRAWL PIT
 * Sunlit amphitheater stands packed with bobbing cheering spectators,
 * royal king's pavilion awning, fluttering banners & chalk arena battle ring!
 * ========================================================================== */
function drawArenaStage(
  ctx: CanvasRenderingContext2D,
  horizonY: number,
  t: number,
): void {
  const sky = ctx.createLinearGradient(0, 0, 0, horizonY)
  sky.addColorStop(0, '#1d4ed8')
  sky.addColorStop(1, '#93c5fd')
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, VIEW_WIDTH, horizonY + 10)

  // Stone Amphitheater Tiered Stands with masonry shading
  ctx.strokeStyle = INK
  ctx.lineWidth = 3
  ctx.fillStyle = '#cbd5e1'
  ctx.fillRect(0, horizonY - 128, VIEW_WIDTH, 128)
  ctx.strokeRect(0, horizonY - 128, VIEW_WIDTH, 128)

  // Cheering crowd rows bouncing rhythmically
  const colors = ['#ef4444', '#3b82f6', '#f97316', '#22c55e', '#ec4899', '#eab308']
  for (let row = 0; row < 2; row++) {
    for (let i = 0; i < 24; i++) {
      const cx = 18 + i * 41 + (row % 2) * 18
      const cheer = Math.abs(Math.sin(t * 6.5 + i * 0.9 + row)) * 6
      ctx.fillStyle = colors[(i + row * 2) % colors.length]!
      ctx.beginPath()
      ctx.arc(cx, horizonY - 102 + row * 18 - cheer, 10, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
    }
  }

  // Lower Arena Stone Barrier + Center Royal Viewing Awning + Fluttering Banners
  ctx.fillStyle = '#94a3b8'
  ctx.fillRect(0, horizonY - 68, VIEW_WIDTH, 68)
  ctx.strokeRect(0, horizonY - 68, VIEW_WIDTH, 68)

  // Royal King's Canopy Box at center
  ctx.fillStyle = '#dc2626'
  ctx.beginPath()
  ctx.moveTo(VIEW_WIDTH / 2 - 96, horizonY - 134)
  ctx.lineTo(VIEW_WIDTH / 2 + 96, horizonY - 134)
  ctx.lineTo(VIEW_WIDTH / 2 + 114, horizonY - 94)
  ctx.lineTo(VIEW_WIDTH / 2 - 114, horizonY - 94)
  ctx.closePath()
  ctx.fill()
  ctx.stroke()

  for (let i = 0; i < 12; i++) {
    const bx = 26 + i * 80
    const wave = Math.sin(t * 5 + i) * 3
    ctx.fillStyle = colors[i % colors.length]!
    ctx.beginPath()
    ctx.moveTo(bx, horizonY - 64)
    ctx.lineTo(bx + 30, horizonY - 64)
    ctx.lineTo(bx + 30 + wave, horizonY - 18)
    ctx.lineTo(bx + 15 + wave, horizonY - 6)
    ctx.lineTo(bx + wave, horizonY - 18)
    ctx.closePath()
    ctx.fill()
    ctx.stroke()
  }

  // Sunlit sandy gladiator floor with painted chalk combat ring!
  const gGrad = ctx.createLinearGradient(0, horizonY, 0, VIEW_HEIGHT)
  gGrad.addColorStop(0, '#dcb072')
  gGrad.addColorStop(1, '#b58449')
  ctx.fillStyle = gGrad
  ctx.fillRect(0, horizonY, VIEW_WIDTH, VIEW_HEIGHT - horizonY)

  ctx.strokeStyle = 'rgba(255, 251, 235, 0.58)'
  ctx.lineWidth = 5
  ctx.beginPath()
  ctx.ellipse(VIEW_WIDTH / 2, horizonY + 125, 240, 82, 0, 0, Math.PI * 2)
  ctx.stroke()

  ctx.strokeStyle = INK
  ctx.lineWidth = 3.2
  ctx.beginPath()
  ctx.moveTo(0, horizonY)
  ctx.lineTo(VIEW_WIDTH, horizonY)
  ctx.stroke()
}
