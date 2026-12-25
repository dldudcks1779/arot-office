import type { Params } from '@genoffice/i18n'
import type { MapStrings } from '../../../../../mindmap/src/renderer/map/controller'
import type { OpenFailure } from '../../../../../mindmap/src/renderer/document/open'
import type { MobileStringKey } from '../../i18n/strings'

export type MindmapTranslate = (key: MobileStringKey, params?: Params) => string

/** Builds the PC `MapController` string bundle from mobile's 22-language mindmap dictionary. */
export function buildMapStrings(t: MindmapTranslate): MapStrings {
  return {
    newTopic: t('mindmapNewTopic'),
    summary: t('mindmapSummary'),
    menu: {
      addChild: t('mindmapMeAddChild'),
      addParent: t('mindmapMeAddParent'),
      addSibling: t('mindmapMeAddSibling'),
      removeNode: t('mindmapMeRemoveNode'),
      focus: t('mindmapMeFocus'),
      cancelFocus: t('mindmapMeCancelFocus'),
      moveUp: t('mindmapMeMoveUp'),
      moveDown: t('mindmapMeMoveDown'),
      link: t('mindmapMeLink'),
      linkBidirectional: t('mindmapMeLinkBidirectional'),
      clickTips: t('mindmapMeClickTips'),
      summary: t('mindmapMeSummary'),
    },
    menuRelationship: t('mindmapRelationship'),
    menuLabel: t('mindmapLabel'),
    menuNote: t('mindmapNote'),
    menuLink: t('mindmapLink'),
    menuInsertPicture: t('mindmapPicture'),
    menuRemovePicture: t('mindmapPictureRemove'),
    menuAddBoundary: t('mindmapBoundary'),
    decoration: {
      priority: [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => t('mindmapMarkerPriority', { n })),
      progress: [0, 13, 25, 38, 50, 63, 75, 88, 100].map((percent) =>
        t('mindmapMarkerProgress', { percent }),
      ),
      flag: t('mindmapMarkerFlag'),
      star: t('mindmapMarkerStar'),
      otherMarker: t('mindmapMarkerOther'),
      pictureNotShown: t('mindmapPictureNotShown'),
    },
  }
}

/** Maps an xmind-engine open refusal status to its localized mobile message key. */
export function openFailureMessageKey(status: OpenFailure): MobileStringKey {
  switch (status) {
    case 'legacy-format':
      return 'mindmapOpenLegacy'
    case 'encrypted':
      return 'mindmapOpenEncrypted'
    case 'rejected':
      return 'mindmapOpenRejected'
    case 'unreadable':
    default:
      return 'mindmapOpenUnreadable'
  }
}

/** Strips `.xmind` suffix for clean export filenames while preserving version dots. */
export function exportBaseName(fileName: string): string {
  const trimmed = fileName.trim()
  if (!trimmed) return 'mindmap'
  const stripped = trimmed.replace(/\.xmind$/i, '')
  return stripped || 'mindmap'
}
