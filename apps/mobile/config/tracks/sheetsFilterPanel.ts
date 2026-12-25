import type { Plugin } from 'vite'

const FILTER_UI = '@univerjs/sheets-filter-ui'

/** Adapt the pinned filter panel before React mounts its auto-focused search input. */
export function adaptFilterValuePanel(source: string): string {
  const start = source.indexOf('function FilterByValue(props) {')
  const end = source.indexOf('//#endregion', start)
  let panel = source.slice(start, end)
  const changes = [
    ['autoFocus: true,', 'autoFocus: false,'],
    ['itemHeight: 28,', 'itemHeight: 48,'],
    ['treeNodeClassName: `', 'treeNodeClassName: `m-sheets-filter-value '],
  ] as const
  for (const [before, after] of changes) {
    if (start === -1 || end === -1 || panel.split(before).length !== 2) {
      throw new Error(`Univer filter values panel changed: ${before}`)
    }
    panel = panel.replace(before, after)
  }
  return source.slice(0, start) + panel + source.slice(end)
}

export function sheetsFilterPanelPlugin(): Plugin {
  return {
    name: 'ieum-mobile-sheets-filter-panel',
    config: () => ({ optimizeDeps: { exclude: [FILTER_UI] } }),
    transform(source, id) {
      if (!id.replace(/\\/g, '/').endsWith(`/node_modules/${FILTER_UI}/lib/es/index.js`)) {
        return null
      }
      return { code: adaptFilterValuePanel(source), map: null }
    },
  }
}
