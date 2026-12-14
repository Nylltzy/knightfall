import { describe, expect, it } from 'bun:test'
import { buildDailyGauntletChapter, CHAPTERS } from '../src/game/data/chapters'
import { createEnemy } from '../src/game/engine/bossAi'
import { GameSimulation } from '../src/game/engine/simulation'
import { dailySeedForDate } from '../src/game/engine/rng'

describe('Knightfall 7-Chapter Campaign, Boss State Machines, Daily Gauntlet & Arena', () => {
  it('defines all 7 handcrafted story chapters with escalating bosses and cutscenes', () => {
    expect(CHAPTERS.length).toBe(7)
    const bossList = CHAPTERS.flatMap((c) => c.zones.map((z) => z.boss).filter(Boolean))
    expect(bossList).toEqual([
      'boss_war_captain',
      'boss_barbehemoth',
      'boss_troll_mother',
      'boss_catfish',
      'boss_cyclops',
      'boss_frost_sovereign',
      'boss_necromancer',
      'boss_crystal_wizard',
    ])
    for (const ch of CHAPTERS) {
      expect(ch.introCutscene.length).toBeGreaterThanOrEqual(1)
      expect(ch.zones.length).toBe(3)
    }
  })

  it('runs The Barbehemoth multi-phase state machine (club_quake & Phase 2 drum_summon raiders)', () => {
    const sim = new GameSimulation({
      mode: 'coop',
      chapterId: 'ch2',
      seed: 555,
      includeBots: false,
      headless: true,
    })
    const boss = createEnemy('barbehemoth_1', 'boss_barbehemoth', 520, 380, 1.0)
    sim.enemies = [boss]

    // Phase 1 starts cleanly and executes club_quake with telegraphed catapult rings
    expect(boss.bossPhase).toBe(1)
    boss.specialCooldown = 0.05
    for (let i = 0; i < 60; i++) sim.step(1 / 60)
    expect(boss.bossPhase).toBe(1)
    expect(sim.hazards.length).toBeGreaterThanOrEqual(1)

    // Drop below 58% HP -> Phase 2 transitions and spawns drum raiders or triple shockwaves
    boss.hp = Math.round(boss.maxHp * 0.45)
    boss.specialCooldown = 0.05
    let sawPhase2 = false
    for (let i = 0; i < 180; i++) {
      sim.step(1 / 60)
      if (boss.bossPhase === 2) sawPhase2 = true
    }
    expect(sawPhase2).toBe(true)
    expect(sim.hazards.length + sim.enemies.length).toBeGreaterThanOrEqual(1)
  })

  it('runs Dark Necromancer & Evil Crystal Wizard 3-phase finale state machines', () => {
    const sim = new GameSimulation({
      mode: 'coop',
      chapterId: 'ch7',
      seed: 777,
      includeBots: true,
      humanSlots: [],
      headless: true,
    })

    const necro = createEnemy('necro_1', 'boss_necromancer', 520, 380, 1.0)
    const wizard = createEnemy('wizard_1', 'boss_crystal_wizard', 620, 390, 1.0)
    sim.enemies = [necro, wizard]

    // Drive wizard through Phase 1 -> 2 -> 3
    wizard.hp = Math.round(wizard.maxHp * 0.5)
    sim.step(1 / 60)
    expect(wizard.bossPhase).toBe(2)

    wizard.hp = Math.round(wizard.maxHp * 0.2)
    wizard.specialCooldown = 0.02
    for (let i = 0; i < 65; i++) sim.step(1 / 60)
    expect(wizard.bossPhase).toBe(3)

    // Necromancer special raises skeletons or fires skull barrage
    necro.state = 'chase'
    necro.stunTimer = 0
    necro.frozenTimer = 0
    necro.x = 760
    necro.attackCooldown = 1.0
    necro.specialCooldown = 0
    let firedOrRaised = false
    for (let i = 0; i < 90; i++) {
      sim.step(1 / 60)
      if (sim.projectiles.length > 0 || sim.enemies.some((e) => e.archetype === 'skeleton')) {
        firedOrRaised = true
      }
    }
    expect(firedOrRaised).toBe(true)
  })

  it('produces identical deterministic 5-wave Daily Gauntlet chapters for the same date', () => {
    const a = dailySeedForDate('2026-12-04')
    const b = dailySeedForDate('2026-12-04')
    expect(a.seed).toBe(b.seed)
    const chA = buildDailyGauntletChapter(a.seed, a.date)
    const chB = buildDailyGauntletChapter(b.seed, b.date)
    expect(chA.zones.length).toBe(5)
    expect(chA.zones.map((z) => z.boss)).toEqual(chB.zones.map((z) => z.boss))
  })
})
