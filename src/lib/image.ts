export type Slice = {
  brightness: number
  contrast: number
  saturation: number
  warmth: number
  hue: number
  edge: number
  color: string
  min: number
  max: number
  std: number
  delta: number
  rate: number
  posX: number
  posY: number
  r: number
  g: number
  b: number
}

export type PaletteColor = {
  hex: string
  r: number
  g: number
  b: number
  hue: number
  saturation: number
  brightness: number
  weight: number
}

export type ImageAnalysis = {
  slices: Slice[]
  brightness: number
  contrast: number
  saturation: number
  warmth: number
  hue: number
  edges: number
  dominant: string
  width: number
  height: number
  minBrightness: number
  maxBrightness: number
  brightnessRange: number
  changeRate: number
  maxChange: number
  palette: PaletteColor[]
  colorDiversity: number
  colorContrast: number
  smoothness: number
}

export type Direction = 'horizontal' | 'vertical' | 'spiral'

const clamp = (n: number) => Math.max(0, Math.min(1, n))
const hex = (r: number, g: number, b: number) => '#' + [r, g, b].map(x => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, '0')).join('')

export function scanCoordinates(t: number, direction: Direction): [number, number] {
  if (direction === 'horizontal') return [t, 0.5]
  if (direction === 'vertical') return [0.5, t]
  const a = t * Math.PI * 10 - Math.PI / 2
  const r = 0.46 * Math.sqrt(t)
  return [0.5 + r * Math.cos(a), 0.5 + r * Math.sin(a)]
}

export function rgbToHsv(r: number, g: number, b: number) {
  r /= 255; g /= 255; b /= 255
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min
  let h = 0
  if (d) {
    if (max === r) h = ((g - b) / d + 6) % 6
    else if (max === g) h = (b - r) / d + 2
    else h = (r - g) / d + 4
    h /= 6
  }
  return { h, s: max ? d / max : 0, v: max }
}

/** Analyze one ordered strip. Exported so the scan animation can process the exact same data incrementally. */
export function analyzeSlice(data: ImageData, index: number, count: number, direction: Direction): Slice {
  const { width, height } = data
  const pixels = data.data
  const read = (x: number, y: number) => {
    const i = (Math.min(height - 1, Math.max(0, Math.round(y))) * width + Math.min(width - 1, Math.max(0, Math.round(x)))) * 4
    // Composite transparent pixels over a dark neutral background.
    const alpha = pixels[i + 3] / 255
    return [pixels[i] * alpha + 25 * (1 - alpha), pixels[i + 1] * alpha + 27 * (1 - alpha), pixels[i + 2] * alpha + 40 * (1 - alpha)]
  }
  const steps = 36
  const lums: number[] = []
  let R = 0, G = 0, B = 0, sum = 0, sq = 0, edge = 0, low = 1, high = 0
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
    const lum = clamp((0.2126 * r + 0.7152 * g + 0.0722 * b) / 255)
    lums.push(lum)
    sum += lum; sq += lum * lum
    if (lum < low) low = lum
    if (lum > high) high = lum
    if (k > 0) edge += Math.abs(lum - lums[k - 1])
  }
  R /= steps; G /= steps; B /= steps
  const mean = sum / steps
  const std = Math.sqrt(Math.max(0, sq / steps - mean * mean))
  const hsv = rgbToHsv(R, G, B)
  const centerT = (index + 0.5) / count
  const [px, py] = scanCoordinates(centerT, direction)
  return {
    brightness: mean,
    contrast: clamp(std * 3),
    saturation: hsv.s,
    warmth: clamp((R - B) / 255 * 0.5 + 0.5),
    hue: hsv.h,
    edge: clamp(edge / (steps - 1) * 5),
    color: hex(R, G, B),
    min: low,
    max: high,
    std,
    delta: 0,
    rate: 0,
    posX: clamp(px),
    posY: clamp(py),
    r: R,
    g: G,
    b: B,
  }
}

/** Analyze pixels in strips or along a spiral. Sampling is bounded to 640px to keep mobile devices responsive. */
export function analyzePixels(data: ImageData, count: number, direction: Direction): ImageAnalysis {
  const slices: Slice[] = []
  for (let n = 0; n < count; n++) slices.push(analyzeSlice(data, n, count, direction))
  return summarizeSlices(slices, data.width, data.height)
}

/** Fill brightness change metrics (difference and speed relative to the previous strip). */
export function withTransitions(slices: Slice[]): Slice[] {
  return slices.map((slice, i) => {
    const delta = i === 0 ? 0 : slice.brightness - slices[i - 1].brightness
    return { ...slice, delta, rate: Math.abs(delta) }
  })
}

export function summarizeSlices(input: Slice[], width: number, height: number): ImageAnalysis {
  const slices = withTransitions(input)
  const count = slices.length
  if (!count) throw new Error('Cannot summarize an empty slice list')
  let totalR = 0, totalG = 0, totalB = 0, totalWeight = 0
  let minBrightness = 1, maxBrightness = 0, changeSum = 0, maxChange = 0
  let totalR2 = 0, totalG2 = 0, totalB2 = 0
  const bins = new Map<string, { r: number; g: number; b: number; weight: number }>()
  for (const slice of slices) {
    const weight = 0.25 + slice.saturation * 0.75 + slice.contrast * 0.35
    totalR += slice.r * weight; totalG += slice.g * weight; totalB += slice.b * weight; totalWeight += weight
    totalR2 += slice.r; totalG2 += slice.g; totalB2 += slice.b
    if (slice.brightness < minBrightness) minBrightness = slice.brightness
    if (slice.brightness > maxBrightness) maxBrightness = slice.brightness
    changeSum += slice.rate
    if (slice.rate > maxChange) maxChange = slice.rate
    const key = slice.saturation < 0.12 ? 'neutral' : `h${Math.floor(slice.hue * 12) % 12}`
    const bin = bins.get(key) ?? { r: 0, g: 0, b: 0, weight: 0 }
    bin.r += slice.r * weight; bin.g += slice.g * weight; bin.b += slice.b * weight; bin.weight += weight
    bins.set(key, bin)
  }
  const avg = (key: 'brightness' | 'contrast' | 'saturation' | 'warmth' | 'edge') => slices.reduce((acc, s) => acc + s[key], 0) / count
  const avgR = totalR / totalWeight, avgG = totalG / totalWeight, avgB = totalB / totalWeight
  const hsv = rgbToHsv(avgR, avgG, avgB)
  const allBins = [...bins.values()]
  const binSum = allBins.reduce((acc, b) => acc + b.weight, 0) || 1
  const diversity = clamp(1 - allBins.reduce((acc, b) => acc + (b.weight / binSum) ** 2, 0))
  const palette: PaletteColor[] = allBins
    .map(bin => {
      const r = bin.r / bin.weight, g = bin.g / bin.weight, b = bin.b / bin.weight
      const color = rgbToHsv(r, g, b)
      return {
        hex: hex(r, g, b), r, g, b,
        hue: color.h, saturation: color.s,
        brightness: clamp((0.2126 * r + 0.7152 * g + 0.0722 * b) / 255),
        weight: bin.weight / binSum,
      }
    })
    .sort((a, b) => b.weight - a.weight || b.saturation - a.saturation)
    .slice(0, 5)
  const paletteSum = palette.reduce((acc, c) => acc + c.weight, 0) || 1
  for (const color of palette) color.weight /= paletteSum
  let colorContrast = 0
  const vivid = palette.slice(0, 4)
  for (let i = 0; i < vivid.length; i++) for (let j = i + 1; j < vivid.length; j++) {
    const diff = Math.abs(vivid[i].hue - vivid[j].hue)
    const circular = Math.min(diff, 1 - diff) * 2
    const score = clamp(circular * Math.sqrt(vivid[i].saturation * vivid[j].saturation) * Math.sqrt(vivid[i].weight * vivid[j].weight) * 2.2)
    if (score > colorContrast) colorContrast = score
  }
  const changeRate = changeSum / count
  return {
    slices,
    brightness: avg('brightness'),
    contrast: avg('contrast'),
    saturation: avg('saturation'),
    warmth: avg('warmth'),
    hue: hsv.h,
    edges: avg('edge'),
    dominant: hex(totalR2 / count, totalG2 / count, totalB2 / count),
    width,
    height,
    minBrightness,
    maxBrightness,
    brightnessRange: maxBrightness - minBrightness,
    changeRate,
    maxChange,
    palette,
    colorDiversity: diversity,
    colorContrast,
    smoothness: clamp(1 - changeRate * 5),
  }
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
