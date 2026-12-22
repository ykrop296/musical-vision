import type { Composition, InstrumentId, MusicEvent, Settings } from './types'
import type { ImageAnalysis } from './image'

export const SAMPLE_RATE = 44100

export type RenderedAudio = {
  left: Float32Array
  right: Float32Array
  sampleRate: number
}

const TWO_PI = Math.PI * 2
const midiToFreq = (note: number) => 440 * 2 ** ((note - 69) / 12)
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))

/** Deterministic PRNG so the same photo and settings always render identical audio. */
function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function adsr(buf: Float32Array, sr: number, attack: number, release: number, decay = 0, sustain = 1) {
  const n = buf.length
  const aN = Math.max(1, Math.floor(attack * sr))
  const rN = Math.max(1, Math.floor(release * sr))
  const dN = Math.max(1, Math.floor(decay * sr))
  for (let i = 0; i < n; i++) {
    let env = 1
    if (i < aN) env = i / aN
    else if (decay > 0 && i < aN + dN) env = 1 - (1 - sustain) * ((i - aN) / dN)
    else if (decay > 0) env = sustain
    const left = n - i
    if (left < rN) env *= left / rN
    buf[i] *= env
  }
}

function normalize(buf: Float32Array, target = 0.85) {
  let peak = 0
  for (let i = 0; i < buf.length; i++) {
    const v = Math.abs(buf[i])
    if (v > peak) peak = v
  }
  if (peak > 1e-5) {
    const g = target / peak
    for (let i = 0; i < buf.length; i++) buf[i] *= g
  }
  return buf
}

/** Karplus–Strong plucked string with fractional delay tuning and a soft lowpass loop. */
function pluck(freq: number, duration: number, sr: number, bright: number, loss: number, seed: number, maxSeconds: number): Float32Array {
  const n = Math.min(Math.ceil(duration * sr), Math.floor(maxSeconds * sr))
  const out = new Float32Array(n)
  const period = sr / freq
  const N = Math.max(2, Math.floor(period))
  const frac = period - N
  const ring = new Float32Array(N + 2)
  const rnd = mulberry32(seed)
  let prev = 0
  for (let i = 0; i < N + 2; i++) {
    const w = rnd() * 2 - 1
    prev += bright * (w - prev)
    ring[i] = prev
  }
  let mean = 0
  for (let i = 0; i < N + 2; i++) mean += ring[i]
  mean /= N + 2
  for (let i = 0; i < N + 2; i++) ring[i] -= mean
  let idx = 0
  let last = 0
  for (let i = 0; i < n; i++) {
    const i0 = idx % N
    const i1 = (idx + 1) % N
    const cur = ring[i0] * (1 - frac) + ring[i1] * frac
    out[i] = cur
    ring[i0] = (cur + last) * 0.5 * loss
    last = cur
    idx++
  }
  return normalize(out, 0.82)
}

function synthHarp(freq: number, duration: number, sr: number, seed: number): Float32Array {
  const buf = pluck(freq, duration, sr, 0.62, 0.9972, seed, 5)
  // Gentle electronic shimmer an octave above — the "electric" side of the harp.
  const n = buf.length
  for (let i = 0; i < n; i++) {
    const t = i / sr
    const shimmer = Math.sin(TWO_PI * freq * 2 * t) * 0.07 * Math.min(1, t / 0.04) * Math.exp(-t * 2.4)
    buf[i] += shimmer
  }
  return normalize(buf, 0.82)
}

function synthGuitar(freq: number, duration: number, sr: number, seed: number): Float32Array {
  const buf = pluck(freq, duration, sr, 0.5, 0.9948, seed, 4)
  adsr(buf, sr, 0.004, 0.05)
  return buf
}

function synthFlute(freq: number, duration: number, sr: number, seed: number): Float32Array {
  const n = Math.ceil(duration * sr)
  const out = new Float32Array(n)
  const rnd = mulberry32(seed)
  let phase = 0
  let noise = 0
  for (let i = 0; i < n; i++) {
    const t = i / sr
    const vib = 1 + 0.0035 * Math.sin(TWO_PI * 5.1 * t) * Math.min(1, t / 0.35)
    phase += (TWO_PI * freq * vib) / sr
    noise += 0.22 * (rnd() * 2 - 1 - noise)
    const s = Math.sin(phase) + 0.2 * Math.sin(2 * phase) + 0.07 * Math.sin(3 * phase) + 0.025 * Math.sin(4 * phase)
    out[i] = s * 0.8 + noise * 0.16 * (0.7 + 0.3 * Math.sin(phase))
  }
  adsr(out, sr, 0.09, 0.16, 0.2, 0.9)
  return normalize(out, 0.72)
}

function synthClarinet(freq: number, duration: number, sr: number, seed: number): Float32Array {
  const n = Math.ceil(duration * sr)
  const out = new Float32Array(n)
  const rnd = mulberry32(seed)
  let phase = 0
  let noise = 0
  for (let i = 0; i < n; i++) {
    const t = i / sr
    const vib = 1 + 0.0028 * Math.sin(TWO_PI * 4.6 * t) * Math.min(1, t / 0.4)
    phase += (TWO_PI * freq * vib) / sr
    noise += 0.1 * (rnd() * 2 - 1 - noise)
    const s =
      Math.sin(phase) + 0.44 * Math.sin(3 * phase) + 0.22 * Math.sin(5 * phase) +
      0.1 * Math.sin(7 * phase) + 0.14 * Math.sin(2 * phase) + 0.06 * Math.sin(4 * phase)
    out[i] = s * 0.62 + noise * 0.05
  }
  adsr(out, sr, 0.06, 0.14, 0.18, 0.9)
  return normalize(out, 0.74)
}

function synthTrumpet(freq: number, duration: number, sr: number): Float32Array {
  const n = Math.ceil(duration * sr)
  const out = new Float32Array(n)
  const amps = [1, 0.82, 0.66, 0.5, 0.38, 0.28, 0.2, 0.14, 0.1]
  let phase = 0
  for (let i = 0; i < n; i++) {
    const t = i / sr
    const vibDepth = 0.0055 * Math.min(1, Math.max(0, (t - 0.2) / 0.3))
    const vib = 1 + vibDepth * Math.sin(TWO_PI * 5.3 * t)
    phase += (TWO_PI * freq * vib) / sr
    let s = 0
    for (let k = 0; k < amps.length; k++) {
      const hf = (k + 1) * freq
      const formant = 0.65 + 0.7 * Math.exp(-(((hf - 1100) / 800) ** 2))
      s += amps[k] * formant * Math.sin((k + 1) * phase)
    }
    out[i] = Math.tanh(s * 0.55)
  }
  adsr(out, sr, 0.035, 0.11, 0.12, 0.88)
  return normalize(out, 0.76)
}

function synthSaxophone(freq: number, duration: number, sr: number, seed: number): Float32Array {
  const n = Math.ceil(duration * sr)
  const out = new Float32Array(n)
  const rnd = mulberry32(seed)
  const amps = [1, 0.72, 0.52, 0.34, 0.22, 0.14, 0.09]
  let phase = 0
  let noise = 0
  for (let i = 0; i < n; i++) {
    const t = i / sr
    const vib = 1 + 0.0045 * Math.sin(TWO_PI * 4.9 * t) * Math.min(1, t / 0.45)
    phase += (TWO_PI * freq * vib) / sr
    noise += 0.16 * (rnd() * 2 - 1 - noise)
    let s = 0
    for (let k = 0; k < amps.length; k++) s += amps[k] * Math.sin((k + 1) * phase)
    out[i] = Math.tanh((s * 0.5 + noise * 0.08) * 1.1)
  }
  adsr(out, sr, 0.07, 0.14, 0.2, 0.88)
  return normalize(out, 0.74)
}

function synthStylophone(freq: number, duration: number, sr: number): Float32Array {
  const dur = Math.min(duration, 0.75)
  const n = Math.ceil(dur * sr)
  const out = new Float32Array(n)
  let phase = 0
  let lp = 0
  for (let i = 0; i < n; i++) {
    const t = i / sr
    const wobble = 1 + 0.004 * Math.sin(TWO_PI * 6 * t)
    phase += (TWO_PI * freq * wobble) / sr
    const saw = 2 * ((phase / TWO_PI) % 1) - 1
    const s = saw * 0.72 + 0.3 * Math.sin(phase * 2) + 0.16 * Math.sin(phase * 3)
    lp += 0.38 * (s - lp)
    out[i] = lp * Math.exp(-t * 4.5)
  }
  adsr(out, sr, 0.003, 0.03)
  return normalize(out, 0.6)
}

function synthTheremin(ev: MusicEvent, sr: number): Float32Array {
  const target = midiToFreq(ev.note)
  const from = ev.glideFrom !== undefined ? midiToFreq(ev.glideFrom) : target
  const n = Math.ceil(ev.duration * sr)
  const out = new Float32Array(n)
  let phase = 0
  const glideTime = 0.16
  for (let i = 0; i < n; i++) {
    const t = i / sr
    const k = Math.min(1, t / glideTime)
    const smooth = k * k * (3 - 2 * k)
    const base = from + (target - from) * smooth
    const vib = 1 + 0.0065 * Math.sin(TWO_PI * 5.6 * t) * Math.min(1, t / 0.5)
    phase += (TWO_PI * base * vib) / sr
    out[i] = Math.sin(phase) + 0.12 * Math.sin(2 * phase) + 0.04 * Math.sin(3 * phase)
  }
  adsr(out, sr, 0.14, 0.24, 0.25, 0.92)
  return normalize(out, 0.68)
}

function synthBass(freq: number, duration: number, sr: number): Float32Array {
  const n = Math.ceil(duration * sr)
  const out = new Float32Array(n)
  let phase = 0
  for (let i = 0; i < n; i++) {
    phase += (TWO_PI * freq) / sr
    const s = Math.sin(phase) + 0.32 * Math.sin(2 * phase) + 0.1 * Math.sin(3 * phase)
    out[i] = Math.tanh(s * 0.85)
  }
  adsr(out, sr, 0.012, 0.09, 0.22, 0.68)
  return normalize(out, 0.9)
}

function synthPad(freq: number, duration: number, sr: number, detuneCents: number): Float32Array {
  const n = Math.ceil(duration * sr)
  const out = new Float32Array(n)
  const f = freq * 2 ** (detuneCents / 1200)
  const phases = [0, 0, 0]
  const ratios = [1, 1.004, 0.996]
  for (let i = 0; i < n; i++) {
    let s = 0
    for (let v = 0; v < 3; v++) {
      phases[v] += (TWO_PI * f * ratios[v]) / sr
      s += Math.sin(phases[v]) + 0.32 * Math.sin(2 * phases[v]) + 0.14 * Math.sin(3 * phases[v]) + 0.05 * Math.sin(4 * phases[v])
    }
    out[i] = s / 3
  }
  adsr(out, sr, Math.min(0.5, duration * 0.3), Math.min(0.75, duration * 0.4), 0.3, 0.9)
  return normalize(out, 0.5)
}

function synthKick(sr: number): Float32Array {
  const n = Math.floor(0.22 * sr)
  const out = new Float32Array(n)
  let phase = 0
  for (let i = 0; i < n; i++) {
    const t = i / sr
    const f = 48 + 78 * Math.exp(-t * 32)
    phase += (TWO_PI * f) / sr
    out[i] = Math.sin(phase) * Math.exp(-t * 13) * Math.min(1, t / 0.002)
  }
  return normalize(out, 0.85)
}

function synthHat(sr: number, seed: number): Float32Array {
  const n = Math.floor(0.07 * sr)
  const out = new Float32Array(n)
  const rnd = mulberry32(seed)
  let prev = 0
  for (let i = 0; i < n; i++) {
    const t = i / sr
    const w = rnd() * 2 - 1
    out[i] = (w - prev) * 0.5 * Math.exp(-t * 52)
    prev = w
  }
  return normalize(out, 0.6)
}

const GAINS: Record<string, number> = {
  harp: 0.62, guitar: 0.6, flute: 0.52, clarinet: 0.5, saxophone: 0.5, trumpet: 0.46,
  stylophone: 0.36, theremin: 0.46, bass: 0.7, pad: 0.34, perc: 0.5,
}

const SEND: Record<string, number> = {
  harp: 0.44, guitar: 0.32, flute: 0.4, clarinet: 0.4, saxophone: 0.38, trumpet: 0.36,
  stylophone: 0.3, theremin: 0.52, bass: 0.03, pad: 0.46, perc: 0.12,
}

function synthEvent(ev: MusicEvent, sr: number, seed: number): Float32Array | null {
  const f = midiToFreq(ev.note)
  const dur = Math.max(0.03, ev.duration)
  switch (ev.instrument) {
    case 'harp': return synthHarp(f, dur, sr, seed)
    case 'guitar': return synthGuitar(f, dur, sr, seed)
    case 'flute': return synthFlute(f, dur, sr, seed)
    case 'clarinet': return synthClarinet(f, dur, sr, seed)
    case 'trumpet': return synthTrumpet(f, dur, sr)
    case 'saxophone': return synthSaxophone(f, dur, sr, seed)
    case 'stylophone': return synthStylophone(f, dur, sr)
    case 'theremin': return synthTheremin(ev, sr)
    case 'bass': return synthBass(f, dur, sr)
    case 'perc':
      if (ev.note <= 36) return synthKick(sr)
      return synthHat(sr, seed)
    default:
      return null
  }
}

/** Simple stereo reverb: parallel damped combs followed by allpass diffusion. */
function reverbChannel(input: Float32Array, combs: number[], allpasses: number[], out: Float32Array) {
  const n = input.length
  const feedback = 0.83
  const damp = 0.28
  const combBufs = combs.map(d => new Float32Array(d))
  const combIdx = new Int32Array(combs.length)
  const combFilt = new Float32Array(combs.length)
  const acc = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const x = input[i]
    let sum = 0
    for (let c = 0; c < combs.length; c++) {
      const buf = combBufs[c]
      const idx = combIdx[c]
      const y = buf[idx]
      sum += y
      combFilt[c] = y * (1 - damp) + combFilt[c] * damp
      buf[idx] = x + combFilt[c] * feedback
      combIdx[c] = idx + 1 >= buf.length ? 0 : idx + 1
    }
    acc[i] = sum * 0.25
  }
  for (let a = 0; a < allpasses.length; a++) {
    const d = allpasses[a]
    const buf = new Float32Array(d)
    let idx = 0
    const g = 0.5
    for (let i = 0; i < n; i++) {
      const x = acc[i]
      const y = buf[idx]
      const v = x + y * g
      buf[idx] = v
      acc[i] = y - v * g
      idx = idx + 1 >= d ? 0 : idx + 1
    }
  }
  for (let i = 0; i < n; i++) out[i] += acc[i] * 0.9
}

/** Render all events to stereo float PCM at 44.1 kHz. Deterministic for identical input. */
export function renderComposition(c: Composition, _s?: Settings, _a?: ImageAnalysis): RenderedAudio {
  const sr = SAMPLE_RATE
  const total = Math.ceil(c.duration * sr) + 1
  const dryL = new Float32Array(total)
  const dryR = new Float32Array(total)
  const wetL = new Float32Array(total)
  const wetR = new Float32Array(total)
  const padL = new Float32Array(total)
  const padR = new Float32Array(total)

  let seed = 101
  for (const ev of c.events) {
    const start = Math.floor(ev.time * sr)
    if (start >= total) continue
    const pan = clamp(ev.pan, -1, 1)
    const angle = ((pan + 1) * Math.PI) / 4
    const gl = Math.cos(angle)
    const gr = Math.sin(angle)
    seed = (seed * 1103515245 + 12345) >>> 0

    if (ev.instrument === 'pad') {
      const f = midiToFreq(ev.note)
      const l = synthPad(f, ev.duration, sr, -4)
      const r = synthPad(f, ev.duration, sr, 4)
      const amp = GAINS.pad * ev.velocity
      const send = SEND.pad
      const limit = Math.min(l.length, total - start)
      for (let i = 0; i < limit; i++) {
        const lv = l[i] * amp
        const rv = r[i] * amp
        dryL[start + i] += lv * gl
        dryR[start + i] += rv * gr
        wetL[start + i] += lv * gl * send
        wetR[start + i] += rv * gr * send
      }
      continue
    }

    const buf = synthEvent(ev, sr, seed)
    if (!buf || !buf.length) continue
    const key = ev.instrument
    const amp = (GAINS[key] ?? 0.45) * ev.velocity
    const send = SEND[key] ?? 0.3
    const limit = Math.min(buf.length, total - start)
    for (let i = 0; i < limit; i++) {
      const v = buf[i] * amp
      dryL[start + i] += v * gl
      dryR[start + i] += v * gr
      wetL[start + i] += v * gl * send
      wetR[start + i] += v * gr * send
    }
    // Soft stereo echo for plucked and airy instruments.
    if (key === 'guitar' || key === 'harp' || key === 'theremin' || key === 'stylophone') {
      const echoStart = start + Math.floor(0.27 * sr)
      if (echoStart < total) {
        const echoAmp = amp * 0.22
        const echoLimit = Math.min(buf.length, total - echoStart)
        for (let i = 0; i < echoLimit; i++) {
          const v = buf[i] * echoAmp
          wetL[echoStart + i] += v * gr
          wetR[echoStart + i] += v * gl
        }
      }
    }
  }

  const revL = new Float32Array(total)
  const revR = new Float32Array(total)
  reverbChannel(wetL, [1116, 1188, 1277, 1356], [556, 441], revL)
  reverbChannel(wetR, [1139, 1211, 1300, 1379], [579, 464], revR)

  const left = new Float32Array(total)
  const right = new Float32Array(total)
  let peak = 0
  for (let i = 0; i < total; i++) {
    const l = dryL[i] + wetL[i] + revL[i] + padL[i]
    const r = dryR[i] + wetR[i] + revR[i] + padR[i]
    left[i] = l
    right[i] = r
    const al = Math.abs(l), ar = Math.abs(r)
    if (al > peak) peak = al
    if (ar > peak) peak = ar
  }
  const needsSoftClip = peak > 1.05
  if (needsSoftClip) {
    for (let i = 0; i < total; i++) {
      left[i] = Math.tanh(left[i])
      right[i] = Math.tanh(right[i])
    }
    peak = 0
    for (let i = 0; i < total; i++) {
      peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]))
    }
  }
  const master = peak > 1e-5 ? 0.9 / peak : 1
  const fadeIn = Math.floor(0.015 * sr)
  const fadeOut = Math.floor(0.14 * sr)
  for (let i = 0; i < total; i++) {
    let g = master
    if (i < fadeIn) g *= i / fadeIn
    const tail = total - 1 - i
    if (tail < fadeOut) g *= tail / fadeOut
    left[i] *= g
    right[i] *= g
  }
  return { left, right, sampleRate: sr }
}

/** Encode stereo float PCM to a 16-bit 44.1 kHz WAV blob. */
export function encodeWav(left: Float32Array, right: Float32Array, sampleRate = SAMPLE_RATE): Blob {
  const frames = Math.min(left.length, right.length)
  const dataSize = frames * 4
  const buffer = new ArrayBuffer(44 + dataSize)
  const view = new DataView(buffer)
  const writeStr = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i))
  }
  writeStr(0, 'RIFF')
  view.setUint32(4, 36 + dataSize, true)
  writeStr(8, 'WAVE')
  writeStr(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 2, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * 4, true)
  view.setUint16(32, 4, true)
  view.setUint16(34, 16, true)
  writeStr(36, 'data')
  view.setUint32(40, dataSize, true)
  let offset = 44
  const toInt16 = (v: number) => {
    const s = Math.max(-1, Math.min(1, v))
    return s < 0 ? Math.round(s * 32768) : Math.round(s * 32767)
  }
  for (let i = 0; i < frames; i++) {
    view.setInt16(offset, toInt16(left[i]), true)
    view.setInt16(offset + 2, toInt16(right[i]), true)
    offset += 4
  }
  return new Blob([buffer], { type: 'audio/wav' })
}

export type { InstrumentId }
