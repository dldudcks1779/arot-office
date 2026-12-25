import { describe, expect, it } from 'vitest'
import { LANGS, type Lang } from '@genoffice/i18n'
import { scanStrings } from '../src/renderer/i18n/scan'

const AREAS = ['base', 'review', 'output', 'home', 'insert', 'camera', 'book'] as const
type ScanArea = (typeof AREAS)[number]

// Baseline scan keys migrated from flat i18n/scan/<lang>.ts into base/.
const BASELINE_SCAN_KEYS = [
  'scanAddMore',
  'scanAddPhotos',
  'scanCardDesc',
  'scanClose',
  'scanContinue',
  'scanCreate',
  'scanCreateWithoutOcr',
  'scanDefaultNamePrefix',
  'scanDeletePage',
  'scanErrFailed',
  'scanErrImportFailed',
  'scanErrNoText',
  'scanErrSaveFailed',
  'scanErrShareFailed',
  'scanErrTooLarge',
  'scanFileNameLabel',
  'scanFormatJpeg',
  'scanFormatLabel',
  'scanFormatMd',
  'scanFormatPdf',
  'scanFormatTxt',
  'scanGroupTitle',
  'scanHomeCreateAction',
  'scanMoveNext',
  'scanMovePrev',
  'scanNoticeBody',
  'scanNoticeCancel',
  'scanNoticeImportPhotos',
  'scanNoticeStart',
  'scanNoticeTitle',
  'scanOcrHintIos15',
  'scanOcrHintJpeg',
  'scanOcrHintMlKitSkipped',
  'scanOcrHintPdf',
  'scanOcrHintRequired',
  'scanOcrTitle',
  'scanOfflineOcrMessage',
  'scanOpen',
  'scanPageLabel',
  'scanPageSelected',
  'scanPagesHeading',
  'scanProcessingBuild',
  'scanProcessingOcr',
  'scanResultDoneMany',
  'scanResultDoneOne',
  'scanResultTitle',
  'scanRetry',
  'scanRotatePage',
  'scanSaveCopy',
  'scanSavedToast',
  'scanShare',
  'scanStop',
  'scanStopConfirm',
  'scanTitle',
  'scanUnavailableDeviceTitle',
  'scanUnavailableGeneric',
  'scanUnavailableLowMemory',
  'scanUnavailableNoCamera',
  'scanUnavailableNoGms',
  'scanUnavailableOfflineBody',
  'scanUnavailableOfflineTitle',
  'scanUnavailablePermissionBody',
  'scanUnavailablePermissionTitle',
  'scanZipSaveAll',
  'scanZipShareAll',
] as const

async function loadAreaDict(area: ScanArea, lang: Lang): Promise<Record<string, string>> {
  const mod = (await import(`../src/renderer/i18n/scan/${area}/${lang}.ts`)) as Record<
    string,
    Record<string, string>
  >
  const exportName = lang === 'zh-TW' ? 'zhTW' : lang
  const dict = mod[exportName]
  expect(dict, `${area}/${lang}.ts should export ${exportName}`).toBeDefined()
  return dict
}

describe('scan i18n area split', () => {
  it('keeps the exact baseline scan keys in base/ across all UI languages', async () => {
    const expected = [...BASELINE_SCAN_KEYS].sort()
    for (const lang of LANGS) {
      const baseDict = await loadAreaDict('base', lang)
      expect(Object.keys(baseDict).sort(), `base/${lang} keys`).toEqual(expected)
    }
  })

  it('has matching keys across all UI languages within every area and no key overlap across areas', async () => {
    const areaZhKeys: Record<ScanArea, string[]> = {
      base: [],
      review: [],
      output: [],
      home: [],
      insert: [],
      camera: [],
      book: [],
    }

    const ownerByKey = new Map<string, ScanArea>()
    const clashes: string[] = []

    for (const area of AREAS) {
      const zhDict = await loadAreaDict(area, 'zh')
      const keys = Object.keys(zhDict).sort()
      areaZhKeys[area] = keys
      for (const key of keys) {
        expect(key.startsWith('scan'), `${area}.zh key ${key} must start with scan`).toBe(true)
        const existing = ownerByKey.get(key)
        if (existing) {
          clashes.push(`${key} is defined in both ${existing} and ${area}`)
        } else {
          ownerByKey.set(key, area)
        }
      }
    }
    expect(clashes).toEqual([])

    for (const area of AREAS) {
      for (const lang of LANGS) {
        const dict = await loadAreaDict(area, lang)
        expect(Object.keys(dict).sort(), `${area}/${lang} keys`).toEqual(areaZhKeys[area])
      }
    }

    expect(areaZhKeys.review).not.toContain('scanDragReorderHint')
    expect(areaZhKeys.home).toContain('scanShortcutDisabledToast')
  })

  it('merges all 7 areas into scanStrings for all UI languages with no missing or extra keys', async () => {
    expect(Object.keys(scanStrings).sort()).toEqual([...LANGS].sort())

    for (const lang of LANGS) {
      const expectedMerged: Record<string, string> = {}
      for (const area of AREAS) {
        const dict = await loadAreaDict(area, lang)
        Object.assign(expectedMerged, dict)
      }
      const actual = scanStrings[lang] as Record<string, string>
      expect(Object.keys(actual).sort(), `scanStrings.${lang} keys`).toEqual(
        Object.keys(expectedMerged).sort(),
      )
      expect(actual, `scanStrings.${lang} values`).toEqual(expectedMerged)
      for (const key of BASELINE_SCAN_KEYS) {
        expect(actual[key], `scanStrings.${lang}.${key}`).toBe(expectedMerged[key])
      }
    }
  })
})
