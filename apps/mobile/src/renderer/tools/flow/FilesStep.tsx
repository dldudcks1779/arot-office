/**
 * The files step (spec 5.3, files): [Add files] opens the system
 * picker (no permission prompt), each row shows the file's size and pages or
 * why the tool cannot use it, and tools that take several files get
 * [Up][Down][Remove] buttons. Rows with a problem stay visible but are
 * skipped; [Next] waits for enough usable files.
 */
import { Button, EmptyState, IconButton, StickyActions, iconPx } from '../../ds'
import { useRef } from 'react'
import type { InspectResult } from '../engine/types'
import { pdfToolsIcons } from '../../components/icons/pdfTools'
import { IconChevronDown, IconClose } from '../../components/MobileIcons'
import { useMobileLocale, type MobileStringKey } from '../../i18n'
import type { ToolFile } from '../engine/types'
import type { MobilePdfToolId } from '../catalog'
import { formatBytes, problemKey } from './format'
import { ProblemNote } from './ProblemNote'

export interface FileEntry {
  readonly id: number
  readonly file: ToolFile
  readonly sizeBytes: number | null
  /** 'pending' until the engine has looked at the file */
  readonly check: 'pending' | InspectResult
}

export interface FilesStepProps {
  readonly tool: MobilePdfToolId
  readonly entries: readonly FileEntry[]
  readonly backgroundEntry?: FileEntry | null
  readonly takesMany: boolean
  readonly inputKind: 'pdf' | 'image'
  readonly canNext: boolean
  onAdd(files: File[]): void
  onPickBackground?(file: File): void
  onMove(id: number, by: -1 | 1): void
  onRemove(id: number): void
  onNext(): void
}

function hintKey(tool: MobilePdfToolId): MobileStringKey {
  switch (tool) {
    case 'merge':
      return 'pdfToolsHintMerge'
    case 'duplex':
      return 'pdfToolsHintDuplex'
    case 'overlay':
      return 'pdfToolsHintOverlay'
    case 'imagesToPdf':
      return 'pdfToolsHintPhotos'
    case 'decrypt':
      return 'pdfToolsHintDecrypt'
    case 'repair':
      return 'pdfToolsHintRepair'
    default:
      return 'pdfToolsHintOne'
  }
}

export function FilesStep({
  tool,
  entries,
  backgroundEntry = null,
  takesMany,
  inputKind,
  canNext,
  onAdd,
  onPickBackground,
  onMove,
  onRemove,
  onNext,
}: FilesStepProps) {
  const { t, lang } = useMobileLocale()
  const inputRef = useRef<HTMLInputElement | null>(null)
  const bgInputRef = useRef<HTMLInputElement | null>(null)
  const ToolIcon = pdfToolsIcons[tool]
  const addLabel =
    !takesMany && entries.length > 0 ? t('pdfToolsReplaceFile') : t('pdfToolsAddFiles')

  // the page count only when there is one: an encrypted input reads as 0 pages
  const meta = (entry: FileEntry): string => {
    const parts: string[] = []
    if (entry.sizeBytes !== null) parts.push(formatBytes(entry.sizeBytes, lang))
    if (entry.check === 'pending') parts.push(t('pdfToolsRunning'))
    else if (entry.check.ok && inputKind === 'pdf' && entry.check.pages > 0) {
      parts.push(
        entry.check.pages === 1
          ? t('pdfToolsPageCountOne')
          : t('pdfToolsPageCount', { n: entry.check.pages }),
      )
    }
    return parts.join(' · ')
  }

  const renderEntryRow = (
    entry: FileEntry,
    index: number,
    testId = 'pdf-tools-file-row',
    showManyActions = takesMany,
  ) => {
    const nameId = `pdf-tools-file-${entry.id}`
    const problem = entry.check !== 'pending' && !entry.check.ok ? entry.check.problem : null
    return (
      <li
        key={entry.id}
        className="pdf-tools-file-row"
        data-testid={testId}
        data-problem={problem ?? undefined}
        aria-busy={entry.check === 'pending' ? 'true' : undefined}
      >
        <div className="pdf-tools-file-text">
          <span id={nameId} className="pdf-tools-file-name">
            {entry.file.name}
          </span>
          <span className="pdf-tools-file-meta">{meta(entry)}</span>
          {problem && (
            <ProblemNote as="span" className="pdf-tools-file-problem">
              {t(problemKey(problem))}
            </ProblemNote>
          )}
        </div>
        {showManyActions && (
          <div className="pdf-tools-file-actions">
            <IconButton
              label={t('pdfToolsMoveUp')}
              aria-describedby={nameId}
              disabled={index === 0}
              onClick={() => onMove(entry.id, -1)}
              icon={<IconChevronDown size={iconPx('m')} className="pdf-tools-icon-up" />}
            />
            <IconButton
              label={t('pdfToolsMoveDown')}
              aria-describedby={nameId}
              disabled={index === entries.length - 1}
              onClick={() => onMove(entry.id, 1)}
              icon={<IconChevronDown size={iconPx('m')} />}
            />
            <IconButton
              label={t('pdfToolsRemove')}
              aria-describedby={nameId}
              onClick={() => onRemove(entry.id)}
              icon={<IconClose size={iconPx('m')} />}
            />
          </div>
        )}
      </li>
    )
  }

  if (tool === 'overlay') {
    const docEntry = entries[0] ?? null
    return (
      <div className="pdf-tools-files" data-testid="pdf-tools-files">
        <p className="mobile-muted">{t('pdfToolsHintOverlay')}</p>
        <div className="pdf-tools-overlay-slots">
          <section className="pdf-tools-overlay-slot" data-testid="pdf-tools-overlay-document">
            <h2 className="mobile-section-title">{t('pdfToolsLabelDocument')}</h2>
            {docEntry && (
              <ul className="pdf-tools-file-list">
                {renderEntryRow(docEntry, 0, 'pdf-tools-file-row', false)}
              </ul>
            )}
            <div className="pdf-tools-slot-actions">
              <Button variant="secondary" onClick={() => inputRef.current?.click()}>
                {docEntry ? t('pdfToolsReplaceFile') : t('pdfToolsPickFiles')}
              </Button>
            </div>
          </section>
          <section className="pdf-tools-overlay-slot" data-testid="pdf-tools-overlay-background">
            <h2 className="mobile-section-title">{t('pdfToolsLabelBackground')}</h2>
            {backgroundEntry && (
              <ul className="pdf-tools-file-list">
                {renderEntryRow(backgroundEntry, 0, 'pdf-tools-background-row', false)}
              </ul>
            )}
            <div className="pdf-tools-slot-actions">
              <Button variant="secondary" onClick={() => bgInputRef.current?.click()}>
                {backgroundEntry ? t('pdfToolsReplaceBackground') : t('pdfToolsPickBackground')}
              </Button>
            </div>
          </section>
        </div>
        <StickyActions>
          <Button variant="primary" disabled={!canNext} onClick={onNext}>
            {t('pdfToolsNext')}
          </Button>
        </StickyActions>
        <input
          ref={inputRef}
          type="file"
          hidden
          data-testid="pdf-tools-file-input"
          accept="application/pdf,.pdf"
          onChange={(e) => {
            const picked = [...(e.currentTarget.files ?? [])]
            e.currentTarget.value = ''
            if (picked.length > 0) onAdd(picked)
          }}
        />
        <input
          ref={bgInputRef}
          type="file"
          hidden
          data-testid="pdf-tools-background-input"
          accept="application/pdf,.pdf"
          onChange={(e) => {
            const picked = e.currentTarget.files?.[0]
            e.currentTarget.value = ''
            if (picked && onPickBackground) onPickBackground(picked)
          }}
        />
      </div>
    )
  }

  return (
    <div className="pdf-tools-files" data-testid="pdf-tools-files">
      {entries.length === 0 ? (
        <EmptyState plain icon={<ToolIcon size={iconPx('xl')} />} title={t(hintKey(tool))} />
      ) : (
        <p className="mobile-muted">{t(hintKey(tool))}</p>
      )}
      {entries.length > 0 && (
        <ul className="pdf-tools-file-list">
          {entries.map((entry, index) => renderEntryRow(entry, index))}
        </ul>
      )}
      <StickyActions>
        <Button variant="secondary" onClick={() => inputRef.current?.click()}>
          {addLabel}
        </Button>
        <Button variant="primary" disabled={!canNext} onClick={onNext}>
          {t('pdfToolsNext')}
        </Button>
      </StickyActions>
      <input
        ref={inputRef}
        type="file"
        hidden
        data-testid="pdf-tools-file-input"
        accept={inputKind === 'image' ? 'image/*' : 'application/pdf,.pdf'}
        multiple={takesMany}
        onChange={(e) => {
          const picked = [...(e.currentTarget.files ?? [])]
          // the same file can be picked again later
          e.currentTarget.value = ''
          if (picked.length > 0) onAdd(picked)
        }}
      />
    </div>
  )
}
