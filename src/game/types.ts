export type ElementType =
  | 'storm'
  | 'frost'
  | 'flame'
  | 'venom'
  | 'love'
  | 'forge'
  | 'royal'
  | 'necro'

export type KnightId =
  | 'red'
  | 'blue'
  | 'orange'
  | 'green'
  | 'pink'
  | 'blacksmith'
  | 'royal'
  | 'necro'

export type GameMode =
  | 'title'
  | 'coop'
  | 'arena_ffa'
  | 'arena_2v2'
  | 'arena_barbarian'
  | 'daily_gauntlet'

export type BotPersonality =
  | 'brawler'
  | 'juggler'
  | 'mage'
  | 'tank'
  | 'trickster'
  | 'veteran'

export type WeaponPassive =
  | 'none'
  | 'crit'
  | 'freeze'
  | 'fire'
  | 'stun'
  | 'poison'
  | 'lifesteal'
  | 'knockback'

export type WeaponShape =
  | 'sword'
  | 'mace'
  | 'lollipop'
  | 'axe'
  | 'scythe'
  | 'scepter'
  | 'spear'
  | 'cleaver'
  | 'dagger'
  | 'hammer'
  | 'greatsword'

export interface WeaponDef {
  id: string
  name: string
  shape: WeaponShape
  primaryColor: string
  accentColor: string
  strBonus: number
  magBonus: number
  defBonus: number
  agiBonus: number
  passive: WeaponPassive
  passiveChance: number
  price: number
  unlockChapter?: string
  description: string
}

export interface OrbDef {
  id: string
  name: string
  species:
    | 'owl'
    | 'ram'
    | 'bat'
    | 'elephant'
    | 'dog'
    | 'cardinal'
    | 'yeti'
    | 'beholder'
    | 'pig'
    | 'hawk'
  bodyColor: string
  accentColor: string
  strBonus: number
  magBonus: number
  defBonus: number
  agiBonus: number
  ability:
    | 'find_food'
    | 'headbutt_downed'
    | 'chomp_enemy'
    | 'strength_aura'
    | 'find_treasure'
    | 'loot_hunter'
    | 'frost_shield'
    | 'mana_boost'
    | 'double_food'
    | 'fetch_meat'
  price: number
  unlockChapter?: string
  description: string
}

export interface KnightDef {
  id: KnightId
  name: string
  title: string
  element: ElementType
  primaryColor: string
  secondaryColor: string
  visorAccent: string
  capeColor: string
  magicColor: string
  magicGlow: string
  starter: boolean
  unlockHint: string
  defaultWeapon: string
  splashName: string
  projectileName: string
  airMagicName: string
}

export interface KnightStats {
  str: number
  mag: number
  def: number
  agi: number
}

export interface KnightProgress {
  level: number
  xp: number
  unspentPoints: number
  stats: KnightStats
  weaponId: string
  orbId: string | null
}

export interface PlayerProfile {
  playerId: string
  handle: string
  displayName: string
  selectedKnight: KnightId
  gold: number
  potions: number
  sandwiches: number
  bombs: number
  clearedChapters: string[]
  unlockedKnights: KnightId[]
  unlockedWeapons: string[]
  unlockedOrbs: string[]
  knights: Record<KnightId, KnightProgress>
  dailyStreak: number
  lastDailyDate: string | null
  dailyBestScore: number
  arenaWins: number
  /** Rival knights and barbarians knocked out across every arena match. */
  arenaKos: number
  totalKills: number
  highestCombo: number
  /** Personal bests per campaign stage, keyed by chapter id. */
  stageBests: Record<string, StageBest>
  soundMuted: boolean
  musicMuted: boolean
  /** When this copy last changed (ms). The newer copy wins for gold, supplies and settings. */
  updatedAt: number
}

export interface StageBest {
  score: number
  /** Fastest solo clear in ms; null until the stage is cleared solo. */
  timeMs: number | null
}

export interface FighterInput {
  moveX: number // -1..1
  moveZ: number // -1..1
  run: boolean
  jump: boolean
  light: boolean
  heavy: boolean
  block: boolean
  magicSplash: boolean
  magicProjectile: boolean
  magicJump?: boolean
  bow: boolean
  boomerang?: boolean
  useBomb?: boolean
  usePotion: boolean
  useSandwich: boolean
  emote: boolean
}

export type FighterState =
  | 'idle'
  | 'walk'
  | 'run'
  | 'jump'
  | 'attack_light'
  | 'attack_heavy'
  | 'air_attack'
  | 'air_spin'
  | 'dash_attack'
  | 'magic'
  | 'magic_jump'
  | 'block'
  | 'parry_flash'
  | 'hurt'
  | 'airborne'
  | 'knockdown'
  | 'downed'
  | 'reviving'
  | 'grabbing'
  | 'victory'

export interface BotKpi {
  botId: string
  handle: string
  personality: BotPersonality
  damageDealt: number
  bossDamage: number
  kills: number
  deaths: number
  revives: number
  maxCombo: number
  parries: number
  foodShared: number
  ticksStuck: number
}

export interface Fighter {
  id: string
  slot: number
  handle: string
  isHuman: boolean
  isRemote: boolean
  team: number // 0 = heroes (co-op), 0/1/2/3 in arena
  knightId: KnightId
  weaponId: string
  orbId: string | null
  personality?: BotPersonality
  x: number
  y: number // jump height >= 0
  z: number // depth plane (walkable band)
  vx: number
  vy: number
  vz: number
  facing: 1 | -1
  hp: number
  maxHp: number
  mp: number
  maxMp: number
  xp: number
  level: number
  stats: KnightStats
  gold: number
  potions: number
  sandwiches: number
  bombs: number
  boomerangCooldown: number
  airBoostsUsed: number
  magicJumpCooldown: number
  botAttackCooldown: number
  score: number
  kills: number
  deaths: number
  revives: number
  comboCount: number
  comboTimer: number
  maxCombo: number
  state: FighterState
  stateTimer: number
  comboStep: number // 0..3 for L-L-L-L, L-L-H, XYY air spin
  comboWindow: number
  attackHitIds: string[]
  parryWindow: number // 140ms window from block start
  parryBuffTimer: number // guaranteed crit after successful parry
  invulnTimer: number
  beefyTimer: number // 10s giant mode from Beefy Sandwich
  downedTimer: number
  reviveProgress: number
  grabTargetId: string | null
  frozenTimer: number
  burnTimer: number
  poisonTimer: number
  stunTimer: number
  hitFlash: number
  animTime: number
  // Dan Paladin expressive squash-and-stretch + smear FX timers
  squashX: number
  squashY: number
  slashSmearTimer: number
  slashSmearDuration: number
  slashSmearKind: 'slash' | 'uppercut' | 'spin' | 'slam' | 'magic'
  slashSmearColor: string
  emoteText: string | null
  emoteTimer: number
  orbX: number
  orbY: number
  orbZ: number
  orbCooldown: number
  // Bot internal timers
  botThinkTimer: number
  botReactionDelay: number
  botTargetId: string | null
  botDesiredX: number
  botDesiredZ: number
  botLastX: number
  botStuckTicks: number
  // Edge-triggered button memory
  prevLight: boolean
  prevHeavy: boolean
  prevJump: boolean
  prevBlock: boolean
  prevMagic: boolean
  prevProjectile: boolean
  prevMagicJump: boolean
  prevBow: boolean
  prevBoomerang: boolean
  prevBomb: boolean
  prevPotion: boolean
  prevSandwich: boolean
  prevEmote: boolean
}

export type EnemyWeight = 'light' | 'medium' | 'heavy' | 'boss'

export type EnemyArchetype =
  | 'barbarian'
  | 'fresh_barbarian'
  | 'shield_barbarian'
  | 'thief_archer'
  | 'troll'
  | 'bear_rider'
  | 'conehead'
  | 'bomb_engineer'
  | 'frost_minion'
  | 'clockwork_turret'
  | 'skeleton'
  | 'boss_war_captain'
  | 'boss_barbehemoth'
  | 'boss_troll_mother'
  | 'boss_catfish'
  | 'boss_cyclops'
  | 'boss_frost_sovereign'
  | 'boss_necromancer'
  | 'boss_crystal_wizard'

export interface Enemy {
  id: string
  archetype: EnemyArchetype
  name: string
  isBoss: boolean
  weight: EnemyWeight
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  facing: 1 | -1
  hp: number
  maxHp: number
  damage: number
  speed: number
  scale: number
  state:
    | 'idle'
    | 'chase'
    | 'windup'
    | 'attack'
    | 'special_windup'
    | 'special'
    | 'hurt'
    | 'airborne'
    | 'knockdown'
    | 'stunned'
    | 'grabbed'
    | 'dead'
  stateTimer: number
  attackCooldown: number
  specialCooldown: number
  bossPhase: number
  bossAction: string
  elementalShield: 'none' | 'magic_only' | 'melee_only'
  telegraphX: number
  telegraphZ: number
  telegraphRadius: number
  shielded: boolean
  frozenTimer: number
  burnTimer: number
  poisonTimer: number
  stunTimer: number
  hitFlash: number
  animTime: number
  squashX: number
  squashY: number
  xpReward: number
  goldReward: number
  juggleHits: number
}

export interface Projectile {
  id: string
  ownerId: string
  team: number // -1 = enemy, >=0 = fighter team
  kind:
    | 'arrow'
    | 'boomerang'
    | 'lightning'
    | 'ice_shard'
    | 'fireball'
    | 'venom_glob'
    | 'rainbow_heart'
    | 'forge_hammer'
    | 'royal_bolt'
    | 'necro_skull'
    | 'catapult_rock'
    | 'hairball'
    | 'bomb'
    | 'crystal_orb'
    | 'lava_rock'
    | 'ice_pillar'
    | 'rain_arrow'
  element?: ElementType
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  radius: number
  damage: number
  life: number
  maxLife: number
  color: string
  pierce: boolean
  hitIds: string[]
  returning?: boolean
  deflected?: boolean
  spinAngle?: number
  targetX?: number
  targetZ?: number
}

export interface MagicEffect {
  id: string
  kind: 'pillar' | 'jump_burst' | 'dust_puff' | 'bomb_blast' | 'parry_ring'
  element?: ElementType
  x: number
  y: number
  z: number
  radius: number
  height: number
  color: string
  glow: string
  life: number
  maxLife: number
}

export interface StageProp {
  id: string
  kind:
    | 'crate'
    | 'barrel'
    | 'weapon_rack'
    | 'bush'
    | 'battering_ram'
    | 'treasure_x'
    | 'spike_trap'
    | 'ice_pillar'
    | 'mushroom'
    | 'tent'
  x: number
  z: number
  hp: number
  maxHp: number
  destructible: boolean
  revealed: boolean
  lootDrop?: PickupKind
  hitFlash: number
}

export type PickupKind =
  | 'coin'
  | 'gem'
  | 'drumstick'
  | 'apple'
  | 'potion'
  | 'sandwich'
  | 'weapon_drop'
  | 'orb_drop'
  | 'crown'

export interface Pickup {
  id: string
  kind: PickupKind
  x: number
  y: number
  z: number
  vx: number
  vy: number
  value: number
  itemId?: string
  life: number
  bobPhase: number
}

export interface HazardZone {
  id: string
  kind:
    | 'catapult_ring'
    | 'arrow_rain'
    | 'lava_vent'
    | 'ice_nova'
    | 'poison_cloud'
    | 'lightning_strike'
    | 'crystal_beam'
  ownerTeam: number // -1 = enemy, >=0 = hero
  x: number
  z: number
  radius: number
  telegraphTimer: number
  activeTimer: number
  damage: number
  element?: ElementType
  triggered: boolean
}

export interface Particle {
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  size: number
  color: string
  outline?: string
  alpha: number
  life: number
  maxLife: number
  shape: 'circle' | 'star' | 'spark' | 'heart' | 'smoke' | 'shard' | 'ring' | 'confetti'
  rotation: number
  vRot: number
}

export interface FloatingText {
  id: string
  x: number
  y: number
  z: number
  text: string
  color: string
  scale: number
  life: number
  maxLife: number
  kind: 'damage' | 'crit' | 'burst' | 'heal' | 'xp' | 'callout'
}

export interface CutsceneBeat {
  speaker: string
  portrait: string
  text: string
  mood: 'panic' | 'heroic' | 'villain' | 'funny'
}

export interface WaveSpawn {
  archetype: EnemyArchetype
  count: number
  fromLeft?: boolean
}

export interface ChapterZone {
  lockX: number
  label: string
  waves: WaveSpawn[]
  boss?: EnemyArchetype
  ambientHazard?: 'arrow_rain' | 'catapults' | 'poison_shrooms' | 'rapids_rocks' | 'lava_vents' | 'ice_pillars' | 'necromancer_bolts'
}

export interface ChapterDef {
  id: string
  number: number
  name: string
  subtitle: string
  theme:
    | 'castle_siege'
    | 'barbarian_camp'
    | 'thieves_forest'
    | 'catfish_rapids'
    | 'lava_keep'
    | 'frostbite_glacier'
    | 'wizards_citadel'
    | 'arena'
  length: number
  mapPos: { x: number; y: number }
  introCutscene: CutsceneBeat[]
  outroCutscene: CutsceneBeat[]
  zones: ChapterZone[]
  unlockWeaponId?: string
  unlockOrbId?: string
  unlockKnightId?: KnightId
  hasCrownBrawl: boolean
  isRaftStage?: boolean
  isSlippery?: boolean
  rewardGold: number
  rewardXp: number
}

export interface ChatMessage {
  id: string
  at: number
  handle: string
  knightId: KnightId
  text: string
  isBot?: boolean
  isSystem?: boolean
}

export interface OnlinePlayerEntry {
  id: string
  handle: string
  knightId: KnightId
  level: number
  status: string
  isHuman: boolean
}

export interface HumanStyleStats {
  totalHits: number
  airJuggleHits: number
  parryAttempts: number
  parrySuccesses: number
  magicCasts: number
  meleeSwings: number
  maxCombo: number
  comboSamples: number[]
  damageTaken: number
  deaths: number
  revivesDone: number
  sessionSeconds: number
}

export interface SimEvent {
  type:
    | 'hit'
    | 'crit'
    | 'parry'
    | 'magic'
    | 'coin'
    | 'pickup'
    | 'level_up'
    | 'boss_intro'
    | 'boss_defeat'
    | 'wave_clear'
    | 'chapter_clear'
    | 'crown_brawl_start'
    | 'crown_brawl_end'
    | 'revive'
    | 'death'
    | 'beefy'
    | 'chat_bot'
    | 'jump'
    | 'throw'
    | 'unlock'
  x?: number
  y?: number
  element?: ElementType
  label?: string
  botHandle?: string
  botKnight?: KnightId
  chatText?: string
  heavy?: boolean
}

export interface WorldSnapshot {
  tick: number
  mode: GameMode
  chapterId: string
  zoneIndex: number
  waveIndex: number
  cameraX: number
  goArrowActive: boolean
  phase: 'playing' | 'crown_brawl' | 'victory' | 'defeat'
  crownTimer: number
  crownHolderId: string | null
  fighters: Array<{
    id: string
    slot: number
    handle: string
    isHuman: boolean
    team: number
    knightId: KnightId
    weaponId: string
    orbId: string | null
    x: number
    y: number
    z: number
    facing: 1 | -1
    hp: number
    maxHp: number
    mp: number
    maxMp: number
    xp: number
    level: number
    gold: number
    score: number
    comboCount: number
    state: FighterState
    beefyTimer: number
    downedTimer: number
    reviveProgress: number
  }>
  enemies: Array<{
    id: string
    archetype: EnemyArchetype
    isBoss: boolean
    x: number
    y: number
    z: number
    facing: 1 | -1
    hp: number
    maxHp: number
    state: Enemy['state']
    bossPhase: number
  }>
}
