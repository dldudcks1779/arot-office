// Pinned design system hits: which group owns a file, and how hits compare with pins.
export const GROUPS = [
  'shell',
  'hwp',
  'docx',
  'home',
  'settings',
  'pdf',
  'pdfTools',
  'web',
  'readers',
  'ai',
  'sheets',
  'shared',
] as const
export type Group = (typeof GROUPS)[number]

export const KINDS = ['icons', 'layering', 'selected'] as const
export type Kind = (typeof KINDS)[number]

/** One group's pins: `<file under src/renderer>: <hit>`, one line per hit, repeats counted. */
export type GroupPins = Partial<Record<Kind, readonly string[]>>

// First match wins, so a file belongs to exactly one group.
const GROUP_RULES: ReadonlyArray<readonly [RegExp, Group]> = [
  [/^shell\/hwp-sheets\.css$/, 'hwp'],
  [/^shell\//, 'shell'],
  [/^ai\//, 'ai'],
  [/^components\/AiSheetPanel/, 'ai'],
  [/^settings\/sections\/AiSection\./, 'ai'],
  [/^styles\/m-ai\.css$/, 'ai'],
  [/^(?:tools\/|home\/ToolsTab)/, 'pdfTools'],
  [/^(?:home\/|components\/HomeScreen)/, 'home'],
  [/^styles\/m-home\.css$/, 'home'],
  [/^settings\//, 'settings'],
  [/^styles\/m-settings\.css$/, 'settings'],
  [/^editors\/docx\//, 'docx'],
  [/^editors\/pdf\//, 'pdf'],
  [/^editors\/readers\//, 'readers'],
  [/^editors\/sheets\//, 'sheets'],
  [/^editors\/(?:html\/|markdown)/i, 'web'],
  [/^(?:editors|components)\/hwp/i, 'hwp'],
]

/** The group that owns a renderer file; anything no screen group claims is shared. */
export function groupOf(file: string): Group {
  return GROUP_RULES.find(([rule]) => rule.test(file))?.[1] ?? 'shared'
}

export function pinFile(pin: string): string {
  return pin.slice(0, pin.indexOf(': '))
}

const normalize = (hit: string): string => hit.replace(/\s+/g, ' ')

/** Hits beyond their pinned count. A pin without a hit is fine: that violation was fixed. */
export function unpinnedHits(hits: readonly string[], pins: readonly string[]): string[] {
  const left = new Map<string, number>()
  for (const pin of pins.map(normalize)) left.set(pin, (left.get(pin) ?? 0) + 1)
  return hits
    .map(normalize)
    .filter((hit) => {
      const count = left.get(hit) ?? 0
      left.set(hit, count - 1)
      return count <= 0
    })
    .sort()
}

/** Pins listed in a group (by file name) that does not own their file. */
export function misplacedPins(groups: Readonly<Record<string, GroupPins>>): string[] {
  return Object.entries(groups).flatMap(([group, pins]) =>
    KINDS.flatMap((kind) => pins[kind] ?? [])
      .filter((pin) => groupOf(pinFile(pin)) !== group)
      .map((pin) => `${group}: ${pin}`),
  )
}

/** Pinned files that are not among the scanned ones. */
export function missingFiles(
  groups: Readonly<Record<string, GroupPins>>,
  files: ReadonlySet<string>,
): string[] {
  const pinned = Object.values(groups).flatMap((pins) =>
    KINDS.flatMap((kind) => (pins[kind] ?? []).map(pinFile)),
  )
  return [...new Set(pinned)].filter((file) => !files.has(file)).sort()
}
