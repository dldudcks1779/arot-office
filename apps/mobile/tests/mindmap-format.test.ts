import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { pdfSuggestedName } from '@genoffice/mobile-bridge/print'

const here = dirname(fileURLToPath(import.meta.url))
const nativeConfig = resolve(here, '..', 'native-config')

describe('xmind format registration', () => {
  it('replaces .xmind with .pdf in suggested print names', () => {
    expect(pdfSuggestedName('roadmap.xmind')).toBe('roadmap.pdf')
    expect(pdfSuggestedName('v2.1-plan.XMIND')).toBe('v2.1-plan.pdf')
  })

  it('registers xmind MIME types on Android and UTI on iOS under V1 markers', () => {
    const androidXml = readFileSync(
      join(nativeConfig, 'android', 'intent-filters-fragment.xml'),
      'utf8',
    )
    expect(androidXml.split('application/vnd.xmind.workbook').length - 1).toBe(2)
    expect(androidXml.split('application/x-xmind').length - 1).toBe(2)

    const iosPlist = readFileSync(join(nativeConfig, 'ios', 'Info-fragment.plist'), 'utf8')
    expect(iosPlist).toContain('<string>org.xmind.openformat.xmind</string>')
    expect(iosPlist).toContain('<string>xmind</string>')
    expect(iosPlist).toContain('<string>application/vnd.xmind.workbook</string>')
  })
})
