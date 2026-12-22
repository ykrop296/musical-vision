export type VoiceActionType =
  | 'openUpload'
  | 'startScan'
  | 'stopScan'
  | 'resume'
  | 'play'
  | 'pause'
  | 'download'
  | 'back'
  | 'help'

export type VoiceAction = { type: VoiceActionType; label: string; spoken: string }

const VOICE_RULES: { type: VoiceActionType; patterns: RegExp[]; spoken: string }[] = [
  { type: 'stopScan', patterns: [/останов[а-яa-z]*\s+сканир/, /прекрат[а-яa-z]*\s+сканир/, /стоп\s+скан/], spoken: 'Останавливаю сканирование' },
  { type: 'startScan', patterns: [/начать\s+сканир/, /запустить\s+сканир/, /сканировать/], spoken: 'Начинаю сканирование' },
  { type: 'openUpload', patterns: [/открыть\s+загрузк/, /открыть\s+фото/, /загрузк/, /выбрать\s+фотограф/, /выбрать\s+фото/, /загрузить\s+фото/], spoken: 'Открываю загрузку фотографии' },
  { type: 'pause', patterns: [/поставить\s+на\s+паузу/, /пауза/, /приостановить/, /остановить\s+музык/], spoken: 'Ставлю музыку на паузу' },
  { type: 'play', patterns: [/воспроизвести/, /включить\s+музык/, /послушать/, /играть/], spoken: 'Воспроизвожу музыку' },
  { type: 'download', patterns: [/скачать\s+музык/, /скачать\s+композиц/, /скачать/, /сохранить\s+музык/, /сохранить\s+композиц/], spoken: 'Скачиваю музыку' },
  { type: 'help', patterns: [/открыть\s+справк/, /цвет[а-яa-z]*\s+котор[а-яa-z]*\s+можно\s+услышать/, /справка\s+о\s+цвете/], spoken: 'Открываю раздел о цвете и музыке' },
  { type: 'back', patterns: [/вернуться\s+назад/, /назад/, /вернуться/], spoken: 'Возвращаюсь назад' },
  { type: 'resume', patterns: [/продолжить/], spoken: 'Продолжаю' },
]

/** Normalize a spoken Russian phrase and match it to an application action. */
export function parseVoiceCommand(input: string): VoiceAction | null {
  const text = input
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[.,!?;:"«»()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!text) return null
  for (const rule of VOICE_RULES) {
    if (rule.patterns.some(p => p.test(text))) return { type: rule.type, label: rule.spoken, spoken: rule.spoken }
  }
  return null
}

export const VOICE_COMMANDS: { phrase: string; hint: string }[] = [
  { phrase: 'Открыть загрузку', hint: 'перейти к выбору фотографии' },
  { phrase: 'Выбрать фотографию', hint: 'открыть диалог выбора файла' },
  { phrase: 'Начать сканирование', hint: 'запустить анализ фото' },
  { phrase: 'Остановить сканирование', hint: 'прервать анализ' },
  { phrase: 'Продолжить', hint: 'продолжить сканирование или воспроизведение' },
  { phrase: 'Воспроизвести музыку', hint: 'включить композицию' },
  { phrase: 'Поставить на паузу', hint: 'остановить воспроизведение' },
  { phrase: 'Скачать музыку', hint: 'скачать WAV или MP3' },
  { phrase: 'Вернуться назад', hint: 'вернуться к предыдущему разделу' },
]

export type SignalKind = 'select' | 'confirm' | 'loaded' | 'error' | 'analysis' | 'ready'

let audioCtx: AudioContext | null = null

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null
  if (!audioCtx) {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Ctor) return null
    try { audioCtx = new Ctor() } catch { return null }
  }
  if (audioCtx.state === 'suspended') void audioCtx.resume().catch(() => {})
  return audioCtx
}

/** Unlock WebAudio after the first user gesture (needed by browser autoplay policies). */
export function unlockAudio() {
  getAudioContext()
}

const SIGNALS: Record<SignalKind, { notes: number[]; wave: OscillatorType; step: number; gain: number }> = {
  select: { notes: [660], wave: 'sine', step: 0.07, gain: 0.12 },
  confirm: { notes: [660, 880], wave: 'sine', step: 0.08, gain: 0.14 },
  loaded: { notes: [523, 659, 784], wave: 'triangle', step: 0.08, gain: 0.13 },
  error: { notes: [330, 247], wave: 'triangle', step: 0.11, gain: 0.15 },
  analysis: { notes: [523, 784], wave: 'sine', step: 0.1, gain: 0.13 },
  ready: { notes: [523, 659, 784, 1047], wave: 'sine', step: 0.09, gain: 0.14 },
}

/** Short, distinguishable, non-annoying interface earcons. All are sine/triangle based and quiet. */
export function playSignal(kind: SignalKind) {
  const ctx = getAudioContext()
  if (!ctx) return
  const spec = SIGNALS[kind]
  const now = ctx.currentTime + 0.01
  spec.notes.forEach((freq, i) => {
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = spec.wave
    osc.frequency.value = freq
    const start = now + i * spec.step
    const end = start + spec.step * 1.5
    gain.gain.setValueAtTime(0, start)
    gain.gain.linearRampToValueAtTime(spec.gain, start + 0.015)
    gain.gain.exponentialRampToValueAtTime(0.0008, end)
    osc.connect(gain).connect(ctx.destination)
    osc.start(start)
    osc.stop(end + 0.02)
  })
}

let currentUtterance: SpeechSynthesisUtterance | null = null

export function speechAvailable(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined'
}

/** Speak one phrase at a time: a new phrase interrupts the previous one so speech never overlaps. */
export function speak(text: string, options: { rate?: number; pitch?: number; onEnd?: () => void } = {}): boolean {
  if (!speechAvailable() || !text.trim()) return false
  try {
    window.speechSynthesis.cancel()
    const utterance = new SpeechSynthesisUtterance(text)
    utterance.lang = 'ru-RU'
    utterance.rate = options.rate ?? 1
    utterance.pitch = options.pitch ?? 1
    const voices = window.speechSynthesis.getVoices()
    const ruVoice = voices.find(v => v.lang.toLowerCase().startsWith('ru'))
    if (ruVoice) utterance.voice = ruVoice
    if (options.onEnd) utterance.onend = () => options.onEnd?.()
    currentUtterance = utterance
    window.speechSynthesis.speak(utterance)
    return true
  } catch {
    return false
  }
}

export function stopSpeaking() {
  if (!speechAvailable()) return
  try { window.speechSynthesis.cancel() } catch { /* ignore */ }
  currentUtterance = null
}

export function isSpeaking(): boolean {
  if (!speechAvailable()) return false
  try { return window.speechSynthesis.speaking || currentUtterance !== null } catch { return false }
}

/** Recognize a phrase with the browser SpeechRecognition API if available. */
type RecognitionLike = {
  lang: string
  continuous: boolean
  interimResults: boolean
  maxAlternatives: number
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null
  onerror: ((event: { error?: string }) => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
}

export function createRecognizer(onPhrase: (text: string) => void, onState: (listening: boolean) => void): { start: () => boolean; stop: () => void } {
  const w = window as unknown as { SpeechRecognition?: new () => RecognitionLike; webkitSpeechRecognition?: new () => RecognitionLike }
  const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition
  if (!Ctor) return { start: () => false, stop: () => {} }
  let rec: RecognitionLike | null = null
  let active = false
  return {
    start() {
      if (active) return true
      try {
        rec = new Ctor()
        rec.lang = 'ru-RU'
        rec.continuous = true
        rec.interimResults = false
        rec.maxAlternatives = 3
        rec.onresult = event => {
          for (let i = event.results.length - 1; i >= 0; i--) {
            const res = event.results[i]
            for (let k = 0; k < res.length; k++) onPhrase(res[k].transcript)
          }
        }
        rec.onerror = () => { /* keep listening state controlled by caller */ }
        rec.onend = () => {
          if (active) {
            try { rec?.start() } catch { active = false; onState(false) }
          } else onState(false)
        }
        rec.start()
        active = true
        onState(true)
        return true
      } catch {
        active = false
        onState(false)
        return false
      }
    },
    stop() {
      active = false
      try { rec?.stop() } catch { /* ignore */ }
      onState(false)
    },
  }
}
