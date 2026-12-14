import { clampZ, EMPTY_INPUT, Z_MAX, Z_MIN } from './combat'
import type { SeededRng } from './rng'
import type {
  BotKpi,
  BotPersonality,
  Enemy,
  Fighter,
  FighterInput,
  GameMode,
  HazardZone,
  Pickup,
} from '../types'

export interface BotWorldView {
  dt: number
  rng: SeededRng
  mode: GameMode
  phase: 'playing' | 'crown_brawl' | 'victory' | 'defeat'
  goArrowActive: boolean
  zoneLockX: number
  minX: number
  maxX: number
  fighters: Fighter[]
  enemies: Enemy[]
  hazards: HazardZone[]
  pickups: Pickup[]
  botKpis: Map<string, BotKpi>
}

export function createBotKpi(fighter: Fighter): BotKpi {
  return {
    botId: fighter.id,
    handle: fighter.handle,
    personality: fighter.personality ?? 'brawler',
    damageDealt: 0,
    bossDamage: 0,
    kills: 0,
    deaths: 0,
    revives: 0,
    maxCombo: 0,
    parries: 0,
    foodShared: 0,
    ticksStuck: 0,
  }
}

export function reactionDelayForPersonality(
  personality: BotPersonality,
  rng: SeededRng,
): number {
  switch (personality) {
    case 'veteran':
      return rng.range(0.15, 0.2)
    case 'juggler':
      return rng.range(0.16, 0.22)
    case 'tank':
      return rng.range(0.17, 0.24)
    case 'mage':
      return rng.range(0.18, 0.25)
    case 'trickster':
      return rng.range(0.16, 0.24)
    case 'brawler':
    default:
      return rng.range(0.19, 0.28)
  }
}

export function computeBotInput(bot: Fighter, view: BotWorldView): FighterInput {
  const input: FighterInput = { ...EMPTY_INPUT }
  if (bot.state === 'downed' || bot.hp <= 0) return input

  const personality: BotPersonality = bot.personality ?? 'brawler'
  const { rng, dt } = view

  // Anti-stuck watchdog
  if (Math.abs(bot.x - bot.botLastX) < 1.5 && (bot.state === 'walk' || bot.state === 'run')) {
    bot.botStuckTicks += 1
  } else {
    bot.botStuckTicks = 0
  }
  bot.botLastX = bot.x

  // Self-preservation potion when critically low
  if (bot.hp < bot.maxHp * 0.28 && bot.potions > 0 && rng.chance(0.25)) {
    input.usePotion = true
  }

  // 1. Dodge telegraphed hazard rings (veteran, mage, trickster, and others reactively)
  const dodgeAware =
    personality === 'veteran' ||
    personality === 'mage' ||
    personality === 'trickster' ||
    rng.chance(0.6)
  if (dodgeAware) {
    for (const h of view.hazards) {
      if (h.ownerTeam === bot.team) continue
      const dx = bot.x - h.x
      const dz = bot.z - h.z
      const d = Math.hypot(dx, dz)
      if (d < h.radius + 26) {
        const outX = dx === 0 ? (bot.x > view.minX + 120 ? -1 : 1) : Math.sign(dx)
        const outZ = dz === 0 ? (bot.z > (Z_MIN + Z_MAX) / 2 ? -1 : 1) : Math.sign(dz)
        input.moveX = outX
        input.moveZ = outZ
        input.run = true
        if (d < h.radius * 0.55 && bot.y === 0) input.jump = true
        return input
      }
    }
  }

  // 2. Prioritize reviving downed human/ally teammates in co-op / daily_gauntlet
  const isCoopTeam =
    view.phase !== 'crown_brawl' &&
    (view.mode === 'coop' || view.mode === 'daily_gauntlet' || view.mode === 'title' || view.mode === 'arena_2v2' || view.mode === 'arena_barbarian')

  if (isCoopTeam) {
    const downedAllies = view.fighters.filter(
      (f) => f.id !== bot.id && f.team === bot.team && f.state === 'downed',
    )
    if (downedAllies.length > 0) {
      // Human gets top priority; mage/tank/veteran always rush to revive, others if close
      downedAllies.sort((a, b) => {
        if (a.isHuman !== b.isHuman) return a.isHuman ? -1 : 1
        return Math.hypot(a.x - bot.x, a.z - bot.z) - Math.hypot(b.x - bot.x, b.z - bot.z)
      })
      const ally = downedAllies[0]!
      const dAlly = Math.hypot(ally.x - bot.x, ally.z - bot.z)
      const willing =
        personality === 'mage' ||
        personality === 'tank' ||
        personality === 'veteran' ||
        ally.isHuman ||
        dAlly < 260
      if (willing) {
        if (dAlly > 28) {
          input.moveX = Math.abs(ally.x - bot.x) > 10 ? Math.sign(ally.x - bot.x) : 0
          input.moveZ = Math.abs(ally.z - bot.z) > 10 ? Math.sign(ally.z - bot.z) : 0
          input.run = dAlly > 95
        }
        return input
      }
    }
  }

  // 3. Check food/pickups — share food when human HP < 35%!
  const humanNeedsFood = view.fighters.some(
    (f) => f.isHuman && f.team === bot.team && f.hp > 0 && f.hp < f.maxHp * 0.35,
  )
  const wantedPickup = view.pickups.find((p) => {
    const d = Math.hypot(p.x - bot.x, p.z - bot.z)
    if (d > 190) return false
    if (p.kind === 'drumstick' || p.kind === 'apple') {
      if (humanNeedsFood && bot.hp > bot.maxHp * 0.4) {
        const kpi = view.botKpis.get(bot.id)
        if (kpi && rng.chance(0.05)) kpi.foodShared += 1
        return false
      }
      return bot.hp < bot.maxHp * 0.72
    }
    if (p.kind === 'sandwich') return true
    if (p.kind === 'coin' || p.kind === 'gem') {
      return personality === 'trickster' || d < 75
    }
    return false
  })

  if (wantedPickup) {
    input.moveX = Math.abs(wantedPickup.x - bot.x) > 12 ? Math.sign(wantedPickup.x - bot.x) : 0
    input.moveZ = Math.abs(wantedPickup.z - bot.z) > 12 ? Math.sign(wantedPickup.z - bot.z) : 0
    input.run = Math.hypot(wantedPickup.x - bot.x, wantedPickup.z - bot.z) > 80
    return input
  }

  // 4. Advance right when GO! arrow is active and no enemies remain
  const aliveEnemies = view.enemies.filter((e) => e.state !== 'dead')
  const pvpTargets =
    view.phase === 'crown_brawl'
      ? view.fighters.filter((f) => f.id !== bot.id && f.state !== 'downed' && f.hp > 0)
      : view.mode === 'arena_ffa' || view.mode === 'arena_2v2'
        ? view.fighters.filter(
            (f) => f.id !== bot.id && f.team !== bot.team && f.state !== 'downed' && f.hp > 0,
          )
        : []

  if (view.goArrowActive && aliveEnemies.length === 0 && pvpTargets.length === 0) {
    input.moveX = 1
    input.run = true
    const targetZ = clampZ(340 + bot.slot * 34)
    if (Math.abs(targetZ - bot.z) > 14) {
      input.moveZ = Math.sign(targetZ - bot.z)
    }
    return input
  }

  // 5. Target selection (human-like reaction delay cadence)
  bot.botThinkTimer -= dt
  interface TargetPoint {
    id: string
    x: number
    y: number
    z: number
    isBoss: boolean
    isAirborne: boolean
    isStunned: boolean
    isWindingUp: boolean
    elementalShield: 'none' | 'magic_only' | 'melee_only'
  }

  const candidates: TargetPoint[] = []
  for (const e of aliveEnemies) {
    candidates.push({
      id: e.id,
      x: e.x,
      y: e.y,
      z: e.z,
      isBoss: e.isBoss,
      isAirborne: e.state === 'airborne' || e.y > 18,
      isStunned: e.state === 'stunned',
      isWindingUp: e.state === 'windup' || e.state === 'special_windup',
      elementalShield: e.elementalShield,
    })
  }
  for (const f of pvpTargets) {
    candidates.push({
      id: f.id,
      x: f.x,
      y: f.y,
      z: f.z,
      isBoss: false,
      isAirborne: f.y > 18 || f.state === 'airborne',
      isStunned: f.stunTimer > 0,
      isWindingUp: f.state === 'attack_heavy' || f.state === 'dash_attack',
      elementalShield: 'none',
    })
  }

  if (candidates.length === 0) {
    // Spread slightly and wait cleanly inside bounds
    const patrolX = Math.max(view.minX + 120, Math.min(view.maxX - 120, view.zoneLockX - 80 + bot.slot * 55))
    const patrolZ = clampZ(330 + bot.slot * 36)
    if (Math.abs(patrolX - bot.x) > 30) input.moveX = Math.sign(patrolX - bot.x)
    if (Math.abs(patrolZ - bot.z) > 16) input.moveZ = Math.sign(patrolZ - bot.z)
    return input
  }

  let target = candidates.find((c) => c.id === bot.botTargetId) ?? null
  if (!target || bot.botThinkTimer <= 0) {
    bot.botThinkTimer = bot.botReactionDelay
    let bestScore = Infinity
    for (const c of candidates) {
      let score = Math.hypot(c.x - bot.x, (c.z - bot.z) * 1.45)
      if (personality === 'veteran' && c.isBoss) score *= 0.72
      if (personality === 'juggler' && c.isAirborne) score *= 0.55
      if (personality === 'tank' && c.isWindingUp) score *= 0.7
      if (score < bestScore) {
        bestScore = score
        target = c
      }
    }
    bot.botTargetId = target?.id ?? null
  }

  if (!target) return input

  const dx = target.x - bot.x
  const dz = target.z - bot.z
  const absX = Math.abs(dx)
  const absZ = Math.abs(dz)
  const hasHumanAlly =
    view.mode === 'coop' && view.fighters.some((f) => f.isHuman && f.team === bot.team)

  // Timed parry / block instinct (much more fallible/human when alongside a human player!)
  if (target.isWindingUp && absX < 92 && absZ < 38) {
    const blockChance = hasHumanAlly
      ? 0.12
      : personality === 'tank'
        ? 0.52
        : personality === 'veteran'
          ? 0.42
          : 0.18
    if (rng.chance(blockChance)) {
      input.block = true
      return input
    }
  }

  // Only headless all-bot runs pop Beefy Sandwiches (never auto-popping when a human is playing!)
  if (
    !hasHumanAlly &&
    bot.sandwiches > 0 &&
    bot.beefyTimer <= 0 &&
    (target.isBoss || candidates.length >= 4) &&
    rng.chance(dt * 0.35)
  ) {
    input.useSandwich = true
  }

  // Respect Evil Crystal Wizard's Blue (magic_only) shield!
  if (target.elementalShield === 'magic_only' && bot.mp >= 15 && absX < 280 && absZ < 44 && bot.botAttackCooldown <= 0) {
    input.moveX = Math.sign(dx) * 0.2
    if (absX < 130 && bot.mp >= 22) input.magicSplash = true
    else input.magicProjectile = true
    bot.botAttackCooldown = hasHumanAlly ? rng.range(1.2, 1.9) : rng.range(0.45, 0.75)
    return input
  }

  // Personality-specific positioning & attack strings
  if (personality === 'trickster' && absX > 110 && absX < 340 && absZ < 28 && bot.botAttackCooldown <= 0 && rng.chance(hasHumanAlly ? 0.12 : 0.28)) {
    input.moveX = dx >= 0 ? 0.1 : -0.1
    if (bot.boomerangCooldown <= 0 && rng.chance(0.4)) input.boomerang = true
    else input.bow = true
    bot.botAttackCooldown = hasHumanAlly ? rng.range(0.95, 1.6) : rng.range(0.4, 0.7)
    return input
  }

  if (personality === 'mage' && target.elementalShield !== 'melee_only' && bot.mp >= 26 && absX < 250 && absZ < 44 && bot.botAttackCooldown <= 0) {
    if (candidates.length >= 2 && absX < 120 && rng.chance(hasHumanAlly ? 0.18 : 0.7)) {
      input.magicSplash = true
      bot.botAttackCooldown = hasHumanAlly ? rng.range(2.4, 3.6) : rng.range(0.8, 1.3)
      return input
    }
    if (absX > 80 && rng.chance(hasHumanAlly ? 0.14 : 0.42)) {
      input.moveX = Math.sign(dx) * 0.2
      input.magicProjectile = true
      bot.botAttackCooldown = hasHumanAlly ? rng.range(1.4, 2.2) : rng.range(0.55, 0.9)
      return input
    }
  }

  // Z-lane alignment + horizontal approach (bots move casually when accompanying a human)
  const desiredGap = personality === 'mage' ? 84 : personality === 'trickster' ? 92 : 58
  const zTol = 24

  if (absZ > zTol) {
    input.moveZ = Math.sign(dz) * (hasHumanAlly ? 0.75 : 1)
  }
  if (absX > desiredGap + 18) {
    input.moveX = Math.sign(dx) * (hasHumanAlly ? 0.78 : 1)
    input.run = !hasHumanAlly && absX > 150
  } else if (absX < 26 && !target.isStunned) {
    input.moveX = -Math.sign(dx || 1) * 0.5
  }

  // Nudge out if anti-stuck triggered
  if (bot.botStuckTicks > 20) {
    input.moveZ = bot.z > (Z_MIN + Z_MAX) / 2 ? -1 : 1
    input.jump = true
    const kpi = view.botKpis.get(bot.id)
    if (kpi) kpi.ticksStuck += 1
  }

  // Combat execution once aligned — deliberate cooldown keeps bots weaker & dumber than players!
  if (absX <= desiredGap + 24 && absZ <= 36 && bot.botAttackCooldown <= 0) {
    if ((dx > 6 && bot.facing < 0) || (dx < -6 && bot.facing > 0)) {
      input.moveX = Math.sign(dx)
    }

    // Casual hesitation alongside human players so you get the kills & combos!
    if (hasHumanAlly) {
      bot.botAttackCooldown = rng.range(0.65, 1.3)
      if (rng.chance(0.82)) input.light = true
      else input.heavy = true
      return input
    }

    // Headless / PvP combat execution
    bot.botAttackCooldown = rng.range(0.18, 0.34)
    if (target.isStunned && absX < 46 && bot.y === 0) {
      input.light = true
      return input
    }

    if (personality === 'juggler') {
      if (target.isAirborne && bot.y === 0) {
        input.jump = true
        input.light = true
        return input
      }
      if (bot.y > 10) {
        input.light = rng.chance(0.75)
        input.heavy = !input.light
        return input
      }
      if (bot.comboStep >= 2) {
        input.heavy = true
        return input
      }
      input.light = true
      return input
    }

    if (bot.state === 'run' && absX > 52 && rng.chance(0.5)) {
      input.heavy = true
      return input
    }

    if (bot.mp >= 30 && (candidates.length >= 3 || (target.isBoss && bot.mp > bot.maxMp * 0.6)) && rng.chance(0.24)) {
      input.magicSplash = true
      return input
    }

    if (bot.comboStep === 2 && rng.chance(0.45)) {
      input.heavy = true
    } else if (rng.chance(0.78)) {
      input.light = true
    } else {
      input.heavy = true
    }
  }

  return input
}
