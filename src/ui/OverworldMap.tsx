import { useState } from 'react'
import {
  Check,
  Coins,
  Compass,
  Flame,
  FlaskConical,
  Lock,
  PawPrint,
  Shield,
  Skull,
  Sparkles,
  Sword,
  Swords,
  Users,
  Utensils,
  X,
} from 'lucide-react'
import { CHAPTERS } from '../game/data/chapters'
import { KNIGHT_LIST, KNIGHTS } from '../game/data/knights'
import { ORBS } from '../game/data/orbs'
import { WEAPONS } from '../game/data/weapons'
import { allocateStatPoint, xpForNextLevel } from '../game/profile'
import { getKnightPortraitUrl } from '../game/render/spriteAtlas'
import type { EnemyArchetype, GameMode, PlayerProfile } from '../game/types'

const BOSS_LABELS: Partial<Record<EnemyArchetype, string>> = {
  boss_war_captain: 'War Captain',
  boss_barbehemoth: 'The Barbehemoth',
  boss_troll_mother: 'Troll Mother',
  boss_catfish: 'Giant Catfish',
  boss_cyclops: 'Groom Cyclops',
  boss_frost_sovereign: 'Frost Sovereign',
  boss_necromancer: 'Dark Necromancer',
  boss_crystal_wizard: 'Evil Crystal Wizard',
}

interface OverworldMapProps {
  profile: PlayerProfile
  includeBots: boolean
  onToggleBots: (v: boolean) => void
  onUpdateProfile: (next: PlayerProfile) => void
  onStartStage: (mode: GameMode, chapterId: string) => void
  onClose: () => void
}

export function OverworldMap({
  profile,
  includeBots,
  onToggleBots,
  onUpdateProfile,
  onStartStage,
  onClose,
}: OverworldMapProps) {
  const [tab, setTab] = useState<'map' | 'knights' | 'weapons' | 'orbs'>('map')
  const [selectedChapterId, setSelectedChapterId] = useState<string>(() => {
    const nextUnclear = CHAPTERS.find((c) => !profile.clearedChapters.includes(c.id))
    return nextUnclear?.id ?? 'ch1'
  })

  const selectedChapter =
    CHAPTERS.find((c) => c.id === selectedChapterId) ?? CHAPTERS[0]!
  const activeKnight = profile.knights[profile.selectedKnight]
  const activeKnightDef = KNIGHTS[profile.selectedKnight]

  // All 7 chapters are freely playable from the Overworld Map so players can jump straight into any biome,
  // while story progression tracks cleared checkmarks (✓) and boss orb/knight unlocks.
  const nextStoryChapterId =
    CHAPTERS.find((c) => !profile.clearedChapters.includes(c.id))?.id ?? 'ch1'
  const isChapterUnlocked = (_idx: number): boolean => true

  const buyAndEquipWeapon = (weaponId: string, price: number) => {
    const owned = profile.unlockedWeapons.includes(weaponId)
    if (!owned && profile.gold < price) return
    const next: PlayerProfile = {
      ...profile,
      gold: owned ? profile.gold : profile.gold - price,
      unlockedWeapons: owned
        ? profile.unlockedWeapons
        : [...profile.unlockedWeapons, weaponId],
      knights: {
        ...profile.knights,
        [profile.selectedKnight]: {
          ...activeKnight,
          weaponId,
        },
      },
    }
    onUpdateProfile(next)
  }

  const buyAndEquipOrb = (orbId: string, price: number) => {
    const owned = profile.unlockedOrbs.includes(orbId)
    if (!owned && profile.gold < price) return
    const next: PlayerProfile = {
      ...profile,
      gold: owned ? profile.gold : profile.gold - price,
      unlockedOrbs: owned ? profile.unlockedOrbs : [...profile.unlockedOrbs, orbId],
      knights: {
        ...profile.knights,
        [profile.selectedKnight]: {
          ...activeKnight,
          orbId,
        },
      },
    }
    onUpdateProfile(next)
  }

  const spendPoint = (stat: 'str' | 'mag' | 'def' | 'agi') => {
    const copy = structuredClone(profile)
    if (allocateStatPoint(copy.knights[copy.selectedKnight], stat)) {
      onUpdateProfile(copy)
    }
  }

  const buySupply = (kind: 'potion' | 'sandwich', cost: number) => {
    if (profile.gold < cost) return
    onUpdateProfile({
      ...profile,
      gold: profile.gold - cost,
      potions: kind === 'potion' ? Math.min(9, profile.potions + 1) : profile.potions,
      sandwiches: kind === 'sandwich' ? Math.min(9, profile.sandwiches + 1) : profile.sandwiches,
    })
  }

  return (
    <div className="kf-modal-backdrop" onClick={onClose}>
      <div className="kf-modal fb-shine fb-shine--static" onClick={(e) => e.stopPropagation()}>
        <div className="kf-modal-header">
          <div>
            <div className="kf-modal-title">
              <Compass size={19} color="hsl(var(--brand))" />
              <span>Campaign, Knights &amp; Forge</span>
            </div>
            <div className="kf-modal-subtitle">
              <span>
                {activeKnightDef.name} <strong style={{ color: 'hsl(var(--foreground))' }}>Lv.{activeKnight.level}</strong>
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: '#fbbf24' }}>
                <Coins size={12} /> {profile.gold.toLocaleString()} Gold
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: '#fb923c' }}>
                <Flame size={12} /> {profile.dailyStreak}d Streak
              </span>
            </div>
          </div>
          <button type="button" className="fb-btn fb-btn--secondary fb-btn--sm fb-shine" onClick={onClose}>
            <X size={13} /> Close
          </button>
        </div>
        <hr className="fb-divider" style={{ marginBottom: 12 }} />

        <div className="fb-tabs" role="tablist" style={{ marginBottom: 14 }}>
          <button
            type="button"
            role="tab"
            className="fb-tab"
            aria-selected={tab === 'map'}
            onClick={() => setTab('map')}
          >
            <Compass size={13} /> Campaign
            <span className="fb-badge fb-num" style={{ height: 17, padding: '0 5px', fontSize: 10 }}>7</span>
          </button>
          <button
            type="button"
            role="tab"
            className="fb-tab"
            aria-selected={tab === 'knights'}
            onClick={() => setTab('knights')}
          >
            <Shield size={13} /> Knights &amp; Stats
            {activeKnight.unspentPoints > 0 && (
              <span className="fb-badge fb-badge--brand fb-num" style={{ height: 17, padding: '0 5px', fontSize: 10 }}>
                +{activeKnight.unspentPoints}
              </span>
            )}
          </button>
          <button
            type="button"
            role="tab"
            className="fb-tab"
            aria-selected={tab === 'weapons'}
            onClick={() => setTab('weapons')}
          >
            <Sword size={13} /> Blacksmith
            <span className="fb-badge fb-num" style={{ height: 17, padding: '0 5px', fontSize: 10 }}>
              {profile.unlockedWeapons.length}/{WEAPONS.length}
            </span>
          </button>
          <button
            type="button"
            role="tab"
            className="fb-tab"
            aria-selected={tab === 'orbs'}
            onClick={() => setTab('orbs')}
          >
            <PawPrint size={13} /> Animal Ark
            <span className="fb-badge fb-num" style={{ height: 17, padding: '0 5px', fontSize: 10 }}>
              {profile.unlockedOrbs.length}/{ORBS.length}
            </span>
          </button>
        </div>

        {tab === 'map' && (
          <>
            {/* Hand-Illustrated Castle Crashers Storybook Parchment World Map */}
            <div
              className="kf-map-board"
              style={{
                background:
                  'radial-gradient(circle at 48% 46%, #e7d8b1 0%, #c8b282 78%, #9c7e4c 100%)',
                border: '4px solid #3f2710',
                boxShadow: 'inset 0 0 42px rgba(69, 36, 10, 0.52), 0 4px 0 #16131a',
                height: 318,
              }}
            >
              <svg
                viewBox="0 0 1000 340"
                preserveAspectRatio="none"
                style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}
              >
                <defs>
                  <linearGradient id="kf-sea" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#9ec9cf" />
                    <stop offset="50%" stopColor="#7db2bc" />
                    <stop offset="100%" stopColor="#5e96a3" />
                  </linearGradient>
                  <linearGradient id="kf-land" x1="0" y1="0" x2="1" y2="0.4">
                    <stop offset="0%" stopColor="#9ec25b" />
                    <stop offset="40%" stopColor="#6ba145" />
                    <stop offset="68%" stopColor="#b07c4f" />
                    <stop offset="85%" stopColor="#cbd5e1" />
                    <stop offset="100%" stopColor="#6d4c8c" />
                  </linearGradient>
                </defs>

                {/* Aged Parchment Ocean Inset Frame */}
                <rect
                  x="12"
                  y="12"
                  width="976"
                  height="316"
                  rx="12"
                  fill="url(#kf-sea)"
                  stroke="#57391a"
                  strokeWidth="3.5"
                />
                {/* Delicate cartographic latitude/longitude ink grid */}
                <g stroke="#3e646e" strokeWidth="1" opacity="0.24" strokeDasharray="6 6">
                  <line x1="12" y1="115" x2="988" y2="115" />
                  <line x1="12" y1="225" x2="988" y2="225" />
                  <line x1="250" y1="12" x2="250" y2="328" />
                  <line x1="500" y1="12" x2="500" y2="328" />
                  <line x1="750" y1="12" x2="750" y2="328" />
                </g>

                {/* Hand-Inked Ocean Wave Ripples, Tiny Sailboat & Friendly Sea Serpent! */}
                <g stroke="#e0f2fe" strokeWidth="2.4" fill="none" opacity="0.7">
                  <path d="M46,56 Q62,48 78,56 T110,56" />
                  <path d="M162,294 Q178,286 194,294 T226,294" />
                  <path d="M620,296 Q636,288 652,296 T684,296" />
                  <path d="M895,50 Q910,42 925,50 T955,50" />
                </g>
                {/* Tiny cartoon sailboat cruising south of Ch.1 */}
                <g transform="translate(275, 286)" stroke="#2c1d10" strokeWidth="2">
                  <path d="M0,10 Q14,18 28,10 L24,18 L4,18 Z" fill="#92400e" />
                  <polygon points="14,10 14,-8 25,8" fill="#fef3c7" />
                  <polygon points="12,10 12,-4 4,8" fill="#fde68a" />
                </g>
                {/* Compass Rose in bottom-left ocean corner */}
                <g transform="translate(64, 278)" stroke="#3f2710" strokeWidth="2">
                  <circle cx="0" cy="0" r="22" fill="rgba(245, 232, 199, 0.72)" />
                  <polygon points="0,-19 5,-5 0,0 -5,-5" fill="#b91c1c" />
                  <polygon points="0,19 5,5 0,0 -5,5" fill="#fef3c7" />
                  <polygon points="-19,0 -5,-5 0,0 -5,5" fill="#fef3c7" />
                  <polygon points="19,0 5,-5 0,0 5,5" fill="#3f2710" />
                  <text x="-4" y="-23" fontSize="11" fontWeight="900" fill="#3f2710" stroke="none">
                    N
                  </text>
                </g>

                {/* Shallow Turquoise Coastal Shoal Halo around Continent */}
                <path
                  d="M46,240 Q32,168 88,136 Q155,108 232,106 Q315,52 430,62 Q512,72 554,132 Q610,64 705,40 Q810,18 892,78 Q958,128 946,228 Q896,284 800,264 Q702,248 625,222 Q540,282 442,262 Q344,244 252,272 Q132,298 46,240 Z"
                  fill="#a5e1e6"
                  opacity="0.58"
                />

                {/* Main Hand-Inked Jagged Storybook Continent Landmass */}
                <path
                  d="M54,234 L46,192 L72,152 L116,132 L175,126 L236,112 L292,82 L352,66 L422,68 L484,84 L538,132 L592,88 L652,62 L716,44 L788,36 L854,58 L912,106 L938,162 L928,224 L874,258 L804,252 L732,234 L646,214 L582,242 L516,262 L442,250 L368,242 L286,258 L194,274 L106,266 Z"
                  fill="url(#kf-land)"
                  stroke="#3b2412"
                  strokeWidth="5"
                  strokeLinejoin="round"
                />

                {/* Painterly Biome Regions (Organic Soft Shapes, Not Harsh Circles!) */}
                {/* Thieves' Forest Mossy Canopy Patch */}
                <path
                  d="M312,92 Q378,66 446,84 Q478,118 456,158 Q392,174 328,154 Q296,128 312,92 Z"
                  fill="#2f6f34"
                  opacity="0.72"
                />
                {/* Winding Catfish River cascading out of the northern hills to the sea */}
                <path
                  d="M466,74 Q496,124 514,174 Q534,218 504,264"
                  fill="none"
                  stroke="#38bdf8"
                  strokeWidth="22"
                  strokeLinecap="round"
                />
                <path
                  d="M466,74 Q496,124 514,174 Q534,218 504,264"
                  fill="none"
                  stroke="#e0f2fe"
                  strokeWidth="4.5"
                  strokeDasharray="10 10"
                  strokeLinecap="round"
                />
                {/* Cyclops Volcanic Scorched Caldera Region */}
                <path
                  d="M582,118 Q640,74 704,96 Q724,148 692,190 Q628,204 584,176 Z"
                  fill="#7c3318"
                  opacity="0.82"
                />
                {/* Frostbite Glacier Snow Plateau */}
                <path
                  d="M708,54 Q778,32 848,58 Q856,102 812,126 Q742,130 704,96 Z"
                  fill="#f0f9ff"
                  stroke="#7dd3fc"
                  strokeWidth="2.5"
                />
                {/* Dark Wizard's Citadel Volcanic Violet Peninsula */}
                <path
                  d="M826,136 Q886,106 932,148 Q938,214 882,248 Q824,236 814,186 Z"
                  fill="#4c1d95"
                  opacity="0.86"
                />

                {/* Hand-Drawn Miniature Storybook Landmarks (Offset cleanly beside stage pins!) */}
                {/* Ch1 Home Castle (left of pin 1) */}
                <g transform="translate(64, 152)" stroke="#16131a" strokeWidth="2.5">
                  <rect x="6" y="16" width="38" height="30" fill="#cbd5e1" />
                  <rect x="-2" y="4" width="14" height="42" fill="#e2e8f0" />
                  <rect x="38" y="4" width="14" height="42" fill="#e2e8f0" />
                  <polygon points="-4,4 5,-10 14,4" fill="#dc2626" />
                  <polygon points="36,4 45,-10 54,4" fill="#dc2626" />
                  <rect x="19" y="28" width="12" height="18" fill="#78350f" />
                </g>
                {/* Ch2 Barbarian War Camp Tents + Smoke (above-left of pin 2) */}
                <g transform="translate(184, 118)" stroke="#16131a" strokeWidth="2.5">
                  <polygon points="0,34 18,2 36,34" fill="#b45309" />
                  <polygon points="24,34 40,8 56,34" fill="#92400e" />
                  <polygon points="12,34 18,18 24,34" fill="#29150c" />
                </g>
                {/* Ch3 Thieves' Forest Oak Cluster (left of pin 3) */}
                <g transform="translate(324, 86)" stroke="#16131a" strokeWidth="2.4">
                  <path
                    d="M8,32 Q2,18 14,14 Q18,2 32,6 Q46,2 50,16 Q60,20 52,32 Z"
                    fill="#166534"
                  />
                  <rect x="26" y="30" width="8" height="12" fill="#5c3a21" />
                </g>
                {/* Ch4 Rapids Wooden Pier & Raft */}
                <g transform="translate(476, 154)" stroke="#16131a" strokeWidth="2.2">
                  <rect x="0" y="0" width="24" height="12" rx="3" fill="#92400e" />
                  <line x1="8" y1="0" x2="8" y2="12" />
                  <line x1="16" y1="0" x2="16" y2="12" />
                </g>
                {/* Ch5 Smoking Erupting Volcano (above-right of pin 5) */}
                <g transform="translate(652, 72)" stroke="#16131a" strokeWidth="2.5">
                  <polygon points="0,44 20,6 34,6 54,44" fill="#44403c" />
                  <ellipse cx="27" cy="7" rx="9" ry="3.5" fill="#f97316" />
                  <path d="M27,2 Q34,-10 46,-8" fill="none" stroke="#9ca3af" strokeWidth="3.5" opacity="0.7" />
                </g>
                {/* Ch6 Jagged Glacier Ice Spires (right of pin 6) */}
                <g transform="translate(794, 48)" stroke="#16131a" strokeWidth="2.4">
                  <polygon points="0,38 14,2 28,38" fill="#7dd3fc" />
                  <polygon points="18,38 34,8 48,38" fill="#e0f2fe" />
                </g>
                {/* Ch7 Wizard's Dark Crystal Spire (right of pin 7) */}
                <g transform="translate(894, 134)" stroke="#16131a" strokeWidth="2.5">
                  <polygon points="4,52 18,4 32,52" fill="#1e1b4b" />
                  <polygon points="18,-10 25,0 18,10 11,0" fill="#f472b6" />
                </g>

                {/* Hand-Inked Parchment Adventure Trail Connecting All 7 Chapters */}
                <polyline
                  points={CHAPTERS.map((c) => `${c.mapPos.x * 10},${c.mapPos.y * 3.4}`).join(' ')}
                  fill="none"
                  stroke="#fef3c7"
                  strokeWidth="8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  opacity="0.78"
                />
                <polyline
                  points={CHAPTERS.map((c) => `${c.mapPos.x * 10},${c.mapPos.y * 3.4}`).join(' ')}
                  fill="none"
                  stroke="#451a03"
                  strokeWidth="3.8"
                  strokeDasharray="9 8"
                  strokeLinecap="round"
                />
              </svg>

              {CHAPTERS.map((ch, idx) => {
                const cleared = profile.clearedChapters.includes(ch.id)
                const unlocked = isChapterUnlocked(idx)
                const selected = ch.id === selectedChapter.id
                return (
                  <button
                    key={ch.id}
                    type="button"
                    className="kf-map-node"
                    style={{
                      left: `${ch.mapPos.x}%`,
                      top: `${ch.mapPos.y}%`,
                      background: 'transparent',
                      border: 'none',
                    }}
                    onClick={() => unlocked && setSelectedChapterId(ch.id)}
                  >
                    {selected && (
                      <img
                        src={getKnightPortraitUrl(profile.selectedKnight)}
                        alt={activeKnightDef.name}
                        style={{
                          width: 30,
                          height: 30,
                          borderRadius: 7,
                          border: '2.5px solid #16131a',
                          boxShadow: '0 3px 0 #16131a',
                          marginBottom: 2,
                        }}
                      />
                    )}
                    <div
                      className={`kf-map-pin ${cleared ? 'cleared' : !unlocked ? 'locked' : ''}`}
                      style={{
                        transform: selected ? 'scale(1.18)' : 'scale(1)',
                        outline: selected
                          ? '3px solid #ffffff'
                          : ch.id === nextStoryChapterId
                            ? '2.5px solid #fde047'
                            : 'none',
                      }}
                    >
                      {cleared ? '✓' : ch.number}
                    </div>
                    <span className="kf-map-label">
                      {ch.id === nextStoryChapterId && !cleared ? `★ Stage ${ch.number}` : `Stage ${ch.number}`}
                    </span>
                  </button>
                )
              })}
            </div>

            {/* Selected Stage Launch 3D Card */}
            <div
              className="kf-item-card fb-shine fb-card-3d is-selected"
              style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}
            >
              <div style={{ flex: 1, minWidth: 240 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span className="fb-badge fb-badge--brand fb-num">Stage {selectedChapter.number} / 7</span>
                  <strong style={{ fontSize: 15, color: 'hsl(var(--foreground))' }}>
                    {selectedChapter.name}
                  </strong>
                  {profile.clearedChapters.includes(selectedChapter.id) && (
                    <span className="fb-badge fb-badge--brand">
                      <Check size={10} /> Cleared
                    </span>
                  )}
                </div>
                <div style={{ fontSize: 12, color: 'hsl(var(--muted-foreground))', marginTop: 4, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span>{selectedChapter.zones.length} Zones</span>
                  <span style={{ opacity: 0.45 }}>·</span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: '#fca5a5' }}>
                    <Skull size={12} /> Boss:{' '}
                    {selectedChapter.zones
                      .map((z) => (z.boss ? BOSS_LABELS[z.boss] ?? z.boss : null))
                      .filter(Boolean)
                      .join(' & ')}
                  </span>
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 7 }}>
                  <span className="fb-badge fb-badge--warning fb-num">+{selectedChapter.rewardGold} Gold</span>
                  <span className="fb-badge fb-badge--brand fb-num">+{selectedChapter.rewardXp} XP</span>
                  {selectedChapter.unlockKnightId && (
                    <span className="fb-badge">Unlocks {KNIGHTS[selectedChapter.unlockKnightId].name}</span>
                  )}
                </div>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 7 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                  <Users size={12} color="hsl(var(--muted-foreground))" />
                  <span style={{ fontSize: 11.5, color: 'hsl(var(--content-secondary))' }}>
                    {includeBots ? 'With Bot Helpers' : 'Solo (Recommended)'}
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={includeBots}
                    aria-label="Toggle bot teammates"
                    className="fb-switch"
                    onClick={() => onToggleBots(!includeBots)}
                  />
                </div>
                <button
                  type="button"
                  className="fb-btn fb-btn--gradient fb-btn--lg fb-shine"
                  onClick={() => onStartStage('coop', selectedChapter.id)}
                >
                  <Swords size={15} /> Start Stage {selectedChapter.number}
                </button>
              </div>
            </div>

            {/* Fast Arcade Mode 3D Cards */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: 8, marginTop: 10 }}>
              <button
                type="button"
                className="fb-btn fb-btn--secondary fb-shine"
                style={{ justifyContent: 'flex-start', height: 38 }}
                onClick={() => onStartStage('daily_gauntlet', 'daily')}
              >
                <Flame size={14} color="#fb923c" /> Daily Gauntlet (5 Bosses)
              </button>
              <button
                type="button"
                className="fb-btn fb-btn--secondary fb-shine"
                style={{ justifyContent: 'flex-start', height: 38 }}
                onClick={() => onStartStage('arena_ffa', 'arena')}
              >
                <Sword size={14} color="#67e8f9" /> 4P Arena Brawl (FFA)
              </button>
              <button
                type="button"
                className="fb-btn fb-btn--secondary fb-shine"
                style={{ justifyContent: 'flex-start', height: 38 }}
                onClick={() => onStartStage('arena_2v2', 'arena')}
              >
                <Shield size={14} color="hsl(var(--brand))" /> Arena Team 2v2
              </button>
              <button
                type="button"
                className="fb-btn fb-btn--secondary fb-shine"
                style={{ justifyContent: 'flex-start', height: 38 }}
                onClick={() => onStartStage('arena_barbarian', 'arena')}
              >
                <Sparkles size={14} color="hsl(var(--brand-1))" /> Back-Off Barbarian
              </button>
            </div>
          </>
        )}

        {tab === 'knights' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {/* Stat Allocation Panel */}
            <div className="kf-item-card fb-shine fb-shine--static">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <div style={{ fontSize: 13.5, fontWeight: 600 }}>
                  {activeKnightDef.name} · <span className="fb-num">Lv.{activeKnight.level}</span>{' '}
                  <span className="fb-num" style={{ color: 'hsl(var(--muted-foreground))', fontWeight: 500 }}>
                    ({activeKnight.xp}/{xpForNextLevel(activeKnight.level)} XP)
                  </span>
                </div>
                <span className="fb-badge fb-badge--brand fb-num">
                  Unspent Points: {activeKnight.unspentPoints}
                </span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8, marginTop: 6 }}>
                {(
                  [
                    ['str', 'Strength', 'Melee dmg'],
                    ['mag', 'Magic', 'Spells @ 5/10/15'],
                    ['def', 'Defense', 'HP & armor'],
                    ['agi', 'Agility', 'Speed & bow'],
                  ] as const
                ).map(([key, label, hint]) => {
                  const val = activeKnight.stats[key]
                  return (
                    <div key={key} className="kf-item-card fb-shine fb-card-3d" style={{ padding: 10 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, fontWeight: 600 }}>
                        <span>{label}</span>
                        <span className="fb-num" style={{ color: 'hsl(var(--brand))' }}>{val}/25</span>
                      </div>
                      <div className="fb-meter" style={{ margin: '2px 0' }}>
                        <i style={{ width: `${Math.min(100, (val / 25) * 100)}%` }} />
                      </div>
                      <div style={{ fontSize: 10.5, color: 'hsl(var(--muted-foreground))', marginBottom: 4 }}>{hint}</div>
                      <button
                        type="button"
                        className={`fb-btn fb-btn--sm fb-shine ${activeKnight.unspentPoints > 0 ? 'fb-btn--primary' : 'fb-btn--secondary'}`}
                        style={{ width: '100%' }}
                        disabled={activeKnight.unspentPoints <= 0}
                        onClick={() => spendPoint(key)}
                      >
                        +1 {key.toUpperCase()}
                      </button>
                    </div>
                  )
                })}
              </div>
            </div>

            {/* 8 Playable Knights 3D Card Grid */}
            <div className="kf-grid">
              {KNIGHT_LIST.map((k) => {
                const unlocked = profile.unlockedKnights.includes(k.id)
                const selected = profile.selectedKnight === k.id
                const prog = profile.knights[k.id]
                const portrait = getKnightPortraitUrl(k.id)
                return (
                  <div key={k.id} className={`kf-item-card fb-shine fb-card-3d ${selected ? 'is-selected' : ''}`}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                      <img
                        src={portrait}
                        alt={k.name}
                        style={{
                          width: 42,
                          height: 42,
                          borderRadius: 9,
                          background: 'rgba(10,10,12,0.8)',
                          border: '1px solid rgba(255,255,255,0.12)',
                        }}
                      />
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 13 }}>{k.name}</div>
                        <div className="fb-num" style={{ fontSize: 11, color: k.magicColor, fontWeight: 500 }}>
                          {k.title} · Lv.{prog.level}
                        </div>
                      </div>
                    </div>
                    <div style={{ fontSize: 11, color: 'hsl(var(--muted-foreground))', lineHeight: 1.35 }}>
                      Splash: <strong style={{ color: 'hsl(var(--foreground))' }}>{k.splashName}</strong> · Bolt:{' '}
                      <strong style={{ color: 'hsl(var(--foreground))' }}>{k.projectileName}</strong>
                    </div>
                    {unlocked ? (
                      <button
                        type="button"
                        className={`fb-btn fb-btn--sm fb-shine ${selected ? 'fb-btn--soft' : 'fb-btn--secondary'}`}
                        style={{ marginTop: 'auto' }}
                        onClick={() => onUpdateProfile({ ...profile, selectedKnight: k.id })}
                      >
                        {selected ? (
                          <>
                            <Check size={12} /> Selected
                          </>
                        ) : (
                          'Choose Knight'
                        )}
                      </button>
                    ) : (
                      <div
                        className="fb-badge fb-badge--danger"
                        style={{
                          marginTop: 'auto',
                          height: 28,
                          justifyContent: 'center',
                          fontSize: 10,
                          padding: '0 8px',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                        title={k.unlockHint}
                      >
                        <Lock size={10} style={{ flexShrink: 0 }} />
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{k.unlockHint}</span>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {tab === 'weapons' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="fb-btn fb-btn--secondary fb-btn--sm fb-shine"
                onClick={() => buySupply('potion', 35)}
              >
                <FlaskConical size={12} color="hsl(var(--brand))" /> Buy Health Potion (35G)
                <span className="fb-badge fb-num" style={{ height: 17, padding: '0 5px' }}>Own {profile.potions}</span>
              </button>
              <button
                type="button"
                className="fb-btn fb-btn--secondary fb-btn--sm fb-shine"
                onClick={() => buySupply('sandwich', 65)}
              >
                <Utensils size={12} color="#fbbf24" /> Buy Beefy Sandwich (65G)
                <span className="fb-badge fb-num" style={{ height: 17, padding: '0 5px' }}>Own {profile.sandwiches}</span>
              </button>
            </div>
            <div className="kf-grid">
              {WEAPONS.map((w) => {
                const owned = profile.unlockedWeapons.includes(w.id)
                const equipped = activeKnight.weaponId === w.id
                return (
                  <div key={w.id} className={`kf-item-card fb-shine fb-card-3d ${equipped ? 'is-selected' : ''}`}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                      <strong
                        style={{
                          fontSize: 12.5,
                          fontWeight: 600,
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                        title={w.name}
                      >
                        {w.name}
                      </strong>
                      {w.passive !== 'none' && (
                        <span className="fb-badge fb-badge--brand" style={{ textTransform: 'capitalize', flexShrink: 0 }}>
                          {w.passive}
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: 11, color: 'hsl(var(--muted-foreground))', lineHeight: 1.35 }}>
                      {w.description}
                    </div>
                    <div className="kf-stat-strip">
                      {(
                        [
                          ['STR', w.strBonus],
                          ['MAG', w.magBonus],
                          ['DEF', w.defBonus],
                          ['AGI', w.agiBonus],
                        ] as const
                      ).map(([lbl, val]) => (
                        <div
                          key={lbl}
                          className={`kf-stat-cell ${val > 0 ? 'pos' : val < 0 ? 'neg' : ''}`}
                        >
                          <span>{lbl}</span>
                          <strong>{val > 0 ? `+${val}` : val}</strong>
                        </div>
                      ))}
                    </div>
                    <button
                      type="button"
                      className={`fb-btn fb-btn--sm fb-shine ${equipped ? 'fb-btn--soft' : owned ? 'fb-btn--secondary' : 'fb-btn--primary'}`}
                      style={{ marginTop: 'auto' }}
                      disabled={!owned && profile.gold < w.price}
                      onClick={() => buyAndEquipWeapon(w.id, w.price)}
                    >
                      {equipped ? (
                        <>
                          <Check size={12} /> Equipped
                        </>
                      ) : owned ? (
                        'Equip'
                      ) : (
                        `Buy · ${w.price}G`
                      )}
                    </button>
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {tab === 'orbs' && (
          <div className="kf-grid">
            {ORBS.map((o) => {
              const owned = profile.unlockedOrbs.includes(o.id)
              const equipped = activeKnight.orbId === o.id
              return (
                <div key={o.id} className={`kf-item-card fb-shine fb-card-3d ${equipped ? 'is-selected' : ''}`}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <strong style={{ fontSize: 13, fontWeight: 600 }}>{o.name}</strong>
                    <span
                      style={{
                        width: 14,
                        height: 14,
                        borderRadius: '50%',
                        background: o.bodyColor,
                        boxShadow: `0 0 10px ${o.bodyColor}88`,
                        border: '1.5px solid rgba(255,255,255,0.28)',
                      }}
                    />
                  </div>
                  <div style={{ fontSize: 11, color: 'hsl(var(--muted-foreground))', lineHeight: 1.35 }}>
                    {o.description}
                  </div>
                  <div className="kf-stat-strip">
                    {(
                      [
                        ['STR', o.strBonus],
                        ['MAG', o.magBonus],
                        ['DEF', o.defBonus],
                        ['AGI', o.agiBonus],
                      ] as const
                    ).map(([lbl, val]) => (
                      <div key={lbl} className={`kf-stat-cell ${val > 0 ? 'pos' : ''}`}>
                        <span>{lbl}</span>
                        <strong>{val > 0 ? `+${val}` : val}</strong>
                      </div>
                    ))}
                  </div>
                  <button
                    type="button"
                    className={`fb-btn fb-btn--sm fb-shine ${equipped ? 'fb-btn--soft' : owned ? 'fb-btn--secondary' : 'fb-btn--primary'}`}
                    style={{ marginTop: 'auto' }}
                    disabled={!owned && profile.gold < o.price}
                    onClick={() => buyAndEquipOrb(o.id, o.price)}
                  >
                    {equipped ? (
                      <>
                        <Check size={12} /> Following You
                      </>
                    ) : owned ? (
                      'Bring Along'
                    ) : (
                      `Adopt · ${o.price}G`
                    )}
                  </button>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
