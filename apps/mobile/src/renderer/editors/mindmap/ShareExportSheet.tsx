import { HomeSharePdfIcon } from '../../components/icons/home'
import { IconFileText, IconImage, IconShare } from '../../components/MobileIcons'
import { Sheet } from '../../components/Sheet'
import { ActionList, iconPx, type ActionItem } from '../../ds'
import { useMobileLocale } from '../../i18n'
import type { MindmapDocumentController } from './document'

export interface ShareExportSheetProps {
  readonly open: boolean
  readonly doc: MindmapDocumentController
  readonly onClose: () => void
}

/** Modal share sheet offering Original (.xmind), PNG, PDF, and Markdown outline (.md). */
export function ShareExportSheet({ open, doc, onClose }: ShareExportSheetProps) {
  const { t } = useMobileLocale()

  const items: ActionItem[] = [
    {
      id: 'share-original',
      label: t('mindmapShareOriginal'),
      icon: <IconShare size={iconPx('m')} />,
      testId: 'mindmap-share-original',
      onSelect: () => {
        onClose()
        void doc.shareOriginal()
      },
    },
    {
      id: 'share-png',
      label: t('mindmapSharePng'),
      icon: <IconImage size={iconPx('m')} />,
      testId: 'mindmap-share-png',
      onSelect: () => {
        onClose()
        void doc.exportArtifact('png', 'share')
      },
    },
    {
      id: 'share-pdf',
      label: t('mindmapSharePdf'),
      icon: <HomeSharePdfIcon size={iconPx('m')} />,
      testId: 'mindmap-share-pdf',
      onSelect: () => {
        onClose()
        void doc.exportArtifact('pdf', 'share')
      },
    },
    {
      id: 'share-md',
      label: t('mindmapShareMarkdown'),
      icon: <IconFileText size={iconPx('m')} />,
      testId: 'mindmap-share-md',
      onSelect: () => {
        onClose()
        void doc.exportArtifact('md', 'share')
      },
    },
  ]

  return (
    <Sheet
      open={open}
      title={t('mindmapShareTitle')}
      closeLabel={t('cancel')}
      onClose={onClose}
      initialDetent="auto"
      testId="mindmap-share-sheet"
    >
      <ActionList items={items} />
    </Sheet>
  )
}
