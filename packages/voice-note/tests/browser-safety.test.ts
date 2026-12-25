import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const SRC = resolve(import.meta.dirname, '../src')

/** The phone builds for ES2022, which lets all of these through: the iPhone app starts at iOS 15.0. */
const TOO_NEW: [string, RegExp][] = [
  ['node:* imports', /['"]node:/],
  ['Buffer', /\bBuffer\b/],
  ['require()', /\brequire\s*\(/],
  ['at()', /\.at\(/],
  ['findLast()', /\.findLast(Index)?\(/],
  ['toSorted() and its like', /\.to(Sorted|Reversed|Spliced)\(|\.with\(/],
  ['structuredClone()', /\bstructuredClone\b/],
  ['Object.hasOwn()', /\bhasOwn\b/],
  ['crypto.randomUUID()', /\brandomUUID\(/],
  ['lookbehind', /\(\?<[=!]/],
  ['static blocks', /\bstatic\s*\{/],
  ['for await', /\bfor await\b/],
  ['throwIfAborted()', /\bthrowIfAborted\b/],
]

describe('code the phone can run', () => {
  const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' }).filter((file) =>
    file.endsWith('.ts'),
  )

  it.each(files)('%s', (file) => {
    const code = readFileSync(join(SRC, file), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '')
    for (const [what, pattern] of TOO_NEW) expect(code, what).not.toMatch(pattern)
  })
})
