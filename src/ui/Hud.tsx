import { useState } from 'react'
import {
  ArrowRight,
  Check,
  HelpCircle,
  Home,
  Map as MapIcon,
  Maximize2,
  MessageSquare,
  Music,
  RotateCcw,
  Skull,
  Sparkles,
  Swords,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react'
import { KNIGHTS } from '../game/data/knights'
import { xpForNextLevel } from '../game/profile'
import { getKnightPortraitUrl } from '../game/render/spriteAtlas'
import type { Enemy, Fighter, GameMode } from '../game/types'

export interface ObjectiveSummary {
  zoneNumber: number
  totalZones: number
  enemiesLeft: number
  advanceRight: boolean
  bossName: string | null
}

export interface TutorialProgress {
  active: boolean
  moved: boolean
  attacked: boolean
  heavy: boolean
  magic: boolean
  allDone: boolean
}

export type QuickAction =
  | 'light'
  | 'heavy'
  | 'jump'
  | 'potion'
  | 'sandwich'
  | 'boomerang'
  | 'bomb'
  | 'magic'
  | 'projectile'
  | 'magicJump'

interface HudProps {
  fighters: Fighter[]
  boss: Enemy | null
  mode: GameMode
  phase: 'playing' | 'crown_brawl' | 'victory' | 'defeat'
  chapterTitle: string
  objective: ObjectiveSummary
  tutorial: TutorialProgress
  roomCode: string | null
  includeBots: boolean
  isHost: boolean
  sfxMuted: boolean
  musicMuted: boolean
  showSocial: boolean
  onToggleSfx: () => void
  onToggleMusic: () => void
  onToggleSocial: () => void
  onHome: () => void
  onOpenMap: () => void
  onOpenLobby: () => void
  onFullscreen: () => void
  onSkipTutorial: () => void
  onReplayTutorial: () => void
  onQuickAction: (action: QuickAction) => void
}

export function Hud({
  fighters,
  boss,
  mode,
  phase,
  chapterTitle,
  objective,
  tutorial,
  roomCode,
  includeBots,
  isHost,
  sfxMuted,
  musicMuted,
  showSocial,
  onToggleSfx,
  onToggleMusic,
  onToggleSocial,
  onHome,
  onOpenMap,
  onOpenLobby,
  onFullscreen,
  onSkipTutorial,
  onReplayTutorial,
  onQuickAction,
}: HudProps) {
  const [controlsOpen, setControlsOpen] = useState(false)
  const human = fighters.find((f) => f.isHuman && !f.isRemote) ?? fighters[0]
  const combo = human?.comboCount ?? 0

  let goalText = `Defeat Enemies (${objective.enemiesLeft} left)`
  let goalTone: 'fight' | 'advance' | 'boss' = 'fight'
  if (phase === 'crown_brawl') {
    goalText = 'Grab & Hold the Crown!'
    goalTone = 'advance'
  } else if (mode === 'arena_ffa' || mode === 'arena_2v2') {
    goalText = 'Knock Out Rival Knights'
    goalTone = 'boss'
  } else if (objective.bossName) {
    goalText = `Defeat Boss: ${objective.bossName}`
    goalTone = 'boss'
  } else if (objective.advanceRight) {
    goalText = 'Wave Clear — Advance Right'
    goalTone = 'advance'
  } else if (objective.enemiesLeft === 0) {
    goalText = 'Prepare for Next Wave...'
    goalTone = 'advance'
  }

  const coopLabel = roomCode
    ? `${roomCode}${isHost ? ' · Host' : ''}`
    : includeBots
      ? 'Co-op · Bots'
      : 'Solo'

  return (
    <>
      <div className="kf-hud-top">
        {/* Top-Left Freebuff Frosted Obsidian Portrait Cards */}
        <div className="kf-portraits">
          {fighters.slice(0, 4).map((f) => {
            const kDef = KNIGHTS[f.knightId]
            const portrait = getKnightPortraitUrl(f.knightId)
            const hpPct = Math.max(0, Math.min(100, (f.hp / Math.max(1, f.maxHp)) * 100))
            const mpPct = Math.max(0, Math.min(100, (f.mp / Math.max(1, f.maxMp)) * 100))
            const xpNeed = xpForNextLevel(f.level)
            const xpPct = Math.max(0, Math.min(100, (f.xp / Math.max(1, xpNeed)) * 100))

            return (
              <div
                key={f.id}
                className={`kf-card fb-shine fb-shine--static ${f.isHuman ? 'human' : ''} ${f.state === 'downed' ? 'downed' : ''}`}
              >
                <div className="kf-portrait-box">
                  {portrait ? (
                    <img src={portrait} alt={kDef.name} />
                  ) : (
                    <div style={{ width: '100%', height: '100%', background: kDef.primaryColor }} />
                  )}
                  <span className="kf-lvl-badge">{f.level}</span>
                  <span
                    className="kf-elem-dot"
                    style={{ background: kDef.magicColor }}
                    title={kDef.element}
                  />
                </div>
                <div className="kf-bars">
                  <div className="kf-card-name">
                    <span className="kf-card-handle">
                      {f.handle}
                      {f.beefyTimer > 0 ? ' · MAX' : ''}
                    </span>
                    <span className="kf-gold-val">
                      <span className="kf-coin-dot" />
                      {f.gold}
                    </span>
                  </div>
                  <div className="kf-bar-track" title={`HP ${Math.round(f.hp)}/${f.maxHp}`}>
                    <div className="kf-bar-hp" style={{ width: `${hpPct}%` }} />
                  </div>
                  <div className="kf-bar-track" title={`MP ${Math.round(f.mp)}/${f.maxMp}`}>
                    <div className="kf-bar-mp" style={{ width: `${mpPct}%` }} />
                  </div>
                  <div className="kf-bar-track sm" title="XP">
                    <div className="kf-bar-xp" style={{ width: `${xpPct}%` }} />
                  </div>
                </div>
              </div>
            )
          })}
        </div>

        {/* Top-Right Compact Freebuff Controls */}
        <div className="kf-hud-controls">
          <button
            type="button"
            className="fb-btn fb-btn--secondary fb-btn--sm fb-btn--icon fb-shine"
            onClick={onHome}
            title="Home: leaderboards and modes"
            aria-label="Home"
          >
            <Home size={13} />
          </button>
          <button
            type="button"
            className="fb-btn fb-btn--secondary fb-btn--sm fb-shine"
            onClick={onOpenMap}
            title="Campaign Stages, Weapons, Orbs & Stats"
          >
            <MapIcon size={13} /> <span className="kf-btn-label">Campaign</span>
          </button>
          <button
            type="button"
            className={`fb-btn fb-btn--sm fb-shine ${roomCode || includeBots ? 'fb-btn--soft' : 'fb-btn--secondary'}`}
            onClick={onOpenLobby}
            title="Co-op Rooms & Bot Teammates"
          >
            <Users size={13} /> <span className="kf-btn-label">{coopLabel}</span>
          </button>
          <button
            type="button"
            className={`fb-btn fb-btn--sm fb-shine ${controlsOpen ? 'fb-btn--soft' : 'fb-btn--secondary'}`}
            onClick={() => setControlsOpen((v) => !v)}
            title="Controls & Moves"
          >
            <HelpCircle size={13} /> <span className="kf-btn-label">Controls</span>
          </button>
          {!roomCode && !includeBots && !mode.startsWith('arena') && (
            <button
              type="button"
              className={`fb-btn fb-btn--sm fb-btn--icon fb-shine ${showSocial ? 'fb-btn--soft' : 'fb-btn--secondary'}`}
              onClick={onToggleSocial}
              title="Toggle Chat & Online Roster"
            >
              <MessageSquare size={13} />
            </button>
          )}
          <button
            type="button"
            className="fb-btn fb-btn--secondary fb-btn--sm fb-btn--icon fb-shine"
            onClick={onToggleSfx}
            title="Toggle Sound Effects"
          >
            {sfxMuted ? <VolumeX size={13} /> : <Volume2 size={13} />}
          </button>
          <button
            type="button"
            className="fb-btn fb-btn--secondary fb-btn--sm fb-btn--icon fb-shine"
            onClick={onToggleMusic}
            title="Toggle Chiptune Soundtrack"
            style={{ opacity: musicMuted ? 0.5 : 1 }}
          >
            <Music size={13} />
          </button>
          <button
            type="button"
            className="fb-btn fb-btn--secondary fb-btn--sm fb-btn--icon fb-shine"
            onClick={onFullscreen}
            title="Fullscreen"
          >
            <Maximize2 size={13} />
          </button>
        </div>
      </div>

      {/* Clear Live Objective Card */}
      <div className={`kf-objective-card fb-shine fb-shine--static is-${goalTone}`}>
        <div className="kf-obj-meta">
          <Swords size={11} color="hsl(var(--brand))" />
          <span>{chapterTitle}</span>
          {mode === 'coop' && (
            <>
              <span style={{ opacity: 0.45 }}>·</span>
              <span className="fb-num">
                Zone {objective.zoneNumber}/{objective.totalZones}
              </span>
            </>
          )}
        </div>
        <div className="kf-obj-goal">
          <span>{goalText}</span>
          {goalTone === 'advance' && <ArrowRight size={13} />}
        </div>
      </div>

      {/* Brief Non-Blocking 4-Step Interactive Tutorial (First Play of Stage 1) */}
      {tutorial.active && !boss && (
        <div className="kf-tutorial-card fb-shine fb-shine--static fb-shine--accent">
          <div className="kf-tut-head">
            <span className="kf-tut-title">
              <Sparkles size={12} color="hsl(var(--brand))" />
              {tutorial.allDone ? 'Ready! Clear enemies & head right' : 'Quick Controls'}
            </span>
            <button
              type="button"
              className="kf-tut-skip"
              onClick={onSkipTutorial}
            >
              Skip <X size={11} />
            </button>
          </div>
          {!tutorial.allDone && (
            <div className="kf-tut-steps">
              <span className={`kf-tut-step ${tutorial.moved ? 'done' : ''}`}>
                {tutorial.moved ? <Check size={11} /> : <kbd>WASD</kbd>} Move
              </span>
              <span className={`kf-tut-step ${tutorial.attacked ? 'done' : ''}`}>
                {tutorial.attacked ? <Check size={11} /> : <kbd>Click / J</kbd>} Attack
              </span>
              <span className={`kf-tut-step ${tutorial.heavy ? 'done' : ''}`}>
                {tutorial.heavy ? <Check size={11} /> : <kbd>R-Click / K</kbd>} Heavy
              </span>
              <span className={`kf-tut-step ${tutorial.magic ? 'done' : ''}`}>
                {tutorial.magic ? <Check size={11} /> : <kbd>Q</kbd>} Magic
              </span>
            </div>
          )}
        </div>
      )}

      {/* Compact Controls Popover */}
      {controlsOpen && (
        <div className="kf-controls-popover fb-shine fb-shine--static">
          <div className="kf-controls-head">
            <strong>Controls</strong>
            <button
              type="button"
              className="kf-tut-skip"
              onClick={() => setControlsOpen(false)}
            >
              <X size={12} />
            </button>
          </div>
          <div className="kf-controls-section">Core Moves</div>
          <div className="kf-controls-grid">
            <span>Move</span>
            <span><kbd>WASD</kbd> / <kbd>Arrows</kbd></span>
            <span>Light Attack</span>
            <span><kbd>Click</kbd> / <kbd>J</kbd></span>
            <span>Heavy Smash</span>
            <span><kbd>R-Click</kbd> / <kbd>K</kbd></span>
            <span>Jump</span>
            <span><kbd>Space</kbd></span>
            <span>Magic Splash</span>
            <span><kbd>Q</kbd></span>
            <span>Heal Potion</span>
            <span><kbd>1</kbd></span>
          </div>
          <hr className="fb-divider" style={{ margin: '7px 0' }} />
          <div className="kf-controls-section">Extra Moves</div>
          <div className="kf-controls-grid">
            <span>Sprint</span>
            <span><kbd>Shift</kbd></span>
            <span>Block / Parry</span>
            <span><kbd>L</kbd></span>
            <span>Magic Bolt / Jump</span>
            <span><kbd>E</kbd> / <kbd>R</kbd></span>
            <span>Sandwich / Rang / Bomb</span>
            <span><kbd>2</kbd> <kbd>3</kbd> <kbd>4</kbd></span>
          </div>
          <button
            type="button"
            className="fb-btn fb-btn--secondary fb-btn--sm fb-shine"
            style={{ width: '100%', marginTop: 8 }}
            onClick={() => {
              onReplayTutorial()
              setControlsOpen(false)
            }}
          >
            <RotateCcw size={12} /> Replay Quick Tutorial
          </button>
        </div>
      )}

      {/* Escalating Combo Badge */}
      {combo >= 2 && (
        <div className={`kf-combo-badge fb-shine fb-shine--static ${combo >= 12 ? 'mega fb-shine--accent' : ''}`}>
          <span className="fb-grad-text">COMBO x{combo}</span>
        </div>
      )}

      {/* Boss HP Bar */}
      {boss && (
        <div className="kf-boss-bar fb-shine fb-shine--static">
          <div className="kf-boss-title">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Skull size={14} color="#f87171" /> {boss.name}
            </span>
            <span className="fb-num" style={{ fontSize: 11, color: 'hsl(var(--content-secondary))' }}>
              Phase {boss.bossPhase} · {Math.ceil(boss.hp)}/{boss.maxHp}
            </span>
          </div>
          <div className="kf-boss-track">
            <div
              className="kf-boss-fill"
              style={{ width: `${Math.max(0, (boss.hp / Math.max(1, boss.maxHp)) * 100)}%` }}
            />
          </div>
        </div>
      )}

      {/* Simplified 5-Action Frosted Core Hotbar */}
      {human && (
        <div className="kf-keycaps fb-shine fb-shine--static">
          <button
            type="button"
            className="kf-keycap fb-fx"
            title="Light Attack (Left Click or J)"
            onClick={() => onQuickAction('light')}
          >
            <kbd>J</kbd> Attack
          </button>
          <button
            type="button"
            className="kf-keycap fb-fx"
            title="Heavy Smash / Launcher (Right Click or K)"
            onClick={() => onQuickAction('heavy')}
          >
            <kbd>K</kbd> Heavy
          </button>
          <button
            type="button"
            className="kf-keycap fb-fx"
            title="Jump (Space)"
            onClick={() => onQuickAction('jump')}
          >
            <kbd>Space</kbd> Jump
          </button>
          <button
            type="button"
            className="kf-keycap fb-fx"
            title="Elemental Magic Splash (Q)"
            onClick={() => onQuickAction('magic')}
          >
            <kbd>Q</kbd> Magic
          </button>
          <button
            type="button"
            className="kf-keycap fb-fx"
            title="Drink Healing Potion (1)"
            onClick={() => onQuickAction('potion')}
          >
            <kbd>1</kbd> Heal ({human.potions})
          </button>
        </div>
      )}
    </>
  )
}
