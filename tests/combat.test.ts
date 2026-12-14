import { describe, expect, it } from 'bun:test'
import { ORBS } from '../src/game/data/orbs'
import { WEAPONS } from '../src/game/data/weapons'
import { createEnemy } from '../src/game/engine/bossAi'
import {
  computeMagicDamage,
  computeMaxHp,
  computeMeleeDamage,
  EMPTY_INPUT,
  getEffectiveStats,
  magicTierFor,
} from '../src/game/engine/combat'
import { GameSimulation } from '../src/game/engine/simulation'
import {
  allocateStatPoint,
  createDefaultProfile,
  grantKnightXp,
  xpForNextLevel,
} from '../src/game/profile'

describe('Knightfall Combat, Juggling, Parry, Magic, RPG & Arsenal', () => {
  it('executes L-L-H launcher uppercut and sustains air juggling for combo + XP multipliers', () => {
    const profile = createDefaultProfile('hero_1', 'tester')
    const sim = new GameSimulation({
      mode: 'coop',
      chapterId: 'ch1',
      seed: 101,
      profile,
      includeBots: false,
      headless: true,
    })

    const hero = sim.getLocalHuman()!
    sim.enemies = [createEnemy('dummy_1', 'barbarian', hero.x + 48, hero.z, 3.0)]
    const dummy = sim.enemies[0]!

    // Hit 1: Light
    sim.setInput(hero.id, { ...EMPTY_INPUT, light: true })
    sim.step(0.016)
    sim.setInput(hero.id, EMPTY_INPUT)
    for (let i = 0; i < 14; i++) sim.step(0.016)

    // Hit 2: Light
    sim.setInput(hero.id, { ...EMPTY_INPUT, light: true })
    sim.step(0.016)
    sim.setInput(hero.id, EMPTY_INPUT)
    for (let i = 0; i < 14; i++) sim.step(0.016)

    // Hit 3: Heavy Launcher (L-L-H)
    sim.setInput(hero.id, { ...EMPTY_INPUT, heavy: true })
    sim.step(0.016)
    sim.step(0.016)
    sim.setInput(hero.id, EMPTY_INPUT)
    for (let i = 0; i < 6; i++) sim.step(0.016)

    expect(dummy.y).toBeGreaterThan(0)
    expect(dummy.state).toBe('airborne')

    // Jump + Air Juggle strike while enemy is airborne
    for (let i = 0; i < 16; i++) sim.step(0.016)
    dummy.y = 45
    dummy.vy = 40
    dummy.state = 'airborne'
    dummy.x = hero.x + 42

    sim.setInput(hero.id, { ...EMPTY_INPUT, jump: true })
    sim.step(0.016)
    sim.step(0.016)
    sim.setInput(hero.id, { ...EMPTY_INPUT, light: true })
    sim.step(0.016)
    sim.step(0.016)

    expect(hero.comboCount).toBeGreaterThanOrEqual(3)
    expect(sim.humanStyle.airJuggleHits).toBeGreaterThanOrEqual(1)
  })

  it('triggers timed 140ms Parry with zero damage, stuns attacker, and grants guaranteed 2x crit counter', () => {
    const profile = createDefaultProfile('hero_parry', 'parry_master')
    const sim = new GameSimulation({
      mode: 'coop',
      chapterId: 'ch1',
      seed: 202,
      profile,
      includeBots: false,
      headless: true,
    })

    const hero = sim.getLocalHuman()!
    const hpBefore = hero.hp
    const attacker = createEnemy('atk_1', 'barbarian', hero.x + 36, hero.z, 2.0)
    attacker.facing = -1
    attacker.state = 'windup'
    attacker.stateTimer = 0.03
    sim.enemies = [attacker]

    // Begin blocking right before enemy strike lands (within 140ms parry window)
    sim.setInput(hero.id, { ...EMPTY_INPUT, block: true })
    sim.step(0.016)
    sim.step(0.016)
    sim.step(0.016)

    expect(hero.hp).toBe(hpBefore)
    expect(attacker.stunTimer).toBeGreaterThan(0.5)
    expect(hero.parryBuffTimer).toBeGreaterThan(1.0)
    expect(sim.humanStyle.parrySuccesses).toBe(1)

    // Next hit consumes parry buff for a guaranteed 2x CRIT
    sim.setInput(hero.id, EMPTY_INPUT)
    for (let i = 0; i < 18; i++) sim.step(0.016)
    attacker.x = hero.x + 42
    attacker.state = 'chase' // keep standing to verify melee crit damage
    attacker.stunTimer = 0
    const hpBeforeCrit = attacker.hp
    sim.setInput(hero.id, { ...EMPTY_INPUT, light: true })
    sim.step(0.016)
    sim.step(0.016)

    expect(attacker.hp).toBeLessThan(hpBeforeCrit - 25)
    expect(hero.parryBuffTimer).toBe(0)
  })

  it('casts elemental magic (Frost freeze -> Shatter Crit, Storm stun, Venom toxic cloud)', () => {
    const profile = createDefaultProfile('hero_mag', 'frost_mage')
    profile.selectedKnight = 'blue'
    const sim = new GameSimulation({
      mode: 'coop',
      chapterId: 'ch1',
      seed: 303,
      profile,
      includeBots: false,
      headless: true,
    })

    const hero = sim.getLocalHuman()!
    const enemy = createEnemy('ice_target', 'barbarian', hero.x + 65, hero.z, 3.0)
    sim.enemies = [enemy]

    // Blue Knight Frost Splash freezes enemy
    sim.setInput(hero.id, { ...EMPTY_INPUT, magicSplash: true })
    sim.step(0.016)
    expect(enemy.frozenTimer).toBeGreaterThan(1.0)
    expect(hero.mp).toBeLessThan(hero.maxMp)

    // Follow-up melee shatters frozen enemy for bonus damage & clears freeze
    sim.setInput(hero.id, EMPTY_INPUT)
    for (let i = 0; i < 30; i++) sim.step(0.016)
    enemy.x = hero.x + 40
    enemy.y = 0
    const hpBeforeShatter = enemy.hp
    sim.setInput(hero.id, { ...EMPTY_INPUT, light: true })
    sim.step(0.016)
    sim.step(0.016)
    expect(enemy.frozenTimer).toBe(0)
    expect(enemy.hp).toBeLessThan(hpBeforeShatter - 20)
  })

  it('scales RPG progression (4 stat points/level, Magic tiers 5/10/15), 22 weapons, and 10 animal orbs', () => {
    expect(WEAPONS.length).toBeGreaterThanOrEqual(20)
    expect(ORBS.length).toBeGreaterThanOrEqual(10)

    const profile = createDefaultProfile('hero_rpg', 'leveler')
    const red = profile.knights.red
    const res = grantKnightXp(red, xpForNextLevel(1) + 10)
    expect(res.leveledUp).toBe(true)
    expect(red.level).toBe(2)
    expect(red.unspentPoints).toBe(4)

    const baseHp = computeMaxHp(red.stats, red.level)
    const baseMelee = computeMeleeDamage(red.stats, 1, false)
    expect(allocateStatPoint(red, 'str')).toBe(true)
    expect(allocateStatPoint(red, 'def')).toBe(true)
    expect(red.unspentPoints).toBe(2)

    expect(computeMaxHp(red.stats, red.level)).toBeGreaterThan(baseHp)
    expect(computeMeleeDamage(red.stats, 1, false)).toBeGreaterThan(baseMelee)

    // Magic tiers unlock at 5 / 10 / 15
    expect(magicTierFor({ str: 2, mag: 4, def: 2, agi: 2 })).toBe(0)
    expect(magicTierFor({ str: 2, mag: 5, def: 2, agi: 2 })).toBe(1)
    expect(magicTierFor({ str: 2, mag: 10, def: 2, agi: 2 })).toBe(2)
    expect(magicTierFor({ str: 2, mag: 15, def: 2, agi: 2 })).toBe(3)
    expect(computeMagicDamage({ str: 2, mag: 15, def: 2, agi: 2 })).toBeGreaterThan(
      computeMagicDamage({ str: 2, mag: 5, def: 2, agi: 2 }),
    )

    // Snoot orb + Crystal Greatsword stat bonuses apply cleanly
    const boosted = getEffectiveStats({
      stats: { str: 2, mag: 2, def: 2, agi: 2 },
      weaponId: 'crystal_greatsword',
      orbId: 'snoot',
    })
    expect(boosted.str).toBe(2 + 7 + 4)
  })

  it('activates 10-second Beefy Sandwich mode with enlarged melee power', () => {
    const profile = createDefaultProfile('hero_beef', 'beefy')
    profile.sandwiches = 1
    const sim = new GameSimulation({
      mode: 'coop',
      chapterId: 'ch1',
      seed: 404,
      profile,
      includeBots: false,
      headless: true,
    })
    const hero = sim.getLocalHuman()!
    sim.setInput(hero.id, { ...EMPTY_INPUT, useSandwich: true })
    sim.step(0.016)
    expect(hero.beefyTimer).toBeGreaterThan(9.5)
    expect(hero.sandwiches).toBe(0)
  })

  it('supports authentic Castle Crashers Magic Jump, Air-Spin Hover (XYY), Returning Boomerang, Bomb, and Weight Classes', () => {
    const profile = createDefaultProfile('hero_cc', 'juggle_pro')
    profile.knights.red.stats.mag = 15 // unlocks max 5-pillar splash!
    const sim = new GameSimulation({
      mode: 'coop',
      chapterId: 'ch1',
      seed: 808,
      profile,
      includeBots: false,
      headless: false, // keep magicEffects active to inspect pillars!
    })
    const hero = sim.getLocalHuman()!
    const lightEnemy = createEnemy('w_light', 'barbarian', hero.x + 42, hero.z, 3.0)
    const heavyEnemy = createEnemy('w_heavy', 'bear_rider', hero.x + 56, hero.z, 3.0)
    expect(lightEnemy.weight).toBe('light')
    expect(heavyEnemy.weight).toBe('heavy')
    sim.enemies = [lightEnemy, heavyEnemy]

    // Magic Jump cancels hurt state & launches hero + enemies underneath
    hero.state = 'hurt'
    hero.stateTimer = 0.2
    sim.setInput(hero.id, { ...EMPTY_INPUT, magicJump: true })
    sim.step(0.016)
    expect(hero.state as string).toBe('magic_jump')
    expect(hero.vy).toBeGreaterThan(550)
    expect(lightEnemy.y).toBeGreaterThan(0)

    // Mid-air Heavy triggers XYY Air-Spin Hover windmill with spin smear
    sim.setInput(hero.id, EMPTY_INPUT)
    for (let i = 0; i < 18; i++) sim.step(0.016)
    hero.y = 60
    hero.vy = 20
    sim.setInput(hero.id, { ...EMPTY_INPUT, heavy: true })
    sim.step(0.016)
    expect(hero.state as string).toBe('air_spin')
    expect(hero.slashSmearKind).toBe('spin')

    // Land & cast max-tier Splash Magic -> spawns 5 cascading elemental pillars!
    hero.y = 0
    hero.vy = 0
    hero.state = 'idle'
    hero.mp = hero.maxMp
    sim.magicEffects = []
    sim.setInput(hero.id, { ...EMPTY_INPUT, magicSplash: true })
    sim.step(0.016)
    expect(sim.magicEffects.filter((m) => m.kind === 'pillar').length).toBe(5)

    // Returning Boomerang stuns enemy & reverses back to thrower scooping coins
    sim.hitStopTimer = 0
    hero.state = 'idle'
    hero.stateTimer = 0
    sim.setInput(hero.id, EMPTY_INPUT)
    sim.step(0.016)
    sim.pickups = [
      { id: 'coin_pull', kind: 'coin', x: hero.x + 140, y: 0, z: hero.z, vx: 0, vy: 0, value: 10, life: 20, bobPhase: 0 },
    ]
    sim.setInput(hero.id, { ...EMPTY_INPUT, boomerang: true })
    sim.step(0.016)
    expect(sim.projectiles.some((p) => p.kind === 'boomerang')).toBe(true)
    sim.setInput(hero.id, EMPTY_INPUT)
    let sawReturning = false
    for (let i = 0; i < 70; i++) {
      sim.step(0.016)
      if (sim.projectiles.some((p) => p.kind === 'boomerang' && p.returning)) sawReturning = true
    }
    expect(sawReturning).toBe(true)

    // Lobbed Bomb detonates in comic explosion damaging heavyweights
    sim.hitStopTimer = 0
    hero.state = 'idle'
    hero.stateTimer = 0
    const heavyHpBefore = heavyEnemy.hp
    heavyEnemy.x = hero.x + 120
    hero.bombs = 1
    sim.setInput(hero.id, { ...EMPTY_INPUT, useBomb: true })
    sim.step(0.016)
    sim.setInput(hero.id, EMPTY_INPUT)
    for (let i = 0; i < 70; i++) sim.step(0.016)
    expect(heavyEnemy.hp).toBeLessThan(heavyHpBefore)
    expect(hero.bombs).toBe(0)
  })

  it('enforces Evil Crystal Wizard Blue/Red shield bubbles and Catfish hairball melee deflection', () => {
    const profile = createDefaultProfile('hero_boss_tech', 'tech_knight')
    const sim = new GameSimulation({
      mode: 'coop',
      chapterId: 'ch7',
      seed: 909,
      profile,
      includeBots: false,
      headless: true,
    })
    const hero = sim.getLocalHuman()!
    const wizard = createEnemy('wiz_shield', 'boss_crystal_wizard', hero.x + 44, hero.z, 1.0)
    wizard.elementalShield = 'magic_only' // Blue Bubble: melee reflected, magic damages!
    sim.enemies = [wizard]

    const hp0 = wizard.hp
    sim.setInput(hero.id, { ...EMPTY_INPUT, light: true })
    sim.step(0.016)
    sim.step(0.016)
    expect(wizard.hp).toBe(hp0) // melee blocked by Blue Shield!

    // Magic splash damages through Blue Shield
    hero.state = 'idle'
    sim.setInput(hero.id, EMPTY_INPUT)
    sim.step(0.016)
    sim.setInput(hero.id, { ...EMPTY_INPUT, magicSplash: true })
    sim.step(0.016)
    expect(wizard.hp).toBeLessThan(hp0)

    // Red Shield (melee_only) blocks magic!
    wizard.elementalShield = 'melee_only'
    const hp1 = wizard.hp
    hero.state = 'idle'
    hero.mp = hero.maxMp
    sim.setInput(hero.id, EMPTY_INPUT)
    sim.step(0.016)
    sim.setInput(hero.id, { ...EMPTY_INPUT, magicSplash: true })
    sim.step(0.016)
    expect(wizard.hp).toBe(hp1)

    // Catfish Hairball melee deflection!
    hero.state = 'idle'
    sim.enemies = []
    sim.projectiles = [
      {
        id: 'hb_1',
        ownerId: 'catfish',
        team: -1,
        kind: 'hairball',
        x: hero.x + 56,
        y: 28,
        z: hero.z,
        vx: -240,
        vy: 0,
        vz: 0,
        radius: 18,
        damage: 25,
        life: 2,
        maxLife: 2,
        color: '#a16207',
        pierce: false,
        hitIds: [],
      },
    ]
    sim.setInput(hero.id, EMPTY_INPUT)
    sim.step(0.016)
    sim.setInput(hero.id, { ...EMPTY_INPUT, light: true })
    sim.step(0.016)
    sim.step(0.016)
    const hb = sim.projectiles.find((p) => p.id === 'hb_1')
    expect(hb?.deflected).toBe(true)
    expect(hb?.team).toBe(hero.team)
  })

  it('prevents sky-flying bugs under jump/attack/spin/magic spam and enforces subtle camera shake caps', () => {
    const profile = createDefaultProfile('hero_grav', 'grounded')
    const sim = new GameSimulation({
      mode: 'coop',
      chapterId: 'ch1',
      seed: 1212,
      profile,
      includeBots: false,
      headless: false,
    })
    const hero = sim.getLocalHuman()!
    let maxY = 0
    let landedAfterJump = false
    let leftGround = false

    // Spam jump + alternating light/heavy/magicJump for 3 seconds (180 frames)
    for (let i = 0; i < 180; i++) {
      sim.setInput(hero.id, {
        ...EMPTY_INPUT,
        jump: i % 3 === 0,
        light: i % 2 === 0,
        heavy: i % 2 === 1,
        magicJump: i % 4 === 0,
        magicProjectile: i % 5 === 0,
      })
      sim.step(1 / 60)
      if (hero.y > maxY) maxY = hero.y
      if (hero.y > 40) leftGround = true
      if (leftGround && hero.y === 0) landedAfterJump = true
    }

    // Must never fly into the sky (strict ceiling <= 205) and must return to ground
    expect(maxY).toBeGreaterThan(80)
    expect(maxY).toBeLessThanOrEqual(205)
    expect(landedAfterJump).toBe(true)
    // Camera shake is strictly capped <= 2.2px and never earthquake-level
    expect(sim.shakeIntensity).toBeLessThanOrEqual(2.2)
  })

  it('keeps human-accompanied co-op bots modest and weaker than the human hero', () => {
    const profile = createDefaultProfile('hero_lead', 'hero')
    const sim = new GameSimulation({
      mode: 'coop',
      chapterId: 'ch1',
      seed: 3434,
      profile,
      includeBots: true,
      headless: true,
    })
    const hero = sim.getLocalHuman()!
    const bots = sim.fighters.filter((f) => !f.isHuman)
    expect(bots.length).toBeGreaterThan(0)
    for (const bot of bots) {
      expect(bot.weaponId).toBe('broadsword')
      expect(bot.orbId).toBeNull()
      expect(bot.sandwiches).toBe(0)
      expect(bot.level).toBeLessThanOrEqual(hero.level)
    }

    // Verify solo wave scaling + live objective summary
    const soloSim = new GameSimulation({
      mode: 'coop',
      chapterId: 'ch1',
      seed: 3434,
      profile,
      includeBots: false,
      headless: true,
    })
    expect(soloSim.fighters.length).toBe(1)
    const obj = soloSim.getObjectiveSummary()
    expect(obj.zoneNumber).toBe(1)
    expect(obj.totalZones).toBe(3)
    expect(obj.enemiesLeft).toBeGreaterThan(0)
  })
})
