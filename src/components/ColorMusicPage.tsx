import { useState } from 'react'
import {
  COMPOSERS,
  MESSIAEN_MODES,
  NOTE_NAMES_RU,
  SCRIABIN_TABLE,
  type MessiaenMode,
} from '../lib/colorMusic'

function playTones(notes: number[], step = 0.3) {
  if (typeof window === 'undefined') return
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!Ctor) return
  const ctx = new Ctor()
  const now = ctx.currentTime + 0.03
  notes.forEach((midi, i) => {
    const freq = 440 * 2 ** ((midi - 69) / 12)
    const start = now + i * step
    const dur = step * 1.9
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.value = freq
    gain.gain.setValueAtTime(0, start)
    gain.gain.linearRampToValueAtTime(0.16, start + 0.03)
    gain.gain.exponentialRampToValueAtTime(0.001, start + dur)
    osc.connect(gain).connect(ctx.destination)
    osc.start(start)
    osc.stop(start + dur + 0.02)
  })
  window.setTimeout(() => { void ctx.close().catch(() => {}) }, (notes.length * step + 2.5) * 1000)
}

function ScriabinPortrait() {
  return (
    <svg className="portrait-svg" viewBox="0 0 200 200" role="img" aria-label="Стилизованный портрет Александра Скрябина">
      <defs>
        <radialGradient id="sc-bg" cx="35%" cy="30%" r="85%">
          <stop offset="0%" stopColor="#f9a8d4" />
          <stop offset="55%" stopColor="#8b5cf6" />
          <stop offset="100%" stopColor="#312e81" />
        </radialGradient>
        <linearGradient id="sc-coat" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#1e1b4b" />
          <stop offset="100%" stopColor="#0f0c29" />
        </linearGradient>
        <radialGradient id="sc-halo" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#fef08a" stopOpacity="0.75" />
          <stop offset="100%" stopColor="#fef08a" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="200" height="200" rx="28" fill="url(#sc-bg)" />
      <circle cx="100" cy="86" r="70" fill="url(#sc-halo)" />
      {[0, 1, 2, 3, 4].map(i => (
        <path key={i} d={`M ${100 + i * 4} 26 L ${30 + i * 36} 200 L ${52 + i * 36} 200 Z`} fill="#fbcfe8" opacity={0.1 + i * 0.025} />
      ))}
      <path d="M34 200 C36 150 62 132 100 132 C138 132 164 150 166 200 Z" fill="url(#sc-coat)" />
      <path d="M84 118 L84 146 C90 154 110 154 116 146 L116 118 Z" fill="#e7c6b8" />
      <path d="M78 140 L100 162 L122 140 L114 134 L100 148 L86 134 Z" fill="#f8fafc" />
      <path d="M100 148 L96 200 L104 200 Z" fill="#7c3aed" />
      <ellipse cx="100" cy="86" rx="27" ry="35" fill="#f3d4c6" />
      <path d="M72 80 C68 52 86 40 104 42 C124 44 134 60 130 84 C126 66 116 58 104 58 C88 58 78 66 72 80 Z" fill="#2e1f2e" />
      <path d="M73 84 C70 70 74 60 82 54 C80 64 82 72 88 78 Z" fill="#3b2838" />
      <path d="M127 84 C130 70 126 60 118 54 C120 64 118 72 112 78 Z" fill="#3b2838" />
      <path d="M86 82 C89 79 94 79 97 82" stroke="#3f2a35" strokeWidth="2.4" fill="none" strokeLinecap="round" />
      <path d="M103 82 C106 79 111 79 114 82" stroke="#3f2a35" strokeWidth="2.4" fill="none" strokeLinecap="round" />
      <circle cx="91.5" cy="86" r="2.3" fill="#2a1b26" />
      <circle cx="108.5" cy="86" r="2.3" fill="#2a1b26" />
      <path d="M100 88 L98 99 L102 100" stroke="#c99785" strokeWidth="1.8" fill="none" strokeLinecap="round" />
      <path d="M91 107 C95 111 105 111 109 107" stroke="#9d5b62" strokeWidth="2.4" fill="none" strokeLinecap="round" />
      <path d="M88 106 C92 104 96 105 100 106 C104 105 108 104 112 106" stroke="#3f2a35" strokeWidth="2.6" fill="none" strokeLinecap="round" />
      {[0, 1, 2, 3, 4, 5, 6, 7].map(i => (
        <rect key={i} x={16 + i * 21} y="176" width={i % 7 === 2 || i % 7 === 6 ? 11 : 17} height="18" rx="3" fill={i % 7 === 2 || i % 7 === 6 ? '#0f172a' : '#fdf2f8'} opacity="0.9" />
      ))}
    </svg>
  )
}

function MessiaenPortrait() {
  return (
    <svg className="portrait-svg" viewBox="0 0 200 200" role="img" aria-label="Стилизованный портрет Оливье Мессиана">
      <defs>
        <radialGradient id="ms-bg" cx="65%" cy="28%" r="90%">
          <stop offset="0%" stopColor="#7dd3fc" />
          <stop offset="50%" stopColor="#2563eb" />
          <stop offset="100%" stopColor="#1e1b4b" />
        </radialGradient>
        <linearGradient id="ms-jacket" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#1e293b" />
          <stop offset="100%" stopColor="#0f172a" />
        </linearGradient>
        <linearGradient id="ms-pipes" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#fde68a" />
          <stop offset="100%" stopColor="#f59e0b" />
        </linearGradient>
      </defs>
      <rect width="200" height="200" rx="28" fill="url(#ms-bg)" />
      {[0, 1, 2, 3, 4, 5].map(i => (
        <rect key={i} x={14 + i * 14} y={62 - i * 7} width="9" height={130 + i * 7} rx="4" fill="url(#ms-pipes)" opacity={0.35 + i * 0.07} />
      ))}
      {[0, 1, 2, 3].map(i => (
        <rect key={`r${i}`} x={144 + i * 12} y={86 - i * 5} width="8" height={106 + i * 5} rx="4" fill="url(#ms-pipes)" opacity={0.3 + i * 0.08} />
      ))}
      {[0, 1, 2, 3, 4].map(i => (
        <circle key={i} cx={30 + i * 35} cy={34 + (i % 2) * 14} r="3.2" fill={['#fef08a', '#f0abfc', '#7dd3fc', '#86efac', '#fdba74'][i]} opacity="0.85" />
      ))}
      <path d="M30 200 C34 150 60 130 100 130 C140 130 166 150 170 200 Z" fill="url(#ms-jacket)" />
      <path d="M82 116 L82 144 C90 152 110 152 118 144 L118 116 Z" fill="#ecd5c6" />
      <path d="M84 136 L100 158 L116 136 L112 130 L100 146 L88 130 Z" fill="#f8fafc" />
      <path d="M100 158 L97 200 L103 200 Z" fill="#1d4ed8" />
      <ellipse cx="100" cy="86" rx="28" ry="36" fill="#f1d2c1" />
      <path d="M74 74 C76 50 92 42 104 42 C122 43 130 56 128 76 C122 60 110 54 96 55 C86 56 79 62 74 74 Z" fill="#e5e7eb" />
      <path d="M74 80 C72 68 75 58 82 52 C80 62 81 70 86 76 Z" fill="#d1d5db" />
      <path d="M126 80 C128 68 125 58 118 52 C120 62 119 70 114 76 Z" fill="#d1d5db" />
      <circle cx="89" cy="86" r="11" fill="none" stroke="#1f2937" strokeWidth="2.4" />
      <circle cx="111" cy="86" r="11" fill="none" stroke="#1f2937" strokeWidth="2.4" />
      <path d="M100 86 L100 86" stroke="#1f2937" strokeWidth="2.4" />
      <path d="M100 85 L100 84" stroke="#1f2937" strokeWidth="2.4" />
      <path d="M89 86 L78 82" stroke="#1f2937" strokeWidth="2.2" />
      <path d="M111 86 L122 82" stroke="#1f2937" strokeWidth="2.2" />
      <circle cx="89" cy="86" r="2.2" fill="#111827" />
      <circle cx="111" cy="86" r="2.2" fill="#111827" />
      <path d="M100 90 L98 100 L102 101" stroke="#c99785" strokeWidth="1.8" fill="none" strokeLinecap="round" />
      <path d="M92 109 C96 112 104 112 108 109" stroke="#9d5b62" strokeWidth="2.2" fill="none" strokeLinecap="round" />
    </svg>
  )
}

function ModeCard({ mode, onPreview }: { mode: MessiaenMode; onPreview: () => void }) {
  const pcs = new Set(mode.steps.map(s => s % 12))
  return (
    <article className="mode-card">
      <header>
        <span className="mode-badge">Лад {mode.id}</span>
        <h4>{mode.subtitle}</h4>
      </header>
      <p className="mode-character">Характер: {mode.character}</p>
      <p className="mode-description">{mode.description}</p>
      <div className="mode-keys" aria-hidden="true">
        {Array.from({ length: 12 }, (_, i) => (
          <span key={i} className={pcs.has(i) ? 'mode-key on' : 'mode-key'} />
        ))}
      </div>
      <div className="mode-footer">
        <code>{mode.pattern}</code>
        <button type="button" className="btn btn-small" onClick={onPreview}>♪ Послушать лад</button>
      </div>
    </article>
  )
}

export function ColorMusicPage({ onBack, speak }: { onBack: () => void; speak?: (text: string) => void }) {
  const [activeNote, setActiveNote] = useState<number | null>(null)
  const scriabin = COMPOSERS.scriabin
  const messiaen = COMPOSERS.messiaen

  const selectNote = (pitchClass: number) => {
    setActiveNote(pitchClass)
    const entry = SCRIABIN_TABLE[pitchClass]
    playTones([60 + pitchClass], 0.4)
    speak?.(`${entry.note} — ${entry.ru}: ${entry.colorName}. ${entry.description}`)
  }

  return (
    <div className="color-page">
      <div className="color-page-head">
        <button type="button" className="btn btn-ghost" onClick={onBack}>← Вернуться в студию</button>
        <span className="decor-ornament" aria-hidden="true">✦ ✧ ✦</span>
      </div>

      <header className="hero color-hero">
        <p className="eyebrow">Интерактивная справка</p>
        <h1>Цвет, который можно услышать</h1>
        <p className="lead">
          Два композитора по-разному соединяли цвет и музыку. Скрябин слышал цвет отдельных нот,
          Мессиан — окраску целых аккордов и ладов. Musical Vision берёт их идеи за основу, но музыка
          всегда рождается из реальных данных вашей фотографии.
        </p>
      </header>

      <section className="composer-grid" aria-label="Композиторы и их идеи">
        <article className="composer-card scriabin">
          <div className="portrait-wrap"><ScriabinPortrait /></div>
          <div className="composer-body">
            <p className="eyebrow">{scriabin.years}</p>
            <h2>{scriabin.name}</h2>
            <p className="composer-role">{scriabin.role}</p>
            <p className="composer-lead">{scriabin.lead}</p>
            <h3>Идеи и факты</h3>
            <ul className="facts">
              {scriabin.facts.map(fact => <li key={fact}>{fact}</li>)}
            </ul>
            <div className="composer-contribution">
              <strong>В Musical Vision:</strong> {scriabin.contribution}
            </div>
          </div>
        </article>

        <article className="composer-card messiaen">
          <div className="portrait-wrap"><MessiaenPortrait /></div>
          <div className="composer-body">
            <p className="eyebrow">{messiaen.years}</p>
            <h2>{messiaen.name}</h2>
            <p className="composer-role">{messiaen.role}</p>
            <p className="composer-lead">{messiaen.lead}</p>
            <h3>Идеи и факты</h3>
            <ul className="facts">
              {messiaen.facts.map(fact => <li key={fact}>{fact}</li>)}
            </ul>
            <div className="composer-contribution">
              <strong>В Musical Vision:</strong> {messiaen.contribution}
            </div>
          </div>
        </article>
      </section>

      <section className="panel color-section" aria-labelledby="scriabin-table-title">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Система Скрябина</p>
            <h2 id="scriabin-table-title">Цветовая таблица нот</h2>
          </div>
          <p className="section-hint">Нажмите на ноту, чтобы услышать её и увидеть цвет. Это художественная основа, а не универсальный закон.</p>
        </div>
        <div className="scriabin-table" role="list">
          {SCRIABIN_TABLE.map(entry => (
            <button
              key={entry.note}
              type="button"
              role="listitem"
              className={`note-row${activeNote === entry.pitchClass ? ' active' : ''}`}
              onClick={() => selectNote(entry.pitchClass)}
              aria-label={`Нота ${entry.ru} (${entry.note}), цвет ${entry.colorName}. ${entry.description}. Нажмите, чтобы услышать.`}
            >
              <span className="note-swatch" style={{ background: entry.hex, boxShadow: `0 0 18px ${entry.hex}` }} aria-hidden="true" />
              <span className="note-name">{entry.note}</span>
              <span className="note-ru">{entry.ru}</span>
              <span className="note-color">{entry.colorName}</span>
              <span className="note-desc">{entry.description}</span>
              <span className="note-play" aria-hidden="true">♪</span>
            </button>
          ))}
        </div>
        <div className="fact-highlight">
          <strong>«Прометей. Поэма огня» (1910).</strong> Скрябин добавил в партитуру партию <em>Luce</em> — света, которую
          исполняли на световой клавиатуре <em>tastiera per luce</em>. Цвет в ней сопровождает музыку, а не заменяет её.
        </div>
      </section>

      <section className="panel color-section" aria-labelledby="messiaen-modes-title">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Система Мессиана</p>
            <h2 id="messiaen-modes-title">Лады ограниченной транспозиции</h2>
          </div>
          <p className="section-hint">
            У Мессиана цвет — это окраска аккордов и последовательностей. Близкие оттенки создают гармоническую среду,
            контрастные — смену гармонических состояний, а плавные переходы — плавные гармонические сдвиги.
          </p>
        </div>
        <div className="mode-grid">
          {MESSIAEN_MODES.map(mode => (
            <ModeCard key={mode.id} mode={mode} onPreview={() => { playTones(mode.steps.map(s => 60 + s), 0.26); speak?.(`Лад ${mode.id}, ${mode.subtitle}. ${mode.description}`) }} />
          ))}
        </div>
        <div className="fact-highlight">
          <strong>Важно:</strong> у Мессиана нет универсальной таблицы «цвет = нота». Сочетания цветов фотографии
          определяют фактуру и лад, а не механически назначают ноты.
        </div>
      </section>

      <section className="panel color-section" aria-labelledby="app-modes-title">
        <div className="section-heading">
          <div>
            <p className="eyebrow">В приложении</p>
            <h2 id="app-modes-title">Три режима цветомузыки</h2>
          </div>
          <p className="section-hint">Переключаются в настройках «Цвет и гармония». Тема оформления на алгоритм не влияет.</p>
        </div>
        <div className="app-mode-grid">
          <article className="app-mode-card">
            <h3>Скрябин</h3>
            <p>Преобладающий цвет фото через таблицу Скрябина задаёт тонику и гармоническую основу. Цвет каждого участка
              становится тяготением к ноте, а яркость и структура развивают мелодию.</p>
          </article>
          <article className="app-mode-card">
            <h3>Мессиан</h3>
            <p>Лады ограниченной транспозиции выбираются по цветовому разнообразию и контрасту снимка. Цвет управляет
              аккордовыми красками, фактурой и сменой гармонических состояний.</p>
          </article>
          <article className="app-mode-card">
            <h3>Синтез</h3>
            <p>Скрябин отвечает за ноты и цветовую основу, Мессиан — за гармонические сочетания и атмосферу.
              Рекомендуемый режим по умолчанию.</p>
          </article>
        </div>
      </section>

      <div className="color-page-foot">
        <button type="button" className="btn btn-primary" onClick={onBack}>← Вернуться в студию</button>
      </div>
    </div>
  )
}

export { NOTE_NAMES_RU }
