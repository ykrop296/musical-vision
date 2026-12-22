import { useCallback, useEffect, useRef, useState } from 'react'
import { Activity, ArrowLeft, ArrowRight, AudioLines, Check, ChevronDown, Download, Eye, FileImage, Headphones, ImagePlus, Info, Maximize2, Menu, Music2, Pause, Play, RotateCcw, Settings2, Sparkles, Square, UploadCloud, Volume2, VolumeX, X } from 'lucide-react'
import { analyzePixels, analyzeSlice, summarizeSlices, decodeImage, scanCoordinates, type ImageAnalysis, type Slice } from './lib/image'
import { compose, renderWav, type Composition, type Settings } from './lib/music'

type Page = 'home' | 'upload' | 'settings' | 'scan' | 'result' | 'about'
type Portrait = { name: string; url: string; pixels: ImageData; analysis: ImageAnalysis; composition?: Composition; wav?: string; settings?: Settings }
type ReadyPortrait = Portrait & { composition: Composition; wav: string }
const initial: Settings = { direction: 'horizontal', style: 'ambient', instrument: 'synth', duration: 30, regions: 64 }
const directionNames = { horizontal: 'Горизонтальное', vertical: 'Вертикальное', spiral: 'Спиральное' }
const styleNames = { calm: 'Спокойный', ambient: 'Атмосферный', electronic: 'Электронный', classical: 'Классический', experimental: 'Экспериментальный' }
const instrumentNames = { piano: 'Фортепиано', synth: 'Синтезатор', bells: 'Колокольчики', electronic: 'Электронный звук' }
const formatTime = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`

function description(a: ImageAnalysis, s: Settings) {
  const light = a.brightness > 0.6 ? 'светлая' : a.brightness < 0.35 ? 'тёмная' : 'умеренно освещённая'
  const palette = a.saturation < 0.18 ? 'приглушённая' : a.warmth > 0.55 ? 'тёплая' : 'холодная'
  const rhythm = a.edges > 0.23 ? 'ритмически насыщенной' : 'плавной'
  const dynamics = a.contrast > 0.3 ? 'заметными динамическими акцентами' : 'ровной динамикой'
  return `Фотография ${light}, с ${palette} палитрой. Цвет определил музыкальную гамму, яркость — высоту нот, а перепады между участками сделали мелодию ${rhythm}. Контраст управляет громкостью: композиция отличается ${dynamics}. Звучание: ${instrumentNames[s.instrument].toLowerCase()}.`
}

function Waveform({ active = false, bars = 88, seed = 0 }: { active?: boolean; bars?: number; seed?: number }) {
  return <div className={`waveform ${active ? 'waveform-active' : ''}`} aria-hidden="true">{Array.from({ length: bars }, (_, i) => {
    const v = Math.abs(Math.sin(i * 0.53 + seed) * Math.cos(i * 0.113 + seed) + Math.sin(i * 0.19 + 1.2) * 0.32)
    return <span key={i} style={{ height: `${Math.round(13 + v * 75)}%`, animationDelay: `${(i % 14) * 55}ms` }} />
  })}</div>
}

function ScanImage({ url, progress, direction, className = '' }: { url: string; progress: number; direction: Settings['direction']; className?: string }) {
  const [x, y] = scanCoordinates(progress, direction)
  return <div className={`scan-image ${className}`}>
    <img src={url} alt="Загруженная фотография" />
    {direction === 'spiral' ? <div className="scan-orb" style={{ left: `${x * 100}%`, top: `${y * 100}%` }} /> : <div className={`scan-line ${direction}`} style={direction === 'horizontal' ? { left: `${progress * 100}%` } : { top: `${progress * 100}%` }} />}
    <span className="scan-corner top-left" /><span className="scan-corner top-right" /><span className="scan-corner bottom-left" /><span className="scan-corner bottom-right" />
  </div>
}

function SelectField<T extends string | number>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return <label className="field"><span>{label}</span><span className="select-wrap"><select value={value} onChange={e => onChange(options.find(o => String(o.value) === e.target.value)!.value)}>{options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</select><ChevronDown size={18} aria-hidden="true" /></span></label>
}

function App() {
  const [page, setPage] = useState<Page>('home')
  const [portrait, setPortrait] = useState<Portrait | null>(null)
  const [comparison, setComparison] = useState<Portrait | null>(null)
  const [settings, setSettings] = useState<Settings>(initial)
  const [progress, setProgress] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [time, setTime] = useState(0)
  const [volume, setVolume] = useState(0.8)
  const [voice, setVoice] = useState(false)
  const [largeText, setLargeText] = useState(false)
  const [highContrast, setHighContrast] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [menu, setMenu] = useState(false)
  const [announcement, setAnnouncement] = useState('')
  const [openPicker, setOpenPicker] = useState(false)
  const audio = useRef<HTMLAudioElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const compareRef = useRef<HTMLInputElement>(null)
  const portraitRef = useRef<Portrait | null>(null)
  const comparePortraitRef = useRef<Portrait | null>(null)
  const scanRun = useRef(0)

  useEffect(() => { portraitRef.current = portrait; comparePortraitRef.current = comparison }, [portrait, comparison])
  useEffect(() => { if (page === 'upload' && openPicker) { fileRef.current?.click(); setOpenPicker(false) } }, [page, openPicker])
  useEffect(() => () => { if (portraitRef.current) { URL.revokeObjectURL(portraitRef.current.url); if (portraitRef.current.wav) URL.revokeObjectURL(portraitRef.current.wav) } if (comparePortraitRef.current) { URL.revokeObjectURL(comparePortraitRef.current.url); if (comparePortraitRef.current.wav) URL.revokeObjectURL(comparePortraitRef.current.wav) } }, [])
  const announce = useCallback((message: string) => {
    setAnnouncement(message)
    if (voice && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel()
      const utterance = new SpeechSynthesisUtterance(message)
      utterance.lang = 'ru-RU'; utterance.rate = 1
      window.speechSynthesis.speak(utterance)
    }
  }, [voice])
  const navigate = (next: Page) => {
    scanRun.current++
    audio.current?.pause(); setPlaying(false); setTime(0)
    setPage(next); setMenu(false); setError('')
    announce(({ home: 'Главная страница', upload: 'Загрузка фотографии', settings: 'Настройки звучания', scan: 'Сканирование фотографии', result: 'Звуковой портрет изображения', about: 'О проекте Musical Vision' })[next])
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }
  const applySettings = (update: Partial<Settings>) => { setSettings(current => ({ ...current, ...update })); if (portrait?.wav) { URL.revokeObjectURL(portrait.wav); setPortrait({ ...portrait, composition: undefined, wav: undefined }) } }

  const load = async (file?: File, compare = false) => {
    if (!file) return
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) { setError('Поддерживаются только изображения JPG, PNG и WEBP.'); return }
    if (file.size > 25 * 1024 * 1024) { setError('Изображение слишком большое. Максимальный размер — 25 МБ.'); return }
    setBusy(true); setError('')
    try {
      const pixels = await decodeImage(file)
      const analysis = analyzePixels(pixels, settings.regions, settings.direction)
      const url = URL.createObjectURL(file)
      const item = { name: file.name, pixels, analysis, url }
      if (compare) { if (comparison) { URL.revokeObjectURL(comparison.url); if (comparison.wav) URL.revokeObjectURL(comparison.wav) } setComparison(item); announce('Вторая фотография загружена для сравнения') }
      else { scanRun.current++; if (portrait) { URL.revokeObjectURL(portrait.url); if (portrait.wav) URL.revokeObjectURL(portrait.wav) } setPortrait(item); setComparison(null); setProgress(0); setPage('upload'); announce('Фотография успешно загружена. Предварительный анализ завершён.') }
    } catch { setError('Не удалось прочитать изображение. Попробуйте другой файл.') }
    finally { setBusy(false) }
  }

  const startScan = async () => {
    if (!portrait) return
    const run = ++scanRun.current
    setPage('scan'); setProgress(0); setError('')
    announce('Начинается анализ изображения')
    // Each frame processes only the strips crossed by the line; these exact strips become the music.
    const slices: Slice[] = []
    const start = performance.now(), duration = 4800
    let halfway = false
    const tick = async (now: number) => {
      if (scanRun.current !== run) return
      const p = Math.min(1, (now - start) / duration)
      const target = Math.min(settings.regions, Math.floor(p * settings.regions))
      while (slices.length < target) slices.push(analyzeSlice(portrait.pixels, slices.length, settings.regions, settings.direction))
      setProgress(p)
      if (p < 1) { if (p >= 0.5 && !halfway) { halfway = true; announce('Сканирование завершено на 50 процентов') } requestAnimationFrame(tick); return }
      try {
        // Yield to let the completion frame paint before CPU-bound PCM rendering.
        await new Promise(resolve => setTimeout(resolve, 30))
        if (scanRun.current !== run) return
        const analyzed = summarizeSlices(slices, portrait.pixels.width, portrait.pixels.height)
        const composition = compose(analyzed, settings)
        const wav = URL.createObjectURL(renderWav(composition, settings, analyzed))
        if (scanRun.current !== run) { URL.revokeObjectURL(wav); return }
        setPortrait(current => current && { ...current, analysis: analyzed, composition, wav, settings: { ...settings } })
        setPage('result'); announce('Музыкальная композиция готова')
      } catch { setPage('settings'); setError('Не удалось создать аудиофайл. Попробуйте уменьшить длительность.') }
    }
    requestAnimationFrame(tick)
  }

  const result: ReadyPortrait | null = portrait?.composition && portrait?.wav ? portrait as ReadyPortrait : null
  const play = async () => {
    if (!audio.current) return
    if (playing) { audio.current.pause(); setPlaying(false) }
    else try { await audio.current.play(); setPlaying(true) } catch { setError('Браузер не разрешил воспроизведение. Попробуйте ещё раз.') }
  }
  const download = (item: Portrait) => {
    if (!item.wav) return
    const link = document.createElement('a'); link.href = item.wav; link.download = `musical-vision-${item.name.replace(/\.[^.]+$/, '').replace(/[^a-zа-яё0-9_-]/gi, '-').slice(0, 50)}.wav`; link.click()
  }
  const compare = async () => {
    if (!comparison) return
    setBusy(true)
    try {
      const a = analyzePixels(comparison.pixels, settings.regions, settings.direction)
      const c = compose(a, settings)
      const wav = URL.createObjectURL(renderWav(c, settings, a))
      if (comparison.wav) URL.revokeObjectURL(comparison.wav)
      setComparison({ ...comparison, analysis: a, composition: c, settings: { ...settings }, wav })
      announce('Вторая композиция готова для сравнения')
    } catch { setError('Не удалось создать вторую композицию.') }
    finally { setBusy(false) }
  }

  return <div className={`app ${largeText ? 'large-text' : ''} ${highContrast ? 'high-contrast' : ''}`}>
    <div className="ambient ambient-a" /><div className="ambient ambient-b" />
    <header className="header shell">
      <button className="brand" onClick={() => navigate('home')} aria-label="Musical Vision — на главную"><span className="brand-icon"><AudioLines size={23} strokeWidth={2.5} /></span><span>musical<span className="brand-strong">vision</span><span className="brand-dot">.</span></span></button>
      <nav className={`nav ${menu ? 'nav-open' : ''}`} aria-label="Основная навигация"><button className={page === 'home' ? 'current' : ''} onClick={() => navigate('home')}>Главная</button><button className={page === 'upload' || page === 'settings' || page === 'scan' || page === 'result' ? 'current' : ''} onClick={() => navigate(portrait ? 'upload' : 'home')}>Студия</button><button className={page === 'about' ? 'current' : ''} onClick={() => navigate('about')}>О проекте</button></nav>
      <div className="header-actions"><button className="accessibility" aria-label={voice ? 'Отключить голосовые подсказки' : 'Включить голосовые подсказки'} title="Голосовые подсказки" aria-pressed={voice} onClick={() => { if (voice) window.speechSynthesis?.cancel(); setVoice(!voice) }}>{voice ? <Volume2 size={19} /> : <VolumeX size={19} />}</button><button className="accessibility text-size" aria-label="Увеличить размер текста" aria-pressed={largeText} onClick={() => setLargeText(!largeText)}>Аа</button><button className="accessibility" aria-label="Режим высокой контрастности" aria-pressed={highContrast} onClick={() => setHighContrast(!highContrast)}><Eye size={19} /></button><button className="top-cta" onClick={() => navigate(portrait ? 'upload' : 'upload')}>Открыть студию <ArrowRight size={16} /></button><button className="mobile-menu icon-button" aria-label="Открыть меню" aria-expanded={menu} onClick={() => setMenu(!menu)}><Menu size={23} /></button></div>
    </header>
    <main id="main"><div className="sr-only" role="status" aria-live="polite">{announcement}</div>{error && <div className="error shell" role="alert">{error}<button aria-label="Закрыть сообщение" onClick={() => setError('')}><X size={16} /></button></div>}
      {page === 'home' && <>
        <section className="hero shell"><div className="hero-copy"><div className="eyebrow"><span className="pulse-dot" /> ИЗОБРАЖЕНИЕ → ЗВУК</div><h1>У каждой фотографии <em>есть своё звучание.</em></h1><p>Преврати моменты в музыку. Загрузи снимок, наблюдай за сканированием и услышь мелодию, которую создают его цвета, свет и линии.</p><div className="hero-actions"><button className="button primary" onClick={() => navigate('upload')}><Sparkles size={19} /> Начать преобразование <ArrowRight size={18} /></button><button className="button subtle" onClick={() => navigate('about')}>Как это работает <ArrowRight size={17} /></button></div><div className="hero-proof"><span className="proof-icon"><Check size={14} /></span> Без регистрации и загрузки фото на сервер <span className="proof-separator" /> <span>Бесплатно</span></div></div>
        <div className="hero-art" aria-label="Демонстрация сканирования изображения и звуковой волны"><div className="art-label"><span className="live-dot" /> ВИЗУАЛИЗАЦИЯ ЗВУКА <span className="art-label-right">LIVE PREVIEW</span></div><div className="art-image"><div className="art-shapes"><div className="art-sun" /><div className="art-mountain m1" /><div className="art-mountain m2" /><div className="art-mountain m3" /></div><div className="art-scan" /><div className="art-coordinates">X: 42.87&nbsp;&nbsp; Y: 68.14</div></div><div className="art-audio"><div className="art-audio-heading"><span><Activity size={16} /> ЗВУКОВОЙ ОТПЕЧАТОК</span><span className="art-time">00:16 / 00:30</span></div><Waveform active bars={74} /><div className="art-progress"><span /></div></div><div className="art-foot"><span><span className="live-dot" /> АНАЛИЗ ПИКСЕЛЕЙ</span><span>♪ &nbsp; IMAGE TO SOUND</span></div></div></section>
        <section className="how shell"><div className="section-kicker">ПРОСТО КАК 1 — 2 — 3</div><h2>От пикселей к мелодии</h2><p className="section-intro">Не магия — красивый союз математики, цвета и звука.</p><div className="steps"><article className="step"><div className="step-icon violet"><ImagePlus size={25} /></div><span className="step-number">01 / ЗАГРУЗКА</span><h3>Выбери фотографию</h3><p>Любое изображение — пейзаж, портрет или любимый момент.</p></article><article className="step"><div className="step-icon blue"><Maximize2 size={25} /></div><span className="step-number">02 / АНАЛИЗ</span><h3>Наблюдай за сканированием</h3><p>Алгоритм изучит цвет, яркость, контраст и ритм изображения.</p></article><article className="step"><div className="step-icon cyan"><Headphones size={25} /></div><span className="step-number">03 / МУЗЫКА</span><h3>Услышь свой снимок</h3><p>Получишь уникальную мелодию и сможешь скачать её в WAV.</p></article></div></section>
        <section className="callout shell"><div><span className="section-kicker">ТВОЯ ФОТОГРАФИЯ. ТВОЯ МУЗЫКА.</span><h2>Готов услышать невидимое?</h2><p>Всего несколько секунд — и твой снимок зазвучит.</p></div><button className="button primary" onClick={() => navigate('upload')}>Попробовать бесплатно <ArrowRight size={18} /></button></section>
      </>}
      {page === 'upload' && <section className="workspace shell"><div className="page-heading"><div className="eyebrow">СТУДИЯ / ШАГ 01</div><h1>Загрузи <em>фотографию</em></h1><p>Выбери изображение, которое хочешь услышать. Анализ происходит только на твоём устройстве.</p></div><div className="workspace-grid"><div className="panel upload-panel"><div className="panel-title"><FileImage size={20} /><h2>Твоё изображение</h2></div><input ref={fileRef} className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" aria-label="Выбрать фотографию" onChange={e => { void load(e.target.files?.[0]); e.target.value = '' }} />{portrait ? <div className="loaded-photo"><img src={portrait.url} alt={`Предпросмотр: ${portrait.name}`} /><div className="loaded-overlay"><span><Check size={15} /> Фото загружено</span></div></div> : <div className={`dropzone ${dragging ? 'dragging' : ''}`} role="button" tabIndex={0} aria-label="Выбрать или перетащить фотографию" onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileRef.current?.click() } }} onClick={() => fileRef.current?.click()} onDragOver={e => { e.preventDefault(); setDragging(true) }} onDragLeave={() => setDragging(false)} onDrop={e => { e.preventDefault(); setDragging(false); void load(e.dataTransfer.files[0]) }}><div className="drop-icon"><UploadCloud size={30} /></div><h3>Перетащи фото сюда</h3><p>или нажми, чтобы выбрать файл</p><span className="format-hint">JPG, PNG, WEBP · до 25 МБ</span></div>}{portrait && <div className="file-bar"><div><FileImage size={17} /><span title={portrait.name}>{portrait.name}</span></div><div><button onClick={() => fileRef.current?.click()}>Заменить</button><button aria-label="Удалить фотографию" title="Удалить фотографию" onClick={() => { scanRun.current++; URL.revokeObjectURL(portrait.url); if (portrait.wav) URL.revokeObjectURL(portrait.wav); setPortrait(null); setComparison(null) }}><X size={17} /></button></div></div>}</div><div className="panel insight-panel"><div className="panel-title"><Activity size={20} /><h2>Предварительный анализ</h2></div>{portrait ? <><div className="insight-color"><div className="swatch" style={{ background: portrait.analysis.dominant }} /><div><small>СРЕДНИЙ ЦВЕТ</small><strong>{portrait.analysis.dominant.toUpperCase()}</strong></div><span className="status-tag"><Check size={13} /> Готово</span></div><div className="measure"><div><span>Яркость</span><strong>{Math.round(portrait.analysis.brightness * 100)}%</strong></div><div className="measure-bar"><span style={{ width: `${portrait.analysis.brightness * 100}%` }} /></div></div><div className="measure"><div><span>Контрастность</span><strong>{Math.round(portrait.analysis.contrast * 100)}%</strong></div><div className="measure-bar"><span style={{ width: `${portrait.analysis.contrast * 100}%` }} /></div></div><div className="measure"><div><span>Насыщенность</span><strong>{Math.round(portrait.analysis.saturation * 100)}%</strong></div><div className="measure-bar"><span style={{ width: `${portrait.analysis.saturation * 100}%` }} /></div></div><p className="insight-note"><Info size={16} /> Эти параметры влияют на ноты, тембр и ритм композиции.</p></> : <div className="empty-insight"><div className="empty-orbit"><Activity size={29} /></div><h3>Ожидаем изображение</h3><p>После загрузки здесь появятся реальные характеристики фотографии.</p></div>}</div></div><div className="workspace-bottom"><span><span className="lock-dot" /> Фотография остаётся на твоём устройстве</span><button className="button primary" disabled={!portrait || busy} onClick={() => navigate('settings')}>Настроить звучание <ArrowRight size={18} /></button></div></section>}
      {page === 'settings' && <section className="workspace shell"><button className="back" onClick={() => navigate('upload')}><ArrowLeft size={17} /> К фотографии</button><div className="page-heading"><div className="eyebrow">СТУДИЯ / ШАГ 02</div><h1>Настрой <em>звучание</em></h1><p>Экспериментируй: каждый параметр меняет способ превращения снимка в музыку.</p></div><div className="settings-layout"><div className="panel settings-panel"><div className="panel-title"><Settings2 size={20} /><h2>Параметры композиции</h2></div><div className="fields"><SelectField label="Направление сканирования" value={settings.direction} options={Object.entries(directionNames).map(([value, label]) => ({ value: value as Settings['direction'], label }))} onChange={direction => applySettings({ direction })} /><SelectField label="Музыкальный стиль" value={settings.style} options={Object.entries(styleNames).map(([value, label]) => ({ value: value as Settings['style'], label }))} onChange={style => applySettings({ style })} /><SelectField label="Инструмент" value={settings.instrument} options={Object.entries(instrumentNames).map(([value, label]) => ({ value: value as Settings['instrument'], label }))} onChange={instrument => applySettings({ instrument })} /><SelectField label="Продолжительность" value={settings.duration} options={([15, 30, 45, 60] as const).map(value => ({ value, label: `${value} секунд` }))} onChange={duration => applySettings({ duration })} /><SelectField label="Участков изображения" value={settings.regions} options={([32, 64, 128] as const).map(value => ({ value, label: `${value} участков` }))} onChange={regions => applySettings({ regions })} /></div></div><aside className="settings-aside"><div className="panel mini-preview">{portrait && <img src={portrait.url} alt="Предпросмотр фотографии" />}<div><small>ИСТОЧНИК ВДОХНОВЕНИЯ</small><strong>{portrait?.name}</strong></div></div><div className="panel tip-panel"><Sparkles size={21} /><h3>Каждая деталь важна</h3><p>Направление меняет порядок считывания пикселей, стиль — темп и гамму, инструмент — форму звуковой волны. Попробуй разные сочетания!</p></div></aside></div><div className="workspace-bottom"><span>Настройки можно изменить и создать композицию снова</span><button className="button primary" onClick={() => void startScan()} disabled={!portrait}>Начать сканирование <ArrowRight size={18} /></button></div></section>}
      {page === 'scan' && portrait && <section className="workspace shell scan-page"><div className="page-heading centered"><div className="eyebrow"><span className="pulse-dot" /> СТУДИЯ / ШАГ 03</div><h1>Изображение <em>становится звуком</em></h1><p>Сканируем реальные участки фотографии и переводим их характеристики в музыкальные события.</p></div><div className="panel scanning-panel"><div className="scan-layout"><ScanImage url={portrait.url} progress={progress} direction={settings.direction} /><div className="scan-metrics"><span className="section-kicker">АНАЛИЗ В РЕАЛЬНОМ ВРЕМЕНИ</span><strong className="scan-percent">{Math.round(progress * 100)}<small>%</small></strong><div className="measure-bar scan-progress"><span style={{ width: `${progress * 100}%` }} /></div><p>Обработано {Math.min(settings.regions, Math.floor(progress * settings.regions))} из {settings.regions} участков</p><div className="scan-current"><span>ТЕКУЩИЙ УЧАСТОК</span><div className="swatch" style={{ background: portrait.analysis.slices[Math.min(settings.regions - 1, Math.floor(progress * settings.regions))]?.color }} /><span>Цвет → Ноты → Мелодия</span></div><Waveform active bars={40} /></div></div></div><button className="button subtle cancel-scan" onClick={() => navigate('settings')}>Отменить сканирование</button></section>}
      {page === 'result' && result && <section className="workspace shell result-page"><div className="result-top"><div><div className="eyebrow"><span className="pulse-dot" /> ПРЕОБРАЗОВАНИЕ ЗАВЕРШЕНО</div><h1>Звуковой портрет <em>изображения</em></h1><p>У твоей фотографии теперь есть собственная мелодия.</p></div><button className="button outline" onClick={() => download(result)}><Download size={18} /> Скачать WAV</button></div><div className="result-grid"><div className="result-main"><div className="panel player-panel"><div className="player-photo"><img src={result.url} alt={`Фотография ${result.name}`} /><div className="player-photo-caption"><span className="live-dot" /> ИСТОЧНИК ЗВУКА</div></div><div className="player-content"><div className="track-heading"><div className="track-icon"><Music2 size={25} /></div><div><small>ТВОЯ КОМПОЗИЦИЯ</small><h2>{result.name.replace(/\.[^.]+$/, '')}</h2><span>{styleNames[settings.style]} · {instrumentNames[settings.instrument]}</span></div></div><Waveform active={playing} seed={result.analysis.hue * 7} /><div className="player-timeline"><span>{formatTime(time)}</span><input type="range" min="0" max={result.composition.duration} step="0.1" value={Math.min(time, result.composition.duration)} aria-label="Перемотка композиции" onChange={e => { if (audio.current) audio.current.currentTime = Number(e.target.value); setTime(Number(e.target.value)) }} /><span>{formatTime(result.composition.duration)}</span></div><div className="player-controls"><div className="transport"><button className="icon-button" onClick={() => { if (audio.current) { audio.current.pause(); audio.current.currentTime = 0 }; setPlaying(false); setTime(0) }} aria-label="Остановить"><Square size={17} fill="currentColor" /></button><button className="play-button" onClick={() => void play()} aria-label={playing ? 'Пауза' : 'Воспроизвести'}>{playing ? <Pause size={22} fill="currentColor" /> : <Play size={22} fill="currentColor" />}</button><button className="icon-button" aria-label="Воспроизвести сначала" onClick={() => { if (audio.current) audio.current.currentTime = 0; setTime(0); void audio.current?.play().then(() => setPlaying(true)).catch(() => setError('Не удалось воспроизвести аудио.')) }}><RotateCcw size={18} /></button></div><div className="volume"><Volume2 size={18} /><input type="range" min="0" max="1" step="0.01" value={volume} aria-label="Громкость" onChange={e => { setVolume(Number(e.target.value)); if (audio.current) audio.current.volume = Number(e.target.value) }} /></div></div><audio ref={audio} src={result.wav} onTimeUpdate={e => setTime(e.currentTarget.currentTime)} onEnded={() => { setPlaying(false); setTime(0) }} preload="metadata" /></div></div><div className="panel explanation"><div className="panel-title"><Sparkles size={20} /><h2>Как звучит эта фотография?</h2></div><p>{description(result.analysis, settings)}</p></div></div><aside className="result-side"><div className="panel stats"><div className="panel-title"><Activity size={20} /><h2>Данные анализа</h2></div><div className="stat"><span>Основной цвет</span><strong><span className="small-swatch" style={{ background: result.analysis.dominant }} />{result.analysis.dominant.toUpperCase()}</strong></div><div className="stat"><span>Средняя яркость</span><strong>{Math.round(result.analysis.brightness * 100)}%</strong></div><div className="stat"><span>Контрастность</span><strong>{Math.round(result.analysis.contrast * 100)}%</strong></div><div className="stat"><span>Музыкальных событий</span><strong>{result.composition.events.length}</strong></div><div className="stat"><span>Гамма</span><strong>{result.composition.scale}</strong></div><div className="stat"><span>Продолжительность</span><strong>{result.composition.duration} сек</strong></div><div className="stat"><span>Темп</span><strong>{result.composition.tempo} BPM</strong></div></div><div className="panel next-actions"><h3>Продолжить исследование</h3><button onClick={() => navigate('settings')}><RotateCcw size={18} /> Другие настройки <ArrowRight size={17} /></button><button onClick={() => navigate('upload')}><FileImage size={18} /> Вернуться к фото <ArrowRight size={17} /></button><button onClick={() => { navigate('upload'); setOpenPicker(true) }}><ImagePlus size={18} /> Новое изображение <ArrowRight size={17} /></button></div></aside></div><div className="comparison-section"><div className="section-kicker">ИССЛЕДОВАНИЕ</div><h2>Сравни два изображения</h2><p>Загрузи второй снимок и сравни ноты, ритмическую плотность и музыкальный характер.</p><input ref={compareRef} className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" aria-label="Загрузить вторую фотографию" onChange={e => { void load(e.target.files?.[0], true); e.target.value = '' }} /><button className="button outline" onClick={() => compareRef.current?.click()}><ImagePlus size={17} /> {comparison ? 'Заменить второе фото' : 'Добавить второе фото'}</button>{comparison && <div className="compare-grid"><div className="panel compare-card"><img src={result.url} alt="Первая фотография" /><h3>Первое изображение</h3><p>{result.composition.scale} · {result.composition.events.length} событий · {result.composition.density.toFixed(1)} нот/сек</p><audio controls src={result.wav} aria-label="Первая мелодия" /></div><div className="panel compare-card"><img src={comparison.url} alt="Вторая фотография" /><h3>Второе изображение</h3>{comparison.composition ? <><p>{comparison.composition.scale} · {comparison.composition.events.length} событий · {comparison.composition.density.toFixed(1)} нот/сек</p><audio controls src={comparison.wav} aria-label="Вторая мелодия" /><button className="text-link" onClick={() => download(comparison)}>Скачать вторую WAV <Download size={15} /></button></> : <><p>Средняя яркость: {Math.round(comparison.analysis.brightness * 100)}% · Цвет: {comparison.analysis.dominant}</p><button className="button primary" disabled={busy} onClick={() => void compare()}>{busy ? 'Создаём музыку…' : 'Создать вторую мелодию'} <ArrowRight size={16} /></button></>}</div></div>}</div></section>}
      {page === 'about' && <section className="workspace shell about-page"><div className="page-heading"><div className="eyebrow">О ПРОЕКТЕ</div><h1>Музыка, спрятанная <em>в пикселях</em></h1><p>Musical Vision — исследовательский проект на пересечении математики, цифрового изображения и музыкального искусства.</p></div><div className="about-grid"><div className="panel about-panel"><div className="panel-title"><Info size={20} /><h2>Как это устроено?</h2></div><p>Приложение считывает пиксели изображения в выбранном направлении. Каждый участок описывается численно: средняя яркость, цветовой тон HSV, насыщенность, контраст и изменение яркости. Эти числа, а не случайность, определяют ноты и параметры композиции.</p><div className="formula">ФОТОГРАФИЯ <ArrowRight size={17} /> ПИКСЕЛИ <ArrowRight size={17} /> ЧИСЛА <ArrowRight size={17} /> НОТЫ <ArrowRight size={17} /> WAV</div><p>Цветовой тон задаёт основу гаммы; яркость поднимает или опускает ноты; перепады между участками влияют на плотность и длительность; контраст регулирует динамику; насыщенность — выразительность. Ноты ограничены гаммой и ритмической сеткой, поэтому звучание остаётся музыкальным.</p></div><div className="panel about-panel"><div className="panel-title"><Eye size={20} /><h2>Открыто для всех</h2></div><p>Все вычисления происходят в браузере. Фотографии не покидают устройство, не нужна регистрация или подключение к платному API. Приложение поддерживает клавиатуру, экранные дикторы, увеличение текста, высокий контраст и голосовые подсказки.</p><p>Одинаковое изображение при тех же настройках создаёт одинаковый звуковой результат — это позволяет проводить эксперименты и сравнивать фотографии.</p><button className="button primary" onClick={() => navigate('upload')}>Создать свою мелодию <ArrowRight size={17} /></button></div></div></section>}
    </main><footer className="footer shell"><div className="footer-brand"><span className="brand-icon"><AudioLines size={17} /></span> musical<span>vision.</span></div><p>Каждая фотография имеет собственное звучание.</p><span>Сделано с любовью к музыке и изображениям © {new Date().getFullYear()}</span></footer>
  </div>
}

export default App

