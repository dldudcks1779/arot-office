import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import type { RecentEntry } from '../../shared/home-api'
import { onFilesChanged } from './file-events'
import { LaunchRecoveryList } from './RecoveryList'
import { useRecentFileSettings } from './SettingsRecentFiles'
import type { SettingsTarget } from './SettingsModal'
import hwp from './assets/file-hwp.svg'
import sheet from './assets/file-xlsx.svg'
import slide from './assets/file-pptx.svg'
import doc from './assets/file-docx.svg'

const Preferences = lazy(() =>
  import('./SettingsModal').then((m) => ({ default: m.SettingsModal })),
)
const editors = [
  { id: 'hwp', label: '한글 문서', icon: hwp, ext: 'hwpx', create: () => window.aiOffice.newHwp() },
  {
    id: 'sheets',
    label: '스프레드시트',
    icon: sheet,
    ext: 'xlsx',
    create: () => window.aiOffice.newSheet(),
  },
  {
    id: 'slides',
    label: '프레젠테이션',
    icon: slide,
    ext: 'pptx',
    create: () => window.aiOffice.newSlide(),
  },
  { id: 'docs', label: '워드 문서', icon: doc, ext: 'docx', create: () => window.aiOffice.newDoc() },
] as const

function fileType(ext: string) {
  return editors.find((editor) => editor.ext === ext || editor.ext.slice(0, -1) === ext)
}

const paths = {
  open: 'M2 18V5h7l2 3h9v3M2 19l3-8h17l-3 8H2Z',
  settings:
    'M4 7h4m4 0h8M4 17h9m4 0h3M8 7a2 2 0 1 0 4 0 2 2 0 1 0-4 0m5 10a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
  search: 'M17 10a7 7 0 1 0-14 0 7 7 0 1 0 14 0m-2 5 6 6',
  star: 'M12 2.7l3 6.1 6.7 1-4.9 4.7 1.2 6.6-6-3.1-6 3.1 1.2-6.6-4.9-4.7 6.7-1Z',
  remove: 'm6 6 12 12M18 6 6 18',
  drop: 'M12 2v13m-5-5 5 5 5-5M3 15v6h18v-6',
}

function SymbolIcon({ name, fill = false }: { name: keyof typeof paths; fill?: boolean }) {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill={fill ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      <path d={paths[name]} />
    </svg>
  )
}

const date = new Intl.DateTimeFormat('ko-KR', { year: 'numeric', month: '2-digit', day: '2-digit' })

interface OfficeHomeProps {
  active: boolean
  prefs: SettingsTarget | null
  setPrefs: (target: SettingsTarget | null) => void
}

export function OfficeHome({ active, prefs, setPrefs }: OfficeHomeProps) {
  const [rows, setRows] = useState<RecentEntry[]>([])
  const [query, setQuery] = useState('')
  const [favorites, setFavorites] = useState(false)
  const [message, setMessage] = useState('')
  const [dragging, setDragging] = useState(false)
  const settings = useRecentFileSettings()
  const recentEnabled = settings?.showOnHome && settings.record
  const starred = favorites || !recentEnabled
  const search = useRef<HTMLInputElement>(null)
  const seq = useRef(0)

  const refresh = useCallback(async () => {
    if (!settings || !active) return
    const request = ++seq.current
    try {
      const api = window.aiOffice
      const page = await (starred ? api.starred({ limit: 100 }) : api.recents({ limit: 100 }))
      if (request === seq.current) setRows(page.entries.filter((e) => fileType(e.ext)))
    } catch {
      if (request === seq.current) setMessage('문서 목록을 불러올 수 없습니다.')
    }
  }, [active, settings, starred])

  useEffect(() => {
    setRows([])
    void refresh()
    const off = onFilesChanged(refresh)
    window.addEventListener('focus', refresh)
    return () => {
      seq.current++
      off()
      window.removeEventListener('focus', refresh)
    }
  }, [refresh])

  useEffect(
    () =>
      window.aiOffice.onOpenSettings(({ section }) =>
        setPrefs({ section: section === 'updates' || section === 'about' ? section : 'general' }),
      ),
    [setPrefs],
  )
  useEffect(() => {
    if (!active || prefs) return
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault()
        search.current?.focus()
      }
    }
    // Only paint the drop target. The preload bridge owns native file paths
    // and opens all documents in one batch, including drops on the tab strip.
    const enter = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes('Files')) setDragging(true)
    }
    const reset = () => setDragging(false)
    const leave = (e: DragEvent) => {
      if (!e.relatedTarget) reset()
    }
    window.addEventListener('keydown', key)
    window.addEventListener('dragenter', enter, true)
    window.addEventListener('drop', reset, true)
    window.addEventListener('dragleave', leave, true)
    window.addEventListener('dragend', reset, true)
    window.addEventListener('blur', reset)
    return () => {
      window.removeEventListener('keydown', key)
      window.removeEventListener('dragenter', enter, true)
      window.removeEventListener('drop', reset, true)
      window.removeEventListener('dragleave', leave, true)
      window.removeEventListener('dragend', reset, true)
      window.removeEventListener('blur', reset)
    }
  }, [active, prefs])

  async function run(action: () => Promise<void>, reload = false) {
    setMessage('')
    try {
      await action()
      if (reload) await refresh()
    } catch {
      setMessage('작업을 마치지 못했습니다. 파일 위치와 접근 권한을 확인하세요.')
    }
  }

  const term = query.toLowerCase().trim()
  const files = rows.filter((e) => e.path.toLowerCase().includes(term))
  const api = window.aiOffice
  return (
    <main className="office-home">
      <div className="office-page">
        <header className="office-heading">
          <h1>새 문서</h1>
          <button className="office-open" onClick={() => void run(() => api.browse())}>
            <SymbolIcon name="open" />
            파일 열기
          </button>
          <button className="office-settings" onClick={() => setPrefs({ section: 'general' })}>
            <SymbolIcon name="settings" />
            설정
          </button>
        </header>
        <div className="office-programs">
          {editors.map((editor) => (
            <button
              key={editor.id}
              title={editor.label + ' 새 문서 만들기'}
              data-testid={'new-' + editor.ext}
              onClick={() => void run(editor.create)}
            >
              <img src={editor.icon} alt="" />
              <span>{editor.label}</span>
              <small>.{editor.ext}</small>
            </button>
          ))}
        </div>
        <div className="office-drop-note">
          <SymbolIcon name="drop" />
          여러 문서를 이 창에 끌어놓으면 각각 새 탭에서 열립니다.
        </div>
        <div className="office-toolbar">
          {recentEnabled && (
            <button aria-pressed={!starred} onClick={() => setFavorites(false)}>
              최근 문서
            </button>
          )}
          <button aria-pressed={starred} onClick={() => setFavorites(true)}>
            즐겨찾기
          </button>
          <label>
            <SymbolIcon name="search" />
            <input
              type="search"
              aria-label="문서 목록 검색"
              ref={search}
              placeholder="이름 또는 경로 검색"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
        </div>
        {message && (
          <div role="alert" className="office-error">
            {message}
          </div>
        )}
        <div className="office-grid office-columns">
          <span>이름</span>
          <span>종류</span>
          <span>수정한 날짜</span>
        </div>
        {files.map((entry) => {
          const editor = fileType(entry.ext)!
          const folder = entry.path.slice(0, -entry.name.length)
          const star = entry.starred ? '즐겨찾기 해제' : '즐겨찾기에 추가'
          return (
            <div key={entry.path} className="office-grid office-row">
              <button
                className="office-file"
                title={entry.path}
                disabled={entry.missing}
                onClick={() => void run(() => api.openPath(entry.path))}
              >
                <img src={editor.icon} alt="" />
                <span>
                  {entry.name}
                  <small>{entry.missing ? '파일을 찾을 수 없습니다' : folder}</small>
                </span>
              </button>
              <span>{editor.label}</span>
              <span>{entry.mtimeMs ? date.format(entry.mtimeMs) : '—'}</span>
              <div className="office-row-controls">
                <button
                  aria-label={star}
                  title={star}
                  onClick={() => void run(() => api.toggleStar(entry.path), true)}
                >
                  <SymbolIcon name="star" fill={entry.starred} />
                </button>
                {!entry.missing && (
                  <button
                    aria-label="파일 위치 열기"
                    title="파일 위치 열기"
                    onClick={() => void run(() => api.revealPath(entry.path))}
                  >
                    <SymbolIcon name="open" />
                  </button>
                )}
                {!starred && (
                  <button
                    aria-label="최근 문서에서 제거"
                    title="최근 문서에서 제거"
                    onClick={() => void run(() => api.removeRecent([entry.path]), true)}
                  >
                    <SymbolIcon name="remove" />
                  </button>
                )}
              </div>
            </div>
          )
        })}
        {settings && !files.length && (
          <div className="office-empty">
            {term
              ? '검색 결과가 없습니다.'
              : starred
                ? '즐겨찾기에 추가한 문서가 없습니다.'
                : '문서를 열면 여기에 표시됩니다.'}
          </div>
        )}
      </div>
      {dragging && (
        <div className="office-drag">
          <SymbolIcon name="drop" />
          여기에 놓아 열기
        </div>
      )}
      <LaunchRecoveryList />
      {active && prefs && (
        <Suspense fallback={null}>
          <Preferences target={prefs} onClose={() => setPrefs(null)} />
        </Suspense>
      )}
    </main>
  )
}
