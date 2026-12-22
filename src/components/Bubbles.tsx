import { useEffect, useRef } from 'react'

type Bubble = {
  x: number
  y: number
  r: number
  vx: number
  vy: number
  hue: number
  phase: number
  wobble: number
  wobbleSpeed: number
  alpha: number
  baseX: number
}

type Droplet = {
  x: number
  y: number
  vx: number
  vy: number
  r: number
  hue: number
  life: number
}

const rand = (min: number, max: number) => min + Math.random() * (max - min)

function createBubble(width: number, height: number, fromBottom: boolean, r?: number): Bubble {
  const radius = r ?? rand(10, 58) * (Math.random() < 0.18 ? 1.35 : 1)
  const x = rand(radius, Math.max(radius + 1, width - radius))
  const y = fromBottom ? height + radius + rand(0, 80) : rand(-height * 0.1, height)
  return {
    x,
    baseX: x,
    y,
    r: radius,
    vx: rand(-7, 7),
    vy: -rand(9, 24) * (0.6 + 24 / (radius + 30)),
    hue: rand(0, 360),
    phase: rand(0, Math.PI * 2),
    wobble: rand(6, 26),
    wobbleSpeed: rand(0.25, 0.7),
    alpha: rand(0.45, 0.85),
  }
}

/**
 * Iridescent soap bubbles floating across the whole interface.
 * Rendered on a fixed canvas BEHIND the interface (z-index 0) with pointer-events: none,
 * so they never cover buttons, text or photos. They pop when the cursor or a touch point approaches.
 */
export function Bubbles({ enabled }: { enabled: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    if (!enabled) {
      const ctx = canvas.getContext('2d')
      ctx?.clearRect(0, 0, canvas.width, canvas.height)
      return
    }
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const coarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches
    // Phones: lower canvas resolution and fewer bubbles to keep scrolling smooth and save battery.
    const dpr = Math.min(window.devicePixelRatio || 1, coarse ? 1 : 1.5)
    let width = window.innerWidth
    let height = window.innerHeight
    let redrawStatic: (() => void) | null = null
    const resize = () => {
      width = window.innerWidth
      height = window.innerHeight
      canvas.width = Math.round(width * dpr)
      canvas.height = Math.round(height * dpr)
      canvas.style.width = `${width}px`
      canvas.style.height = `${height}px`
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      redrawStatic?.()
    }
    resize()

    const targetCount = () =>
      coarse
        ? Math.max(7, Math.min(14, Math.round((width * height) / 56000)))
        : Math.max(10, Math.min(36, Math.round((width * height) / 42000)))
    let bubbles: Bubble[] = Array.from({ length: targetCount() }, () =>
      createBubble(width, height, false),
    ).map((b, i) => ({ ...b, y: ((i + 0.5) / targetCount()) * height }))
    const droplets: Droplet[] = []
    const pointer = { x: -9999, y: -9999, active: false, until: 0 }

    const onMove = (e: PointerEvent) => {
      pointer.x = e.clientX
      pointer.y = e.clientY
      pointer.active = true
      pointer.until = performance.now() + 350
    }
    const onDown = (e: PointerEvent) => {
      pointer.x = e.clientX
      pointer.y = e.clientY
      pointer.active = true
      pointer.until = performance.now() + 600
      popNear(e.clientX, e.clientY, 60)
    }
    const onLeave = () => { pointer.active = false }

    function popBubble(bubble: Bubble) {
      const count = 5 + Math.floor(bubble.r / 14)
      for (let i = 0; i < count; i++) {
        const a = rand(0, Math.PI * 2)
        const speed = rand(24, 110) * (0.6 + bubble.r / 90)
        droplets.push({
          x: bubble.x + Math.cos(a) * bubble.r * 0.6,
          y: bubble.y + Math.sin(a) * bubble.r * 0.6,
          vx: Math.cos(a) * speed,
          vy: Math.sin(a) * speed - 20,
          r: rand(1.5, 4.5),
          hue: (bubble.hue + rand(0, 90)) % 360,
          life: 1,
        })
      }
      // Respawn a fresh bubble below the screen so the count stays stable.
      Object.assign(bubble, createBubble(width, height, true))
    }

    function popNear(x: number, y: number, extra: number) {
      for (const b of bubbles) {
        const dx = b.x - x
        const dy = b.y - y
        if (dx * dx + dy * dy < (b.r + extra) * (b.r + extra)) popBubble(b)
      }
    }

    window.addEventListener('pointermove', onMove, { passive: true })
    window.addEventListener('pointerdown', onDown, { passive: true })
    window.addEventListener('pointerleave', onLeave)
    window.addEventListener('resize', resize)

    let raf = 0
    let last = performance.now()
    let time = 0
    let running = false
    let paused = false

    const drawBubble = (b: Bubble) => {
      const hue = (b.hue + time * 9) % 360
      const r = b.r
      ctx.save()
      ctx.globalAlpha = b.alpha
      const grad = ctx.createRadialGradient(-r * 0.32, -r * 0.36, r * 0.06, 0, 0, r)
      grad.addColorStop(0, 'rgba(255,255,255,0.52)')
      grad.addColorStop(0.22, `hsla(${hue}, 92%, 84%, 0.16)`)
      grad.addColorStop(0.58, `hsla(${(hue + 70) % 360}, 88%, 78%, 0.11)`)
      grad.addColorStop(0.86, `hsla(${(hue + 150) % 360}, 92%, 74%, 0.22)`)
      grad.addColorStop(1, `hsla(${(hue + 210) % 360}, 95%, 80%, 0.42)`)
      ctx.fillStyle = grad
      ctx.beginPath()
      ctx.arc(b.x, b.y, r, 0, Math.PI * 2)
      ctx.fill()

      // Iridescent rim
      ctx.lineWidth = Math.max(1, r * 0.035)
      ctx.strokeStyle = `hsla(${(hue + 40) % 360}, 100%, 92%, 0.55)`
      ctx.stroke()

      // Soft colour fringe on the lower-right side
      ctx.beginPath()
      ctx.arc(b.x, b.y, r * 0.9, Math.PI * 0.05, Math.PI * 0.62)
      ctx.strokeStyle = `hsla(${(hue + 180) % 360}, 100%, 78%, 0.5)`
      ctx.lineWidth = Math.max(1, r * 0.05)
      ctx.stroke()

      // Main specular highlight
      ctx.beginPath()
      ctx.ellipse(b.x - r * 0.36, b.y - r * 0.4, r * 0.26, r * 0.16, -0.7, 0, Math.PI * 2)
      ctx.fillStyle = 'rgba(255,255,255,0.72)'
      ctx.fill()
      // Tiny sparkle
      ctx.beginPath()
      ctx.arc(b.x - r * 0.12, b.y - r * 0.55, r * 0.055, 0, Math.PI * 2)
      ctx.fillStyle = 'rgba(255,255,255,0.85)'
      ctx.fill()
      ctx.restore()
    }

    const frame = (now: number) => {
      running = false
      if (paused) return
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      time += dt
      ctx.clearRect(0, 0, width, height)

      const count = targetCount()
      while (bubbles.length < count) bubbles.push(createBubble(width, height, true))
      if (bubbles.length > count) bubbles.length = count

      const pointerHot = pointer.active && now < pointer.until

      for (const b of bubbles) {
        b.phase += dt * b.wobbleSpeed
        b.y += b.vy * dt
        b.x += (b.vx + Math.cos(b.phase) * b.wobble * 0.5) * dt
        if (b.x < b.r) { b.x = b.r; b.vx = Math.abs(b.vx) }
        if (b.x > width - b.r) { b.x = width - b.r; b.vx = -Math.abs(b.vx) }
        if (b.y + b.r < -30) {
          Object.assign(b, createBubble(width, height, true))
        }
        if (pointerHot) {
          const dx = b.x - pointer.x
          const dy = b.y - pointer.y
          const reach = b.r + 16
          if (dx * dx + dy * dy < reach * reach) {
            popBubble(b)
            continue
          }
        }
        drawBubble(b)
      }

      for (let i = droplets.length - 1; i >= 0; i--) {
        const d = droplets[i]
        d.life -= dt * 2.6
        if (d.life <= 0) { droplets.splice(i, 1); continue }
        d.x += d.vx * dt
        d.y += d.vy * dt
        d.vy += 160 * dt
        d.vx *= 1 - dt * 1.6
        ctx.beginPath()
        ctx.globalAlpha = Math.max(0, d.life) * 0.85
        ctx.fillStyle = `hsla(${d.hue}, 95%, 82%, 0.9)`
        ctx.arc(d.x, d.y, d.r * (0.6 + d.life * 0.6), 0, Math.PI * 2)
        ctx.fill()
        ctx.globalAlpha = 1
      }

      if (!reduced) {
        running = true
        raf = requestAnimationFrame(frame)
      }
    }

    const start = () => {
      if (reduced || running || paused) return
      last = performance.now()
      running = true
      raf = requestAnimationFrame(frame)
    }

    const onVisibility = () => {
      if (document.hidden) {
        paused = true
        running = false
        cancelAnimationFrame(raf)
      } else {
        paused = false
        start()
      }
    }
    document.addEventListener('visibilitychange', onVisibility)

    redrawStatic = () => {
      if (!reduced) return
      ctx.clearRect(0, 0, width, height)
      for (const b of bubbles) drawBubble(b)
    }

    if (reduced) {
      // One still frame of bubbles for users who prefer reduced motion.
      redrawStatic()
    } else {
      start()
    }

    return () => {
      cancelAnimationFrame(raf)
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerdown', onDown)
      window.removeEventListener('pointerleave', onLeave)
      window.removeEventListener('resize', resize)
    }
  }, [enabled])

  return <canvas ref={canvasRef} className="bubbles-canvas" aria-hidden="true" />
}
