import type { ImageAnalysis } from './image'

export type RGB = [number, number, number]

export type NoteColor = {
  pitchClass: number
  note: string
  ru: string
  colorName: string
  hex: string
  rgb: RGB
  description: string
}

export const NOTE_NAMES_RU = ['До', 'До♯', 'Ре', 'Ре♯', 'Ми', 'Фа', 'Фа♯', 'Соль', 'Соль♯', 'Ля', 'Ля♯', 'Си']
export const NOTE_NAMES_LATIN = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']

/** Scriabin's note-to-colour correspondence, used as the artistic basis of the algorithm. */
export const SCRIABIN_TABLE: NoteColor[] = [
  { pitchClass: 0, note: 'C', ru: 'До', colorName: 'Красный', hex: '#e63946', rgb: [230, 57, 70], description: 'Тоника, цвет огня и воли' },
  { pitchClass: 1, note: 'C#', ru: 'До-диез', colorName: 'Фиолетовый', hex: '#8b5cf6', rgb: [139, 92, 246], description: 'Глубокий фиолетовый, мистическое звучание' },
  { pitchClass: 2, note: 'D', ru: 'Ре', colorName: 'Жёлтый', hex: '#ffd60a', rgb: [255, 214, 10], description: 'Светлый, солнечный жёлтый' },
  { pitchClass: 3, note: 'D#', ru: 'Ре-диез', colorName: 'Стальной, металлический', hex: '#a9b4c2', rgb: [169, 180, 194], description: 'Холодный блеск металла' },
  { pitchClass: 4, note: 'E', ru: 'Ми', colorName: 'Бело-голубой', hex: '#dbeafe', rgb: [219, 234, 254], description: 'Ледяное сияние, свет' },
  { pitchClass: 5, note: 'F', ru: 'Фа', colorName: 'Тёмно-красный', hex: '#8b1e2d', rgb: [139, 30, 45], description: 'Густой, глубокий багровый' },
  { pitchClass: 6, note: 'F#', ru: 'Фа-диез', colorName: 'Ярко-синий', hex: '#1e6bff', rgb: [30, 107, 255], description: 'Электрический синий, ясность' },
  { pitchClass: 7, note: 'G', ru: 'Соль', colorName: 'Оранжево-розовый', hex: '#ff8fa3', rgb: [255, 143, 163], description: 'Тёплый розовый закат' },
  { pitchClass: 8, note: 'G#', ru: 'Соль-диез', colorName: 'Пурпурный', hex: '#a21caf', rgb: [162, 28, 175], description: 'Насыщенный пурпур, страсть' },
  { pitchClass: 9, note: 'A', ru: 'Ля', colorName: 'Зелёный', hex: '#2ecc71', rgb: [46, 204, 113], description: 'Живой зелёный, рост и природа' },
  { pitchClass: 10, note: 'A#', ru: 'Ля-диез', colorName: 'Стальной', hex: '#7c8794', rgb: [124, 135, 148], description: 'Сдержанный стальной оттенок' },
  { pitchClass: 11, note: 'B', ru: 'Си', colorName: 'Голубой', hex: '#38a8ff', rgb: [56, 168, 255], description: 'Небесный голубой, воздух' },
]

/** Weighted RGB distance (perceptual luma weights). */
export function colorDistance(a: RGB, b: RGB): number {
  const dr = a[0] - b[0], dg = a[1] - b[1], db = a[2] - b[2]
  return Math.sqrt(dr * dr * 0.30 + dg * dg * 0.59 + db * db * 0.11)
}

/** Find the Scriabin pitch class whose colour is closest to the given RGB colour. */
export function scriabinPitchForColor(r: number, g: number, b: number): number {
  let best = 0, bestDistance = Infinity
  for (const entry of SCRIABIN_TABLE) {
    const d = colorDistance([r, g, b], entry.rgb)
    if (d < bestDistance) { bestDistance = d; best = entry.pitchClass }
  }
  return best
}

export function scriabinPitchForHue(hue: number, saturation = 0.8, value = 0.8): number {
  const h = ((hue % 1) + 1) % 1
  const i = Math.floor(h * 6), f = h * 6 - i
  const p = value * (1 - saturation), q = value * (1 - f * saturation), t = value * (1 - (1 - f) * saturation)
  const [r, g, b] = [[value, t, p], [q, value, p], [p, value, t], [p, q, value], [t, p, value], [value, p, q]][i % 6]
  return scriabinPitchForColor(r * 255, g * 255, b * 255)
}

export type MessiaenMode = {
  id: number
  name: string
  subtitle: string
  steps: number[]
  pattern: string
  character: string
  description: string
}

/** Modes of limited transposition after Olivier Messiaen (selected modes, used as harmonic environments). */
export const MESSIAEN_MODES: MessiaenMode[] = [
  {
    id: 1, name: 'Лад 1', subtitle: 'Целотонный', steps: [0, 2, 4, 6, 8, 10], pattern: '2–2–2–2–2–2',
    character: 'мечтательный, зыбкий, парящий',
    description: 'Шесть тонов через целый тон. Всего два транспонирования; гармония звучит как растворённый в воздухе свет.',
  },
  {
    id: 2, name: 'Лад 2', subtitle: 'Октатонический', steps: [0, 1, 3, 4, 6, 7, 9, 10], pattern: '1–2–1–2–1–2–1–2',
    character: 'загадочный, тревожно-сказочный',
    description: 'Чередование полутонов и целых тонов. Три транспонирования; любимый лад Мессиана для таинственных образов.',
  },
  {
    id: 3, name: 'Лад 3', subtitle: 'Девятитоновый', steps: [0, 2, 3, 4, 6, 7, 8, 10, 11], pattern: '2–1–1–2–1–1–2–1–1',
    character: 'утончённый, красочный, изменчивый',
    description: 'Симметричная группа 2–1–1. Четыре транспонирования; даёт богатые, мерцающие аккордовые краски.',
  },
  {
    id: 4, name: 'Лад 4', subtitle: 'Восьмитоновый', steps: [0, 1, 2, 5, 6, 7, 8, 11], pattern: '1–1–3–1–1–1–3–1',
    character: 'странный, сюрреалистичный, колоритный',
    description: 'Две симметричные группы 1–1–3. Шесть транспонирований; необычные «стеклянные» созвучия.',
  },
  {
    id: 6, name: 'Лад 6', subtitle: 'Восьмитоновый', steps: [0, 2, 4, 5, 6, 8, 10, 11], pattern: '2–2–1–1–2–2–1–1',
    character: 'светлый, тёплый, ностальгический',
    description: 'Группа 2–2–1–1. Шесть транспонирований; мягко соединяет мажорное сияние с меланхолией.',
  },
]

export const MESSIAEN_MODE_BY_ID = (id: number) => MESSIAEN_MODES.find(m => m.id === id) ?? MESSIAEN_MODES[1]

/** Choose a mode from the photo's colour relationships (Messiaen-inspired, not a fixed colour-to-note table). */
export function selectMessiaenMode(a: Pick<ImageAnalysis, 'colorDiversity' | 'colorContrast' | 'contrast' | 'smoothness' | 'saturation'>): MessiaenMode {
  const complexity = a.colorDiversity * 0.45 + a.colorContrast * 0.35 + a.contrast * 0.2
  if (a.colorContrast > 0.42 && a.colorDiversity > 0.42) return MESSIAEN_MODE_BY_ID(4)
  if (complexity > 0.46) return MESSIAEN_MODE_BY_ID(3)
  if (a.colorDiversity > 0.34 || a.contrast > 0.36 || a.saturation > 0.5) return MESSIAEN_MODE_BY_ID(2)
  if (a.smoothness > 0.5 && a.contrast < 0.34) return MESSIAEN_MODE_BY_ID(1)
  return MESSIAEN_MODE_BY_ID(6)
}

export type ComposerInfo = {
  id: 'scriabin' | 'messiaen'
  name: string
  fullName: string
  years: string
  role: string
  lead: string
  facts: string[]
  contribution: string
  accent: string
}

export const COMPOSERS: Record<'scriabin' | 'messiaen', ComposerInfo> = {
  scriabin: {
    id: 'scriabin',
    name: 'Александр Скрябин',
    fullName: 'Александр Николаевич Скрябин',
    years: '1872 — 1915',
    role: 'Русский композитор и пианист, мистик звука и света',
    lead: 'Скрябин мечтал соединить музыку, цвет и свет в единое действо. В его партитурах цвет становится частью музыкальной ткани.',
    facts: [
      'В симфонической поэме «Прометей. Поэма огня» (1910) Скрябин ввёл партию Luce — света, которую исполняли на специальном световом инструменте (tastiera per luce).',
      'Композитор обладал цвето-тональным слухом: связывал ноты и тональности с определёнными цветами и задумывал клавиатуру, где каждой ноте соответствует свой цвет.',
      'Его цветовая система индивидуальна и субъективна — в Musical Vision она служит художественной основой выбора нот, а не универсальным законом.',
      'Скрябин вынашивал замысел «Мистерии» — грандиозного синтеза музыки, света, цвета, движения и человечества.',
    ],
    contribution: 'В Musical Vision таблица Скрябина переводит преобладающий цвет фотографии в тонику, а цвет каждого участка — в тяготение к определённой ноте. Яркость и структура снимка при этом развивают мелодию.',
    accent: '#8b5cf6',
  },
  messiaen: {
    id: 'messiaen',
    name: 'Оливье Мессиан',
    fullName: 'Оливье Эжен Шарль Мессиан',
    years: '1908 — 1992',
    role: 'Французский композитор, органист и педагог',
    lead: 'Мессиан мыслил цветом как гармонией: для него окраску имели не отдельные ноты, а целые аккорды и ладовые среды.',
    facts: [
      'Мессиан разработал лады ограниченной транспозиции — симметричные звукоряды, которые можно транспонировать лишь ограниченное число раз.',
      'Композитор обладал синестезией и в «Трактате о ритме, цвете и орнитологии» описывал цветовые впечатления от аккордов и гармонических последовательностей.',
      'В «Турангалиле-симфонии» (1946–1948) звучат волны Мартено — электронный инструмент, предшественник терменвокса.',
      'Цвет у Мессиана не закреплён за каждой нотой: он рождается из сочетания звуков, поэтому его идеи отвечают за гармонию, лад и фактуру.',
    ],
    contribution: 'В Musical Vision идеи Мессиана формируют гармоническую среду: близкие оттенки дают устойчивую гармонию, контрастные цвета — смену ладовых состояний, а плавные переходы — постепенные гармонические сдвиги.',
    accent: '#1e6bff',
  },
}

/** Mode preview notes (one octave from C) for the interactive card. */
export function modePreviewNotes(mode: MessiaenMode, rootMidi = 60): number[] {
  return mode.steps.map(step => rootMidi + step)
}

export function scaleName(rootPc: number, _steps: number[], kind: 'major' | 'minor' | 'pentatonic' | 'messiaen', modeId?: number): string {
  const root = NOTE_NAMES_RU[((rootPc % 12) + 12) % 12]
  if (kind === 'major') return `${root} мажор`
  if (kind === 'minor') return `${root} минор`
  if (kind === 'pentatonic') return `${root}, пентатоника`
  return `${root}, лад ${modeId ?? ''} (Мессиан)`
}
