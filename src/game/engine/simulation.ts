import { BOT_CHAT_LINES, BOT_ROSTER } from '../data/bots'
import { buildDailyGauntletChapter, getChapter } from '../data/chapters'
import { KNIGHTS } from '../data/knights'
import { getOrb } from '../data/orbs'
import { getWeapon, WEAPONS } from '../data/weapons'
import { createDefaultKnightProgress, createDefaultProfile, grantKnightXp } from '../profile'
import {
  BEEFY_DURATION_SEC,
  clampZ,
  computeArmorReduction,
  computeBowDamage,
  computeMagicDamage,
  computeMaxHp,
  computeMaxMp,
  computeMeleeDamage,
  computeMoveSpeed,
  computeMpRegenPerSec,
  EMPTY_INPUT,
  getEffectiveStats,
  GRAVITY,
  inDepthBand,
  PARRY_WINDOW_SEC,
  splashPillarCountFor,
  VIEW_WIDTH,
  Z_MAX,
  Z_MIN,
} from './combat'
import { createEnemy, updateEnemyAi } from './bossAi'
import { computeBotInput, createBotKpi, reactionDelayForPersonality } from './botAi'
import { dailySeedForDate, SeededRng } from './rng'
import type {
  BotKpi,
  ChapterDef,
  ElementType,
  Enemy,
  EnemyArchetype,
  Fighter,
  FighterInput,
  FloatingText,
  GameMode,
  HazardZone,
  HumanStyleStats,
  KnightId,
  MagicEffect,
  Particle,
  Pickup,
  PickupKind,
  PlayerProfile,
  Projectile,
  SimEvent,
  StageProp,
  WorldSnapshot,
} from '../types'

export interface SimOptions {
  mode: GameMode
  chapterId?: string
  seed?: number
  profile?: PlayerProfile
  includeBots?: boolean
  humanSlots?: Array<{
    id: string
    handle: string
    knightId: KnightId
    weaponId?: string
    orbId?: string | null
    isRemote?: boolean
    team?: number
  }>
  headless?: boolean
}

/** How far a knight's centre stays from the screen edge, so its body and weapon (even knocked flat) stay in view. */
const FIGHTER_EDGE = 64
/** Half the drawn width of a boss of scale 1: a boss stays fully on screen. */
const BOSS_HALF_WIDTH_PER_SCALE = 44
/** The title screen's attract fight keeps to the open middle-left of the scene, clear of the
 * home-screen panels, and to the back of the ground, clear of the play dock. */
const TITLE_MIN_X = VIEW_WIDTH * 0.12
const TITLE_MAX_X = VIEW_WIDTH * 0.58
const TITLE_MAX_Z = Z_MIN + 85

function bossHalfWidth(scale: number): number {
  return Math.round(BOSS_HALF_WIDTH_PER_SCALE * scale + 16)
}

export class GameSimulation {
  readonly mode: GameMode
  readonly chapter: ChapterDef
  readonly rng: SeededRng
  readonly headless: boolean

  tick = 0
  elapsedSec = 0
  phase: 'playing' | 'crown_brawl' | 'victory' | 'defeat' = 'playing'
  zoneIndex = 0
  waveIndex = 0
  zoneStarted = false
  goArrowActive = false
  zoneLockX = 620
  cameraX = 0
  hitStopTimer = 0
  shakeTimer = 0
  shakeIntensity = 0
  ambientHazardTimer = 2.6
  arenaWaveTimer = 4.0
  arenaBarbarianWave = 1
  crownTimer = 0
  crownHolderId: string | null = null
  botChatCooldown = 3.5

  fighters: Fighter[] = []
  enemies: Enemy[] = []
  projectiles: Projectile[] = []
  props: StageProp[] = []
  pickups: Pickup[] = []
  hazards: HazardZone[] = []
  magicEffects: MagicEffect[] = []
  particles: Particle[] = []
  floatingTexts: FloatingText[] = []
  events: SimEvent[] = []

  botKpis = new Map<string, BotKpi>()
  humanStyle: HumanStyleStats = {
    totalHits: 0,
    airJuggleHits: 0,
    parryAttempts: 0,
    parrySuccesses: 0,
    magicCasts: 0,
    meleeSwings: 0,
    maxCombo: 0,
    comboSamples: [],
    damageTaken: 0,
    deaths: 0,
    revivesDone: 0,
    sessionSeconds: 0,
  }

  private nextEntityId = 1
  private inputs = new Map<string, FighterInput>()
  private profile: PlayerProfile
  private dailyDate: string

  constructor(opts: SimOptions) {
    this.mode = opts.mode
    this.headless = Boolean(opts.headless)
    this.profile = opts.profile ?? createDefaultProfile()
    const daily = dailySeedForDate()
    this.dailyDate = daily.date

    if (opts.mode === 'daily_gauntlet') {
      const seed = opts.seed ?? daily.seed
      this.rng = new SeededRng(seed)
      this.chapter = buildDailyGauntletChapter(seed, daily.date)
    } else if (
      opts.mode === 'arena_ffa' ||
      opts.mode === 'arena_2v2' ||
      opts.mode === 'arena_barbarian'
    ) {
      this.rng = new SeededRng(opts.seed ?? 918273)
      this.chapter = {
        id: opts.mode,
        number: 0,
        name:
          opts.mode === 'arena_ffa'
            ? 'Royal Brawl Pit (FFA)'
            : opts.mode === 'arena_2v2'
              ? 'Knightly 2v2 Arena'
              : 'Back-Off Barbarian Survival',
        subtitle: 'Outlast rivals and rack up massive combos!',
        theme: 'arena',
        length: VIEW_WIDTH + 120,
        mapPos: { x: 50, y: 78 },
        introCutscene: [],
        outroCutscene: [],
        zones: [
          {
            lockX: 540,
            label: 'Arena',
            waves:
              opts.mode === 'arena_barbarian'
                ? [{ archetype: 'barbarian', count: 5 }]
                : [],
          },
        ],
        hasCrownBrawl: false,
        rewardGold: 180,
        rewardXp: 200,
      }
    } else {
      this.rng = new SeededRng(opts.seed ?? 424242)
      this.chapter = getChapter(opts.chapterId ?? 'ch1')
    }

    this.zoneLockX = this.chapter.zones[0]?.lockX ?? 620
    this.spawnInitialFighters(opts)
    this.spawnStageProps()

    if (this.mode === 'title') {
      // Live background battle immediately active on title screen!
      this.spawnWave(0, 0)
      this.zoneStarted = true
    } else if (this.mode === 'arena_barbarian') {
      this.spawnWave(0, 0)
      this.zoneStarted = true
    } else if (this.mode === 'coop' || this.mode === 'daily_gauntlet') {
      // Instant 3-Second Wow Moment: spawn first vanguard right ahead of players!
      this.spawnWave(0, 0)
      this.zoneStarted = true
    }
  }

  private uid(prefix: string): string {
    return `${prefix}_${this.nextEntityId++}`
  }

  private spawnInitialFighters(opts: SimOptions): void {
    const includeBots = opts.includeBots !== false
    const humanDefs = opts.humanSlots ?? (this.mode === 'title'
      ? []
      : [
          {
            id: this.profile.playerId,
            handle: this.profile.handle,
            knightId: this.profile.selectedKnight,
            weaponId: this.profile.knights[this.profile.selectedKnight].weaponId,
            orbId: this.profile.knights[this.profile.selectedKnight].orbId,
            isRemote: false,
            team: 0,
          },
        ])

    const usedKnights = new Set<KnightId>()
    let slot = 0

    for (const h of humanDefs) {
      const kProg = this.profile.knights[h.knightId]
      const team =
        this.mode === 'arena_ffa'
          ? slot
          : this.mode === 'arena_2v2'
            ? slot % 2
            : h.team ?? 0
      const fighter = this.buildFighter({
        id: h.id,
        slot,
        handle: h.handle,
        isHuman: true,
        isRemote: Boolean(h.isRemote),
        team,
        knightId: h.knightId,
        weaponId: h.weaponId ?? kProg.weaponId,
        orbId: h.orbId !== undefined ? h.orbId : kProg.orbId,
        level: kProg.level,
        xp: kProg.xp,
        stats: { ...kProg.stats },
        gold: this.profile.gold,
        potions: this.profile.potions,
        sandwiches: this.profile.sandwiches,
      })
      usedKnights.add(h.knightId)
      this.fighters.push(fighter)
      slot += 1
    }

    // Fill remaining slots up to 4 with distinct-personality smart bots
    if (includeBots) {
      const targetCount = 4
      const botCandidates = BOT_ROSTER.filter((b) => !usedKnights.has(b.preferredKnight))
      let cursor = 0
      while (this.fighters.length < targetCount) {
        const entry = botCandidates[cursor % botCandidates.length] ?? BOT_ROSTER[cursor % BOT_ROSTER.length]!
        cursor += 1
        const knightId = usedKnights.has(entry.preferredKnight)
          ? (['red', 'blue', 'orange', 'green', 'pink'] as KnightId[]).find(
              (k) => !usedKnights.has(k),
            ) ?? entry.preferredKnight
          : entry.preferredKnight
        usedKnights.add(knightId)
        const hasHuman = this.fighters.some((f) => f.isHuman)
        const baseLvl = hasHuman
          ? Math.max(1, (this.fighters[0]?.level ?? 1) - 1)
          : Math.max(1, Math.min(20, (this.fighters[0]?.level ?? 2) + (cursor % 2)))
        const team =
          this.mode === 'arena_ffa'
            ? slot
            : this.mode === 'arena_2v2'
              ? slot % 2
              : 0
        const bot = this.buildFighter({
          id: `bot_${slot}_${entry.handle}`,
          slot,
          handle: entry.handle,
          isHuman: false,
          isRemote: false,
          team,
          knightId,
          weaponId: hasHuman && this.mode === 'coop' ? 'broadsword' : entry.preferredWeapon,
          orbId: hasHuman && this.mode === 'coop' ? null : entry.preferredOrb,
          personality: entry.personality,
          level: baseLvl,
          xp: 0,
          stats: hasHuman && this.mode === 'coop'
            ? { str: 1, mag: 1, def: 2, agi: 1 }
            : {
                str: 3 + Math.floor(baseLvl / 2),
                mag: 3 + Math.floor(baseLvl / 2),
                def: 3 + Math.floor(baseLvl / 2),
                agi: 3 + Math.floor(baseLvl / 2),
              },
          gold: 50,
          potions: hasHuman ? 1 : 2,
          sandwiches: hasHuman ? 0 : 1,
        })
        this.fighters.push(bot)
        this.botKpis.set(bot.id, createBotKpi(bot))
        slot += 1
      }
    }
  }

  private buildFighter(cfg: {
    id: string
    slot: number
    handle: string
    isHuman: boolean
    isRemote: boolean
    team: number
    knightId: KnightId
    weaponId: string
    orbId: string | null
    personality?: Fighter['personality']
    level: number
    xp: number
    stats: Fighter['stats']
    gold: number
    potions: number
    sandwiches: number
  }): Fighter {
    const eff = getEffectiveStats({
      stats: cfg.stats,
      weaponId: cfg.weaponId,
      orbId: cfg.orbId,
    })
    const maxHp = computeMaxHp(eff, cfg.level)
    const maxMp = computeMaxMp(eff, cfg.level)

    const isArena =
      this.mode === 'arena_ffa' ||
      this.mode === 'arena_2v2' ||
      this.mode === 'arena_barbarian'
    const spawnX = isArena
      ? 220 + cfg.slot * 175
      : 155 + (cfg.slot % 2) * 58
    const spawnZ = clampZ(340 + cfg.slot * 34)

    return {
      id: cfg.id,
      slot: cfg.slot,
      handle: cfg.handle,
      isHuman: cfg.isHuman,
      isRemote: cfg.isRemote,
      team: cfg.team,
      knightId: cfg.knightId,
      weaponId: cfg.weaponId,
      orbId: cfg.orbId,
      personality: cfg.personality,
      x: spawnX,
      y: 0,
      z: spawnZ,
      vx: 0,
      vy: 0,
      vz: 0,
      facing: isArena && cfg.slot >= 2 ? -1 : 1,
      hp: maxHp,
      maxHp,
      mp: maxMp,
      maxMp,
      xp: cfg.xp,
      level: cfg.level,
      stats: cfg.stats,
      gold: cfg.gold,
      potions: cfg.potions,
      sandwiches: cfg.sandwiches,
      bombs: 2,
      boomerangCooldown: 0,
      airBoostsUsed: 0,
      magicJumpCooldown: 0,
      botAttackCooldown: 0,
      score: 0,
      kills: 0,
      deaths: 0,
      revives: 0,
      comboCount: 0,
      comboTimer: 0,
      maxCombo: 0,
      state: 'idle',
      stateTimer: 0,
      comboStep: 0,
      comboWindow: 0,
      attackHitIds: [],
      parryWindow: 0,
      parryBuffTimer: 0,
      invulnTimer: 0,
      beefyTimer: 0,
      downedTimer: 0,
      reviveProgress: 0,
      grabTargetId: null,
      frozenTimer: 0,
      burnTimer: 0,
      poisonTimer: 0,
      stunTimer: 0,
      hitFlash: 0,
      animTime: cfg.slot * 0.4,
      squashX: 1,
      squashY: 1,
      slashSmearTimer: 0,
      slashSmearDuration: 0.2,
      slashSmearKind: 'slash',
      slashSmearColor: '#f8fafc',
      emoteText: null,
      emoteTimer: 0,
      orbX: spawnX - 30,
      orbY: 46,
      orbZ: spawnZ - 14,
      orbCooldown: 1.5,
      botThinkTimer: 0,
      botReactionDelay: cfg.personality
        ? reactionDelayForPersonality(cfg.personality, this.rng)
        : 0.2,
      botTargetId: null,
      botDesiredX: spawnX,
      botDesiredZ: spawnZ,
      botLastX: spawnX,
      botStuckTicks: 0,
      prevLight: false,
      prevHeavy: false,
      prevJump: false,
      prevBlock: false,
      prevMagic: false,
      prevProjectile: false,
      prevMagicJump: false,
      prevBow: false,
      prevBoomerang: false,
      prevBomb: false,
      prevPotion: false,
      prevSandwich: false,
      prevEmote: false,
    }
  }

  private spawnStageProps(): void {
    const theme = this.chapter.theme
    if (theme === 'castle_siege') {
      // Iconic Battering Ram on the Drawbridge (matching reference screenshot!)
      this.props.push({
        id: this.uid('prop'),
        kind: 'battering_ram',
        x: 520,
        z: 306,
        hp: 250,
        maxHp: 250,
        destructible: false,
        revealed: true,
        hitFlash: 0,
      })
    }

    const propCount = theme === 'arena' ? 4 : 10
    for (let i = 0; i < propCount; i++) {
      const px =
        theme === 'arena'
          ? 180 + i * 210
          : 340 + i * ((this.chapter.length - 520) / propCount)
      const pz = clampZ(this.rng.range(Z_MIN + 10, Z_MAX - 15))
      const kinds: StageProp['kind'][] =
        theme === 'thieves_forest'
          ? ['bush', 'mushroom', 'crate', 'treasure_x']
          : theme === 'lava_keep'
            ? ['barrel', 'weapon_rack', 'spike_trap', 'crate']
            : theme === 'frostbite_glacier'
              ? ['ice_pillar', 'crate', 'barrel', 'weapon_rack']
              : theme === 'catfish_rapids'
                ? ['crate', 'barrel']
                : theme === 'wizards_citadel'
                  ? ['crate', 'barrel', 'weapon_rack']
                  : ['crate', 'barrel', 'weapon_rack', 'bush', 'treasure_x']
      const kind = this.rng.pick(kinds)
      const lootDrop: PickupKind =
        kind === 'weapon_rack'
          ? 'weapon_drop'
          : kind === 'bush'
            ? 'drumstick'
            : kind === 'treasure_x'
              ? 'gem'
              : this.rng.chance(0.35)
                ? 'drumstick'
                : this.rng.chance(0.18)
                  ? 'sandwich'
                  : 'coin'
      this.props.push({
        id: this.uid('prop'),
        kind,
        x: px,
        z: pz,
        hp: kind === 'spike_trap' || kind === 'ice_pillar' ? 120 : 32,
        maxHp: kind === 'spike_trap' || kind === 'ice_pillar' ? 120 : 32,
        destructible: kind !== 'spike_trap',
        revealed: kind !== 'treasure_x',
        lootDrop,
        hitFlash: 0,
      })
    }
  }

  setInput(fighterId: string, input: Partial<FighterInput>): void {
    this.inputs.set(fighterId, { ...EMPTY_INPUT, ...input })
  }

  getLocalHuman(): Fighter | undefined {
    return this.fighters.find((f) => f.isHuman && !f.isRemote) ?? this.fighters[0]
  }

  /**
   * Host only: keeps one fighter per remote human in the room, keyed by their realtime user id.
   * A joiner takes a bot's place when the party is full; a player who left loses their fighter.
   */
  syncRemoteHumans(
    peers: Array<{ id: string; handle: string; knightId: string; level: number; gold: number }>,
  ): void {
    const wanted = new Set(peers.map((p) => p.id))
    this.fighters = this.fighters.filter((f) => !f.isHuman || !f.isRemote || wanted.has(f.id))
    for (const peer of peers) {
      if (this.fighters.some((f) => f.id === peer.id)) continue
      if (this.fighters.length >= 4) {
        const bot = this.fighters.findLast((f) => !f.isHuman)
        if (!bot) continue
        this.fighters = this.fighters.filter((f) => f !== bot)
        this.botKpis.delete(bot.id)
      }
      let slot = 0
      while (this.fighters.some((f) => f.slot === slot)) slot += 1
      // Presence is untrusted: unknown knights fall back to red, levels to the profile range.
      const knightId: KnightId = Object.hasOwn(KNIGHTS, peer.knightId) ? (peer.knightId as KnightId) : 'red'
      const progress = createDefaultKnightProgress(knightId)
      const fighter = this.buildFighter({
        id: peer.id,
        slot,
        handle: peer.handle,
        isHuman: true,
        isRemote: true,
        team: this.mode === 'arena_ffa' ? slot : this.mode === 'arena_2v2' ? slot % 2 : 0,
        knightId,
        weaponId: progress.weaponId,
        orbId: progress.orbId,
        level: Math.max(1, Math.min(99, Math.round(peer.level) || 1)),
        xp: 0,
        stats: progress.stats,
        gold: peer.gold,
        potions: 3,
        sandwiches: 1,
      })
      fighter.x = Math.max(fighter.x, this.cameraX + 120)
      this.fighters.push(fighter)
    }
  }

  /** Non-host only: advances visual clocks between host snapshots so the world keeps animating. */
  stepPresentation(dt: number): void {
    const safeDt = Math.min(0.05, Math.max(0, dt))
    this.elapsedSec += safeDt
    this.shakeTimer = Math.max(0, this.shakeTimer - safeDt)
    for (const f of this.fighters) f.animTime += safeDt
    for (const e of this.enemies) e.animTime += safeDt
    this.updateParticlesAndTexts(safeDt)
  }

  consumeEvents(): SimEvent[] {
    if (this.events.length === 0) return []
    const out = this.events
    this.events = []
    return out
  }

  step(dt: number): void {
    const safeDt = Math.min(0.05, Math.max(0.001, dt))
    this.tick += 1
    this.elapsedSec += safeDt
    this.humanStyle.sessionSeconds = this.elapsedSec

    // Hit-stop freeze frames (35–60ms on heavy impacts & crits)
    if (this.hitStopTimer > 0) {
      this.hitStopTimer = Math.max(0, this.hitStopTimer - safeDt)
      this.updateParticlesAndTexts(safeDt * 0.35)
      return
    }

    if (this.shakeTimer > 0) {
      this.shakeTimer = Math.max(0, this.shakeTimer - safeDt)
    }

    if (this.phase === 'victory' || this.phase === 'defeat') {
      this.updateParticlesAndTexts(safeDt)
      return
    }

    const title = this.mode === 'title'
    const minX = title ? TITLE_MIN_X : this.cameraX + FIGHTER_EDGE
    const maxX = title
      ? TITLE_MAX_X
      : Math.min(this.chapter.length - FIGHTER_EDGE, this.cameraX + VIEW_WIDTH - FIGHTER_EDGE)

    // 1. Update Fighters
    for (const fighter of this.fighters) {
      const input = fighter.isHuman
        ? this.inputs.get(fighter.id) ?? EMPTY_INPUT
        : computeBotInput(fighter, {
            dt: safeDt,
            rng: this.rng,
            mode: this.mode,
            phase: this.phase,
            goArrowActive: this.goArrowActive,
            zoneLockX: this.zoneLockX,
            minX,
            maxX,
            fighters: this.fighters,
            enemies: this.enemies,
            hazards: this.hazards,
            pickups: this.pickups,
            botKpis: this.botKpis,
          })
      this.updateFighter(fighter, input, safeDt, minX, maxX)
      this.updateAnimalOrb(fighter, safeDt)
    }

    // 2. Update Enemies & Bosses
    for (const enemy of this.enemies) {
      this.updateEnemyPhysicsAndStatus(enemy, safeDt, minX, maxX)
      updateEnemyAi(enemy, {
        dt: safeDt,
        rng: this.rng,
        fighters: this.fighters,
        enemies: this.enemies,
        cameraX: this.cameraX,
        minX,
        maxX,
        spawnEnemy: (arch, x, z) => {
          const diff = 0.85 + this.chapter.number * 0.1
          this.enemies.push(createEnemy(this.uid('enemy'), arch, x, z, diff))
        },
        spawnProjectile: (p) => this.projectiles.push({ ...p, id: this.uid('proj') }),
        spawnHazard: (h) => this.hazards.push({ ...h, id: this.uid('haz') }),
        onEnemyStrike: (attacker, rx, rz, mult, knockUp) =>
          this.resolveEnemyStrike(attacker, rx, rz, mult, knockUp),
      })
    }

    // Prune long-dead enemies
    this.enemies = this.enemies.filter((e) => !(e.state === 'dead' && e.stateTimer <= 0))

    if (title) {
      for (const f of this.fighters) f.z = Math.min(f.z, TITLE_MAX_Z)
      for (const e of this.enemies) e.z = Math.min(e.z, TITLE_MAX_Z)
    }

    // 3. Projectiles, Hazards, Pickups, Stage Progression
    this.updateProjectiles(safeDt)
    this.updateHazards(safeDt)
    this.updatePickups(safeDt)
    this.updateAmbientHazards(safeDt)
    this.updateStageAndCamera(safeDt)
    this.updateParticlesAndTexts(safeDt)

    // 4. Contextual non-spammy bot chatter
    this.botChatCooldown = Math.max(0, this.botChatCooldown - safeDt)
  }

  private updateFighter(
    f: Fighter,
    input: FighterInput,
    dt: number,
    minX: number,
    maxX: number,
  ): void {
    f.animTime += dt
    f.hitFlash = Math.max(0, f.hitFlash - dt)
    f.invulnTimer = Math.max(0, f.invulnTimer - dt)
    f.parryWindow = Math.max(0, f.parryWindow - dt)
    f.parryBuffTimer = Math.max(0, f.parryBuffTimer - dt)
    f.beefyTimer = Math.max(0, f.beefyTimer - dt)
    f.boomerangCooldown = Math.max(0, f.boomerangCooldown - dt)
    f.magicJumpCooldown = Math.max(0, f.magicJumpCooldown - dt)
    f.botAttackCooldown = Math.max(0, f.botAttackCooldown - dt)
    f.slashSmearTimer = Math.max(0, f.slashSmearTimer - dt)
    // Elastic squash-and-stretch spring recovery back to (1, 1)
    f.squashX += (1 - f.squashX) * Math.min(1, dt * 15)
    f.squashY += (1 - f.squashY) * Math.min(1, dt * 15)
    f.emoteTimer = Math.max(0, f.emoteTimer - dt)
    if (f.emoteTimer <= 0) f.emoteText = null
    f.comboWindow = Math.max(0, f.comboWindow - dt)
    if (f.comboWindow <= 0) f.comboStep = 0

    if (f.comboTimer > 0) {
      f.comboTimer -= dt
      if (f.comboTimer <= 0) {
        if (f.isHuman && f.comboCount >= 3) {
          this.humanStyle.comboSamples.push(f.comboCount)
        }
        f.comboCount = 0
      }
    }

    // Status effects
    if (f.frozenTimer > 0) f.frozenTimer = Math.max(0, f.frozenTimer - dt)
    if (f.stunTimer > 0) f.stunTimer = Math.max(0, f.stunTimer - dt)
    if (f.burnTimer > 0) {
      f.burnTimer = Math.max(0, f.burnTimer - dt)
      f.hp = Math.max(1, f.hp - 5 * dt)
    }
    if (f.poisonTimer > 0) {
      f.poisonTimer = Math.max(0, f.poisonTimer - dt)
      f.hp = Math.max(1, f.hp - 4 * dt)
    }

    const eff = getEffectiveStats(f)
    // Mana regeneration
    if (f.state !== 'downed') {
      f.mp = Math.min(f.maxMp, f.mp + computeMpRegenPerSec(eff, f.orbId) * dt)
    }

    // Edge-triggered presses
    const lightPressed = input.light && !f.prevLight
    const heavyPressed = input.heavy && !f.prevHeavy
    const jumpPressed = input.jump && !f.prevJump
    const blockPressed = input.block && !f.prevBlock
    const magicPressed = input.magicSplash && !f.prevMagic
    const projPressed = input.magicProjectile && !f.prevProjectile
    const magicJumpRaw = Boolean(input.magicJump) || (input.block && input.jump)
    const magicJumpPressed = magicJumpRaw && !f.prevMagicJump
    const bowPressed = input.bow && !f.prevBow
    const boomerangPressed = Boolean(input.boomerang) && !f.prevBoomerang
    const bombPressed = Boolean(input.useBomb) && !f.prevBomb
    const potionPressed = input.usePotion && !f.prevPotion
    const sandwichPressed = input.useSandwich && !f.prevSandwich
    const emotePressed = input.emote && !f.prevEmote

    f.prevLight = input.light
    f.prevHeavy = input.heavy
    f.prevJump = input.jump
    f.prevBlock = input.block
    f.prevMagic = input.magicSplash
    f.prevProjectile = input.magicProjectile
    f.prevMagicJump = magicJumpRaw
    f.prevBow = input.bow
    f.prevBoomerang = Boolean(input.boomerang)
    f.prevBomb = Boolean(input.useBomb)
    f.prevPotion = input.usePotion
    f.prevSandwich = input.useSandwich
    f.prevEmote = input.emote

    // Downed & CPR Revival!
    if (f.state === 'downed') {
      f.vx *= 0.85
      f.vz *= 0.85
      f.downedTimer += dt
      // Check if an alive teammate is standing near to perform CPR
      const reviver = this.fighters.find(
        (other) =>
          other.id !== f.id &&
          other.team === f.team &&
          other.state !== 'downed' &&
          other.hp > 0 &&
          Math.hypot(other.x - f.x, other.z - f.z) < 58,
      )
      if (reviver) {
        f.reviveProgress += dt * 0.72
        if (f.reviveProgress >= 1) {
          f.state = 'idle'
          f.hp = Math.round(f.maxHp * 0.55)
          f.invulnTimer = 1.6
          f.reviveProgress = 0
          f.downedTimer = 0
          reviver.revives += 1
          reviver.score += 150
          if (reviver.isHuman) this.humanStyle.revivesDone += 1
          const kpi = this.botKpis.get(reviver.id)
          if (kpi) kpi.revives += 1
          this.addFloatingText(f.x, f.y + 72, f.z, 'REVIVED!', '#4ade80', 1.25, 'heal')
          this.events.push({ type: 'revive', x: f.x, y: f.z })
          this.maybeEmitBotChat(reviver, 'revive')
        }
      } else if (this.mode === 'title' && f.downedTimer > 4) {
        // Keep title background battle lively forever
        f.state = 'idle'
        f.hp = f.maxHp
        f.downedTimer = 0
      } else {
        f.reviveProgress = Math.max(0, f.reviveProgress - dt * 0.25)
      }
      return
    }

    // Emote / Taunt
    if (emotePressed) {
      const taunts = ['FOR THE CROWN!', 'HUZZAH!', 'COMBO TIME!', 'WATCH OUT!', 'GG!']
      f.emoteText = this.rng.pick(taunts)
      f.emoteTimer = 2.0
    }

    // Potions & Beefy Sandwich
    if (potionPressed && f.potions > 0 && f.hp < f.maxHp) {
      f.potions -= 1
      const healMult = f.orbId === 'piggy' ? 1.7 : 1.0
      const heal = Math.round(f.maxHp * 0.65 * healMult)
      f.hp = Math.min(f.maxHp, f.hp + heal)
      this.addFloatingText(f.x, f.y + 65, f.z, `+${heal} HP`, '#4ade80', 1.15, 'heal')
      this.events.push({ type: 'pickup', x: f.x, y: f.z })
    }

    if (sandwichPressed && f.sandwiches > 0 && f.beefyTimer <= 0) {
      f.sandwiches -= 1
      f.beefyTimer = BEEFY_DURATION_SEC
      f.hp = Math.min(f.maxHp, f.hp + Math.round(f.maxHp * 0.2))
      if (f.isHuman && !f.isRemote) this.shake(0.12, 2.2)
      this.addFloatingText(f.x, f.y + 88, f.z, 'BEEFY MODE!', '#facc15', 1.35, 'burst')
      this.events.push({ type: 'beefy', x: f.x, y: f.z })
      if (!f.isHuman) this.maybeEmitBotChat(f, 'sandwich')
    }

    // Gravity & vertical movement (hard vertical ceiling prevents sky-flying bugs!)
    const MAX_JUMP_HEIGHT = 205
    if (f.y > 0 || f.vy !== 0) {
      f.y += f.vy * dt
      if (f.y > MAX_JUMP_HEIGHT) {
        f.y = MAX_JUMP_HEIGHT
        if (f.vy > 0) f.vy = 0
      }
      // Air-spin slows fall gently only on the first 2 air boosts, then falls normally!
      const gravMult = f.state === 'air_spin' && f.airBoostsUsed <= 2 ? 0.68 : 1.0
      f.vy -= GRAVITY * gravMult * dt
      if (f.y <= 0) {
        f.y = 0
        f.vy = 0
        f.airBoostsUsed = 0
        f.squashX = 1.24
        f.squashY = 0.78
        this.spawnMagicEffect({
          kind: 'dust_puff',
          x: f.x,
          y: 0,
          z: f.z,
          radius: 26,
          height: 16,
          color: '#e7e5e4',
          glow: '#ffffff',
          life: 0.24,
          maxLife: 0.24,
        })
        if (
          f.state === 'jump' ||
          f.state === 'air_attack' ||
          f.state === 'air_spin' ||
          f.state === 'magic_jump' ||
          f.state === 'airborne'
        ) {
          f.state = 'idle'
          f.stateTimer = 0
        }
      }
    }

    if (f.frozenTimer > 0 || f.stunTimer > 0) {
      f.vx *= 0.85
      f.vz *= 0.85
      this.integrateFighterPosition(f, dt, minX, maxX)
      return
    }

    // Magic Jump can cancel hurt/knockdown when grounded (cooldown prevents sky-bouncing!)
    if (magicJumpPressed && f.mp >= 18 && f.y === 0 && f.magicJumpCooldown <= 0 && f.frozenTimer <= 0) {
      this.castMagicJump(f)
      this.integrateFighterPosition(f, dt, minX, maxX)
      return
    }

    // Hurt / knockdown / parry_flash timers
    if (f.state === 'hurt' || f.state === 'knockdown' || f.state === 'parry_flash') {
      f.stateTimer -= dt
      f.vx *= 0.86
      f.vz *= 0.86
      if (f.stateTimer <= 0) f.state = 'idle'
      this.integrateFighterPosition(f, dt, minX, maxX)
      return
    }

    // Active attack / magic states
    if (
      f.state === 'attack_light' ||
      f.state === 'attack_heavy' ||
      f.state === 'air_attack' ||
      f.state === 'air_spin' ||
      f.state === 'dash_attack' ||
      f.state === 'magic' ||
      f.state === 'magic_jump'
    ) {
      f.stateTimer -= dt
      if (f.state === 'dash_attack') {
        f.vx = f.facing * 420
      } else if (f.state === 'air_spin') {
        // Horizontal hover propulsion during XYY air-spin!
        f.vx = f.facing * 175
      } else if (f.state !== 'air_attack' && f.state !== 'magic_jump') {
        f.vx *= 0.82
        f.vz *= 0.82
      }
      // Mid-swing hitbox activation
      if (f.state !== 'magic' && f.state !== 'magic_jump' && f.stateTimer > 0.04) {
        this.resolveFighterMeleeHitbox(f)
      }
      if (f.stateTimer <= 0) {
        f.state = f.y > 0 ? 'jump' : 'idle'
      }
      // Allow snapping directly out of Magic Jump into an air-juggle, XYY spin, or Air Magic!
      if (
        f.state === 'magic_jump' &&
        f.stateTimer <= 0.22 &&
        (lightPressed || heavyPressed || magicPressed || projPressed)
      ) {
        f.state = 'jump'
      } else {
        this.integrateFighterPosition(f, dt, minX, maxX)
        return
      }
    }

    // Block / Timed Parry (140ms window!)
    if (input.block && f.y === 0) {
      if (blockPressed) {
        f.parryWindow = PARRY_WINDOW_SEC
        if (f.isHuman) this.humanStyle.parryAttempts += 1
      }
      f.state = 'block'
      f.vx *= 0.72
      f.vz *= 0.72
      this.integrateFighterPosition(f, dt, minX, maxX)
      return
    }

    // Jump (with snappy cartoon launch stretch!)
    if (jumpPressed && f.y === 0) {
      f.vy = 520 + eff.agi * 3
      f.state = 'jump'
      f.squashX = 0.82
      f.squashY = 1.24
      this.events.push({ type: 'jump', x: f.x, y: f.z })
    }

    // Returning Boomerang (B / 3): stuns enemies out & back + scoops distant loot!
    if (boomerangPressed && f.boomerangCooldown <= 0) {
      f.boomerangCooldown = 1.15
      this.projectiles.push({
        id: this.uid('proj'),
        ownerId: f.id,
        team: f.team,
        kind: 'boomerang',
        x: f.x + f.facing * 24,
        y: f.y + 30,
        z: f.z,
        vx: f.facing * 460,
        vy: 0,
        vz: 0,
        radius: 20,
        damage: Math.max(8, Math.round(10 + eff.agi * 1.4)),
        life: 1.55,
        maxLife: 1.55,
        color: '#f59e0b',
        pierce: true,
        hitIds: [],
        returning: false,
        spinAngle: 0,
      })
      f.squashX = 1.18
      f.squashY = 0.88
      return
    }

    // Lobbed Bomb (4): cracks props & blasts heavyweights!
    if (bombPressed && f.bombs > 0) {
      f.bombs -= 1
      this.projectiles.push({
        id: this.uid('proj'),
        ownerId: f.id,
        team: f.team,
        kind: 'bomb',
        element: 'flame',
        x: f.x + f.facing * 20,
        y: f.y + 36,
        z: f.z,
        vx: f.facing * 290,
        vy: 310,
        vz: 0,
        radius: 22,
        damage: Math.round(42 + eff.str * 2.2),
        life: 1.05,
        maxLife: 1.05,
        color: '#1e293b',
        pierce: false,
        hitIds: [],
      })
      return
    }

    // Elemental Magic Splash (U / Q)
    if (magicPressed && f.mp >= 22) {
      this.castMagicSplash(f)
      this.integrateFighterPosition(f, dt, minX, maxX)
      return
    }

    // Elemental Magic Projectile / Air Magic (E)
    if (projPressed && f.mp >= 15) {
      this.castMagicProjectile(f)
      this.integrateFighterPosition(f, dt, minX, maxX)
      return
    }

    // Bow shot (F / I)
    if (bowPressed) {
      const kDef = KNIGHTS[f.knightId]
      this.projectiles.push({
        id: this.uid('proj'),
        ownerId: f.id,
        team: f.team,
        kind: 'arrow',
        x: f.x + f.facing * 24,
        y: f.y + 28,
        z: f.z,
        vx: f.facing * (510 + eff.agi * 10),
        vy: 15,
        vz: 0,
        radius: 14,
        damage: computeBowDamage(eff),
        life: 1.5,
        maxLife: 1.5,
        color: kDef.visorAccent,
        pierce: false,
        hitIds: [],
      })
      f.state = 'attack_light'
      f.stateTimer = Math.max(0.14, 0.24 - eff.agi * 0.004)
      f.attackHitIds = ['bow_only']
      return
    }

    // Light Attack (Grab & Throw stunned foe, Air Juggle, or L-L-L-L rush!)
    if (lightPressed) {
      if (f.isHuman) this.humanStyle.meleeSwings += 1
      // Check Grab & Throw on nearby stunned enemy!
      if (f.y === 0) {
        const stunned = this.enemies.find(
          (e) =>
            e.state === 'stunned' &&
            Math.abs(e.x - f.x) < 58 &&
            inDepthBand(e.z, f.z, 34) &&
            !e.isBoss,
        )
        if (stunned) {
          this.throwEnemy(f, stunned)
          return
        }
      }

      if (f.y > 10) {
        // Bounded Air Juggle Slash (max 2 gentle stalls per jump — never climbs infinitely into the sky!)
        f.state = 'air_attack'
        f.stateTimer = 0.2
        if (f.airBoostsUsed < 2) {
          const boost = f.airBoostsUsed === 0 ? 120 : 65
          f.vy = Math.max(f.vy, boost)
          f.airBoostsUsed += 1
        }
        f.vx = f.facing * 120
        f.attackHitIds = []
        f.comboStep = (f.comboStep + 1) % 4
        f.comboWindow = 0.65
        f.squashX = 1.16
        f.squashY = 0.88
        this.triggerSlashSmear(f, 'slash')
      } else {
        f.state = 'attack_light'
        f.stateTimer = 0.19
        f.attackHitIds = []
        f.comboStep = f.comboWindow > 0 ? Math.min(3, f.comboStep + 1) : 0
        f.comboWindow = 0.55
        f.vx = f.facing * (f.comboStep === 3 ? 160 : 85)
        f.squashX = 1.18
        f.squashY = 0.86
        this.triggerSlashSmear(f, f.comboStep === 3 ? 'slam' : 'slash')
      }
      return
    }

    // Heavy Attack (L-L-H Launcher, XYY Air-Spin Hover, Run+H Shoulder Ram, or Beefy Seismic Slam!)
    if (heavyPressed) {
      if (f.isHuman) this.humanStyle.meleeSwings += 1
      if (f.y > 10) {
        // Air-Spin Windmill (bounded air boost so you always arc cleanly back to ground!)
        f.state = 'air_spin'
        f.stateTimer = 0.26
        if (f.airBoostsUsed < 2) {
          const boost = f.airBoostsUsed === 0 ? 135 : 70
          f.vy = Math.max(f.vy, boost)
          f.airBoostsUsed += 1
        }
        f.attackHitIds = []
        f.comboStep = 2
        f.squashX = 1.24
        f.squashY = 0.82
        this.triggerSlashSmear(f, 'spin')
      } else if (f.state === 'run' || Math.abs(f.vx) > 260) {
        // Run + H Shoulder Ram / Dash Cleave!
        f.state = 'dash_attack'
        f.stateTimer = 0.3
        f.vx = f.facing * 440
        f.attackHitIds = []
        f.comboStep = 0
        f.squashX = 1.32
        f.squashY = 0.78
        this.triggerSlashSmear(f, 'slam')
      } else {
        f.state = 'attack_heavy'
        f.stateTimer = 0.3
        f.attackHitIds = []
        f.comboWindow = 0.6
        f.squashX = 0.86
        f.squashY = 1.22
        this.triggerSlashSmear(f, f.comboStep >= 2 ? 'uppercut' : 'slam')
        if (f.beefyTimer > 0) {
          if (f.isHuman && !f.isRemote) this.shake(0.11, 2.2)
          this.spawnBurstParticles(f.x + f.facing * 45, 8, f.z, '#facc15', 12)
        }
      }
      return
    }

    // Ground/air locomotion (with slippery ice inertia in Chapter 6!)
    const speed = computeMoveSpeed(eff) * (input.run ? 1.42 : 1.0) * (f.beefyTimer > 0 ? 1.12 : 1.0)
    const targetVx = input.moveX * speed
    const targetVz = input.moveZ * speed * 0.72
    const friction = this.chapter.isSlippery ? Math.min(1, dt * 4.5) : Math.min(1, dt * 18)

    f.vx += (targetVx - f.vx) * friction
    f.vz += (targetVz - f.vz) * friction

    if (Math.abs(input.moveX) > 0.1) {
      f.facing = input.moveX > 0 ? 1 : -1
    }

    if (f.y === 0) {
      const moving = Math.hypot(input.moveX, input.moveZ) > 0.12
      f.state = moving ? (input.run ? 'run' : 'walk') : 'idle'
    }

    this.integrateFighterPosition(f, dt, minX, maxX)
  }

  private integrateFighterPosition(
    f: Fighter,
    dt: number,
    minX: number,
    maxX: number,
  ): void {
    f.x = Math.max(minX, Math.min(maxX, f.x + f.vx * dt))
    f.z = clampZ(f.z + f.vz * dt)
  }

  private throwEnemy(f: Fighter, target: Enemy): void {
    target.state = 'airborne'
    target.stunTimer = 0
    target.vx = f.facing * 520
    target.vy = 230
    target.vz = 0
    target.hp -= 18
    f.state = 'attack_heavy'
    f.stateTimer = 0.24
    f.attackHitIds = [target.id]
    this.addFloatingText(target.x, target.y + 62, target.z, 'BOWLED!', '#facc15', 1.3, 'burst')
    this.events.push({ type: 'throw', x: target.x, y: target.z })
    // Knock into nearby enemies like bowling pins!
    for (const other of this.enemies) {
      if (other.id === target.id || other.state === 'dead') continue
      if (
        Math.sign(other.x - target.x) === f.facing &&
        Math.abs(other.x - target.x) < 165 &&
        inDepthBand(other.z, target.z, 44)
      ) {
        this.damageEnemy(f, other, 24, { knockX: f.facing * 240, knockY: 260, isHeavy: true })
      }
    }
  }

  private resolveFighterMeleeHitbox(f: Fighter): void {
    const eff = getEffectiveStats(f)
    const weapon = getWeapon(f.weaponId)
    const reach =
      (weapon.shape === 'spear' || weapon.shape === 'scythe' || weapon.shape === 'greatsword'
        ? 92
        : 76) * (f.beefyTimer > 0 ? 1.35 : 1.0)
    const depthTol = f.beefyTimer > 0 ? 52 : 38
    const isLauncher = f.state === 'attack_heavy' && f.comboStep >= 2
    const isFinisher =
      (f.state === 'attack_light' && f.comboStep === 3) ||
      f.state === 'dash_attack' ||
      f.state === 'attack_heavy'
    const isAir = f.state === 'air_attack' || f.state === 'air_spin'
    const mult =
      f.state === 'dash_attack'
        ? 1.45
        : isLauncher
          ? 1.35
          : f.state === 'attack_heavy'
            ? 1.5
            : f.state === 'air_spin'
              ? 1.24
              : isAir
                ? 1.12
                : f.comboStep === 3
                  ? 1.32
                  : 1.0

    const baseDamage = computeMeleeDamage(eff, mult, f.beefyTimer > 0)

    // Authentic Catfish Hairball Melee Deflection! Smack hairballs back at the boss!
    for (const proj of this.projectiles) {
      if (proj.kind !== 'hairball' || proj.team >= 0 || proj.deflected) continue
      const dx = (proj.x - f.x) * f.facing
      if (dx < -20 || dx > reach + 16 || !inDepthBand(proj.z, f.z, depthTol + 14)) continue
      proj.team = f.team
      proj.ownerId = f.id
      proj.deflected = true
      proj.vx = f.facing * 540
      proj.vy = 140
      proj.damage = Math.round(proj.damage * 2.2)
      proj.life = 2.0
      proj.hitIds = []
      this.hitStopTimer = 0.045
      this.addFloatingText(proj.x, proj.y + 42, proj.z, 'DEFLECTED!', '#fde047', 1.35, 'burst')
      this.events.push({ type: 'parry', x: proj.x, y: proj.z })
    }

    // Hit Enemies
    for (const e of this.enemies) {
      if (e.state === 'dead' || f.attackHitIds.includes(e.id)) continue
      const dx = (e.x - f.x) * f.facing
      if (dx < -16 || dx > reach) continue
      if (!inDepthBand(e.z, f.z, depthTol)) continue
      if (Math.abs(e.y - f.y) > 95) continue

      f.attackHitIds.push(e.id)
      const knockY = isLauncher
        ? 440
        : isAir
          ? 275
          : isFinisher
            ? 210
            : e.y > 10
              ? 240
              : 0
      const knockX =
        f.facing * (isFinisher ? 235 : weapon.passive === 'knockback' ? 175 : 70)
      this.damageEnemy(f, e, baseDamage, {
        knockX,
        knockY,
        isHeavy: isFinisher || isLauncher,
        isAirJuggle: isAir && e.y > 8,
        weaponPassive: weapon.passive,
        passiveChance: weapon.passiveChance,
      })
    }

    // Hit Rival Fighters in Arena PvP or Crown Kiss-Off Mini-Brawl!
    const pvpEnabled =
      this.phase === 'crown_brawl' ||
      this.mode === 'arena_ffa' ||
      this.mode === 'arena_2v2'
    if (pvpEnabled) {
      for (const other of this.fighters) {
        if (other.id === f.id || other.state === 'downed' || f.attackHitIds.includes(other.id))
          continue
        if (this.phase !== 'crown_brawl' && other.team === f.team) continue
        const dx = (other.x - f.x) * f.facing
        if (dx < -14 || dx > reach) continue
        if (!inDepthBand(other.z, f.z, depthTol)) continue
        f.attackHitIds.push(other.id)
        this.damageFighter(other, Math.round(baseDamage * 0.72), f.facing, {
          attackerFighter: f,
          knockY: isLauncher ? 360 : isFinisher ? 180 : 0,
        })
      }
    }

    // Hit Destructible Stage Props
    for (const prop of this.props) {
      if (!prop.destructible || prop.hp <= 0 || f.attackHitIds.includes(prop.id)) continue
      const dx = (prop.x - f.x) * f.facing
      if (dx < -18 || dx > reach + 10) continue
      if (!inDepthBand(prop.z, f.z, depthTol)) continue
      f.attackHitIds.push(prop.id)
      prop.hp -= baseDamage
      prop.hitFlash = 0.14
      this.spawnBurstParticles(prop.x, 22, prop.z, '#d97706', 8)
      if (prop.hp <= 0) {
        this.breakProp(prop, f)
      }
    }
  }

  private damageEnemy(
    attacker: Fighter,
    e: Enemy,
    rawDamage: number,
    opts: {
      knockX?: number
      knockY?: number
      isHeavy?: boolean
      isAirJuggle?: boolean
      element?: ElementType
      weaponPassive?: string
      passiveChance?: number
    } = {},
  ): void {
    let damage = rawDamage
    // Authentic Evil Crystal Wizard Blue (Magic-Only) / Red (Melee-Only) Shield Bubble!
    if (e.elementalShield === 'magic_only' && !opts.element) {
      this.addFloatingText(e.x, e.y + 84, e.z, 'BLUE SHIELD! USE MAGIC!', '#38bdf8', 1.1, 'callout')
      this.spawnBurstParticles(e.x, e.y + 42, e.z, '#38bdf8', 6)
      attacker.vx = -Math.sign(e.x - attacker.x || 1) * 140
      return
    }
    if (e.elementalShield === 'melee_only' && opts.element) {
      this.addFloatingText(e.x, e.y + 84, e.z, 'RED SHIELD! USE SWORD!', '#f87171', 1.1, 'callout')
      this.spawnBurstParticles(e.x, e.y + 42, e.z, '#f87171', 6)
      return
    }
    // When fighting alongside a human player, co-op bots act as gentle sidekicks (never stealing the spotlight!)
    if (!attacker.isHuman && this.mode === 'coop' && this.fighters.some((f) => f.isHuman)) {
      damage = Math.max(2, Math.round(damage * 0.34))
    }
    let isCrit = false
    let wasShattered = false

    // Guaranteed crit after timed parry!
    if (attacker.parryBuffTimer > 0) {
      isCrit = true
      damage = Math.round(damage * 2.0)
      attacker.parryBuffTimer = 0
    } else if (e.frozenTimer > 0) {
      // Shatter crit against frozen enemy!
      isCrit = true
      wasShattered = true
      damage = Math.round(damage * 1.75)
      e.frozenTimer = 0
      this.spawnBurstParticles(e.x, e.y + 32, e.z, '#67e8f9', 14)
    } else if (opts.weaponPassive === 'crit' && this.rng.chance(opts.passiveChance ?? 0.2)) {
      isCrit = true
      damage = Math.round(damage * 1.6)
    }

    // Shield reduces frontal light hits unless heavy/magic/behind
    if (
      e.shielded &&
      !opts.isHeavy &&
      !opts.element &&
      e.stunTimer <= 0 &&
      Math.sign(attacker.x - e.x) === e.facing
    ) {
      damage = Math.max(2, Math.round(damage * 0.4))
    }

    e.hp = Math.max(0, e.hp - damage)
    e.hitFlash = 0.14
    e.squashX = 1.24
    e.squashY = 0.8

    // Passive & Elemental Effects
    const element = opts.element
    if (
      !wasShattered &&
      (element === 'frost' ||
        (opts.weaponPassive === 'freeze' && this.rng.chance(opts.passiveChance ?? 0.2)))
    ) {
      e.frozenTimer = e.isBoss ? 1.1 : 2.3
    }
    if (element === 'flame' || (opts.weaponPassive === 'fire' && this.rng.chance(opts.passiveChance ?? 0.25))) {
      e.burnTimer = 3.2
    }
    if (element === 'venom' || (opts.weaponPassive === 'poison' && this.rng.chance(opts.passiveChance ?? 0.25))) {
      e.poisonTimer = 4.0
    }
    if (
      element === 'storm' ||
      element === 'love' ||
      (opts.weaponPassive === 'stun' && this.rng.chance(opts.passiveChance ?? 0.2))
    ) {
      e.stunTimer = Math.max(e.stunTimer, e.isBoss ? 0.65 : 1.5)
      if (!e.isBoss) e.state = 'stunned'
    }
    if (opts.weaponPassive === 'lifesteal' && this.rng.chance(opts.passiveChance ?? 0.25)) {
      attacker.hp = Math.min(attacker.maxHp, attacker.hp + Math.max(4, Math.round(damage * 0.22)))
    }

    // Authentic Castle Crashers Enemy Weight Knockback & Air Juggling
    const bossResist = e.isBoss ? 0.22 : e.weight === 'heavy' ? 0.45 : e.weight === 'medium' ? 0.85 : 1.0
    const canLaunch =
      !e.isBoss &&
      (e.weight !== 'heavy' || Boolean(opts.isHeavy || opts.element || e.stunTimer > 0))
    if (opts.knockY && opts.knockY > 0 && canLaunch) {
      const liftMult = e.weight === 'heavy' ? 0.62 : e.weight === 'medium' ? 0.88 : 1.04
      e.vy = Math.round(opts.knockY * liftMult)
      e.y = Math.max(e.y, 4)
      e.state = 'airborne'
      if (opts.isAirJuggle) {
        e.juggleHits += 1
      }
    } else if (!e.isBoss && e.state !== 'stunned' && (e.weight !== 'heavy' || opts.isHeavy || opts.element)) {
      e.state = 'hurt'
      e.stateTimer = 0.22
    }
    if (opts.knockX) {
      e.vx = opts.knockX * bossResist
    }

    // Combo, XP, Score & KPIs
    attacker.comboCount += 1
    attacker.comboTimer = 2.6
    if (attacker.comboCount > attacker.maxCombo) attacker.maxCombo = attacker.comboCount
    const juggleMult = opts.isAirJuggle ? 1.5 : 1.0
    const comboMult = 1 + Math.min(1.5, attacker.comboCount * 0.04)
    attacker.score += Math.round(damage * juggleMult * comboMult)
    this.awardXp(attacker, Math.round((isCrit ? 6 : 3) * juggleMult))

    if (attacker.isHuman) {
      this.humanStyle.totalHits += 1
      if (opts.isAirJuggle) this.humanStyle.airJuggleHits += 1
      if (attacker.comboCount > this.humanStyle.maxCombo) {
        this.humanStyle.maxCombo = attacker.comboCount
      }
    } else {
      const kpi = this.botKpis.get(attacker.id)
      if (kpi) {
        kpi.damageDealt += damage
        if (e.isBoss) kpi.bossDamage += damage
        if (attacker.comboCount > kpi.maxCombo) kpi.maxCombo = attacker.comboCount
      }
    }

    // Subtle hit-stop & micro-shake ONLY for the local human player's crits/heavy finishers (zero bot earthquake!)
    if ((isCrit || opts.isHeavy) && attacker.isHuman && !attacker.isRemote) {
      this.hitStopTimer = isCrit ? 0.04 : 0.025
      if (isCrit) this.shake(0.1, 2.2)
    }

    this.addFloatingText(
      e.x + this.rng.range(-12, 12),
      e.y + 46 * e.scale,
      e.z,
      isCrit ? `CRIT ${damage}!` : `${damage}`,
      isCrit ? '#fde047' : opts.isAirJuggle ? '#38bdf8' : '#ffffff',
      isCrit ? 1.38 : 1.0,
      isCrit ? 'crit' : 'damage',
    )

    if (isCrit || (opts.isHeavy && this.rng.chance(0.45))) {
      this.addFloatingText(
        e.x + this.rng.range(-24, 24),
        e.y + 72 * e.scale,
        e.z,
        isCrit ? 'POW!' : 'SMASH!',
        '#fb923c',
        1.25,
        'burst',
      )
    }

    this.spawnBurstParticles(
      e.x,
      e.y + 30,
      e.z,
      isCrit ? '#fde047' : element ? KNIGHTS[attacker.knightId].magicColor : '#f8fafc',
      isCrit ? 10 : 5,
    )

    this.events.push({
      type: isCrit ? 'crit' : 'hit',
      x: e.x,
      y: e.z,
      heavy: Boolean(opts.isHeavy || isCrit),
      element,
    })

    if (opts.isAirJuggle && attacker.comboCount >= 10 && attacker.comboCount % 10 === 0) {
      const botBuddy = this.fighters.find((b) => !b.isHuman && b.state !== 'downed')
      if (botBuddy) this.maybeEmitBotChat(botBuddy, 'juggle')
    }

    // Enemy Death & Loot Drop
    if (e.hp <= 0) {
      e.state = 'dead'
      e.stateTimer = 0.65
      attacker.kills += 1
      attacker.score += e.isBoss ? 1500 : 120
      this.awardXp(attacker, e.xpReward)
      const kpi = this.botKpis.get(attacker.id)
      if (kpi) kpi.kills += 1

      // Drop coins, gems, drumsticks, or rare weapons
      const coinCount = e.isBoss ? 8 : this.rng.int(1, 2)
      for (let i = 0; i < coinCount; i++) {
        this.spawnPickup(e.isBoss && i % 2 === 0 ? 'gem' : 'coin', e.x, e.z, e.isBoss ? 25 : e.goldReward)
      }
      if (e.isBoss || this.rng.chance(attacker.orbId === 'hawkster' ? 0.42 : 0.22)) {
        this.spawnPickup('drumstick', e.x + 16, e.z, 45)
      }
      if (e.isBoss) {
        this.events.push({ type: 'boss_defeat', label: e.name, x: e.x, y: e.z })
        this.shake(0.12, 2.0)
        this.spawnBurstParticles(e.x, 45, e.z, '#facc15', 24)
      }
    }
  }

  private castMagicJump(f: Fighter): void {
    const kDef = KNIGHTS[f.knightId]
    const eff = getEffectiveStats(f)
    f.mp = Math.max(0, f.mp - 18)
    f.state = 'magic_jump'
    f.stateTimer = 0.24
    f.magicJumpCooldown = 1.6
    f.airBoostsUsed = 1
    f.vy = 565
    f.y = Math.max(f.y, 6)
    f.invulnTimer = Math.max(f.invulnTimer, 0.32)
    f.squashX = 0.78
    f.squashY = 1.26
    if (f.isHuman) this.humanStyle.magicCasts += 1

    const dmg = computeMagicDamage(eff, 0.88)
    for (const e of this.enemies) {
      if (e.state === 'dead') continue
      if (Math.hypot(e.x - f.x, (e.z - f.z) * 1.3) <= 105) {
        this.damageEnemy(f, e, dmg, {
          knockX: Math.sign(e.x - f.x || f.facing) * 110,
          knockY: 360,
          isHeavy: true,
          element: kDef.element,
        })
      }
    }

    this.spawnMagicEffect({
      kind: 'jump_burst',
      element: kDef.element,
      x: f.x,
      y: 0,
      z: f.z,
      radius: 78,
      height: 115,
      color: kDef.magicColor,
      glow: kDef.magicGlow,
      life: 0.36,
      maxLife: 0.36,
    })
    this.spawnBurstParticles(f.x, 12, f.z, kDef.magicColor, 14)
    this.addFloatingText(f.x, 86, f.z, 'MAGIC JUMP!', kDef.magicColor, 1.1, 'callout')
    this.events.push({ type: 'magic', element: kDef.element, x: f.x, y: f.z })
  }

  private castMagicSplash(f: Fighter): void {
    const kDef = KNIGHTS[f.knightId]
    const eff = getEffectiveStats(f)
    f.mp = Math.max(0, f.mp - 22)
    f.state = 'magic'
    f.stateTimer = 0.34
    f.squashX = 1.22
    f.squashY = 0.84
    if (f.isHuman) this.humanStyle.magicCasts += 1

    const dmg = computeMagicDamage(eff, 1.15)
    const pillars = splashPillarCountFor(eff) // 2 / 3 / 4 / 5 cascading pillars!
    const reachForward = 120 + pillars * 44
    const radius = 148 + eff.mag * 3

    // Spawn visible towering elemental splash columns along the ground!
    for (let i = 0; i < pillars; i++) {
      const px = f.x + f.facing * (54 + i * 54)
      this.spawnMagicEffect({
        kind: 'pillar',
        element: kDef.element,
        x: px,
        y: 0,
        z: clampZ(f.z + (i % 2 === 0 ? -10 : 10)),
        radius: 36,
        height: 120 + i * 16,
        color: kDef.magicColor,
        glow: kDef.magicGlow,
        life: 0.42 + i * 0.05,
        maxLife: 0.42 + i * 0.05,
      })
    }

    // Venom leaves a lingering toxic cloud hazard!
    if (kDef.element === 'venom') {
      this.hazards.push({
        id: this.uid('haz'),
        kind: 'poison_cloud',
        ownerTeam: f.team,
        x: f.x + f.facing * 50,
        z: f.z,
        radius: 90,
        telegraphTimer: 0.05,
        activeTimer: 2.2,
        damage: Math.round(dmg * 0.45),
        element: 'venom',
        triggered: false,
      })
    }

    // Hit all enemies in splash radius or forward pillar lane
    for (const e of this.enemies) {
      if (e.state === 'dead') continue
      const d = Math.hypot(e.x - f.x, (e.z - f.z) * 1.3)
      const fwd = (e.x - f.x) * f.facing
      const inLane = fwd >= -24 && fwd <= reachForward && inDepthBand(e.z, f.z, 54)
      if (d <= radius || inLane) {
        this.damageEnemy(f, e, dmg, {
          knockX: Math.sign(e.x - f.x || f.facing) * 180,
          knockY: kDef.element === 'storm' ? 280 : 190,
          isHeavy: true,
          element: kDef.element,
        })
      }
    }

    // Arena PvP splash
    if (this.phase === 'crown_brawl' || this.mode === 'arena_ffa' || this.mode === 'arena_2v2') {
      for (const other of this.fighters) {
        if (other.id === f.id || other.state === 'downed') continue
        if (this.phase !== 'crown_brawl' && other.team === f.team) continue
        const d = Math.hypot(other.x - f.x, (other.z - f.z) * 1.3)
        if (d <= radius) {
          this.damageFighter(other, Math.round(dmg * 0.7), Math.sign(other.x - f.x || 1), {
            attackerFighter: f,
            element: kDef.element,
            knockY: 220,
          })
        }
      }
    }

    this.spawnBurstParticles(f.x, f.y + 34, f.z, kDef.magicColor, 16)
    this.addFloatingText(f.x, f.y + 84, f.z, kDef.splashName.toUpperCase() + '!', kDef.magicColor, 1.1, 'callout')
    if (f.isHuman && !f.isRemote) this.shake(0.1, 2.0)
    this.events.push({ type: 'magic', element: kDef.element, x: f.x, y: f.z })
  }

  private castMagicProjectile(f: Fighter): void {
    const kDef = KNIGHTS[f.knightId]
    const eff = getEffectiveStats(f)
    f.mp = Math.max(0, f.mp - 15)
    f.state = 'magic'
    f.stateTimer = 0.24
    if (f.isHuman) this.humanStyle.magicCasts += 1

    const kindMap: Record<ElementType, Projectile['kind']> = {
      storm: 'lightning',
      frost: 'ice_shard',
      flame: 'fireball',
      venom: 'venom_glob',
      love: 'rainbow_heart',
      forge: 'forge_hammer',
      royal: 'royal_bolt',
      necro: 'necro_skull',
    }
    const isAir = f.y > 14
    const count = eff.mag >= 10 ? 2 : 1
    const dmg = computeMagicDamage(eff, isAir ? 1.1 : 0.92)
    for (let i = 0; i < count; i++) {
      this.projectiles.push({
        id: this.uid('proj'),
        ownerId: f.id,
        team: f.team,
        kind: kindMap[kDef.element],
        element: kDef.element,
        x: f.x + f.facing * 26,
        y: f.y + 32,
        z: clampZ(f.z + (count === 2 ? (i === 0 ? -16 : 16) : 0)),
        vx: f.facing * (isAir ? 360 : 480),
        vy: isAir ? -220 : 0,
        vz: 0,
        radius: 20,
        damage: dmg,
        life: 1.6,
        maxLife: 1.6,
        color: kDef.magicColor,
        pierce: kDef.element === 'storm' || kDef.element === 'royal',
        hitIds: [],
      })
    }
    if (isAir && f.airBoostsUsed < 2) {
      f.vy = Math.max(f.vy, 110)
      f.airBoostsUsed += 1
    }
    this.events.push({ type: 'magic', element: kDef.element, x: f.x, y: f.z })
  }

  private resolveEnemyStrike(
    enemy: Enemy,
    rangeX: number,
    rangeZ: number,
    dmgMult: number,
    knockUp = 0,
  ): void {
    const damage = Math.round(enemy.damage * dmgMult)
    for (const f of this.fighters) {
      if (f.state === 'downed' || f.hp <= 0) continue
      const dx = (f.x - enemy.x) * enemy.facing
      if (dx < -28 || dx > rangeX) continue
      if (!inDepthBand(f.z, enemy.z, rangeZ)) continue
      if (f.y > 75 && !enemy.isBoss) continue

      this.damageFighter(f, damage, enemy.facing, {
        attackerEnemy: enemy,
        knockY: knockUp,
      })
    }
  }

  private damageFighter(
    f: Fighter,
    rawDamage: number,
    dir: number,
    opts: {
      attackerEnemy?: Enemy
      attackerFighter?: Fighter
      element?: ElementType
      knockY?: number
    } = {},
  ): void {
    if (f.invulnTimer > 0 || f.state === 'downed') return

    // TIMED PARRY CHECK (within 140ms of blocking!)
    if (f.state === 'block' && f.parryWindow > 0) {
      f.state = 'parry_flash'
      f.stateTimer = 0.22
      f.parryBuffTimer = 2.2
      f.invulnTimer = 0.45
      this.hitStopTimer = 0.04
      if (f.isHuman && !f.isRemote) this.shake(0.09, 2.0)
      this.addFloatingText(f.x, f.y + 74, f.z, 'PARRY!', '#38bdf8', 1.35, 'burst')
      this.spawnBurstParticles(f.x + f.facing * 20, f.y + 32, f.z, '#38bdf8', 12)
      this.events.push({ type: 'parry', x: f.x, y: f.z })

      if (f.isHuman) this.humanStyle.parrySuccesses += 1
      const kpi = this.botKpis.get(f.id)
      if (kpi) kpi.parries += 1

      if (opts.attackerEnemy) {
        opts.attackerEnemy.stunTimer = opts.attackerEnemy.isBoss ? 1.1 : 2.1
        if (!opts.attackerEnemy.isBoss) opts.attackerEnemy.state = 'stunned'
        opts.attackerEnemy.vx = -dir * 160
      } else if (opts.attackerFighter) {
        opts.attackerFighter.stunTimer = 1.4
        opts.attackerFighter.vx = -dir * 160
      }
      return
    }

    // Regular block mitigates 75% damage
    const eff = getEffectiveStats(f)
    const armor = computeArmorReduction(eff, f.beefyTimer > 0)
    const blockMult = f.state === 'block' ? 0.25 : 1.0
    const finalDmg = Math.max(1, Math.round(rawDamage * (1 - armor) * blockMult))

    // Crown Kiss-Off knocks the crown loose without lethal death!
    if (this.phase === 'crown_brawl') {
      f.hp = Math.max(12, f.hp - Math.round(finalDmg * 0.5))
      f.vx = dir * 280
      f.vy = Math.max(200, opts.knockY ?? 0)
      f.y = Math.max(f.y, 4)
      f.state = 'airborne'
      f.invulnTimer = 0.35
      if (this.crownHolderId === f.id && opts.attackerFighter) {
        this.crownHolderId = opts.attackerFighter.id
        this.addFloatingText(opts.attackerFighter.x, 82, opts.attackerFighter.z, 'CROWN STOLEN!', '#facc15', 1.3, 'burst')
      }
      return
    }

    f.hp = Math.max(0, f.hp - finalDmg)
    f.hitFlash = 0.16
    if (f.isHuman) this.humanStyle.damageTaken += finalDmg

    if (opts.element === 'frost' && f.orbId !== 'yeti') f.frozenTimer = 1.1
    if (opts.element === 'flame') f.burnTimer = 2.5
    if (opts.element === 'venom') f.poisonTimer = 3.0

    // Yeti orb chills melee attackers!
    if (f.orbId === 'yeti' && opts.attackerEnemy) {
      opts.attackerEnemy.frozenTimer = Math.max(opts.attackerEnemy.frozenTimer, 1.0)
    }

    if (f.state !== 'block' && f.beefyTimer <= 0) {
      f.state = opts.knockY && opts.knockY > 140 ? 'airborne' : 'hurt'
      f.stateTimer = 0.26
      f.vx = dir * 155
      if (opts.knockY && opts.knockY > 0) {
        f.vy = opts.knockY
        f.y = Math.max(f.y, 4)
      }
      f.invulnTimer = 0.42
    }

    this.addFloatingText(f.x, f.y + 58, f.z, `-${finalDmg}`, '#f87171', 1.0, 'damage')

    if (f.hp <= 0) {
      f.state = 'downed'
      f.downedTimer = 0
      f.reviveProgress = 0
      f.deaths += 1
      if (f.isHuman) this.humanStyle.deaths += 1
      const kpi = this.botKpis.get(f.id)
      if (kpi) kpi.deaths += 1
      if (opts.attackerFighter) {
        opts.attackerFighter.kills += 1
        opts.attackerFighter.score += 400
      }
      this.addFloatingText(f.x, 68, f.z, 'DOWNED! CPR!', '#ef4444', 1.35, 'callout')
      this.events.push({ type: 'death', x: f.x, y: f.z })
    }
  }

  private updateEnemyPhysicsAndStatus(
    e: Enemy,
    dt: number,
    minX: number,
    maxX: number,
  ): void {
    e.animTime += dt
    e.hitFlash = Math.max(0, e.hitFlash - dt)
    e.squashX += (1 - e.squashX) * Math.min(1, dt * 14)
    e.squashY += (1 - e.squashY) * Math.min(1, dt * 14)

    if (e.state === 'dead') {
      e.stateTimer -= dt
      return
    }

    if (e.frozenTimer > 0) e.frozenTimer = Math.max(0, e.frozenTimer - dt)
    if (e.stunTimer > 0) {
      e.stunTimer = Math.max(0, e.stunTimer - dt)
      if (e.stunTimer <= 0 && e.state === 'stunned') e.state = 'chase'
    }
    if (e.burnTimer > 0) {
      e.burnTimer = Math.max(0, e.burnTimer - dt)
      e.hp = Math.max(1, e.hp - 7 * dt)
    }
    if (e.poisonTimer > 0) {
      e.poisonTimer = Math.max(0, e.poisonTimer - dt)
      e.hp = Math.max(1, e.hp - 6 * dt)
    }

    if (e.state === 'hurt') {
      e.stateTimer -= dt
      e.vx *= 0.85
      if (e.stateTimer <= 0) e.state = 'chase'
    } else if (e.state === 'knockdown') {
      e.stateTimer -= dt
      e.vx *= 0.82
      if (e.stateTimer <= 0) e.state = 'chase'
    }

    if (e.y > 0 || e.vy !== 0) {
      e.y += e.vy * dt
      const weightGrav =
        e.weight === 'light' ? 0.88 : e.weight === 'medium' ? 1.18 : 1.45
      e.vy -= GRAVITY * weightGrav * dt
      if (e.y <= 0) {
        e.y = 0
        e.vy = 0
        e.juggleHits = 0
        e.squashX = 1.28
        e.squashY = 0.74
        if (e.state === 'airborne') {
          e.state = 'knockdown'
          e.stateTimer = 0.55
        }
      }
    }

    if (e.isBoss) {
      // A boss is big: keep all of it on screen, however hard it is knocked back.
      const half = bossHalfWidth(e.scale)
      const lo = this.cameraX + half
      const hi = Math.min(this.chapter.length, this.cameraX + VIEW_WIDTH) - half
      e.x = Math.max(lo, Math.min(hi, e.x + e.vx * dt))
    } else {
      e.x = Math.max(minX - 40, Math.min(maxX + 40, e.x + e.vx * dt))
    }
    e.z = clampZ(e.z + e.vz * dt)
  }

  private updateAnimalOrb(f: Fighter, dt: number): void {
    const orb = getOrb(f.orbId)
    if (!orb || f.state === 'downed') return

    const targetX = f.x - f.facing * 36
    const targetY = f.y + 46 + Math.sin(f.animTime * 4.5 + f.slot) * 6
    const targetZ = f.z - 12
    f.orbX += (targetX - f.orbX) * Math.min(1, dt * 8)
    f.orbY += (targetY - f.orbY) * Math.min(1, dt * 8)
    f.orbZ += (targetZ - f.orbZ) * Math.min(1, dt * 8)

    f.orbCooldown = Math.max(0, f.orbCooldown - dt)
    if (f.orbCooldown > 0) return

    if (orb.ability === 'find_food') {
      // Owlet shakes food out of nearby bushes/props!
      const bush = this.props.find(
        (p) => p.hp > 0 && (p.kind === 'bush' || p.kind === 'crate') && Math.hypot(p.x - f.x, p.z - f.z) < 150,
      )
      if (bush) {
        this.spawnPickup('apple', bush.x, bush.z, 32)
        f.orbCooldown = 7.5
      }
    } else if (orb.ability === 'find_treasure') {
      // Pazzo reveals buried X treasure spots!
      const spot = this.props.find(
        (p) => p.kind === 'treasure_x' && !p.revealed && Math.hypot(p.x - f.x, p.z - f.z) < 220,
      )
      if (spot) {
        spot.revealed = true
        this.spawnPickup('gem', spot.x, spot.z, 40)
        this.addFloatingText(spot.x, 56, spot.z, 'TREASURE!', '#facc15', 1.1, 'callout')
        f.orbCooldown = 6.0
      }
    } else if (orb.ability === 'headbutt_downed') {
      // Rammy headbutts knocked-down foes!
      const downed = this.enemies.find(
        (e) =>
          (e.state === 'knockdown' || e.state === 'stunned') &&
          Math.hypot(e.x - f.x, e.z - f.z) < 170,
      )
      if (downed) {
        f.orbX = downed.x
        this.damageEnemy(f, downed, 16, { knockX: f.facing * 120, knockY: 160 })
        f.orbCooldown = 2.2
      }
    } else if (orb.ability === 'chomp_enemy') {
      // Bitey Bat chomps nearby foes!
      const enemy = this.enemies.find(
        (e) => e.state !== 'dead' && Math.hypot(e.x - f.x, e.z - f.z) < 140,
      )
      if (enemy) {
        f.orbX = enemy.x
        this.damageEnemy(f, enemy, 12, { weaponPassive: 'stun', passiveChance: 0.65 })
        f.orbCooldown = 2.6
      }
    }
  }

  private updateProjectiles(dt: number): void {
    const alive: Projectile[] = []
    for (const p of this.projectiles) {
      p.life -= dt
      if (p.life <= 0) continue

      p.x += p.vx * dt
      p.z = clampZ(p.z + p.vz * dt)

      // Returning Boomerang arcs back to owner & magnetically scoops up coins/food!
      if (p.kind === 'boomerang') {
        p.spinAngle = (p.spinAngle ?? 0) + dt * 22
        const owner = this.fighters.find((f) => f.id === p.ownerId)
        if (!p.returning && p.life < p.maxLife * 0.58) {
          p.returning = true
          p.hitIds = [] // can hit enemies a second time on return flight!
        }
        if (p.returning && owner) {
          const dx = owner.x - p.x
          const dz = owner.z - p.z
          const d = Math.hypot(dx, dz)
          if (d < 34) {
            continue // caught cleanly!
          }
          p.vx = (dx / d) * 510
          p.vz = (dz / d) * 320
        } else {
          p.vx *= 0.96
        }
        // Scoop nearby pickups along the boomerang's flight path!
        for (const pick of this.pickups) {
          if (Math.hypot(pick.x - p.x, pick.z - p.z) < 42) {
            pick.x += (p.x - pick.x) * 0.65
            pick.z = clampZ(pick.z + (p.z - pick.z) * 0.65)
          }
        }
      } else if (p.kind === 'bomb') {
        p.y += p.vy * dt
        p.vy -= GRAVITY * 0.82 * dt
        if (p.y <= 0 || p.life <= 0.05) {
          this.detonateBomb(p)
          continue
        }
      } else if (p.kind === 'hairball' || p.kind === 'lava_rock' || p.kind === 'catapult_rock') {
        p.y += p.vy * dt
        p.vy -= GRAVITY * 0.65 * dt
        if (p.y < 0) {
          p.y = 0
          p.vy = -p.vy * 0.45
        }
      } else {
        p.y = Math.max(0, p.y + p.vy * dt)
      }

      let consumed = false

      if (p.team >= 0) {
        // Player/Bot projectile hits enemies
        const owner = this.fighters.find((f) => f.id === p.ownerId)
        for (const e of this.enemies) {
          if (e.state === 'dead' || p.hitIds.includes(e.id)) continue
          if (Math.abs(e.x - p.x) < p.radius + 22 * e.scale && inDepthBand(e.z, p.z, 34)) {
            p.hitIds.push(e.id)
            if (owner) {
              this.damageEnemy(owner, e, p.damage, {
                knockX: Math.sign(p.vx || 1) * (p.kind === 'boomerang' ? 60 : 90),
                isHeavy: p.deflected || p.kind === 'bomb',
                element: p.element,
                weaponPassive: p.kind === 'boomerang' || p.deflected ? 'stun' : undefined,
                passiveChance: p.kind === 'boomerang' || p.deflected ? 1.0 : undefined,
              })
            }
            if (!p.pierce) {
              consumed = true
              break
            }
          }
        }
        // Also hits PvP rivals in Arena / Crown Brawl
        if (
          !consumed &&
          (this.phase === 'crown_brawl' || this.mode === 'arena_ffa' || this.mode === 'arena_2v2')
        ) {
          for (const other of this.fighters) {
            if (other.id === p.ownerId || other.state === 'downed' || p.hitIds.includes(other.id))
              continue
            if (this.phase !== 'crown_brawl' && other.team === p.team) continue
            if (Math.abs(other.x - p.x) < p.radius + 20 && inDepthBand(other.z, p.z, 30)) {
              p.hitIds.push(other.id)
              this.damageFighter(other, Math.round(p.damage * 0.72), Math.sign(p.vx || 1), {
                attackerFighter: owner,
                element: p.element,
              })
              if (!p.pierce) {
                consumed = true
                break
              }
            }
          }
        }
      } else {
        // Enemy projectile hits fighters
        for (const f of this.fighters) {
          if (f.state === 'downed' || p.hitIds.includes(f.id)) continue
          if (Math.abs(f.x - p.x) < p.radius + 18 && inDepthBand(f.z, p.z, 28) && f.y < 68) {
            p.hitIds.push(f.id)
            this.damageFighter(f, p.damage, Math.sign(p.vx || -1), {
              element: p.element,
            })
            consumed = true
            break
          }
        }
      }

      if (!consumed) alive.push(p)
    }
    this.projectiles = alive
  }

  private updateHazards(dt: number): void {
    const alive: HazardZone[] = []
    for (const h of this.hazards) {
      if (h.telegraphTimer > 0) {
        h.telegraphTimer -= dt
        alive.push(h)
        continue
      }
      if (!h.triggered) {
        h.triggered = true
        if (h.kind === 'catapult_ring' || h.kind === 'lava_vent') {
          const human = this.getLocalHuman()
          if (human && Math.abs(human.x - h.x) <= 200) {
            this.shake(0.09, 1.5)
          }
        }
        this.spawnBurstParticles(
          h.x,
          14,
          h.z,
          h.element === 'frost'
            ? '#67e8f9'
            : h.element === 'venom'
              ? '#4ade80'
              : h.kind === 'crystal_beam'
                ? '#f472b6'
                : '#f97316',
          14,
        )
        if (h.ownerTeam < 0) {
          for (const f of this.fighters) {
            if (f.state === 'downed' || f.y > 65) continue
            if (Math.hypot(f.x - h.x, (f.z - h.z) * 1.25) <= h.radius) {
              this.damageFighter(f, h.damage, Math.sign(f.x - h.x || -1), {
                element: h.element,
                knockY: 220,
              })
            }
          }
        } else {
          const owner = this.fighters.find((f) => f.team === h.ownerTeam)
          for (const e of this.enemies) {
            if (e.state === 'dead') continue
            if (Math.hypot(e.x - h.x, (e.z - h.z) * 1.25) <= h.radius && owner) {
              this.damageEnemy(owner, e, h.damage, { element: h.element })
            }
          }
        }
      }
      h.activeTimer -= dt
      if (h.activeTimer > 0) alive.push(h)
    }
    this.hazards = alive
  }

  private updateAmbientHazards(dt: number): void {
    if (this.phase !== 'playing') return
    const zone = this.chapter.zones[this.zoneIndex]
    if (!zone?.ambientHazard) return
    if (this.enemies.length === 0) return

    this.ambientHazardTimer -= dt
    if (this.ambientHazardTimer > 0) return

    const target = this.rng.pick(this.fighters.filter((f) => f.state !== 'downed'))
    if (!target) return

    if (zone.ambientHazard === 'arrow_rain') {
      this.ambientHazardTimer = this.rng.range(2.6, 4.2)
      this.hazards.push({
        id: this.uid('haz'),
        kind: 'arrow_rain',
        ownerTeam: -1,
        x: Math.max(this.cameraX + 80, Math.min(this.cameraX + VIEW_WIDTH - 80, target.x + this.rng.range(-90, 90))),
        z: clampZ(target.z + this.rng.range(-30, 30)),
        radius: 50,
        telegraphTimer: 0.95,
        activeTimer: 0.25,
        damage: 11,
        triggered: false,
      })
    } else if (zone.ambientHazard === 'catapults') {
      this.ambientHazardTimer = this.rng.range(3.0, 4.6)
      this.hazards.push({
        id: this.uid('haz'),
        kind: 'catapult_ring',
        ownerTeam: -1,
        x: target.x + this.rng.range(-50, 50),
        z: clampZ(target.z),
        radius: 64,
        telegraphTimer: 1.15,
        activeTimer: 0.3,
        damage: 18,
        element: 'flame',
        triggered: false,
      })
      const bot = this.fighters.find((b) => !b.isHuman && b.state !== 'downed')
      if (bot) this.maybeEmitBotChat(bot, 'catapult')
    } else if (zone.ambientHazard === 'lava_vents') {
      this.ambientHazardTimer = this.rng.range(3.2, 4.8)
      this.hazards.push({
        id: this.uid('haz'),
        kind: 'lava_vent',
        ownerTeam: -1,
        x: target.x,
        z: clampZ(target.z),
        radius: 56,
        telegraphTimer: 1.0,
        activeTimer: 0.3,
        damage: 20,
        element: 'flame',
        triggered: false,
      })
    } else if (zone.ambientHazard === 'ice_pillars') {
      this.ambientHazardTimer = this.rng.range(3.5, 5.0)
      this.hazards.push({
        id: this.uid('haz'),
        kind: 'ice_nova',
        ownerTeam: -1,
        x: target.x,
        z: clampZ(target.z),
        radius: 58,
        telegraphTimer: 1.0,
        activeTimer: 0.3,
        damage: 18,
        element: 'frost',
        triggered: false,
      })
    } else {
      this.ambientHazardTimer = 4.2
    }
  }

  private breakProp(prop: StageProp, breaker: Fighter): void {
    const kind = prop.lootDrop ?? 'coin'
    if (kind === 'weapon_drop') {
      const pool = WEAPONS.filter((w) => w.price > 0)
      const dropped = this.rng.pick(pool)
      this.spawnPickup('weapon_drop', prop.x, prop.z, 0, dropped.id)
    } else {
      this.spawnPickup(kind, prop.x, prop.z, kind === 'gem' ? 30 : 15)
    }
    breaker.score += 35
  }

  private spawnPickup(
    kind: PickupKind,
    x: number,
    z: number,
    value: number,
    itemId?: string,
  ): void {
    this.pickups.push({
      id: this.uid('pick'),
      kind,
      x,
      y: 26,
      z: clampZ(z),
      vx: this.rng.range(-75, 75),
      vy: this.rng.range(180, 260),
      value,
      itemId,
      life: 24,
      bobPhase: this.rng.range(0, Math.PI * 2),
    })
  }

  private updatePickups(dt: number): void {
    const alive: Pickup[] = []
    for (const p of this.pickups) {
      p.life -= dt
      if (p.life <= 0) continue
      p.bobPhase += dt * 4.5

      if (p.y > 0 || p.vy !== 0) {
        p.x += p.vx * dt
        p.y += p.vy * dt
        p.vy -= GRAVITY * 0.85 * dt
        if (p.y <= 0) {
          p.y = 0
          p.vy = 0
          p.vx = 0
        }
      }

      const humanLowHp = this.fighters.some(
        (h) => h.isHuman && h.hp > 0 && h.hp < h.maxHp * 0.35,
      )
      let taken = false
      for (const f of this.fighters) {
        if (f.state === 'downed') continue
        // Healthy bots politely leave healing food for low-HP human teammates!
        if (
          !f.isHuman &&
          humanLowHp &&
          (p.kind === 'drumstick' || p.kind === 'apple') &&
          f.hp > f.maxHp * 0.45
        ) {
          continue
        }
        if (Math.hypot(f.x - p.x, f.z - p.z) < 38) {
          taken = true
          if (p.kind === 'coin' || p.kind === 'gem') {
            const mult = f.orbId === 'pazzo' || f.orbId === 'cardinal' ? 1.35 : 1.0
            const amt = Math.round(p.value * mult)
            f.gold += amt
            f.score += amt * 2
            this.addFloatingText(p.x, 42, p.z, `+${amt}G`, '#facc15', 0.95, 'xp')
            this.events.push({ type: 'coin', x: p.x, y: p.z })
          } else if (p.kind === 'drumstick' || p.kind === 'apple') {
            const mult = f.orbId === 'piggy' ? 2.0 : 1.0
            const heal = Math.round((p.kind === 'drumstick' ? 52 : 34) * mult)
            f.hp = Math.min(f.maxHp, f.hp + heal)
            this.addFloatingText(f.x, 62, f.z, `+${heal} HP`, '#4ade80', 1.1, 'heal')
            this.events.push({ type: 'pickup', x: p.x, y: p.z })
          } else if (p.kind === 'sandwich') {
            f.sandwiches = Math.min(9, f.sandwiches + 1)
            this.addFloatingText(f.x, 68, f.z, 'BEEFY SANDWICH!', '#fb923c', 1.15, 'callout')
            this.events.push({ type: 'pickup', x: p.x, y: p.z })
          } else if (p.kind === 'weapon_drop' && p.itemId) {
            const w = getWeapon(p.itemId)
            this.addFloatingText(f.x, 76, f.z, `FOUND ${w.name.toUpperCase()}!`, '#38bdf8', 1.2, 'callout')
            this.events.push({ type: 'unlock', label: `weapon:${w.id}`, x: p.x, y: p.z })
          }
          break
        }
      }
      if (!taken) alive.push(p)
    }
    this.pickups = alive
  }

  private updateStageAndCamera(dt: number): void {
    // Title screen endless skirmish
    if (this.mode === 'title') {
      if (this.enemies.length < 3) {
        const types: EnemyArchetype[] = ['barbarian', 'fresh_barbarian', 'shield_barbarian', 'thief_archer']
        // Raiders walk in from just inside either side of the attract fight, never from off screen.
        const fromLeft = this.rng.next() < 0.35
        this.enemies.push(
          createEnemy(
            this.uid('enemy'),
            this.rng.pick(types),
            fromLeft ? TITLE_MIN_X - 20 : TITLE_MAX_X + 30,
            this.rng.range(Z_MIN + 10, TITLE_MAX_Z),
            0.9,
          ),
        )
      }
      return
    }

    // Arena FFA / 2v2 victory check
    if (this.mode === 'arena_ffa' || this.mode === 'arena_2v2') {
      const aliveTeams = new Set(
        this.fighters.filter((f) => f.state !== 'downed' && f.hp > 0).map((f) => f.team),
      )
      if (aliveTeams.size <= 1) {
        const human = this.getLocalHuman()
        const won = human ? aliveTeams.has(human.team) : true
        this.phase = won ? 'victory' : 'defeat'
        this.events.push({ type: 'chapter_clear', label: this.chapter.id })
      }
      return
    }

    // Back-Off Barbarian Survival
    if (this.mode === 'arena_barbarian') {
      const anyAlive = this.fighters.some((f) => f.state !== 'downed' && f.hp > 0)
      if (!anyAlive) {
        this.phase = 'defeat'
        return
      }
      if (this.enemies.length === 0) {
        this.arenaBarbarianWave += 1
        if (this.arenaBarbarianWave > 6) {
          this.phase = 'victory'
          this.events.push({ type: 'chapter_clear', label: 'arena_barbarian' })
          return
        }
        const count = 4 + this.arenaBarbarianWave
        for (let i = 0; i < count; i++) {
          const fromLeft = i % 2 === 0
          this.enemies.push(
            createEnemy(
              this.uid('enemy'),
              i === 0 && this.arenaBarbarianWave >= 4 ? 'boss_war_captain' : 'barbarian',
              fromLeft ? 50 : VIEW_WIDTH - 50,
              clampZ(this.rng.range(Z_MIN + 15, Z_MAX - 15)),
              0.9 + this.arenaBarbarianWave * 0.12,
            ),
          )
        }
      }
      return
    }

    // Victory Crown Kiss-Off Mini-Brawl (8 seconds!)
    if (this.phase === 'crown_brawl') {
      this.crownTimer -= dt
      if (this.crownTimer <= 0) {
        this.phase = 'victory'
        const winner = this.fighters.find((f) => f.id === this.crownHolderId) ?? this.fighters[0]
        if (winner) {
          winner.score += 500
          winner.gold += 80
        }
        this.events.push({ type: 'crown_brawl_end', label: winner?.handle ?? 'Champion' })
        this.events.push({ type: 'chapter_clear', label: this.chapter.id })
      }
      return
    }

    // Check total party wipe
    const aliveHeroes = this.fighters.filter((f) => f.state !== 'downed' && f.hp > 0)
    if (aliveHeroes.length === 0) {
      this.phase = 'defeat'
      return
    }

    // Smooth camera follow (clamped to current zone lock!)
    const leadX = Math.max(...aliveHeroes.map((f) => f.x))
    const maxCamForZone = this.goArrowActive
      ? this.chapter.length - VIEW_WIDTH
      : Math.max(0, Math.min(this.chapter.length - VIEW_WIDTH, this.zoneLockX - VIEW_WIDTH * 0.55))
    const desiredCam = Math.max(this.cameraX, Math.min(maxCamForZone, leadX - VIEW_WIDTH * 0.42))
    this.cameraX += (desiredCam - this.cameraX) * Math.min(1, dt * 6)

    const currentZone = this.chapter.zones[this.zoneIndex]
    if (!currentZone) return

    // Check if players walked into next zone after GO! arrow
    if (this.goArrowActive) {
      const nextZone = this.chapter.zones[this.zoneIndex]
      const triggerX = nextZone ? Math.max(220, nextZone.lockX - 380) : this.chapter.length - 120
      if (leadX >= triggerX || this.mode === 'daily_gauntlet') {
        this.goArrowActive = false
        this.zoneLockX = nextZone.lockX
        this.waveIndex = 0
        this.zoneStarted = true
        this.spawnWave(this.zoneIndex, 0)
      }
      return
    }

    // Wave / Boss progression inside active zone
    const activeEnemies = this.enemies.filter((e) => e.state !== 'dead')
    if (activeEnemies.length === 0 && this.zoneStarted) {
      this.waveIndex += 1
      if (this.waveIndex < currentZone.waves.length) {
        this.spawnWave(this.zoneIndex, this.waveIndex)
      } else if (this.waveIndex === currentZone.waves.length && currentZone.boss) {
        this.spawnBoss(currentZone.boss)
      } else {
        // Zone cleared!
        this.zoneIndex += 1
        this.waveIndex = 0
        this.zoneStarted = false
        this.events.push({ type: 'wave_clear', label: currentZone.label })

        if (this.zoneIndex >= this.chapter.zones.length) {
          // Chapter complete! Start 8-second Crown Kiss-Off Mini-Brawl if chapter has one!
          if (this.chapter.hasCrownBrawl && this.fighters.length >= 2) {
            this.phase = 'crown_brawl'
            this.crownTimer = 8.0
            const topScorer = [...this.fighters].sort((a, b) => b.score - a.score)[0]!
            this.crownHolderId = topScorer.id
            // Heal everyone up for the fun friendly brawl
            for (const f of this.fighters) {
              f.state = 'idle'
              f.hp = Math.max(f.hp, Math.round(f.maxHp * 0.65))
            }
            this.events.push({ type: 'crown_brawl_start', label: topScorer.handle })
            const bot = this.fighters.find((b) => !b.isHuman)
            if (bot) this.maybeEmitBotChat(bot, 'crown_brawl')
          } else {
            this.phase = 'victory'
            this.events.push({ type: 'chapter_clear', label: this.chapter.id })
          }
        } else {
          this.goArrowActive = true
          this.zoneLockX = this.chapter.zones[this.zoneIndex]!.lockX
          // Heal squad slightly between zones and drop a celebratory drumstick
          this.spawnPickup('drumstick', this.cameraX + VIEW_WIDTH * 0.6, 385, 45)
          const bot = this.fighters.find((b) => !b.isHuman && b.state !== 'downed')
          if (bot) this.maybeEmitBotChat(bot, 'wave_clear')
        }
      }
    }
  }

  private spawnWave(zoneIdx: number, waveIdx: number): void {
    const zone = this.chapter.zones[zoneIdx]
    const wave = zone?.waves[waveIdx]
    if (!wave) return
    const solo = this.fighters.length <= 1
    const baseDiff = 0.85 + Math.max(0, this.chapter.number - 1) * 0.1
    const diff = solo ? baseDiff * 0.68 : baseDiff
    const count = this.waveSize(wave.count)
    for (let i = 0; i < count; i++) {
      const fromLeft = wave.fromLeft && i % 2 === 0
      const spawnX = fromLeft
        ? Math.max(40, this.cameraX + 35 + i * 24)
        : Math.min(this.chapter.length - 40, this.cameraX + VIEW_WIDTH - 45 - i * 28)
      const spawnZ = clampZ(Z_MIN + 24 + ((i * 47) % Math.round(Z_MAX - Z_MIN - 40)))
      this.enemies.push(createEnemy(this.uid('enemy'), wave.archetype, spawnX, spawnZ, diff))
    }
  }

  private spawnBoss(archetype: EnemyArchetype): void {
    const solo = this.fighters.length <= 1
    const baseDiff = 0.9 + Math.max(0, this.chapter.number - 1) * 0.08
    const diff = solo ? baseDiff * 0.72 : baseDiff
    const boss = createEnemy(this.uid('boss'), archetype, 0, 385, diff)
    // Enter in the right third of the screen with all of the boss in view.
    const half = bossHalfWidth(boss.scale)
    const right = Math.min(this.chapter.length, this.cameraX + VIEW_WIDTH) - half
    boss.x = Math.max(this.cameraX + VIEW_WIDTH * 0.5, Math.min(right, this.cameraX + VIEW_WIDTH * 0.72))
    this.enemies.push(boss)
    this.shake(0.12, 2.0)
    this.addFloatingText(boss.x, 196, boss.z, boss.name, '#facc15', 1.45, 'burst')
    this.events.push({ type: 'boss_intro', label: boss.name, x: boss.x, y: boss.z })
    const bot = this.fighters.find((b) => !b.isHuman && b.state !== 'downed')
    if (bot) this.maybeEmitBotChat(bot, 'boss_intro')
  }

  getObjectiveSummary(): {
    zoneNumber: number
    totalZones: number
    enemiesLeft: number
    advanceRight: boolean
    bossName: string | null
  } {
    const alive = this.enemies.filter((e) => e.state !== 'dead')
    const boss = alive.find((e) => e.isBoss) ?? null
    return {
      zoneNumber: Math.min(this.chapter.zones.length, this.zoneIndex + 1),
      totalZones: this.chapter.zones.length,
      // Counts the waves still to come in this zone too, so the number only goes down as the
      // next wave arrives instead of jumping back up.
      enemiesLeft: alive.length + this.pendingEnemies(),
      advanceRight: this.goArrowActive && alive.length === 0,
      bossName: boss?.name ?? null,
    }
  }

  /** Enemies (and a boss) still to spawn before the current zone or survival round is clear. */
  private pendingEnemies(): number {
    if (this.mode === 'arena_barbarian') {
      let pending = 0
      for (let wave = this.arenaBarbarianWave + 1; wave <= 6; wave++) pending += 4 + wave
      return pending
    }
    if (this.mode !== 'coop' && this.mode !== 'daily_gauntlet') return 0
    const zone = this.chapter.zones[this.zoneIndex]
    if (!zone || !this.zoneStarted || this.goArrowActive) return 0
    let pending = 0
    for (let i = this.waveIndex + 1; i < zone.waves.length; i++) {
      pending += this.waveSize(zone.waves[i]!.count)
    }
    if (zone.boss && this.waveIndex < zone.waves.length) pending += 1
    return pending
  }

  /** How many enemies a wave of `count` spawns: solo runs face fewer. */
  private waveSize(count: number): number {
    return this.fighters.length <= 1 ? Math.max(2, Math.ceil(count * 0.65)) : count
  }

  private awardXp(f: Fighter, amount: number): void {
    const prevLevel = f.level
    const proxy = {
      level: f.level,
      xp: f.xp,
      unspentPoints: 0,
      stats: f.stats,
      weaponId: f.weaponId,
      orbId: f.orbId,
    }
    const { leveledUp } = grantKnightXp(proxy, amount)
    f.level = proxy.level
    f.xp = proxy.xp
    if (leveledUp && f.level > prevLevel) {
      // Auto-boost bots; humans get points synced back to profile
      if (!f.isHuman) {
        f.stats.str += 1
        f.stats.mag += 1
        f.stats.def += 1
        f.stats.agi += 1
      }
      const eff = getEffectiveStats(f)
      f.maxHp = computeMaxHp(eff, f.level)
      f.maxMp = computeMaxMp(eff, f.level)
      f.hp = f.maxHp
      f.mp = f.maxMp
      this.addFloatingText(f.x, f.y + 88, f.z, `LEVEL ${f.level}!`, '#fde047', 1.45, 'burst')
      this.spawnBurstParticles(f.x, f.y + 42, f.z, '#fde047', 20)
      this.events.push({ type: 'level_up', label: `${f.handle} Lv.${f.level}`, x: f.x, y: f.z })
    }
  }

  private maybeEmitBotChat(bot: Fighter, topic: keyof typeof BOT_CHAT_LINES): void {
    if (this.botChatCooldown > 0 || this.mode === 'title') return
    const lines = BOT_CHAT_LINES[topic]
    if (!lines?.length) return
    this.botChatCooldown = this.rng.range(6.5, 11.5)
    this.events.push({
      type: 'chat_bot',
      botHandle: bot.handle,
      botKnight: bot.knightId,
      chatText: this.rng.pick(lines),
    })
  }

  private shake(duration: number, intensity: number): void {
    if (this.headless) return
    // Strictly capped subtle micro-thump — never excessive screen earthquake!
    const clampedDur = Math.min(0.12, duration)
    const clampedMag = Math.min(2.2, intensity)
    this.shakeTimer = Math.max(this.shakeTimer, clampedDur)
    this.shakeIntensity = Math.max(this.shakeIntensity, clampedMag)
  }

  private spawnBurstParticles(
    x: number,
    y: number,
    z: number,
    color: string,
    count: number,
  ): void {
    if (this.headless) return
    const maxParticles = 240
    for (let i = 0; i < count && this.particles.length < maxParticles; i++) {
      const angle = this.rng.range(0, Math.PI * 2)
      const spd = this.rng.range(60, 240)
      this.particles.push({
        x,
        y,
        z,
        vx: Math.cos(angle) * spd,
        vy: this.rng.range(80, 260),
        vz: Math.sin(angle) * spd * 0.4,
        size: this.rng.range(4, 9),
        color,
        outline: '#111827',
        alpha: 1,
        life: this.rng.range(0.25, 0.55),
        maxLife: 0.55,
        shape: i % 3 === 0 ? 'star' : 'spark',
        rotation: this.rng.range(0, Math.PI * 2),
        vRot: this.rng.range(-8, 8),
      })
    }
  }

  private addFloatingText(
    x: number,
    y: number,
    z: number,
    text: string,
    color: string,
    scale: number,
    kind: FloatingText['kind'],
  ): void {
    if (this.headless) return
    if (this.floatingTexts.length > 36) this.floatingTexts.shift()
    // De-stack nearby simultaneous popups so loot, heals, and POW!/CRIT! callouts stay crisp & legible!
    let px = x
    let py = y
    for (let pass = 0; pass < 4; pass++) {
      const crowded = this.floatingTexts.some(
        (ft) => Math.abs(ft.x - px) < 54 && Math.abs((ft.z - ft.y) - (z - py)) < 26,
      )
      if (!crowded) break
      py += 26
      px += (pass % 2 === 0 ? 1 : -1) * 18
    }
    this.floatingTexts.push({
      id: this.uid('txt'),
      x: px,
      y: py,
      z,
      text,
      color,
      scale,
      life: kind === 'burst' ? 0.85 : 0.7,
      maxLife: kind === 'burst' ? 0.85 : 0.7,
      kind,
    })
  }

  private triggerSlashSmear(
    f: Fighter,
    kind: Fighter['slashSmearKind'],
  ): void {
    const weapon = getWeapon(f.weaponId)
    const kDef = KNIGHTS[f.knightId]
    f.slashSmearKind = kind
    f.slashSmearDuration = kind === 'spin' ? 0.28 : kind === 'uppercut' || kind === 'slam' ? 0.24 : 0.16
    f.slashSmearTimer = f.slashSmearDuration
    f.slashSmearColor =
      weapon.passive === 'fire'
        ? '#fb923c'
        : weapon.passive === 'freeze'
          ? '#67e8f9'
          : weapon.passive === 'poison'
            ? '#4ade80'
            : f.knightId === 'pink'
              ? '#f472b6'
              : kind === 'spin' || kind === 'uppercut'
                ? kDef.magicColor
                : '#fef08a'
  }

  private detonateBomb(p: Projectile): void {
    const owner = this.fighters.find((f) => f.id === p.ownerId)
    if (owner?.isHuman && !owner.isRemote) this.shake(0.1, 1.8)
    this.spawnBurstParticles(p.x, 18, p.z, '#f97316', 22)
    this.spawnMagicEffect({
      kind: 'bomb_blast',
      element: 'flame',
      x: p.x,
      y: 0,
      z: p.z,
      radius: 105,
      height: 95,
      color: '#f97316',
      glow: '#fde047',
      life: 0.36,
      maxLife: 0.36,
    })
    this.addFloatingText(p.x, 76, p.z, 'BOOM!', '#fde047', 1.45, 'burst')
    if (owner) {
      for (const e of this.enemies) {
        if (e.state === 'dead') continue
        if (Math.hypot(e.x - p.x, (e.z - p.z) * 1.3) <= 115) {
          this.damageEnemy(owner, e, p.damage, {
            knockX: Math.sign(e.x - p.x || 1) * 260,
            knockY: 340,
            isHeavy: true,
            element: 'flame',
          })
        }
      }
      for (const prop of this.props) {
        if (!prop.destructible || prop.hp <= 0) continue
        if (Math.hypot(prop.x - p.x, prop.z - p.z) <= 110) {
          prop.hp = 0
          this.breakProp(prop, owner)
        }
      }
    }
  }

  private spawnMagicEffect(fx: Omit<MagicEffect, 'id'>): void {
    if (this.headless) return
    if (this.magicEffects.length > 36) this.magicEffects.shift()
    this.magicEffects.push({ ...fx, id: this.uid('fx') })
  }

  private updateParticlesAndTexts(dt: number): void {
    if (this.headless) return
    this.magicEffects = this.magicEffects.filter((fx) => {
      fx.life -= dt
      return fx.life > 0
    })

    this.particles = this.particles.filter((p) => {
      p.life -= dt
      if (p.life <= 0) return false
      p.x += p.vx * dt
      p.y = Math.max(0, p.y + p.vy * dt)
      p.vy -= GRAVITY * 0.55 * dt
      p.z += p.vz * dt
      p.rotation += p.vRot * dt
      p.alpha = Math.max(0, p.life / p.maxLife)
      return true
    })

    this.floatingTexts = this.floatingTexts.filter((t) => {
      t.life -= dt
      if (t.life <= 0) return false
      t.y += 42 * dt
      return true
    })
  }

  getActiveBoss(): Enemy | null {
    return this.enemies.find((e) => e.isBoss && e.state !== 'dead') ?? null
  }

  getBotKpis(): BotKpi[] {
    return Array.from(this.botKpis.values())
  }

  getHumanStyleSummary(): Record<string, number> {
    const s = this.humanStyle
    const avgCombo =
      s.comboSamples.length > 0
        ? s.comboSamples.reduce((a, b) => a + b, 0) / s.comboSamples.length
        : s.maxCombo
    return {
      avgCombo: Number(avgCombo.toFixed(2)),
      maxCombo: s.maxCombo,
      airJuggleRate:
        s.totalHits > 0 ? Number((s.airJuggleHits / s.totalHits).toFixed(3)) : 0,
      parryRate:
        s.parryAttempts > 0
          ? Number((s.parrySuccesses / s.parryAttempts).toFixed(3))
          : 0,
      magicRatio:
        s.meleeSwings + s.magicCasts > 0
          ? Number((s.magicCasts / (s.meleeSwings + s.magicCasts)).toFixed(3))
          : 0,
      deaths: s.deaths,
      revivesDone: s.revivesDone,
      sessionSeconds: Math.round(s.sessionSeconds),
    }
  }

  getSnapshot(): WorldSnapshot {
    return {
      tick: this.tick,
      mode: this.mode,
      chapterId: this.chapter.id,
      zoneIndex: this.zoneIndex,
      waveIndex: this.waveIndex,
      cameraX: Math.round(this.cameraX),
      goArrowActive: this.goArrowActive,
      phase: this.phase,
      crownTimer: Number(this.crownTimer.toFixed(2)),
      crownHolderId: this.crownHolderId,
      fighters: this.fighters.map((f) => ({
        id: f.id,
        slot: f.slot,
        handle: f.handle,
        isHuman: f.isHuman,
        team: f.team,
        knightId: f.knightId,
        weaponId: f.weaponId,
        orbId: f.orbId,
        x: Math.round(f.x),
        y: Math.round(f.y),
        z: Math.round(f.z),
        facing: f.facing,
        hp: Math.round(f.hp),
        maxHp: f.maxHp,
        mp: Math.round(f.mp),
        maxMp: f.maxMp,
        xp: f.xp,
        level: f.level,
        gold: f.gold,
        score: f.score,
        comboCount: f.comboCount,
        state: f.state,
        beefyTimer: Number(f.beefyTimer.toFixed(2)),
        downedTimer: Number(f.downedTimer.toFixed(2)),
        reviveProgress: Number(f.reviveProgress.toFixed(2)),
      })),
      enemies: this.enemies.slice(0, 24).map((e) => ({
        id: e.id,
        archetype: e.archetype,
        isBoss: e.isBoss,
        x: Math.round(e.x),
        y: Math.round(e.y),
        z: Math.round(e.z),
        facing: e.facing,
        hp: Math.round(e.hp),
        maxHp: e.maxHp,
        state: e.state,
        bossPhase: e.bossPhase,
      })),
    }
  }

  /** Adopts the host's world. `localId` is this player's fighter id; every other fighter is remote. */
  applySnapshot(snap: WorldSnapshot, localId?: string): void {
    this.tick = snap.tick
    this.zoneIndex = snap.zoneIndex
    this.waveIndex = snap.waveIndex
    this.cameraX = snap.cameraX
    this.goArrowActive = snap.goArrowActive
    this.phase = snap.phase
    this.crownTimer = snap.crownTimer
    this.crownHolderId = snap.crownHolderId

    // Reconcile fighters cleanly (preserving exact HP/wave/chapter on host migration!)
    const snapIds = new Set(snap.fighters.map((sf) => sf.id))
    this.fighters = this.fighters.filter((f) => snapIds.has(f.id) || f.id === localId)
    for (const sf of snap.fighters) {
      let existing = this.fighters.find((f) => f.id === sf.id)
      if (!existing) {
        existing = this.buildFighter({
          id: sf.id,
          slot: sf.slot,
          handle: sf.handle,
          isHuman: sf.isHuman,
          isRemote: true,
          team: sf.team,
          knightId: sf.knightId,
          weaponId: sf.weaponId,
          orbId: sf.orbId,
          level: sf.level,
          xp: sf.xp,
          stats: { str: 3, mag: 3, def: 3, agi: 3 },
          gold: sf.gold,
          potions: 2,
          sandwiches: 1,
        })
        this.fighters.push(existing)
      }
      if (localId !== undefined) existing.isRemote = sf.id !== localId
      existing.x = sf.x
      existing.y = sf.y
      existing.z = sf.z
      existing.facing = sf.facing
      existing.hp = sf.hp
      existing.maxHp = sf.maxHp
      existing.mp = sf.mp
      existing.maxMp = sf.maxMp
      existing.xp = sf.xp
      existing.level = sf.level
      existing.gold = sf.gold
      existing.score = sf.score
      existing.comboCount = sf.comboCount
      existing.state = sf.state
      existing.beefyTimer = sf.beefyTimer
      existing.downedTimer = sf.downedTimer
      existing.reviveProgress = sf.reviveProgress
    }

    // Reconcile enemies
    const nextEnemies: Enemy[] = []
    for (const se of snap.enemies) {
      let existing = this.enemies.find((e) => e.id === se.id)
      if (!existing) {
        existing = createEnemy(se.id, se.archetype, se.x, se.z, 1)
      }
      existing.x = se.x
      existing.y = se.y
      existing.z = se.z
      existing.facing = se.facing
      existing.hp = se.hp
      existing.maxHp = se.maxHp
      existing.state = se.state
      existing.bossPhase = se.bossPhase
      nextEnemies.push(existing)
    }
    this.enemies = nextEnemies
  }

  getDailyDate(): string {
    return this.dailyDate
  }
}
