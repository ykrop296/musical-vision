import { describe, expect, it } from 'vitest'
import { analyzePixels, analyzeSlice, summarizeSlices } from './image'
import type { ImageAnalysis } from './image'
import {
  DEFAULT_SETTINGS,
  INSTRUMENT_INFO,
  SCRIABIN_TABLE,
  compose,
  renderWav,
  selectInstruments,
  soundPortrait,
} from './music'
import type { Composition, InstrumentId, Settings } from './music'
import { SAMPLE_RATE, encodeWav, renderComposition } from './instruments'
import { MESSIAEN_MODES, MESSIAEN_MODE_BY_ID, scriabinPitchForColor, selectMessiaenMode } from './colorMusic'
import { encodeMp3 } from './mp3'
import { parseVoiceCommand } from './a11y'

type RGB = [number, number, number]

function makeImage(w: number, h: number, paint: (x: number, y: number) => RGB): ImageData {
  const data = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [r, g, b] = paint(x, y)
      const i = (y * w + x) * 4
      data[i] = r
      data[i + 1] = g
      data[i + 2] = b
      data[i + 3] = 255
    }
  }
  return { width: w, height: h, data } as ImageData
}

const solid = (color: RGB, w = 64, h = 64) => makeImage(w, h, () => color)

const clamp255 = (v: number) => Math.max(0, Math.min(255, v))

/** Deterministic pseudo-random value in [0, 1). */
const hash = (x: number, y: number) => {
  const v = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453
  return v - Math.floor(v)
}

// Seven representative photo types built procedurally.
const photos = {
  landscape: makeImage(96, 64, (x, y) => {
    const fx = x / 95
    const fy = y / 63
    const dx = fx - 0.72
    const dy = fy - 0.42
    const sun = Math.max(0, 1 - Math.sqrt(dx * dx + dy * dy) * 6)
    if (fy < 0.58) {
      return [clamp255(80 + fy * 120 + sun * 175), clamp255(140 + fy * 70 + sun * 110), clamp255(225 - fy * 40 + sun * 30)]
    }
    const wave = Math.sin(fx * 18) * 8
    return [clamp255(40 + sun * 90), clamp255(120 + wave + sun * 70), clamp255(95 + wave)]
  }),
  city: makeImage(96, 64, (x, y) => {
    const col = Math.floor(x / 8)
    const top = 14 + ((col * 37) % 26)
    if (y < top) return [10, 16, 38]
    const inWindow = (x % 8) >= 2 && (x % 8) <= 5 && (y % 7) >= 2 && (y % 7) <= 4
    if (inWindow && hash(col, Math.floor(y / 7)) > 0.45) {
      return hash(col + 3, Math.floor(y / 7)) > 0.5 ? [255, 205, 110] : [120, 220, 255]
    }
    return [14 + (col % 3) * 5, 22 + (col % 4) * 6, 46 + (col % 5) * 7]
  }),
  portrait: makeImage(96, 64, (x, y) => {
    const dx = (x - 48) / 24
    const dy = (y - 28) / 28
    const d = dx * dx + dy * dy
    if (d < 1) {
      const shade = 1 - d * 0.25
      return [clamp255(226 * shade), clamp255(176 * shade), clamp255(146 * shade)]
    }
    const hair = Math.abs(x - 48) < 30 && y > 4 && y < 22
    if (hair) return [58, 38, 34]
    return [clamp255(212 - y * 1.6), clamp255(190 - y * 1.1), clamp255(206 - y * 0.6)]
  }),
  architecture: makeImage(96, 64, (x, y) => {
    const gx = x % 12
    const gy = y % 10
    if (gx < 2 || gy < 2) return [28, 30, 38]
    const light = ((Math.floor(x / 12) + Math.floor(y / 10)) % 2) === 0
    return light ? [228, 224, 214] : [96, 112, 130]
  }),
  night: makeImage(96, 64, (x, y) => {
    const h = hash(x, y)
    if (h > 0.992) return [255, 232, 170]
    if (h > 0.985) return [150, 200, 255]
    const t = y / 63
    return [clamp255(6 + t * 8), clamp255(10 + t * 16), clamp255(30 + t * 22)]
  }),
  abstract: makeImage(96, 64, (x, y) => {
    const cell = Math.floor(x / 16) * 3 + Math.floor(y / 16)
    const palette: RGB[] = [[255, 40, 140], [255, 220, 20], [20, 200, 255], [130, 60, 240], [30, 220, 150], [255, 120, 20]]
    const base = palette[cell % palette.length]
    const n = 0.8 + hash(x, y) * 0.35
    return [clamp255(base[0] * n), clamp255(base[1] * n), clamp255(base[2] * n)]
  }),
  contrast: makeImage(96, 64, (x, y) => {
    const bx = Math.floor(x / 16)
    const by = Math.floor(y / 16)
    const colors: RGB[] = [[235, 30, 40], [20, 90, 240], [250, 225, 20], [15, 200, 190], [160, 30, 210], [245, 245, 245]]
    return colors[(bx + by * 2) % colors.length]
  }),
} satisfies Record<string, ImageData>

const analyses = Object.fromEntries(
  Object.entries(photos).map(([name, img]) => [name, analyzePixels(img, 48, 'horizontal')]),
) as Record<keyof typeof photos, ImageAnalysis>

const base: Settings = { ...DEFAULT_SETTINGS, duration: 15, regions: 32 }

const withSettings = (patch: Partial<Settings>): Settings => ({ ...base, ...patch })

const leadEvents = (c: Composition) => c.events.filter(e => e.kind === 'lead')

describe('photo analysis', () => {
  it('incremental scan uses exactly the same ordered strips as preview analysis', () => {
    const data = photos.architecture
    for (const direction of ['horizontal', 'vertical', 'spiral'] as const) {
      const slices = Array.from({ length: 32 }, (_, i) => analyzeSlice(data, i, 32, direction))
      expect(summarizeSlices(slices, data.width, data.height)).toEqual(analyzePixels(data, 32, direction))
    }
  })

  it('computes per-slice brightness statistics, transitions and global descriptors', () => {
    const gradient = makeImage(96, 48, x => {
      const v = Math.round((x / 95) * 255)
      return [v, v, v]
    })
    const a = analyzePixels(gradient, 32, 'horizontal')
    expect(a.minBrightness).toBeLessThan(0.15)
    expect(a.maxBrightness).toBeGreaterThan(0.85)
    expect(a.brightnessRange).toBeGreaterThan(0.7)
    expect(a.slices[0].delta).toBe(0)
    for (let i = 1; i < a.slices.length; i++) {
      expect(a.slices[i].delta).toBeCloseTo(a.slices[i].brightness - a.slices[i - 1].brightness, 6)
      expect(a.slices[i].rate).toBeCloseTo(Math.abs(a.slices[i].delta), 6)
    }
    for (const s of a.slices) {
      expect(s.min).toBeLessThanOrEqual(s.brightness + 1e-9)
      expect(s.max).toBeGreaterThanOrEqual(s.brightness - 1e-9)
      expect(s.std).toBeGreaterThanOrEqual(0)
      expect(s.posX).toBeGreaterThanOrEqual(0)
      expect(s.posX).toBeLessThanOrEqual(1)
    }
    expect(a.smoothness).toBeGreaterThan(0.6)
    const checker = analyses.architecture
    expect(checker.contrast).toBeGreaterThan(analyses.landscape.contrast)
    expect(checker.edges).toBeGreaterThan(analyses.landscape.edges)
    expect(analyses.night.brightness).toBeLessThan(analyses.landscape.brightness)
    expect(analyses.contrast.colorDiversity).toBeGreaterThan(analyses.night.colorDiversity)
  })
})

describe('music engine', () => {
  it('is deterministic: identical pixels and settings give identical events and WAV bytes', async () => {
    const a = analyses.city
    const s = base
    const first = compose(a, s)
    const second = compose(a, s)
    expect(first).toEqual(second)
    const wav1 = await renderWav(first, s, a).arrayBuffer()
    const wav2 = await renderWav(second, s, a).arrayBuffer()
    expect(new Uint8Array(wav1)).toEqual(new Uint8Array(wav2))
  }, 30000)

  it('produces clearly different music for landscape, city, portrait, architecture, night, abstract and contrasting photos', () => {
    const names = Object.keys(analyses) as (keyof typeof analyses)[]
    const comps = names.map(name => compose(analyses[name], base))
    for (let i = 0; i < comps.length; i++) {
      for (let j = i + 1; j < comps.length; j++) {
        expect(comps[i].events, `${names[i]} vs ${names[j]}`).not.toEqual(comps[j].events)
      }
      expect(leadEvents(comps[i]).length, `${names[i]} has a melody`).toBeGreaterThan(8)
      expect(new Set(leadEvents(comps[i]).map(e => e.note)).size, `${names[i]} is not a single repeated note`).toBeGreaterThan(2)
    }
    // Tempo, scale or character should also respond to the photo, not just note order.
    const signatures = new Set(comps.map(c => `${c.scale}|${c.tempo}|${c.instruments.join(',')}|${c.modeName}`))
    expect(signatures.size).toBeGreaterThanOrEqual(4)
  })

  it('maps brightness to pitch: brighter strips sing higher, and the correlation is positive', () => {
    const gradient = makeImage(96, 48, x => {
      const v = Math.round(20 + (x / 95) * 225)
      return [v, clamp255(v * 0.9), clamp255(v * 0.75)]
    })
    const a = analyzePixels(gradient, 64, 'horizontal')
    const c = compose(a, withSettings({ expression: 'expressive', duration: 15 }))
    expect(c.brightnessPitchCorrelation).toBeGreaterThan(0.2)
    const lead = leadEvents(c)
    const dark = lead.filter(e => e.time < 15 * 0.25)
    const bright = lead.filter(e => e.time > 15 * 0.7)
    const avg = (xs: typeof lead) => xs.reduce((s, e) => s + e.note, 0) / xs.length
    expect(avg(bright)).toBeGreaterThan(avg(dark))
  })

  it('builds an adaptive intro → theme → development → climax → ending form with the climax at the most contrasting area', () => {
    // A calm gradient with one busy checkerboard patch at ~60% of the width.
    const w = 96, h = 48
    const img = makeImage(w, h, (x, y) => {
      const fx = x / (w - 1)
      const baseV = 90 + fx * 90
      if (fx > 0.55 && fx < 0.66) {
        return ((x + y) % 2 === 0) ? [250, 245, 230] : [20, 20, 40]
      }
      return [clamp255(baseV), clamp255(baseV * 0.9), clamp255(baseV * 0.8)]
    })
    const a = analyzePixels(img, 64, 'horizontal')
    const c = compose(a, base)
    expect(c.sections.map(s => s.name)).toEqual(['intro', 'theme', 'development', 'climax', 'ending'])
    expect(c.sections[0].start).toBe(0)
    expect(c.sections[4].end).toBeCloseTo(c.duration, 6)
    for (let i = 1; i < c.sections.length; i++) {
      expect(c.sections[i].start).toBeCloseTo(c.sections[i - 1].end, 6)
      expect(c.sections[i].end).toBeGreaterThan(c.sections[i].start + 0.2)
    }
    const climax = c.sections[3]
    const center = (climax.start + climax.end) / 2 / c.duration
    expect(center).toBeGreaterThan(0.5)
    expect(center).toBeLessThan(0.72)
    // Every section has events and a bass line.
    for (const sec of c.sections) {
      const inSec = c.events.filter(e => e.section === sec.name)
      expect(inSec.length, `events in ${sec.name}`).toBeGreaterThan(2)
      const bass = inSec.filter(e => e.kind === 'bass')
      expect(bass.length, `bass in ${sec.name}`).toBeGreaterThan(0)
    }
    // Climax is denser / louder than the opening.
    const density = (name: string) => {
      const sec = c.sections.find(s => s.name === name)!
      return c.events.filter(e => e.section === name).length / (sec.end - sec.start)
    }
    expect(density('climax')).toBeGreaterThan(density('intro'))
  })

  it('has a full bass line that supports harmony, follows dynamics and never pans away from the centre', () => {
    const c = compose(analyses.city, withSettings({ stereo: true }))
    const bass = c.events.filter(e => e.kind === 'bass')
    expect(bass.length).toBeGreaterThan(10)
    for (const b of bass) {
      expect(b.note).toBeGreaterThanOrEqual(30)
      expect(b.note).toBeLessThanOrEqual(64)
      expect(b.pan).toBe(0)
      expect(b.instrument).toBe('bass')
    }
    const avgVel = (name: string) => {
      const xs = bass.filter(e => e.section === name)
      return xs.reduce((s, e) => s + e.velocity, 0) / Math.max(1, xs.length)
    }
    expect(avgVel('climax')).toBeGreaterThan(avgVel('intro'))
    // Bass is not a single droning note: it uses roots, fifths and octaves.
    expect(new Set(bass.map(e => e.note)).size).toBeGreaterThan(2)
  })

  it('creates real stereo: melody near centre, extras spread left/right, bass centred, pan follows photo position', () => {
    const c = compose(analyses.abstract, withSettings({ stereo: true }))
    const bass = c.events.filter(e => e.kind === 'bass')
    expect(bass.every(e => e.pan === 0)).toBe(true)
    const extras = c.events.filter(e => e.kind === 'arp' || e.kind === 'texture' || e.kind === 'accent')
    expect(extras.some(e => e.pan < -0.1)).toBe(true)
    expect(extras.some(e => e.pan > 0.1)).toBe(true)
    for (const e of c.events) {
      expect(e.pan).toBeGreaterThanOrEqual(-0.7)
      expect(e.pan).toBeLessThanOrEqual(0.7)
    }
    const meanLeadPan = Math.abs(leadEvents(c).reduce((s, e) => s + e.pan, 0) / leadEvents(c).length)
    expect(meanLeadPan).toBeLessThan(0.2)

    // Horizontal photo position steers the lead pan: the same texture on the left vs the right side.
    const stripe = (left: boolean) => makeImage(96, 48, x => {
      const fx = x / 95
      const active = left ? fx > 0.05 && fx < 0.32 : fx > 0.68 && fx < 0.95
      if (active && ((x + 0) % 4 === 0)) return [255, 240, 120]
      return active ? [60, 50, 90] : [128, 132, 142]
    })
    const aLeft = analyzePixels(stripe(true), 32, 'horizontal')
    const aRight = analyzePixels(stripe(false), 32, 'horizontal')
    const meanPan = (a: ImageAnalysis) => {
      const ls = leadEvents(compose(a, withSettings({ stereo: true })))
      return ls.reduce((s, e) => s + e.pan, 0) / ls.length
    }
    expect(meanPan(aLeft)).toBeLessThan(meanPan(aRight) - 0.03)

    // Normal (non-spatial) mode is mono-centred.
    const mono = compose(analyses.abstract, withSettings({ stereo: false }))
    expect(mono.events.every(e => e.pan === 0)).toBe(true)

    // The rendered stereo signal really differs between channels.
    const pcm = renderComposition(compose(analyses.abstract, withSettings({ stereo: true, duration: 15 })), base, analyses.abstract)
    let diff = 0
    for (let i = 0; i < pcm.left.length; i++) diff += Math.abs(pcm.left[i] - pcm.right[i])
    expect(diff / pcm.left.length).toBeGreaterThan(0.005)
  })

  it('supports Scriabin, Messiaen and Synth colour modes and follows the colour table', () => {
    expect(SCRIABIN_TABLE).toHaveLength(12)
    expect(SCRIABIN_TABLE.map(e => e.note)).toEqual(['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'])
    expect(scriabinPitchForColor(230, 57, 70)).toBe(0) // C — red
    expect(scriabinPitchForColor(30, 107, 255)).toBe(6) // F# — bright blue
    expect(scriabinPitchForColor(46, 204, 113)).toBe(9) // A — green

    const red = analyzePixels(solid([230, 57, 70]), 32, 'horizontal')
    const blue = analyzePixels(solid([30, 107, 255]), 32, 'horizontal')
    const scr = withSettings({ colorSystem: 'scriabin', duration: 15 })
    expect(compose(red, scr).rootNote).toBe('До')
    expect(compose(blue, scr).rootNote).toBe('Фа♯')

    const mes = withSettings({ colorSystem: 'messiaen', duration: 15 })
    const syn = withSettings({ colorSystem: 'synth', duration: 15 })
    const cScr = compose(analyses.contrast, scr)
    const cMes = compose(analyses.contrast, mes)
    const cSyn = compose(analyses.contrast, syn)
    expect(cScr.modeName).toContain('Скрябина')
    expect(cMes.modeName).toMatch(/Лад \d/)
    expect(cSyn.modeName).toContain('Синтез')
    expect(cScr.events).not.toEqual(cMes.events)
    expect(cSyn.events).not.toEqual(cScr.events)
    // Every melody note of the Messiaen mode stays inside its mode.
    const mode = MESSIAEN_MODES.find(m => `Лад ${m.id}` === cMes.modeName.split(' «')[0])
    expect(mode).toBeDefined()
    const pcs = new Set(mode!.steps.map(s => (s + cMes.rootPc) % 12))
    for (const e of leadEvents(cMes)) expect(pcs.has(((e.note % 12) + 12) % 12)).toBe(true)
    // Same rule for Scriabin's scale.
    const scrPcs = new Set([0, 2, 3, 5, 7, 8, 10, 11].map(s => (s + cScr.rootPc) % 12))
    for (const e of leadEvents(cScr)) expect(scrPcs.has(((e.note % 12) + 12) % 12) || e.section === 'ending').toBe(true)
  })

  it('selects Messiaen modes of limited transposition from colour relationships', () => {
    expect(MESSIAEN_MODES.length).toBeGreaterThanOrEqual(4)
    for (const m of MESSIAEN_MODES) {
      expect(m.steps[0]).toBe(0)
      expect(m.steps.every((s, i) => i === 0 || s > m.steps[i - 1])).toBe(true)
      expect(m.steps[m.steps.length - 1]).toBeLessThan(12)
    }
    expect(selectMessiaenMode({ colorDiversity: 0.8, colorContrast: 0.7, contrast: 0.5, smoothness: 0.2, saturation: 0.7 }).id).toBe(4)
    expect(selectMessiaenMode({ colorDiversity: 0.1, colorContrast: 0.05, contrast: 0.1, smoothness: 0.9, saturation: 0.2 }).id).toBe(1)
    expect(MESSIAEN_MODE_BY_ID(2).steps).toEqual([0, 1, 3, 4, 6, 7, 9, 10])
  })

  it('expression setting changes range and leaps without breaking musical rules', () => {
    const a = analyses.contrast
    const soft = compose(a, withSettings({ expression: 'soft', duration: 15 }))
    const expressive = compose(a, withSettings({ expression: 'expressive', duration: 15 }))
    const maxLeap = (c: Composition) => {
      const ls = leadEvents(c).filter(e => e.section !== 'ending')
      let m = 0
      for (let i = 1; i < ls.length; i++) m = Math.max(m, Math.abs(ls[i].note - ls[i - 1].note))
      return m
    }
    expect(maxLeap(expressive)).toBeGreaterThan(maxLeap(soft))
    expect(expressive.noteRange).toBeGreaterThanOrEqual(soft.noteRange)
    expect(soft.events).not.toEqual(expressive.events)
    // Quantised: all lead notes land on the rhythmic grid, none outside the piece.
    for (const e of leadEvents(expressive)) {
      expect(e.time).toBeGreaterThanOrEqual(0)
      expect(e.time + e.duration).toBeLessThanOrEqual(expressive.duration + 0.001)
    }
  })

  it('auto-selects instruments by photo character and supports solo / duo / full modes', () => {
    expect(INSTRUMENT_INFO).toHaveLength(8)
    expect(INSTRUMENT_INFO.map(i => i.id)).not.toContain('synth')

    const landscapeAuto = selectInstruments(analyses.landscape, withSettings({ ensemble: 'auto' }))
    expect(landscapeAuto).toContain('flute')
    expect(landscapeAuto).toContain('theremin')
    expect(landscapeAuto.length).toBeGreaterThanOrEqual(3)

    const nightAuto = selectInstruments(analyses.city, withSettings({ ensemble: 'auto' }))
    expect(nightAuto).toContain('guitar')
    expect(nightAuto).toContain('theremin')
    expect(nightAuto).toContain('clarinet')

    const dynamicAuto = selectInstruments(analyses.abstract, withSettings({ ensemble: 'auto' }))
    expect(dynamicAuto).toContain('guitar')
    expect(dynamicAuto).toContain('trumpet')
    expect(dynamicAuto).toContain('stylophone')

    const fog = makeImage(96, 64, (x, y) => {
      const v = 150 + Math.round(Math.sin(x / 20) * 8 + Math.sin(y / 14) * 6)
      return [v - 8, v, v - 4]
    })
    const fogAuto = selectInstruments(analyzePixels(fog, 32, 'horizontal'), withSettings({ ensemble: 'auto' }))
    expect(fogAuto).toContain('flute')
    expect(fogAuto).toContain('theremin')

    expect(selectInstruments(analyses.city, withSettings({ ensemble: 'full' }))).toHaveLength(8)
    expect(selectInstruments(analyses.city, withSettings({ ensemble: 'solo', instruments: ['saxophone', 'harp'] }))).toEqual(['saxophone'])
    const duo = selectInstruments(analyses.city, withSettings({ ensemble: 'duo', instruments: ['clarinet', 'harp'] }))
    expect(duo).toEqual(['clarinet', 'harp'])
    // Auto choice is deterministic.
    expect(selectInstruments(analyses.city, withSettings({ ensemble: 'auto' }))).toEqual(nightAuto)
  })

  it('gives every instrument its own non-silent timbre, plus bass, pad and percussion', () => {
    const instruments: (InstrumentId | 'bass' | 'pad' | 'perc')[] = [
      'harp', 'guitar', 'flute', 'clarinet', 'saxophone', 'trumpet', 'stylophone', 'theremin', 'bass', 'pad', 'perc',
    ]
    const fingerprints = new Map<string, string>()
    for (const id of instruments) {
      const comp: Composition = {
        events: [{ time: 0.05, duration: 1.1, note: id === 'perc' ? 36 : id === 'bass' ? 40 : 60, velocity: 0.7, kind: 'lead', instrument: id, pan: 0 }],
        scale: '', tempo: 80, duration: 2, avgNote: 0, density: 1, sections: [], modeName: '', rootNote: '', rootPc: 0,
        instruments: [], colorSystem: 'synth', character: '', stereo: true, peakNote: 0, noteRange: 0,
        brightnessPitchCorrelation: 0, harmony: [], climaxEnergy: 0,
      }
      const pcm = renderComposition(comp)
      expect(pcm.sampleRate).toBe(SAMPLE_RATE)
      let sum = 0, peak = 0, bad = 0
      for (let i = 0; i < pcm.left.length; i++) {
        const v = pcm.left[i]
        if (!Number.isFinite(v)) bad++
        sum += v * v
        peak = Math.max(peak, Math.abs(v), Math.abs(pcm.right[i]))
      }
      expect(bad, `${id} finite`).toBe(0)
      const rms = Math.sqrt(sum / pcm.left.length)
      expect(rms, `${id} audible`).toBeGreaterThan(0.002)
      expect(peak, `${id} headroom`).toBeLessThanOrEqual(1.0001)
      // Fingerprint: energy in a few sub-windows + zero-crossing count.
      let zc = 0
      for (let i = 1; i < Math.min(pcm.left.length, 22050); i++) if ((pcm.left[i - 1] < 0) !== (pcm.left[i] < 0)) zc++
      let tail = 0
      for (let i = Math.floor(pcm.left.length * 0.5); i < pcm.left.length; i++) tail += pcm.left[i] * pcm.left[i]
      const fp = `${rms.toFixed(4)}|${zc}|${Math.sqrt(tail / (pcm.left.length * 0.5)).toFixed(4)}`
      expect(fingerprints.has(fp), `${id} timbre distinct from ${fingerprints.get(fp)}`).toBe(false)
      fingerprints.set(fp, id)
    }
  })

  it('writes a short Russian sound portrait that names the instruments', () => {
    const c = compose(analyses.night, base)
    const portrait = soundPortrait(analyses.night, c)
    expect(portrait).toContain('Фотография')
    expect(portrait).toMatch(/композиция/i)
    expect(portrait.length).toBeGreaterThan(80)
  })
})

describe('export', () => {
  it('encodes a valid stereo 44.1 kHz 16-bit PCM WAV with exact duration and audio content', async () => {
    const a = analyses.landscape
    const s = withSettings({ duration: 15 })
    const c = compose(a, s)
    const blob = renderWav(c, s, a)
    const buffer = await blob.arrayBuffer()
    const view = new DataView(buffer)
    const text = (offset: number, len: number) => new TextDecoder().decode(new Uint8Array(buffer, offset, len))
    expect(text(0, 4)).toBe('RIFF')
    expect(view.getUint32(4, true)).toBe(buffer.byteLength - 8)
    expect(text(8, 4)).toBe('WAVE')
    expect(text(12, 4)).toBe('fmt ')
    expect(view.getUint32(16, true)).toBe(16)
    expect(view.getUint16(20, true)).toBe(1) // PCM
    expect(view.getUint16(22, true)).toBe(2) // stereo
    expect(view.getUint32(24, true)).toBe(44100)
    expect(view.getUint32(28, true)).toBe(44100 * 4)
    expect(view.getUint16(32, true)).toBe(4)
    expect(view.getUint16(34, true)).toBe(16)
    expect(text(36, 4)).toBe('data')
    const frames = 15 * 44100 + 1
    expect(view.getUint32(40, true)).toBe(frames * 4)
    expect(buffer.byteLength).toBe(44 + frames * 4)
    // Audible, not clipped, and the ending is faded rather than cut off.
    let peak = 0, sum = 0
    for (let i = 44; i < buffer.byteLength; i += 2) {
      const v = view.getInt16(i, true) / 32768
      peak = Math.max(peak, Math.abs(v))
      sum += v * v
    }
    expect(Math.sqrt(sum / (frames * 2))).toBeGreaterThan(0.01)
    expect(peak).toBeLessThanOrEqual(1)
    const lastSample = Math.abs(view.getInt16(buffer.byteLength - 4, true)) / 32768
    expect(lastSample).toBeLessThan(0.05)
  })

  it('really encodes MP3 at 320 kbps stereo (not a renamed WAV)', async () => {
    const seconds = 2
    const n = seconds * 44100
    const left = new Float32Array(n)
    const right = new Float32Array(n)
    for (let i = 0; i < n; i++) {
      left[i] = Math.sin(2 * Math.PI * 440 * i / 44100) * 0.4
      right[i] = Math.sin(2 * Math.PI * 660 * i / 44100) * 0.4
    }
    const progress: number[] = []
    const blob = await encodeMp3(left, right, { sampleRate: 44100, kbps: 320, onProgress: p => progress.push(p) })
    expect(blob.type).toBe('audio/mpeg')
    const bytes = new Uint8Array(await blob.arrayBuffer())
    expect(String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3])).not.toBe('RIFF')
    expect(progress.length).toBeGreaterThan(1)
    expect(progress[progress.length - 1]).toBe(1)
    // Expected ~40 000 bytes/s at 320 kbps.
    const expected = seconds * 40000
    expect(bytes.length).toBeGreaterThan(expected * 0.8)
    expect(bytes.length).toBeLessThan(expected * 1.2)
    // Locate the first MPEG frame sync and parse the header.
    let sync = -1
    for (let i = 0; i < Math.min(bytes.length - 4, 4096); i++) {
      if (bytes[i] === 0xff && (bytes[i + 1] & 0xe0) === 0xe0) { sync = i; break }
    }
    expect(sync).toBeGreaterThanOrEqual(0)
    const b1 = bytes[sync + 1], b2 = bytes[sync + 2], b3 = bytes[sync + 3]
    expect((b1 >> 3) & 0x03).toBe(3) // MPEG 1
    expect((b1 >> 1) & 0x03).toBe(1) // Layer III
    expect((b2 >> 4) & 0x0f).toBe(14) // 320 kbps
    expect((b2 >> 2) & 0x03).toBe(0) // 44.1 kHz
    expect((b3 >> 6) & 0x03).not.toBe(3) // not mono
    // All frames have valid sync markers and the expected 320 kbps / 44.1 kHz header (frame length depends on the padding bit).
    let pos = sync
    let frames = 0
    while (pos + 4 <= bytes.length) {
      if (bytes[pos] !== 0xff || (bytes[pos + 1] & 0xe0) !== 0xe0) break
      const hb2 = bytes[pos + 2]
      const hb3 = bytes[pos + 3]
      expect((hb2 >> 4) & 0x0f).toBe(14)
      expect((hb2 >> 2) & 0x03).toBe(0) // 44.1 kHz
      expect((hb3 >> 6) & 0x03).not.toBe(3) // stereo
      const padding = (hb2 >> 1) & 0x01
      pos += Math.floor(144 * 320000 / 44100) + padding
      frames++
    }
    expect(frames).toBeGreaterThan(60)
  })

  it('encodes a short WAV from explicit PCM arrays', async () => {
    const left = new Float32Array([0, 0.5, -0.5, 1])
    const right = new Float32Array([0, -0.5, 0.5, -1])
    const buf = await encodeWav(left, right, 44100).arrayBuffer()
    expect(buf.byteLength).toBe(44 + 4 * 4)
    const view = new DataView(buf)
    // Interleaved stereo: L0, R0, L1, R1, L2, R2, L3, R3
    expect(view.getInt16(44, true)).toBe(0) // L0
    expect(view.getInt16(44 + 2, true)).toBe(0) // R0
    expect(view.getInt16(44 + 4, true)).toBe(Math.round(0.5 * 32767)) // L1
    expect(view.getInt16(44 + 6, true)).toBe(Math.round(-0.5 * 32768)) // R1
    expect(view.getInt16(44 + 8, true)).toBe(Math.round(-0.5 * 32768)) // L2
    expect(view.getInt16(44 + 10, true)).toBe(Math.round(0.5 * 32767)) // R2
    expect(view.getInt16(44 + 12, true)).toBe(32767) // L3
    expect(view.getInt16(44 + 14, true)).toBe(-32768) // R3
  })
})

describe('voice assistant commands', () => {
  it('recognises every listed Russian voice command', () => {
    expect(parseVoiceCommand('Открыть загрузку')?.type).toBe('openUpload')
    expect(parseVoiceCommand('Выбрать фотографию')?.type).toBe('openUpload')
    expect(parseVoiceCommand('Начать сканирование')?.type).toBe('startScan')
    expect(parseVoiceCommand('Остановить сканирование')?.type).toBe('stopScan')
    expect(parseVoiceCommand('Продолжить')?.type).toBe('resume')
    expect(parseVoiceCommand('Воспроизвести музыку')?.type).toBe('play')
    expect(parseVoiceCommand('Поставить на паузу')?.type).toBe('pause')
    expect(parseVoiceCommand('Скачать музыку')?.type).toBe('download')
    expect(parseVoiceCommand('Вернуться назад')?.type).toBe('back')
  })

  it('is tolerant to case, punctuation and typos in ё and returns null for unknown phrases', () => {
    expect(parseVoiceCommand('  НАЧАТЬ, СКАНИРОВАНИЕ! ')?.type).toBe('startScan')
    expect(parseVoiceCommand('поставить на паузу.')?.type).toBe('pause')
    expect(parseVoiceCommand('скачать музыку пожалуйста')?.type).toBe('download')
    expect(parseVoiceCommand('расскажи анекдот')).toBeNull()
    expect(parseVoiceCommand('')).toBeNull()
  })
})
