import { useRef, useState } from 'react'
import { EMPTY_INPUT } from '../game/engine/combat'
import type { FighterInput } from '../game/types'

interface TouchControlsProps {
  onChange: (patch: Partial<FighterInput>) => void
}

export function TouchControls({ onChange }: TouchControlsProps) {
  const [knob, setKnob] = useState({ x: 0, y: 0 })
  const originRef = useRef<{ x: number; y: number } | null>(null)

  const handleStickStart = (e: React.TouchEvent) => {
    const t = e.touches[0]
    if (!t) return
    originRef.current = { x: t.clientX, y: t.clientY }
  }

  const handleStickMove = (e: React.TouchEvent) => {
    const t = e.touches[0]
    if (!t || !originRef.current) return
    const dx = t.clientX - originRef.current.x
    const dy = t.clientY - originRef.current.y
    const dist = Math.hypot(dx, dy)
    const maxR = 36
    const clamped = Math.min(maxR, dist)
    const angle = Math.atan2(dy, dx)
    const nx = dist > 4 ? (Math.cos(angle) * clamped) / maxR : 0
    const ny = dist > 4 ? (Math.sin(angle) * clamped) / maxR : 0
    setKnob({ x: nx * 30, y: ny * 30 })
    onChange({
      moveX: nx,
      moveZ: ny,
      run: Math.hypot(nx, ny) > 0.85,
    })
  }

  const handleStickEnd = () => {
    originRef.current = null
    setKnob({ x: 0, y: 0 })
    onChange({ moveX: 0, moveZ: 0, run: false })
  }

  const bindBtn = (field: keyof FighterInput) => ({
    onTouchStart: (e: React.TouchEvent) => {
      e.preventDefault()
      onChange({ [field]: true })
    },
    onTouchEnd: (e: React.TouchEvent) => {
      e.preventDefault()
      onChange({ [field]: false })
    },
  })

  return (
    <div className="kf-touch-layer">
      <div
        className="kf-touch-stick"
        onTouchStart={handleStickStart}
        onTouchMove={handleStickMove}
        onTouchEnd={handleStickEnd}
      >
        <div
          className="kf-touch-knob"
          style={{ transform: `translate(${knob.x}px, ${knob.y}px)` }}
        />
      </div>

      <div className="kf-touch-buttons">
        <button type="button" className="kf-touch-btn" {...bindBtn('magicSplash')}>
          MAGIC
        </button>
        <button type="button" className="kf-touch-btn" {...bindBtn('block')}>
          PARRY
        </button>
        <button type="button" className="kf-touch-btn" {...bindBtn('useSandwich')}>
          BEEFY
        </button>
        <button type="button" className="kf-touch-btn" {...bindBtn('light')}>
          LIGHT
        </button>
        <button type="button" className="kf-touch-btn" {...bindBtn('heavy')}>
          HEAVY
        </button>
        <button type="button" className="kf-touch-btn" {...bindBtn('jump')}>
          JUMP
        </button>
      </div>
    </div>
  )
}

/** Standard Gamepad API polling for Xbox / DualSense / Switch Pro controllers. */
export function pollGamepadInput(): Partial<FighterInput> | null {
  if (typeof navigator === 'undefined' || !navigator.getGamepads) return null
  const pads = navigator.getGamepads()
  const gp = pads?.[0]
  if (!gp) return null

  const dead = (v: number) => (Math.abs(v) > 0.2 ? v : 0)
  const moveX = dead(gp.axes[0] ?? 0)
  const moveZ = dead(gp.axes[1] ?? 0)
  const pressed = (idx: number) => Boolean(gp.buttons[idx]?.pressed)

  return {
    ...EMPTY_INPUT,
    moveX,
    moveZ,
    run: Math.hypot(moveX, moveZ) > 0.85 || pressed(10),
    jump: pressed(0), // A / Cross
    light: pressed(2), // X / Square
    heavy: pressed(3), // Y / Triangle
    magicSplash: pressed(1), // B / Circle
    magicProjectile: pressed(5), // RB / R1
    block: pressed(4) || pressed(6), // LB / LT
    usePotion: pressed(12), // D-pad Up
    useSandwich: pressed(13), // D-pad Down
  }
}
