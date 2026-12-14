/**
 * Standalone Freebuff OG Shine & 3D Card Runtime.
 *
 * Powers four signature Freebuff UI interactions across the game interface:
 * 1. Pointer tracking (`--bx` / `--by`) for the radial sheen disc on `.fb-btn` / `.fb-fx` / `.fb-card-3d`.
 * 2. Subtle physical 3D tilt (`--tilt-x` / `--tilt-y`) on interactive `.fb-card-3d` cards.
 * 3. Fixed-clock press ripple (`expand -> hold -> collapse`) on `.fb-btn` / `.fb-fx`.
 * 4. Measured `data-fill` classification (`light` | `dark` | `deep`) + sliding `.fb-tab-ind` tab indicators.
 */

const FX_SELECTOR = '.fb-btn, .fb-fx'
const CARD_3D_SELECTOR = '.fb-card-3d'
const TABS_SELECTOR = '.fb-tabs'
const SELECTED_TAB_SELECTOR =
  '.fb-tab[aria-selected="true"], .fb-tab[data-state="active"], .fb-tab[aria-pressed="true"]'

function luminance([r, g, b]: [number, number, number]): number {
  const f = (v: number) => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
}

function parseColor(color: string): { rgb: [number, number, number]; a: number } | null {
  const m = color.match(/[\d.]+/g)
  if (!m || m.length < 3) return null
  return {
    rgb: [Number(m[0]), Number(m[1]), Number(m[2])],
    a: m[3] === undefined ? 1 : Number(m[3]),
  }
}

export function classifyShineTargets(root: ParentNode = document): void {
  for (const el of root.querySelectorAll<HTMLElement>(FX_SELECTOR)) {
    const cs = getComputedStyle(el)
    const bg = parseColor(cs.backgroundColor)
    const fg = parseColor(cs.color)
    const opaque = Boolean(bg && bg.a > 0.5)
    const isLight = opaque && Boolean(fg) && luminance(fg!.rgb) < luminance(bg!.rgb)
    const lum = opaque && bg ? luminance(bg.rgb) : 0
    el.dataset.fill = isLight ? 'light' : lum < 0.012 ? 'deep' : 'dark'
  }
}

const mountedTabs = new WeakSet<HTMLElement>()

function mountTabs(group: HTMLElement): () => void {
  if (mountedTabs.has(group)) return () => {}
  mountedTabs.add(group)

  const ind = document.createElement('span')
  ind.className = 'fb-tab-ind'
  ind.setAttribute('aria-hidden', 'true')
  group.insertBefore(ind, group.firstChild)

  const move = (animate: boolean) => {
    const sel = group.querySelector<HTMLElement>(SELECTED_TAB_SELECTOR)
    if (!sel) {
      ind.classList.remove('is-ready')
      return
    }
    if (!animate) ind.style.transition = 'none'
    ind.style.width = `${sel.offsetWidth}px`
    ind.style.height = `${sel.offsetHeight}px`
    ind.style.transform = `translate(${sel.offsetLeft - group.clientLeft}px, ${sel.offsetTop - group.clientTop}px)`
    if (!animate) {
      void ind.offsetWidth
      ind.style.transition = ''
    }
    ind.classList.add('is-ready')
  }

  const attrs = new MutationObserver(() => move(true))
  attrs.observe(group, {
    attributes: true,
    subtree: true,
    attributeFilter: ['aria-selected', 'data-state', 'aria-pressed'],
  })

  const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => move(false))
  ro?.observe(group)
  move(false)
  if (document.fonts?.ready) void document.fonts.ready.then(() => move(false))

  return () => {
    attrs.disconnect()
    ro?.disconnect()
    ind.remove()
    mountedTabs.delete(group)
  }
}

export function mountShineRuntime(): () => void {
  if (typeof document === 'undefined') return () => {}

  let activeCard: HTMLElement | null = null

  const clearCardTilt = (card: HTMLElement | null) => {
    if (!card) return
    card.style.setProperty('--tilt-x', '0deg')
    card.style.setProperty('--tilt-y', '0deg')
  }

  const onMove = (e: PointerEvent) => {
    const target = e.target as Element | null

    const fxEl = target?.closest<HTMLElement>(FX_SELECTOR)
    if (fxEl) {
      const r = fxEl.getBoundingClientRect()
      if (r.width > 0 && r.height > 0) {
        fxEl.style.setProperty('--bx', `${((e.clientX - r.left) / r.width) * 100}%`)
        fxEl.style.setProperty('--by', `${((e.clientY - r.top) / r.height) * 100}%`)
      }
    }

    const card = target?.closest<HTMLElement>(CARD_3D_SELECTOR) ?? null
    if (activeCard && activeCard !== card) {
      clearCardTilt(activeCard)
    }
    activeCard = card
    if (card) {
      const r = card.getBoundingClientRect()
      if (r.width > 0 && r.height > 0) {
        const nx = (e.clientX - r.left) / r.width
        const ny = (e.clientY - r.top) / r.height
        card.style.setProperty('--bx', `${nx * 100}%`)
        card.style.setProperty('--by', `${ny * 100}%`)
        // Subtle tactile 3D hardware card tilt (capped gently at ±4deg)
        const tiltY = (nx - 0.5) * 7.5
        const tiltX = (0.5 - ny) * 6.5
        card.style.setProperty('--tilt-x', `${tiltX.toFixed(2)}deg`)
        card.style.setProperty('--tilt-y', `${tiltY.toFixed(2)}deg`)
      }
    }
  }

  let press: { el: HTMLElement; down: boolean; held?: boolean; closing?: boolean } | null = null

  const collapse = (p: NonNullable<typeof press>) => {
    if (press !== p || p.closing) return
    if (p.down) {
      p.held = true
      return
    }
    p.closing = true
    p.el.classList.add('is-fading')
    p.el.style.removeProperty('--fx-radius')
    window.setTimeout(() => {
      p.el.classList.remove('is-press', 'is-fading')
      if (press === p) press = null
    }, 340)
  }

  const onDown = (e: PointerEvent) => {
    const el = (e.target as Element | null)?.closest<HTMLElement>(FX_SELECTOR)
    if (!el || (el as HTMLButtonElement).disabled) return
    if (press) {
      press.el.classList.remove('is-press', 'is-fading')
      press.el.style.removeProperty('--fx-radius')
      press = null
    }
    const r = el.getBoundingClientRect()
    if (!r.width || !r.height) return
    const x = e.clientX - r.left
    const y = e.clientY - r.top
    const reach = Math.max(
      Math.hypot(x, y),
      Math.hypot(r.width - x, y),
      Math.hypot(x, r.height - y),
      Math.hypot(r.width - x, r.height - y),
    )
    el.classList.add('is-press')
    el.style.setProperty('--fx-radius', `${reach / 0.25}px`)
    const p = { el, down: true }
    press = p
    window.setTimeout(() => collapse(p), 670)
  }

  const onUp = () => {
    if (!press) return
    press.down = false
    if (press.held) collapse(press)
  }

  const onLeaveWindow = () => {
    clearCardTilt(activeCard)
    activeCard = null
    onUp()
  }

  document.addEventListener('pointermove', onMove, { passive: true })
  document.addEventListener('pointerdown', onDown)
  window.addEventListener('pointerup', onUp)
  window.addEventListener('pointercancel', onUp)
  window.addEventListener('blur', onLeaveWindow)
  document.addEventListener('pointerleave', onLeaveWindow)

  const tabCleanups = new Map<HTMLElement, () => void>()
  let queued = false
  const pass = () => {
    classifyShineTargets()
    for (const group of document.querySelectorAll<HTMLElement>(TABS_SELECTOR)) {
      if (!tabCleanups.has(group)) tabCleanups.set(group, mountTabs(group))
    }
    for (const [group, cleanup] of tabCleanups) {
      if (!group.isConnected) {
        cleanup()
        tabCleanups.delete(group)
      }
    }
  }

  const mo = new MutationObserver(() => {
    if (queued) return
    queued = true
    requestAnimationFrame(() => {
      queued = false
      pass()
    })
  })
  mo.observe(document.body, { childList: true, subtree: true })
  pass()

  return () => {
    mo.disconnect()
    document.removeEventListener('pointermove', onMove)
    document.removeEventListener('pointerdown', onDown)
    window.removeEventListener('pointerup', onUp)
    window.removeEventListener('pointercancel', onUp)
    window.removeEventListener('blur', onLeaveWindow)
    document.removeEventListener('pointerleave', onLeaveWindow)
    clearCardTilt(activeCard)
    for (const cleanup of tabCleanups.values()) cleanup()
    tabCleanups.clear()
  }
}
