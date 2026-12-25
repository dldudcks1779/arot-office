import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'

it('sizes the observed page row to include its overflowing pages', () => {
  const here = dirname(fileURLToPath(import.meta.url))
  const css = readFileSync(join(here, '../src/renderer/styles.css'), 'utf8')
  const rowRule = css.match(/^\.pdf-row\s*\{[^}]*\}/m)?.[0]
  expect(rowRule).toBeDefined()

  const sheet = new CSSStyleSheet()
  sheet.insertRule(rowRule!)
  const row = sheet.cssRules[0] as CSSStyleRule
  expect(row.style.getPropertyValue('min-width')).toBe('max-content')
})
