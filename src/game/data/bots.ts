import type { BotPersonality, KnightId, OnlinePlayerEntry } from '../types'

export interface BotRosterEntry {
  handle: string
  personality: BotPersonality
  preferredKnight: KnightId
  preferredWeapon: string
  preferredOrb: string
  level: number
  status: string
}

export const BOT_ROSTER: BotRosterEntry[] = [
  {
    handle: 'sir_kairo',
    personality: 'brawler',
    preferredKnight: 'orange',
    preferredWeapon: 'barbarian_axe',
    preferredOrb: 'snoot',
    level: 9,
    status: 'In Ch.1',
  },
  {
    handle: 'tessa_frost',
    personality: 'mage',
    preferredKnight: 'blue',
    preferredWeapon: 'frostblade',
    preferredOrb: 'beholder',
    level: 11,
    status: 'In Ch.2',
  },
  {
    handle: 'dax_juggle',
    personality: 'juggler',
    preferredKnight: 'green',
    preferredWeapon: 'emerald_fang',
    preferredOrb: 'bitey_bat',
    level: 12,
    status: 'In Ch.3',
  },
  {
    handle: 'bram_tank',
    personality: 'tank',
    preferredKnight: 'royal',
    preferredWeapon: 'royal_halberd',
    preferredOrb: 'yeti',
    level: 14,
    status: 'Arena',
  },
  {
    handle: 'lulu_pink',
    personality: 'trickster',
    preferredKnight: 'pink',
    preferredWeapon: 'lollipop_club',
    preferredOrb: 'owlet',
    level: 10,
    status: 'In Ch.2',
  },
  {
    handle: 'milo_crit',
    personality: 'veteran',
    preferredKnight: 'red',
    preferredWeapon: 'sawblade_mace',
    preferredOrb: 'rammy',
    level: 16,
    status: 'Daily Gauntlet',
  },
  {
    handle: 'nova_axe',
    personality: 'brawler',
    preferredKnight: 'blacksmith',
    preferredWeapon: 'troll_club',
    preferredOrb: 'hawkster',
    level: 13,
    status: 'In Ch.5',
  },
  {
    handle: 'zeno_rush',
    personality: 'juggler',
    preferredKnight: 'orange',
    preferredWeapon: 'dragonfang',
    preferredOrb: 'cardinal',
    level: 15,
    status: 'Arena',
  },
  {
    handle: 'soren_k',
    personality: 'tank',
    preferredKnight: 'blue',
    preferredWeapon: 'ice_hammer',
    preferredOrb: 'piggy',
    level: 8,
    status: 'Lobby',
  },
  {
    handle: 'pika_dash',
    personality: 'trickster',
    preferredKnight: 'green',
    preferredWeapon: 'thief_dagger',
    preferredOrb: 'pazzo',
    level: 7,
    status: 'In Ch.1',
  },
  {
    handle: 'vivi_orb',
    personality: 'mage',
    preferredKnight: 'pink',
    preferredWeapon: 'golden_scepter',
    preferredOrb: 'owlet',
    level: 11,
    status: 'In Ch.4',
  },
  {
    handle: 'ryder_parry',
    personality: 'veteran',
    preferredKnight: 'necro',
    preferredWeapon: 'necro_scythe',
    preferredOrb: 'rammy',
    level: 18,
    status: 'In Ch.7',
  },
  {
    handle: 'orion_bow',
    personality: 'trickster',
    preferredKnight: 'red',
    preferredWeapon: 'pitchfork',
    preferredOrb: 'pazzo',
    level: 6,
    status: 'Lobby',
  },
  {
    handle: 'hana_crusade',
    personality: 'mage',
    preferredKnight: 'blue',
    preferredWeapon: 'candy_cane',
    preferredOrb: 'hawkster',
    level: 9,
    status: 'In Ch.6',
  },
]

export const BOT_CHAT_LINES: Record<string, string[]> = {
  boss_intro: [
    'watch the red rings!',
    'focus boss, clear adds first',
    'here comes the big guy',
    'save magic for phase 2!',
  ],
  catapult: [
    'watch the catapult!',
    'move out of the circles!',
    'incoming boulder!',
  ],
  juggle: [
    'nice juggle',
    'clean air combo!',
    'keep em flying!',
    'combo x20 lets gooo',
  ],
  revive: [
    'got you, hang tight!',
    'on my way for cpr!',
    'back in the fight!',
  ],
  sandwich: [
    'my sandwich!!',
    'BEEFY MODE!!',
    'smash everything lol',
  ],
  wave_clear: [
    'gg clean wave',
    'onward ->',
    'grab that drumstick if u need hp',
    'lets push!',
  ],
  crown_brawl: [
    'that crown is MINE',
    'no mercy for the trophy lol',
    'parry time!',
  ],
  greeting: [
    'glhf team',
    'lets save the princesses',
    'ready for siege',
  ],
}

/**
 * Who the realm shows: the people online, then the AI knights, each marked AI.
 * Only the people count as online.
 */
export function buildSimulatedOnlineRoster(
  humans: OnlinePlayerEntry[],
): OnlinePlayerEntry[] {
  const seen = new Set(humans.map((h) => h.handle.toLowerCase()))
  const bots: OnlinePlayerEntry[] = BOT_ROSTER.filter(
    (b) => !seen.has(b.handle.toLowerCase()),
  ).map((b, i) => ({
    id: `bot_roster_${i}`,
    handle: b.handle,
    knightId: b.preferredKnight,
    level: b.level,
    status: 'AI',
    isHuman: false,
  }))
  return [...humans, ...bots]
}
