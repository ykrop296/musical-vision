import { describe, expect, it } from 'vitest'
import { analyzePixels, analyzeSlice, summarizeSlices } from './image'
import { compose, renderWav, type Settings } from './music'

const settings: Settings = { direction: 'horizontal', style: 'ambient', instrument: 'synth', duration: 15, regions: 32 }
function image(color: [number, number, number], split = false) {
  const data = new Uint8ClampedArray(64 * 64 * 4)
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
    const i = (y * 64 + x) * 4
    const factor = split && x % 11 < 4 ? 0.15 : 1
    data[i] = color[0] * factor; data[i + 1] = color[1] * factor; data[i + 2] = color[2] * factor; data[i + 3] = 255
  }
  return { width: 64, height: 64, data } as ImageData
}

describe('photo sonification', () => {
  it('gives identical music and WAV bytes for identical pixels and settings', async () => {
    const a = analyzePixels(image([200, 70, 50], true), 32, 'horizontal')
    const first = compose(a, settings), second = compose(a, settings)
    expect(first).toEqual(second)
    expect(await renderWav(first, settings, a).arrayBuffer()).toEqual(await renderWav(second, settings, a).arrayBuffer())
  })
  it('responds to different colors, brightness, contrast and scanning directions', () => {
    const warm = analyzePixels(image([240, 90, 40]), 32, 'horizontal')
    const cold = analyzePixels(image([30, 90, 230]), 32, 'horizontal')
    const patterned = analyzePixels(image([240, 90, 40], true), 32, 'horizontal')
    expect(compose(warm, settings).events).not.toEqual(compose(cold, settings).events)
    expect(patteredContrast(patterned)).toBeGreaterThan(patteredContrast(warm))
    const vertical = analyzePixels(image([240, 90, 40], true), 32, 'vertical')
    expect(patterned.slices).not.toEqual(vertical.slices)
  })
  it('incremental scan uses exactly the same ordered strips as preview analysis', () => {
    const data = image([140, 83, 198], true)
    for (const direction of ['horizontal', 'vertical', 'spiral'] as const) {
      const slices = Array.from({ length: 32 }, (_, i) => analyzeSlice(data, i, 32, direction))
      expect(summarizeSlices(slices, data.width, data.height)).toEqual(analyzePixels(data, 32, direction))
    }
  })
  it('encodes a valid RIFF PCM WAV with the requested duration', async () => {
    const a = analyzePixels(image([90, 130, 150]), 32, 'horizontal')
    const buffer = await renderWav(compose(a, settings), settings, a).arrayBuffer()
    const view = new DataView(buffer)
    expect(new TextDecoder().decode(new Uint8Array(buffer, 0, 4))).toBe('RIFF')
    expect(new TextDecoder().decode(new Uint8Array(buffer, 8, 4))).toBe('WAVE')
    expect(view.getUint32(24, true)).toBe(22050)
    expect(view.getUint32(40, true)).toBe(15 * 22050 * 2)
    expect(buffer.byteLength).toBe(44 + 15 * 22050 * 2)
  })
})
function patteredContrast(a: ReturnType<typeof analyzePixels>) { return a.contrast }
