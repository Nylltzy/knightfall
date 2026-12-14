import { clampZ, Z_MAX, Z_MIN } from './combat'
import type { SeededRng } from './rng'
import type { Enemy, EnemyArchetype, EnemyWeight, Fighter, HazardZone, Projectile } from '../types'

interface EnemyBlueprint {
  name: string
  isBoss: boolean
  weight: EnemyWeight
  hp: number
  damage: number
  speed: number
  scale: number
  shielded: boolean
  xp: number
  gold: number
}

export const ENEMY_BLUEPRINTS: Record<EnemyArchetype, EnemyBlueprint> = {
  barbarian: {
    name: 'Horned Barbarian',
    isBoss: false,
    weight: 'light',
    hp: 62,
    damage: 11,
    speed: 132,
    scale: 1.0,
    shielded: false,
    xp: 22,
    gold: 10,
  },
  fresh_barbarian: {
    name: 'Fresh Barbarian',
    isBoss: false,
    weight: 'light',
    hp: 74,
    damage: 13,
    speed: 146,
    scale: 1.04,
    shielded: false,
    xp: 28,
    gold: 14,
  },
  shield_barbarian: {
    name: 'Shield Barbarian',
    isBoss: false,
    weight: 'medium',
    hp: 95,
    damage: 14,
    speed: 115,
    scale: 1.12,
    shielded: true,
    xp: 36,
    gold: 18,
  },
  thief_archer: {
    name: 'Forest Thief',
    isBoss: false,
    weight: 'light',
    hp: 58,
    damage: 12,
    speed: 155,
    scale: 0.96,
    shielded: false,
    xp: 26,
    gold: 15,
  },
  troll: {
    name: 'Marsh Troll',
    isBoss: false,
    weight: 'light',
    hp: 46,
    damage: 10,
    speed: 172,
    scale: 0.85,
    shielded: false,
    xp: 20,
    gold: 11,
  },
  bear_rider: {
    name: 'Bear Raider',
    isBoss: false,
    weight: 'heavy',
    hp: 105,
    damage: 16,
    speed: 142,
    scale: 1.2,
    shielded: false,
    xp: 40,
    gold: 22,
  },
  conehead: {
    name: 'Conehead Knight',
    isBoss: false,
    weight: 'medium',
    hp: 118,
    damage: 18,
    speed: 138,
    scale: 1.08,
    shielded: true,
    xp: 44,
    gold: 24,
  },
  bomb_engineer: {
    name: 'Bomb Engineer',
    isBoss: false,
    weight: 'medium',
    hp: 86,
    damage: 19,
    speed: 125,
    scale: 1.0,
    shielded: false,
    xp: 38,
    gold: 20,
  },
  frost_minion: {
    name: 'Iceskimo Guard',
    isBoss: false,
    weight: 'medium',
    hp: 115,
    damage: 18,
    speed: 144,
    scale: 1.04,
    shielded: false,
    xp: 46,
    gold: 26,
  },
  clockwork_turret: {
    name: 'Clockwork Turret',
    isBoss: false,
    weight: 'heavy',
    hp: 128,
    damage: 20,
    speed: 35,
    scale: 1.15,
    shielded: true,
    xp: 50,
    gold: 28,
  },
  skeleton: {
    name: 'Skeleton Knight',
    isBoss: false,
    weight: 'light',
    hp: 120,
    damage: 20,
    speed: 150,
    scale: 1.04,
    shielded: true,
    xp: 48,
    gold: 26,
  },
  boss_war_captain: {
    name: 'War Captain',
    isBoss: true,
    weight: 'boss',
    hp: 620,
    damage: 18,
    speed: 142,
    scale: 1.55,
    shielded: true,
    xp: 150,
    gold: 90,
  },
  boss_barbehemoth: {
    name: 'THE BARBEHEMOTH',
    isBoss: true,
    weight: 'boss',
    hp: 1080,
    damage: 24,
    speed: 118,
    scale: 2.35,
    shielded: false,
    xp: 260,
    gold: 160,
  },
  boss_troll_mother: {
    name: 'TROLL MOTHER',
    isBoss: true,
    weight: 'boss',
    hp: 1160,
    damage: 22,
    speed: 145,
    scale: 2.15,
    shielded: false,
    xp: 300,
    gold: 180,
  },
  boss_catfish: {
    name: 'GIANT CATFISH',
    isBoss: true,
    weight: 'boss',
    hp: 1280,
    damage: 25,
    speed: 152,
    scale: 2.25,
    shielded: false,
    xp: 340,
    gold: 200,
  },
  boss_cyclops: {
    name: 'GROOM CYCLOPS',
    isBoss: true,
    weight: 'boss',
    hp: 1420,
    damage: 27,
    speed: 138,
    scale: 2.1,
    shielded: false,
    xp: 400,
    gold: 240,
  },
  boss_frost_sovereign: {
    name: 'FROST SOVEREIGN',
    isBoss: true,
    weight: 'boss',
    hp: 1540,
    damage: 28,
    speed: 165,
    scale: 1.85,
    shielded: false,
    xp: 460,
    gold: 270,
  },
  boss_necromancer: {
    name: 'DARK NECROMANCER',
    isBoss: true,
    weight: 'boss',
    hp: 1680,
    damage: 30,
    speed: 162,
    scale: 1.8,
    shielded: true,
    xp: 540,
    gold: 310,
  },
  boss_crystal_wizard: {
    name: 'EVIL CRYSTAL WIZARD',
    isBoss: true,
    weight: 'boss',
    hp: 1960,
    damage: 32,
    speed: 170,
    scale: 1.9,
    shielded: false,
    xp: 750,
    gold: 450,
  },
}

export function createEnemy(
  id: string,
  archetype: EnemyArchetype,
  x: number,
  z: number,
  difficultyScale = 1,
): Enemy {
  const bp = ENEMY_BLUEPRINTS[archetype]
  const hp = Math.round(bp.hp * difficultyScale)
  return {
    id,
    archetype,
    name: bp.name,
    isBoss: bp.isBoss,
    weight: bp.weight,
    x,
    y: 0,
    z: clampZ(z),
    vx: 0,
    vy: 0,
    vz: 0,
    facing: -1,
    hp,
    maxHp: hp,
    damage: Math.round(bp.damage * (0.88 + difficultyScale * 0.12)),
    speed: bp.speed,
    scale: bp.scale,
    state: 'chase',
    stateTimer: 0,
    attackCooldown: 0.65,
    specialCooldown: bp.isBoss ? 2.8 : 2.2,
    bossPhase: 1,
    bossAction: '',
    elementalShield: 'none',
    telegraphX: x,
    telegraphZ: z,
    telegraphRadius: 0,
    shielded: bp.shielded,
    frozenTimer: 0,
    burnTimer: 0,
    poisonTimer: 0,
    stunTimer: 0,
    hitFlash: 0,
    animTime: 0,
    squashX: 1,
    squashY: 1,
    xpReward: bp.xp,
    goldReward: bp.gold,
    juggleHits: 0,
  }
}

export interface EnemyAiContext {
  dt: number
  rng: SeededRng
  fighters: Fighter[]
  enemies: Enemy[]
  cameraX: number
  minX: number
  maxX: number
  spawnEnemy: (archetype: EnemyArchetype, x: number, z: number) => void
  spawnProjectile: (proj: Omit<Projectile, 'id'>) => void
  spawnHazard: (haz: Omit<HazardZone, 'id'>) => void
  onEnemyStrike: (enemy: Enemy, rangeX: number, rangeZ: number, dmgMult: number, knockUp?: number) => void
}

export function updateEnemyAi(enemy: Enemy, ctx: EnemyAiContext): void {
  if (enemy.state === 'dead' || enemy.state === 'grabbed') return
  const { dt, rng } = ctx

  enemy.attackCooldown = Math.max(0, enemy.attackCooldown - dt)
  enemy.specialCooldown = Math.max(0, enemy.specialCooldown - dt)

  if (enemy.frozenTimer > 0 || enemy.stunTimer > 0) {
    enemy.vx *= 0.85
    enemy.vz *= 0.85
    return
  }

  if (enemy.state === 'hurt' || enemy.state === 'airborne' || enemy.state === 'knockdown') {
    return
  }

  // Boss phase transitions
  if (enemy.isBoss) {
    const hpRatio = enemy.hp / enemy.maxHp
    if (enemy.bossPhase === 1 && hpRatio < 0.58) {
      enemy.bossPhase = 2
      enemy.specialCooldown = 0.25
    } else if (
      enemy.archetype === 'boss_crystal_wizard' &&
      enemy.bossPhase === 2 &&
      hpRatio < 0.26
    ) {
      enemy.bossPhase = 3
      enemy.specialCooldown = 0.15
    }
  }

  const aliveTargets = ctx.fighters.filter(
    (f) => f.state !== 'downed' && f.hp > 0,
  )
  if (!aliveTargets.length) {
    enemy.vx = 0
    enemy.vz = 0
    enemy.state = 'idle'
    return
  }

  // Pick nearest living fighter (Tank bots pull aggro slightly more)
  let target = aliveTargets[0]!
  let bestScore = Infinity
  for (const f of aliveTargets) {
    const d = Math.hypot(f.x - enemy.x, (f.z - enemy.z) * 1.4)
    const aggroBias = f.personality === 'tank' ? 0.78 : 1.0
    if (d * aggroBias < bestScore) {
      bestScore = d * aggroBias
      target = f
    }
  }

  const dx = target.x - enemy.x
  const dz = target.z - enemy.z
  const dist = Math.hypot(dx, dz)

  // Active windup / attack / special states
  if (enemy.state === 'windup') {
    enemy.vx *= 0.8
    enemy.vz *= 0.8
    enemy.stateTimer -= dt
    if (enemy.stateTimer <= 0) {
      enemy.state = 'attack'
      enemy.stateTimer = enemy.isBoss ? 0.28 : 0.2
      if (
        enemy.archetype === 'thief_archer' ||
        enemy.archetype === 'clockwork_turret'
      ) {
        const dir = enemy.facing
        ctx.spawnProjectile({
          ownerId: enemy.id,
          team: -1,
          kind: 'arrow',
          x: enemy.x + dir * 24,
          y: 28,
          z: enemy.z,
          vx: dir * 420,
          vy: 0,
          vz: 0,
          radius: 14,
          damage: enemy.damage,
          life: 2.2,
          maxLife: 2.2,
          color: '#fde68a',
          pierce: false,
          hitIds: [],
        })
      } else if (enemy.archetype === 'bomb_engineer') {
        ctx.spawnHazard({
          kind: 'catapult_ring',
          ownerTeam: -1,
          x: target.x,
          z: clampZ(target.z),
          radius: 56,
          telegraphTimer: 0.9,
          activeTimer: 0.25,
          damage: enemy.damage + 4,
          element: 'flame',
          triggered: false,
        })
      } else {
        const rangeX = 52 * enemy.scale
        const rangeZ = 34 * Math.min(1.6, enemy.scale)
        ctx.onEnemyStrike(enemy, rangeX, rangeZ, 1.0, enemy.isBoss ? 180 : 0)
      }
      enemy.attackCooldown = enemy.isBoss ? 0.95 : 1.05 + rng.range(0, 0.4)
    }
    return
  }

  if (enemy.state === 'attack') {
    enemy.vx *= 0.82
    enemy.vz *= 0.82
    enemy.stateTimer -= dt
    if (enemy.stateTimer <= 0) {
      enemy.state = 'chase'
    }
    return
  }

  if (enemy.state === 'special_windup') {
    enemy.vx *= 0.78
    enemy.vz *= 0.78
    enemy.stateTimer -= dt
    if (enemy.stateTimer <= 0) {
      executeBossSpecial(enemy, target, ctx)
      enemy.state = 'special'
      enemy.stateTimer = 0.45
      enemy.telegraphRadius = 0
    }
    return
  }

  if (enemy.state === 'special') {
    enemy.vx *= 0.86
    enemy.vz *= 0.86
    enemy.stateTimer -= dt
    if (enemy.stateTimer <= 0) {
      enemy.state = 'chase'
      enemy.bossAction = ''
    }
    return
  }

  // Boss special triggers
  if (enemy.isBoss && enemy.specialCooldown <= 0) {
    startBossSpecial(enemy, target, ctx)
    return
  }

  enemy.facing = dx >= 0 ? 1 : -1

  // Ranged enemies maintain comfortable distance
  const isRanged =
    enemy.archetype === 'thief_archer' ||
    enemy.archetype === 'bomb_engineer' ||
    enemy.archetype === 'clockwork_turret'

  if (isRanged) {
    const desiredDist = enemy.archetype === 'clockwork_turret' ? 260 : 210
    if (Math.abs(dz) > 22) {
      enemy.vz = Math.sign(dz) * enemy.speed * 0.75
    } else {
      enemy.vz = 0
    }
    if (Math.abs(dx) < desiredDist - 40 && enemy.archetype !== 'clockwork_turret') {
      enemy.vx = -Math.sign(dx || 1) * enemy.speed * 0.8
    } else if (Math.abs(dx) > desiredDist + 70) {
      enemy.vx = Math.sign(dx) * enemy.speed * 0.85
    } else {
      enemy.vx = 0
      if (enemy.attackCooldown <= 0 && Math.abs(dz) < 38) {
        enemy.state = 'windup'
        enemy.stateTimer = 0.36
        return
      }
    }
    return
  }

  // Melee chase + attack
  const engageX = 46 * enemy.scale
  const engageZ = 28 * Math.min(1.4, enemy.scale)
  if (Math.abs(dx) <= engageX && Math.abs(dz) <= engageZ && enemy.attackCooldown <= 0) {
    enemy.vx = 0
    enemy.vz = 0
    enemy.state = 'windup'
    enemy.stateTimer = enemy.isBoss ? 0.44 : 0.28
    return
  }

  // Small troll leaping lunge
  if (enemy.archetype === 'troll' && enemy.y === 0 && dist < 170 && dist > 60 && rng.chance(dt * 1.4)) {
    enemy.vy = 320
    enemy.vx = Math.sign(dx || 1) * enemy.speed * 1.35
    enemy.vz = Math.sign(dz) * enemy.speed * 0.5
    return
  }

  // Smooth chase with Z-alignment
  const targetOffsetX = dx >= 0 ? -engageX * 0.72 : engageX * 0.72
  const moveDx = target.x + targetOffsetX - enemy.x
  const moveDz = target.z - enemy.z
  const len = Math.hypot(moveDx, moveDz) || 1
  enemy.vx = (moveDx / len) * enemy.speed
  enemy.vz = (moveDz / len) * enemy.speed * 0.85
}

function startBossSpecial(enemy: Enemy, target: Fighter, ctx: EnemyAiContext): void {
  const { rng } = ctx
  enemy.facing = target.x >= enemy.x ? 1 : -1
  enemy.state = 'special_windup'
  enemy.telegraphX = target.x
  enemy.telegraphZ = clampZ(target.z)

  switch (enemy.archetype) {
    case 'boss_war_captain':
      enemy.bossAction = rng.chance(0.55) ? 'shield_rush' : 'rally_cry'
      enemy.stateTimer = 0.55
      enemy.telegraphRadius = 65
      enemy.specialCooldown = 4.2
      break

    case 'boss_barbehemoth':
      enemy.bossAction =
        enemy.bossPhase >= 2 && rng.chance(0.45) ? 'drum_summon' : 'club_quake'
      enemy.stateTimer = 0.7
      enemy.telegraphRadius = 115
      enemy.specialCooldown = enemy.bossPhase >= 2 ? 3.2 : 4.2
      break

    case 'boss_troll_mother':
      enemy.bossAction = rng.chance(0.5) ? 'spawn_trolls' : 'marsh_charge'
      enemy.stateTimer = 0.62
      enemy.telegraphRadius = 90
      enemy.specialCooldown = 3.8
      break

    case 'boss_catfish':
      enemy.bossAction = rng.chance(0.55) ? 'hairball_barrage' : 'raft_lunge'
      enemy.stateTimer = 0.58
      enemy.telegraphRadius = 88
      enemy.specialCooldown = 3.5
      break

    case 'boss_cyclops':
      enemy.bossAction = rng.chance(0.5) ? 'lava_vents' : 'boulder_toss'
      enemy.stateTimer = 0.65
      enemy.telegraphRadius = 95
      enemy.specialCooldown = 3.4
      break

    case 'boss_frost_sovereign':
      enemy.bossAction = rng.chance(0.4)
        ? 'ice_teleport'
        : rng.chance(0.55)
          ? 'ice_spike_line'
          : 'icicle_fan'
      enemy.stateTimer = 0.5
      enemy.telegraphRadius = 95
      enemy.specialCooldown = 3.1
      break

    case 'boss_necromancer':
      enemy.bossAction = rng.chance(0.45) ? 'raise_skeletons' : 'skull_barrage'
      enemy.stateTimer = 0.58
      enemy.telegraphRadius = 90
      enemy.specialCooldown = 3.4
      break

    case 'boss_crystal_wizard':
      // Authentic Castle Crashers Evil Wizard Blue (Magic-Only) / Red (Melee-Only) bubble toggle in Phase 2/3!
      if (enemy.bossPhase >= 2) {
        enemy.elementalShield =
          enemy.elementalShield === 'magic_only' ? 'melee_only' : 'magic_only'
      } else {
        enemy.elementalShield = 'none'
      }
      enemy.bossAction =
        enemy.bossPhase >= 3
          ? 'crystal_storm'
          : enemy.bossPhase === 2
            ? rng.chance(0.5)
              ? 'aerial_orbs'
              : 'crystal_beam'
            : 'crystal_beam'
      enemy.stateTimer = 0.55
      enemy.telegraphRadius = 105
      enemy.specialCooldown = enemy.bossPhase >= 3 ? 2.5 : 3.2
      break

    default:
      enemy.state = 'chase'
      enemy.specialCooldown = 4
  }
}

function executeBossSpecial(enemy: Enemy, target: Fighter, ctx: EnemyAiContext): void {
  const { rng } = ctx
  const aliveNonBoss = ctx.enemies.filter((e) => !e.isBoss && e.state !== 'dead').length

  switch (enemy.bossAction) {
    case 'shield_rush':
      enemy.vx = enemy.facing * 440
      ctx.onEnemyStrike(enemy, 110, 56, 1.35, 220)
      break

    case 'rally_cry':
      if (aliveNonBoss < 4) {
        ctx.spawnEnemy('barbarian', Math.min(ctx.maxX - 40, enemy.x + 90), clampZ(enemy.z - 35))
        ctx.spawnEnemy('fresh_barbarian', Math.max(ctx.minX + 40, enemy.x - 90), clampZ(enemy.z + 35))
      }
      break

    case 'club_quake':
      ctx.onEnemyStrike(enemy, 145, 78, 1.45, 280)
      for (let i = 0; i < (enemy.bossPhase >= 2 ? 3 : 2); i++) {
        ctx.spawnHazard({
          kind: 'catapult_ring',
          ownerTeam: -1,
          x: Math.max(ctx.minX + 60, Math.min(ctx.maxX - 60, target.x + rng.range(-120, 120))),
          z: clampZ(target.z + rng.range(-55, 55)),
          radius: 68,
          telegraphTimer: 0.95,
          activeTimer: 0.25,
          damage: enemy.damage + 4,
          triggered: false,
        })
      }
      break

    case 'drum_summon':
      if (aliveNonBoss < 5) {
        ctx.spawnEnemy('barbarian', Math.max(ctx.minX + 40, enemy.x - 130), clampZ(Z_MIN + 40))
        ctx.spawnEnemy('fresh_barbarian', Math.min(ctx.maxX - 40, enemy.x + 130), clampZ(Z_MAX - 40))
      }
      ctx.onEnemyStrike(enemy, 125, 70, 1.2, 240)
      break

    case 'spawn_trolls':
      if (aliveNonBoss < 6) {
        for (let i = 0; i < 3; i++) {
          ctx.spawnEnemy(
            'troll',
            Math.max(ctx.minX + 40, Math.min(ctx.maxX - 40, enemy.x + rng.range(-110, 110))),
            clampZ(enemy.z + rng.range(-50, 50)),
          )
        }
      }
      break

    case 'marsh_charge':
      enemy.vx = enemy.facing * 430
      ctx.onEnemyStrike(enemy, 130, 68, 1.35, 250)
      break

    case 'hairball_barrage':
      for (let i = -1; i <= 1; i++) {
        ctx.spawnProjectile({
          ownerId: enemy.id,
          team: -1,
          kind: 'hairball',
          x: enemy.x + enemy.facing * 45,
          y: 38,
          z: clampZ(enemy.z + i * 28),
          vx: enemy.facing * 320,
          vy: 140,
          vz: i * 55,
          radius: 22,
          damage: enemy.damage,
          life: 2.5,
          maxLife: 2.5,
          color: '#a16207',
          pierce: false,
          hitIds: [],
        })
      }
      break

    case 'raft_lunge':
      enemy.vx = enemy.facing * 480
      enemy.vy = 200
      ctx.onEnemyStrike(enemy, 145, 72, 1.4, 240)
      break

    case 'lava_vents':
      for (const f of ctx.fighters) {
        if (f.state === 'downed') continue
        ctx.spawnHazard({
          kind: 'lava_vent',
          ownerTeam: -1,
          x: f.x,
          z: clampZ(f.z),
          radius: 64,
          telegraphTimer: 0.9,
          activeTimer: 0.35,
          damage: enemy.damage + 5,
          element: 'flame',
          triggered: false,
        })
      }
      break

    case 'boulder_toss':
      for (let i = 0; i < 2; i++) {
        ctx.spawnProjectile({
          ownerId: enemy.id,
          team: -1,
          kind: 'lava_rock',
          x: enemy.x + enemy.facing * 35,
          y: 65,
          z: enemy.z,
          vx: enemy.facing * (300 + i * 90),
          vy: 230,
          vz: rng.range(-45, 45),
          radius: 24,
          damage: enemy.damage + 3,
          element: 'flame',
          life: 2.4,
          maxLife: 2.4,
          color: '#f97316',
          pierce: false,
          hitIds: [],
        })
      }
      break

    case 'ice_teleport': {
      const destX = Math.max(
        ctx.minX + 80,
        Math.min(ctx.maxX - 80, target.x + (target.x > enemy.x ? 150 : -150)),
      )
      const destZ = clampZ(rng.range(Z_MIN + 25, Z_MAX - 25))
      enemy.x = destX
      enemy.z = destZ
      ctx.spawnHazard({
        kind: 'ice_nova',
        ownerTeam: -1,
        x: enemy.x,
        z: enemy.z,
        radius: 95,
        telegraphTimer: 0.65,
        activeTimer: 0.3,
        damage: enemy.damage,
        element: 'frost',
        triggered: false,
      })
      break
    }

    case 'ice_spike_line': {
      // Iconic Frost King tracking line of delayed floor ice spikes + ceiling icicles
      const stepDx = Math.sign(target.x - enemy.x || enemy.facing) * 86
      for (let i = 1; i <= 4; i++) {
        ctx.spawnHazard({
          kind: 'ice_nova',
          ownerTeam: -1,
          x: Math.max(ctx.minX + 40, Math.min(ctx.maxX - 40, enemy.x + stepDx * i)),
          z: clampZ(enemy.z + ((target.z - enemy.z) * i) / 4),
          radius: 52,
          telegraphTimer: 0.42 + i * 0.2,
          activeTimer: 0.3,
          damage: enemy.damage,
          element: 'frost',
          triggered: false,
        })
      }
      break
    }

    case 'icicle_fan':
      for (let i = -2; i <= 2; i++) {
        ctx.spawnProjectile({
          ownerId: enemy.id,
          team: -1,
          kind: 'ice_shard',
          x: enemy.x + enemy.facing * 32,
          y: 35,
          z: enemy.z,
          vx: enemy.facing * 360,
          vy: 0,
          vz: i * 55,
          radius: 16,
          damage: enemy.damage - 2,
          element: 'frost',
          life: 2.2,
          maxLife: 2.2,
          color: '#67e8f9',
          pierce: false,
          hitIds: [],
        })
      }
      break

    case 'raise_skeletons':
      if (aliveNonBoss < 5) {
        ctx.spawnEnemy('skeleton', Math.max(ctx.minX + 45, enemy.x - 105), clampZ(enemy.z - 35))
        ctx.spawnEnemy('skeleton', Math.min(ctx.maxX - 45, enemy.x + 105), clampZ(enemy.z + 35))
      }
      break

    case 'skull_barrage':
      for (let i = -1; i <= 1; i++) {
        ctx.spawnProjectile({
          ownerId: enemy.id,
          team: -1,
          kind: 'necro_skull',
          x: enemy.x + enemy.facing * 30,
          y: 42,
          z: enemy.z,
          vx: enemy.facing * 350,
          vy: 0,
          vz: i * 70,
          radius: 18,
          damage: enemy.damage,
          element: 'necro',
          life: 2.4,
          maxLife: 2.4,
          color: '#c084fc',
          pierce: false,
          hitIds: [],
        })
      }
      break

    case 'crystal_beam':
      for (let i = 0; i < 3; i++) {
        ctx.spawnHazard({
          kind: 'crystal_beam',
          ownerTeam: -1,
          x: Math.max(ctx.minX + 60, Math.min(ctx.maxX - 60, target.x + (i - 1) * 95)),
          z: clampZ(target.z + rng.range(-30, 30)),
          radius: 58,
          telegraphTimer: 0.78,
          activeTimer: 0.35,
          damage: enemy.damage + 4,
          element: 'storm',
          triggered: false,
        })
      }
      break

    case 'aerial_orbs':
      enemy.vy = 320
      for (let i = -2; i <= 2; i++) {
        ctx.spawnProjectile({
          ownerId: enemy.id,
          team: -1,
          kind: 'crystal_orb',
          x: enemy.x,
          y: 85,
          z: enemy.z,
          vx: enemy.facing * 320,
          vy: -40,
          vz: i * 65,
          radius: 18,
          damage: enemy.damage,
          element: 'storm',
          life: 2.4,
          maxLife: 2.4,
          color: '#f472b6',
          pierce: false,
          hitIds: [],
        })
      }
      break

    case 'crystal_storm':
      for (let i = 0; i < 4; i++) {
        ctx.spawnHazard({
          kind: 'crystal_beam',
          ownerTeam: -1,
          x: Math.max(ctx.minX + 60, Math.min(ctx.maxX - 60, ctx.cameraX + rng.range(120, 840))),
          z: clampZ(rng.range(Z_MIN + 20, Z_MAX - 20)),
          radius: 62,
          telegraphTimer: 0.75,
          activeTimer: 0.35,
          damage: enemy.damage + 5,
          element: 'storm',
          triggered: false,
        })
      }
      enemy.vx = enemy.facing * 360
      ctx.onEnemyStrike(enemy, 120, 62, 1.35, 240)
      break
  }
}
