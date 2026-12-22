import { Mp3Encoder } from '@breezystack/lamejs'
import { SAMPLE_RATE } from './instruments'

const FRAME = 1152
const CHUNK_FRAMES = FRAME * 16

const toInt16 = (v: number) => {
  const s = Math.max(-1, Math.min(1, v))
  return s < 0 ? Math.round(s * 32768) : Math.round(s * 32767)
}

/**
 * Real MP3 encoding (LAME via lamejs), stereo, 320 kbps by default.
 * Yields to the event loop between chunks so the UI can show progress.
 */
export async function encodeMp3(
  left: Float32Array,
  right: Float32Array,
  options: { sampleRate?: number; kbps?: number; onProgress?: (fraction: number) => void } = {},
): Promise<Blob> {
  const sampleRate = options.sampleRate ?? SAMPLE_RATE
  const kbps = options.kbps ?? 320
  const encoder = new Mp3Encoder(2, sampleRate, kbps)
  const total = Math.min(left.length, right.length)
  const parts: Uint8Array[] = []
  let totalBytes = 0
  const push = (chunk: Uint8Array) => {
    if (chunk.length) {
      parts.push(chunk)
      totalBytes += chunk.length
    }
  }
  const l16 = new Int16Array(CHUNK_FRAMES)
  const r16 = new Int16Array(CHUNK_FRAMES)
  let offset = 0
  let lastYield = Date.now()
  while (offset < total) {
    const size = Math.min(CHUNK_FRAMES, total - offset)
    for (let i = 0; i < size; i++) {
      l16[i] = toInt16(left[offset + i])
      r16[i] = toInt16(right[offset + i])
    }
    const lv = size === CHUNK_FRAMES ? l16 : l16.subarray(0, size)
    const rv = size === CHUNK_FRAMES ? r16 : r16.subarray(0, size)
    for (let p = 0; p < size; p += FRAME) {
      const end = Math.min(size, p + FRAME)
      push(encoder.encodeBuffer(lv.subarray(p, end), rv.subarray(p, end)))
    }
    offset += size
    options.onProgress?.(offset / total)
    const now = Date.now()
    if (now - lastYield > 24) {
      lastYield = now
      await new Promise(resolve => setTimeout(resolve, 0))
    }
  }
  push(encoder.flush())
  const merged = new Uint8Array(totalBytes)
  let pos = 0
  for (const part of parts) {
    merged.set(part, pos)
    pos += part.length
  }
  return new Blob([merged], { type: 'audio/mpeg' })
}
