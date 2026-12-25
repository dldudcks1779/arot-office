// @vitest-environment node
import { expect, it } from 'vitest'
import { openXmind } from '@genoffice/xmind-engine'
import { importThinkWise } from '../src/main/thinkwise'
import { thinkWiseFixture } from './helpers/thinkwise-fixture'

it('keeps Korean multiline text and links duplicate titles by their handles', async () => {
  const bytes = await importThinkWise(thinkWiseFixture(), 'Imported map')
  const opened = await openXmind(bytes)
  expect(opened.status).toBe('ok')
  if (opened.status !== 'ok') return
  const [sheet] = opened.document.sheets
  expect(sheet.title).toBe('Imported map')
  expect(sheet.rootTopic.title).toBe('한글\nPlan')
  const [first, second] = sheet.rootTopic.children!.attached!
  expect(first.title).toBe('Same title')
  expect(first.children?.attached?.map((child) => child.title)).toEqual(['Child'])
  expect(second.title).toBe('Same title')
  expect(second.children).toBeUndefined()
})

it('rejects unsupported input and a corrupted gzip checksum', async () => {
  const damaged = thinkWiseFixture()
  damaged[damaged.length - Buffer.byteLength('0407MINDMAPPER ZIPFILE') - 8] ^= 1
  await expect(importThinkWise(damaged, 'Corrupt')).rejects.toThrow()
  await expect(importThinkWise(Buffer.from('ordinary .twd text'), 'Unknown')).rejects.toThrow()
})

it('rejects branches whose saved handles do not form a rooted tree', async () => {
  const invalid = thinkWiseFixture([
    { parent: 0x11001100, child: 0x22002200 },
    { parent: 0x44004400, child: 0x33003300 },
    { parent: 0x33003300, child: 0x44004400 },
  ])
  await expect(importThinkWise(invalid, 'Invalid tree')).rejects.toThrow()
})
