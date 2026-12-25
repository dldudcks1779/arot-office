// @vitest-environment node
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { expect, it } from 'vitest'
import { adaptFilterValuePanel } from '../config/tracks/sheetsFilterPanel'

it('adapts the installed values panel without changing other filter modes', () => {
  const require = createRequire(import.meta.url)
  const entry = require.resolve('@univerjs/sheets-filter-ui')
  const source = readFileSync(resolve(dirname(entry), '../es/index.js'), 'utf8')
  const adapted = adaptFilterValuePanel(source)
  const start = source.indexOf('function FilterByValue(props) {')
  const end = adapted.indexOf('//#endregion', start)
  const values = adapted.slice(start, end)

  expect(adapted.slice(0, start)).toBe(source.slice(0, start))
  expect(adapted.slice(end)).toBe(source.slice(source.indexOf('//#endregion', start)))
  expect(values).toContain('autoFocus: false,')
  expect(values).toContain('itemHeight: 48,')
  expect(values).toContain('treeNodeClassName: `m-sheets-filter-value ')
})
