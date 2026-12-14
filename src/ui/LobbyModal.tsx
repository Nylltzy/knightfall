import { useEffect, useState } from 'react'
import { ArrowRight, Check, Copy, Globe, Users, X } from 'lucide-react'
import { CHAPTERS } from '../game/data/chapters'
import type { GameMode } from '../game/types'
import { gameSdk, type RoomInfo } from '../sdk/freebuff-game-sdk'

const MODE_LABELS: Record<string, string> = {
  coop: 'Co-op campaign',
  arena_ffa: 'Arena brawl',
  arena_2v2: 'Arena 2v2',
  arena_barbarian: 'Barbarian survival',
  daily_gauntlet: 'Daily Gauntlet',
}

interface LobbyModalProps {
  currentRoom: string | null
  currentMode: GameMode
  currentChapterId: string
  includeBots: boolean
  isHost: boolean
  peerCount: number
  onToggleBots: (v: boolean) => void
  onStartWithBots: (mode: GameMode, chapterId: string) => void
  onCreateFriendRoom: (mode: GameMode, chapterId: string) => void
  onJoinRoom: (roomCode: string, mode: GameMode, chapterId: string) => void
  onClose: () => void
}

export function LobbyModal({
  currentRoom,
  currentMode,
  currentChapterId,
  includeBots,
  isHost,
  peerCount,
  onToggleBots,
  onStartWithBots,
  onCreateFriendRoom,
  onJoinRoom,
  onClose,
}: LobbyModalProps) {
  const [tab, setTab] = useState<'friends' | 'rooms'>('friends')
  const [joinInput, setJoinInput] = useState('')
  const [modePick, setModePick] = useState<GameMode>(
    currentMode === 'title' ? 'coop' : currentMode,
  )
  const [chapterPick, setChapterPick] = useState(currentChapterId || 'ch1')
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null)
  const [rooms, setRooms] = useState<RoomInfo[]>([])

  useEffect(() => {
    if (tab === 'rooms') void gameSdk.fetchRooms().then(setRooms)
  }, [tab])

  const handleCopy = async () => {
    const code = currentRoom ?? 'K7M2'
    const res = await gameSdk.copyInvite({
      room: code,
      mode: modePick,
      level: chapterPick,
    })
    setCopiedUrl(res.url)
    setTimeout(() => setCopiedUrl(null), 3200)
  }

  return (
    <div className="kf-modal-backdrop" onClick={onClose}>
      <div className="kf-modal fb-shine fb-shine--static" onClick={(e) => e.stopPropagation()}>
        <div className="kf-modal-header">
          <div className="kf-modal-title">
            <Users size={18} color="hsl(var(--brand))" />
            <span>Co-op &amp; Rooms</span>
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
            aria-selected={tab === 'friends'}
            onClick={() => setTab('friends')}
          >
            <Users size={13} /> Play With Friends
          </button>
          <button
            type="button"
            role="tab"
            className="fb-tab"
            aria-selected={tab === 'rooms'}
            onClick={() => setTab('rooms')}
          >
            <Globe size={13} /> Public Rooms
          </button>
        </div>

        {tab === 'friends' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className={`kf-item-card fb-shine fb-card-3d ${currentRoom ? 'is-selected' : ''}`}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                <div>
                  <div style={{ fontWeight: 600, fontSize: 14, display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span>{currentRoom ? `Active Room ${currentRoom}` : 'Create a Private Friend Room'}</span>
                    {currentRoom && <span className="fb-badge fb-badge--brand">Live</span>}
                  </div>
                  <div style={{ fontSize: 12, color: 'hsl(var(--muted-foreground))', marginTop: 2 }}>
                    {currentRoom
                      ? `${peerCount} player(s) synced · ${isHost ? 'You are Host (auto-migration ready)' : 'Synced to Room Host'}`
                      : 'Share one Community invite link — friends land straight into your room.'}
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontSize: 12, color: 'hsl(var(--content-secondary))' }}>Bot Helpers (Co-op)</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={includeBots}
                    aria-label="Toggle bot helper teammates"
                    className="fb-switch"
                    onClick={() => onToggleBots(!includeBots)}
                  />
                </div>
              </div>

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
                <select
                  className="fb-input"
                  value={modePick}
                  onChange={(e) => setModePick(e.target.value as GameMode)}
                >
                  <option value="coop">4P Online Co-op Campaign</option>
                  <option value="arena_ffa">4P Arena Brawl (FFA)</option>
                  <option value="arena_2v2">Arena Team 2v2</option>
                  <option value="arena_barbarian">Back-Off Barbarian Survival</option>
                  <option value="daily_gauntlet">Daily Gauntlet Boss Rush</option>
                </select>

                {modePick === 'coop' && (
                  <select
                    className="fb-input"
                    value={chapterPick}
                    onChange={(e) => setChapterPick(e.target.value)}
                  >
                    {CHAPTERS.map((ch) => (
                      <option key={ch.id} value={ch.id}>
                        Stage {ch.number}: {ch.name}
                      </option>
                    ))}
                  </select>
                )}

                <button
                  type="button"
                  className="fb-btn fb-btn--gradient fb-btn--sm fb-shine"
                  onClick={() => onCreateFriendRoom(modePick, chapterPick)}
                >
                  Create Friend Room
                </button>

                <button
                  type="button"
                  className="fb-btn fb-btn--secondary fb-btn--sm fb-shine"
                  onClick={() => {
                    onStartWithBots(modePick, chapterPick)
                    onClose()
                  }}
                >
                  Play Offline With Bots
                </button>

                {currentRoom && (
                  <button
                    type="button"
                    className="fb-btn fb-btn--soft fb-btn--sm fb-shine"
                    onClick={handleCopy}
                  >
                    {copiedUrl ? <Check size={13} /> : <Copy size={13} />}
                    {copiedUrl ? 'Invite Link Copied' : 'Copy Invite Link'}
                  </button>
                )}
              </div>

              {copiedUrl && (
                <div style={{ fontSize: 11, color: 'hsl(var(--brand))', marginTop: 4, wordBreak: 'break-all' }}>
                  {copiedUrl}
                </div>
              )}
            </div>

            <div className="kf-item-card fb-shine fb-card-3d">
              <div style={{ fontWeight: 600, fontSize: 13 }}>Join by 4-Character Code</div>
              <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
                <div className="fb-field fb-shine fb-shine--static">
                  <input
                    className="fb-input"
                    placeholder="e.g. K7M2"
                    maxLength={8}
                    value={joinInput}
                    onChange={(e) => setJoinInput(e.target.value.toUpperCase())}
                  />
                </div>
                <button
                  type="button"
                  className="fb-btn fb-btn--primary fb-btn--sm fb-shine"
                  onClick={() => {
                    const clean = joinInput.replace(/[^A-Z0-9]/g, '')
                    if (clean.length >= 4) {
                      onJoinRoom(clean, modePick, chapterPick)
                      onClose()
                    }
                  }}
                >
                  Join Room <ArrowRight size={13} />
                </button>
              </div>
            </div>
          </div>
        )}

        {tab === 'rooms' && (
          <div className="kf-grid">
            {rooms.map((r) => (
              <div key={r.room} className="kf-item-card fb-shine fb-card-3d">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong style={{ color: 'hsl(var(--brand))', fontSize: 13 }}>{r.room}</strong>
                  <span className={`fb-badge ${r.players > 0 ? 'fb-badge--brand' : ''}`}>
                    {r.players > 0 ? 'Active now' : 'Open'}
                  </span>
                </div>
                <div style={{ fontSize: 11.5, color: 'hsl(var(--muted-foreground))' }}>
                  {MODE_LABELS[r.mode] ?? r.mode}
                  {r.mode === 'coop' && CHAPTERS.find((c) => c.id === r.level)
                    ? ` · Stage ${CHAPTERS.find((c) => c.id === r.level)!.number}`
                    : ''}
                </div>
                <button
                  type="button"
                  className="fb-btn fb-btn--primary fb-btn--sm fb-shine"
                  style={{ marginTop: 'auto' }}
                  onClick={() => {
                    onJoinRoom(r.room, (r.mode as GameMode) || 'coop', r.level || 'ch1')
                    onClose()
                  }}
                >
                  Drop In Now
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
