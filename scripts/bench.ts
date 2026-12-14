import { GameSimulation } from '../src/game/engine/simulation'
import { createEnemy } from '../src/game/engine/bossAi'

const TOTAL_TICKS = 3600 // 1 full minute at 60 Hz
const DT = 1 / 60

const sim = new GameSimulation({
  mode: 'coop',
  chapterId: 'ch2',
  seed: 20261204,
  includeBots: true,
  humanSlots: [],
  headless: true,
})

// Stress-populate 20 enemies + Barbehemoth so the benchmark tests worst-case battle load
sim.enemies.push(createEnemy('bench_boss', 'boss_barbehemoth', 680, 380, 1.0))
for (let i = 0; i < 18; i++) {
  sim.enemies.push(
    createEnemy(
      `bench_e_${i}`,
      i % 3 === 0 ? 'shield_barbarian' : i % 2 === 0 ? 'fresh_barbarian' : 'barbarian',
      380 + (i % 6) * 70,
      310 + (i % 4) * 40,
      1.0,
    ),
  )
}

const t0 = performance.now()
for (let i = 0; i < TOTAL_TICKS; i++) {
  sim.step(DT)
  if (sim.enemies.length < 12 && sim.phase === 'playing') {
    sim.enemies.push(createEnemy(`bench_refill_${i}`, 'barbarian', sim.cameraX + 780, 360, 1.0))
  }
}
const elapsedMs = performance.now() - t0
const msPerTick = elapsedMs / TOTAL_TICKS

console.log(
  `[Knightfall Bench] ${TOTAL_TICKS} ticks (60s 4-knight battle sim) finished in ${elapsedMs.toFixed(2)} ms — ${msPerTick.toFixed(4)} ms/tick (budget < 3.0 ms/tick)`,
)

if (msPerTick >= 3.0) {
  console.error(`FAIL: Exceeded 3 ms/tick budget (${msPerTick.toFixed(4)} ms/tick)`)
  process.exit(1)
}
