/**
 * Result sheet for Document Scan (spec section 6.6, matching the PDF tools ResultSheet pattern).
 *
 * Single result (PDF / single JPEG / .txt / .md): [Open] [Share] [Save copy] +
 * [Copy all text] + [Ask AI] (when AI is on, result is PDF/.txt/.md, and its editor is on) +
 * [Scan more].
 * Multiple JPEGs: [Share all as ZIP] [Save all as ZIP] + per-page rows + [Copy all text] +
 * [Scan more].
 */
import { IconFolderOpen, IconSave, IconShare } from '../../components/MobileIcons'
import { ScanCameraIcon } from '../../components/icons/scan'
import { ScanAskAiIcon, ScanCopyTextIcon } from '../../components/icons/scanOutput'
import { Sheet } from '../../components/Sheet'
import { Button, IconButton, iconPx } from '../../ds'
import { useMobileLocale } from '../../i18n'
import { formatBytes } from '../flow/format'
import type { ScanResultFile } from './scanEngine'
import './scan-output.css'

export interface ScanResultSheetProps {
  readonly files: readonly ScanResultFile[]
  readonly busy: boolean
  readonly canScanMore: boolean
  readonly canOpen: (file: ScanResultFile) => boolean
  readonly canCopyText?: boolean
  readonly canAskAi?: boolean
  readonly onOpen: (index: number) => void
  readonly onShare: (index: number) => void
  readonly onSave: (index: number) => void
  readonly onZipShare: () => void
  readonly onZipSave: () => void
  readonly onCopyAllText?: () => void
  readonly onAskAi?: (index: number) => void
  readonly onScanMore: () => void
  readonly onClose: () => void
}

export function ScanResultSheet({
  files,
  busy,
  canScanMore,
  canOpen,
  canCopyText = false,
  canAskAi = false,
  onOpen,
  onShare,
  onSave,
  onZipShare,
  onZipSave,
  onCopyAllText,
  onAskAi,
  onScanMore,
  onClose,
}: ScanResultSheetProps) {
  const { t, lang } = useMobileLocale()
  const single = files.length === 1
  const showCopy = canCopyText && Boolean(onCopyAllText)
  const showAskAi = single && canAskAi && Boolean(onAskAi)

  return (
    <Sheet
      open
      title={t('scanResultTitle')}
      closeLabel={t('scanClose')}
      onClose={onClose}
      initialDetent={single ? 'medium' : 'large'}
      testId="scan-result-sheet"
    >
      <div className="pdf-tools-result" aria-busy={busy ? 'true' : undefined}>
        <p className="pdf-tools-result-done" role="status">
          {single
            ? t('scanResultDoneOne', { name: files[0]!.name })
            : t('scanResultDoneMany', { n: files.length })}
        </p>

        {single ? (
          <>
            <p className="pdf-tools-result-size" data-testid="scan-result-size">
              {formatBytes(files[0]!.sizeBytes ?? files[0]!.bytes.length, lang)}
            </p>
            <div className="pdf-tools-step-actions">
              {canOpen(files[0]!) && (
                <Button
                  variant="secondary"
                  disabled={busy}
                  onClick={() => onOpen(0)}
                  data-testid="scan-result-open"
                >
                  {t('scanOpen')}
                </Button>
              )}
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => onShare(0)}
                data-testid="scan-result-share"
              >
                {t('scanShare')}
              </Button>
              <Button
                variant="primary"
                disabled={busy}
                onClick={() => onSave(0)}
                data-testid="scan-result-save"
              >
                {t('scanSaveCopy')}
              </Button>
            </div>
          </>
        ) : (
          <>
            <div className="pdf-tools-step-actions">
              <Button
                variant="secondary"
                disabled={busy}
                onClick={onZipShare}
                data-testid="scan-result-zip-share"
              >
                {t('scanZipShareAll')}
              </Button>
              <Button
                variant="primary"
                disabled={busy}
                onClick={onZipSave}
                data-testid="scan-result-zip-save"
              >
                {t('scanZipSaveAll')}
              </Button>
            </div>
            <ul className="pdf-tools-file-list">
              {files.map((file, index) => {
                const nameId = `scan-result-row-${index}`
                return (
                  <li
                    key={`${index}-${file.name}`}
                    className="pdf-tools-file-row"
                    data-testid="scan-result-row"
                  >
                    <div className="pdf-tools-file-text">
                      <span id={nameId} className="pdf-tools-file-name">
                        {file.name}
                      </span>
                      <span className="pdf-tools-file-meta">
                        {formatBytes(file.sizeBytes ?? file.bytes.length, lang)}
                      </span>
                    </div>
                    <div className="pdf-tools-file-actions">
                      {canOpen(file) && (
                        <IconButton
                          label={t('scanOpen')}
                          aria-describedby={nameId}
                          disabled={busy}
                          onClick={() => onOpen(index)}
                          icon={<IconFolderOpen size={iconPx('m')} />}
                        />
                      )}
                      <IconButton
                        label={t('scanShare')}
                        aria-describedby={nameId}
                        disabled={busy}
                        onClick={() => onShare(index)}
                        icon={<IconShare size={iconPx('m')} />}
                      />
                      <IconButton
                        label={t('scanSaveCopy')}
                        aria-describedby={nameId}
                        disabled={busy}
                        onClick={() => onSave(index)}
                        icon={<IconSave size={iconPx('m')} />}
                      />
                    </div>
                  </li>
                )
              })}
            </ul>
          </>
        )}

        {(showCopy || showAskAi) && (
          <div className="scan-result-secondary-actions">
            {showCopy && onCopyAllText && (
              <Button
                variant="secondary"
                icon={<ScanCopyTextIcon size={iconPx('s')} />}
                disabled={busy}
                onClick={onCopyAllText}
                data-testid="scan-result-copy-text"
              >
                {t('scanCopyAllText')}
              </Button>
            )}
            {showAskAi && onAskAi && (
              <Button
                variant="secondary"
                icon={<ScanAskAiIcon size={iconPx('s')} />}
                disabled={busy}
                onClick={() => onAskAi(0)}
                data-testid="scan-result-ask-ai"
              >
                {t('scanAskAi')}
              </Button>
            )}
          </div>
        )}

        {canScanMore && (
          <div className="scan-result-more">
            <Button
              variant="ghost"
              icon={<ScanCameraIcon size={iconPx('s')} />}
              disabled={busy}
              onClick={onScanMore}
              data-testid="scan-result-scan-more"
            >
              {t('scanAddMore')}
            </Button>
          </div>
        )}
      </div>
    </Sheet>
  )
}
