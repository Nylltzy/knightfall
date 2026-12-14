import { useEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronRight, ChevronUp, MessageSquare, Send } from 'lucide-react'
import { KNIGHTS } from '../game/data/knights'
import type { ChatMessage, OnlinePlayerEntry } from '../game/types'

interface SocialOverlayProps {
  roster: OnlinePlayerEntry[]
  messages: ChatMessage[]
  chatOpen: boolean
  forceCloseRoster?: boolean
  onSetChatOpen: (open: boolean) => void
  onSendChat: (text: string) => void
}

const QUICK_EMOTES = ['GG!', 'Revive me!', 'Combo!', 'Focus boss!']

export function SocialOverlay({
  roster,
  messages,
  chatOpen,
  forceCloseRoster,
  onSetChatOpen,
  onSendChat,
}: SocialOverlayProps) {
  const [rosterOpen, setRosterOpen] = useState(false)
  const [draft, setDraft] = useState('')
  const inputRef = useRef<HTMLInputElement | null>(null)
  const feedRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (forceCloseRoster) setRosterOpen(false)
  }, [forceCloseRoster])

  useEffect(() => {
    if (chatOpen) inputRef.current?.focus()
  }, [chatOpen])

  useEffect(() => {
    if (feedRef.current) {
      feedRef.current.scrollTop = feedRef.current.scrollHeight
    }
  }, [messages])

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!draft.trim()) {
      onSetChatOpen(false)
      return
    }
    onSendChat(draft)
    setDraft('')
    onSetChatOpen(false)
  }

  return (
    <>
      {/* Collapsible Top-Right Online Roster Pill */}
      <div className="kf-online-wrap">
        <button
          type="button"
          className="kf-online-pill fb-shine fb-fx"
          onClick={() => setRosterOpen((v) => !v)}
        >
          <span className="kf-online-dot" />
          <span>Online ({Math.max(1, roster.filter((p) => p.isHuman).length)})</span>
          {rosterOpen ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
        </button>

        {rosterOpen && (
          <div className="kf-online-drawer fb-shine fb-shine--static">
            <div
              style={{
                fontSize: 10.5,
                fontWeight: 600,
                letterSpacing: '0.04em',
                textTransform: 'uppercase',
                color: 'hsl(var(--muted-foreground))',
                marginBottom: 6,
                padding: '0 4px',
              }}
            >
              Active Knights in Realm
            </div>
            <hr className="fb-divider" style={{ marginBottom: 6 }} />
            {roster.map((p) => (
              <div key={p.id} className="kf-roster-row">
                <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
                  <span
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: '50%',
                      background: KNIGHTS[p.knightId].primaryColor,
                      boxShadow: `0 0 6px ${KNIGHTS[p.knightId].primaryColor}88`,
                      flexShrink: 0,
                    }}
                  />
                  <span
                    style={{
                      fontWeight: 600,
                      color: p.isHuman ? 'hsl(var(--brand))' : 'hsl(var(--foreground))',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {p.handle}
                  </span>
                  <span className="fb-num" style={{ opacity: 0.55, fontSize: 10.5 }}>
                    Lv.{p.level}
                  </span>
                </div>
                <span style={{ fontSize: 10.5, color: 'hsl(var(--muted-foreground))' }}>
                  {p.status}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Collapsible Bottom-Left Translucent Freebuff Chat Dock */}
      <div className={`kf-chat-box fb-shine fb-shine--static ${chatOpen ? 'expanded' : 'compact'}`}>
        <div className="kf-chat-header">
          <button
            type="button"
            className="kf-chat-toggle"
            onClick={() => onSetChatOpen(!chatOpen)}
          >
            <MessageSquare size={11} color="hsl(var(--brand))" />
            <span>Chat</span>
            <span className="fb-num" style={{ opacity: 0.6 }}>({messages.length})</span>
            {chatOpen ? (
              <ChevronDown size={11} />
            ) : (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 2, opacity: 0.6, fontWeight: 500 }}>
                <ChevronRight size={10} /> Enter
              </span>
            )}
          </button>
          {!chatOpen && (
            <button
              type="button"
              className="kf-emote-btn"
              onClick={() => onSendChat('GG!')}
            >
              GG!
            </button>
          )}
        </div>

        <div ref={feedRef} className="kf-chat-feed">
          {(chatOpen ? messages.slice(-6) : messages.slice(-2)).map((m) => (
            <div key={m.id} className="kf-chat-line">
              <span
                style={{
                  fontWeight: 600,
                  color: m.isSystem ? 'hsl(var(--brand))' : KNIGHTS[m.knightId]?.magicColor ?? '#67e8f9',
                }}
              >
                {m.handle}:
              </span>{' '}
              <span style={{ color: 'hsl(var(--foreground))' }}>{m.text}</span>
            </div>
          ))}
        </div>

        {chatOpen && (
          <>
            <div className="kf-chat-emotes">
              {QUICK_EMOTES.map((q) => (
                <button
                  key={q}
                  type="button"
                  className="kf-emote-btn"
                  onClick={() => onSendChat(q)}
                >
                  {q}
                </button>
              ))}
            </div>

            <form onSubmit={submit} style={{ display: 'flex', gap: 5, marginTop: 4 }}>
              <div className="fb-field fb-shine fb-shine--static" style={{ flex: 1 }}>
                <input
                  ref={inputRef}
                  className="fb-input"
                  style={{ width: '100%', padding: '5px 8px', fontSize: 11.5 }}
                  placeholder="Type message..."
                  maxLength={140}
                  value={draft}
                  onFocus={() => onSetChatOpen(true)}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    e.stopPropagation()
                    if (e.key === 'Escape') {
                      onSetChatOpen(false)
                      inputRef.current?.blur()
                    }
                  }}
                />
              </div>
              <button type="submit" className="fb-btn fb-btn--primary fb-btn--sm fb-shine">
                <Send size={11} />
              </button>
            </form>
          </>
        )}
      </div>
    </>
  )
}
