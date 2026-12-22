import type { Direction } from './image'

export type InstrumentId = 'guitar' | 'harp' | 'flute' | 'clarinet' | 'trumpet' | 'saxophone' | 'stylophone' | 'theremin'
export type ColorSystem = 'scriabin' | 'messiaen' | 'synth'
export type Expression = 'soft' | 'balanced' | 'expressive'
export type EnsembleMode = 'solo' | 'duo' | 'full' | 'auto'
export type Style = 'calm' | 'ambient' | 'electronic' | 'classical' | 'experimental'
export type Duration = 15 | 30 | 45 | 60
export type Regions = 32 | 64 | 128

export type Settings = {
  direction: Direction
  style: Style
  colorSystem: ColorSystem
  expression: Expression
  ensemble: EnsembleMode
  instruments: InstrumentId[]
  duration: Duration
  regions: Regions
  stereo: boolean
}

export const DEFAULT_SETTINGS: Settings = {
  direction: 'horizontal',
  style: 'ambient',
  colorSystem: 'synth',
  expression: 'balanced',
  ensemble: 'auto',
  instruments: ['harp', 'theremin'],
  duration: 30,
  regions: 64,
  stereo: true,
}

export const INSTRUMENT_INFO: { id: InstrumentId; name: string; role: string; description: string }[] = [
  { id: 'harp', name: 'Электроарфа', role: 'переливы и арпеджио', description: 'Струнное звучание с электронным мерцанием — для мечтательных и сказочных композиций.' },
  { id: 'theremin', name: 'Терменвокс', role: 'эфирные линии', description: 'Плавные скольжения высоты, мягкое вибрато и потусторонняя атмосфера.' },
  { id: 'flute', name: 'Флейта', role: 'воздушная мелодия', description: 'Лёгкий дыхательный тембр, ощущение воздуха и простора.' },
  { id: 'clarinet', name: 'Кларнет', role: 'загадочные оттенки', description: 'Мягкий бархатистый тембр с тёмными обертонами.' },
  { id: 'saxophone', name: 'Саксофон', role: 'тёплые линии', description: 'Выразительный певучий голос для тёплых и чувственных образов.' },
  { id: 'trumpet', name: 'Труба', role: 'яркие акценты', description: 'Светлый медный тембр для кульминаций и выразительных акцентов.' },
  { id: 'guitar', name: 'Электрогитара', role: 'щипки и переборы', description: 'Чистый звук струн, мягкое перебирание и живое исполнение.' },
  { id: 'stylophone', name: 'Стилофон', role: 'необычные мотивы', description: 'Характерный жужжащий электронный тембр для коротких фраз.' },
]

export const INSTRUMENT_NAMES: Record<InstrumentId, string> = Object.fromEntries(INSTRUMENT_INFO.map(i => [i.id, i.name])) as Record<InstrumentId, string>

export type SectionName = 'intro' | 'theme' | 'development' | 'climax' | 'ending'
export const SECTION_NAMES: Record<SectionName, string> = {
  intro: 'Вступление',
  theme: 'Основная тема',
  development: 'Развитие',
  climax: 'Кульминация',
  ending: 'Завершение',
}

export type EventKind = 'lead' | 'counter' | 'arp' | 'pad' | 'bass' | 'beat' | 'texture' | 'accent'
export type EventInstrument = InstrumentId | 'bass' | 'pad' | 'perc'

export type MusicEvent = {
  time: number
  duration: number
  note: number
  velocity: number
  kind: EventKind
  instrument: EventInstrument
  pan: number
  glideFrom?: number
  section?: SectionName
  accent?: number
}

export type Section = { name: SectionName; start: number; end: number }

export type Composition = {
  events: MusicEvent[]
  scale: string
  tempo: number
  duration: number
  avgNote: number
  density: number
  sections: Section[]
  modeName: string
  rootNote: string
  rootPc: number
  instruments: InstrumentId[]
  colorSystem: ColorSystem
  character: string
  stereo: boolean
  peakNote: number
  noteRange: number
  brightnessPitchCorrelation: number
  harmony: string[]
  climaxEnergy: number
}
