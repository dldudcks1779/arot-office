import type { ReactNode } from 'react'
import type { MobileDocFormat } from '@genoffice/mobile-bridge/transport'
import { DocTypeIcon, IconCheck, IconFolderOpen, IeumAppIcon } from '../../components/MobileIcons'
import { iconPx } from '../../ds'
import type { MobileStringKey } from '../../i18n'
import type { FirstRunPage } from './FirstRunOverlay'

/*
 * The first-run pictures (apps/mobile/DESIGN.md, "첫 실행"): each is the app drawn small, so the
 * guide shows what the user will see. They carry no words of their own, so one picture serves
 * every language; grey bars stand for text. Amber appears once, as a small mark.
 */

const LINE_WIDTHS = ['92%', '78%', '86%', '64%'] as const

function Lines({ count, strong = false }: { readonly count: number; readonly strong?: boolean }) {
  return (
    <span className="home-run-art-lines">
      {strong && <span className="home-run-art-line" data-strong="true" />}
      {LINE_WIDTHS.slice(0, count).map((width) => (
        <span key={width} className="home-run-art-line" style={{ inlineSize: width }} />
      ))}
    </span>
  )
}

const LIST: readonly MobileDocFormat[] = ['hwpx', 'pdf', 'docx', 'xlsx', 'md']

function DocumentList() {
  return (
    <span className="home-run-art-card">
      {LIST.map((format) => (
        <span key={format} className="home-run-art-row">
          <DocTypeIcon format={format} size={iconPx('l')} />
          <Lines count={1} />
        </span>
      ))}
    </span>
  )
}

function Editing() {
  return (
    <span className="home-run-art-card" data-wide="true">
      <span className="home-run-art-head">
        <Lines count={1} />
        <span className="home-run-art-saved" />
      </span>
      <span className="home-run-art-page">
        <Lines count={4} strong />
        <span className="home-run-art-caret" />
      </span>
      <span className="home-run-art-bar">
        <span className="home-run-art-key">B</span>
        <span className="home-run-art-key" data-italic="true">
          I
        </span>
        <span className="home-run-art-key" data-current="true">
          Aa
        </span>
      </span>
    </span>
  )
}

function Folders() {
  return (
    <span className="home-run-art-card">
      {[true, false, false].map((linked, i) => (
        <span key={i} className="home-run-art-row" data-current={linked || undefined}>
          <IconFolderOpen size={iconPx('m')} />
          <Lines count={1} />
          {linked && <span className="home-run-art-mark" />}
        </span>
      ))}
    </span>
  )
}

export function FirstRunArt({
  page,
  free,
}: {
  readonly page: FirstRunPage
  /** Page 4's three promises: words, so the picture is a list a screen reader reads. */
  readonly free: readonly { readonly key: MobileStringKey; readonly label: string }[]
}) {
  let picture: ReactNode
  switch (page) {
    case 'welcome':
      picture = <IeumAppIcon size={112} />
      break
    case 'documents':
      picture = <DocumentList />
      break
    case 'editing':
      picture = <Editing />
      break
    case 'free':
      return (
        <div className="home-run-art">
          <ul className="home-run-art-free">
            {free.map(({ key, label }) => (
              <li key={key} className="home-run-art-free-row">
                <IconCheck size={iconPx('m')} aria-hidden="true" />
                <span>{label}</span>
              </li>
            ))}
          </ul>
        </div>
      )
    case 'access':
      picture = <Folders />
      break
  }
  return (
    <div className="home-run-art" data-page={page} aria-hidden="true">
      {picture}
    </div>
  )
}
