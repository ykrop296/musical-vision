import type { ImageAnalysis, Slice } from './image'
import {
  NOTE_NAMES_RU,
  SCRIABIN_TABLE,
  MESSIAEN_MODE_BY_ID,
  colorDistance,
  scaleName,
  scriabinPitchForColor,
  selectMessiaenMode,
  type MessiaenMode,
} from './colorMusic'
import {
  INSTRUMENT_INFO,
  type ColorSystem,
  type Composition,
  type InstrumentId,
  type MusicEvent,
  type Section,
  type SectionName,
  type Settings,
} from './types'
import { encodeWav, renderComposition } from './instruments'

export * from './types'

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v))
const clamp01 = (v: number) => clamp(v, 0, 1)

const MAJOR = [0, 2, 4, 5, 7, 9, 11]
const MINOR = [0, 2, 3, 5, 7, 8, 10]
const PENTATONIC = [0, 2, 4, 7, 9]

const isInstrument = (id: string): id is InstrumentId => INSTRUMENT_INFO.some(i => i.id === id)

/** Pick the ensemble: user's choice, or a deterministic auto-selection driven by the photo's real features. */
export function selectInstruments(a: ImageAnalysis, s: Settings): InstrumentId[] {
  if (s.ensemble === 'full') return ['harp', 'guitar', 'flute', 'clarinet', 'saxophone', 'theremin', 'stylophone', 'trumpet']
  const chosen = s.instruments.filter(isInstrument)
  if (s.ensemble === 'solo') return [chosen[0] ?? 'harp']
  if (s.ensemble === 'duo') {
    const first = chosen[0] ?? 'harp'
    const second = chosen[1] ?? (first === 'theremin' ? 'harp' : 'theremin')
    return [first, second]
  }
  const night = a.brightness < 0.36
  const foggy = a.contrast < 0.3 && a.saturation < 0.42
  const dynamic = (a.saturation > 0.48 || a.contrast > 0.4) && (a.edges > 0.16 || a.brightnessRange > 0.4)
  const bright = a.brightness > 0.58
  const warm = a.warmth > 0.56
  const cool = a.warmth < 0.46
  const calm = a.edges < 0.2 && a.contrast < 0.4
  const scores: Record<InstrumentId, number> = {
    guitar: (night ? 0.9 : 0) + (a.edges > 0.2 ? 0.55 : 0) + (warm ? 0.35 : 0) + (a.contrast > 0.35 ? 0.3 : 0) + 0.15,
    harp: (calm ? 0.6 : 0.2) + (a.smoothness > 0.4 ? 0.5 : 0) + (warm ? 0.3 : 0.15) + (a.brightness > 0.4 ? 0.25 : 0) + 0.1,
    flute: (foggy ? 0.8 : 0.15) + (bright ? 0.55 : 0.1) + (cool ? 0.4 : 0) + (calm ? 0.5 : 0) + (a.edges < 0.16 ? 0.45 : 0) + (a.saturation < 0.4 ? 0.3 : 0) + 0.1,
    clarinet: (night ? 0.65 : 0.1) + (a.saturation < 0.45 ? 0.45 : 0) + (a.contrast > 0.3 ? 0.3 : 0) + (cool ? 0.3 : 0) + 0.1,
    trumpet: (dynamic ? 0.85 : 0) + (bright ? 0.5 : 0) + (a.contrast > 0.42 ? 0.5 : 0) + (a.saturation > 0.55 ? 0.35 : 0) + 0.05,
    saxophone: (warm ? 0.8 : 0.1) + (a.saturation > 0.45 ? 0.45 : 0) + (a.edges < 0.3 ? 0.25 : 0) + (a.brightness > 0.4 && a.brightness < 0.75 ? 0.25 : 0) + 0.1,
    stylophone: (dynamic ? 0.7 : 0.05) + (a.edges > 0.24 ? 0.55 : 0) + (a.colorDiversity > 0.5 ? 0.4 : 0) + (a.saturation > 0.5 ? 0.4 : 0) + 0.05,
    theremin: (foggy ? 0.85 : 0.1) + (night ? 0.6 : 0) + (cool ? 0.45 : 0) + (a.smoothness > 0.35 ? 0.35 : 0) + (a.brightness < 0.55 ? 0.2 : 0) + 0.15,
  }
  const ordered = (Object.keys(scores) as InstrumentId[]).sort((x, y) => scores[y] - scores[x] || x.localeCompare(y))
  const count = clamp(Math.round(3 + a.colorDiversity * 1.4 + (dynamic ? 1 : 0)), 3, 5)
  return ordered.slice(0, count)
}

/** Describe the photo's brightness and colour dynamics in a short Russian phrase. */
export function soundPortrait(a: ImageAnalysis, c: Composition): string {
  const light = a.brightness > 0.6 ? 'светлая' : a.brightness < 0.36 ? 'тёмная' : 'умеренно освещённая'
  const palette = a.saturation < 0.18 ? 'приглушённая' : a.warmth > 0.55 ? 'тёплая' : 'холодная'
  const transitions = a.smoothness > 0.55 ? 'плавные переходы яркости' : 'заметные перепады яркости'
  const contrast = a.contrast > 0.34 ? 'несколько контрастных участков' : 'мягкая динамика'
  const names = c.instruments.map(id => INSTRUMENT_INFO.find(i => i.id === id)!.name.toLowerCase())
  const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} и ${names[names.length - 1]}` : names[0]
  return `Фотография ${light}, с ${palette} палитрой. Обнаружены ${transitions} и ${contrast}. Создаётся ${c.character} композиция с инструментами: ${list}.`
}

type MelodyContext = {
  slices: Slice[]
  rootPc: number
  steps: number[]
  colorSystem: ColorSystem
  expression: Settings['expression']
  instrument: InstrumentId
  stereo: boolean
  chordPcs: Set<number>[]
  barRootPcs: number[]
  barLen: number
  allowed: number[]
  grid: number
  beat: number
  sections: Section[]
  peakFrac: number
  rangeSemitones: number
  maxLeap: number
  style: Settings['style']
}

type LeadDraft = { time: number; duration: number; note: number; velocity: number; pan: number; accent: number; section: SectionName; glideFrom?: number }

function composeLead(ctx: MelodyContext): LeadDraft[] {
  const { slices, rootPc, colorSystem, expression, instrument, stereo, chordPcs, barRootPcs, barLen, allowed, grid, beat, sections, peakFrac, rangeSemitones, maxLeap, style } = ctx
  const N = slices.length
  const specs: { name: SectionName; start: number; end: number; f0: number; f1: number }[] = [
    { name: 'intro', start: sections[0].start, end: sections[0].end, f0: 0.02, f1: 0.12 },
    { name: 'theme', start: sections[1].start, end: sections[1].end, f0: 0.04, f1: 0.42 },
    { name: 'development', start: sections[2].start, end: sections[2].end, f0: 0.3, f1: 0.82 },
    { name: 'climax', start: sections[3].start, end: sections[3].end, f0: Math.max(0, peakFrac - 0.16), f1: Math.min(1, peakFrac + 0.16) },
    { name: 'ending', start: sections[4].start, end: sections[4].end, f0: 0.86, f1: 1 },
  ]
  const drafts: LeadDraft[] = []
  const allowedPcs = new Set(allowed.map(p => ((p % 12) + 12) % 12))
  // Colour tints the melody gently; harmony, brightness and voice-leading stay in charge.
  const wColor = colorSystem === 'scriabin' ? 1.1 : colorSystem === 'synth' ? 0.65 : 0.25
  const wBright = expression === 'expressive' ? 1.3 : expression === 'soft' ? 0.85 : 1
  const stepWeight = expression === 'expressive' ? 0.13 : expression === 'soft' ? 0.38 : 0.24
  const exprVel = expression === 'expressive' ? 1.15 : expression === 'soft' ? 0.85 : 1
  const sectionBoost: Record<SectionName, number> = { intro: -0.12, theme: 0, development: 0.06, climax: 0.16, ending: -0.1 }
  const sectionShift: Record<SectionName, number> = { intro: -3, theme: 0, development: 1.5, climax: 4, ending: -2.5 }
  const lo = 52
  const hi = lo + rangeSemitones
  // The opening of the theme becomes a recurring motif: relative pitch offsets from the tonic.
  const motif: number[] = []
  let prevLead = -1
  let prevPrev = -1

  for (const spec of specs) {
    const i0 = Math.floor(spec.f0 * N)
    const i1 = Math.min(N, Math.max(i0 + 1, Math.ceil(spec.f1 * N)))
    const count = i1 - i0
    let lastTime = -Infinity
    let noteIndex = 0
    for (let i = i0; i < i1; i++) {
      const slice = slices[i]
      const span = spec.end - spec.start
      const rawTime = spec.start + ((i - i0) / count) * span
      let time = Math.round(rawTime / grid) * grid
      if (time <= lastTime + grid * 0.45) time = lastTime + grid
      if (time < spec.start - 1e-6) time = Math.ceil(spec.start / grid) * grid
      if (time >= spec.end - grid * 0.35 || time >= sections[4].end - 0.12) continue
      const activity = clamp01(slice.edge * 0.6 + Math.min(1, Math.abs(slice.delta) * 10) * 0.55 + slice.contrast * 0.25 + (slice.max - slice.min) * 0.25)
      if (spec.name === 'intro') {
        if (i % 2 === 1 || rawTime < spec.start + span * 0.35) continue
      } else if (spec.name === 'theme') {
        if (i % 2 === 1 && activity < 0.26) continue
      } else if (spec.name === 'development') {
        if (activity < 0.14 && i % 3 === 0) continue
      } else if (spec.name === 'ending') {
        if (i % 2 === 1 && rawTime < spec.end - span * 0.35) continue
      }
      if (style === 'calm' && activity < 0.2 && i % 2 === 1) continue

      const frac = count > 1 ? (i - i0) / (count - 1) : 0
      const wave = Math.sin((frac * 2.2 + slice.hue * 2) * Math.PI) * 1.7
      const target = clamp(lo + clamp01(slice.brightness) * rangeSemitones + sectionShift[spec.name] + wave, lo, hi)
      const scriabinPc = scriabinPitchForColor(slice.r, slice.g, slice.b)
      const colorPc = allowedPcs.has(scriabinPc) ? scriabinPc : -1
      const bar = Math.min(chordPcs.length - 1, Math.max(0, Math.floor(time / barLen)))
      const chord = chordPcs[bar]
      const barRoot = barRootPcs[bar]

      // Recognisable motif: repeat the theme's opening contour in later phrases, transposed to the tonic.
      let desired: number | undefined
      if (motif.length && (spec.name === 'development' || spec.name === 'climax' || (spec.name === 'theme' && noteIndex >= 4))) {
        const k = noteIndex % motif.length
        if (noteIndex < 8 || spec.name === 'development' || spec.name === 'climax') {
          const raw = 60 + rootPc + motif[k]
          desired = raw + 12 * Math.round((target - raw) / 12)
        }
      }

      const pool = prevLead >= 0 ? allowed.filter(p => Math.abs(p - prevLead) <= maxLeap) : allowed
      const candidates = pool.length ? pool : allowed
      let note = candidates[0]
      let bestCost = Infinity
      for (const p of candidates) {
        const pc = ((p % 12) + 12) % 12
        let cost = Math.abs(p - target) * wBright
        if (prevLead >= 0) cost += Math.abs(p - prevLead) * stepWeight
        if (prevLead >= 0 && p === prevLead) cost += 0.55
        if (prevLead >= 0 && p === prevLead && p === prevPrev) cost += 0.95
        if (chord.has(pc)) cost -= 1.25
        if (pc === barRoot) cost -= 0.35
        if (wColor > 0 && pc === colorPc) cost -= wColor
        if (desired !== undefined) cost += Math.min(7, Math.abs(p - desired)) * 0.42
        if (p > hi + 2) cost += (p - hi - 2) * 0.8
        if (p < lo - 2) cost += (lo - 2 - p) * 0.8
        if (cost < bestCost - 1e-9) { bestCost = cost; note = p }
      }
      if (prevLead >= 0 && Math.abs(note - prevLead) > maxLeap) {
        const direction = Math.sign(note - prevLead)
        const capped = prevLead + direction * maxLeap
        note = allowed.reduce((best, p) => Math.abs(p - capped) < Math.abs(best - capped) ? p : best, allowed[0])
      }
      if (spec.name === 'theme' && motif.length < 4) motif.push(note - (60 + rootPc))
      const accent = clamp01(Math.abs(slice.delta) * 8 + Math.max(0, slice.edge - 0.25))
      const beats = activity > 0.58 ? 0.5 : activity > 0.36 ? 1 : activity > 0.2 ? 1.5 : 2
      let duration = Math.max(grid, Math.round(beats * beat / grid) * grid)
      if (instrument === 'theremin') duration *= 1.25
      if (instrument === 'harp' || instrument === 'guitar' || instrument === 'stylophone') duration *= 0.85
      if (accent > 0.55) duration *= 0.8
      duration = Math.min(duration, spec.end - time)
      if (duration < grid * 0.5) continue
      const velocity = clamp((0.34 + slice.saturation * 0.16 + (slice.brightness - 0.5) * 0.1 + accent * 0.22 + sectionBoost[spec.name]) * exprVel, 0.18, 0.95)
      const spread = instrument === 'theremin' ? 0.45 : 0.32
      const pan = stereo ? clamp((slice.posX - 0.5) * 2 * spread, -0.5, 0.5) : 0
      drafts.push({ time, duration, note, velocity, pan, accent, section: spec.name, glideFrom: instrument === 'theremin' && prevLead >= 0 ? prevLead : undefined })
      prevPrev = prevLead
      prevLead = note
      lastTime = time
      noteIndex++
    }
  }
  // Resolve the final tonic so the piece feels finished.
  const ending = sections[4]
  const endingStart = ending.start + (ending.end - ending.start) * 0.45
  const lastTime = drafts.reduce((acc, d) => Math.max(acc, d.time), endingStart - grid * 2)
  let finalTime = Math.max(endingStart, lastTime + grid * 2)
  finalTime = Math.ceil(finalTime / grid) * grid
  const finalNote = fitRange(60 + rootPc, lo, hi)
  if (finalTime < ending.end - 0.35) {
    const duration = ending.end - finalTime - 0.06
    drafts.push({ time: finalTime, duration, note: finalNote, velocity: 0.46 * exprVel, pan: stereo ? 0 : 0, accent: 0, section: 'ending', glideFrom: instrument === 'theremin' && prevLead >= 0 ? prevLead : undefined })
  }
  return drafts
}

function fitRange(note: number, lo: number, hi: number): number {
  let n = note
  while (n < lo) n += 12
  while (n > hi) n -= 12
  return n
}

function chordQuality(offsets: number[]): string {
  const i2 = (((offsets[1] - offsets[0]) % 12) + 12) % 12
  const i3 = (((offsets[2] - offsets[0]) % 12) + 12) % 12
  if (i2 === 4 && i3 === 7) return 'мажор'
  if (i2 === 3 && i3 === 7) return 'минор'
  if (i2 === 4 && i3 === 8) return 'увеличенный'
  if (i2 === 3 && i3 === 6) return 'уменьшенный'
  if (i2 === 5 && i3 === 10) return 'sus4'
  if (i2 === 4 && i3 === 10) return 'доминантсептаккорд'
  if (i2 === 3 && i3 === 10) return 'минорный септаккорд'
  return 'лад'
}

/** Every decision depends only on sampled pixels and settings; no random input or wall clock. */
export function compose(a: ImageAnalysis, s: Settings): Composition {
  const N = a.slices.length
  const D = s.duration
  const instruments = selectInstruments(a, s)
  const leadInstrument = instruments[0]

  const styleTempo = ({ calm: 70, ambient: 68, electronic: 98, classical: 84, experimental: 94 } as const)[s.style]
  const tempo = Math.round(clamp(styleTempo + a.edges * 14 + a.contrast * 8 + (a.brightness - 0.5) * 6, 56, 124))
  const beat = 60 / tempo
  const barLen = beat * 4
  const grid = beat / (s.style === 'electronic' || s.style === 'experimental' || s.expression === 'expressive' ? 4 : 2)

  const top = a.palette[0] ?? { r: 128, g: 128, b: 128, hue: a.hue }
  let rootPc: number
  let steps: number[]
  let scaleKind: 'major' | 'minor' | 'pentatonic' | 'messiaen'
  let mode: MessiaenMode | null = null
  if (s.colorSystem === 'messiaen') {
    rootPc = Math.floor((((a.hue % 1) + 1) % 1) * 12) % 12
    mode = selectMessiaenMode(a)
    steps = mode.steps
    scaleKind = 'messiaen'
  } else if (s.colorSystem === 'scriabin') {
    rootPc = scriabinPitchForColor(top.r, top.g, top.b)
    scaleKind = s.style === 'experimental' ? 'pentatonic' : a.warmth > 0.55 || s.style === 'classical' ? 'major' : 'minor'
    steps = scaleKind === 'pentatonic' ? PENTATONIC : scaleKind === 'major' ? MAJOR : MINOR
  } else {
    rootPc = scriabinPitchForColor(top.r, top.g, top.b)
    mode = selectMessiaenMode(a)
    steps = mode.steps
    scaleKind = 'messiaen'
  }
  const scalePcs = new Set(steps.map(st => (rootPc + st) % 12))
  const allowed: number[] = []
  for (let m = 40; m <= 94; m++) if (scalePcs.has(((m % 12) + 12) % 12)) allowed.push(m)

  const degreePitch = (degree: number): number => {
    const len = steps.length
    const oct = Math.floor(degree / len)
    const idx = ((degree % len) + len) % len
    return steps[idx] + 12 * oct
  }
  const nearestDegree = (targetOffset: number): number => {
    const t = ((targetOffset % 12) + 12) % 12
    let best = 0, bestD = 99
    for (let d = 0; d < steps.length; d++) {
      const circ = Math.min(Math.abs(steps[d] - t), 12 - Math.abs(steps[d] - t))
      if (circ < bestD - 1e-9) { bestD = circ; best = d }
    }
    return best
  }

  // Energy profile and adaptive structure.
  const rawEnergy = a.slices.map(sl => clamp01(0.35 * sl.contrast + 0.25 * sl.saturation + 0.2 * sl.edge + 0.45 * Math.min(1, sl.rate * 8) + 0.2 * (sl.max - sl.min)))
  const energy = rawEnergy.map((_, i) => {
    let sum = 0, n = 0
    for (let k = Math.max(0, i - 2); k <= Math.min(N - 1, i + 2); k++) { sum += rawEnergy[k]; n++ }
    return sum / n
  })
  let peakIndex = 0
  for (let i = 1; i < N; i++) if (energy[i] > energy[peakIndex] + 1e-9) peakIndex = i
  const peakFrac = clamp((peakIndex + 0.5) / N, 0.42, 0.78)
  const introLen = D * clamp(0.08 + 0.04 * (1 - a.edges), 0.08, 0.12)
  const endingLen = D * clamp(0.11 + 0.03 * a.contrast, 0.11, 0.15)
  const available = D - introLen - endingLen
  const climaxLen = available * clamp(0.2 + 0.1 * a.contrast + (s.expression === 'expressive' ? 0.06 : 0), 0.2, 0.34)
  const climaxStart = clamp(peakFrac * D - climaxLen / 2, introLen + available * 0.28, D - endingLen - climaxLen)
  const before = climaxStart - introLen
  const themeLen = before * (0.5 + 0.06 * (1 - a.edges))
  const sections: Section[] = [
    { name: 'intro', start: 0, end: introLen },
    { name: 'theme', start: introLen, end: introLen + themeLen },
    { name: 'development', start: introLen + themeLen, end: climaxStart },
    { name: 'climax', start: climaxStart, end: climaxStart + climaxLen },
    { name: 'ending', start: climaxStart + climaxLen, end: D },
  ]
  const sectionAt = (t: number): SectionName => (sections.find(sec => t >= sec.start - 1e-9 && t < sec.end) ?? sections[4]).name

  // Harmony: one chord per bar, driven by colour relationships.
  const bars = Math.max(1, Math.ceil(D / barLen))
  const barDegrees: number[] = []
  const barChords: number[][] = []
  const barChordPcs: Set<number>[] = []
  const barRootPcs: number[] = []
  let prevDegree = 0
  let prevColor: [number, number, number] | null = null
  for (let b = 0; b < bars; b++) {
    const centerT = Math.min(D - 0.001, (b + 0.5) * barLen)
    const sl = a.slices[Math.min(N - 1, Math.max(0, Math.floor(centerT / D * N)))]
    const target = s.colorSystem === 'scriabin'
      ? nearestDegree(scriabinPitchForColor(sl.r, sl.g, sl.b) - rootPc)
      : Math.floor((((sl.hue % 1) + 1) % 1) * steps.length) % steps.length
    const dist = prevColor ? colorDistance([sl.r, sl.g, sl.b], prevColor) : 999
    let degree = target
    if (b > 0) {
      const gradual = a.smoothness > 0.45 || dist < 38
      if (gradual) {
        const len = steps.length
        let diff = (target - prevDegree + len) % len
        if (diff > len / 2) diff -= len
        degree = (((prevDegree + Math.sign(diff) * Math.min(1, Math.abs(diff))) % len) + len) % len
      } else if (dist < 70 && b % 2 === 1) {
        degree = prevDegree
      }
    }
    barDegrees.push(degree)
    const count = s.colorSystem === 'scriabin' ? 3 : 4
    const offsets = Array.from({ length: count }, (_, k) => degreePitch(degree + k * 2))
    barChords.push(offsets)
    barChordPcs.push(new Set(offsets.map(o => (((rootPc + o) % 12) + 12) % 12)))
    barRootPcs.push((((rootPc + offsets[0]) % 12) + 12) % 12)
    prevDegree = degree
    prevColor = [sl.r, sl.g, sl.b]
  }
  const chordBase = 48 + rootPc

  // Lead melody.
  const leadDrafts = composeLead({
    slices: a.slices, rootPc, steps, colorSystem: s.colorSystem, expression: s.expression, instrument: leadInstrument, stereo: s.stereo,
    chordPcs: barChordPcs, barRootPcs, barLen, allowed, grid, beat, sections, peakFrac,
    rangeSemitones: s.expression === 'expressive' ? 36 : s.expression === 'soft' ? 22 : 28,
    maxLeap: s.expression === 'expressive' ? 14 : s.expression === 'soft' ? 5 : 9,
    style: s.style,
  })
  const events: MusicEvent[] = []
  const pitchPairs: { brightness: number; note: number }[] = []
  const sectionSlice = (t: number) => a.slices[Math.min(N - 1, Math.max(0, Math.floor(clamp01(t / D) * N)))]
  for (const d of leadDrafts) {
    events.push({ time: d.time, duration: d.duration, note: d.note, velocity: d.velocity, kind: 'lead', instrument: leadInstrument, pan: d.pan, glideFrom: d.glideFrom, section: d.section, accent: d.accent })
  }

  // Secondary roles.
  const extras = instruments.slice(1)
  const arpInsts = extras.filter(i => i === 'harp' || i === 'guitar')
  const textureInsts = extras.filter(i => i === 'theremin' || i === 'flute' || i === 'clarinet' || i === 'saxophone')
  const accentInsts = extras.filter(i => i === 'trumpet' || i === 'stylophone')
  const usePerc = s.style === 'electronic' || s.style === 'experimental' || (a.edges > 0.3 && a.contrast > 0.35)
  const lastTextureNote = new Map<InstrumentId, number>()
  const eighth = beat / 2

  // Bass line on the eighth-note pulse grid, so every section (including a short climax between bar lines) is covered.
  {
    const sectionEnd = (name: SectionName) => sections.find(sec => sec.name === name)!.end
    const bassAt = (t: number, duration: number, note: number, velocity: number, evSec: SectionName) => {
      if (t >= D - 0.05) return
      const maxDur = evSec === 'ending' ? D - t - 0.04 : Math.min(D - t, sectionEnd(evSec) - t + 1e-6)
      if (maxDur <= 0.02) return
      events.push({ time: t, duration: Math.min(duration, maxDur), note, velocity, kind: 'bass', instrument: 'bass', pan: 0, section: evSec })
    }
    const pulseCount = Math.ceil(D / eighth)
    for (let k = 0; k < pulseCount; k++) {
      const t = k * eighth
      if (t >= D - 0.02) break
      const evSec = sectionAt(t)
      const bar = Math.min(bars - 1, Math.max(0, Math.floor(t / barLen)))
      const offsets = barChords[bar]
      const root = 36 + (((rootPc + offsets[0]) % 12) + 12) % 12
      const fifth = root + 7
      const octave = root + 12
      const passing = root + (steps[2] ?? 3)
      const boost = evSec === 'climax' ? 0.1 : evSec === 'development' ? 0.04 : 0
      const vel = clamp(0.36 + a.contrast * 0.15 + boost, 0.3, 0.8)
      const slot = k % 8
      if (evSec === 'intro') {
        if (slot === 0) bassAt(t, barLen * 0.92, root, vel * 0.78, evSec)
      } else if (evSec === 'theme') {
        if (slot === 0) bassAt(t, beat * 1.6, root, vel * 0.9, evSec)
        else if (slot === 4) bassAt(t, beat * 1.5, fifth, vel * 0.82, evSec)
        else if (slot === 7 && a.edges > 0.22) bassAt(t, eighth * 0.45, octave, vel * 0.7, evSec)
      } else if (evSec === 'development') {
        if (slot === 0) bassAt(t, beat * 1.1, root, vel, evSec)
        else if (slot === 3) bassAt(t, beat * 0.9, fifth, vel * 0.88, evSec)
        else if (slot === 5) bassAt(t, beat * 0.9, octave, vel * 0.85, evSec)
        else if (slot === 7) bassAt(t, eighth * 0.45, passing, vel * 0.75, evSec)
      } else if (evSec === 'climax') {
        const pattern = [root, root, fifth, root, octave, fifth, root, fifth]
        const accent = slot === 0 ? 1 : slot === 4 ? 0.9 : 0.78
        bassAt(t, eighth * 0.9, pattern[slot], vel * accent, evSec)
      } else if (slot === 0 || t - sections[4].start < eighth) {
        bassAt(t, Math.min(barLen * 0.9, D - t - 0.04), root, vel * 0.85, evSec)
      }
    }
  }

  for (let b = 0; b < bars; b++) {
    const barStart = b * barLen
    if (barStart >= D - 0.02) break
    const barEnd = Math.min(D, barStart + barLen)
    const offsets = barChords[b]
    const slice = sectionSlice((barStart + barEnd) / 2)
    const sec = sectionAt(barStart + 0.001)
    const boost = sec === 'climax' ? 0.1 : sec === 'development' ? 0.04 : 0

    // Pad layer.
    const padOffsets = offsets.slice(0, s.colorSystem === 'scriabin' ? 3 : 4)
    padOffsets.forEach((o, k) => {
      const note = fitRange(chordBase + o, 55, 88)
      events.push({
        time: barStart,
        duration: Math.min(barLen * 1.02, D - barStart),
        note,
        velocity: clamp(0.24 + a.contrast * 0.08 + (sec === 'climax' ? 0.06 : 0) - k * 0.015, 0.16, 0.42),
        kind: 'pad', instrument: 'pad', pan: 0, section: sec,
      })
    })

    // Arpeggios (harp / electric guitar).
    for (const inst of arpInsts) {
      if (sec === 'intro') continue
      if (sec === 'ending' && barStart > sections[4].start + (sections[4].end - sections[4].start) * 0.5) continue
      const slots = Math.floor((barEnd - barStart) / eighth)
      const patterns: Record<string, number[]> = inst === 'harp'
        ? { theme: [0, 1, 2, 1, 2, 3, 2, 1], development: [0, 1, 2, 3, 2, 1, 2, 3], climax: [0, 1, 2, 3, 3, 2, 1, 2], ending: [0, 1, 2, 3, 2, 1, 0, 0] }
        : { theme: [0, 2, 1, 2, 0, 2, 1, 2], development: [0, 1, 2, 1, 3, 1, 2, 1], climax: [0, 1, 2, 3, 2, 3, 1, 2], ending: [0, 2, 1, 2, 0, 0, 0, 0] }
      const pattern = patterns[sec]
      for (let k = 0; k < Math.min(slots, pattern.length); k++) {
        if (sec === 'theme' && inst === 'guitar' && k % 2 === 1 && a.edges < 0.22) continue
        if (sec === 'ending' && k > 4) break
        const t = barStart + k * eighth
        const idx = pattern[k] % offsets.length
        const note = fitRange(chordBase + 12 + offsets[idx], 57, 88)
        const pan = s.stereo ? clamp((k % 2 === 0 ? -1 : 1) * 0.28 + (slice.posX - 0.5) * 0.25, -0.55, 0.55) : 0
        const vel = clamp(0.24 + slice.saturation * 0.1 + boost + (k === 0 ? 0.05 : 0), 0.18, 0.6)
        events.push({
          time: t, duration: Math.min((inst === 'harp' ? beat * 0.92 : beat * 0.62), D - t), note, velocity: vel, kind: 'arp', instrument: inst, pan, section: sec,
        })
      }
    }

    // Sustained textures and counter lines (theremin, flute, clarinet, saxophone).
    textureInsts.forEach((inst, ti) => {
      const wide = inst === 'theremin' ? 0.58 : inst === 'flute' ? 0.42 : inst === 'clarinet' ? 0.38 : 0.26
      const panSign = (b + ti) % 2 === 0 ? 1 : -1
      const pan = s.stereo ? clamp(panSign * wide + (slice.posX - 0.5) * 0.15, -0.7, 0.7) : 0
      const play = (time: number, duration: number, noteIdx: number, velocity: number, legato = false) => {
        if (time >= D - 0.08) return
        const note = fitRange(chordBase + 12 + offsets[noteIdx % offsets.length], 55, 86)
        const prev = lastTextureNote.get(inst)
        events.push({
          time, duration: Math.min(duration, D - time), note, velocity, kind: 'texture', instrument: inst, pan,
          glideFrom: inst === 'theremin' && legato && prev !== undefined ? prev : undefined, section: sec,
        })
        lastTextureNote.set(inst, note)
      }
      if (sec === 'intro') {
        play(barStart, Math.min(barLen * 0.96, sections[0].end - barStart), ti + 1, 0.2, true)
      } else if (sec === 'theme') {
        if (b % 2 === 0) play(barStart, barLen * 0.88, ti + 1, 0.18, true)
      } else if (sec === 'development') {
        play(barStart, beat * 2.3, ti + 1, 0.23, true)
        if (b % 2 === 1) play(barStart + beat * 2.5, beat * 1.3, ti + 2, 0.21, true)
      } else if (sec === 'climax') {
        play(barStart, beat * 1.85, ti + 1, 0.3, true)
        play(barStart + beat * 2, beat * 1.85, ti + 2, 0.28, true)
      } else {
        if (barStart < sections[4].start + (sections[4].end - sections[4].start) * 0.45) {
          play(barStart, Math.min(barLen * 0.95, D - barStart - 0.05), ti + 1, 0.21, true)
        }
      }
    })

    // Accents (trumpet / stylophone).
    for (const inst of accentInsts) {
      const pan = s.stereo ? (b % 2 === 0 ? 0.34 : -0.34) : 0
      if (sec === 'development' || sec === 'climax') {
        if (inst === 'trumpet') {
          if (sec === 'climax') {
            const note = fitRange(chordBase + 12 + offsets[2 % offsets.length], 60, 86)
            const t = barStart
            events.push({ time: t, duration: Math.min(beat * 1.8, D - t), note, velocity: 0.5, kind: 'accent', instrument: inst, pan, section: sec })
            if (b % 2 === 1 && t + beat * 2.5 < barEnd) {
              const answer = fitRange(chordBase + 12 + offsets[1 % offsets.length], 60, 86)
              events.push({ time: t + beat * 2.5, duration: Math.min(beat * 1.1, D - t - beat * 2.5), note: answer, velocity: 0.4, kind: 'accent', instrument: inst, pan, section: sec })
            }
          } else if (b % 2 === 1 && barStart + beat * 2 < barEnd) {
            const note = fitRange(chordBase + 12 + offsets[2 % offsets.length], 60, 86)
            events.push({ time: barStart + beat * 2, duration: Math.min(beat * 1.1, D - barStart - beat * 2), note, velocity: 0.36, kind: 'accent', instrument: inst, pan, section: sec })
          }
        } else {
          const motifTimes = sec === 'climax' ? [0, 1, 2, 2.5, 3.5] : [1, 3]
          for (const mt of motifTimes) {
            const t = barStart + mt * beat
            if (t >= barEnd - 0.03 || t >= D - 0.05) continue
            const idx = (Math.round(mt * 2) + b) % offsets.length
            const note = fitRange(chordBase + 24 + offsets[idx], 72, 92)
            const vel = clamp(0.34 + slice.saturation * 0.14 + boost, 0.26, 0.62)
            events.push({ time: t, duration: Math.min(beat * 0.42, D - t), note, velocity: vel, kind: 'accent', instrument: inst, pan, section: sec })
          }
        }
      }
    }

    // Subtle percussion for rhythmic photos or electronic styles.
    if (usePerc && (sec === 'development' || sec === 'climax')) {
      const kick = (t: number, vel: number) => { if (t < D - 0.05) events.push({ time: t, duration: 0.2, note: 36, velocity: vel, kind: 'beat', instrument: 'perc', pan: 0, section: sec }) }
      const hat = (t: number, vel: number) => { if (t < D - 0.05) events.push({ time: t, duration: 0.06, note: 42, velocity: vel, kind: 'beat', instrument: 'perc', pan: s.stereo ? (Math.round(t / eighth) % 2 ? 0.18 : -0.18) : 0, section: sec }) }
      kick(barStart, 0.28 + boost)
      if (barEnd - barStart > beat * 2.2) kick(barStart + beat * 2, 0.24 + boost)
      if (sec === 'climax' && (s.style === 'electronic' || s.style === 'experimental' || a.edges > 0.3)) {
        for (let k = 0; k < 8; k++) if (k % 2 === 1) hat(barStart + k * eighth, 0.14 + slice.edge * 0.08)
      }
    }
  }

  // Collect pitch/brightness pairs for the correlation metric using the lead timeline.
  for (const e of events) {
    if (e.kind !== 'lead') continue
    const sl = sectionSlice(e.time)
    pitchPairs.push({ brightness: sl.brightness, note: e.note })
  }
  events.sort((x, y) => x.time - y.time || x.note - y.note || (x.instrument < y.instrument ? -1 : 1))
  const clean = events.filter(e => e.time >= 0 && e.time < D - 0.01 && e.duration > 0.01).map(e => ({
    ...e, time: Math.round(e.time * 1000) / 1000, duration: Math.round(Math.max(0.02, Math.min(e.duration, D - e.time)) * 1000) / 1000,
  }))

  const leadEvents = clean.filter(e => e.kind === 'lead')
  const sumNotes = leadEvents.reduce((acc, e) => acc + e.note, 0)
  const notes = leadEvents.map(e => e.note)
  const peakNote = notes.length ? Math.max(...notes) : 0
  const minNote = notes.length ? Math.min(...notes) : 0
  let correlation = 0
  if (pitchPairs.length > 2) {
    const meanB = pitchPairs.reduce((acc, p) => acc + p.brightness, 0) / pitchPairs.length
    const meanN = pitchPairs.reduce((acc, p) => acc + p.note, 0) / pitchPairs.length
    let cov = 0, varB = 0, varN = 0
    for (const p of pitchPairs) {
      cov += (p.brightness - meanB) * (p.note - meanN)
      varB += (p.brightness - meanB) ** 2
      varN += (p.note - meanN) ** 2
    }
    correlation = varB > 0 && varN > 0 ? cov / Math.sqrt(varB * varN) : 0
  }
  const modeInfo = mode ?? MESSIAEN_MODE_BY_ID(1)
  const baseCharacter = s.colorSystem === 'scriabin'
    ? (scaleKind === 'major' ? 'светлый, тёплый' : scaleKind === 'pentatonic' ? 'сказочный, воздушный' : 'меланхоличный, ностальгический')
    : modeInfo.character
  const charParts: string[] = []
  if (a.brightness < 0.36) charParts.push('сумеречный')
  else if (a.brightness > 0.62) charParts.push('светлый')
  if (a.warmth > 0.56) charParts.push('тёплый')
  else if (a.warmth < 0.46) charParts.push('прохладный')
  if (a.contrast < 0.3) charParts.push('воздушный')
  else if (a.contrast > 0.42) charParts.push('драматичный')
  if (a.edges > 0.24) charParts.push('подвижный')
  else charParts.push('плавный')
  const character = [...new Set([...charParts, ...baseCharacter.split(', ')])].slice(0, 4).join(', ')

  const scale = scaleKind === 'messiaen'
    ? `${NOTE_NAMES_RU[rootPc]}, лад ${modeInfo.id} «${modeInfo.subtitle}»`
    : scaleName(rootPc, steps, scaleKind)
  const modeName = s.colorSystem === 'scriabin'
    ? `Цветовая гамма Скрябина · ${scaleKind === 'major' ? 'мажор' : scaleKind === 'minor' ? 'минор' : 'пентатоника'}`
    : s.colorSystem === 'messiaen'
      ? `Лад ${modeInfo.id} «${modeInfo.subtitle}»`
      : `Синтез: лад ${modeInfo.id} «${modeInfo.subtitle}» + Скрябин`

  const climaxSlice = sectionSlice((sections[3].start + sections[3].end) / 2)
  const climaxEnergy = energy[Math.min(N - 1, Math.max(0, Math.floor((sections[3].start + sections[3].end) / 2 / D * N)))] ?? rawEnergy[0]
  void climaxSlice

  return {
    events: clean,
    scale,
    tempo,
    duration: D,
    avgNote: leadEvents.length ? sumNotes / leadEvents.length : 0,
    density: leadEvents.length / D,
    sections,
    modeName,
    rootNote: NOTE_NAMES_RU[rootPc],
    rootPc,
    instruments,
    colorSystem: s.colorSystem,
    character,
    stereo: s.stereo,
    peakNote,
    noteRange: peakNote - minNote,
    brightnessPitchCorrelation: correlation,
    harmony: barChords.map(offsets => `${NOTE_NAMES_RU[((rootPc + offsets[0]) % 12 + 12) % 12]} · ${chordQuality(offsets)}`),
    climaxEnergy,
  }
}

/** Render the event list to a stereo 16-bit 44.1 kHz PCM WAV. */
export function renderWav(c: Composition, s: Settings, a: ImageAnalysis): Blob {
  const pcm = renderComposition(c, s, a)
  return encodeWav(pcm.left, pcm.right, pcm.sampleRate)
}

export type { ColorSystem }
export { SCRIABIN_TABLE }
