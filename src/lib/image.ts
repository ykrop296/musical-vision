export type Slice = { brightness: number; contrast: number; saturation: number; warmth: number; hue: number; edge: number; color: string }
export type ImageAnalysis = { slices: Slice[]; brightness: number; contrast: number; saturation: number; warmth: number; hue: number; edges: number; dominant: string; width: number; height: number }
export type Direction = 'horizontal' | 'vertical' | 'spiral'

const clamp = (n: number) => Math.max(0, Math.min(1, n))
const hex = (r: number, g: number, b: number) => '#' + [r, g, b].map(x => Math.round(x).toString(16).padStart(2, '0')).join('')

export function scanCoordinates(t: number, direction: Direction): [number, number] {
  if (direction === 'horizontal') return [t, 0.5]
  if (direction === 'vertical') return [0.5, t]
  const a = t * Math.PI * 10 - Math.PI / 2
  const r = 0.46 * Math.sqrt(t)
  return [0.5 + r * Math.cos(a), 0.5 + r * Math.sin(a)]
}

function rgbToHsv(r: number, g: number, b: number) {
  r /= 255; g /= 255; b /= 255
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min
  let h = 0
  if (d) {
    if (max === r) h = ((g - b) / d + 6) % 6
    else if (max === g) h = (b - r) / d + 2
    else h = (r - g) / d + 4
    h /= 6
  }
  return { h, s: max ? d / max : 0 }
}

/** Analyze one ordered strip. It is exported so the scan animation can process the same data incrementally. */
export function analyzeSlice(data: ImageData, index: number, count: number, direction: Direction): Slice {
  const { width, height } = data
  const pixels = data.data
  const read = (x: number, y: number) => {
    const i = (Math.min(height - 1, Math.max(0, Math.round(y))) * width + Math.min(width - 1, Math.max(0, Math.round(x)))) * 4
    // Composite transparent pixels over a dark neutral background.
    const alpha = pixels[i + 3] / 255
    return [pixels[i] * alpha + 25 * (1 - alpha), pixels[i + 1] * alpha + 27 * (1 - alpha), pixels[i + 2] * alpha + 40 * (1 - alpha)]
  }
  let R = 0, G = 0, B = 0, sum = 0, sq = 0, edge = 0, previous = -1
  const steps = 36
  for (let k = 0; k < steps; k++) {
    const t = (index + (k + 0.5) / steps) / count
    const [cx, cy] = scanCoordinates(t, direction)
    let x: number, y: number
    if (direction === 'spiral') {
      const a = t * Math.PI * 10 - Math.PI / 2
      const offset = ((k % 9) - 4) * 0.009
      x = (cx + Math.cos(a + Math.PI / 2) * offset) * (width - 1)
      y = (cy + Math.sin(a + Math.PI / 2) * offset) * (height - 1)
    } else if (direction === 'horizontal') {
      x = cx * (width - 1); y = ((k + 0.5) / steps) * (height - 1)
    } else {
      x = ((k + 0.5) / steps) * (width - 1); y = cy * (height - 1)
    }
    const [r, g, b] = read(x, y)
    R += r; G += g; B += b
    const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255
    sum += lum; sq += lum * lum
    if (previous >= 0) edge += Math.abs(lum - previous)
    previous = lum
  }
  R /= steps; G /= steps; B /= steps
  const hsv = rgbToHsv(R, G, B)
  return { brightness: sum / steps, contrast: clamp(Math.sqrt(Math.max(0, sq / steps - (sum / steps) ** 2)) * 3), saturation: hsv.s, warmth: clamp((R - B) / 255 * 0.5 + 0.5), hue: hsv.h, edge: clamp(edge / (steps - 1) * 5), color: hex(R, G, B) }
}

/** Analyze pixels in strips or along a spiral. Sampling is bounded to 640px to keep mobile devices responsive. */
export function analyzePixels(data: ImageData, count: number, direction: Direction): ImageAnalysis {
  const slices: Slice[] = []
  for (let n = 0; n < count; n++) slices.push(analyzeSlice(data, n, count, direction))
  return summarizeSlices(slices, data.width, data.height)
}

export function summarizeSlices(slices: Slice[], width: number, height: number): ImageAnalysis {
  const count = slices.length
  let totalR = 0, totalG = 0, totalB = 0
  for (const slice of slices) {
    const value = parseInt(slice.color.slice(1), 16)
    totalR += value >> 16; totalG += (value >> 8) & 255; totalB += value & 255
  }
  const avg = (key: keyof Slice) => slices.reduce((acc, s) => acc + (s[key] as number), 0) / count
  const hsv = rgbToHsv(totalR / count, totalG / count, totalB / count)
  return { slices, brightness: avg('brightness'), contrast: avg('contrast'), saturation: avg('saturation'), warmth: avg('warmth'), hue: hsv.h, edges: avg('edge'), dominant: hex(totalR / count, totalG / count, totalB / count), width, height }
}

export async function decodeImage(file: File): Promise<ImageData> {
  const bitmap = await createImageBitmap(file)
  try {
    const scale = Math.min(1, 640 / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const context = canvas.getContext('2d', { willReadFrequently: true })!
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    return context.getImageData(0, 0, canvas.width, canvas.height)
  } finally { bitmap.close() }
}
