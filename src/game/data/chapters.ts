import { SeededRng } from '../engine/rng'
import type { ChapterDef, EnemyArchetype } from '../types'

export const CHAPTERS: ChapterDef[] = [
  {
    id: 'ch1',
    number: 1,
    name: "Home Castle & Drawbridge Siege",
    subtitle: 'Defend the drawbridge, smash the battering ram, and chase the raiders!',
    theme: 'castle_siege',
    length: 2500,
    mapPos: { x: 11, y: 66 },
    introCutscene: [
      {
        speaker: 'Evil Crystal Wizard',
        portrait: 'boss_crystal_wizard',
        text: 'Mwahahaha! Your shiny Radiant Crystal AND all four Princesses are mine! Enjoy my Barbarian houseguests!',
        mood: 'villain',
      },
      {
        speaker: 'King Buffington',
        portrait: 'royal',
        text: 'MY CRYSTAL! MY FEAST! Knights, charge across the drawbridge and crash their helmets!',
        mood: 'panic',
      },
    ],
    outroCutscene: [
      {
        speaker: 'War Captain',
        portrait: 'boss_war_captain',
        text: 'Urgh... wait till the Barbehemoth hears about this! Retreat to the War Camp!',
        mood: 'funny',
      },
    ],
    zones: [
      {
        lockX: 620,
        label: 'Courtyard Ambush',
        ambientHazard: 'arrow_rain',
        waves: [
          { archetype: 'barbarian', count: 4 },
          { archetype: 'barbarian', count: 3, fromLeft: true },
          { archetype: 'fresh_barbarian', count: 2 },
        ],
      },
      {
        lockX: 1380,
        label: 'Drawbridge Battering Ram',
        ambientHazard: 'arrow_rain',
        waves: [
          { archetype: 'barbarian', count: 4 },
          { archetype: 'shield_barbarian', count: 2 },
          { archetype: 'thief_archer', count: 2 },
        ],
      },
      {
        lockX: 2150,
        label: 'War Captain Breach',
        waves: [
          { archetype: 'barbarian', count: 3 },
          { archetype: 'fresh_barbarian', count: 2, fromLeft: true },
        ],
        boss: 'boss_war_captain',
      },
    ],
    unlockWeaponId: 'sawblade_mace',
    unlockOrbId: 'rammy',
    hasCrownBrawl: true,
    rewardGold: 160,
    rewardXp: 240,
  },
  {
    id: 'ch2',
    number: 2,
    name: 'Barbarian War Camp',
    subtitle: 'Dodge catapult boulders and topple the towering Barbehemoth!',
    theme: 'barbarian_camp',
    length: 2650,
    mapPos: { x: 25, y: 52 },
    introCutscene: [
      {
        speaker: 'Drum Raider',
        portrait: 'barbarian',
        text: 'BOOM-BOOM-CRASH! Unleash the catapults! Wake up the BARBEHEMOTH!',
        mood: 'villain',
      },
      {
        speaker: 'Red Knight',
        portrait: 'red',
        text: 'Watch the red rings on the ground—and aim for his giant horned chin!',
        mood: 'heroic',
      },
    ],
    outroCutscene: [
      {
        speaker: 'Princess Ruby',
        portrait: 'pink',
        text: 'My heroes! Wait... why are you all glaring at each other for the Trophy Crown?!',
        mood: 'funny',
      },
    ],
    zones: [
      {
        lockX: 680,
        label: 'Raider Tents',
        ambientHazard: 'catapults',
        waves: [
          { archetype: 'barbarian', count: 4 },
          { archetype: 'fresh_barbarian', count: 3 },
        ],
      },
      {
        lockX: 1480,
        label: 'Shield Wall',
        ambientHazard: 'catapults',
        waves: [
          { archetype: 'shield_barbarian', count: 3 },
          { archetype: 'fresh_barbarian', count: 3, fromLeft: true },
          { archetype: 'thief_archer', count: 2 },
        ],
      },
      {
        lockX: 2280,
        label: 'THE BARBEHEMOTH',
        ambientHazard: 'catapults',
        waves: [{ archetype: 'barbarian', count: 2 }],
        boss: 'boss_barbehemoth',
      },
    ],
    unlockWeaponId: 'lollipop_club',
    unlockOrbId: 'bitey_bat',
    unlockKnightId: 'pink',
    hasCrownBrawl: true,
    rewardGold: 260,
    rewardXp: 380,
  },
  {
    id: 'ch3',
    number: 3,
    name: "Thieves' Forest & Troll Marsh",
    subtitle: 'Survive archer ambushes, toxic spores, and the furious Troll Mother!',
    theme: 'thieves_forest',
    length: 2700,
    mapPos: { x: 39, y: 36 },
    introCutscene: [
      {
        speaker: 'Forest Thief',
        portrait: 'thief_archer',
        text: 'Stand and deliver your gold coins! Also don’t step on those glowing mushrooms... oops.',
        mood: 'funny',
      },
    ],
    outroCutscene: [
      {
        speaker: 'Owlet',
        portrait: 'blue',
        text: 'Hoo-hoo! The Troll Mother fled into the reeds—next stop, the raging rapids!',
        mood: 'heroic',
      },
    ],
    zones: [
      {
        lockX: 700,
        label: 'Canopy Ambush',
        ambientHazard: 'poison_shrooms',
        waves: [
          { archetype: 'thief_archer', count: 4 },
          { archetype: 'troll', count: 4, fromLeft: true },
        ],
      },
      {
        lockX: 1520,
        label: 'Spore Clearing',
        ambientHazard: 'poison_shrooms',
        waves: [
          { archetype: 'troll', count: 6 },
          { archetype: 'thief_archer', count: 3 },
        ],
      },
      {
        lockX: 2320,
        label: 'TROLL MOTHER LAIR',
        waves: [{ archetype: 'troll', count: 4 }],
        boss: 'boss_troll_mother',
      },
    ],
    unlockWeaponId: 'thief_dagger',
    unlockOrbId: 'pazzo',
    hasCrownBrawl: true,
    rewardGold: 320,
    rewardXp: 460,
  },
  {
    id: 'ch4',
    number: 4,
    name: 'Rapids & Catfish River',
    subtitle: 'Battle bear riders atop rushing wooden rafts and tame the Giant Catfish!',
    theme: 'catfish_rapids',
    length: 2550,
    mapPos: { x: 52, y: 58 },
    isRaftStage: true,
    introCutscene: [
      {
        speaker: 'Blue Knight',
        portrait: 'blue',
        text: 'Hold onto the logs! Bear riders incoming—and something HUGE is swimming under the raft!',
        mood: 'panic',
      },
    ],
    outroCutscene: [
      {
        speaker: 'Blacksmith',
        portrait: 'blacksmith',
        text: 'Splendid thrashing! Take my hammer and join me at the forge anytime!',
        mood: 'heroic',
      },
    ],
    zones: [
      {
        lockX: 700,
        label: 'Whitewater Rapids',
        ambientHazard: 'rapids_rocks',
        waves: [
          { archetype: 'bear_rider', count: 3 },
          { archetype: 'thief_archer', count: 3 },
        ],
      },
      {
        lockX: 1480,
        label: 'Waterfall Gauntlet',
        ambientHazard: 'rapids_rocks',
        waves: [
          { archetype: 'bear_rider', count: 4 },
          { archetype: 'troll', count: 4, fromLeft: true },
        ],
      },
      {
        lockX: 2200,
        label: 'GIANT CATFISH',
        waves: [{ archetype: 'bear_rider', count: 2 }],
        boss: 'boss_catfish',
      },
    ],
    unlockWeaponId: 'fish_flail',
    unlockOrbId: 'piggy',
    unlockKnightId: 'blacksmith',
    hasCrownBrawl: true,
    rewardGold: 380,
    rewardXp: 540,
  },
  {
    id: 'ch5',
    number: 5,
    name: "Cyclops' Fortress & Lava Keep",
    subtitle: 'Storm Conehead battalions, dodge lava vents, and crash the Groom Cyclops wedding!',
    theme: 'lava_keep',
    length: 2800,
    mapPos: { x: 65, y: 40 },
    introCutscene: [
      {
        speaker: 'Groom Cyclops',
        portrait: 'boss_cyclops',
        text: 'NOBODY OBJECTS AT MY LAVA WEDDING! Coneheads, light the bombs!',
        mood: 'villain',
      },
    ],
    outroCutscene: [
      {
        speaker: 'Princess Amber',
        portrait: 'orange',
        text: 'That tux did NOT survive the lava vents. Onward to the Frozen Glacier!',
        mood: 'funny',
      },
    ],
    zones: [
      {
        lockX: 740,
        label: 'Obsidian Drawgate',
        ambientHazard: 'lava_vents',
        waves: [
          { archetype: 'conehead', count: 4 },
          { archetype: 'bomb_engineer', count: 3 },
        ],
      },
      {
        lockX: 1580,
        label: 'Foundry Bridge',
        ambientHazard: 'lava_vents',
        waves: [
          { archetype: 'conehead', count: 4, fromLeft: true },
          { archetype: 'bomb_engineer', count: 3 },
          { archetype: 'shield_barbarian', count: 2 },
        ],
      },
      {
        lockX: 2420,
        label: 'GROOM CYCLOPS',
        ambientHazard: 'lava_vents',
        waves: [{ archetype: 'conehead', count: 2 }],
        boss: 'boss_cyclops',
      },
    ],
    unlockWeaponId: 'dragonfang',
    unlockOrbId: 'beholder',
    unlockKnightId: 'royal',
    hasCrownBrawl: true,
    rewardGold: 450,
    rewardXp: 640,
  },
  {
    id: 'ch6',
    number: 6,
    name: 'Frostbite Glacier & Industrial Castle',
    subtitle: 'Keep your footing on slick ice ledges and shatter the teleporting Frost Sovereign!',
    theme: 'frostbite_glacier',
    length: 2800,
    mapPos: { x: 78, y: 24 },
    isSlippery: true,
    introCutscene: [
      {
        speaker: 'Frost Sovereign',
        portrait: 'boss_frost_sovereign',
        text: 'Your swords are dull and your boots have ZERO traction. Freeze in place, little knights!',
        mood: 'villain',
      },
    ],
    outroCutscene: [
      {
        speaker: 'Green Knight',
        portrait: 'green',
        text: 'The glacier fortress is down! Only the Wizard Citadel remains!',
        mood: 'heroic',
      },
    ],
    zones: [
      {
        lockX: 740,
        label: 'Glacier Ridge',
        ambientHazard: 'ice_pillars',
        waves: [
          { archetype: 'frost_minion', count: 5 },
          { archetype: 'clockwork_turret', count: 2 },
        ],
      },
      {
        lockX: 1600,
        label: 'Clockwork Ramparts',
        ambientHazard: 'ice_pillars',
        waves: [
          { archetype: 'frost_minion', count: 4 },
          { archetype: 'clockwork_turret', count: 3 },
          { archetype: 'conehead', count: 2, fromLeft: true },
        ],
      },
      {
        lockX: 2420,
        label: 'FROST SOVEREIGN',
        ambientHazard: 'ice_pillars',
        waves: [{ archetype: 'frost_minion', count: 2 }],
        boss: 'boss_frost_sovereign',
      },
    ],
    unlockWeaponId: 'ice_hammer',
    unlockOrbId: 'yeti',
    hasCrownBrawl: true,
    rewardGold: 520,
    rewardXp: 760,
  },
  {
    id: 'ch7',
    number: 7,
    name: "Wizard's Citadel (Finale)",
    subtitle: 'Defeat the Dark Necromancer and shatter the Evil Crystal Wizard to save the realm!',
    theme: 'wizards_citadel',
    length: 2950,
    mapPos: { x: 89, y: 50 },
    introCutscene: [
      {
        speaker: 'Dark Necromancer',
        portrait: 'boss_necromancer',
        text: 'Rise, my skeletal vanguard! None pass the Citadel Gate alive!',
        mood: 'villain',
      },
      {
        speaker: 'Evil Crystal Wizard',
        portrait: 'boss_crystal_wizard',
        text: 'And when he is done, the Radiant Crystal will turn your whole squad into lawn ornaments!',
        mood: 'villain',
      },
    ],
    outroCutscene: [
      {
        speaker: 'King Buffington',
        portrait: 'royal',
        text: 'HUZZAH! The Radiant Crystal is restored, the Princesses are safe, and the feast resumes!',
        mood: 'heroic',
      },
    ],
    zones: [
      {
        lockX: 760,
        label: 'Bone Courtyard',
        ambientHazard: 'necromancer_bolts',
        waves: [
          { archetype: 'skeleton', count: 6 },
          { archetype: 'conehead', count: 3, fromLeft: true },
        ],
      },
      {
        lockX: 1620,
        label: 'THE DARK NECROMANCER',
        ambientHazard: 'necromancer_bolts',
        waves: [{ archetype: 'skeleton', count: 4 }],
        boss: 'boss_necromancer',
      },
      {
        lockX: 2560,
        label: 'EVIL CRYSTAL WIZARD',
        ambientHazard: 'necromancer_bolts',
        waves: [{ archetype: 'skeleton', count: 3 }],
        boss: 'boss_crystal_wizard',
      },
    ],
    unlockWeaponId: 'crystal_greatsword',
    unlockKnightId: 'necro',
    hasCrownBrawl: true,
    rewardGold: 850,
    rewardXp: 1200,
  },
]

export const CHAPTER_BY_ID: Record<string, ChapterDef> = Object.fromEntries(
  CHAPTERS.map((c) => [c.id, c]),
)

export function getChapter(id: string): ChapterDef {
  return CHAPTER_BY_ID[id] ?? CHAPTERS[0]!
}

export function buildDailyGauntletChapter(seed: number, isoDate: string): ChapterDef {
  const rng = new SeededRng(seed)
  const bossPool: EnemyArchetype[] = [
    'boss_war_captain',
    'boss_barbehemoth',
    'boss_troll_mother',
    'boss_catfish',
    'boss_cyclops',
    'boss_frost_sovereign',
    'boss_necromancer',
    'boss_crystal_wizard',
  ]
  const minionPool: EnemyArchetype[] = [
    'barbarian',
    'fresh_barbarian',
    'shield_barbarian',
    'thief_archer',
    'troll',
    'bear_rider',
    'conehead',
    'frost_minion',
    'skeleton',
  ]
  const selectedBosses: EnemyArchetype[] = []
  while (selectedBosses.length < 5) {
    const pick = rng.pick(bossPool)
    if (!selectedBosses.includes(pick)) selectedBosses.push(pick)
  }

  return {
    id: `daily-${isoDate}`,
    number: 99,
    name: `Daily Gauntlet (${isoDate})`,
    subtitle: '5-Wave Seeded Boss Rush — Beat the global daily leaderboard!',
    theme: 'wizards_citadel',
    length: 1400,
    mapPos: { x: 50, y: 18 },
    introCutscene: [
      {
        speaker: 'Arena Herald',
        portrait: 'royal',
        text: `Daily Gauntlet ${isoDate}! Five relentless boss waves — keep your combo alive for massive multipliers!`,
        mood: 'heroic',
      },
    ],
    outroCutscene: [
      {
        speaker: 'Arena Herald',
        portrait: 'royal',
        text: 'Daily Gauntlet conquered! Your score has been etched onto the global board!',
        mood: 'heroic',
      },
    ],
    zones: selectedBosses.map((boss, i) => ({
      lockX: 700,
      label: `Gauntlet Wave ${i + 1}/5`,
      waves: [
        { archetype: rng.pick(minionPool), count: 2 + Math.floor(i / 2) },
        { archetype: rng.pick(minionPool), count: 2, fromLeft: true },
      ],
      boss,
    })),
    hasCrownBrawl: false,
    rewardGold: 500,
    rewardXp: 750,
  }
}
