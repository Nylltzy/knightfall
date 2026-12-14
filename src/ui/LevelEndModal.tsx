import { useState } from 'react'
import { ArrowRight, Bell, Check, Crown, Home, Skull, Sparkles, ThumbsDown, ThumbsUp, Trophy } from 'lucide-react'
import { CHAPTERS } from '../game/data/chapters'
import { formatBoardValue, type BoardDef } from '../game/leaderboards'
import { gameSdk } from '../sdk/freebuff-game-sdk'

/** What one leaderboard post from this run came back with. */
export interface BoardResult {
  label: string
  unit: BoardDef['unit']
  value: number
  /** The player's best (or total) on that board after this run; null if the post failed. */
  best: number | null
  rank: number | null
  improved: boolean
}

const FEEDBACK_TAGS = ['Awesome', 'Too hard', 'Too easy', 'Great boss', 'Controls', 'Lag']

interface LevelEndModalProps {
  victory: boolean
  chapterId: string
  chapterName: string
  score: number
  goldEarned: number
  xpEarned: number
  maxCombo: number
  crownWinner: string | null
  unlocks: string[]
  /** Null while the scores are still being posted. */
  boards: BoardResult[] | null
  subscribed: boolean
  onNextChapter: (nextChapterId: string) => void
  onRetry: () => void
  onHome: () => void
  onOpenMap: () => void
}

export function LevelEndModal({
  victory,
  chapterId,
  chapterName,
  score,
  goldEarned,
  xpEarned,
  maxCombo,
  crownWinner,
  unlocks,
  boards,
  subscribed,
  onNextChapter,
  onRetry,
  onHome,
  onOpenMap,
}: LevelEndModalProps) {
  const [vote, setVote] = useState<'up' | 'down' | null>(null)
  const [tags, setTags] = useState<string[]>([])
  const [note, setNote] = useState('')
  const [submitted, setSubmitted] = useState(false)

  const currentIdx = CHAPTERS.findIndex((c) => c.id === chapterId)
  const nextChapter = currentIdx >= 0 ? CHAPTERS[currentIdx + 1] : null

  const toggleTag = (tag: string) => {
    setTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag].slice(0, 4),
    )
  }

  const sendFeedback = async () => {
    if (!vote) return
    await gameSdk.submitFeedback({
      context: `level:${chapterId}`,
      vote,
      tags,
      note: note.trim(),
    })
    setSubmitted(true)
  }

  return (
    <div className="kf-modal-backdrop">
      <div className="kf-modal fb-shine fb-shine--static" style={{ maxWidth: 580 }}>
        <div style={{ textAlign: 'center', marginBottom: 14 }}>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
            {victory ? (
              <Crown size={26} color="hsl(var(--brand))" />
            ) : (
              <Skull size={26} color="hsl(var(--destructive-text))" />
            )}
            <span
              className={victory ? 'fb-grad-text' : ''}
              style={{
                fontFamily: 'var(--font-display)',
                fontSize: 28,
                fontWeight: 800,
                letterSpacing: '-0.02em',
                color: victory ? undefined : 'hsl(var(--destructive-text))',
              }}
            >
              {victory ? 'Stage Cleared' : 'Defeated'}
            </span>
          </div>
          <div style={{ fontSize: 13, color: 'hsl(var(--muted-foreground))', marginTop: 3 }}>
            {chapterName}
          </div>
        </div>

        {/* 4 Tactile 3D Metric Cards */}
        <div className="kf-run-stats">
          <div className="kf-item-card fb-shine fb-card-3d" style={{ alignItems: 'center' }}>
            <span style={{ fontSize: 10.5, color: 'hsl(var(--muted-foreground))' }}>Score</span>
            <strong className="fb-num" style={{ fontSize: 17, color: 'hsl(var(--foreground))' }}>
              {score.toLocaleString()}
            </strong>
          </div>
          <div className="kf-item-card fb-shine fb-card-3d" style={{ alignItems: 'center' }}>
            <span style={{ fontSize: 10.5, color: 'hsl(var(--muted-foreground))' }}>Gold</span>
            <strong className="fb-num" style={{ fontSize: 17, color: '#fbbf24' }}>
              +{goldEarned}G
            </strong>
          </div>
          <div className="kf-item-card fb-shine fb-card-3d" style={{ alignItems: 'center' }}>
            <span style={{ fontSize: 10.5, color: 'hsl(var(--muted-foreground))' }}>XP</span>
            <strong className="fb-num" style={{ fontSize: 17, color: 'hsl(var(--brand-1))' }}>
              +{xpEarned}
            </strong>
          </div>
          <div className="kf-item-card fb-shine fb-card-3d" style={{ alignItems: 'center' }}>
            <span style={{ fontSize: 10.5, color: 'hsl(var(--muted-foreground))' }}>Max Combo</span>
            <strong className="fb-num" style={{ fontSize: 17, color: 'hsl(var(--brand))' }}>
              x{maxCombo}
            </strong>
          </div>
        </div>

        {crownWinner && (
          <div
            className="kf-item-card fb-shine fb-card-3d is-selected"
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              marginBottom: 10,
            }}
          >
            <Trophy size={15} color="#fbbf24" />
            <span style={{ fontSize: 12.5, fontWeight: 500 }}>
              Crown Kiss-Off Champion:{' '}
              <strong style={{ color: 'hsl(var(--brand))' }}>{crownWinner}</strong>
            </span>
          </div>
        )}

        {unlocks.length > 0 && (
          <div
            className="kf-item-card fb-shine fb-shine--static fb-shine--accent"
            style={{ marginBottom: 10, background: 'hsl(var(--brand) / 0.08)' }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, fontWeight: 600, color: 'hsl(var(--brand))' }}>
              <Sparkles size={13} /> New Unlocks
            </div>
            <div style={{ fontSize: 12.5, fontWeight: 500 }}>{unlocks.join(' · ')}</div>
          </div>
        )}

        {(boards === null || boards.length > 0) && (
          <div className="kf-run-boards">
            {boards === null && <div className="kf-run-board is-pending">Posting to the Hall of Champions…</div>}
            {boards?.map((b) => (
              <div key={b.label} className={`kf-run-board ${b.improved && b.unit !== 'count' ? 'is-best' : ''}`}>
                <Trophy size={14} />
                <span className="kf-run-board-label">{b.label}</span>
                {b.best === null ? (
                  <span className="kf-run-board-value">Not saved, try again later</span>
                ) : (
                  <span className="kf-run-board-value fb-num">
                    {/* Arena boards are running totals; the others keep a best. */}
                    {b.unit === 'count' ? `${formatBoardValue(b.unit, b.best)} total` : formatBoardValue(b.unit, b.best)}
                    {b.rank !== null && <> · #{b.rank}</>}
                    {b.improved && b.unit !== 'count' && <strong> · New best</strong>}
                  </span>
                )}
              </div>
            ))}
          </div>
        )}

        {/* Primary Action Row */}
        <div style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap', margin: '14px 0' }}>
          {victory && nextChapter && (
            <button
              type="button"
              className="fb-btn fb-btn--gradient fb-shine"
              onClick={() => onNextChapter(nextChapter.id)}
              title={nextChapter.name}
            >
              Next: Stage {nextChapter.number} <ArrowRight size={14} />
            </button>
          )}
          <button type="button" className="fb-btn fb-btn--primary fb-shine" onClick={onRetry}>
            {victory ? 'Replay Stage' : 'Try Again'}
          </button>
          <button type="button" className="fb-btn fb-btn--secondary fb-shine" onClick={onOpenMap}>
            Campaign &amp; Forge
          </button>
          <button type="button" className="fb-btn fb-btn--secondary fb-shine" onClick={onHome}>
            <Home size={14} /> Home
          </button>
        </div>

        {victory && !subscribed && (
          <div
            className="kf-item-card fb-shine fb-shine--static"
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              marginBottom: 10,
            }}
          >
            <span style={{ fontSize: 12, color: 'hsl(var(--content-secondary))' }}>
              Get alerts when new bosses &amp; secret chapters drop.
            </span>
            <button
              type="button"
              className="fb-btn fb-btn--soft fb-btn--sm fb-shine"
              onClick={() =>
                gameSdk.promptSubscribe('Get notified when new chapters & bosses drop in Knight Conquest!')
              }
            >
              <Bell size={12} /> Notify Me
            </button>
          </div>
        )}

        {/* Snappy Freebuff Rating Card */}
        <div className="kf-feedback-box fb-shine fb-shine--static">
          {submitted ? (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
                fontSize: 12,
                fontWeight: 500,
                color: 'hsl(var(--brand))',
              }}
            >
              <Check size={14} /> Thanks for rating this stage! Your feedback tunes boss &amp; bot balance.
            </div>
          ) : (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <span style={{ fontSize: 12.5, fontWeight: 600 }}>How was this stage?</span>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button
                    type="button"
                    className={`fb-btn fb-btn--sm fb-shine ${vote === 'up' ? 'fb-btn--soft' : 'fb-btn--secondary'}`}
                    onClick={() => setVote('up')}
                  >
                    <ThumbsUp size={12} /> Loved it
                  </button>
                  <button
                    type="button"
                    className={`fb-btn fb-btn--sm fb-shine ${vote === 'down' ? 'fb-btn--destructive' : 'fb-btn--secondary'}`}
                    onClick={() => setVote('down')}
                  >
                    <ThumbsDown size={12} /> Needs work
                  </button>
                </div>
              </div>

              <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginBottom: 8 }}>
                {FEEDBACK_TAGS.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    className={`kf-tag-chip ${tags.includes(tag) ? 'selected' : ''}`}
                    onClick={() => toggleTag(tag)}
                  >
                    {tag}
                  </button>
                ))}
              </div>

              <div style={{ display: 'flex', gap: 6 }}>
                <div className="fb-field fb-shine fb-shine--static" style={{ flex: 1 }}>
                  <input
                    className="fb-input"
                    style={{ width: '100%' }}
                    placeholder="Optional 1-line note..."
                    maxLength={240}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                  />
                </div>
                <button
                  type="button"
                  className="fb-btn fb-btn--primary fb-btn--sm fb-shine"
                  disabled={!vote}
                  onClick={sendFeedback}
                >
                  Submit
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
