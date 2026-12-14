// Strips files the Sites uploader refuses (hidden files and source maps)
// and ensures the worker bundle exists at dist/worker/index.js for deploy.json.
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'

const distDir = new URL('../dist', import.meta.url).pathname
const builtWorkerDir = join(distDir, 'knightfall')
const canonicalWorkerDir = join(distDir, 'worker')

if (existsSync(builtWorkerDir) && !existsSync(join(canonicalWorkerDir, 'index.js'))) {
  mkdirSync(canonicalWorkerDir, { recursive: true })
  cpSync(builtWorkerDir, canonicalWorkerDir, { recursive: true })
}

function clean(dir) {
  if (!existsSync(dir)) return
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (name.startsWith('.') || name.endsWith('.map')) {
      rmSync(path, { recursive: true, force: true })
      continue
    }
    if (statSync(path).isDirectory()) clean(path)
  }
}

clean(distDir)
