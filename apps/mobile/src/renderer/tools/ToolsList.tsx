/**
 * The PDF tools list (spec 5.2): the two intro lines, the four groups of
 * tool cards and the "in the PDF editor" card. Drawn inside the home [Tools] tab
 * and as the first step of the full-screen tools layer. No AI here.
 */
import { ListRow, iconPx } from '../ds'
import { isMobileCommandError } from '@genoffice/mobile-bridge/transport'
import { pdfToolsIcons } from '../components/icons/pdfTools'
import { ScanDocumentIcon } from '../components/icons/scan'
import type { HomeHost } from '../home/homeHost'
import { useMobileLocale } from '../i18n'
import {
  SCAN_TOOL_CARD,
  TOOL_GROUPS,
  toolDescKey,
  toolNameKey,
  type MobilePdfToolId,
} from './catalog'
import { useEditorOpens } from './env'
import './pdfTools.css'

export interface ToolsListProps {
  readonly host: HomeHost
  onPickTool(tool: MobilePdfToolId): void
  /** Opens the mobile-only Document Scan flow (v2 track V2) when shown at the top of the list. */
  onPickScan?(): void
  /** Called once the edit card opened a PDF in the editor (the tools layer closes) */
  onLeave?(): void
}

export function ToolsList({ host, onPickTool, onPickScan, onLeave }: ToolsListProps) {
  const { t } = useMobileLocale()
  const editorOpens = useEditorOpens()
  const EditIcon = pdfToolsIcons.edit

  const openInEditor = async () => {
    try {
      const session = await host.client.pickOpenFile(['pdf'])
      await host.openSession(session)
      onLeave?.()
    } catch (err) {
      if (isMobileCommandError(err) && err.code === 'USER_CANCELLED') return
      host.showToast({ message: t('pdfToolsErrFailed'), tone: 'error' })
    }
  }

  return (
    <div className="pdf-tools-list" data-testid="pdf-tools-list">
      <div className="pdf-tools-intro">
        <p className="mobile-muted">{t('pdfToolsIntro')}</p>
        <p className="mobile-muted">{t('pdfToolsDeviceNote')}</p>
      </div>
      {onPickScan && (
        <section className="pdf-tools-group" data-testid="pdf-tools-scan-group">
          <h2 className="mobile-section-title">{t(SCAN_TOOL_CARD.groupTitleKey)}</h2>
          <ul className="pdf-tools-cards">
            <li>
              <ListRow
                testId="pdf-tool-scan"
                onPress={onPickScan}
                leading={<ScanDocumentIcon size={iconPx('m')} />}
                title={t(SCAN_TOOL_CARD.titleKey)}
                subtitle={t(SCAN_TOOL_CARD.descKey)}
              />
            </li>
          </ul>
        </section>
      )}
      {TOOL_GROUPS.map((group) => (
        <section key={group.titleKey} className="pdf-tools-group">
          <h2 className="mobile-section-title">{t(group.titleKey)}</h2>
          <ul className="pdf-tools-cards">
            {group.tools.map((tool) => {
              const Icon = pdfToolsIcons[tool]
              return (
                <li key={tool}>
                  <ListRow
                    testId={`pdf-tool-${tool}`}
                    onPress={() => onPickTool(tool)}
                    leading={<Icon size={iconPx('m')} />}
                    title={t(toolNameKey(tool))}
                    subtitle={t(toolDescKey(tool))}
                  />
                </li>
              )
            })}
          </ul>
        </section>
      ))}
      {editorOpens('pdf') && (
        <section className="pdf-tools-group">
          <h2 className="mobile-section-title">{t('pdfToolsGroupEditor')}</h2>
          <ul className="pdf-tools-cards">
            <li>
              <ListRow
                testId="pdf-tool-edit"
                onPress={() => void openInEditor()}
                leading={<EditIcon size={iconPx('m')} />}
                title={t('pdfToolsEditCard')}
                subtitle={t('pdfToolsEditCardDesc')}
              />
            </li>
          </ul>
        </section>
      )}
    </div>
  )
}
