import { describe, expect, it } from 'bun:test'
import { Z_MAX, Z_MIN } from '../src/game/engine/combat'
import { GameSimulation } from '../src/game/engine/simulation'
import { createDefaultProfile } from '../src/game/profile'

describe('Knightfall Smart Bot Co-op, Revives, Food Sharing & Arena Simulation', () => {
  it('completes Chapter 1 (Drawbridge Siege + War Captain + Crown Kiss-Off) with 4 headless bots without stalling or OOB', () => {
    const sim = new GameSimulation({
      mode: 'coop',
      chapterId: 'ch1',
      seed: 12345,
      includeBots: true,
      humanSlots: [],
      headless: true,
    })

    // Give bots comfortable starter stats for full chapter clear test
    for (const f of sim.fighters) {
      f.stats = { str: 6, mag: 6, def: 6, agi: 5 }
      f.maxHp = 260
      f.hp = 260
    }

    let sawCrownBrawl = false
    for (let t = 0; t < 18_000; t++) {
      sim.step(1 / 30)
      if (sim.phase === 'crown_brawl') sawCrownBrawl = true
      // Verify zero OOB on every tick
      for (const f of sim.fighters) {
        expect(f.x).toBeGreaterThanOrEqual(0)
        expect(f.x).toBeLessThanOrEqual(sim.chapter.length)
        expect(f.z).toBeGreaterThanOrEqual(Z_MIN)
        expect(f.z).toBeLessThanOrEqual(Z_MAX)
      }
      if (sim.phase === 'victory' || sim.phase === 'defeat') break
    }

    expect(sim.phase).toBe('victory')
    expect(sawCrownBrawl).toBe(true)
    const kpis = sim.getBotKpis()
    expect(kpis.length).toBe(4)
    expect(kpis.reduce((sum, k) => sum + k.damageDealt, 0)).toBeGreaterThan(500)
    expect(kpis.reduce((sum, k) => sum + k.bossDamage, 0)).toBeGreaterThan(150)
  })

  it('completes Chapter 2 (Barbarian War Camp + The Barbehemoth) with 4 headless bots cleanly', () => {
    const sim = new GameSimulation({
      mode: 'coop',
      chapterId: 'ch2',
      seed: 67890,
      includeBots: true,
      humanSlots: [],
      headless: true,
    })

    for (const f of sim.fighters) {
      f.stats = { str: 8, mag: 8, def: 8, agi: 6 }
      f.maxHp = 320
      f.hp = 320
    }

    for (let t = 0; t < 20_000; t++) {
      sim.step(1 / 30)
      if (sim.phase === 'victory' || sim.phase === 'defeat') break
    }

    expect(sim.phase).toBe('victory')
    const totalBossDmg = sim.getBotKpis().reduce((s, k) => s + k.bossDamage, 0)
    expect(totalBossDmg).toBeGreaterThan(400)
  })

  it('prioritizes CPR revival of downed human teammate and shares healing food when human HP < 35%', () => {
    const profile = createDefaultProfile('human_1', 'player_one')
    const sim = new GameSimulation({
      mode: 'coop',
      chapterId: 'ch1',
      seed: 999,
      profile,
      includeBots: true,
      headless: true,
    })

    sim.enemies = [] // quiet clearing so bots rush straight to revive
    const human = sim.getLocalHuman()!
    human.hp = 0
    human.state = 'downed'
    human.x = 320
    human.z = 380

    let revived = false
    for (let t = 0; t < 360; t++) {
      sim.step(1 / 30)
      if (human.state !== 'downed' && human.hp > 0) {
        revived = true
        break
      }
    }
    expect(revived).toBe(true)
    const revivesTotal = sim.getBotKpis().reduce((s, k) => s + k.revives, 0)
    expect(revivesTotal).toBeGreaterThanOrEqual(1)

    // Food sharing test: human < 35% HP, healthy bot near drumstick leaves it alone
    human.hp = Math.round(human.maxHp * 0.25)
    human.x = 120
    const bot = sim.fighters.find((f) => !f.isHuman)!
    bot.hp = bot.maxHp
    bot.x = 400
    bot.z = 380
    sim.pickups = [
      {
        id: 'food_share_1',
        kind: 'drumstick',
        x: 450,
        y: 0,
        z: 380,
        vx: 0,
        vy: 0,
        value: 50,
        life: 20,
        bobPhase: 0,
      },
    ]

    for (let t = 0; t < 45; t++) sim.step(1 / 30)
    // Drumstick remains available for low-HP human!
    expect(sim.pickups.some((p) => p.id === 'food_share_1')).toBe(true)
  })

  it('resolves a 4-bot Arena FFA brawl to a decisive winner', () => {
    const sim = new GameSimulation({
      mode: 'arena_ffa',
      seed: 31415,
      includeBots: true,
      humanSlots: [],
      headless: true,
    })

    for (let t = 0; t < 6000; t++) {
      sim.step(1 / 30)
      if (sim.phase === 'victory' || sim.phase === 'defeat') break
    }

    expect(['victory', 'defeat']).toContain(sim.phase)
    const alive = sim.fighters.filter((f) => f.state !== 'downed' && f.hp > 0)
    expect(alive.length).toBeLessThanOrEqual(1)
  })
})
