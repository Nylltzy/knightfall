import { describe, expect, it } from 'bun:test'
import { EMPTY_INPUT, VIEW_WIDTH } from '../src/game/engine/combat'
import { GameSimulation } from '../src/game/engine/simulation'
import { createDefaultProfile } from '../src/game/profile'

/**
 * Plays a stage until it ends, calling `onTick` every step. With `pushRight`, one player knight
 * (beside three AI knights) holds right and attacks the whole way, as a player rushing the edge.
 */
function playStage(
  chapterId: string,
  onTick: (sim: GameSimulation) => void,
  pushRight = false,
): GameSimulation {
  const profile = createDefaultProfile('p1', 'p1')
  const sim = new GameSimulation({
    mode: 'coop',
    chapterId,
    profile,
    includeBots: true,
    headless: true,
    humanSlots: pushRight ? [{ id: 'p1', handle: 'p1', knightId: 'red', isRemote: false, team: 0 }] : [],
  })
  for (let t = 0; t < 600 && sim.phase !== 'victory' && sim.phase !== 'defeat'; t += 1 / 30) {
    if (pushRight) sim.setInput('p1', { ...EMPTY_INPUT, moveX: 1, run: true, heavy: Math.floor(t * 4) % 2 === 0 })
    sim.step(1 / 30)
    onTick(sim)
  }
  return sim
}

describe('Knight Conquest stage flow', () => {
  it('counts the enemies left in a zone down, never back up as the next wave arrives', () => {
    for (const chapterId of ['ch1', 'ch4']) {
      let zone = -1
      let lastLeft = Number.POSITIVE_INFINITY
      const sim = playStage(chapterId, (s) => {
        const obj = s.getObjectiveSummary()
        if (obj.bossName || obj.advanceRight || s.goArrowActive) return
        if (obj.zoneNumber !== zone) {
          zone = obj.zoneNumber
          lastLeft = obj.enemiesLeft
          return
        }
        expect(obj.enemiesLeft).toBeLessThanOrEqual(lastLeft)
        lastLeft = obj.enemiesLeft
      })
      expect(sim.phase).toBe('victory')
    }
  })

  it('keeps every boss entirely on screen, even with a knight pressed against the right edge', () => {
    for (const chapterId of ['ch1', 'ch2', 'ch7']) {
      let bossTicks = 0
      playStage(chapterId, (s) => {
        for (const e of s.enemies) {
          if (!e.isBoss || e.state === 'dead') continue
          bossTicks += 1
          const half = 44 * e.scale + 16
          expect(e.x - half).toBeGreaterThanOrEqual(s.cameraX - 1)
          expect(e.x + half).toBeLessThanOrEqual(s.cameraX + VIEW_WIDTH + 1)
        }
      }, true)
      expect(bossTicks).toBeGreaterThan(0)
    }
  })
})
