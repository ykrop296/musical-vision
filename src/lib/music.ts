import type { ImageAnalysis } from './image'
import type { Direction } from './image'

export type Settings = { direction: Direction; style: 'calm' | 'ambient' | 'electronic' | 'classical' | 'experimental'; instrument: 'piano' | 'synth' | 'bells' | 'electronic'; duration: 15 | 30 | 45 | 60; regions: 32 | 64 | 128 }
export type MusicEvent = { time: number; duration: number; note: number; velocity: number; kind: 'lead' | 'pad' | 'bass' | 'beat' }
export type Composition = { events: MusicEvent[]; scale: string; tempo: number; duration: number; avgNote: number; density: number }
const names = ['До', 'До♯', 'Ре', 'Ми♭', 'Ми', 'Фа', 'Фа♯', 'Соль', 'Ля♭', 'Ля', 'Си♭', 'Си']
const major = [0, 2, 4, 5, 7, 9, 11]
const minor = [0, 2, 3, 5, 7, 8, 10]
const pentatonic = [0, 2, 4, 7, 9]
const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v))

/** Every decision depends only on sampled pixels and settings; no random input or wall clock. */
export function compose(a: ImageAnalysis, s: Settings): Composition {
  const root = Math.floor(a.hue * 12) % 12
  const mode = s.style === 'experimental' ? pentatonic : a.warmth > 0.55 || s.style === 'classical' ? major : minor
  const scale = `${names[root]} ${mode === major ? 'мажор' : mode === minor ? 'минор' : 'пентатоника'}`
  const tempo = Math.round(clamp(({ calm: 74, ambient: 66, electronic: 112, classical: 92, experimental: 104 })[s.style] + a.edges * 25 + a.contrast * 12, 60, 148))
  const beat = 60 / tempo
  const step = beat / 4 // sixteenth-note grid
  const events: MusicEvent[] = []
  let previous = -1
  let sumNotes = 0, leadCount = 0
  for (let i = 0; i < a.slices.length; i++) {
    const slice = a.slices[i]
    const time = Math.round((i / a.slices.length * (s.duration - 0.5)) / step) * step
    const degree = Math.floor((slice.hue * 0.45 + slice.brightness * 0.4 + (i % 7) / 7 * 0.15) * mode.length * 1.7) % mode.length
    const octave = clamp(Math.floor(slice.brightness * 2.6), 0, 2)
    const note = 48 + root + mode[degree] + octave * 12
    const delta = previous < 0 ? 1 : Math.abs(slice.brightness - previous)
    previous = slice.brightness
    const activity = slice.edge * 0.65 + delta * 1.5 + slice.contrast * 0.25
    const duration = clamp((activity > 0.5 ? 0.5 : activity > 0.25 ? 1 : 2) * beat, step, s.duration - time)
    if (duration <= 0) continue
    // Dense photos produce more notes; open areas leave room for sustained harmonies.
    if (i % (activity > 0.35 ? 1 : 2) === 0) {
      events.push({ time, duration, note, velocity: clamp(0.24 + slice.saturation * 0.24 + slice.contrast * 0.34, 0.2, 0.8), kind: 'lead' })
      sumNotes += note; leadCount++
    }
  }
  const bars = Math.ceil(s.duration / (beat * 4))
  for (let bar = 0; bar < bars; bar++) {
    const time = bar * beat * 4
    if (time >= s.duration) break
    const slice = a.slices[Math.min(a.slices.length - 1, Math.floor(bar / bars * a.slices.length))]
    const index = Math.floor((slice.hue + slice.brightness) * mode.length) % mode.length
    const chord = 48 + root + mode[index]
    const d = Math.min(beat * 3.8, s.duration - time)
    for (const offset of [0, mode[(index + 2) % mode.length] - mode[index] + (index + 2 >= mode.length ? 12 : 0), mode[(index + 4) % mode.length] - mode[index] + (index + 4 >= mode.length ? 12 : 0)]) {
      events.push({ time, duration: d, note: chord + offset, velocity: 0.12 + slice.saturation * 0.1, kind: 'pad' })
    }
    events.push({ time, duration: Math.min(beat * 2, s.duration - time), note: chord - 12, velocity: 0.3, kind: 'bass' })
    for (let j = 0; j < 4; j++) {
      const t = time + j * beat
      if (t < s.duration && (j % 2 === 0 || slice.edge > 0.25)) events.push({ time: t, duration: Math.min(0.14, s.duration - t), note: j % 2 ? 42 : 36, velocity: 0.1 + slice.contrast * 0.17, kind: 'beat' })
    }
  }
  events.sort((x, y) => x.time - y.time || x.note - y.note)
  return { events, scale, tempo, duration: s.duration, avgNote: leadCount ? sumNotes / leadCount : 0, density: leadCount / s.duration }
}

function oscillator(phase: number, instrument: Settings['instrument'], kind: MusicEvent['kind'], warmth: number) {
  const sine = Math.sin(phase)
  if (kind === 'beat') return sine + 0.23 * Math.sin(phase * 2.03)
  if (kind === 'bass') return 0.8 * sine + 0.16 * Math.sin(phase * 2)
  if (kind === 'pad') return 0.75 * sine + 0.16 * Math.sin(phase * 2.005) + 0.08 * Math.sin(phase * 3)
  switch (instrument) {
    case 'piano': return 0.68 * sine + 0.22 * Math.sin(phase * 2) + 0.10 * Math.sin(phase * 3)
    case 'bells': return 0.65 * sine + 0.23 * Math.sin(phase * 2.01) + 0.12 * Math.sin(phase * 3.95)
    case 'electronic': return 0.63 * sine + 0.23 * Math.sin(phase * 2) + 0.14 * Math.sin(phase * 4)
    case 'synth': return (0.8 - warmth * 0.12) * sine + (0.12 + warmth * 0.12) * Math.sin(phase * 2) + 0.08 * Math.sin(phase * 3)
  }
}

/** Render the same event list to 16-bit mono PCM WAV, independently of the audio output device. */
export function renderWav(c: Composition, s: Settings, a: ImageAnalysis): Blob {
  const rate = 22050, length = Math.ceil(c.duration * rate)
  const samples = new Float32Array(length)
  for (const e of c.events) {
    const begin = Math.max(0, Math.floor(e.time * rate))
    const end = Math.min(length, Math.ceil((e.time + e.duration) * rate))
    const freq = e.kind === 'beat' ? (e.note === 36 ? 80 : 180) : 440 * 2 ** ((e.note - 69) / 12)
    const attack = e.kind === 'pad' ? 0.16 : e.kind === 'beat' ? 0.004 : 0.012
    const release = e.kind === 'pad' ? 0.22 : e.kind === 'beat' ? 0.09 : 0.12
    for (let i = begin; i < end; i++) {
      const t = (i - begin) / rate
      const remaining = (end - i) / rate
      const envelope = Math.min(1, t / attack, remaining / release) * (e.kind === 'lead' ? Math.exp(-t * (s.instrument === 'bells' ? 1.7 : s.instrument === 'piano' ? 1 : 0.3)) : 1)
      const phase = 2 * Math.PI * (e.kind === 'beat' ? freq * t * Math.exp(-t * 19) : freq * t)
      samples[i] += oscillator(phase, s.instrument, e.kind, a.warmth) * envelope * e.velocity * (e.kind === 'pad' ? 0.12 : e.kind === 'beat' ? 0.2 : 0.28)
    }
  }
  const out = new ArrayBuffer(44 + length * 2), view = new DataView(out)
  const text = (at: number, value: string) => { for (let j = 0; j < value.length; j++) view.setUint8(at + j, value.charCodeAt(j)) }
  text(0, 'RIFF'); view.setUint32(4, 36 + length * 2, true); text(8, 'WAVE'); text(12, 'fmt ')
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true)
  view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true)
  text(36, 'data'); view.setUint32(40, length * 2, true)
  for (let i = 0; i < length; i++) view.setInt16(44 + i * 2, Math.round(clamp(samples[i], -1, 1) * 32767), true)
  return new Blob([out], { type: 'audio/wav' })
}
