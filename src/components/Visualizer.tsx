import { useEffect, useRef } from 'react'

type Props = {
  audioRef: React.RefObject<HTMLAudioElement | null>
  playing: boolean
  theme: 'dreamcore' | 'dopamine'
}

/** Canvas visualizer reacting to the actual audio output via Web Audio AnalyserNode. */
export function Visualizer({ audioRef, playing, theme }: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const graphRef = useRef<{ ctx: AudioContext; analyser: AnalyserNode; source: MediaElementAudioSourceNode } | null>(null)

  useEffect(() => {
    const audio = audioRef.current
    const canvas = canvasRef.current
    if (!audio || !canvas) return
    if (!graphRef.current) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      if (!Ctor) return
      try {
        const ctx = new Ctor()
        const source = ctx.createMediaElementSource(audio)
        const analyser = ctx.createAnalyser()
        analyser.fftSize = 256
        analyser.smoothingTimeConstant = 0.82
        source.connect(analyser)
        analyser.connect(ctx.destination)
        graphRef.current = { ctx, analyser, source }
      } catch {
        return
      }
    }
    const graph = graphRef.current
    if (playing && graph.ctx.state === 'suspended') void graph.ctx.resume().catch(() => {})

    const ctx2d = canvas.getContext('2d')
    if (!ctx2d) return
    const coarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches
    const dpr = Math.min(window.devicePixelRatio || 1, coarse ? 1.5 : 2)
    let redrawIdle: (() => void) | null = null
    const resize = () => {
      const rect = canvas.getBoundingClientRect()
      const w = Math.max(160, Math.round(rect.width))
      const h = Math.max(60, Math.round(rect.height))
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr)
        canvas.height = Math.round(h * dpr)
        if (!playing) redrawIdle?.()
      }
    }
    resize()
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null
    ro?.observe(canvas)

    const data = new Uint8Array(graph.analyser.frequencyBinCount)
    let raf = 0
    let phase = 0
    let last = performance.now()
    let running = false

    const palette = theme === 'dopamine'
      ? ['#ffe600', '#ff2e93', '#7c3aed', '#00d4ff', '#ff7a00']
      : ['#f9a8d4', '#c4b5fd', '#93c5fd', '#99f6e4', '#fde68a']

    const frame = (now: number) => {
      running = false
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      phase += dt * (playing ? 2.2 : 0.6)
      const w = canvas.width / dpr
      const h = canvas.height / dpr
      ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx2d.clearRect(0, 0, w, h)

      if (playing) graph.analyser.getByteFrequencyData(data)
      else data.fill(0)

      const bars = 44
      const gap = 3
      const bw = (w - gap * (bars - 1)) / bars
      const baseY = h * 0.82
      const grad = ctx2d.createLinearGradient(0, 0, w, 0)
      palette.forEach((c, i) => grad.addColorStop(i / (palette.length - 1), c))
      ctx2d.fillStyle = grad

      for (let i = 0; i < bars; i++) {
        const bin = Math.floor((i / bars) ** 1.5 * 70) + 1
        const raw = playing ? data[Math.min(data.length - 1, bin)] / 255 : 0
        const wave = 0.12 + 0.08 * Math.sin(phase + i * 0.42) + 0.05 * Math.sin(phase * 1.7 + i * 0.21)
        const amp = Math.max(0.05, raw * 0.92 + (playing ? 0.05 : 0), wave)
        const bh = Math.max(4, amp * h * 0.7)
        const x = i * (bw + gap)
        const r = Math.min(bw / 2, 6)
        ctx2d.globalAlpha = playing ? 0.55 + raw * 0.45 : 0.42
        ctx2d.beginPath()
        ctx2d.roundRect(x, baseY - bh, bw, bh, r)
        ctx2d.fill()
      }
      ctx2d.globalAlpha = 1

      // Soft glowing baseline
      ctx2d.strokeStyle = theme === 'dopamine' ? 'rgba(255,255,255,0.55)' : 'rgba(120,90,160,0.35)'
      ctx2d.lineWidth = 1.5
      ctx2d.beginPath()
      ctx2d.moveTo(0, baseY + 3)
      ctx2d.lineTo(w, baseY + 3)
      ctx2d.stroke()

      // Keep animating only while audio is actually playing and the tab is visible.
      if (playing && !document.hidden) {
        running = true
        raf = requestAnimationFrame(frame)
      }
    }

    const start = () => {
      if (running || document.hidden) return
      last = performance.now()
      running = true
      raf = requestAnimationFrame(frame)
    }

    redrawIdle = () => {
      if (!playing) frame(performance.now())
    }

    const onVisibility = () => {
      if (document.hidden) {
        running = false
        cancelAnimationFrame(raf)
      } else if (playing) {
        start()
      }
    }
    document.addEventListener('visibilitychange', onVisibility)

    if (playing) start()
    else frame(performance.now())

    return () => {
      cancelAnimationFrame(raf)
      document.removeEventListener('visibilitychange', onVisibility)
      ro?.disconnect()
    }
  }, [audioRef, playing, theme])

  return <canvas ref={canvasRef} className="visualizer" aria-hidden="true" />
}
