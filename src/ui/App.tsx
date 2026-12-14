import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Flame, Map as MapIcon, Play, Swords, Users } from 'lucide-react'
import { connectRealtime } from '../../freebuff-realtime/browser.js'
import { soundEngine } from '../game/audio/synth'
import { buildSimulatedOnlineRoster } from '../game/data/bots'
import { CHAPTERS } from '../game/data/chapters'
import { KNIGHTS, KNIGHT_LIST } from '../game/data/knights'
import { getOrb } from '../game/data/orbs'
import { getWeapon } from '../game/data/weapons'
import { EMPTY_INPUT, VIEW_HEIGHT, VIEW_WIDTH } from '../game/engine/combat'
import { GameSimulation } from '../game/engine/simulation'
import {
  ARENA_KOS_BOARD,
  ARENA_WINS_BOARD,
  dailyBoard,
  isStageId,
  stageScoreBoard,
  stageTimeBoard,
  type BoardDef,
} from '../game/leaderboards'
import {
  GUEST_PROFILE_KEY,
  accountProfileKey,
  clearLocalProfile,
  createDefaultProfile,
  grantKnightXp,
  hasProgress,
  loadLocalProfile,
  mergeProfile,
  saveLocalProfile,
} from '../game/profile'
import { ProfileSync } from '../game/profileSync'
import { GameRenderer } from '../game/render/renderer'
import { getKnightPortraitUrl } from '../game/render/spriteAtlas'
import type {
  ChatMessage,
  FighterInput,
  GameMode,
  KnightId,
  OnlinePlayerEntry,
  PlayerProfile,
} from '../game/types'
import { KnightfallRelay } from '../net/relay'
import { FLUSH_MS } from '../net/wire'
import { gameSdk, type BridgeInitState } from '../sdk/freebuff-game-sdk'
import { HomeLeaderboards, type BoardGroup } from './HomeLeaderboards'
import { Hud, type QuickAction, type TutorialProgress } from './Hud'
import { LevelEndModal, type BoardResult } from './LevelEndModal'
import { LobbyModal } from './LobbyModal'
import { OverworldMap } from './OverworldMap'
import { SocialOverlay } from './SocialOverlay'
import { mountShineRuntime } from './shineRuntime'
import { pollGamepadInput, TouchControls } from './TouchControls'

const TUTORIAL_STORAGE_KEY = 'kf_tutorial_done_v1'

function isTutorialDone(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(TUTORIAL_STORAGE_KEY) === '1'
  } catch {
    return false
  }
}

function markTutorialDone(): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(TUTORIAL_STORAGE_KEY, '1')
  } catch {
    // ignore storage errors in restricted frames
  }
}

function clearTutorialDone(): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.removeItem(TUTORIAL_STORAGE_KEY)
  } catch {
    // ignore storage errors
  }
}

/** The Freebuff account this device last played as, so its save shows while the session starts. */
const LAST_ACCOUNT_KEY = 'knightfall_last_account_v1'

function readLastAccount(): string | null {
  try {
    return localStorage.getItem(LAST_ACCOUNT_KEY)
  } catch {
    return null
  }
}

function writeLastAccount(playerId: string | null): void {
  try {
    if (playerId) localStorage.setItem(LAST_ACCOUNT_KEY, playerId)
    else localStorage.removeItem(LAST_ACCOUNT_KEY)
  } catch {
    // ignore storage errors in restricted frames
  }
}

function randomRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  let out = ''
  for (let i = 0; i < 4; i++) {
    out += chars[Math.floor(Math.random() * chars.length)]
  }
  return out
}

export function App() {
  // Each identity keeps its own local save: the guest's, or a Freebuff account's.
  const localKeyRef = useRef<string>(GUEST_PROFILE_KEY)
  const [profile, setProfile] = useState<PlayerProfile>(() => {
    const lastAccount = readLastAccount()
    const accountSave = lastAccount ? loadLocalProfile(accountProfileKey(lastAccount)) : null
    if (accountSave && lastAccount) localKeyRef.current = accountProfileKey(lastAccount)
    return accountSave ?? loadLocalProfile() ?? createDefaultProfile()
  })
  const [identity, setIdentity] = useState<{ signedIn: boolean; movedGuest: boolean } | null>(null)
  const identityRef = useRef<{ playerId: string; signedIn: boolean } | null>(null)
  const [mode, setMode] = useState<GameMode>('title')
  const [chapterId, setChapterId] = useState<string>('ch1')
  const [roomCode, setRoomCode] = useState<string | null>(null)
  // Singleplayer-first default! Bots are opt-in via Co-op / Campaign toggle or Arena modes.
  const [includeBots, setIncludeBots] = useState(false)
  const [showMap, setShowMap] = useState(false)
  const [showLobby, setShowLobby] = useState(false)
  const [showSocial, setShowSocial] = useState(false)
  const [chatOpen, setChatOpen] = useState(false)
  const [tutorial, setTutorial] = useState<TutorialProgress>({
    active: false,
    moved: false,
    attacked: false,
    heavy: false,
    magic: false,
    allDone: false,
  })
  const [needsAutoFs, setNeedsAutoFs] = useState(false)
  const [subscribed, setSubscribed] = useState(false)
  // Bumped when scores change or the session is ready, so the home leaderboards refetch.
  const [boardsVersion, setBoardsVersion] = useState(0)
  // The board the home screen opens on after leaving a run: that run's stage or mode.
  const [homeBoard, setHomeBoard] = useState<BoardGroup | null>(null)
  const [isHost, setIsHost] = useState(true)
  const [peerCount, setPeerCount] = useState(1)
  const [onlineHumans, setOnlineHumans] = useState<OnlinePlayerEntry[]>([])
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome_1',
      at: Date.now(),
      handle: 'Realm',
      knightId: 'royal',
      text: 'Welcome to Knight Conquest co-op! Press Enter to chat or share your room link.',
      isSystem: true,
    },
  ])
  const [levelResult, setLevelResult] = useState<{
    runId: number
    victory: boolean
    chapterId: string
    chapterName: string
    score: number
    goldEarned: number
    xpEarned: number
    maxCombo: number
    crownWinner: string | null
    unlocks: string[]
    boards: BoardResult[] | null
  } | null>(null)
  const [, setHudTick] = useState(0)

  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const simRef = useRef<GameSimulation>(
    new GameSimulation({ mode: 'title', chapterId: 'ch1', profile, includeBots: true }),
  )
  const rendererRef = useRef<GameRenderer>(new GameRenderer())
  const relayRef = useRef<KnightfallRelay | null>(null)
  const keysRef = useRef<Set<string>>(new Set())
  const pressedKeysRef = useRef<Set<string>>(new Set())
  const mouseRef = useRef<{ light: boolean; heavy: boolean }>({ light: false, heavy: false })
  const touchInputRef = useRef<Partial<FighterInput>>({})
  const quickActionRef = useRef<Record<QuickAction, boolean>>({
    light: false,
    heavy: false,
    jump: false,
    potion: false,
    sandwich: false,
    boomerang: false,
    bomb: false,
    magic: false,
    projectile: false,
    magicJump: false,
  })
  const profileRef = useRef(profile)
  profileRef.current = profile
  const chatOpenRef = useRef(chatOpen)
  chatOpenRef.current = chatOpen
  const tutorialRef = useRef(tutorial)
  tutorialRef.current = tutorial
  const tutorialDismissTimerRef = useRef<number | null>(null)
  const pausedRef = useRef(false)
  pausedRef.current = Boolean(showMap || showLobby)
  const resultRecordedRef = useRef(false)
  const isTouchDevice = useMemo(
    () =>
      typeof window !== 'undefined' &&
      ('ontouchstart' in window || navigator.maxTouchPoints > 0),
    [],
  )

  const syncRef = useRef<ProfileSync | null>(null)
  if (!syncRef.current) {
    syncRef.current = new ProfileSync({
      load: () => gameSdk.loadRemoteProfile(),
      save: (p, keepalive) => gameSdk.saveRemoteProfile(p, keepalive),
      // The server holds progress this device has not seen (another device or tab): take it in,
      // keeping this device's own changes on a tie.
      adopt: (serverCopy) => {
        const next = mergeProfile(serverCopy, profileRef.current)
        profileRef.current = next
        setProfile(next)
        saveLocalProfile(next, localKeyRef.current)
      },
    })
  }

  /** Every profile change: saved locally at once, and to the server after a short debounce. */
  const persistProfile = useCallback((changed: PlayerProfile) => {
    const next = { ...changed, updatedAt: Date.now() }
    profileRef.current = next
    setProfile(next)
    saveLocalProfile(next, localKeyRef.current)
    syncRef.current?.schedule(next)
  }, [])

  const sfxMuted = profile.soundMuted
  const musicMuted = profile.musicMuted
  useEffect(() => {
    soundEngine.setSfxMuted(sfxMuted)
  }, [sfxMuted])
  useEffect(() => {
    soundEngine.setMusicMuted(musicMuted)
  }, [musicMuted])

  // Leaving or hiding the page saves whatever is still waiting on the debounce.
  useEffect(() => {
    const flush = () => void syncRef.current?.flush(true)
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flush()
    }
    window.addEventListener('pagehide', flush)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.removeEventListener('pagehide', flush)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])

  const appendChat = useCallback(
    (handle: string, knightId: KnightId, text: string, opts?: { isBot?: boolean; isSystem?: boolean }) => {
      setChatMessages((prev) => [
        ...prev.slice(-24),
        {
          id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          at: Date.now(),
          handle,
          knightId,
          text,
          isBot: opts?.isBot,
          isSystem: opts?.isSystem,
        },
      ])
    },
    [],
  )

  const skipTutorial = useCallback(() => {
    markTutorialDone()
    if (tutorialDismissTimerRef.current) {
      window.clearTimeout(tutorialDismissTimerRef.current)
      tutorialDismissTimerRef.current = null
    }
    setTutorial({
      active: false,
      moved: true,
      attacked: true,
      heavy: true,
      magic: true,
      allDone: true,
    })
  }, [])

  const replayTutorial = useCallback(() => {
    clearTutorialDone()
    if (tutorialDismissTimerRef.current) {
      window.clearTimeout(tutorialDismissTimerRef.current)
      tutorialDismissTimerRef.current = null
    }
    setTutorial({
      active: true,
      moved: false,
      attacked: false,
      heavy: false,
      magic: false,
      allDone: false,
    })
  }, [])

  const connectToRoom = useCallback(
    (code: string | null, nextMode: GameMode, nextChapter: string) => {
      relayRef.current?.close()
      relayRef.current = null
      setRoomCode(code)

      if (!code) {
        setIsHost(true)
        setPeerCount(1)
        return
      }

      const wireRoom = code.startsWith('public-') ? code : `room-${code}`
      gameSdk.syncParams({ room: code, mode: nextMode, level: nextChapter })
      gameSdk.trackEvent('invite_joined', { room: code, mode: nextMode, level: nextChapter })

      const p = profileRef.current
      const kProg = p.knights[p.selectedKnight]

      let relay: KnightfallRelay
      const rt = connectRealtime({
        room: wireRoom,
        getAuthToken: () => gameSdk.getAuthToken(),
        onMessage: (m) => {
          relay.receive(m)
        },
      })

      relay = new KnightfallRelay(
        { handle: p.handle, knightId: p.selectedKnight, level: kProg.level, gold: p.gold },
        rt,
        {
          onHostChanged: (hosting, _hostId, lastKf) => {
            setIsHost(hosting)
            if (hosting && lastKf) {
              simRef.current.applySnapshot(lastKf, relay.userId)
            }
          },
          onSnapshot: (snap) => {
            if (relay.hosting) return
            let sim = simRef.current
            // A room code carries no stage: a joiner follows the host's stage when it differs.
            if (sim.mode !== snap.mode || (snap.mode === 'coop' && sim.chapter.id !== snap.chapterId)) {
              sim = new GameSimulation({
                mode: snap.mode,
                chapterId: snap.chapterId,
                profile: profileRef.current,
                includeBots: false,
              })
              simRef.current = sim
              resultRecordedRef.current = false
              setLevelResult(null)
              setMode(snap.mode)
              setChapterId(snap.chapterId)
              gameSdk.syncParams({ room: code, mode: snap.mode, level: snap.chapterId })
            }
            sim.applySnapshot(snap, relay.userId)
          },
          onPeerInput: (peerId, _handle, _knightId, peerInput) => {
            if (relay.hosting) {
              simRef.current.setInput(peerId, peerInput)
            }
          },
          onChat: (msg) => {
            appendChat(msg.handle, msg.knightId, msg.text)
          },
          onPeersChanged: (peers) => {
            setPeerCount(Math.max(1, peers.length))
            setOnlineHumans(
              peers.map((peer) => ({
                id: peer.userId,
                handle: peer.presence.handle,
                knightId: peer.presence.knightId,
                level: peer.presence.level,
                status: nextMode === 'coop' ? `Room ${code}` : 'Arena',
                isHuman: true,
              })),
            )
          },
        },
      )

      relayRef.current = relay
    },
    [appendChat],
  )

  const launchStage = useCallback(
    (
      nextMode: GameMode,
      nextChapterId: string,
      opts?: { room?: string | null; bots?: boolean; keepLobbyOpen?: boolean },
    ) => {
      soundEngine.unlock()
      resultRecordedRef.current = false
      setLevelResult(null)
      setShowMap(false)
      if (!opts?.keepLobbyOpen) setShowLobby(false)
      setMode(nextMode)
      setChapterId(nextChapterId)

      const wantsBots = nextMode.startsWith('arena') ? true : (opts?.bots ?? includeBots)
      if (opts?.bots !== undefined) setIncludeBots(opts.bots)

      const sim = new GameSimulation({
        mode: nextMode,
        chapterId: nextChapterId,
        profile: profileRef.current,
        includeBots: wantsBots,
      })
      simRef.current = sim

      // Brief non-blocking 4-step tutorial on first play of Stage 1 (no story popups!)
      if (nextMode === 'coop' && nextChapterId === 'ch1' && !isTutorialDone()) {
        setTutorial({
          active: true,
          moved: false,
          attacked: false,
          heavy: false,
          magic: false,
          allDone: false,
        })
      } else {
        setTutorial((prev) => ({ ...prev, active: false }))
      }

      if (opts?.room !== undefined) {
        connectToRoom(opts.room, nextMode, nextChapterId)
      } else if (roomCode) {
        gameSdk.syncParams({ room: roomCode, mode: nextMode, level: nextChapterId })
      } else {
        gameSdk.syncParams({ mode: nextMode, level: nextChapterId })
      }

      gameSdk.trackEvent('level_start', { mode: nextMode, level: nextChapterId, bots: wantsBots })
    },
    [connectToRoom, includeBots, roomCode],
  )

  const launchStageRef = useRef(launchStage)
  launchStageRef.current = launchStage

  /** Leaves the current stage or room for the home screen (a run left early posts no score). */
  const goHome = useCallback(() => {
    const left = simRef.current
    setHomeBoard(
      left.mode === 'coop' && isStageId(left.chapter.id)
        ? left.chapter.id
        : left.mode.startsWith('arena')
          ? 'arena'
          : left.mode === 'daily_gauntlet'
            ? 'daily'
            : null,
    )
    void syncRef.current?.flush()
    relayRef.current?.close()
    relayRef.current = null
    setRoomCode(null)
    setIsHost(true)
    setPeerCount(1)
    resultRecordedRef.current = false
    setLevelResult(null)
    setShowMap(false)
    setShowLobby(false)
    setShowSocial(false)
    setChatOpen(false)
    setTutorial((prev) => ({ ...prev, active: false }))
    simRef.current = new GameSimulation({
      mode: 'title',
      chapterId: 'ch1',
      profile: profileRef.current,
      includeBots: true,
    })
    setMode('title')
    setChapterId('ch1')
    gameSdk.syncParams({})
    setBoardsVersion((v) => v + 1)
  }, [])

  // Boot Freebuff Game Bridge SDK & handle forwarded invite params / #fs=1 pop-out!
  // Runs once: re-running on a new launchStage (e.g. after setRoomCode) would close the room's
  // realtime connection mid-ticket.
  useEffect(() => {
    let cancelled = false
    /**
     * Makes the session's player the one whose save is shown and synced: the Freebuff account
     * when Community vouched for one, else this device's guest. On first sign-in, the guest's
     * progress and scores move to the account.
     */
    let adopting: Promise<PlayerProfile | null> = Promise.resolve(null)
    const adoptSession = (st: BridgeInitState) => {
      adopting = adopting.then(async () => {
        const signedIn = st.signedIn
        const playerId = st.player.userId ?? profileRef.current.playerId
        const known = identityRef.current
        if (known && known.playerId === playerId && known.signedIn === signedIn) return null
        const sync = syncRef.current!
        void sync.flush()
        sync.reset()

        const key = signedIn ? accountProfileKey(playerId) : GUEST_PROFILE_KEY
        const local =
          loadLocalProfile(key) ??
          (signedIn
            ? createDefaultProfile(playerId, st.player.handle, st.player.displayName)
            : createDefaultProfile())
        const pulled = await sync.pull(local)
        let merged = pulled ?? local
        let movedGuest = false
        if (signedIn && pulled) {
          const guestSave = loadLocalProfile(GUEST_PROFILE_KEY)
          if (gameSdk.hasGuestSession() || hasProgress(guestSave)) {
            const claim = await gameSdk.claimGuestProgress(hasProgress(guestSave) ? guestSave : null)
            if (claim.ok) {
              merged = mergeProfile(merged, claim.profile)
              movedGuest = claim.moved
              clearLocalProfile(GUEST_PROFILE_KEY)
            }
          }
        }
        if (cancelled) return null
        merged = {
          ...merged,
          playerId,
          handle: st.player.handle || merged.handle,
          displayName: st.player.displayName || merged.displayName,
        }
        identityRef.current = { playerId, signedIn }
        localKeyRef.current = key
        writeLastAccount(signedIn ? playerId : null)
        // The invite launch reads profileRef before the next render: give it the session's
        // playerId, the id the room's host gives this player's fighter.
        profileRef.current = merged
        setProfile(merged)
        saveLocalProfile(merged, key)
        // Push the merged copy so progress made only on this device reaches the server. If the
        // server could not be read, the sync retries the read before it writes anything.
        sync.schedule(merged)
        setIdentity({ signedIn, movedGuest })
        setBoardsVersion((v) => v + 1)
        return merged
      })
      return adopting
    }

    let booted = false
    const unsub = gameSdk.subscribe((st) => {
      setSubscribed(st.subscribed)
      if (st.wantsAutoFullscreen) setNeedsAutoFs(true)
      // Community can answer after the game has started as a guest: switch to the account once
      // the worker has verified it.
      if (booted && st.signedIn && st.player.userId && st.player.userId !== identityRef.current?.playerId) {
        void adoptSession(st)
      }
    })

    void gameSdk.boot().then(async (st) => {
      const merged = (await adoptSession(st)) ?? profileRef.current
      booted = true
      if (cancelled) return
      setOnlineHumans([
        {
          id: merged.playerId,
          handle: merged.handle,
          knightId: merged.selectedKnight,
          level: merged.knights[merged.selectedKnight].level,
          status: 'In Realm',
          isHuman: true,
        },
      ])

      // Auto-drop straight into invited room if ?room=K7M2&mode=...&level=... is present!
      if (st.params.room) {
        const invitedMode = (st.params.mode as GameMode) || 'coop'
        const invitedLevel = st.params.level || 'ch1'
        launchStageRef.current(invitedMode, invitedLevel, { room: st.params.room })
      }
    })

    return () => {
      cancelled = true
      unsub()
      relayRef.current?.close()
      if (tutorialDismissTimerRef.current) window.clearTimeout(tutorialDismissTimerRef.current)
    }
  }, [])

  // Mount Freebuff OG Shine pointer spotlight, 3D card tilt, press ripple & sliding tabs
  useEffect(() => mountShineRuntime(), [])

  // Keyboard & Mouse Controls
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (chatOpenRef.current) return
      if (e.target instanceof Element && e.target.closest('input, textarea, select, [contenteditable]')) return
      if (e.key === 'Escape') {
        setShowMap(false)
        setShowLobby(false)
        return
      }
      if (e.key === 'Enter') {
        if (simRef.current.mode === 'title') return
        // The chat input mounts focused during this keydown; unprevented, the same Enter submits it.
        e.preventDefault()
        setShowSocial(true)
        setChatOpen(true)
        return
      }
      const code = e.code
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(code)) {
        e.preventDefault()
      }
      keysRef.current.add(code)
      pressedKeysRef.current.add(code)
      soundEngine.unlock()
    }

    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.code)
    }

    const onBlur = () => {
      keysRef.current.clear()
      pressedKeysRef.current.clear()
      mouseRef.current = { light: false, heavy: false }
    }

    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onBlur)
    }
  }, [])

  // Handle stage completion / defeat rewards, unlocks, scores & telemetry!
  const finalizeStage = useCallback(
    (sim: GameSimulation) => {
      const victory = sim.phase === 'victory'
      const human = sim.getLocalHuman()
      const ch = sim.chapter
      const next = structuredClone(profileRef.current)
      const kProg = next.knights[next.selectedKnight]

      const score = human?.score ?? 0
      const goldEarned = Math.max(0, (human?.gold ?? 0) - next.gold) + (victory ? ch.rewardGold : 30)
      const xpEarned = victory ? ch.rewardXp : 55
      const maxCombo = human?.maxCombo ?? 0
      const unlocks: string[] = []

      next.gold += goldEarned
      next.totalKills += human?.kills ?? 0
      next.highestCombo = Math.max(next.highestCombo, maxCombo)
      grantKnightXp(kProg, xpEarned)

      if (victory) {
        if (sim.mode === 'coop' && !next.clearedChapters.includes(ch.id)) {
          next.clearedChapters.push(ch.id)
        }
        if (ch.unlockWeaponId && !next.unlockedWeapons.includes(ch.unlockWeaponId)) {
          next.unlockedWeapons.push(ch.unlockWeaponId)
          unlocks.push(`Weapon: ${getWeapon(ch.unlockWeaponId).name}`)
        }
        if (ch.unlockOrbId && !next.unlockedOrbs.includes(ch.unlockOrbId)) {
          next.unlockedOrbs.push(ch.unlockOrbId)
          unlocks.push(`Animal Orb: ${getOrb(ch.unlockOrbId)?.name ?? ch.unlockOrbId}`)
        }
        if (ch.unlockKnightId && !next.unlockedKnights.includes(ch.unlockKnightId)) {
          next.unlockedKnights.push(ch.unlockKnightId)
          unlocks.push(`Knight: ${KNIGHTS[ch.unlockKnightId].name}`)
        }
        if (sim.mode === 'daily_gauntlet') {
          const today = sim.getDailyDate()
          if (next.lastDailyDate !== today) {
            next.dailyStreak += 1
            next.lastDailyDate = today
          }
          next.dailyBestScore = Math.max(next.dailyBestScore, score)
        }
        if (sim.mode === 'arena_ffa' || sim.mode === 'arena_2v2' || sim.mode === 'arena_barbarian') {
          next.arenaWins += 1
        }
      }

      // Personal bests and leaderboard posts for this run.
      const isArena = sim.mode.startsWith('arena')
      const soloRun = !relayRef.current && sim.fighters.length === 1
      const timeMs = Math.round(sim.elapsedSec * 1000)
      const arenaKos = isArena ? Math.min(60, human?.kills ?? 0) : 0
      const posts: Array<{
        label: string
        board: string
        value: number
        unit: BoardDef['unit']
        hostScore?: number
        sortOrder?: 'asc' | 'desc'
      }> = []
      if (sim.mode === 'coop' && isStageId(ch.id)) {
        const prev = next.stageBests[ch.id] ?? { score: 0, timeMs: null }
        const clearedSolo = victory && soloRun
        next.stageBests = {
          ...next.stageBests,
          [ch.id]: {
            score: Math.max(prev.score, score),
            timeMs: clearedSolo ? Math.min(prev.timeMs ?? timeMs, timeMs) : prev.timeMs,
          },
        }
        if (score > 0) {
          posts.push({ label: `Stage ${ch.number} score`, board: stageScoreBoard(ch.id), value: score, unit: 'points' })
        }
        if (clearedSolo) {
          posts.push({
            label: `Stage ${ch.number} fastest solo clear`,
            board: stageTimeBoard(ch.id),
            value: timeMs,
            unit: 'ms',
            sortOrder: 'asc',
          })
        }
      } else if (sim.mode === 'daily_gauntlet' && score > 0) {
        posts.push({ label: 'Daily Gauntlet', board: dailyBoard(sim.getDailyDate()), value: score, unit: 'points' })
      } else if (isArena) {
        next.arenaKos += arenaKos
        if (victory) {
          posts.push({ label: 'Arena wins', board: ARENA_WINS_BOARD, value: 1, unit: 'count', hostScore: next.arenaWins })
        }
        if (arenaKos > 0) {
          posts.push({ label: 'Arena KOs', board: ARENA_KOS_BOARD, value: arenaKos, unit: 'count', hostScore: next.arenaKos })
        }
      }

      persistProfile(next)
      // The run is over: save now rather than after the debounce.
      void syncRef.current?.flush()

      const runId = Date.now()
      const meta = { knightId: next.selectedKnight, level: kProg.level }
      void Promise.all(
        posts.map(async (post): Promise<BoardResult> => {
          const res = await gameSdk.reportScore({
            board: post.board,
            score: post.value,
            hostScore: post.hostScore,
            sortOrder: post.sortOrder,
            metricLabel: post.label,
            meta,
          })
          return {
            label: post.label,
            unit: post.unit,
            value: post.value,
            best: res?.best ?? null,
            rank: res?.rank ?? null,
            improved: res?.improved ?? false,
          }
        }),
      ).then((boards) => {
        setLevelResult((prev) => (prev && prev.runId === runId ? { ...prev, boards } : prev))
        setBoardsVersion((v) => v + 1)
      })
      gameSdk.reportProgress({
        chapter: ch.id,
        level: ch.id,
        completed: victory,
        xpDelta: xpEarned,
        playSeconds: Math.round(sim.elapsedSec),
        prizeId: victory ? `clear_${ch.id}` : undefined,
        prizeLabel: victory ? `Cleared ${ch.name}` : undefined,
      })
      gameSdk.trackEvent(victory ? 'level_complete' : 'level_fail', {
        chapter: ch.id,
        mode: sim.mode,
        score,
        maxCombo,
      })
      gameSdk.trackEvent('human_style', sim.getHumanStyleSummary())
      void gameSdk.flushTelemetry()

      const crownWinner = sim.crownHolderId
        ? sim.fighters.find((f) => f.id === sim.crownHolderId)?.handle ?? null
        : null

      setShowMap(false)
      setShowLobby(false)
      setLevelResult({
        runId,
        boards: posts.length > 0 ? null : [],
        victory,
        chapterId: ch.id,
        chapterName: ch.name,
        score,
        goldEarned,
        xpEarned,
        maxCombo,
        crownWinner,
        unlocks,
      })
    },
    [persistProfile],
  )

  // Main 60 FPS Simulation + High-DPI Canvas Render + 12 Hz Network Flush Loop
  useEffect(() => {
    let raf = 0
    let lastTime = performance.now()
    let hudAccum = 0
    let netAccum = 0
    let fpsFrames = 0
    let fpsAccum = 0

    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000)
      lastTime = now

      const sim = simRef.current
      const human = sim.getLocalHuman()

      // Collect local player input (Keyboard + 1-frame edge latch + Mouse + Gamepad + Touch)
      if (human && sim.mode !== 'title') {
        const keys = keysRef.current
        const pressed = pressedKeysRef.current
        const hasKey = (code: string) => keys.has(code) || pressed.has(code)
        const gp = pollGamepadInput()
        const touch = touchInputRef.current
        const q = quickActionRef.current

        const moveX =
          (hasKey('KeyD') || hasKey('ArrowRight') ? 1 : 0) -
          (hasKey('KeyA') || hasKey('ArrowLeft') ? 1 : 0) ||
          gp?.moveX ||
          touch.moveX ||
          0
        const moveZ =
          (hasKey('KeyS') || hasKey('ArrowDown') ? 1 : 0) -
          (hasKey('KeyW') || hasKey('ArrowUp') ? 1 : 0) ||
          gp?.moveZ ||
          touch.moveZ ||
          0

        // Note: Shift is Sprint ONLY; L is Block/Parry (prevents accidental Shift+Space Magic Jumps!)
        const input: FighterInput = {
          ...EMPTY_INPUT,
          moveX,
          moveZ,
          run: hasKey('ShiftLeft') || hasKey('ShiftRight') || Boolean(gp?.run || touch.run),
          jump: hasKey('Space') || q.jump || Boolean(gp?.jump || touch.jump),
          light: hasKey('KeyJ') || mouseRef.current.light || q.light || Boolean(gp?.light || touch.light),
          heavy: hasKey('KeyK') || mouseRef.current.heavy || q.heavy || Boolean(gp?.heavy || touch.heavy),
          block: hasKey('KeyL') || Boolean(gp?.block || touch.block),
          magicSplash: hasKey('KeyQ') || hasKey('KeyU') || q.magic || Boolean(gp?.magicSplash || touch.magicSplash),
          magicProjectile: hasKey('KeyE') || q.projectile || Boolean(gp?.magicProjectile),
          magicJump: hasKey('KeyR') || q.magicJump,
          bow: hasKey('KeyF') || hasKey('KeyI'),
          boomerang: hasKey('Digit3') || hasKey('KeyB') || q.boomerang,
          useBomb: hasKey('Digit4') || q.bomb,
          usePotion: hasKey('Digit1') || q.potion || Boolean(gp?.usePotion),
          useSandwich: hasKey('Digit2') || q.sandwich || Boolean(gp?.useSandwich || touch.useSandwich),
          emote: hasKey('KeyT'),
        }

        // Update 4-step live interactive tutorial progress cleanly
        const tut = tutorialRef.current
        if (tut.active && !tut.allDone) {
          const nextMoved = tut.moved || moveX !== 0 || moveZ !== 0
          const nextAttacked = tut.attacked || input.light
          const nextHeavy = tut.heavy || input.heavy
          const nextMagic = tut.magic || input.magicSplash || input.magicProjectile
          if (
            nextMoved !== tut.moved ||
            nextAttacked !== tut.attacked ||
            nextHeavy !== tut.heavy ||
            nextMagic !== tut.magic
          ) {
            const done = nextMoved && nextAttacked && nextHeavy && nextMagic
            setTutorial({
              active: true,
              moved: nextMoved,
              attacked: nextAttacked,
              heavy: nextHeavy,
              magic: nextMagic,
              allDone: done,
            })
            if (done) {
              markTutorialDone()
              if (tutorialDismissTimerRef.current) window.clearTimeout(tutorialDismissTimerRef.current)
              tutorialDismissTimerRef.current = window.setTimeout(() => {
                setTutorial((prev) => ({ ...prev, active: false }))
              }, 2400)
            }
          }
        }

        // Clear one-shot quick buttons & 1-frame tap latch after dispatch
        pressed.clear()
        q.light = false
        q.heavy = false
        q.jump = false
        q.potion = false
        q.sandwich = false
        q.boomerang = false
        q.bomb = false
        q.magic = false
        q.projectile = false
        q.magicJump = false

        sim.setInput(human.id, input)

        const relay = relayRef.current
        if (relay && !relay.hosting) {
          relay.queueInput(input)
        }
      }

      // Step simulation (pause solo gameplay while Campaign / Co-op modal is open!)
      const roomRelay = relayRef.current
      const isPaused = sim.mode !== 'title' && !roomRelay && pausedRef.current
      if (roomRelay && !roomRelay.hosting) {
        sim.stepPresentation(dt)
      } else if (!isPaused) {
        sim.step(dt)
      }

      // Process sim audio + bot chat events
      for (const ev of sim.consumeEvents()) {
        soundEngine.playEvent(ev)
        if (ev.type === 'chat_bot' && ev.botHandle && ev.chatText) {
          appendChat(ev.botHandle, ev.botKnight ?? 'red', ev.chatText, { isBot: true })
        }
      }

      // Trigger victory/defeat modal once
      if (
        (sim.phase === 'victory' || sim.phase === 'defeat') &&
        !resultRecordedRef.current &&
        sim.mode !== 'title'
      ) {
        resultRecordedRef.current = true
        finalizeStage(sim)
      }

      // 12 Hz Network Flush (strictly <=12 KiB frames!)
      netAccum += dt * 1000
      if (netAccum >= FLUSH_MS) {
        netAccum = 0
        const relay = relayRef.current
        if (relay) {
          if (relay.hosting) {
            sim.syncRemoteHumans(
              relay.remotePeers.map((peer) => ({
                id: peer.userId,
                handle: peer.presence.handle,
                knightId: peer.presence.knightId,
                level: peer.presence.level,
                gold: peer.presence.gold,
              })),
            )
            relay.queueSnapshot(sim.getSnapshot())
          }
          relay.flush()
        }
      }

      // High-DPI Canvas Rendering
      const canvas = canvasRef.current
      if (canvas) {
        const dpr = Math.min(2, window.devicePixelRatio || 1)
        const targetW = Math.round(VIEW_WIDTH * dpr)
        const targetH = Math.round(VIEW_HEIGHT * dpr)
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW
          canvas.height = targetH
        }
        const ctx = canvas.getContext('2d')
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
          rendererRef.current.render(ctx, sim)
        }
      }

      // Throttled HUD refresh (~12 Hz so React never bottlenecks 60 FPS Canvas!)
      hudAccum += dt
      if (hudAccum >= 0.085) {
        hudAccum = 0
        setHudTick((v) => (v + 1) & 0xffff)
      }

      // FPS telemetry sampling every 20s
      fpsFrames += 1
      fpsAccum += dt
      if (fpsAccum >= 20) {
        gameSdk.trackEvent('perf_sample', {
          fps: Math.round(fpsFrames / fpsAccum),
          mode: sim.mode,
          enemies: sim.enemies.length,
        })
        fpsFrames = 0
        fpsAccum = 0
      }

      raf = requestAnimationFrame(loop)
    }

    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [appendChat, finalizeStage])

  // Expose safe read/chapter helper for automated playtest verification
  useEffect(() => {
    const win = window as unknown as Record<string, unknown>
    win.__knightfall = {
      jumpToChapter: (chId: string, withBots = false) =>
        launchStage('coop', chId, { bots: withBots }),
      spawnBossNow: () => {
        const sim = simRef.current
        const bossZone = sim.chapter.zones.findIndex((z) => Boolean(z.boss))
        if (bossZone >= 0) {
          sim.zoneIndex = bossZone
          sim.waveIndex = sim.chapter.zones[bossZone]!.waves.length - 1
          sim.goArrowActive = false
          sim.zoneStarted = true
          sim.zoneLockX = sim.chapter.zones[bossZone]!.lockX
          sim.cameraX = Math.max(0, sim.zoneLockX - VIEW_WIDTH * 0.55)
          for (const f of sim.fighters) f.x = sim.cameraX + 240 + f.slot * 32
          sim.enemies = []
          sim.step(0.016)
        }
      },
      triggerFeedbackPreview: () => {
        const sim = simRef.current
        sim.phase = 'victory'
      },
      getState: () => {
        const sim = simRef.current
        const hero = sim.getLocalHuman()
        return {
          mode,
          chapterId,
          phase: sim.phase,
          tick: sim.tick,
          fighters: sim.fighters.length,
          hero: hero ? { x: Math.round(hero.x), z: Math.round(hero.z), hp: Math.round(hero.hp), maxHp: hero.maxHp } : null,
          foes: sim.enemies
            .filter((e) => e.state !== 'dead')
            .map((e) => ({ x: Math.round(e.x), z: Math.round(e.z) })),
          heroY: hero?.y ?? 0,
          shakeTimer: sim.shakeTimer,
          shakeIntensity: sim.shakeIntensity,
          enemies: sim.enemies.length,
          boss: sim.getActiveBoss()?.name ?? null,
          objective: sim.getObjectiveSummary(),
        }
      },
    }
    return () => {
      delete win.__knightfall
    }
  }, [chapterId, launchStage, mode])

  const handleSendChat = (text: string) => {
    const relay = relayRef.current
    if (relay) {
      const res = relay.sendChat(text)
      if (res.ok) appendChat(profile.handle, profile.selectedKnight, res.text)
    } else {
      appendChat(profile.handle, profile.selectedKnight, text.slice(0, 140))
    }
  }

  const roster = useMemo(
    () => buildSimulatedOnlineRoster(onlineHumans),
    [onlineHumans],
  )

  const sim = simRef.current
  const nextCampaignChapter =
    CHAPTERS.find((c) => !profile.clearedChapters.includes(c.id)) ?? CHAPTERS[0]!
  const latestCleared = [...CHAPTERS].reverse().find((c) => profile.clearedChapters.includes(c.id))?.id
  const latestClearedStage = isStageId(latestCleared) ? latestCleared : 'ch1'
  const socialVisible =
    mode !== 'title' &&
    (Boolean(roomCode) || includeBots || mode.startsWith('arena') || showSocial)

  return (
    <div className="kf-shell">
      <div className={`kf-stage-frame ${mode === 'title' ? 'is-title' : 'is-play'}`}>
        <canvas
          ref={canvasRef}
          className="kf-canvas"
          onContextMenu={(e) => e.preventDefault()}
          onMouseDown={(e) => {
            if (mode === 'title') return
            soundEngine.unlock()
            if (e.button === 0) mouseRef.current.light = true
            if (e.button === 2) mouseRef.current.heavy = true
          }}
          onMouseUp={(e) => {
            if (e.button === 0) mouseRef.current.light = false
            if (e.button === 2) mouseRef.current.heavy = false
          }}
        />

        {/* HOME SCREEN: title lockup, play dock and the leaderboards */}
        {mode === 'title' && (
          <div className="kf-title-overlay">
            <header className="kf-title-header">
              <h1 className="kf-logo" aria-label="Knight Conquest">
                <span className="kf-logo-edge" aria-hidden="true">Knight Conquest</span>
                <span className="kf-logo-fill" aria-hidden="true">Knight Conquest</span>
              </h1>
              <div className="kf-ribbon">Beat &apos;em up · Castle sieges · Bosses</div>
              <p className="kf-credit">Created and prompted by Nyll</p>
            </header>

            <div className="kf-band-spacer" aria-hidden="true" />

            <section className="kf-title-dock" aria-label="Play">
              <div className="kf-player-tag">
                {identity?.signedIn ? (
                  <>
                    <span className="kf-player-badge">Freebuff</span>
                    <strong>{profile.handle}</strong>
                    {identity.movedGuest && <span className="kf-player-note">Guest progress added</span>}
                  </>
                ) : (
                  <>
                    <span className="kf-player-badge is-guest">Guest</span>
                    <strong>{profile.handle}</strong>
                  </>
                )}
              </div>
              <div className="kf-knight-strip">
                {KNIGHT_LIST.filter((k) => profile.unlockedKnights.includes(k.id)).map((k) => {
                  const selected = profile.selectedKnight === k.id
                  return (
                    <button
                      key={k.id}
                      type="button"
                      aria-pressed={selected}
                      className={`kf-knight-chip ${selected ? 'is-selected' : ''}`}
                      onClick={() => persistProfile({ ...profile, selectedKnight: k.id })}
                    >
                      <img src={getKnightPortraitUrl(k.id)} alt="" />
                      <span>{k.name.replace(/ Knight$/, '')}</span>
                    </button>
                  )
                })}
              </div>

              <div className="kf-cta-row">
                <button
                  type="button"
                  className="fb-btn fb-btn--gradient fb-btn--lg kf-play-btn"
                  onClick={() => launchStage('coop', nextCampaignChapter.id, { bots: false, room: null })}
                >
                  <Play size={18} fill="currentColor" /> Play Stage {nextCampaignChapter.number}
                </button>
                <button
                  type="button"
                  className="fb-btn fb-btn--secondary fb-btn--lg"
                  onClick={() => setShowMap(true)}
                >
                  <MapIcon size={16} /> Campaign &amp; Forge
                </button>
              </div>

              <div className="kf-cta-row kf-mode-row">
                <button
                  type="button"
                  className="fb-btn fb-btn--ghost fb-btn--sm"
                  onClick={() => setShowLobby(true)}
                >
                  <Users size={14} /> Co-op
                </button>
                <button
                  type="button"
                  className="fb-btn fb-btn--ghost fb-btn--sm"
                  onClick={() => launchStage('arena_ffa', 'arena', { bots: true, room: null })}
                >
                  <Swords size={14} /> Arena
                </button>
                <button
                  type="button"
                  className="fb-btn fb-btn--ghost fb-btn--sm"
                  onClick={() => launchStage('daily_gauntlet', 'daily', { bots: false, room: null })}
                >
                  <Flame size={14} /> Daily Gauntlet
                </button>
              </div>
            </section>

            <HomeLeaderboards
              refreshKey={boardsVersion}
              initialGroup={homeBoard ?? latestClearedStage}
            />
          </div>
        )}

        {/* IN-GAME HUD */}
        {mode !== 'title' && (
          <Hud
            fighters={sim.fighters}
            boss={sim.getActiveBoss()}
            mode={sim.mode}
            phase={sim.phase}
            chapterTitle={
              sim.chapter.number > 0 && sim.chapter.number <= 7
                ? `Stage ${sim.chapter.number}: ${sim.chapter.name}`
                : sim.chapter.name
            }
            objective={sim.getObjectiveSummary()}
            tutorial={tutorial}
            roomCode={roomCode}
            includeBots={includeBots}
            isHost={isHost}
            sfxMuted={sfxMuted}
            musicMuted={musicMuted}
            showSocial={showSocial}
            onToggleSfx={() => persistProfile({ ...profileRef.current, soundMuted: !sfxMuted })}
            onToggleMusic={() => persistProfile({ ...profileRef.current, musicMuted: !musicMuted })}
            onToggleSocial={() => setShowSocial((v) => !v)}
            onHome={goHome}
            onOpenMap={() => setShowMap(true)}
            onOpenLobby={() => setShowLobby(true)}
            onFullscreen={() => gameSdk.requestFullscreen('inline')}
            onSkipTutorial={skipTutorial}
            onReplayTutorial={replayTutorial}
            onQuickAction={(action) => {
              quickActionRef.current[action] = true
            }}
          />
        )}

        {/* SOCIAL OVERLAY (Shown cleanly in Co-op/Bots/Arena or when toggled — zero Solo clutter!) */}
        {socialVisible && (
          <SocialOverlay
            roster={roster}
            messages={chatMessages}
            chatOpen={chatOpen}
            forceCloseRoster={showMap || showLobby || Boolean(levelResult)}
            onSetChatOpen={setChatOpen}
            onSendChat={handleSendChat}
          />
        )}

        {/* Touch Controls automatically enabled on touch devices */}
        {isTouchDevice && mode !== 'title' && (
          <TouchControls
            onChange={(patch) => {
              touchInputRef.current = { ...touchInputRef.current, ...patch }
            }}
          />
        )}

        {/* Campaign Map, Knight Barracks, Blacksmith & Animal Ark */}
        {showMap && (
          <OverworldMap
            profile={profile}
            includeBots={includeBots}
            onToggleBots={setIncludeBots}
            onUpdateProfile={persistProfile}
            onStartStage={(m, cid) => launchStage(m, cid)}
            onClose={() => setShowMap(false)}
          />
        )}

        {/* Play With Friends, Public Rooms, Bot Helpers & Leaderboards */}
        {showLobby && (
          <LobbyModal
            currentRoom={roomCode}
            currentMode={mode}
            currentChapterId={chapterId}
            includeBots={includeBots}
            isHost={isHost}
            peerCount={peerCount}
            onToggleBots={setIncludeBots}
            onStartWithBots={(m, cid) => launchStage(m, cid, { bots: true, room: null })}
            onCreateFriendRoom={(m, cid) => {
              const code = randomRoomCode()
              launchStage(m, cid, { room: code, keepLobbyOpen: true })
            }}
            onJoinRoom={(code, m, cid) => launchStage(m, cid, { room: code })}
            onClose={() => setShowLobby(false)}
          />
        )}

        {/* Victory/Defeat Summary + Crown Winner + Feedback + Subscribe Prompt */}
        {levelResult && (
          <LevelEndModal
            {...levelResult}
            subscribed={subscribed}
            onNextChapter={(nextId) => launchStage('coop', nextId)}
            onRetry={() => launchStage(mode, chapterId)}
            onHome={goHome}
            onOpenMap={() => {
              setLevelResult(null)
              setShowMap(true)
            }}
          />
        )}

        {/* Pop-out Fullscreen One-Click Gesture Overlay (#fs=1) */}
        {needsAutoFs && (
          <div
            className="kf-fs-banner"
            onClick={() => {
              setNeedsAutoFs(false)
              soundEngine.unlock()
              gameSdk.requestFullscreen('inline')
            }}
          >
            <div className="fb-btn fb-btn--gradient fb-btn--lg fb-shine">
              <Swords size={16} /> Click / Tap Anywhere for Fullscreen &amp; Sound
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
