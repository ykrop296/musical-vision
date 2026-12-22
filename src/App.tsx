import { useCallback, useEffect, useRef, useState } from 'react'
import type { ChangeEvent, DragEvent, ReactNode } from 'react'
import { analyzePixels, analyzeSlice, decodeImage, summarizeSlices } from './lib/image'
import type { Direction, ImageAnalysis, Slice } from './lib/image'
import {
  DEFAULT_SETTINGS,
  INSTRUMENT_INFO,
  INSTRUMENT_NAMES,
  SECTION_NAMES,
  SCRIABIN_TABLE,
  compose,
  selectInstruments,
  soundPortrait,
} from './lib/music'
import type {
  ColorSystem,
  Composition,
  Duration,
  EnsembleMode,
  Expression,
  InstrumentId,
  Regions,
  Settings,
  Style,
} from './lib/music'
import { encodeWav, renderComposition } from './lib/instruments'
import type { RenderedAudio } from './lib/instruments'
import { encodeMp3 } from './lib/mp3'
import {
  VOICE_COMMANDS,
  createRecognizer,
  parseVoiceCommand,
  playSignal,
  speak,
  stopSpeaking,
  unlockAudio,
} from './lib/a11y'
import type { SignalKind } from './lib/a11y'
import { Bubbles } from './components/Bubbles'
import { ColorMusicPage } from './components/ColorMusicPage'
import { Visualizer } from './components/Visualizer'

type PhotoData = { name: string; url: string; width: number; height: number; imageData: ImageData }
type ScanStatus = 'idle' | 'scanning' | 'paused' | 'done'
type View = 'studio' | 'color'
type ExportFormat = 'wav' | 'mp3'

type Option<T> = { value: T; label: string; hint?: string }

const DIRECTIONS: Option<Direction>[] = [
  { value: 'horizontal', label: 'Горизонтально', hint: 'слева направо; левая часть фото звучит левее, правая — правее' },
  { value: 'vertical', label: 'Вертикально', hint: 'сверху вниз' },
  { value: 'spiral', label: 'Спираль', hint: 'от центра по спирали' },
]

const REGION_OPTIONS: Option<Regions>[] = [
  { value: 32, label: '32 участка', hint: 'быстро и обобщённо' },
  { value: 64, label: '64 участка', hint: 'баланс детализации и скорости' },
  { value: 128, label: '128 участков', hint: 'максимальная детализация' },
]

const COLOR_SYSTEMS: Option<ColorSystem>[] = [
  { value: 'scriabin', label: 'Скрябин', hint: 'цвет нот задаёт тонику и тяготение мелодии' },
  { value: 'messiaen', label: 'Мессиан', hint: 'лады ограниченной транспозиции и окраска аккордов' },
  { value: 'synth', label: 'Синтез', hint: 'Скрябин отвечает за ноты и основу, Мессиан — за гармонию и атмосферу' },
]

const EXPRESSIONS: Option<Expression>[] = [
  { value: 'soft', label: 'Мягкая', hint: 'плавные небольшие скачки и спокойная динамика' },
  { value: 'balanced', label: 'Сбалансированная', hint: 'выразительно, но без резких скачков' },
  { value: 'expressive', label: 'Выразительная', hint: 'шире диапазон, заметнее акценты и перепады яркости' },
]

const ENSEMBLES: Option<EnsembleMode>[] = [
  { value: 'solo', label: 'Один основной', hint: 'солирующий инструмент' },
  { value: 'duo', label: 'Два основных', hint: 'дуэт выбранных инструментов' },
  { value: 'full', label: 'Полный ансамбль', hint: 'все восемь инструментов' },
  { value: 'auto', label: 'Автоподбор по фото', hint: 'инструменты подбираются по характеру снимка' },
]

const STYLES: Option<Style>[] = [
  { value: 'calm', label: 'Спокойное', hint: 'плавное, созерцательное движение' },
  { value: 'ambient', label: 'Эмбиент', hint: 'мечтательная электронная атмосфера' },
  { value: 'electronic', label: 'Электронное', hint: 'заметнее ритм и пульсация' },
  { value: 'classical', label: 'Классическое', hint: 'камерное, певучее развитие' },
  { value: 'experimental', label: 'Экспериментальное', hint: 'необычные гармонии и ритмы' },
]

const DURATION_OPTIONS: Option<Duration>[] = [
  { value: 15, label: '15 секунд' },
  { value: 30, label: '30 секунд' },
  { value: 45, label: '45 секунд' },
  { value: 60, label: '60 секунд' },
]

const FONT_SCALES = [100, 125, 150, 175, 200]

const DEMOS: { id: 'sunset' | 'night' | 'fog' | 'abstract'; label: string; hint: string }[] = [
  { id: 'sunset', label: 'Закат над морем', hint: 'тёплый спокойный пейзаж' },
  { id: 'night', label: 'Ночной город', hint: 'тёмные холодные тона и огни' },
  { id: 'fog', label: 'Туманный лес', hint: 'приглушённый, туманный пейзаж' },
  { id: 'abstract', label: 'Яркая абстракция', hint: 'насыщенные контрастные цвета' },
]

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00'
  const s = Math.floor(seconds)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

function describePhoto(a: ImageAnalysis): string {
  const light = a.brightness > 0.6 ? 'светлая' : a.brightness < 0.36 ? 'тёмная' : 'умеренно освещённая'
  const palette = a.saturation < 0.2 ? 'приглушённая, почти монохромная' : a.warmth > 0.55 ? 'тёплая' : a.warmth < 0.46 ? 'холодная' : 'нейтральная'
  const colors = a.palette.slice(0, 3).map(c => {
    if (c.saturation < 0.15) return c.brightness > 0.55 ? 'светло-серый' : 'тёмно-серый'
    const names = ['красный', 'оранжевый', 'жёлтый', 'жёлто-зелёный', 'зелёный', 'бирюзовый', 'голубой', 'синий', 'фиолетовый', 'пурпурный', 'розовый', 'красно-розовый']
    return names[Math.floor(c.hue * 12) % 12]
  })
  const uniqueColors = [...new Set(colors)]
  const transitions = a.smoothness > 0.55 ? 'плавные переходы яркости' : 'заметные перепады яркости'
  const contrast = a.contrast > 0.34 ? 'несколько контрастных участков' : 'мягкая динамика'
  const structure = a.edges > 0.24 ? 'выраженная структура и фактура' : 'плавные, текучие формы'
  return `Фотография ${light}, ${palette} палитра (${uniqueColors.join(', ')}). Обнаружены ${transitions}, ${contrast}, ${structure}.`
}

function buildDemo(kind: 'sunset' | 'night' | 'fog' | 'abstract'): PhotoData {
  const w = 480
  const h = 320
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')!
  if (kind === 'sunset') {
    const sky = ctx.createLinearGradient(0, 0, 0, h * 0.68)
    sky.addColorStop(0, '#2b1055')
    sky.addColorStop(0.45, '#c2417a')
    sky.addColorStop(0.78, '#ff8a5c')
    sky.addColorStop(1, '#ffd56b')
    ctx.fillStyle = sky
    ctx.fillRect(0, 0, w, h * 0.68)
    const sun = ctx.createRadialGradient(w * 0.62, h * 0.6, 4, w * 0.62, h * 0.6, 78)
    sun.addColorStop(0, '#fffbe6')
    sun.addColorStop(0.35, '#ffe28a')
    sun.addColorStop(1, 'rgba(255,170,90,0)')
    ctx.fillStyle = sun
    ctx.fillRect(w * 0.62 - 90, h * 0.6 - 90, 180, 180)
    const sea = ctx.createLinearGradient(0, h * 0.68, 0, h)
    sea.addColorStop(0, '#6d3b6e')
    sea.addColorStop(0.4, '#2c3e6b')
    sea.addColorStop(1, '#0d1b33')
    ctx.fillStyle = sea
    ctx.fillRect(0, h * 0.68, w, h * 0.32)
    ctx.fillStyle = 'rgba(255,205,130,0.55)'
    for (let i = 0; i < 12; i++) {
      const y = h * 0.7 + i * 8
      const width = 60 - i * 3.4
      ctx.fillRect(w * 0.62 - width / 2 + Math.sin(i * 1.7) * 12, y, width, 2.6)
    }
  } else if (kind === 'night') {
    const sky = ctx.createLinearGradient(0, 0, 0, h)
    sky.addColorStop(0, '#050816')
    sky.addColorStop(0.6, '#132347')
    sky.addColorStop(1, '#0b1226')
    ctx.fillStyle = sky
    ctx.fillRect(0, 0, w, h)
    const moon = ctx.createRadialGradient(w * 0.78, h * 0.22, 2, w * 0.78, h * 0.22, 46)
    moon.addColorStop(0, '#e8f4ff')
    moon.addColorStop(0.4, 'rgba(160,210,255,0.55)')
    moon.addColorStop(1, 'rgba(120,170,255,0)')
    ctx.fillStyle = moon
    ctx.fillRect(w * 0.78 - 50, h * 0.22 - 50, 100, 100)
    const buildings = [
      [0, 150, 58, 170, '#0a1024'], [50, 196, 44, 124, '#101a36'], [88, 128, 52, 192, '#0c1530'],
      [134, 176, 40, 144, '#121e3d'], [168, 104, 62, 216, '#0b142c'], [224, 158, 46, 162, '#101b38'],
      [264, 132, 56, 188, '#0d1733'], [314, 186, 48, 134, '#111d3c'], [356, 112, 60, 208, '#0a1229'],
      [410, 164, 70, 156, '#101a35'],
    ] as const
    for (const [x, y, bw, bh, color] of buildings) {
      ctx.fillStyle = color
      ctx.fillRect(x, y, bw, bh)
      for (let wy = y + 12; wy < h - 8; wy += 16) {
        for (let wx = x + 7; wx < x + bw - 8; wx += 13) {
          const lit = Math.sin(wx * 12.9898 + wy * 78.233) * 43758.5453
          const frac = lit - Math.floor(lit)
          if (frac > 0.48) {
            ctx.fillStyle = frac > 0.82 ? 'rgba(120,220,255,0.9)' : frac > 0.65 ? 'rgba(255,214,120,0.9)' : 'rgba(255,150,90,0.75)'
            ctx.fillRect(wx, wy, 6, 8)
          }
        }
      }
    }
    const street = ctx.createLinearGradient(0, h - 30, 0, h)
    street.addColorStop(0, 'rgba(255,170,90,0)')
    street.addColorStop(1, 'rgba(255,150,80,0.35)')
    ctx.fillStyle = street
    ctx.fillRect(0, h - 30, w, 30)
  } else if (kind === 'fog') {
    const sky = ctx.createLinearGradient(0, 0, 0, h)
    sky.addColorStop(0, '#b9c6cc')
    sky.addColorStop(0.55, '#d7e0dd')
    sky.addColorStop(1, '#a9b8ae')
    ctx.fillStyle = sky
    ctx.fillRect(0, 0, w, h)
    for (let layer = 0; layer < 4; layer++) {
      const alpha = 0.12 + layer * 0.07
      const baseY = 150 + layer * 34
      ctx.fillStyle = layer % 2 === 0 ? `rgba(70,96,88,${alpha})` : `rgba(50,74,72,${alpha})`
      for (let i = 0; i < 16; i++) {
        const x = (i * 37 + layer * 23) % (w + 30) - 15
        const th = 70 + ((i * 53 + layer * 17) % 70)
        ctx.beginPath()
        ctx.moveTo(x, baseY - th)
        ctx.lineTo(x - 16 - layer * 3, baseY)
        ctx.lineTo(x + 16 + layer * 3, baseY)
        ctx.closePath()
        ctx.fill()
        ctx.fillRect(x - 2.5, baseY, 5, 34)
      }
    }
    for (let i = 0; i < 5; i++) {
      const mist = ctx.createLinearGradient(0, 80 + i * 46, 0, 150 + i * 46)
      mist.addColorStop(0, 'rgba(245,250,248,0)')
      mist.addColorStop(0.5, 'rgba(245,250,248,0.42)')
      mist.addColorStop(1, 'rgba(245,250,248,0)')
      ctx.fillStyle = mist
      ctx.fillRect(0, 80 + i * 46, w, 70)
    }
  } else {
    const bg = ctx.createLinearGradient(0, 0, w, h)
    bg.addColorStop(0, '#2b0a4a')
    bg.addColorStop(0.5, '#ff2e93')
    bg.addColorStop(1, '#ffb703')
    ctx.fillStyle = bg
    ctx.fillRect(0, 0, w, h)
    const shapes: [string, number, number, number, number][] = [
      ['#ffe600', 80, 90, 92, 0], ['#00d4ff', 240, 120, 76, 1], ['#7c3aed', 370, 80, 96, 2],
      ['#00e5a0', 150, 230, 84, 0], ['#ff2e93', 330, 240, 70, 1], ['#ff7a00', 440, 200, 54, 0],
    ]
    for (const [color, x, y, r, kind] of shapes) {
      ctx.fillStyle = color
      if (kind === 0) {
        ctx.beginPath(); ctx.arc(x, y, r * 0.6, 0, Math.PI * 2); ctx.fill()
      } else if (kind === 1) {
        ctx.save(); ctx.translate(x, y); ctx.rotate(0.6); ctx.fillRect(-r * 0.6, -r * 0.45, r * 1.2, r * 0.9); ctx.restore()
      } else {
        ctx.beginPath(); ctx.moveTo(x, y - r * 0.6); ctx.lineTo(x + r * 0.62, y + r * 0.5); ctx.lineTo(x - r * 0.62, y + r * 0.5); ctx.closePath(); ctx.fill()
      }
    }
  }
  const imageData = ctx.getImageData(0, 0, w, h)
  const demo = DEMOS.find(d => d.id === kind)!
  return { name: `Пример: ${demo.label}`, url: canvas.toDataURL('image/jpeg', 0.9), width: w, height: h, imageData }
}

function OptionButtons<T extends string | number>({
  label, options, value, onChange, press, idPrefix,
}: {
  label: string
  options: Option<T>[]
  value: T
  onChange: (value: T) => void
  press: (id: string, spoken: string, action: () => void) => void
  idPrefix: string
}) {
  return (
    <div className="option-group" role="group" aria-label={label}>
      {options.map(opt => {
        const selected = value === opt.value
        const spoken = `${opt.label}${opt.hint ? ': ' + opt.hint : ''}${selected ? '. Уже выбрано' : ''}`
        return (
          <button
            key={String(opt.value)}
            type="button"
            className={`option-btn${selected ? ' selected' : ''}`}
            aria-pressed={selected}
            title={opt.hint}
            onClick={() => press(`${idPrefix}-${opt.value}`, spoken, () => onChange(opt.value))}
          >
            <span>{opt.label}</span>
          </button>
        )
      })}
    </div>
  )
}

function SwitchButton({
  id, label, description, checked, onToggle, press,
}: {
  id: string
  label: string
  description: string
  checked: boolean
  onToggle: () => void
  press: (id: string, spoken: string, action: () => void) => void
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      className={`switch-row${checked ? ' on' : ''}`}
      onClick={() => press(id, `${label}: ${checked ? 'включено' : 'выключено'}. ${description}`, onToggle)}
    >
      <span className="switch-text">
        <strong>{label}</strong>
        <small>{description}</small>
      </span>
      <span className="switch-track" aria-hidden="true"><span className="switch-thumb" /></span>
    </button>
  )
}

function useMediaQuery(query: string): boolean {
  const getMatch = () => (typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(query).matches : false)
  const [matches, setMatches] = useState(getMatch)
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const mql = window.matchMedia(query)
    const onChange = () => setMatches(mql.matches)
    onChange()
    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', onChange)
      return () => mql.removeEventListener('change', onChange)
    }
    mql.addListener(onChange)
    return () => mql.removeListener(onChange)
  }, [query])
  return matches
}

/**
 * Settings block: a regular panel on desktop, a collapsible accordion on phones
 * (native <details>/<summary> — keyboard and screen-reader accessible, closed by default).
 */
function SettingsPanel({
  id, eyebrow, title, summary, collapsible, children,
}: {
  id: string
  eyebrow: string
  title: string
  summary?: string
  collapsible: boolean
  children: ReactNode
}) {
  if (!collapsible) {
    return (
      <section className="panel" aria-labelledby={`${id}-title`}>
        <div className="section-heading">
          <div>
            <p className="eyebrow">{eyebrow}</p>
            <h2 id={`${id}-title`}>{title}</h2>
          </div>
        </div>
        {children}
      </section>
    )
  }
  return (
    <details className="panel settings-acc">
      <summary className="acc-summary">
        <span className="acc-head">
          <span className="eyebrow">{eyebrow}</span>
          <span className="acc-title" id={`${id}-title`}>{title}</span>
          {summary && <span className="acc-current">{summary}</span>}
        </span>
        <span className="acc-chevron" aria-hidden="true">▾</span>
      </summary>
      <div className="acc-body">{children}</div>
    </details>
  )
}

export default function App() {
  const [theme, setTheme] = useState<'dreamcore' | 'dopamine'>('dreamcore')
  const [view, setView] = useState<View>('studio')
  const isPhone = useMediaQuery('(max-width: 860px)')

  const [photo, setPhoto] = useState<PhotoData | null>(null)
  const [scanStatus, setScanStatus] = useState<ScanStatus>('idle')
  const [scanProgress, setScanProgress] = useState(0)
  const [slices, setSlices] = useState<Slice[]>([])
  const [analysis, setAnalysis] = useState<ImageAnalysis | null>(null)

  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS)
  const [composition, setComposition] = useState<Composition | null>(null)
  const [renderStatus, setRenderStatus] = useState<'idle' | 'rendering' | 'done'>('idle')
  const [audioUrl, setAudioUrl] = useState<string | null>(null)
  const [isPlaying, setIsPlaying] = useState(false)
  const [currentTime, setCurrentTime] = useState(0)

  const [exportFormat, setExportFormat] = useState<ExportFormat>('wav')
  const [exporting, setExporting] = useState(false)
  const [exportProgress, setExportProgress] = useState<number | null>(null)
  const [exportMessage, setExportMessage] = useState('')

  const [a11yMode, setA11yMode] = useState(false)
  const [listening, setListening] = useState(false)
  const [signalsEnabled, setSignalsEnabled] = useState(true)
  const [bubblesEnabled, setBubblesEnabled] = useState(true)
  const [reduceMotion, setReduceMotion] = useState(false)
  const [highContrast, setHighContrast] = useState(false)
  const [largeCursor, setLargeCursor] = useState(false)
  const [hideDecor, setHideDecor] = useState(false)
  const [fontScale, setFontScale] = useState(100)

  const [liveMessage, setLiveMessage] = useState('')

  const audioRef = useRef<HTMLAudioElement | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const uploadSectionRef = useRef<HTMLElement | null>(null)
  const chooseButtonRef = useRef<HTMLButtonElement | null>(null)
  const scanTimerRef = useRef<number | null>(null)
  const slicesRef = useRef<Slice[]>([])
  const analyzedWithRef = useRef<{ direction: Direction; regions: Regions } | null>(null)
  const announceScanRef = useRef(false)
  const announcedMilestoneRef = useRef(-1)
  const audioUrlRef = useRef<string | null>(null)
  const photoRef = useRef<PhotoData | null>(null)
  const pcmRef = useRef<RenderedAudio | null>(null)
  const compositionRef = useRef<Composition | null>(null)
  const settingsRef = useRef(settings)
  const scanStatusRef = useRef(scanStatus)
  const listeningRef = useRef(false)
  const a11yRef = useRef(false)
  const signalsRef = useRef(true)
  const exportFormatRef = useRef<ExportFormat>('wav')
  const armedRef = useRef<{ id: string; time: number } | null>(null)
  const recognizerRef = useRef<{ start: () => boolean; stop: () => void } | null>(null)
  const handleVoicePhraseRef = useRef<(text: string) => void>(() => {})
  const actionsRef = useRef<Record<string, () => void>>({})

  a11yRef.current = a11yMode
  listeningRef.current = listening
  signalsRef.current = signalsEnabled
  settingsRef.current = settings
  scanStatusRef.current = scanStatus
  photoRef.current = photo
  compositionRef.current = composition
  exportFormatRef.current = exportFormat

  const announce = useCallback((text: string) => {
    setLiveMessage(text)
    if (a11yRef.current || listeningRef.current) speak(text)
  }, [])

  const signal = useCallback((kind: SignalKind) => {
    if (signalsRef.current) playSignal(kind)
  }, [])

  const speakSequence = useCallback((texts: string[]) => {
    const next = (i: number) => {
      if (i >= texts.length) return
      speak(texts[i], { onEnd: () => next(i + 1) })
    }
    next(0)
  }, [])

  // Theme and accessibility attributes live on <html> so the whole page, including bubbles, reacts.
  useEffect(() => {
    const root = document.documentElement
    root.dataset.theme = theme
    root.dataset.contrast = highContrast ? 'high' : 'normal'
    root.classList.toggle('reduce-motion', reduceMotion)
    root.classList.toggle('large-cursor', largeCursor)
    root.classList.toggle('hide-decor', hideDecor)
    root.style.setProperty('--font-scale', String(fontScale / 100))
  }, [theme, highContrast, reduceMotion, largeCursor, hideDecor, fontScale])

  // Two-press principle of the sound assistant: first press speaks, second press acts.
  const activate = useCallback((id: string, label: string, action: () => void) => {
    unlockAudio()
    if (!a11yRef.current) {
      action()
      return
    }
    const now = Date.now()
    const armed = armedRef.current
    if (armed && armed.id === id && now - armed.time < 8000) {
      armedRef.current = null
      if (signalsRef.current) playSignal('confirm')
      action()
    } else {
      armedRef.current = { id, time: now }
      if (signalsRef.current) playSignal('select')
      const phrase = `${label}. Нажмите ещё раз, чтобы выполнить.`
      setLiveMessage(phrase)
      speak(phrase)
    }
  }, [])

  const press = useCallback((id: string, spoken: string, action: () => void) => {
    activate(id, spoken, action)
  }, [activate])

  const loadPhotoData = useCallback((data: PhotoData, spokenText?: string) => {
    if (photoRef.current?.url.startsWith('blob:')) URL.revokeObjectURL(photoRef.current.url)
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current)
      audioUrlRef.current = null
    }
    audioRef.current?.pause()
    slicesRef.current = []
    analyzedWithRef.current = null
    announceScanRef.current = false
    announcedMilestoneRef.current = -1
    pcmRef.current = null
    setPhoto(data)
    setSlices([])
    setAnalysis(null)
    setScanStatus('idle')
    setScanProgress(0)
    setComposition(null)
    setRenderStatus('idle')
    setAudioUrl(null)
    setIsPlaying(false)
    setCurrentTime(0)
    setExportMessage('')
    setExportProgress(null)
    if (signalsRef.current) playSignal('loaded')
    announce(spokenText ?? `Фотография загружена: ${data.name}. Нажмите «Начать сканирование».`)
  }, [announce])

  const onFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    if (!file.type.startsWith('image/')) {
      signal('error')
      announce('Это не изображение. Выберите файл JPG, PNG или WebP.')
      return
    }
    try {
      const imageData = await decodeImage(file)
      loadPhotoData({ name: file.name, url: URL.createObjectURL(file), width: imageData.width, height: imageData.height, imageData })
    } catch {
      signal('error')
      announce('Не удалось открыть изображение. Попробуйте другой файл.')
    }
  }

  const onDrop = (e: DragEvent<HTMLElement>) => {
    e.preventDefault()
    const file = e.dataTransfer.files?.[0]
    if (!file) return
    if (!file.type.startsWith('image/')) {
      signal('error')
      announce('Это не изображение. Выберите файл JPG, PNG или WebP.')
      return
    }
    decodeImage(file)
      .then(imageData => loadPhotoData({ name: file.name, url: URL.createObjectURL(file), width: imageData.width, height: imageData.height, imageData }))
      .catch(() => { signal('error'); announce('Не удалось открыть изображение. Попробуйте другой файл.') })
  }

  const loadDemo = (kind: 'sunset' | 'night' | 'fog' | 'abstract') => {
    const data = buildDemo(kind)
    loadPhotoData(data, `Загружен пример: ${data.name.replace('Пример: ', '')}. Нажмите «Начать сканирование».`)
  }

  const stopScanTimer = () => {
    if (scanTimerRef.current !== null) {
      window.clearTimeout(scanTimerRef.current)
      scanTimerRef.current = null
    }
  }

  const startScan = () => {
    const currentPhoto = photoRef.current
    if (!currentPhoto) {
      signal('error')
      announce('Сначала выберите фотографию или пример.')
      return
    }
    audioRef.current?.pause()
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current)
      audioUrlRef.current = null
    }
    pcmRef.current = null
    slicesRef.current = []
    analyzedWithRef.current = null
    announcedMilestoneRef.current = -1
    announceScanRef.current = true
    setSlices([])
    setScanProgress(0)
    setAnalysis(null)
    setComposition(null)
    setAudioUrl(null)
    setIsPlaying(false)
    setCurrentTime(0)
    setExportMessage('')
    setScanStatus('scanning')
    signal('confirm')
    if (canSpeakNow()) speak('Начинаю сканирование фотографии.')
  }

  const pauseScan = () => {
    if (scanStatusRef.current === 'scanning') {
      stopScanTimer()
      setScanStatus('paused')
      signal('select')
      announce('Сканирование приостановлено. Нажмите «Продолжить», чтобы возобновить.')
    } else if (scanStatusRef.current === 'paused') {
      announce('Сканирование уже на паузе. Нажмите «Продолжить».')
    }
  }

  const resumeScan = () => {
    if (scanStatusRef.current === 'paused') {
      setScanStatus('scanning')
      signal('confirm')
      if (canSpeakNow()) speak('Продолжаю сканирование.')
    }
  }

  const canSpeakNow = () => a11yRef.current || listeningRef.current

  // Animated incremental scanning.
  useEffect(() => {
    if (scanStatus !== 'scanning' || !photo) return
    const total = settings.regions
    const direction = settings.direction
    let cancelled = false
    const step = () => {
      if (cancelled) return
      const cur = slicesRef.current
      const next = cur.slice()
      const batch = Math.max(1, Math.ceil(total / 64))
      let i = next.length
      const end = Math.min(total, i + batch)
      for (; i < end; i++) next.push(analyzeSlice(photo.imageData, i, total, direction))
      slicesRef.current = next
      setSlices(next)
      const progress = next.length / total
      setScanProgress(progress)
      if (next.length >= total) {
        const result = summarizeSlices(next, photo.imageData.width, photo.imageData.height)
        analyzedWithRef.current = { direction, regions: total }
        setAnalysis(result)
        setScanStatus('done')
        if (signalsRef.current) playSignal('analysis')
        return
      }
      const milestone = Math.floor(progress * 4)
      if (milestone > announcedMilestoneRef.current && milestone < 4) {
        announcedMilestoneRef.current = milestone
        const stage = progress < 0.25 ? 'Анализирую яркость и цвет'
          : progress < 0.5 ? 'Оцениваю перепады яркости и контраст'
          : progress < 0.75 ? 'Выделяю цветовую палитру'
          : 'Собираю музыкальный образ'
        const text = `Сканирование: ${Math.round(progress * 100)} процентов. ${stage}.`
        setLiveMessage(text)
        if (canSpeakNow()) speak(text)
      }
      scanTimerRef.current = window.setTimeout(step, 30)
    }
    scanTimerRef.current = window.setTimeout(step, 40)
    return () => {
      cancelled = true
      stopScanTimer()
    }
  }, [scanStatus, photo, settings.regions, settings.direction])

  // Instant re-analysis when scan direction or region count changes after a completed scan.
  useEffect(() => {
    if (scanStatus !== 'done' || !photo) return
    const done = analyzedWithRef.current
    if (done && done.direction === settings.direction && done.regions === settings.regions) return
    const result = analyzePixels(photo.imageData, settings.regions, settings.direction)
    slicesRef.current = result.slices
    setSlices(result.slices)
    analyzedWithRef.current = { direction: settings.direction, regions: settings.regions }
    setAnalysis(result)
    setScanProgress(1)
  }, [scanStatus, photo, settings.direction, settings.regions])

  // Compose and render audio whenever analysis or musical settings change.
  useEffect(() => {
    if (!analysis || scanStatus !== 'done') return
    let cancelled = false
    setRenderStatus('rendering')
    const timer = window.setTimeout(() => {
      if (cancelled) return
      try {
        const comp = compose(analysis, settings)
        const pcm = renderComposition(comp, settings, analysis)
        const wav = encodeWav(pcm.left, pcm.right, pcm.sampleRate)
        if (cancelled) return
        const url = URL.createObjectURL(wav)
        if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current)
        audioUrlRef.current = url
        pcmRef.current = pcm
        setAudioUrl(url)
        setComposition(comp)
        setRenderStatus('done')
        setExportMessage('')
        setExportProgress(null)
        setIsPlaying(false)
        setCurrentTime(0)
        if (signalsRef.current) playSignal('ready')
        if (a11yRef.current) {
          const names = comp.instruments.map(id => INSTRUMENT_NAMES[id].toLowerCase())
          const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} и ${names[names.length - 1]}` : names[0]
          const readyText = `Композиция готова. Длительность ${comp.duration} секунд. Инструменты: ${list}. Характер: ${comp.character}. Кнопка «Воспроизвести музыку» находится в блоке результата, кнопка «Скачать музыку» — в блоке экспорта.`
          const portrait = soundPortrait(analysis, comp)
          if (announceScanRef.current) {
            announceScanRef.current = false
            speakSequence([portrait, readyText])
          } else {
            speak(`Композиция обновлена. ${readyText}`)
          }
        } else {
          announceScanRef.current = false
        }
      } catch {
        if (signalsRef.current) playSignal('error')
        setRenderStatus('idle')
        announce('Не удалось создать композицию. Попробуйте изменить настройки.')
      }
    }, 80)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [analysis, settings, scanStatus, announce, speakSequence])

  const playMusic = () => {
    const audio = audioRef.current
    if (!audio || !audioUrlRef.current || !compositionRef.current) {
      signal('error')
      announce('Сначала выберите фотографию и запустите сканирование.')
      return
    }
    unlockAudio()
    void audio.play().then(() => {
      if (canSpeakNow()) speak('Воспроизвожу музыку.')
    }).catch(() => {
      signal('error')
      announce('Не удалось начать воспроизведение. Нажмите кнопку ещё раз.')
    })
  }

  const pauseMusic = () => {
    const audio = audioRef.current
    if (audio && !audio.paused) {
      audio.pause()
      announce('Музыка на паузе.')
    } else {
      announce('Музыка сейчас не играет.')
    }
  }

  const togglePlay = () => {
    const audio = audioRef.current
    if (!audio) return
    if (audio.paused) playMusic()
    else pauseMusic()
  }

  const downloadMusic = async () => {
    const pcm = pcmRef.current
    const comp = compositionRef.current
    if (!pcm || !comp) {
      signal('error')
      announce('Сначала создайте композицию: выберите фото и завершите сканирование.')
      return
    }
    const format = exportFormatRef.current
    setExporting(true)
    setExportProgress(format === 'mp3' ? 0 : null)
    setExportMessage(format === 'mp3' ? 'Кодирую MP3 (320 кбит/с)…' : 'Собираю WAV…')
    if (canSpeakNow()) speak(format === 'mp3' ? 'Начинаю экспорт в MP3.' : 'Начинаю экспорт в WAV.')
    try {
      await new Promise(resolve => window.setTimeout(resolve, 30))
      let blob: Blob
      if (format === 'mp3') {
        blob = await encodeMp3(pcm.left, pcm.right, {
          sampleRate: pcm.sampleRate,
          kbps: 320,
          onProgress: fraction => setExportProgress(fraction),
        })
      } else {
        blob = encodeWav(pcm.left, pcm.right, pcm.sampleRate)
      }
      const url = URL.createObjectURL(blob)
      const base = (photoRef.current?.name ?? 'photo').replace(/\.[^.]+$/, '').replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'photo'
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = `Musical Vision - ${base}.${format}`
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 8000)
      setExportProgress(1)
      const doneText = `Готово! Файл ${format.toUpperCase()} сохранён в загрузки.`
      setExportMessage(doneText)
      signal('ready')
      if (canSpeakNow()) speak(doneText)
    } catch {
      setExportMessage('Не удалось сохранить файл. Попробуйте ещё раз.')
      signal('error')
      if (canSpeakNow()) speak('Не удалось сохранить файл. Попробуйте ещё раз.')
    } finally {
      setExporting(false)
    }
  }

  const updateSetting = <K extends keyof Settings>(key: K, value: Settings[K], spoken?: string) => {
    signal('confirm')
    setSettings(prev => ({ ...prev, [key]: value }))
    if (spoken) {
      setLiveMessage(spoken)
      if (canSpeakNow()) speak(spoken)
    }
  }

  const toggleInstrument = (id: InstrumentId) => {
    signal('confirm')
    setSettings(prev => {
      let ensemble = prev.ensemble
      let list = [...prev.instruments]
      const fallback: InstrumentId = id === 'harp' ? 'theremin' : 'harp'
      if (ensemble === 'auto' || ensemble === 'full') {
        ensemble = 'duo'
        const other = list.find(x => x !== id) ?? fallback
        list = [id, other === id ? fallback : other]
      } else if (ensemble === 'solo') {
        list = [id]
      } else {
        if (list.includes(id)) {
          if (list.length > 1) list = list.filter(x => x !== id)
        } else if (list.length < 2) {
          list = [...list, id]
        } else {
          list = [list[0], id]
        }
      }
      return { ...prev, ensemble, instruments: list }
    })
    const info = INSTRUMENT_INFO.find(i => i.id === id)
    const label = info ? `${info.name}: ${info.description}` : id
    setLiveMessage(`Инструмент ${label}`)
    if (canSpeakNow()) speak(`Инструмент ${label}. Выбор обновлён.`)
  }

  const focusUpload = () => {
    uploadSectionRef.current?.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' })
    window.setTimeout(() => chooseButtonRef.current?.focus(), reduceMotion ? 0 : 350)
  }

  const goBack = () => {
    if (view === 'color') {
      setView('studio')
      if (canSpeakNow()) speak('Возвращаюсь в студию.')
      window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' })
    } else {
      window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' })
      if (canSpeakNow()) speak('Вы в начале студии.')
    }
  }

  // Voice commands are executed through the latest action map to avoid stale closures.
  actionsRef.current = {
    openUpload: () => {
      focusUpload()
      if (canSpeakNow()) speak('Открываю раздел загрузки. Нажмите «Выбрать фотографию» или перетащите файл.')
    },
    startScan: () => startScan(),
    stopScan: () => pauseScan(),
    resume: () => {
      if (scanStatusRef.current === 'paused') resumeScan()
      else if (audioRef.current && audioRef.current.paused && compositionRef.current) playMusic()
      else if (canSpeakNow()) speak('Сейчас нечего продолжать.')
    },
    play: () => playMusic(),
    pause: () => pauseMusic(),
    download: () => { void downloadMusic() },
    back: () => goBack(),
    help: () => {
      setView('color')
      window.scrollTo({ top: 0 })
      if (canSpeakNow()) speak('Открываю раздел «Цвет, который можно услышать».')
    },
  }

  const handleVoicePhrase = (text: string) => {
    const action = parseVoiceCommand(text)
    if (!action) {
      signal('error')
      if (canSpeakNow()) speak('Команда не распознана. Скажите, например: начать сканирование.')
      return
    }
    signal('select')
    if (canSpeakNow()) speak(action.spoken)
    actionsRef.current[action.type]?.()
  }
  handleVoicePhraseRef.current = handleVoicePhrase

  const toggleListening = () => {
    unlockAudio()
    if (listening) {
      recognizerRef.current?.stop()
      setListening(false)
      speak('Голосовые команды выключены.')
      return
    }
    if (!recognizerRef.current) {
      recognizerRef.current = createRecognizer(
        text => handleVoicePhraseRef.current(text),
        state => setListening(state),
      )
    }
    const ok = recognizerRef.current.start()
    if (!ok) {
      signal('error')
      const message = 'Голосовые команды не поддерживаются этим браузером. Используйте кнопки.'
      setLiveMessage(message)
      speak(message)
    } else {
      setListening(true)
      setLiveMessage('Слушаю голосовую команду.')
      speak('Слушаю. Назовите команду.')
    }
  }

  const effectiveInstruments: InstrumentId[] = composition
    ? composition.instruments
    : analysis
      ? selectInstruments(analysis, settings)
      : settings.ensemble === 'auto' || settings.ensemble === 'full'
        ? []
        : settings.instruments

  const currentSection = composition && composition.sections.find(sec => currentTime >= sec.start - 0.05 && currentTime < sec.end)?.name
  const autoSelected = settings.ensemble === 'auto' || settings.ensemble === 'full'
  const bubblesOn = bubblesEnabled && !reduceMotion

  const scanStage = scanStatus === 'scanning'
    ? scanProgress < 0.25 ? 'Анализ яркости и цвета' : scanProgress < 0.5 ? 'Оценка контраста и переходов' : scanProgress < 0.75 ? 'Сбор цветовой палитры' : 'Сборка музыкального образа'
    : scanStatus === 'paused' ? 'Сканирование на паузе' : scanStatus === 'done' ? 'Сканирование завершено' : 'Ожидание'

  return (
    <div className="app">
      <Bubbles enabled={bubblesOn} />

      <a className="skip-link" href="#studio-main">Перейти к основному содержимому</a>

      <div className="bg-decor" aria-hidden="true">
        <span className="orb orb-1" />
        <span className="orb orb-2" />
        <span className="orb orb-3" />
        <span className="orb orb-4" />
        <span className="grain" />
      </div>

      <header className="topbar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 48 48" width="44" height="44">
              <defs>
                <linearGradient id="bm" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="var(--accent-1)" />
                  <stop offset="50%" stopColor="var(--accent-2)" />
                  <stop offset="100%" stopColor="var(--accent-3)" />
                </linearGradient>
              </defs>
              <circle cx="24" cy="24" r="22" fill="url(#bm)" opacity="0.9" />
              <path d="M11 26 C14 18 17 18 20 24 C23 30 26 30 29 22 C31 17 34 18 37 24" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" />
              <circle cx="37" cy="15" r="2.6" fill="#fff" />
            </svg>
          </span>
          <div className="brand-text">
            <h1 className="brand-title">Musical Vision</h1>
            <p className="brand-tagline">Музыкальный образ твоей фотографии</p>
          </div>
        </div>

        <nav className="topnav" aria-label="Разделы приложения">
          <button
            type="button"
            className={`nav-btn${view === 'studio' ? ' active' : ''}`}
            aria-current={view === 'studio' ? 'page' : undefined}
            onClick={() => press('nav-studio', 'Студия: превращение фотографии в музыку', () => { setView('studio') })}
          >
            Студия
          </button>
          <button
            type="button"
            className={`nav-btn${view === 'color' ? ' active' : ''}`}
            aria-current={view === 'color' ? 'page' : undefined}
            onClick={() => press('nav-color', 'Цвет, который можно услышать: интерактивная справка о Скрябине и Мессиане', () => { setView('color'); window.scrollTo({ top: 0 }) })}
          >
            Цвет, который можно услышать
          </button>
        </nav>

        <div className="top-actions">
          <div className="theme-switch" role="group" aria-label="Тема оформления">
            <button
              type="button"
              className={`theme-btn${theme === 'dreamcore' ? ' active' : ''}`}
              aria-pressed={theme === 'dreamcore'}
              onClick={() => press('theme-dreamcore', 'Тема Dreamcore: пастельная, мечтательная', () => { signal('confirm'); setTheme('dreamcore') })}
            >
              ✦ Dreamcore
            </button>
            <button
              type="button"
              className={`theme-btn${theme === 'dopamine' ? ' active' : ''}`}
              aria-pressed={theme === 'dopamine'}
              onClick={() => press('theme-dopamine', 'Тема Dopamine: яркая и контрастная', () => { signal('confirm'); setTheme('dopamine') })}
            >
              ⚡ Dopamine
            </button>
          </div>
          <button
            type="button"
            className={`mic-btn${listening ? ' listening' : ''}`}
            aria-pressed={listening}
            aria-label={listening ? 'Выключить голосовые команды' : 'Включить голосовые команды'}
            title={listening ? 'Выключить голосовые команды' : 'Включить голосовые команды'}
            onClick={() => press('voice-mic', listening ? 'Голосовые команды включены. Микрофон слушает. Нажмите, чтобы выключить' : 'Голосовые команды: включить микрофон. Потребуется разрешение браузера', toggleListening)}
          >
            <span aria-hidden="true">{listening ? '●' : '🎙'}</span>
            <span className="mic-label">{listening ? 'Слушаю…' : 'Голос'}</span>
          </button>
        </div>
      </header>

      {view === 'color' ? (
        <main id="studio-main" className="page">
          <ColorMusicPage
            onBack={() => press('color-back', 'Вернуться в студию', () => { setView('studio'); window.scrollTo({ top: 0 }) })}
            speak={text => { if (canSpeakNow()) speak(text) }}
          />
        </main>
      ) : (
        <main id="studio-main" className="page studio-grid">
          <div className="col-main">
            <section className="hero">
              <p className="eyebrow">Фотография → музыка</p>
              <h2>Услышь свет, цвет и настроение своего снимка</h2>
              <p className="lead">
                Загрузите фотографию — Musical Vision прочитает её яркость, контраст, палитру и структуру,
                а затем сочинит атмосферную композицию: от вступления и темы до кульминации и завершения.
              </p>
            </section>

            <section
              className="panel upload-panel"
              ref={uploadSectionRef}
              aria-labelledby="upload-title"
            >
              <div className="section-heading">
                <div>
                  <p className="eyebrow">Шаг 1</p>
                  <h2 id="upload-title">Фотография</h2>
                </div>
                {photo && (
                  <span className="pill">{photo.width} × {photo.height} px</span>
                )}
              </div>

              <input
                ref={fileInputRef}
                id="photo-input"
                type="file"
                accept="image/*"
                className="sr-only"
                onChange={onFileChange}
                aria-label="Выбрать фотографию с устройства"
              />

              {!photo ? (
                <div
                  className="dropzone"
                  onDragOver={e => e.preventDefault()}
                  onDrop={onDrop}
                >
                  <div className="dropzone-art" aria-hidden="true">
                    <span className="drop-photo">🖼</span>
                    <span className="drop-note">♪</span>
                    <span className="drop-spark">✦</span>
                  </div>
                  <p className="dropzone-title">Перетащите фото сюда или выберите файл</p>
                  <p className="dropzone-hint">JPG, PNG, WebP. Изображение обрабатывается только в вашем браузере.</p>
                  <button
                    ref={chooseButtonRef}
                    type="button"
                    className="btn btn-primary btn-big"
                    onClick={() => press('choose-photo', 'Выбрать фотографию с устройства. Откроется диалог выбора файла', () => fileInputRef.current?.click())}
                  >
                    📷 Выбрать фотографию
                  </button>
                  <div className="demo-row">
                    <span className="demo-label decor-ornament">Нет фото под рукой? Попробуйте пример:</span>
                    <div className="demo-buttons">
                      {DEMOS.map(demo => (
                        <button
                          key={demo.id}
                          type="button"
                          className="btn btn-soft btn-small"
                          onClick={() => press(`demo-${demo.id}`, `Пример: ${demo.label}. ${demo.hint}`, () => loadDemo(demo.id))}
                        >
                          {demo.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="photo-stage">
                  <div className="photo-frame">
                    <img src={photo.url} alt={`Загруженная фотография: ${photo.name}`} className="photo-img" />
                    {scanStatus === 'scanning' && (
                      <div className={`scan-overlay dir-${settings.direction}`} aria-hidden="true">
                        <span className="scan-line" style={settings.direction === 'vertical' ? { top: `${scanProgress * 100}%` } : settings.direction === 'horizontal' ? { left: `${scanProgress * 100}%` } : { opacity: 0.35 + scanProgress * 0.6 }} />
                      </div>
                    )}
                    {scanStatus === 'done' && slices.length > 0 && (
                      <div className="slice-strip" aria-hidden="true">
                        {slices.map((s, i) => (
                          <span key={i} style={{ background: s.color, opacity: 0.55 + s.brightness * 0.45 }} />
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="photo-info">
                    <p className="photo-name">{photo.name}</p>
                    <p className="photo-desc" aria-live="off">
                      {analysis ? describePhoto(analysis) : scanStatus === 'scanning' || scanStatus === 'paused' ? `${scanStage} — ${Math.round(scanProgress * 100)}%` : 'Фотография готова к сканированию.'}
                    </p>
                    <div className="photo-actions">
                      <button
                        type="button"
                        className="btn btn-soft"
                        onClick={() => press('choose-another', 'Выбрать другое фото', () => fileInputRef.current?.click())}
                      >
                        🔄 Другое фото
                      </button>
                      {(scanStatus === 'idle' || scanStatus === 'done') && (
                        <button
                          type="button"
                          className="btn btn-primary"
                          onClick={() => press('start-scan-photo', scanStatus === 'done' ? 'Начать сканирование заново' : 'Начать сканирование фотографии', startScan)}
                        >
                          ✨ {scanStatus === 'done' ? 'Сканировать заново' : 'Начать сканирование'}
                        </button>
                      )}
                      {scanStatus === 'scanning' && (
                        <button type="button" className="btn btn-soft" onClick={() => press('pause-scan', 'Остановить сканирование', pauseScan)}>
                          ⏸ Остановить
                        </button>
                      )}
                      {scanStatus === 'paused' && (
                        <button type="button" className="btn btn-primary" onClick={() => press('resume-scan', 'Продолжить сканирование', resumeScan)}>
                          ▶ Продолжить
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {photo && scanStatus !== 'idle' && (
                <div className="scan-progress-block">
                  <div className="progress-head">
                    <span>{scanStage}</span>
                    <strong>{Math.round(scanProgress * 100)}%</strong>
                  </div>
                  <div
                    className="progress-track"
                    role="progressbar"
                    aria-label="Прогресс сканирования"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(scanProgress * 100)}
                  >
                    <div className="progress-fill" style={{ width: `${Math.round(scanProgress * 100)}%` }} />
                  </div>
                  {scanStatus === 'scanning' && slices.length > 0 && (
                    <div className="live-stats">
                      <span>Участок {slices.length} из {settings.regions}</span>
                      <span>Яркость {(slices[slices.length - 1].brightness * 100).toFixed(0)}%</span>
                      <span>Контраст {(slices[slices.length - 1].contrast * 100).toFixed(0)}%</span>
                      <span className="live-swatch" style={{ background: slices[slices.length - 1].color }} aria-hidden="true" />
                    </div>
                  )}
                </div>
              )}
            </section>

            {(renderStatus === 'rendering' || composition) && (
              <section className="panel result-panel" aria-labelledby="result-title">
                <div className="section-heading">
                  <div>
                    <p className="eyebrow">Результат</p>
                    <h2 id="result-title">Ваша композиция</h2>
                  </div>
                  {composition && <span className="pill pill-glow">{SECTION_NAMES[currentSection ?? 'theme']}</span>}
                </div>

                {renderStatus === 'rendering' && !composition && (
                  <div className="rendering-note">
                    <span className="eq" aria-hidden="true"><i /><i /><i /><i /><i /></span>
                    Создаю композицию из вашей фотографии…
                  </div>
                )}

                {composition && analysis && (
                  <>
                    {renderStatus === 'rendering' && (
                      <div className="rendering-note small"><span className="eq" aria-hidden="true"><i /><i /><i /><i /><i /></span> Обновляю композицию…</div>
                    )}
                    <p className="sound-portrait">{soundPortrait(analysis, composition)}</p>

                    <div className="chips">
                      <span className="chip">🎼 {composition.scale}</span>
                      <span className="chip">🎨 {composition.colorSystem === 'scriabin' ? 'Скрябин' : composition.colorSystem === 'messiaen' ? 'Мессиан' : 'Синтез'}</span>
                      <span className="chip">⏱ {composition.tempo} уд/мин</span>
                      <span className="chip">🎹 {composition.instruments.map(id => INSTRUMENT_NAMES[id]).join(', ')}</span>
                      <span className="chip">💫 {composition.character}</span>
                      <span className="chip">{composition.stereo ? '🎧 Пространственное стерео' : '🔊 Обычное звучание'}</span>
                    </div>

                    <div className="timeline" aria-label="Структура композиции: вступление, основная тема, развитие, кульминация, завершение">
                      {composition.sections.map(sec => {
                        const width = ((sec.end - sec.start) / composition.duration) * 100
                        const active = currentSection === sec.name
                        return (
                          <div
                            key={sec.name}
                            className={`timeline-seg seg-${sec.name}${active ? ' active' : ''}`}
                            style={{ width: `${width}%` }}
                            title={`${SECTION_NAMES[sec.name]}: ${formatTime(sec.start)} — ${formatTime(sec.end)}`}
                          >
                            <span>{SECTION_NAMES[sec.name]}</span>
                          </div>
                        )
                      })}
                    </div>

                    <Visualizer audioRef={audioRef} playing={isPlaying && !reduceMotion} theme={theme} />

                    <div className="player">
                      <button
                        type="button"
                        className="btn btn-primary btn-big play-btn"
                        aria-label={isPlaying ? 'Поставить музыку на паузу' : 'Воспроизвести музыку'}
                        onClick={() => press('player-toggle', isPlaying ? 'Поставить музыку на паузу' : 'Воспроизвести музыку', togglePlay)}
                      >
                        {isPlaying ? '⏸ Пауза' : '▶ Воспроизвести музыку'}
                      </button>
                      <div className="player-timeline">
                        <span className="time-label" aria-hidden="true">{formatTime(currentTime)}</span>
                        <input
                          type="range"
                          className="seek"
                          min={0}
                          max={composition.duration}
                          step={0.1}
                          value={Math.min(currentTime, composition.duration)}
                          aria-label={`Позиция воспроизведения: ${formatTime(currentTime)} из ${formatTime(composition.duration)}`}
                          onChange={e => {
                            const t = Number(e.target.value)
                            if (audioRef.current) audioRef.current.currentTime = t
                            setCurrentTime(t)
                          }}
                        />
                        <span className="time-label" aria-hidden="true">{formatTime(composition.duration)}</span>
                      </div>
                    </div>
                    <p className="headphones-hint decor-ornament">🎧 Лучше всего слушать в наушниках — стереопанорама следует за положением участков фотографии.</p>

                    <details className="structure-details">
                      <summary>Как построена композиция</summary>
                      <ul>
                        {composition.sections.map(sec => (
                          <li key={sec.name}>
                            <strong>{SECTION_NAMES[sec.name]}</strong> — {formatTime(sec.start)}–{formatTime(sec.end)}
                            {sec.name === 'climax' ? ': самые контрастные и насыщенные участки снимка' : ''}
                          </li>
                        ))}
                      </ul>
                      <p>Гармония: {composition.harmony.slice(0, 6).join(' · ')}{composition.harmony.length > 6 ? ' …' : ''}</p>
                    </details>
                  </>
                )}
              </section>
            )}

            {composition && (
              <section className="panel export-panel" aria-labelledby="export-title">
                <div className="section-heading">
                  <div>
                    <p className="eyebrow">Шаг 3</p>
                    <h2 id="export-title">Экспорт</h2>
                  </div>
                  <span className="pill">Стерео · 44.1 кГц</span>
                </div>
                <OptionButtons
                  label="Формат экспорта"
                  idPrefix="format"
                  value={exportFormat}
                  options={[
                    { value: 'wav', label: 'WAV', hint: 'несжатый, 16 бит, 44.1 кГц, стерео — максимальное качество' },
                    { value: 'mp3', label: 'MP3 · 320 кбит/с', hint: 'реальное кодирование MP3, стерео, 320 кбит/с' },
                  ]}
                  onChange={v => { signal('confirm'); setExportFormat(v); setLiveMessage(`Формат экспорта: ${v === 'wav' ? 'WAV' : 'MP3 320 кбит/с'}`); if (canSpeakNow()) speak(`Формат экспорта: ${v === 'wav' ? 'WAV' : 'MP3, 320 килобит в секунду'}`) }}
                  press={press}
                />
                <p className="export-hint">
                  {exportFormat === 'wav'
                    ? 'WAV — несжатый высококачественный звук без потерь. Файл можно открыть в любом аудиоредакторе.'
                    : 'MP3 кодируется по-настоящему (LAME, 320 кбит/с, стерео) — занимает меньше места и подходит для прослушивания где угодно.'}
                </p>
                <button
                  type="button"
                  className="btn btn-primary btn-big"
                  disabled={exporting}
                  onClick={() => press('download-music', `Скачать музыку в формате ${exportFormat === 'wav' ? 'WAV' : 'MP3 320 килобит в секунду'}`, () => { void downloadMusic() })}
                >
                  {exporting ? '⏳ Сохраняю…' : `⬇ Скачать музыку (${exportFormat === 'wav' ? 'WAV' : 'MP3'})`}
                </button>
                {exporting && exportProgress !== null && (
                  <div className="progress-track export-progress" role="progressbar" aria-label="Прогресс экспорта" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(exportProgress * 100)}>
                    <div className="progress-fill" style={{ width: `${Math.round(exportProgress * 100)}%` }} />
                  </div>
                )}
                {exportMessage && <p className="export-message" role="status">{exportMessage}</p>}
              </section>
            )}
          </div>

          <aside className="col-settings" aria-label="Настройки">
            {isPhone && (
              <p className="settings-mobile-hint">Настройки собраны в раскрывающиеся разделы — нажмите на нужный, чтобы открыть его.</p>
            )}

            <SettingsPanel
              id="scan-settings"
              eyebrow="Шаг 2"
              title="Сканирование"
              summary={`${DIRECTIONS.find(d => d.value === settings.direction)?.label} · ${REGION_OPTIONS.find(r => r.value === settings.regions)?.label}`}
              collapsible={isPhone}
            >
              <label className="field-label" id="dir-label">Направление</label>
              <OptionButtons
                label="Направление сканирования"
                idPrefix="direction"
                value={settings.direction}
                options={DIRECTIONS}
                onChange={v => updateSetting('direction', v, `Направление сканирования: ${DIRECTIONS.find(d => d.value === v)?.label}.`)}
                press={press}
              />
              <label className="field-label" id="regions-label">Детализация</label>
              <OptionButtons
                label="Количество участков"
                idPrefix="regions"
                value={settings.regions}
                options={REGION_OPTIONS}
                onChange={v => updateSetting('regions', v, `Детализация: ${v} участков.`)}
                press={press}
              />
            </SettingsPanel>

            <SettingsPanel
              id="color-settings"
              eyebrow="Цвет и гармония"
              title="Цветомузыка"
              summary={COLOR_SYSTEMS.find(c => c.value === settings.colorSystem)?.label}
              collapsible={isPhone}
            >
              <OptionButtons
                label="Режим цветомузыки"
                idPrefix="color-system"
                value={settings.colorSystem}
                options={COLOR_SYSTEMS}
                onChange={v => updateSetting('colorSystem', v, `Режим цветомузыки: ${COLOR_SYSTEMS.find(c => c.value === v)?.label}.`)}
                press={press}
              />
              <p className="field-hint">{COLOR_SYSTEMS.find(c => c.value === settings.colorSystem)?.hint}. Цвет задаёт гармоническую основу, а яркость и структура — развитие мелодии.</p>
              <button
                type="button"
                className="btn btn-soft btn-small"
                onClick={() => press('open-color-help', 'Открыть интерактивную справку «Цвет, который можно услышать»', () => { setView('color'); window.scrollTo({ top: 0 }) })}
              >
                ✦ Цвет, который можно услышать
              </button>
            </SettingsPanel>

            <SettingsPanel
              id="expr-settings"
              eyebrow="Яркость и динамика"
              title="Выразительность"
              summary={EXPRESSIONS.find(e => e.value === settings.expression)?.label}
              collapsible={isPhone}
            >
              <OptionButtons
                label="Выразительность яркости"
                idPrefix="expression"
                value={settings.expression}
                options={EXPRESSIONS}
                onChange={v => updateSetting('expression', v, `Выразительность: ${EXPRESSIONS.find(e => e.value === v)?.label}.`)}
                press={press}
              />
              <p className="field-hint">
                Светлые участки звучат выше, тёмные — ниже и глубже. Резкие перепады яркости дают акценты,
                плавные градиенты — плавное развитие, повторяющиеся структуры — узнаваемые мотивы.
              </p>
            </SettingsPanel>

            <SettingsPanel
              id="inst-settings"
              eyebrow="Тембры"
              title="Инструменты"
              summary={ENSEMBLES.find(e => e.value === settings.ensemble)?.label}
              collapsible={isPhone}
            >
              <OptionButtons
                label="Состав ансамбля"
                idPrefix="ensemble"
                value={settings.ensemble}
                options={ENSEMBLES}
                onChange={v => updateSetting('ensemble', v, `Состав: ${ENSEMBLES.find(e => e.value === v)?.label}.`)}
                press={press}
              />
              <p className="field-hint">
                {autoSelected
                  ? 'Автоподбор или полный ансамбль: состав определяется автоматически. Нажмите на инструмент, чтобы выбрать его вручную.'
                  : 'Нажмите на инструменты, чтобы выбрать один основной или два основных тембра.'}
              </p>
              <div className="instrument-grid" role="group" aria-label="Инструменты">
                {INSTRUMENT_INFO.map(inst => {
                  const active = effectiveInstruments.includes(inst.id)
                  const spoken = `${inst.name}: ${inst.role}. ${inst.description}${active ? '. Выбран' : ''}`
                  return (
                    <button
                      key={inst.id}
                      type="button"
                      className={`instrument-btn${active ? ' active' : ''}`}
                      aria-pressed={active}
                      onClick={() => press(`instrument-${inst.id}`, spoken, () => toggleInstrument(inst.id))}
                    >
                      <span className="inst-icon" aria-hidden="true">{instrumentGlyph(inst.id)}</span>
                      <span className="inst-text">
                        <strong>{inst.name}</strong>
                        <small>{inst.role}</small>
                      </span>
                      {active && <span className="inst-check" aria-hidden="true">✓</span>}
                    </button>
                  )
                })}
              </div>
              <p className="field-hint small">Тембры создаются физическим моделированием струн и духовых прямо в браузере — без внешних семплов и без универсального синтезатора.</p>
            </SettingsPanel>

            <SettingsPanel
              id="sound-settings"
              eyebrow="Звучание"
              title="Стиль и стерео"
              summary={`${STYLES.find(st => st.value === settings.style)?.label} · ${settings.duration} с · ${settings.stereo ? 'стерео' : 'обычное'}`}
              collapsible={isPhone}
            >
              <label className="field-label">Настроение</label>
              <OptionButtons
                label="Стиль композиции"
                idPrefix="style"
                value={settings.style}
                options={STYLES}
                onChange={v => updateSetting('style', v, `Стиль: ${STYLES.find(st => st.value === v)?.label}.`)}
                press={press}
              />
              <label className="field-label">Длительность</label>
              <OptionButtons
                label="Длительность композиции"
                idPrefix="duration"
                value={settings.duration}
                options={DURATION_OPTIONS}
                onChange={v => updateSetting('duration', v, `Длительность: ${v} секунд.`)}
                press={press}
              />
              <label className="field-label">Звуковая сцена</label>
              <OptionButtons
                label="Режим стерео"
                idPrefix="stereo"
                value={settings.stereo ? 'spatial' : 'normal'}
                options={[
                  { value: 'normal', label: 'Обычное звучание', hint: 'монофоническая сцена без панорамирования' },
                  { value: 'spatial', label: 'Пространственное стерео', hint: 'мелодия в центре, атмосфера широкая, панорама следует за фото' },
                ]}
                onChange={v => updateSetting('stereo', v === 'spatial', `Звуковая сцена: ${v === 'spatial' ? 'пространственное стерео' : 'обычное звучание'}.`)}
                press={press}
              />
              <p className="field-hint">В пространственном стерео мелодия и бас находятся в центре, дополнительные элементы — левее и правее, а горизонтальное положение участка фото мягко управляет панорамой.</p>
            </SettingsPanel>

            <SettingsPanel
              id="a11y-settings"
              eyebrow="Доступность"
              title="Звуковой помощник и комфорт"
              summary={`Шрифт ${fontScale}%${highContrast ? ' · контраст' : ''}${a11yMode ? ' · помощник' : ''}${reduceMotion ? ' · без анимаций' : ''}`}
              collapsible={isPhone}
            >
              <SwitchButton
                id="a11y-mode"
                label="Звуковой помощник"
                description="Озвучивание элементов и принцип двух нажатий: первое — рассказывает, второе — выполняет."
                checked={a11yMode}
                onToggle={() => {
                  setA11yMode(v => !v)
                  const next = !a11yMode
                  signal(next ? 'confirm' : 'select')
                  const text = next ? 'Звуковой помощник включён. Первое нажатие озвучивает элемент, второе выполняет действие.' : 'Звуковой помощник выключен.'
                  setLiveMessage(text)
                  if (next) speak(text)
                  else stopSpeaking()
                }}
                press={press}
              />

              <div className="voice-box">
                <div className="voice-head">
                  <strong>Голосовые команды</strong>
                  <button
                    type="button"
                    className={`btn btn-small ${listening ? 'btn-danger' : 'btn-soft'}`}
                    aria-pressed={listening}
                    onClick={() => press('voice-toggle', listening ? 'Выключить микрофон и голосовые команды' : 'Включить голосовые команды. Микрофон запросит разрешение', toggleListening)}
                  >
                    {listening ? '■ Выключить микрофон' : '🎙 Включить микрофон'}
                  </button>
                </div>
                <p className="field-hint small">Микрофон включается только по вашему нажатию и после разрешения браузера. Команды:</p>
                <ul className="voice-list">
                  {VOICE_COMMANDS.map(cmd => (
                    <li key={cmd.phrase}><strong>«{cmd.phrase}»</strong> — {cmd.hint}</li>
                  ))}
                </ul>
              </div>

              <div className="switch-list">
                <SwitchButton id="signals" label="Звуковые сигналы" description="Короткие различимые сигналы выбора, загрузки, ошибки и готовности." checked={signalsEnabled} onToggle={() => setSignalsEnabled(v => !v)} press={press} />
                <SwitchButton id="bubbles" label="Мыльные пузыри" description="Радужные пузыри на фоне; лопаются при приближении курсора. Не перекрывают кнопки и текст." checked={bubblesEnabled} onToggle={() => setBubblesEnabled(v => !v)} press={press} />
                <SwitchButton id="reduce-motion" label="Уменьшить анимации" description="Отключает пузыри, плавающие элементы и пульсации." checked={reduceMotion} onToggle={() => setReduceMotion(v => !v)} press={press} />
                <SwitchButton id="contrast" label="Высокий контраст" description="Усиливает контраст текста, границ и кнопок." checked={highContrast} onToggle={() => setHighContrast(v => !v)} press={press} />
                <SwitchButton id="cursor" label="Крупный указатель" description="Увеличивает курсор мыши для удобства." checked={largeCursor} onToggle={() => setLargeCursor(v => !v)} press={press} />
                <SwitchButton id="hide-decor" label="Скрыть декор" description="Убирает мелкие декоративные надписи и фоновые орнаменты." checked={hideDecor} onToggle={() => setHideDecor(v => !v)} press={press} />
              </div>

              <label className="field-label" id="font-scale-label">Размер текста и интерфейса</label>
              <OptionButtons
                label="Размер текста"
                idPrefix="font-scale"
                value={fontScale}
                options={FONT_SCALES.map(v => ({ value: v, label: `${v}%` }))}
                onChange={v => { signal('confirm'); setFontScale(v); setLiveMessage(`Размер текста: ${v} процентов.`); if (canSpeakNow()) speak(`Размер текста: ${v} процентов.`) }}
                press={press}
              />
              <button
                type="button"
                className="btn btn-soft btn-small"
                onClick={() => press('low-vision-preset', 'Режим для слабовидящих: крупный текст 150 процентов, высокий контраст, крупный указатель, без анимаций и декора', () => {
                  signal('confirm')
                  setFontScale(150)
                  setHighContrast(true)
                  setLargeCursor(true)
                  setHideDecor(true)
                  setReduceMotion(true)
                  const text = 'Включён режим для слабовидящих: текст 150 процентов, высокий контраст, крупный указатель, анимации и декор отключены.'
                  setLiveMessage(text)
                  if (canSpeakNow()) speak(text)
                })}
              >
                👁 Режим для слабовидящих
              </button>
              <p className="field-hint small">Приложение совместимо с экранными дикторами (TalkBack, VoiceOver, NVDA): у кнопок есть понятные имена и состояния, порядок фокуса логичен, все действия доступны с клавиатуры.</p>
            </SettingsPanel>

            <SettingsPanel
              id="theme-settings"
              eyebrow="Оформление"
              title="Тема"
              summary={theme === 'dreamcore' ? 'Dreamcore' : 'Dopamine'}
              collapsible={isPhone}
            >
              <OptionButtons
                label="Тема оформления"
                idPrefix="theme-option"
                value={theme}
                options={[
                  { value: 'dreamcore', label: 'Dreamcore', hint: 'пастельные пыльно-розовые, лавандовые и мятные оттенки, мягкий туман' },
                  { value: 'dopamine', label: 'Dopamine', hint: 'яркие фиолетовые, электрические синие и лимонно-жёлтые акценты' },
                ]}
                onChange={v => { signal('confirm'); setTheme(v); setLiveMessage(`Тема оформления: ${v === 'dreamcore' ? 'Dreamcore' : 'Dopamine'}. Музыкальный алгоритм не меняется.`); if (canSpeakNow()) speak(`Тема: ${v === 'dreamcore' ? 'Dreamcore' : 'Dopamine'}.` ) }}
                press={press}
              />
              <p className="field-hint">Тема меняет только внешний вид и не влияет на музыкальный алгоритм.</p>
            </SettingsPanel>
          </aside>
        </main>
      )}

      <footer className="footer">
        <p>Musical Vision · музыка рождается из реальных пикселей вашей фотографии · всё считается локально в браузере</p>
      </footer>

      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">{liveMessage}</div>

      <audio
        ref={audioRef}
        src={audioUrl ?? undefined}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onEnded={() => { setIsPlaying(false); setCurrentTime(0); if (canSpeakNow()) speak('Композиция завершена.') }}
        onTimeUpdate={e => setCurrentTime(e.currentTarget.currentTime)}
        preload="auto"
      />
    </div>
  )
}

function instrumentGlyph(id: InstrumentId): string {
  switch (id) {
    case 'harp': return '🪕'
    case 'guitar': return '🎸'
    case 'flute': return '🪈'
    case 'clarinet': return '🎷'
    case 'saxophone': return '🎷'
    case 'trumpet': return '🎺'
    case 'stylophone': return '🎛'
    case 'theremin': return '📡'
  }
}

// Keep tree-shaking honest: SCRIABIN_TABLE is re-exported for tests and documentation.
void SCRIABIN_TABLE
