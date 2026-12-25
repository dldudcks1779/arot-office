import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import { describe, expect, it, vi } from 'vitest'
import { RENDERER_SCHEME } from '../../../packages/electron-utils/src/renderer-scheme'
import {
  AGENT_PLUGIN_MODULE,
  APP_SCHEME,
  HANCOM_KEYS_MODULE,
  MOBILE_SCHEME,
  PASSWORD_FLAG,
  PC_FONTS_MODULE,
  STUDIO_PATCHES,
  WHEEL_ZOOM_MODULE,
  applyPatch,
  hancomHooks,
  missingHancomCommands,
  missingPluginHooks,
  noteTextHooks,
  patchTargets,
  pluginHooks,
  textboxEditHooks,
} from '../scripts/rhwp-patches.mjs'
import { AGENT_PLUGIN_ID, EASY_WORDS_COMMAND } from '../studio-plugin/agent-plugin.mjs'
import {
  INDEX_MARK_COMMAND,
  INDEX_REFRESH_COMMAND,
  INDEX_REFRESH_CONTEXT_COMMAND,
  TOC_REFRESH_COMMAND,
  TOC_REFRESH_CONTEXT_COMMAND,
} from '../studio-plugin/toc-dialogs.mjs'

const require = createRequire(import.meta.url)

describe('rhwp scheme patches', () => {
  it('admit the scheme the packaged renderers are served from', () => {
    expect(APP_SCHEME).toBe(RENDERER_SCHEME)
  })

  it('apply to the installed @rhwp/editor transport', () => {
    const transport = join(dirname(require.resolve('@rhwp/editor')), 'transport.js')
    const patched = applyPatch('sdk-scheme', readFileSync(transport, 'utf8'))
    expect(patched).toContain(`targetUrl.protocol !== '${APP_SCHEME}:'`)
    expect(patched).toContain(`targetUrl.protocol !== '${MOBILE_SCHEME}:'`)
    // http and https stay accepted: the dev server origin depends on them
    expect(patched).toContain("targetUrl.protocol !== 'http:' && targetUrl.protocol !== 'https:'")
  })

  it('patch the studio origin check', () => {
    const source = "    return protocol === 'http:' || protocol === 'https:';\n"
    expect(applyPatch('studio-scheme', source)).toBe(
      `    return protocol === 'http:' || protocol === 'https:' || protocol === '${APP_SCHEME}:' || protocol === '${MOBILE_SCHEME}:';\n`,
    )
  })
})

describe('rhwp password-flag patch', () => {
  it('adds the protection flag to the command context, next to the dirty flag', () => {
    const source = [
      '  return {',
      '    hasDocument: hasDoc,',
      '    isDirty: documentState.isDirty(),',
      '  };',
      '',
    ].join('\n')
    expect(applyPatch('studio-password-flag', source)).toBe(
      [
        '  return {',
        '    hasDocument: hasDoc,',
        '    isDirty: documentState.isDirty(),',
        `    ${PASSWORD_FLAG}: wasm.requiresPasswordForSave,`,
        '  };',
        '',
      ].join('\n'),
    )
  })
})

describe('late document arrival', () => {
  it('waits for both the open session and initialization to finish', () => {
    const source = '({\n    hasDocument: hasDoc,\n})'
    const patched = applyPatch('studio-document-ready', source)
    const ready = (hasDoc: boolean, pending: boolean, pendingInitialization: object | null) =>
      runInNewContext(patched, { hasDoc, documentOpenSession: { pending }, pendingInitialization })
    expect(ready(true, true, null)).toMatchObject({ hasDocument: true, documentReady: false })
    expect(ready(true, false, {})).toMatchObject({ hasDocument: true, documentReady: false })
    expect(ready(false, false, null).documentReady).toBe(false)
    expect(ready(true, false, null).documentReady).toBe(true)
  })
})

describe('rhwp mobile unload guard patch', () => {
  it.each([
    ['?host=ieum-mobile', true, 0],
    ['?chrome=embed', true, 1],
    ['?host=other', true, 1],
    ['?host=ieum-mobile', false, 1],
  ])(
    'preserves the guard unless the mobile shell embeds Studio (%s, %s)',
    (search, embedded, count) => {
      const patch = 'studio-mobile-unload-guard'
      const code = applyPatch(patch, 'documentState.installBeforeUnload(window);')
      const window = { location: { search }, parent: {} }
      if (!embedded) window.parent = window
      let installed = 0
      runInNewContext(code, {
        window,
        URLSearchParams,
        documentState: {
          installBeforeUnload: () => {
            installed += 1
          },
        },
      })
      expect(installed).toBe(count)
      expect(STUDIO_PATCHES).toContain(patch)
    },
  )
})

describe('rhwp mobile section selection patch', () => {
  it.each([
    [
      'edit',
      [
        [0, 2, 3, 5, 80],
        [1, 0, 0, 2, 80],
        [2, 0, 0, 4, 7],
      ],
    ],
    [
      'view',
      [
        [0, 2, 3, 5, 80],
        [1, 0, 0, 2, 80],
        [2, 0, 0, 4, 7],
      ],
    ],
    [undefined, [[0, 2, 3, 4, 7]]],
  ])('paints each section for the mobile host (%s)', (mode, expected) => {
    const patch = 'studio-mobile-section-selection'
    const code = applyPatch(
      patch,
      [
        '        rects = this.wasm.getSelectionRects(',
        '          start.sectionIndex,',
        '          start.paragraphIndex, start.charOffset,',
        '          end.paragraphIndex, end.charOffset,',
        '        );',
      ].join('\n'),
    )
    const selection = runInNewContext(`let rects;\n${code}\nrects`, {
      start: { sectionIndex: 0, paragraphIndex: 2, charOffset: 3 },
      end: { sectionIndex: 2, paragraphIndex: 4, charOffset: 7 },
      container: {
        ownerDocument: { documentElement: { dataset: { ieumMobileTextSelection: mode } } },
      },
      wasm: {
        getParagraphCount: (section: number) => (section === 0 ? 6 : 3),
        getParagraphLength: () => 80,
        getSelectionRects: (...args: number[]) => [args],
      },
    })
    expect(selection).toEqual(expected)
    expect(STUDIO_PATCHES).toContain(patch)
  })
})

describe('rhwp 문자표 grid patch', () => {
  // the shape of rhwp-studio v0.9.1 src/style.css: @imports first, then its own rules
  const source = [
    "@import './styles/find-dialog.css';",
    "@import './styles/symbols-dialog.css';",
    "@import './styles/theme-oldschool.css';",
    '',
    ':root.rhwp-busy,',
    ':root.rhwp-busy * { cursor: wait !important; }',
    '',
  ].join('\r\n')

  it('gives every block the same cell size, after every @import', () => {
    const patched = applyPatch('studio-symbols-grid', source)
    const added = patched.slice(patched.indexOf('cursor: wait !important; }'))
    // the columns no longer grow to a cell's content, and the rows no longer fill the box
    expect(added).toContain('.sym-dialog .sym-char-grid {')
    expect(added).toContain('grid-template-columns: repeat(16, minmax(0, 1fr));')
    expect(added).toContain('align-content: start;')
    expect(added).toContain('overflow-x: hidden;')
    expect(added).toContain('.sym-dialog .sym-char-grid .sym-cell {')
    expect(added).toContain('min-width: 0;')
    // CSS drops an @import that follows a rule
    expect(patched.lastIndexOf('@import')).toBeLessThan(patched.indexOf('.sym-dialog'))
    // the Windows checkout's line ends survive
    expect(
      patched.split('\n').every((line, i, all) => i === all.length - 1 || line.endsWith('\r')),
    ).toBe(true)
    expect(STUDIO_PATCHES).toContain('studio-symbols-grid')
  })

  it('stops when the studio no longer loads the dialog sheet', () => {
    expect(() =>
      applyPatch(
        'studio-symbols-grid',
        source.replace("@import './styles/symbols-dialog.css';\r\n", ''),
      ),
    ).toThrow(/studio-symbols-grid/)
  })
})

describe('rhwp plugin-allow patch', () => {
  it('lets the studio load the app plugin, and nothing else new', () => {
    const source = [
      'async function resolvePlugin(id: string): Promise<StudioPlugin | null> {',
      "  if (id === 'hwpctrl') return hwpctrlPlugin;",
      "  if (import.meta.env.DEV && id === 'dev-probe') {",
      '    return devProbePlugin;',
      '  }',
      '  return null;',
      '}',
      '',
    ].join('\n')
    const patched = applyPatch('studio-plugin-allow', source)
    expect(patched).toContain(`if (id === '${AGENT_PLUGIN_ID}') {`)
    expect(patched).toContain(`import('${AGENT_PLUGIN_MODULE}')`)
    // the studio's own entries stay, in their order
    expect(patched.indexOf("id === 'hwpctrl'")).toBeLessThan(patched.indexOf(AGENT_PLUGIN_ID))
    expect(patched).toContain("  if (import.meta.env.DEV && id === 'dev-probe') {")
    expect(patched.split('if (').length).toBe(source.split('if (').length + 1)
  })
})

describe('a patch whose text is gone', () => {
  it('fails loudly instead of building an unpatched editor', () => {
    expect(() => applyPatch('sdk-scheme', 'export class EditorTransport {}')).toThrow(/rhwp patch/)
    expect(() => applyPatch('studio-scheme', 'export const x = 1')).toThrow(/rhwp patch/)
    expect(() => applyPatch('studio-password-flag', 'return { hasDocument }')).toThrow(/rhwp patch/)
    expect(() => applyPatch('studio-plugin-allow', 'return null')).toThrow(/rhwp patch/)
  })

  it('refuses to guess between two matches', () => {
    const twice = "return protocol === 'http:' || protocol === 'https:';\n".repeat(2)
    expect(() => applyPatch('studio-scheme', twice)).toThrow(/exactly one/)
  })
})

describe('what the plugin reaches into the studio for', () => {
  const complete = (file: string) => {
    const needles = [...pluginHooks, ...hancomHooks, ...noteTextHooks, ...textboxEditHooks]
      .filter((hook) => hook.file === file)
      .flatMap((hook) => hook.needles)
    return needles.length > 0 ? needles.join('\n') : null
  }

  it('is all there in a source that has every name', () => {
    expect(missingPluginHooks(complete)).toEqual([])
  })

  it('names the file and the name when one is gone', () => {
    const renamed = (file: string) =>
      (complete(file) ?? '').replace('getSelectionOrdered()', 'selectionInOrder()')
    expect(missingPluginHooks(renamed)).toEqual(['src/engine/cursor.ts: getSelectionOrdered()'])
  })

  it('counts every name of a file that is gone', () => {
    const gone = (file: string) => (file === 'src/automation/types.ts' ? null : complete(file))
    expect(missingPluginHooks(gone)).toEqual([
      'src/automation/types.ts: registerCommand(def: ExtCommandDef): void',
    ])
  })
})

describe('rhwp format-copy safety patch', () => {
  const source = [
    'const FORMAT_COPY_CELL_KEYS: Array<keyof CellProperties> = [',
    "  'cellProtect',",
    "  'fieldName',",
    "  'editableInForm',",
    "  'borderFillId',",
    '];',
  ].join('\n')

  it('drops the form field name and editability from a copied cell look', () => {
    const patched = applyPatch('studio-format-copy-safety', source)
    expect(patched).not.toContain("'fieldName'")
    expect(patched).not.toContain("'editableInForm'")
    expect(patched).toContain("'cellProtect'")
    expect(patched).toContain("'borderFillId'")
  })
})

describe('rhwp nested-table patches', () => {
  // the studio's text around the guard, as the pinned release has it
  const cutSource = [
    '    if (!ref) return;',
    '    // 중첩 표 잘라내기는 지원하지 않는다. keydown 경로도 같은 선택 상태를 유지한다.',
    '    if (table?.cellPath && table.cellPath.length > 1) return;',
    '    const handle = this.wasm.borrowDocumentHandle();',
    '',
  ].join('\n')

  it('let Cut take a selected table in a cell, after copying it', () => {
    // the copy and the delete behind this guard both take a table in a cell (upstream #9146)
    const patched = applyPatch('studio-nested-table-cut', cutSource)
    expect(patched).toBe(
      ['    if (!ref) return;', '    const handle = this.wasm.borrowDocumentHandle();', ''].join(
        '\n',
      ),
    )
  })

  it('send the caret of a deleted header table to the body, and leave a table in a cell to the studio', () => {
    const source = [
      "import { clampedCellAfterDelete } from '@/engine/table-cell-clamp';",
      '              return positionInParentCell(ref.sec, ref.ppi, ref.cellPath!, pos.isTextBox);',
      '            return positionInParentCell(pos.sectionIndex, pos.parentParaIndex!, pos.cellPath!, pos.isTextBox);',
    ].join('\n')
    const patched = applyPatch('studio-nested-table-command', source)
    expect(patched).toContain(
      'if (leadsThroughHeaderFooter(wasm, ref)) return { sectionIndex: ref.sec, paragraphIndex: ref.ppi, charOffset: 0 };',
    )
    expect(patched).toContain(
      'return { sectionIndex: pos.sectionIndex, paragraphIndex: pos.parentParaIndex!, charOffset: 0 };',
    )
    expect(patched.match(/return positionInParentCell\(/g)).toHaveLength(2)
  })

  it('match a checkout with CRLF line ends, and keep them', () => {
    const patched = applyPatch('studio-nested-table-cut', cutSource.replaceAll('\n', '\r\n'))
    expect(patched).toContain('borrowDocumentHandle')
    expect(patched.replaceAll('\r\n', '')).not.toContain('\n')
  })

  it('are all in the studio build', () => {
    for (const name of ['studio-nested-table-cut', 'studio-nested-table-command'] as const) {
      expect(STUDIO_PATCHES).toContain(name)
    }
  })
})

describe('rhwp memo menu patches', () => {
  // the studio's text around the command, as the pinned release has it
  const insert = [
    "import { memoCommand, memoInsertCommand } from './memo';",
    "  stub('insert:para-band', t('command.insert.paraBand.label')),",
    '  memoCommand,',
    '  memoInsertCommand,',
    '  {',
    "    id: 'insert:footnote',",
  ].join('\n')

  it('put a command that asks the app for a memo in place of the studio’s own two', () => {
    const patched = applyPatch('studio-memo-command', insert)
    expect(patched).not.toContain('memoCommand')
    expect(patched).not.toContain('memoInsertCommand')
    expect(patched).toContain("    id: 'insert:comment',")
    expect(patched).toContain("    icon: 'icon-comment',")
    expect(patched).toContain('canExecute: (ctx) => ctx.hasDocument && !ctx.isFormMode')
    expect(patched).toContain("globalThis.dispatchEvent(new CustomEvent('ieum:memo-insert'))")
    // no shortcut: the menu shows none for the memo
    const command = patched.slice(
      patched.indexOf("    id: 'insert:comment',"),
      patched.indexOf("    id: 'insert:footnote',"),
    )
    expect(command).not.toContain('shortcutLabel')
  })

  it('fail when the studio’s commands are gone', () => {
    expect(() => applyPatch('studio-memo-command', 'export const insertCommands = []')).toThrow(
      /rhwp patch/,
    )
  })

  it('refuse to guess between two matches', () => {
    expect(() => applyPatch('studio-memo-command', `${insert}\n${insert}`)).toThrow(/exactly one/)
  })

  // the ends of the two right-click lists, as the pinned release has them
  const menus = [
    '  private getTableContextMenuItems(): ContextMenuItem[] {',
    '    return [',
    "      { type: 'command', commandId: 'table:formula' },",
    "      { type: 'separator' },",
    "      { type: 'command', commandId: 'table:split' },",
    '    ];',
    '  }',
    '  private getDefaultContextMenuItems(): ContextMenuItem[] {',
    '    return [',
    "      { type: 'command', commandId: 'format:para-num-shape', label: t('menu.context.paraNumShape') },",
    '    ];',
    '  }',
  ].join('\n')

  it('put the memo command in the body and table cell right-click menus', () => {
    const patched = applyPatch('studio-memo-context-menu', menus)
    const table = patched.slice(0, patched.indexOf('getDefaultContextMenuItems'))
    const body = patched.slice(patched.indexOf('getDefaultContextMenuItems'))
    for (const menu of [table, body]) {
      expect(menu.match(/commandId: 'insert:comment'/g)).toHaveLength(1)
    }
    // no label of its own: the menu shows the command's localized 메모 / Memo
    expect(patched).toContain("      { type: 'command', commandId: 'insert:comment' },")
    expect(body).toMatch(/'insert:comment' \},\n {4}\];/)
  })

  it('keep CRLF sources working and fail when a list changed', () => {
    const crlf = applyPatch('studio-memo-context-menu', menus.replaceAll('\n', '\r\n'))
    expect(crlf.match(/'insert:comment'/g)).toHaveLength(2)
    expect(crlf).not.toMatch(/[^\r]\n/)
    expect(() =>
      applyPatch('studio-memo-context-menu', menus.replace("'table:formula'", "'table:sum'")),
    ).toThrow(/rhwp patch/)
  })

  it('are all in the studio build', () => {
    for (const name of [
      'studio-memo-command',
      'studio-memo-view-commands',
      'studio-memo-markers',
      'studio-memo-pointer-menu',
      'studio-memo-menu-items',
      'studio-memo-context-menu',
      'studio-viewport-layout-option',
    ] as const) {
      expect(STUDIO_PATCHES).toContain(name)
    }
  })
})

describe('rhwp easy-words menu patch', () => {
  // the ends of the two right-click lists and what follows them, as the pinned release has them
  const menus = [
    '  private getTableContextMenuItems(): ContextMenuItem[] {',
    '    return [',
    "      { type: 'command', commandId: 'table:formula' },",
    "      { type: 'separator' },",
    "      { type: 'command', commandId: 'table:split' },",
    "      { type: 'command', commandId: 'table:delete' },",
    '    ];',
    '  }',
    '',
    '  /** 일반 컨텍스트 메뉴 항목 */',
    '  private getDefaultContextMenuItems(): ContextMenuItem[] {',
    '    return [',
    "      { type: 'command', commandId: 'format:para-num-shape', label: t('menu.context.paraNumShape') },",
    '    ];',
    '  }',
    '',
    '  /** 특수 키 처리 (Backspace, Enter, 화살표, Ctrl+Z/Y) */',
    '  private onKeyDown(e: KeyboardEvent): void {',
  ].join('\n')
  const item = `      { type: 'command', commandId: '${EASY_WORDS_COMMAND}' },`
  const split = (patched: string) => {
    const at = patched.indexOf('getDefaultContextMenuItems')
    return { table: patched.slice(0, at), body: patched.slice(at) }
  }

  it("put the plugin's command in the body and table cell menus, once each, by its own name", () => {
    const patched = applyPatch('studio-easy-words-context-menu', menus)
    const { table, body } = split(patched)
    for (const menu of [table, body]) expect(menu.split(item)).toHaveLength(2)
    // no label of its own: the menu shows the label the app gives the command
    expect(patched).not.toMatch(/ieum-easy-words', label/)
    expect(body).toContain(`${item}\n    ];`)
    expect(table).toContain(
      `${item}\n      { type: 'separator' },\n      { type: 'command', commandId: 'table:split'`,
    )
  })

  it('stand right after 메모 once the memo patch is in, as the build applies them', () => {
    expect(STUDIO_PATCHES.indexOf('studio-easy-words-context-menu')).toBe(
      STUDIO_PATCHES.indexOf('studio-memo-context-menu') + 1,
    )
    const patched = applyPatch(
      'studio-easy-words-context-menu',
      applyPatch('studio-memo-context-menu', menus),
    )
    const memo = "      { type: 'command', commandId: 'insert:comment' },"
    const { table, body } = split(patched)
    expect(body).toContain(`${memo}\n${item}\n    ];`)
    expect(table).toContain(`${memo}\n${item}\n      { type: 'separator' },`)
  })

  it('keep CRLF sources working and fail when a list changed', () => {
    const crlf = applyPatch('studio-easy-words-context-menu', menus.replaceAll('\n', '\r\n'))
    expect(crlf.split(EASY_WORDS_COMMAND)).toHaveLength(3)
    expect(crlf).not.toMatch(/[^\r]\n/)
    expect(() =>
      applyPatch('studio-easy-words-context-menu', menus.replace("'table:split'", "'table:cut'")),
    ).toThrow(/rhwp patch/)
    expect(() =>
      applyPatch(
        'studio-easy-words-context-menu',
        menus.replace('/** 특수 키 처리', '/** 키 처리'),
      ),
    ).toThrow(/rhwp patch/)
  })
})

describe('rhwp TOC and Index context menu patch', () => {
  const menus = [
    '  private getTableContextMenuItems(): ContextMenuItem[] {',
    '    return [',
    "      { type: 'command', commandId: 'table:formula' },",
    "      { type: 'separator' },",
    "      { type: 'command', commandId: 'table:split' },",
    "      { type: 'command', commandId: 'table:delete' },",
    '    ];',
    '  }',
    '',
    '  /** 일반 컨텍스트 메뉴 항목 */',
    '  private getDefaultContextMenuItems(): ContextMenuItem[] {',
    '    return [',
    "      { type: 'command', commandId: 'format:para-num-shape', label: t('menu.context.paraNumShape') },",
    '    ];',
    '  }',
    '',
    '  /** 특수 키 처리 (Backspace, Enter, 화살표, Ctrl+Z/Y) */',
    '  private onKeyDown(e: KeyboardEvent): void {',
  ].join('\n')

  it('adds conditional TOC/Index refresh and body Mark Index items cleanly', () => {
    const patched = applyPatch('studio-toc-index-context-menu', menus)
    const at = patched.indexOf('getDefaultContextMenuItems')
    const table = patched.slice(0, at)
    const body = patched.slice(at)
    expect(body).toContain(`'${TOC_REFRESH_CONTEXT_COMMAND}'`)
    expect(body).toContain(`commandId: '${TOC_REFRESH_COMMAND}'`)
    expect(body).toContain(`{ type: 'command', commandId: '${INDEX_MARK_COMMAND}' }`)
    expect(body).toContain(`'${INDEX_REFRESH_CONTEXT_COMMAND}'`)
    expect(body).toContain(`commandId: '${INDEX_REFRESH_COMMAND}'`)
    expect(table).toContain(`commandId: '${TOC_REFRESH_COMMAND}'`)
    expect(table).toContain(`commandId: '${INDEX_REFRESH_COMMAND}'`)
    expect(table).not.toContain(INDEX_MARK_COMMAND)
  })

  it('chains cleanly after memo and easy-words patches and preserves CRLF', () => {
    expect(STUDIO_PATCHES.indexOf('studio-toc-index-context-menu')).toBe(
      STUDIO_PATCHES.indexOf('studio-easy-words-context-menu') + 1,
    )
    const chained = applyPatch(
      'studio-toc-index-context-menu',
      applyPatch('studio-easy-words-context-menu', applyPatch('studio-memo-context-menu', menus)),
    )
    expect(chained).toContain(EASY_WORDS_COMMAND)
    expect(chained).toContain(TOC_REFRESH_COMMAND)
    expect(chained).toContain(INDEX_MARK_COMMAND)
    expect(chained).toContain(INDEX_REFRESH_COMMAND)

    const crlf = applyPatch('studio-toc-index-context-menu', menus.replaceAll('\n', '\r\n'))
    expect(crlf).not.toMatch(/[^\r]\n/)
  })
})

describe('rhwp PC fonts patch', () => {
  // the studio's text around the patch, as the pinned release has it
  const main = [
    "import { loadWebFonts, resolveCanvasKitFontPlan } from '@/core/font-loader';",
    'import {',
    '  clearStoredLocalFonts,',
    '  detectLocalFonts,',
    '  getLocalFontState,',
    '  loadStoredLocalFonts,',
    '  resolveLocalFont,',
    "} from '@/core/local-fonts';",
    '',
    '    setupZoomControls();',
    '    setupEventListeners();',
    '    setupModalFocusRestore();',
    '',
    '    void wasm.prepareDeclaredFontEnvironment(canvasView.getRenderBackend()).then(changed => {',
    "      eventBus.emit('document-view-changed');",
    "    }).catch(error => console.warn('[LocalFonts] View refresh failed:', error));",
    '',
  ].join('\n')
  const patched = applyPatch('studio-pc-fonts', main)

  it('looks at the PC once the studio listens for font changes, with its own detection', () => {
    expect(patched).toContain(
      `import { installFontPresence, noteFontsApplying, refreshPcFonts } from '${PC_FONTS_MODULE}';`,
    )
    // rhwp v0.9.0's main.ts does not import the records; the patch imports them under a
    // name of its own, which a later main.ts that imports them again cannot clash with
    expect(patched).toContain(
      "import { getLocalFontRecords as ieumLocalFontRecords } from '@/core/local-fonts';",
    )
    expect(patched).not.toMatch(/[^.\w]getLocalFontRecords\(/)
    const call = patched.indexOf('void refreshPcFonts({')
    expect(call).toBeGreaterThan(patched.indexOf('setupEventListeners();'))
    expect(call).toBeLessThan(patched.indexOf('setupModalFocusRestore();'))
    expect(patched).toContain('detect: () => detectLocalFonts({ force: true }),')
    expect(patched).toContain("eventBus.emit('local-fonts-changed'")
  })

  it('hands the font marks what the studio knows of the PC before it looks', () => {
    expect(patched).toContain(
      "import { getDetectedOSFonts, loadWebFonts, resolveCanvasKitFontPlan } from '@/core/font-loader';",
    )
    const hand = patched.indexOf('installFontPresence({')
    expect(hand).toBeGreaterThan(patched.indexOf('setupEventListeners();'))
    expect(hand).toBeLessThan(patched.indexOf('void refreshPcFonts({'))
    expect(patched).toContain(
      '      records: () => ieumLocalFontRecords({ includeRegistered: true }),\n',
    )
    expect(patched).toContain('      detected: getDetectedOSFonts,\n')
    expect(patched).toContain('      state: getLocalFontState,\n')
  })

  it("hands over the studio's work on the document's fonts after a font change, whole", () => {
    expect(patched).toContain(
      '    noteFontsApplying(wasm.prepareDeclaredFontEnvironment(canvasView.getRenderBackend()).then(changed => {\n',
    )
    expect(patched).toContain(
      "    }).catch(error => console.warn('[LocalFonts] View refresh failed:', error)));\n",
    )
    expect(patched).not.toContain(
      'void wasm.prepareDeclaredFontEnvironment(canvasView.getRenderBackend())',
    )
  })

  it('keeps CRLF sources working, fails when the text is gone, and is in the studio build', () => {
    expect(applyPatch('studio-pc-fonts', main.replaceAll('\n', '\r\n'))).toContain(
      'void refreshPcFonts({\r\n',
    )
    expect(() => applyPatch('studio-pc-fonts', main.replace('setupEventListeners', 'x'))).toThrow(
      /studio-pc-fonts/,
    )
    expect(STUDIO_PATCHES).toContain('studio-pc-fonts')
  })
})

describe('rhwp font file reads patch', () => {
  // the studio's text around the patch, as the pinned release has it
  const localFonts = [
    "import { setRawCanvasFont } from './canvas-font-raw.ts';",
    '',
    'async function collectLocalFontRecords(fontDataList: readonly FontData[]): Promise<LocalFontRecord[]> {',
    '  const records: Array<LocalFontRecord | null> = new Array(fontDataList.length).fill(null);',
    '  let nextIndex = 0;',
    '  const worker = async (): Promise<void> => {',
    '    while (nextIndex < fontDataList.length) {',
    '      const index = nextIndex;',
    '      nextIndex += 1;',
    '      const fontData = fontDataList[index];',
    "      records[index] = makeLocalFontRecord(fontData, await readSfntFontNames(fontData), 'local-font-access', aliasFor);",
    '    }',
    '  };',
    '',
  ].join('\n')
  const patched = applyPatch('studio-font-file-reads', localFonts)

  it('asks the host main process for SFNT metadata before falling back to blob reads', () => {
    expect(patched).toContain(
      `import { fontFilesToRead, readHostFontNames } from '${PC_FONTS_MODULE}';`,
    )
    expect(patched).toContain('const hostNames = await readHostFontNames(fontDataList);')
    expect(patched).toContain('if (hostNames) {')
    // through the one alias pass the studio makes for the whole list
    expect(patched).toContain(
      "return normalizeLocalFontRecords(records, 'local-font-access', aliasFor);",
    )
    expect(patched).toContain(
      '  let nextIndex = 0;\n  const readsFile = fontFilesToRead(fontDataList);\n  const worker = ',
    )
  })

  it('lists a font it does not read by the names the PC gave', () => {
    expect(patched).toContain(
      "makeLocalFontRecord(fontData, readsFile(index) ? await readSfntFontNames(fontData) : emptySfntFontNames(), 'local-font-access', aliasFor);",
    )
    expect(patched).not.toContain('fontData, await readSfntFontNames(fontData),')
  })

  it('keeps CRLF sources working, fails when the text is gone, and is in the studio build', () => {
    expect(applyPatch('studio-font-file-reads', localFonts.replaceAll('\n', '\r\n'))).toContain(
      'const readsFile = fontFilesToRead(fontDataList);\r\n',
    )
    expect(() =>
      applyPatch('studio-font-file-reads', localFonts.replace('let nextIndex', 'x')),
    ).toThrow(/studio-font-file-reads/)
    expect(STUDIO_PATCHES).toContain('studio-font-file-reads')
  })
})

describe('rhwp missing font marks patch', () => {
  // the studio's text around the patch, as the pinned release has it
  const toolbar = [
    "import { getLocalFonts } from '@/core/local-fonts';",
    '  ) {',
    "    this.styleName = container.querySelector('#style-name')!;",
    "    this.fontName = container.querySelector('#font-name')!;",
    "    this.fontSize = container.querySelector('#font-size')!;",
    '        button.textContent = entry.label;',
    '        button.title = entry.label;',
    "        button.addEventListener('click', () => this.selectFontMenuEntry(entry.value));",
    '',
  ].join('\n')
  const patched = applyPatch('studio-missing-font-marks', toolbar)

  it('watches the font box as soon as the toolbar has it', () => {
    expect(patched).toContain(`import { markFontOption, watchFontBox } from '${PC_FONTS_MODULE}';`)
    expect(patched).toContain(
      "    this.fontName = container.querySelector('#font-name')!;\n    watchFontBox(this.fontName);\n",
    )
  })

  it('marks each font menu entry after the studio named it', () => {
    expect(patched).toContain(
      '        button.title = entry.label;\n        markFontOption(button, entry.value);\n',
    )
  })

  it('keeps CRLF sources working, fails when the text is gone, and is in the studio build', () => {
    expect(applyPatch('studio-missing-font-marks', toolbar.replaceAll('\n', '\r\n'))).toContain(
      'markFontOption(button, entry.value);\r\n',
    )
    expect(() =>
      applyPatch('studio-missing-font-marks', toolbar.replace('button.title', 'x')),
    ).toThrow(/studio-missing-font-marks/)
    expect(STUDIO_PATCHES).toContain('studio-missing-font-marks')
  })
})

describe('rhwp wheel zoom patch', () => {
  // the studio's text around the patch, as the pinned release has it
  const manager = [
    "import { ZoomInputSettle, type ZoomInputSettleHost } from './zoom-input-settle.ts';",
    '',
    'const WHEEL_ZOOM_SENSITIVITY = 0.00625;',
    '',
    'export class ViewportManager {',
    '  private onWheelBound: (e: WheelEvent) => void;',
    '',
    '  private onWheel(e: WheelEvent): void {',
    '    if (boundedDelta === 0) return;',
    '    const target = this.clampZoom(this.zoomTarget * Math.exp(-boundedDelta * WHEEL_ZOOM_SENSITIVITY));',
    '    if (target === this.zoomTarget) return;',
    '  }',
    '}',
    '',
  ].join('\n')
  const patched = applyPatch('studio-wheel-zoom', manager)

  it("steps the studio's Ctrl+wheel zoom with the app's shared classifier", () => {
    expect(patched).toContain(
      `import { createZoomWheelClassifier, wheelZoomStep } from '${WHEEL_ZOOM_MODULE}';`,
    )
    expect(patched).toContain('  private readonly ieumZoomWheel = createZoomWheelClassifier();')
    expect(patched).toContain('    const wheelIntent = this.ieumZoomWheel.feed(e, e.timeStamp);')
    expect(patched).toContain('    if (wheelIntent === null) return;')
    expect(patched).not.toContain('Math.exp(-boundedDelta')
    // the step lands before the studio's own no-op check, which stays
    expect(patched.indexOf('wheelZoomStep(')).toBeLessThan(
      patched.indexOf('if (target === this.zoomTarget) return;'),
    )
  })

  it('keeps CRLF sources working, fails when the text is gone, and is in the studio build', () => {
    expect(applyPatch('studio-wheel-zoom', manager.replaceAll('\n', '\r\n'))).toContain(
      '    if (wheelIntent === null) return;\r\n',
    )
    expect(() =>
      applyPatch('studio-wheel-zoom', manager.replace('Math.exp(-boundedDelta', 'Math.exp(-delta')),
    ).toThrow(/studio-wheel-zoom/)
    expect(STUDIO_PATCHES).toContain('studio-wheel-zoom')
  })

  it('transpiles, the patched lines included', () => {
    const out = ts.transpileModule(patched, {
      compilerOptions: { target: ts.ScriptTarget.ES2022 },
      reportDiagnostics: true,
    })
    expect(out.diagnostics ?? []).toEqual([])
  })
})

describe('rhwp clipboard objects patch', () => {
  // the studio's text around the patch, as the pinned release has it
  const keyboard = [
    "import { tableObjectClipboardTarget } from './table-object-clipboard-target';",
    'export function onCopy(this: any, e: ClipboardEvent): void {',
    '        } else {',
    '          html = this.wasm.exportSelectionHtml(',
    '            start.sectionIndex,',
    '            start.paragraphIndex, start.charOffset,',
    '            end.paragraphIndex, end.charOffset,',
    '          );',
    '        }',
    '}',
    '  const hasMatchingInternalControlText =',
    '    this.wasm.clipboardHasControl?.() === true &&',
    '    !!internalClipboardText &&',
    '    text === internalClipboardText;',
    '  const items = clipboardData?.items;',
    '  if (items) {',
    '    // 스냅샷으로 삽입 (Undo 지원)',
    '        if (!parsed.ok) return undefined;',
    '      if (isNestedCellPosition(p)) {',
    '        result = wasm.pasteHtmlInCellByPath(',
    '          p.sectionIndex, p.parentParaIndex!, JSON.stringify(p.cellPath), p.charOffset, htmlForCore,',
    '        );',
    '      } else if (p.parentParaIndex !== undefined) {',
    '        result = wasm.pasteHtmlInCell(',
    '          p.sectionIndex, p.parentParaIndex, p.controlIndex!,',
    '          p.cellIndex!, p.cellParaIndex!, p.charOffset, htmlForCore,',
    '        );',
    '      }',
  ].join('\n')

  it('leave the caret where it is when Hangul’s model is refused', () => {
    const patched = applyPatch('studio-clipboard-objects', keyboard)
    expect(patched).toContain(
      '        if (!parsed.ok) return hasSelection ? this.cursor.getPosition() : null;',
    )
    expect(patched).not.toContain('return undefined;')
  })

  it('let the app put the pictures of HTML pasted into a cell', () => {
    const patched = applyPatch('studio-clipboard-objects', keyboard)
    expect(patched.match(/result = ieumPasteHtmlInCell\(wasm, p, htmlForCore,/g)).toHaveLength(2)
    expect(patched).not.toMatch(/result = wasm\.pasteHtmlInCell/)
  })

  it('send a pasted picture file through the HTML paste first', () => {
    const patched = applyPatch('studio-clipboard-objects', keyboard)
    expect(patched).toContain(
      [
        '    const ieumHtml = ieumPictureHtml(data, ext, wHwp, hHwp);',
        '    if (ieumHtml) {',
        "      pasteExternalHtml.call(this, ieumHtml, '', hasSelection);",
        '      return;',
        '    }',
        '    // 스냅샷으로 삽입 (Undo 지원)',
      ].join('\n'),
    )
  })

  it('let the app write a block, and leave another editor’s copy to that editor', () => {
    const patched = applyPatch('studio-clipboard-objects', keyboard)
    expect(patched).toContain(
      "import { ieumPasteHtmlInCell, ieumPictureHtml, ieumPictureIsRendering, ieumSelectionHtml } from '@ieum/clipboard-html';",
    )
    expect(patched).toContain(
      'html = ieumSelectionHtml(this.wasm,\n            start.sectionIndex,',
    )
    expect(patched).not.toContain('this.wasm.exportSelectionHtml(')
    expect(patched).toContain(
      '    text === internalClipboardText &&\n    readRhwpClipboardToken(html) === null;',
    )
    expect(patched).toContain(
      '  if (items && readRhwpClipboardToken(html) === null && !ieumPictureIsRendering(html, text)) {',
    )
  })

  it('fail when the text is gone, and are in the studio build', () => {
    expect(() =>
      applyPatch('studio-clipboard-objects', keyboard.replace('exportSelectionHtml', 'x')),
    ).toThrow(/rhwp patch/)
    expect(STUDIO_PATCHES).toContain('studio-clipboard-objects')
  })
})

/**
 * The names TypeScript cannot find in one file read alone (imports unresolved, so what a file
 * imports counts as declared): what the code uses that the file neither declares nor imports.
 */
function unresolvedNames(file: string, text: string): Set<string> {
  const slash = (path: string) => path.replaceAll('\\', '/')
  const target = slash(file)
  const host = ts.createCompilerHost({})
  const read = host.getSourceFile
  host.getSourceFile = (name, language) =>
    slash(name) === target ? ts.createSourceFile(name, text, language, true) : read(name, language)
  const program = ts.createProgram(
    [target],
    { noResolve: true, noEmit: true, lib: ['lib.esnext.d.ts', 'lib.dom.d.ts'], types: [] },
    host,
  )
  const names = new Set<string>()
  for (const diagnostic of program.getSemanticDiagnostics(program.getSourceFile(target))) {
    // 2304: cannot find name; 2552: cannot find name, did you mean
    if (diagnostic.code !== 2304 && diagnostic.code !== 2552) continue
    const message = ts.flattenDiagnosticMessageText(diagnostic.messageText, ' ')
    const name = /'([^']+)'/.exec(message)?.[1]
    if (name) names.add(name)
  }
  return names
}

describe('the studio source the build fetched', () => {
  // build-studio.mjs keeps it under the tag the engine names (vendor/rhwp-core, decision 0050)
  const core = JSON.parse(
    readFileSync(join(__dirname, '..', '..', '..', 'vendor', 'rhwp-core', 'package.json'), 'utf8'),
  )
  const studio = join(
    __dirname,
    '..',
    'node_modules',
    '.cache',
    'rhwp-studio',
    core.rhwp.tag,
    'rhwp-studio',
  )
  const files = [
    'index.html',
    'src/main.ts',
    'src/embed/protocol.ts',
    'src/core/canvas-metric-session.ts',
    'src/core/font-substitution.ts',
    'src/core/wasm-bridge.ts',
    'src/core/local-fonts.ts',
    'src/engine/caret-renderer.ts',
    'src/engine/command.ts',
    'src/engine/cursor.ts',
    'src/engine/input-handler.ts',
    'src/engine/input-handler-hyperlink.ts',
    'src/engine/input-handler-keyboard.ts',
    'src/engine/input-handler-mouse.ts',
    'src/engine/input-handler-picture.ts',
    'src/engine/input-handler-text.ts',
    'src/engine/input-handler-table.ts',
    'src/engine/picture-hit-policy.ts',
    'src/command/dispatcher.ts',
    'src/command/commands/edit.ts',
    'src/command/commands/format.ts',
    'src/command/commands/insert.ts',
    'src/command/commands/table.ts',
    'src/command/commands/view.ts',
    'src/command/shortcut-map.ts',
    'src/ui/hyperlink-dialog.ts',
    'src/ui/options-dialog.ts',
    'src/ui/table-cell-props-dialog.ts',
    'src/ui/style-dialog.ts',
    'src/ui/para-shape-dialog.ts',
    'src/ui/symbols-dialog.ts',
    'src/style.css',
    'src/ui/toolbar.ts',
    'src/command/registry.ts',
    'src/i18n/locales/ko.ts',
    'src/i18n/locales/en.ts',
    'src/view/canvas-view.ts',
    'src/view/viewport-manager.ts',
    'src/view/ruler.ts',
    'src/view/ruler-pin-geometry.ts',
    'src/plugin/host.ts',
  ].map((file) => join(studio, file))

  // only where a build has fetched it; a fresh checkout has nothing to look at
  it.skipIf(!existsSync(studio))('takes every studio patch exactly once', () => {
    for (const name of STUDIO_PATCHES) {
      const targets = files.filter((file) => patchTargets(name, file))
      expect(targets, name).toHaveLength(1)
      expect(() => applyPatch(name, readFileSync(targets[0], 'utf8')), name).not.toThrow()
    }
  })

  // A patch that names something its file no longer has builds without a word (the bundler
  // leaves the name to the global scope) and fails when it runs: rhwp v0.9.0's main.ts stopped
  // importing getLocalFontRecords, which studio-pc-fonts called (decision 0116).
  it.skipIf(!existsSync(studio))(
    'names nothing its file does not declare or import',
    () => {
      for (const file of files) {
        // a style sheet and the page name no script binding
        if (!file.endsWith('.ts')) continue
        const names = STUDIO_PATCHES.filter((name) => patchTargets(name, file))
        if (names.length === 0 || !existsSync(file)) continue
        const before = readFileSync(file, 'utf8')
        const after = names.reduce((code, name) => applyPatch(name, code), before)
        const known = unresolvedNames(file, before)
        expect(
          [...unresolvedNames(file, after)].filter((name) => !known.has(name)),
          file,
        ).toEqual([])
      }
    },
    120_000,
  )

  it.skipIf(!existsSync(studio))(
    'puts 쉬운 말로 풀기 after 메모 in both menus, in build order',
    () => {
      const file = join(studio, 'src/engine/input-handler.ts')
      let code = readFileSync(file, 'utf8')
      for (const name of STUDIO_PATCHES) {
        if (patchTargets(name, file)) code = applyPatch(name, code)
      }
      const lines = code.split(/\r?\n/)
      const after = (method: string) => {
        const from = lines.findIndex((line) =>
          line.includes(`private ${method}(): ContextMenuItem[]`),
        )
        const memo = lines.indexOf("      { type: 'command', commandId: 'insert:comment' },", from)
        return lines[memo + 1]
      }
      const item = `      { type: 'command', commandId: '${EASY_WORDS_COMMAND}' },`
      expect(after('getTableContextMenuItems')).toBe(item)
      expect(after('getDefaultContextMenuItems')).toBe(item)
    },
  )

  // the app's panel is the one place memos are read and written (decision 0072)
  it.skipIf(!existsSync(studio))(
    'leaves no way to the studio’s own memo list, cards or menus',
    () => {
      for (const file of files) {
        const names = STUDIO_PATCHES.filter((name) => patchTargets(name, file))
        const after = names.reduce(
          (code, name) => applyPatch(name, code),
          readFileSync(file, 'utf8'),
        )
        expect(after, file).not.toMatch(
          /insert:memo-here|view:memo-|memoCommand|installMemoMarkers|compose: '(insert|update|remove)'/,
        )
      }
    },
  )

  it.skipIf(!existsSync(studio))('has what the plugin and the Hangul keys reach into', () => {
    const read = (file: string) => {
      try {
        return readFileSync(join(studio, file), 'utf8')
      } catch {
        return null
      }
    }
    expect(missingPluginHooks(read)).toEqual([])
    const commands = join(studio, 'src', 'command', 'commands')
    const sources = readdirSync(commands)
      .filter((file) => file.endsWith('.ts'))
      .map((file) => readFileSync(join(commands, file), 'utf8'))
      .join('\n')
    expect(missingHancomCommands(sources)).toEqual([])
  })
})

describe('rhwp Hangul-key patches', () => {
  it('adapt the shortcut table after its last entry, importing the module', () => {
    const source = [
      'export const defaultShortcuts: [ShortcutDef, string][] = [',
      "  [{ key: 'z', ctrl: true }, 'edit:undo'],",
      "  [{ key: 'p', ctrl: true, shift: true }, 'table:block-product'],",
      '];',
      '',
      'export function matchShortcut() {}',
      '',
    ].join('\n')
    const patched = applyPatch('studio-hancom-shortcuts', source)
    expect(patched).toContain(`import { adaptToHancom } from '${HANCOM_KEYS_MODULE}';`)
    expect(patched.indexOf('adaptToHancom(defaultShortcuts);')).toBeGreaterThan(
      patched.indexOf('];'),
    )
    expect(patched).toContain("  [{ key: 'z', ctrl: true }, 'edit:undo'],")
    expect(patched).toContain('export function matchShortcut() {}')
  })

  it('give the menus the new labels through the command registry', () => {
    const source = [
      "import type { CommandDef } from './types';",
      '',
      'export class CommandRegistry {',
      '  register(def: CommandDef): void {',
      '    this.commands.set(def.id, def);',
      '  }',
      '}',
      '',
    ].join('\n')
    const patched = applyPatch('studio-hancom-labels', source)
    expect(patched).toContain(`import { withHancomLabel } from '${HANCOM_KEYS_MODULE}';`)
    expect(patched).toContain('    this.commands.set(def.id, withHancomLabel(def));')
    expect(patched).not.toContain('this.commands.set(def.id, def);')
  })

  it("register the new commands after the studio's own, in its locale", () => {
    const source = [
      "import { initI18n, t } from '@/i18n/index.ts';",
      'registry.registerAll(pageCommands);',
      'registry.registerAll(toolCommands);',
      '',
    ].join('\n')
    const patched = applyPatch('studio-hancom-commands', source)
    expect(patched).toContain("import { getLocale } from '@/i18n/core.ts';")
    expect(patched).toContain(
      `import { hancomCommands, installHancomMainKeys, installHancomMenuItems, installHanjaKey, installStyleKeyHints } from '${HANCOM_KEYS_MODULE}';`,
    )
    // the studio parts the new commands build on are handed over; the module imports none
    expect(patched).toContain(
      "import { InsertTextCommand, InsertTabCommand } from '@/engine/command';",
    )
    expect(patched).toContain("import { ModalDialog } from '@/ui/dialog';")
    expect(patched).toContain("import { FindDialog, navigateToSearchHit } from '@/ui/find-dialog';")
    expect(patched).toContain("import { CellBorderBgDialog } from '@/ui/cell-border-bg-dialog';")
    expect(patched).toContain("import { showToast } from '@/ui/toast';")
    expect(patched).toContain(
      '  InsertTextCommand, InsertTabCommand, ModalDialog, FindDialog, navigateToSearchHit,\n' +
        '  CellBorderBgDialog, TableCellPropsDialog, showToast,\n}));',
    )
    expect(patched.indexOf('registry.registerAll(hancomCommands(getLocale(), {')).toBeGreaterThan(
      patched.indexOf('registry.registerAll(toolCommands);'),
    )
    expect(patched).toContain('installHancomMenuItems(document, getLocale());')
    // the main process asks the editor about Ctrl+Shift+S and Ctrl+Shift+H through it
    expect(patched).toContain('installHancomMainKeys(window, () => inputHandler, dispatcher);')
    // the Hanja key on a word already typed
    expect(patched).toContain('installHanjaKey(window, () => inputHandler, dispatcher);')
  })

  it('give the bridge the page number calls of engine patch 0014', () => {
    const source = [
      '  applyStyle(sec: number, para: number, styleId: number): { ok: boolean } {',
      '    return { ok: true };',
      '  }',
      '',
    ].join('\n')
    const patched = applyPatch('studio-hancom-page-number', source)
    expect(patched).toContain(
      '  setPageNumberPos(sec: number, format: number, position: number, dash: boolean): string {',
    )
    expect(patched).toContain(
      'return (this.doc as any).setPageNumberPos(sec, format, position, dash);',
    )
    expect(patched).toContain('return (this.doc as any).getPageNumberPos(sec);')
    expect(patched.indexOf('setPageNumberPos(sec')).toBeLessThan(patched.indexOf('  applyStyle('))
  })

  it('give the bridge the one-cell resize call of engine patch 0016', () => {
    const source = [
      '  moveTableOffset(sec: number, parentPara: number, controlIdx: number, deltaH: number, deltaV: number): { ok: boolean; ppi: number; ci: number } {',
      '    return { ok: true, ppi: 0, ci: 0 };',
      '  }',
      '',
    ].join('\n')
    const patched = applyPatch('studio-single-cell-resize', source)
    expect(patched).toContain('  resizeTableCell(')
    expect(patched).toContain(
      'return JSON.parse((this.doc as any).resizeTableCell(sec, parentPara, controlIdx, row, col, vertical, forward));',
    )
    expect(patched.indexOf('resizeTableCell(')).toBeLessThan(patched.indexOf('  moveTableOffset('))
    // and the cell placing call of engine patch 0027 (H/W, Shift+Up/Down)
    expect(patched).toContain(
      'return JSON.parse((this.doc as any).setTableCellExtents(sec, parentPara, controlIdx, vertical, JSON.stringify(extents)));',
    )
  })

  it('puts a new row below a merged cell after the merge, in both insert paths', () => {
    const source = [
      "import { t } from '../../i18n/index.ts';",
      'function applyTableInsertRowColumn() {',
      '  switch (mode) {',
      "          case 'row-below':",
      '            if (nested) wasm.insertTableRowByPath(pos.sectionIndex, pos.parentParaIndex!, pos.cellPath!, cellInfo.row, true);',
      '            else wasm.insertTableRow(pos.sectionIndex, pos.parentParaIndex!, pos.controlIndex!, cellInfo.row, true);',
      '            break;',
      '  }',
      '}',
      'const commands = [',
      '  {',
      "    id: 'table:insert-row-below',",
      "    label: t('command.table.insertRowBelow.registryLabel'),",
      '    canExecute: inTable,',
      '    execute(services) {',
      "      applyTableInsertRowColumn(services, 'row-below', 1);",
      '    },',
      '  },',
      '];',
      '',
    ].join('\n')
    const patched = applyPatch('studio-merged-row-below', source)
    expect(patched).toContain(`import { insertRowBelow } from '${HANCOM_KEYS_MODULE}';`)
    expect(patched).toContain(
      'const afterRow = cellInfo.row + Math.max(1, cellInfo.rowSpan || 1) - 1 + i;',
    )
    expect(patched).toContain('wasm.mergeTableCells(')
    expect(patched).toContain('wasm.mergeTableCellsByPath(')
    expect(patched).toContain('      insertRowBelow(services);')
    expect(patched).not.toContain('applyTableInsertRowColumn(services')
  })

  it('hand the equal-size stubs to the app’s own equalizer', () => {
    const source = [
      "import { t } from '../../i18n/index.ts';",
      '// HWP/HWPX cannot persist independent per-row or per-column geometry. Keep',
      '// commands that require that representation unavailable at command routing.',
      'const localTableGeometryCanPersist = () => false;',
      '',
      '  {',
      "    id: 'table:cell-height-equal',",
      "    label: t('command.table.cellHeightEqual.label'),",
      "    shortcutLabel: 'H',",
      '    canExecute: localTableGeometryCanPersist,',
      '    execute() {},',
      '  },',
      '  {',
      "    id: 'table:cell-width-equal',",
      "    label: t('command.table.cellWidthEqual.label'),",
      "    shortcutLabel: 'W',",
      '    canExecute: localTableGeometryCanPersist,',
      '    execute() {},',
      '  },',
      '',
    ].join('\n')
    const patched = applyPatch('studio-hancom-equal-cells', source)
    expect(patched).toContain(`import { equalizeTableCells } from '${HANCOM_KEYS_MODULE}';`)
    expect(patched).not.toContain('localTableGeometryCanPersist')
    expect(patched).toContain('    canExecute: inTableOrCellSelection,')
    expect(patched).toContain("      equalizeTableCells(services, 'height', getLocale() === 'ko');")
    expect(patched).toContain("      equalizeTableCells(services, 'width', getLocale() === 'ko');")
  })

  it('hand the sequences to the module, the second key first and the IME path too', () => {
    const source = [
      "import { matchShortcut, defaultShortcuts } from '@/command/shortcut-map';",
      'export function onKeyDown(this: any, e: KeyboardEvent): void {',
      '  this._cellBlockLetterImeGuard?.reset();',
      '  if (this._pendingChordK) {}',
      '  if (this.connectorDrawingMode) {',
      '    return;',
      '  }',
      '  if (e.isComposing || e.keyCode === 229) {',
      "    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.code === 'KeyM') {",
      '      e.preventDefault();',
      '      this._pendingChordM = true;',
      '      return;',
      '    }',
      '  }',
      '}',
      'export function handleCtrlKey(this: any, e: KeyboardEvent): void {',
      "  if (e.key === '/' && !e.shiftKey && !e.altKey) {",
      '    this.commandPalette?.open();',
      '    return;',
      '  }',
      '  const cmdId = matchShortcut(e, defaultShortcuts);',
      "  if ((e.key === 'k' || e.key === 'K' || e.key === 'ㅏ') && !e.shiftKey && !e.altKey) {",
      '    this._pendingChordK = true;',
      '  }',
      '}',
      '',
    ].join('\n')
    const patched = applyPatch('studio-hancom-chords', source)
    expect(patched).toContain(
      `import { hancomCellBlockKey, hancomCellKey, hancomChordKey, hancomChordStart, hancomContextKey, hancomCtrlKey, hancomPictureObjectKey, hancomTableObjectKey } from '${HANCOM_KEYS_MODULE}';`,
    )
    // the second key is looked at before anything else the handler does
    expect(patched).toContain(
      '  this._cellBlockLetterImeGuard?.reset();\n  if (hancomChordKey(this, e)) return;\n  if (this._pendingChordK)',
    )
    // a table-object key, a picture-object key and a cell block's keys come before the
    // selection is dropped; the block's keys are told what the studio's shortcut table makes
    // of the key
    expect(patched).toContain(
      '  if (hancomTableObjectKey(this, e)) return;\n' +
        '  if (hancomPictureObjectKey(this, e)) return;\n' +
        '  if (hancomCellBlockKey(this, e, (ev: KeyboardEvent) => matchShortcut(ev, defaultShortcuts))) return;\n' +
        '  if (hancomCellKey(this, e)) return;\n' +
        '  if (this.connectorDrawingMode) {',
    )
    // the studio no longer starts its own Ctrl+M on the IME path
    expect(patched).not.toContain('this._pendingChordM = true;')
    expect(patched).toContain(
      '  if (e.isComposing || e.keyCode === 229) {\n    if (hancomCtrlKey(this, e)) return;',
    )
    // the keys that depend on the caret come ahead of the studio's shortcut table
    const context = patched.indexOf('  if (hancomContextKey(this, e)) return;')
    expect(context).toBeGreaterThan(patched.indexOf('this.commandPalette?.open();'))
    expect(context).toBeLessThan(
      patched.indexOf('const cmdId = matchShortcut(e, defaultShortcuts);'),
    )
    // and the module comes ahead of the studio's Ctrl+K
    expect(
      patched.indexOf('  if (hancomChordStart(this, e)) return;\n  if ((e.key'),
    ).toBeGreaterThan(patched.indexOf('handleCtrlKey'))
  })

  it('fail when one edit of several is gone', () => {
    const source = "import type { CommandDef } from './types';\n"
    expect(() => applyPatch('studio-hancom-labels', source)).toThrow(/studio-hancom-labels/)
  })

  it('are all in the studio build', () => {
    for (const name of [
      'studio-hancom-shortcuts',
      'studio-hancom-labels',
      'studio-hancom-commands',
      'studio-hancom-chords',
      'studio-hancom-page-number',
    ] as const) {
      expect(STUDIO_PATCHES).toContain(name)
    }
  })
})

describe('a format given to a cell block', () => {
  it('carries the block, so undo brings it back', () => {
    const source = [
      '  private applyCharFormatToCellBlock(block: SelectedCellBlock, props: Partial<CharProperties>): void {',
      '    const propsJson = JSON.stringify(props);',
      '        return { ...cursorBefore };',
      '      },',
      '    });',
      '    // [#4151] 블록 적용 경로는 텍스트 선택 경로의',
      '    const cmd = new ApplyParaFormatCommand(targets, props as Partial<ParaProperties>, this.cursor.getPosition());',
      "    this.executeOperation({ kind: 'command', command: cmd });",
    ].join('\n')
    const patched = applyPatch('studio-cell-block-format-undo', source)
    expect(patched.match(/this\.cursor\.captureCellSelection\(\)/g)).toHaveLength(2)
    expect(patched).toContain(
      "      selectionBefore: ieumBlock ? { mode: 'cellBlock', state: ieumBlock } : null,\n    });",
    )
    expect(patched).toContain(
      "cmd.selectionBefore = () => ({ mode: 'cellBlock', state: ieumBlock });\n" +
        "    this.executeOperation({ kind: 'command', command: cmd });",
    )
    expect(STUDIO_PATCHES).toContain('studio-cell-block-format-undo')
  })
})

describe('the table/cell properties dialog on a cell block', () => {
  it('hands what its cell tab wrote to the module, in the same apply', () => {
    const source = [
      "import { t as i18nText } from '../i18n/index.ts';",
      '',
      '    const applyProps = () => {',
      '      const { cellPath } = this.tableCtx;',
      '      if ((cellPath?.length ?? 0) > 1) {',
      '        this.wasm.setCellPropertiesByPath(sec, ppi, cellPath!, this.cellIdx, newCellProps as Partial<CellProperties>);',
      '',
    ].join('\n')
    const patched = applyPatch('studio-hancom-cell-props-block', source)
    expect(patched).toContain(
      `import { hancomBlockCellProps, keepUntouchedLengths } from '${HANCOM_KEYS_MODULE}';`,
    )
    expect(patched).toContain(
      '      hancomBlockCellProps(this, newCellProps);\n' +
        '      keepUntouchedLengths(newCellProps, this.cellProps);\n' +
        '      keepUntouchedLengths(newTableProps, this.tableProps);\n' +
        '      const { cellPath } = this.tableCtx;\n' +
        '      if ((cellPath?.length ?? 0) > 1) {\n' +
        '        this.wasm.setCellPropertiesByPath(',
    )
    // after the border/fill patch, which rewrites the lines just above
    const order = STUDIO_PATCHES.indexOf('studio-hancom-cell-props-block')
    expect(order).toBeGreaterThan(STUDIO_PATCHES.indexOf('studio-table-props-border-bg'))
  })

  it('fails when the apply is gone', () => {
    expect(() =>
      applyPatch(
        'studio-hancom-cell-props-block',
        "import { t as i18nText } from '../i18n/index.ts';\n",
      ),
    ).toThrow(/exactly one occurrence/)
  })

  it('keeps patternType 0 (horizontal hatch) distinct from -1 (none) in table border/bg patch', () => {
    const source = [
      "import { t as i18nText } from '../i18n/index.ts';",
      '      // 표 선택 시에만 테두리·배경 탭 표시 (셀 선택 시 별도 "셀 테두리/배경" 대화상자 사용)',
      "      ...(this.mode === 'table' ? [",
      "    if (this.mode === 'table' && this.borderTarget === 'table' && this.borderEdits) {",
      "    if (this.mode === 'table' && this.bgTarget === 'table' && this.bgColorRadio) {",
      '    const applyProps = () => {',
      '      const { cellPath } = this.tableCtx;',
    ].join('\n')
    const patched = applyPatch('studio-table-props-border-bg', source)
    const start = patched.indexOf('function ieumKeepUnchangedTableLook(')
    const end = patched.indexOf('\n      // ieum: from a cell too')
    const js = ts.transpileModule(patched.slice(start, end), {
      compilerOptions: { target: ts.ScriptTarget.ES2022 },
    }).outputText
    const keep = new Function(`${js}\nreturn ieumKeepUnchangedTableLook;`)() as (
      next: Record<string, unknown>,
      now: Record<string, unknown>,
    ) => void

    // solid fill with no pattern (-1) changed to horizontal hatch (0) must be sent as 0, not stripped or reset to -1
    const toHatch: Record<string, unknown> = {
      fillType: 'solid',
      fillColor: '#ffffff',
      patternColor: '#000000',
      patternType: 0,
    }
    keep(toHatch, {
      fillType: 'solid',
      fillColor: '#ffffff',
      patternColor: '#000000',
      patternType: -1,
    })
    expect(toHatch.fillType).toBe('solid')
    expect(toHatch.patternType).toBe(0)

    // unchanged horizontal hatch (0) is stripped
    const sameHatch: Record<string, unknown> = {
      fillType: 'solid',
      fillColor: '#ffffff',
      patternColor: '#000000',
      patternType: 0,
    }
    keep(sameHatch, {
      fillType: 'solid',
      fillColor: '#ffffff',
      patternColor: '#000000',
      patternType: 0,
    })
    expect(sameHatch).toEqual({})

    // changed solid fill with no pattern keeps -1
    const toSolid: Record<string, unknown> = {
      fillType: 'solid',
      fillColor: '#ffff00',
      patternColor: '#000000',
      patternType: -1,
    }
    keep(toSolid, { fillType: 'none' })
    expect(toSolid.fillType).toBe('solid')
    expect(toSolid.patternType).toBe(-1)
  })
})

describe('the character and paragraph dialogs on a cell block', () => {
  it("format the whole block through the editor's block path", () => {
    const source = [
      '    execute(services) {',
      '      const ih = services.getInputHandler();',
      '      if (!ih) return;',
      '      const charProps = ih.getCharProperties();',
      '      const savedSel = ih.getSelection();',
      '      if (!savedSel) return;',
      '      dialog.onApply = (mods) => {',
      '        ih.applyCharPropsToRange(savedSel.start, savedSel.end, mods);',
      '      };',
      '    },',
      '    execute(services) {',
      '      const range = sel ?? { start: curPos, end: curPos };',
      '      dialog.onApply = (mods) => {',
      '        ih.applyParaPropsToRange(range.start, range.end, mods);',
      '      };',
      '    },',
      '',
    ].join('\n')
    const patched = applyPatch('studio-hancom-block-format-dialogs', source)
    expect(patched).toContain('      if (!savedSel && !ieumBlock) return;')
    expect(patched).toContain("        if (ieumBlock) services.eventBus.emit('format-char', mods);")
    expect(patched).toContain(
      '        else if (savedSel) ih.applyCharPropsToRange(savedSel.start, savedSel.end, mods);',
    )
    expect(patched).toContain('        if (ieumBlock) ih.applyParaPropsAtCursor(mods);')
    expect(patched).toContain(
      '        else ih.applyParaPropsToRange(range.start, range.end, mods);',
    )
    expect(patched.split('const ieumBlock = ih.isInCellSelectionMode();')).toHaveLength(3)
    expect(STUDIO_PATCHES).toContain('studio-hancom-block-format-dialogs')
  })
})

describe("Hangul's plain drag of a horizontal table border", () => {
  it('asks the module first and lets the border go below the next line', () => {
    const source = [
      "import { showToast } from '@/ui/toast';",
      '  return {',
      '    min: prev === undefined ? -Infinity : prev + minSizePx,',
      '    max: next === undefined ? Infinity : next - minSizePx,',
      '  };',
      '  const inCellSel = this.cursor.isInCellSelectionMode();',
      "  if (state.edge.type === 'col' && inCellSel && range) {",
      '    updates = [];',
      '  } else {',
      '  }',
      '',
    ].join('\n')
    const patched = applyPatch('studio-hancom-row-drag', source)
    expect(patched).toContain(`import { hancomRowDragUpdates } from '${HANCOM_KEYS_MODULE}';`)
    expect(patched).toContain(
      "    max: next === undefined || edge.type === 'row' ? Infinity : next - minSizePx,",
    )
    expect(patched).toContain(
      '  const ieumRowDrag = hancomRowDragUpdates(this, state, deltaHwpUnit, e.altKey);',
    )
    expect(patched).toContain("  } else if (state.edge.type === 'col' && inCellSel && range) {")
    expect(STUDIO_PATCHES).toContain('studio-hancom-row-drag')
  })
})

describe('typing undone in one step (studio-typing-undo-step)', () => {
  const source = [
    '    // 300ms 이내',
    '    if (other.timestamp - this.timestamp > 300) return null;',
    '      this.position, this.text + other.text, this.timestamp, this.charFormat,',
    '',
  ].join('\n')

  it('measures from the last letter, not the first', () => {
    const patched = applyPatch('studio-typing-undo-step', source)
    expect(patched).toContain('if (other.timestamp - this.timestamp > 600) return null;')
    expect(patched).toContain('this.text + other.text, other.timestamp, this.charFormat,')
    expect(STUDIO_PATCHES).toContain('studio-typing-undo-step')
  })
})

describe('the box over a syllable being composed (studio-steady-composition)', () => {
  it('inverts the letter on the page instead of writing its own, and does not blink', () => {
    const source = [
      "      'position:absolute;background:#000;color:#fff;pointer-events:none;z-index:10;display:none;' +",
      '    this.compEl.textContent = text;',
      '    this.visible = true;',
      '    const target = this.isCompMode ? this.compEl : this.caretEl;',
      "    target.style.opacity = '1';",
      '    this.blinkTimer = 1;',
      '',
    ].join('\n')
    const patched = applyPatch('studio-steady-composition', source)
    expect(patched).toContain('background:#fff;mix-blend-mode:difference;')
    expect(patched).not.toContain('textContent = text')
    expect(patched.indexOf('if (this.isCompMode)')).toBeLessThan(patched.indexOf('blinkTimer = 1'))
    expect(STUDIO_PATCHES).toContain('studio-steady-composition')
  })
})

describe('a dragged vertical table border (studio-hancom-column-drag)', () => {
  it('asks the module how far it may go', () => {
    const source = [
      "import { showToast } from '@/ui/toast';",
      '  const resizeBounds = computeResizePositionBounds(this, edge, pageBboxes);',
      '',
    ].join('\n')
    const patched = applyPatch('studio-hancom-column-drag', source)
    expect(patched).toContain(`import { hancomColumnDragBounds } from '${HANCOM_KEYS_MODULE}';`)
    expect(patched).toContain('  const resizeBounds = hancomColumnDragBounds(')
    expect(STUDIO_PATCHES).toContain('studio-hancom-column-drag')
  })
})

describe("Hangul's mouse rules for a selected object (help: 개체 크기 조절, 개체 이동하기)", () => {
  const studioSource = join(
    __dirname,
    '..',
    'node_modules',
    '.cache',
    'rhwp-studio',
    JSON.parse(
      readFileSync(
        join(__dirname, '..', '..', '..', 'vendor', 'rhwp-core', 'package.json'),
        'utf8',
      ),
    ).rhwp.tag,
    'rhwp-studio',
    'src',
    'engine',
  )
  const pictureFile = join(studioSource, 'input-handler-picture.ts')

  it('ask the module whether to keep the ratio, for one object and for several', () => {
    const source = [
      "import { computeArrowResize, MIN_SIZE_HWP, type ArrowKey } from './picture-resize';",
      '  if (isRotatedImageCornerResize(state, angleDeg)) {',
      '  const newBbox = state.multiRefs',
      '    ? this.calcResizedBbox(e, zoom)',
      '    : calcResizedBboxRotated(state, e, zoom);',
      '        vertOffset: beforeVertOffset + (newVertOffset - origVertOffset),',
      '      });',
      '  // 단일 선택 리사이즈 (회전 반영: pivot 고정, 위치도 갱신)',
      '  const newBbox = calcResizedBboxRotated(state, e, zoom);',
      '    if (Object.keys(updated).length > 0) {',
      '  return { x, y, width: w, height: h };',
      '  const cx = e.clientX - cr.left;',
      '  const cy = e.clientY - cr.top;',
      '  // 이동량은 끌기를 시작한 쪽의 좌표로 잰다.',
      '',
    ].join('\n')
    const patched = applyPatch('studio-hancom-object-drag', source)
    expect(patched).toContain(
      `import { axisLockedPoint, cropChange, cropDragBox, dragKeepsRatio, ratioResizedBox } from '${HANCOM_KEYS_MODULE}';`,
    )
    expect(patched).toContain('|| dragKeepsRatio(state, e.shiftKey)) {')
    // a picture's Shift+corner crops it, live and at the end of the drag
    expect(patched).toContain(
      '    : (cropDragBox(this, state, e, zoom) ?? calcResizedBboxRotated(state, e, zoom));',
    )
    expect(patched).toContain(
      '  const newBbox = cropDragBox(this, state, e, zoom) ?? calcResizedBboxRotated(state, e, zoom);',
    )
    expect(patched).toContain('        ...cropChange(state),\n      });')
    expect(patched).toContain(
      '    Object.assign(updated, cropChange(state));\n    if (Object.keys(updated).length > 0) {',
    )
    expect(patched).toContain(
      '  if (dragKeepsRatio(s, e.shiftKey)) return ratioResizedBox(s.bbox, dir, dx, dy);',
    )
    expect(patched).toContain('  if (e.shiftKey && this.pictureMoveState) {')
    expect(patched).toContain('  let cx = e.clientX - cr.left;')
    // CRLF checkouts keep their line ends
    expect(applyPatch('studio-hancom-object-drag', source.replaceAll('\n', '\r\n'))).toBe(
      patched.replaceAll('\n', '\r\n'),
    )
    expect(STUDIO_PATCHES).toContain('studio-hancom-object-drag')
  })

  it('hand Esc to the module before anything else takes the key', () => {
    const source = [
      "import { scrollByPageStep, type PageScrollDirection } from '@/view/page-scroll';",
      'export function onKeyDown(this: any, e: KeyboardEvent): void {',
      '  if (!this.active) return;',
      "  if (['Delete', 'Backspace', 'Enter', 'Tab'].includes(e.key)",
      '',
    ].join('\n')
    const patched = applyPatch('studio-hancom-object-drag-cancel', source)
    expect(patched).toContain(`import { cancelObjectDrag } from '${HANCOM_KEYS_MODULE}';`)
    const lines = patched.split('\n')
    const active = lines.indexOf('  if (!this.active) return;')
    expect(lines[active + 1]).toBe("  if (e.key === 'Escape' && cancelObjectDrag(this)) {")
    expect(STUDIO_PATCHES).toContain('studio-hancom-object-drag-cancel')
  })

  it("hand an Alt+click and a Ctrl+drop to the module before the studio's picture handling", () => {
    const source = [
      "import { shouldStartPersistentTableResize } from './table-resize-updates';",
      '  // 그림/글상자 객체 선택 중 클릭 처리',
      '  if (this.cursor.isInPictureObjectSelection()) {',
      '  // 그림 이동 드래그 종료',
      '  if (this.isPictureMoveDragging) {',
      '',
    ].join('\n')
    const patched = applyPatch('studio-hancom-object-mouse', source)
    expect(patched).toContain(
      `import { copyObjectDrag, hancomAltClickObject } from '${HANCOM_KEYS_MODULE}';`,
    )
    expect(patched).toContain(
      '  if (hancomAltClickObject(this, e)) return;\n  // 그림/글상자 객체 선택 중 클릭 처리',
    )
    expect(patched).toContain(
      '  // 그림 이동 드래그 종료\n  if (copyObjectDrag(this, _e)) return;\n  if (this.isPictureMoveDragging) {',
    )
    expect(STUDIO_PATCHES).toContain('studio-hancom-object-mouse')
  })

  it("give the bridge the engine's copy of a floating object (vendor/rhwp-core patch 0054)", () => {
    const source = ['  changeShapeZOrder(', '    sec: number,', ''].join('\n')
    const patched = applyPatch('studio-object-duplicate', source)
    expect(patched).toContain('  duplicateFloatingControl(\n    sec: number,')
    expect(patched).toContain(
      '    return JSON.parse((this.doc as any).duplicateFloatingControl(sec, para, ci, dx, dy));',
    )
    expect(patched.indexOf('duplicateFloatingControl(')).toBeLessThan(
      patched.indexOf('  changeShapeZOrder('),
    )
    expect(STUDIO_PATCHES).toContain('studio-object-duplicate')
  })

  it('mark a move step the user set in 격자 설정, which the object keys then keep', () => {
    const source = '  setGridStep(mm: number): void { this.gridStepMm = mm; }\n'
    expect(applyPatch('studio-hancom-object-step', source)).toBe(
      '  setGridStep(mm: number): void { this.gridStepMm = mm; (this as any).ieumGridStepSet = true; }\n',
    )
    expect(STUDIO_PATCHES).toContain('studio-hancom-object-step')
  })

  // The single-object path is the studio's own sizing of a turned picture; run that code as
  // the build patches it, on an object that is not turned.
  it.skipIf(!existsSync(pictureFile))(
    "keep the ratio through the studio's own sizing code, at no angle",
    async () => {
      const code = applyPatch('studio-hancom-object-drag', readFileSync(pictureFile, 'utf8'))
      const body = (name: string) => {
        const lines = code.split(/\r?\n/)
        const from = lines.findIndex(
          (line) =>
            line.startsWith(`function ${name}(`) || line.startsWith(`export function ${name}(`),
        )
        const to = lines.indexOf('}', from)
        expect(from, name).toBeGreaterThan(-1)
        return lines
          .slice(from, to + 1)
          .join('\n')
          .replace(/^export /, '')
      }
      const js = ts.transpileModule(
        [
          'isCornerResizeDir',
          'isRotatedImageCornerResize',
          'calcResizedBboxRotated',
          'calcResizedBbox',
        ]
          .map(body)
          .join('\n'),
        { compilerOptions: { target: ts.ScriptTarget.ES2022 } },
      ).outputText
      const drag = await import('../studio-plugin/object-drag.mjs')
      const studio = new Function(
        'dragKeepsRatio',
        'ratioResizedBox',
        `${js}\nreturn { calcResizedBboxRotated, calcResizedBbox };`,
      )(drag.dragKeepsRatio, drag.ratioResizedBox)

      const bbox = { x: 100, y: 50, w: 200, h: 100 }
      const state = (type: string, dir = 'se') => ({
        dir,
        ref: { type },
        rotationAngle: 0,
        startClientX: 0,
        startClientY: 0,
        bbox,
      })
      const pointer = (x: number, y: number, shiftKey = false) => ({
        clientX: x,
        clientY: y,
        shiftKey,
      })

      // a picture's corner keeps 2:1 and the top-left corner stays put
      const picture = studio.calcResizedBboxRotated(state('image'), pointer(80, 0), 1)
      expect(picture.width / picture.height).toBeCloseTo(2)
      expect(picture.x).toBeCloseTo(100)
      expect(picture.y).toBeCloseTo(50)
      // a drawing object sizes freely, and keeps 2:1 with Shift
      const free = studio.calcResizedBboxRotated(state('shape'), pointer(80, 0), 1)
      expect([free.width, free.height]).toEqual([280, 100])
      const held = studio.calcResizedBboxRotated(state('shape'), pointer(80, 0, true), 1)
      expect(held.width / held.height).toBeCloseTo(2)
      // a side handle sizes one direction, picture or not
      const side = studio.calcResizedBboxRotated(state('image', 'e'), pointer(80, 30), 1)
      expect([side.width, side.height]).toEqual([280, 100])
      // the nw corner holds the bottom-right one
      const nw = studio.calcResizedBboxRotated(state('image', 'nw'), pointer(-40, -20), 1)
      expect(nw.x + nw.width).toBeCloseTo(300)
      expect(nw.y + nw.height).toBeCloseTo(150)

      // several objects: their common box
      const several = (refs: { type: string }[], shiftKey: boolean) =>
        studio.calcResizedBbox.call(
          { pictureResizeState: { ...state(refs[0].type), multiRefs: refs } },
          pointer(80, 0, shiftKey),
          1,
        )
      const pictures = several([{ type: 'image' }, { type: 'image' }], false)
      expect(pictures.width / pictures.height).toBeCloseTo(2)
      expect([several([{ type: 'image' }, { type: 'shape' }], false).height]).toEqual([100])
      const mixed = several([{ type: 'image' }, { type: 'shape' }], true)
      expect(mixed.width / mixed.height).toBeCloseTo(2)
    },
  )
})

describe('rhwp hyperlink open patches', () => {
  const clickSource = [
    '      web: uri => {',
    '        const url = new URL(uri);',
    "        if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return false;",
    '        if (openDesktopWebLink(window, url.href)) return true;',
    "        const opened = window.open('about:blank', '_blank');",
    "        if (!opened) { showToast({ message: '팝업이 차단되었습니다. 이 사이트의 팝업을 허용해 주세요.' }); return false; }",
    '        opened.opener = null; opened.location.replace(url.href); return true;',
    '      },',
    '      mail: uri => { window.location.assign(uri); return true; },',
  ].join('\n')

  const dialogSource = [
    '        const url = webHyperlinkUrl(this.uriInput.value);',
    "        if (!url) throw new Error('http:// 또는 https://로 시작하는 웹 주소를 입력해 주세요.');",
    '        if (!openDesktopWebLink(window, url)) {',
    "          const opened = window.open('about:blank', '_blank');",
    "          if (!opened) throw new Error('팝업이 차단되었습니다. 이 사이트의 팝업을 허용해 주세요.');",
    '          opened.opener = null;',
    '          opened.location.replace(url);',
    '        }',
    "        this.error.textContent = '';",
  ].join('\n')

  it('opens web and mailto hyperlinks directly through window.open without about:blank popup checks', () => {
    const patched = applyPatch('studio-hyperlink-open', clickSource)
    expect(patched).not.toContain('about:blank')
    expect(patched).not.toContain('window.location.assign')
    expect(patched).toContain("window.open(url.href, '_blank', 'noopener,noreferrer');")
    expect(patched).toContain(
      "mail: uri => { window.open(uri, '_blank', 'noopener,noreferrer'); return true; },",
    )
    expect(patched).toContain(
      "if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return false;",
    )
  })

  it('opens hyperlink dialog previews directly through window.open without about:blank popup checks', () => {
    const patched = applyPatch('studio-hyperlink-preview', dialogSource)
    expect(patched).not.toContain('about:blank')
    expect(patched).toContain("window.open(url, '_blank', 'noopener,noreferrer');")
    expect(patched).toContain("this.error.textContent = '';")
  })

  it('keeps CRLF sources working, fails when the text is gone, and is in the studio build', () => {
    const crlfClick = applyPatch('studio-hyperlink-open', clickSource.replaceAll('\n', '\r\n'))
    expect(crlfClick).toContain("window.open(url.href, '_blank', 'noopener,noreferrer');\r\n")
    expect(crlfClick).not.toMatch(/[^\r]\n/)
    const crlfDialog = applyPatch('studio-hyperlink-preview', dialogSource.replaceAll('\n', '\r\n'))
    expect(crlfDialog).toContain("window.open(url, '_blank', 'noopener,noreferrer');\r\n")
    expect(crlfDialog).not.toMatch(/[^\r]\n/)

    expect(() => applyPatch('studio-hyperlink-open', 'web: () => false')).toThrow(
      /studio-hyperlink-open/,
    )
    expect(() => applyPatch('studio-hyperlink-preview', 'window.open()')).toThrow(
      /studio-hyperlink-preview/,
    )
    expect(STUDIO_PATCHES).toContain('studio-hyperlink-open')
    expect(STUDIO_PATCHES).toContain('studio-hyperlink-bookmark')
    expect(STUDIO_PATCHES).toContain('studio-hyperlink-preview')
  })
})

describe('rhwp hyperlink bookmark navigation patch', () => {
  const snippet = [
    '    const destination = linkDestination(self.wasm, current.link);',
    '    if (!destination) return;',
    '    const generation = self.wasm.documentGeneration;',
  ].join('\n')

  it('resolves exact raw names before decode fallback, scrolls caret, and skips visited purple color', () => {
    const patched = applyPatch('studio-hyperlink-bookmark', snippet)
    expect(patched).toContain('const rawName = current.link.bookmark ?? destination.uri.slice(1);')
    expect(patched).toContain("if (destination.kind === 'documentAnchor') {")
    expect(patched).toContain('bookmarks.find((item: any) => item.name === rawName)')
    expect(patched).toContain('bookmarks.find((item: any) => item.name === decodedName)')
    expect(patched).toContain(
      'self.moveCursorTo({ sectionIndex: bookmark.sec, paragraphIndex: bookmark.para, charOffset: bookmark.charPos })',
    )
    expect(patched).toContain('self.updateCaret?.();')
    // Returns before navigateLink / visitHyperlink so internal bookmark links do not turn purple.
    expect(patched.indexOf('return;\n    }')).toBeLessThan(
      patched.indexOf('const generation = self.wasm.documentGeneration;'),
    )
  })

  it('keeps CRLF sources working, fails when the text is gone, and composes cleanly on cached studio source', () => {
    const crlf = applyPatch('studio-hyperlink-bookmark', snippet.replaceAll('\n', '\r\n'))
    expect(crlf).toContain("if (destination.kind === 'documentAnchor') {\r\n")
    expect(crlf).not.toMatch(/[^\r]\n/)
    expect(() => applyPatch('studio-hyperlink-bookmark', 'if (!destination) return;')).toThrow(
      /studio-hyperlink-bookmark/,
    )

    const core = JSON.parse(
      readFileSync(
        join(__dirname, '..', '..', '..', 'vendor', 'rhwp-core', 'package.json'),
        'utf8',
      ),
    )
    const hyperlinkFile = join(
      __dirname,
      '..',
      'node_modules',
      '.cache',
      'rhwp-studio',
      core.rhwp.tag,
      'rhwp-studio',
      'src',
      'engine',
      'input-handler-hyperlink.ts',
    )
    if (existsSync(hyperlinkFile)) {
      const raw = readFileSync(hyperlinkFile, 'utf8')
      const combined = applyPatch(
        'studio-hyperlink-bookmark',
        applyPatch('studio-hyperlink-open', raw),
      )
      const out = ts.transpileModule(combined, {
        compilerOptions: { target: ts.ScriptTarget.ES2022 },
        reportDiagnostics: true,
      })
      expect(out.diagnostics ?? []).toEqual([])
    }
  })
})

describe('rhwp macro error toast and plugin tx no-op patches', () => {
  const mainSnippet = [
    '      publish: (payload: CommandErrorV1) => {',
    "        window.dispatchEvent(new CustomEvent('rhwp-command-error', { detail: payload }));",
    '        if (payload.documentSessionId !== inputHandler?.getCommandErrorState()?.documentSessionId) return;',
    "        showToast({ message: payload.recovery === 'succeeded'",
    "          ? '명령을 완료하지 못했습니다. 편집 상태를 복구했습니다.'",
    "          : '편집 상태를 확인할 수 없습니다. 문서를 다시 열어 주세요.' });",
    '      },',
  ].join('\n')

  const hostSnippet = [
    '    let deferred = false;',
    '    let ran = false;',
    '    let result!: T;',
    '',
    '    const tx: Tx = {',
    '      doc: () => this.requireDocument(),',
    '      deferPagination: () => {',
    '        if (deferred) return;',
    '        deferred = true;',
    '        this.deps.wasm.beginDeferredPagination();',
    '      },',
    '    };',
    '',
    '    this.ledger.activeTx += 1;',
    '    try {',
    '      ih.executeOperation({',
    "        kind: 'snapshot',",
    '        operationType: `plugin:${this.pluginId}:${label}`,',
    '        operation: () => {',
    '          result = fn(tx);',
    '          ran = true;',
    '          // 조판은 커밋 직전에 한 번만 turn — 호출당 재조판을 없애는 자리다.',
    '          if (deferred) this.deps.wasm.flushDeferredPagination();',
    '          return ih.getCursorPosition();',
    '        },',
    '      });',
  ].join('\n')

  it('suppresses duplicate studio Korean toast only when macro recovery succeeded', () => {
    const patched = applyPatch('studio-macro-error-toast', mainSnippet)
    expect(patched).toContain(`payload.operation === 'plugin:${AGENT_PLUGIN_ID}:macro'`)
    expect(patched).toContain("payload.recovery === 'succeeded') return;")
    // Non-succeeded recovery still falls through to showToast.
    expect(patched).toContain("showToast({ message: payload.recovery === 'succeeded'")
    expect(STUDIO_PATCHES).toContain('studio-macro-error-toast')

    const crlf = applyPatch('studio-macro-error-toast', mainSnippet.replaceAll('\n', '\r\n'))
    expect(crlf).not.toMatch(/[^\r]\n/)
  })

  it('adds markNoOp to PluginHostFacade.transaction and returns null for no-op snapshots', () => {
    const patched = applyPatch('studio-plugin-tx-noop', hostSnippet)
    expect(patched).toContain('let noOp = false;')
    expect(patched).toContain('markNoOp: () => {')
    expect(patched).toContain('if (noOp) this.deps.wasm.cancelDeferredPagination();')
    expect(patched).toContain('return noOp ? null : ih.getCursorPosition();')
    expect(STUDIO_PATCHES).toContain('studio-plugin-tx-noop')

    const crlf = applyPatch('studio-plugin-tx-noop', hostSnippet.replaceAll('\n', '\r\n'))
    expect(crlf).not.toMatch(/[^\r]\n/)
  })
})

describe('rhwp level and style key patches', () => {
  it('hands 한 수준 증가/감소 to the level reader instead of the style name', () => {
    expect(STUDIO_PATCHES).toContain('studio-head-level')
    const source = [
      "import { StyleDialog } from '@/ui/style-dialog';",
      "    id: 'format:level-increase',",
      '      services.getInputHandler()?.changeOutlineLevel(-1);',
      "    id: 'format:level-decrease',",
      '      services.getInputHandler()?.changeOutlineLevel(1);',
      '',
    ].join('\n')
    const patched = applyPatch('studio-head-level', source)
    expect(patched).toContain(`import { changeHeadLevel } from '${HANCOM_KEYS_MODULE}';`)
    expect(patched).toContain('      changeHeadLevel(services, -1);')
    expect(patched).toContain('      changeHeadLevel(services, 1);')
    expect(patched).not.toContain('changeOutlineLevel(')
    expect(() => applyPatch('studio-head-level', 'export const x = 1')).toThrow(/rhwp patch/)
  })

  it("shows a style's key beside its name in the style dialog", () => {
    expect(STUDIO_PATCHES).toContain('studio-style-keys')
    const source = [
      "import { ModalDialog } from './dialog';",
      '      item.appendChild(typeIcon);',
      '      item.appendChild(name);',
      '',
    ].join('\n')
    const patched = applyPatch('studio-style-keys', source)
    expect(patched).toContain(`import { styleKeyLabel } from '${HANCOM_KEYS_MODULE}';`)
    expect(patched).toContain('const styleKey = styleKeyLabel(this.styles.indexOf(s));')
    expect(patched.indexOf("key.className = 'sd-style-key';")).toBeGreaterThan(
      patched.indexOf('item.appendChild(name);'),
    )
  })

  it('keeps a paragraph level past the seven the level box lists', () => {
    expect(STUDIO_PATCHES).toContain('studio-para-level-kept')
    const source = '    this.paraLevelSelect.value = String(p.paraLevel ?? 0);\n'
    const patched = applyPatch('studio-para-level-kept', source)
    expect(patched).toContain('this.paraLevelSelect.appendChild(opt);')
    expect(patched).toContain('    this.paraLevelSelect.value = ieumLevel;')
    expect(patched).not.toContain('this.paraLevelSelect.value = String(p.paraLevel ?? 0);')
  })
})

describe('rhwp style move patches', () => {
  it('adds the two move buttons after delete, and their handler', () => {
    expect(STUDIO_PATCHES).toContain('studio-style-move')
    const source = [
      "import { t } from '../i18n/index.ts';",
      '    iconBar.appendChild(btnDelete);',
      '  private handleDelete(): void {',
      '',
    ].join('\n')
    const patched = applyPatch('studio-style-move', source)
    expect(patched).toContain(
      `import { moveStyleInList, styleMoveLabels } from '${HANCOM_KEYS_MODULE}';`,
    )
    expect(patched.indexOf('iconBar.appendChild(btnMoveUp);')).toBeGreaterThan(
      patched.indexOf('iconBar.appendChild(btnDelete);'),
    )
    expect(patched.indexOf('iconBar.appendChild(btnMoveDown);')).toBeGreaterThan(
      patched.indexOf('iconBar.appendChild(btnMoveUp);'),
    )
    expect(patched).toContain('  private ieumMoveStyle(step: number): void {')
    // the moved style stays the selected one
    expect(patched).toContain('    this.selectedId = moved;')
    expect(patched.match(/private handleDelete\(\): void \{/g)).toHaveLength(1)
  })

  it('gives the bridge the engine call of patch 0063', () => {
    expect(STUDIO_PATCHES).toContain('studio-style-move-bridge')
    const source = '  deleteStyle(styleId: number): boolean {\n'
    const patched = applyPatch('studio-style-move-bridge', source)
    expect(patched).toContain('  moveStyle(from: number, to: number): boolean {')
    expect(patched).toContain('return (this.doc as any).moveStyle(from, to);')
    expect(patched).toContain('  deleteStyle(styleId: number): boolean {')
  })
})

describe('rhwp mobile typing perf patches', () => {
  it('memoizes isFontPresenceProbeSupported only on host=ieum-mobile', () => {
    expect(STUDIO_PATCHES).toContain('studio-mobile-font-probe-cache')
    const source = [
      'export function isFontPresenceProbeSupported(): boolean {',
      '  try {',
      '    const documentLike = (globalThis as LocalFontGlobal).document;',
      "    const canvas = documentLike?.createElement?.('canvas') as {",
      "      getContext?: (contextId: '2d') => unknown;",
      '    } | null | undefined;',
      "    const context = canvas?.getContext?.('2d') as { measureText?: unknown } | null | undefined;",
      "    return typeof context?.measureText === 'function';",
      '  } catch {',
      '    return false;',
      '  }',
      '}',
    ].join('\n')
    const patched = applyPatch('studio-mobile-font-probe-cache', source)
    const transpiled = ts.transpileModule(patched, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText

    const runCase = (search: string) => {
      let created = 0
      const doc = {
        createElement: () => {
          created += 1
          return { getContext: () => ({ measureText: () => ({ width: 10 }) }) }
        },
      }
      const exportsObj: Record<string, unknown> = {}
      const sandbox = {
        exports: exportsObj,
        URLSearchParams,
        globalThis: { location: { search }, document: doc },
      }
      runInNewContext(transpiled, sandbox)
      const probe = exportsObj.isFontPresenceProbeSupported as () => boolean
      expect(probe()).toBe(true)
      expect(probe()).toBe(true)
      expect(probe()).toBe(true)
      return created
    }

    expect(runCase('?chrome=embed&host=ieum-mobile')).toBe(1)
    expect(runCase('?chrome=embed')).toBe(3)
    expect(runCase('')).toBe(3)
  })

  it('keeps the top of the page when the phone keyboard changes only the height', () => {
    expect(STUDIO_PATCHES).toContain('studio-mobile-keyboard-keeps-top')
    const source = [
      '      const nextScroll = keep(',
      '        {',
      '          scrollTop,',
      '        },',
      '        CENTER_ZOOM_ANCHOR,',
      '        nextViewport,',
      '      );',
      '      this.viewportManager.setScrollLeft(this.clampScrollLeft(nextScroll.scrollLeft));',
    ].join('\n')
    const patched = applyPatch('studio-mobile-keyboard-keeps-top', source)
    const anchorFor = (search: string, nextWidth: number) => {
      let anchor: unknown
      runInNewContext(`(function () { ${patched} }).call(self)`, {
        self: {
          viewportManager: { setScrollLeft: () => {} },
          clampScrollLeft: (left: number) => left,
        },
        window: { location: { search } },
        URLSearchParams,
        CENTER_ZOOM_ANCHOR: 'center',
        scrollTop: 100,
        previousViewport: { width: 390, height: 800 },
        nextViewport: { width: nextWidth, height: 420 },
        keep: (_from: unknown, at: unknown) => {
          anchor = at
          return { scrollLeft: 0 }
        },
      })
      return anchor
    }
    expect(anchorFor('?host=ieum-mobile', 390)).toEqual({ x: 0.5, y: 0 })
    expect(anchorFor('?host=ieum-mobile', 800)).toBe('center')
    expect(anchorFor('?chrome=embed', 390)).toBe('center')
  })

  it('scrolls to the caret the phone keyboard came up over, and only then', () => {
    expect(STUDIO_PATCHES).toContain('studio-mobile-keyboard-shows-caret')
    const source = [
      "    eventBus.on('viewport-resize', () => {",
      '      window.setTimeout(() => this.updateViewportOverlayPositions(), 0);',
      '    });',
    ].join('\n')
    const patched = applyPatch('studio-mobile-keyboard-shows-caret', source)
    const scrollsFor = (search: string, focused = true) => {
      const textarea = {}
      const scrolled: unknown[] = []
      const container = { clientHeight: 800 }
      let resized = () => {}
      const overlays = vi.fn()
      runInNewContext(`(function () { ${patched} }).call(self)`, {
        self: {
          active: true,
          container,
          textarea,
          cursor: { getRect: () => 'caret' },
          updateViewportOverlayPositions: overlays,
          scrollCaretIntoView: (rect: unknown) => scrolled.push(rect),
        },
        eventBus: { on: (_name: string, run: () => void) => (resized = run) },
        window: { location: { search }, setTimeout: (run: () => void) => run() },
        document: { activeElement: focused ? textarea : null },
        URLSearchParams,
      })
      const counts = [420, 420, 800, 420].map((height) => {
        container.clientHeight = height
        resized()
        return scrolled.length
      })
      expect(overlays).toHaveBeenCalledTimes(4)
      return counts
    }
    expect(scrollsFor('?host=ieum-mobile')).toEqual([1, 1, 1, 2])
    expect(scrollsFor('?host=ieum-mobile', false)).toEqual([0, 0, 0, 0])
    expect(scrollsFor('?chrome=embed')).toEqual([0, 0, 0, 0])
  })

  it('extends deferred pagination idle flush delay only on host=ieum-mobile', () => {
    expect(STUDIO_PATCHES).toContain('studio-mobile-typing-idle-flush')
    const source = [
      '    this.deferredPaginationFlushTimer = setTimeout(() => {',
      "      this.flushDeferredPaginationIfNeeded('idle-auto');",
      '    }, DOCUMENT_PAGINATION_IDLE_FLUSH_DELAY_MS);',
    ].join('\n')
    const patched = applyPatch('studio-mobile-typing-idle-flush', source)

    const measureDelay = (search: string) => {
      let delay = -1
      runInNewContext(patched, {
        DOCUMENT_PAGINATION_IDLE_FLUSH_DELAY_MS: 120,
        URLSearchParams,
        globalThis: { location: { search } },
        setTimeout: (_fn: () => void, ms: number) => {
          delay = ms
          return 1
        },
        deferredPaginationFlushTimer: null,
        flushDeferredPaginationIfNeeded: () => {},
      })
      return delay
    }

    expect(measureDelay('?chrome=embed&renderer=canvas2d&host=ieum-mobile')).toBe(1200)
    expect(measureDelay('?chrome=embed')).toBe(120)
    expect(measureDelay('')).toBe(120)
  })

  it('caches substituted canvas fonts and short-circuits loaded fontsReady only on host=ieum-mobile', async () => {
    expect(STUDIO_PATCHES).toContain('studio-mobile-canvas-font-subst-gen')
    expect(STUDIO_PATCHES).toContain('studio-mobile-canvas-font-cache')
    const substSource = [
      'let documentFontSubstitutions = new Map<string, string[]>();',
      'export function setDocumentFontSubstitutions(next: Map<string, string[]>) {',
      '  documentFontSubstitutions = next;',
      '}',
    ].join('\n')
    const substPatched = applyPatch('studio-mobile-canvas-font-subst-gen', substSource)
    const substTranspiled = ts.transpileModule(substPatched, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText
    const substExports: Record<string, unknown> = {}
    runInNewContext(substTranspiled, { exports: substExports })
    const setSubst = substExports.setDocumentFontSubstitutions as (m: Map<string, string[]>) => void
    const getSubstGen = substExports.getDocumentFontSubstitutionsGeneration as () => number
    expect(getSubstGen()).toBe(0)
    setSubst(new Map())
    expect(getSubstGen()).toBe(1)

    const source = [
      "import { substituteCssFontFamily } from './font-substitution';",
      'const canvasFontResolution = new CanvasFontResolutionScope(',
      '  font => scopedHostCanvasFont(font) ?? substituteCssFontFamily(font),',
      ');',
      'class Bridge {',
      '  pageHostFontRequests: unknown = {};',
      '  canvasMetrics = { invalidate: () => {}, prepare: async (_d: unknown, _g: unknown, _b: unknown, _c: unknown, fontsReady: () => Promise<unknown>) => { await fontsReady(); return false; } };',
      '  canvasMetricDocument() { return { selectCanvasMetrics: () => false }; }',
      '  _documentGeneration = 1;',
      '  canvasFontGeneration = 0;',
      '  preparedWebCanvasFonts: unknown;',
      '  invalidateCanvasMetrics(): void {',
      '    this.preparedWebCanvasFonts = undefined;',
      '    this.pageHostFontRequests = undefined;',
      '    this.canvasMetrics.invalidate();',
      '    this.canvasMetricDocument()?.selectCanvasMetrics(false);',
      '  }',
      '  async prepare(metricDoc: unknown, backend: string, current: () => boolean) {',
      '    const changed = await this.canvasMetrics.prepare(metricDoc,',
      '      { document: this._documentGeneration, fonts: this.canvasFontGeneration }, backend,',
      '      current, () => document.fonts.ready, () => {',
      '        return null;',
      '      });',
      '    return changed;',
      '  }',
      '}',
      'export { canvasFontResolution, Bridge };',
    ].join('\n')
    const patched = applyPatch('studio-mobile-canvas-font-cache', source)
    const transpiled = ts.transpileModule(patched, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText

    const runCase = async (search: string) => {
      let substCalls = 0
      let readyReads = 0
      let substGen = 0
      let localStored = false
      const exportsObj: Record<string, unknown> = {}
      class FakeScope {
        resolve: (font: string) => string
        constructor(fn: (font: string) => string) {
          this.resolve = fn
        }
      }
      const doc = {
        fonts: {
          status: 'loaded',
          get ready() {
            readyReads += 1
            return Promise.resolve()
          },
        },
      }
      runInNewContext(transpiled, {
        exports: exportsObj,
        require: (id: string) => {
          if (id === './font-substitution') {
            return {
              getDocumentFontSubstitutionsGeneration: () => substGen,
              substituteCssFontFamily: (font: string) => {
                substCalls += 1
                return `sub:${substGen}:${localStored ? 1 : 0}:${font}`
              },
            }
          }
          throw new Error(`unexpected require ${id}`)
        },
        URLSearchParams,
        CanvasFontResolutionScope: FakeScope,
        scopedHostCanvasFont: () => null,
        getLocalFontState: () => ({ stored: localStored }),
        document: doc,
        globalThis: { location: { search } },
      })
      const scope = exportsObj.canvasFontResolution as { resolve: (font: string) => string }
      const BridgeCtor = exportsObj.Bridge as new () => {
        invalidateCanvasMetrics(): void
        prepare(m: unknown, b: string, c: () => boolean): Promise<boolean>
      }
      const bridge = new BridgeCtor()
      expect(scope.resolve('10px Batang')).toBe('sub:0:0:10px Batang')
      expect(scope.resolve('10px Batang')).toBe('sub:0:0:10px Batang')
      // Changing document substitutions invalidates the cache.
      substGen = 1
      expect(scope.resolve('10px Batang')).toBe('sub:1:0:10px Batang')
      expect(scope.resolve('10px Batang')).toBe('sub:1:0:10px Batang')
      // Changing local-font stored state invalidates the cache.
      localStored = true
      expect(scope.resolve('10px Batang')).toBe('sub:1:1:10px Batang')
      // invalidateCanvasMetrics also clears the cache.
      bridge.invalidateCanvasMetrics()
      expect(scope.resolve('10px Batang')).toBe('sub:1:1:10px Batang')
      await bridge.prepare({}, 'canvas2d', () => true)
      return { substCalls, readyReads }
    }

    expect(await runCase('?host=ieum-mobile')).toEqual({ substCalls: 4, readyReads: 0 })
    expect(await runCase('?chrome=embed')).toEqual({ substCalls: 6, readyReads: 1 })
  })

  it('flushes deferred pagination before mobile embed export/read calls and throws if unfinished', async () => {
    expect(STUDIO_PATCHES).toContain('studio-mobile-embed-flush')
    const source = [
      'export function makeHandlers(deps: any) {',
      '  const { initPromise, wasm, inputHandler, documentAgent, plugins } = deps;',
      '  return {',
      '    async pageCount() {',
      '      await initPromise;',
      '      return wasm.pageCount;',
      '    },',
      '    async getPageSvg(page, profile) {',
      '      await initPromise;',
      "      // 인자 없는 기존 호출은 종전 경로 그대로(화면 렌더). 인쇄·PDF 호스트는 'print' 를 넘겨",
      '      // editor_only 노드(#3375/#4379)를 뺀 SVG 를 받는다.',
      '      return profile === undefined ? wasm.renderPageSvg(page) : wasm.renderPageSvgWithProfile(page, profile);',
      '    },',
      '    async exportHwp() {',
      '      await initPromise;',
      '      return wasm.exportHwp();',
      '    },',
      '    async exportHwpx() {',
      '      await initPromise;',
      '      return wasm.exportHwpx();',
      '    },',
      '    async exportHml() {',
      '      await initPromise;',
      '      return wasm.exportHml();',
      '    },',
      '    async getHmlSaveState() {',
      '      await initPromise;',
      '      return wasm.getHmlSaveState();',
      '    },',
      '    async exportHwpVerify() {',
      '      await initPromise;',
      '      return JSON.parse(wasm.exportHwpVerify());',
      '    },',
      '    async getDocumentState() {',
      '      await initPromise;',
      "      if (!documentAgent) throw new Error('Document agent is not initialized');",
      '      return documentAgent.getDocumentState();',
      '    },',
      '    async getSelectionContext() {',
      '      await initPromise;',
      "      if (!documentAgent) throw new Error('Document agent is not initialized');",
      '      return documentAgent.getSelectionContext();',
      '    },',
      '    async pluginInvoke(id, method, args) { await initPromise; return plugins.invoke(id, method, args); },',
      '  };',
      '}',
    ].join('\n')
    const patched = applyPatch('studio-mobile-embed-flush', source)
    const transpiled = ts.transpileModule(patched, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText

    const runWithSearch = async (search: string, stuckPending = false) => {
      const flushes: string[] = []
      const exportsObj: Record<string, unknown> = {}
      runInNewContext(transpiled, {
        exports: exportsObj,
        URLSearchParams,
        window: { location: { search } },
      })
      const makeHandlers = exportsObj.makeHandlers as (
        d: unknown,
      ) => Record<string, (...a: unknown[]) => Promise<unknown>>
      let pending = true
      const handlers = makeHandlers({
        initPromise: Promise.resolve(),
        inputHandler: {
          flushDeferredPaginationIfNeeded: (reason: string) => {
            flushes.push(reason)
            if (!stuckPending) pending = false
          },
          hasDeferredPaginationPending: () => pending,
        },
        wasm: {
          pageCount: 3,
          renderPageSvg: () => '<svg/>',
          renderPageSvgWithProfile: () => '<svg/>',
          exportHwp: () => new Uint8Array([1]),
          exportHwpx: () => new Uint8Array([2]),
          exportHml: () => new Uint8Array([3]),
          getHmlSaveState: () => ({ ok: true }),
          exportHwpVerify: () => '{"ok":true}',
        },
        documentAgent: {
          getDocumentState: () => ({ ok: true }),
          getSelectionContext: () => ({ ok: true }),
        },
        plugins: {
          invoke: (_id: string, method: string) => method,
        },
      })
      if (stuckPending) {
        await expect(handlers.exportHwpx()).rejects.toThrow(/Deferred pagination did not finish/)
        return flushes
      }
      await handlers.exportHwp()
      await handlers.exportHwpx()
      await handlers.exportHml()
      await handlers.exportHwpVerify()
      await handlers.getPageSvg(0)
      await handlers.pageCount()
      await handlers.getDocumentState()
      await handlers.getSelectionContext()
      await handlers.pluginInvoke('ieum-agent', 'readText', [])
      await handlers.pluginInvoke('ieum-agent', 'previewPage', [0])
      // Interactive mobile calls must not trigger a flush.
      await handlers.pluginInvoke('ieum-agent', 'readMobileTableState', [])
      await handlers.pluginInvoke('ieum-agent', 'mobileTextSelection', [])
      return flushes
    }

    expect(await runWithSearch('?chrome=embed&host=ieum-mobile')).toEqual([
      'embed-export-hwp',
      'embed-export-hwpx',
      'embed-export-hml',
      'embed-export-hwp-verify',
      'embed-page-svg',
      'embed-page-count',
      'embed-document-state',
      'embed-selection-context',
      'embed-plugin:readText',
      'embed-plugin:previewPage',
    ])
    expect(await runWithSearch('?chrome=embed&host=ieum-mobile', true)).toEqual([
      'embed-export-hwpx',
    ])
    // Desktop embed calls stay untouched.
    expect(await runWithSearch('?chrome=embed')).toEqual([])
  })
})

describe('rhwp table cell Shift+arrow selection patch', () => {
  it('hooks Shift+arrow and navigation actions in input-handler-keyboard.ts', () => {
    expect(STUDIO_PATCHES).toContain('studio-hancom-cell-shift-arrow')
    const source = [
      'import {',
      '  detectPlatformKind,',
      "} from './navigation-keymap';",
      'function executeNavigationAction(this: any, action: NavigationAction, shiftKey: boolean): void {',
      '  if (shiftKey) this.cursor.setAnchor();',
      '  else this.cursor.clearSelection();',
      '  switch (action) {',
      "    case 'paragraphForward':",
      '      this.cursor.moveToParagraphBoundary(1);',
      '      break;',
      '  }',
      '',
      '  this.updateCaret();',
      '  if (shiftKey) this.updateSelection();',
      '}',
      '      } else { // ArrowDown',
      '        if (vertical) moveH = 1; else moveV = 1;',
      '      }',
      '      if (e.shiftKey) {',
      '        this.cursor.setAnchor();',
      '      } else {',
      '        this.cursor.clearSelection();',
      '      }',
      '      if (moveH !== null) this.cursor.moveHorizontal(moveH);',
      '      if (moveV !== null) this.cursor.moveVertical(moveV);',
      '      this.updateCaret();',
      '      if (e.shiftKey) this.updateSelection();',
      '      break;',
      '    }',
      "    case 'Home': {",
    ].join('\n')
    const patched = applyPatch('studio-hancom-cell-shift-arrow', source)
    expect(patched).toContain(`import { hancomCellShiftArrow } from '${HANCOM_KEYS_MODULE}';`)
    expect(patched).toContain(
      'if (e.shiftKey && beforeCellShiftPos && hancomCellShiftArrow(this, beforeCellShiftPos, moveH, moveV)) {',
    )
    expect(patched).toContain(
      "action === 'wordForward' ? 1 : action === 'wordBackward' ? -1 : null,",
    )
  })
})

describe('rhwp behind-text hit-test and multi-object delete patches', () => {
  it('allows wrap=behindText in isMasterPageDecoration and exposes getPageTextLayout on WasmBridge', () => {
    expect(STUDIO_PATCHES).toContain('studio-behind-text-policy')
    expect(STUDIO_PATCHES).toContain('studio-page-text-layout-bridge')

    const policySource = [
      'export function isMasterPageDecoration(control: {',
      '  plane?: number;',
      '  headerFooter?: unknown;',
      '}): boolean {',
      '  return control.plane === 1 && !control.headerFooter;',
      '}',
    ].join('\n')
    const patchedPolicy = applyPatch('studio-behind-text-policy', policySource)
    expect(patchedPolicy).toContain(
      "return control.plane === 1 && control.wrap !== 'behindText' && !control.headerFooter;",
    )
    expect(() => applyPatch('studio-behind-text-policy', 'export function other() {}')).toThrow(
      /studio-behind-text-policy/,
    )

    const bridgeSource = [
      "  getPageControlLayout(pageNum: number): { controls: import('./types').ControlLayoutItem[] } {",
      "    if (!this.doc) throw new Error('문서가 로드되지 않았습니다');",
      '    return this.screenQueryCache.controls(this.doc, pageNum);',
      '  }',
    ].join('\n')
    const patchedBridge = applyPatch('studio-page-text-layout-bridge', bridgeSource)
    expect(patchedBridge).toContain('getPageTextLayout(pageNum: number)')
    expect(patchedBridge).toContain('return JSON.parse(this.doc.getPageTextLayout(pageNum));')
  })

  it('guards hit candidates with isResolvableBodyObject and checks visible text runs in findPictureAtClick', () => {
    expect(STUDIO_PATCHES).toContain('studio-behind-text-hit')
    const source = [
      'import {',
      '  exactSelectedControlLayoutPages,',
      '  isMasterPageDecoration,',
      '  isNestedCellDescendantOfControl,',
      '  isSupportedPictureControl,',
      '  isLineControlHit,',
      '  lineControlReference,',
      "} from './picture-hit-policy';",
      'export function findPictureAtClick(this: any, pageIdx: number, pageX: number, pageY: number) {',
      '  const topLine = layout.controls',
      '    .filter((ctrl: any) =>',
      "        ctrl.wrap !== 'behindText' && !isMasterPageDecoration(ctrl) &&",
      '        isLineControlHit(ctrl, pageX, pageY))',
      '  for (const ctrl of layout.controls) {',
      '        const inBox = pageX >= ctrl.x && pageX <= ctrl.x + ctrl.w &&',
      '          pageY >= ctrl.y && pageY <= ctrl.y + ctrl.h;',
      '        if (!inBox) continue;',
      "        if (ctrl.type === 'shape') hitShapes.push(ctrl);",
      '  }',
      '      if (hit && (topHit === null || isAboveControl(ctrl, topHit))) {',
      '        topHit = ctrl;',
      '      }',
      '    if (behindCtrls.length > 0) {',
      '      let textHit = false;',
      '      try {',
      '        const ht = this.wasm.hitTest(pageIdx, pageX, pageY);',
      '        // ht 가 유효하고 charOffset 이 텍스트 영역 안 (charOffset > 0 또는 paragraphIndex 가',
      '        // 그림이 attach 된 빈 문단이 아님) 이면 텍스트 hit 으로 간주.',
      '        // 보수적: ht 가 null/undefined 가 아니면 텍스트 영역으로 간주.',
      "        if (ht && typeof ht.charOffset === 'number' && ht.charOffset > 0) {",
      '          textHit = true;',
      '        }',
      '      } catch { /* hitTest 실패 시 그림 hit 허용 */ }',
      '',
      '      if (!textHit) {',
      '        for (const ctrl of behindCtrls) {',
      '          if (pageX >= ctrl.x && pageX <= ctrl.x + ctrl.w &&',
      '              pageY >= ctrl.y && pageY <= ctrl.y + ctrl.h) {',
      '            return { sec: ctrl.secIdx, ppi: ctrl.paraIdx, ci: ctrl.controlIdx, type: ctrl.type, cellIdx: ctrl.cellIdx, cellParaIdx: ctrl.cellParaIdx, outerTableControlIdx: ctrl.outerTableControlIdx, cellPath: ctrl.cellPath, noteRef: ctrl.noteRef, headerFooter: ctrl.headerFooter, missing: ctrl.missing, pageIndex: pageIdx };',
      '          }',
      '        }',
      '      }',
      '    }',
      '}',
    ].join('\n')
    const patched = applyPatch('studio-behind-text-hit', source)
    expect(patched).toContain(
      `import { isResolvableBodyObject, pointHitsVisibleText } from '${HANCOM_KEYS_MODULE}';`,
    )
    expect(patched).toContain(
      'pointHitsVisibleText(this.wasm.getPageTextLayout(pageIdx), pageX, pageY)',
    )
    expect(patched.match(/isResolvableBodyObject\(this, ctrl\)/g)?.length).toBe(4)
  })

  it('deletes every Shift+clicked object in one snapshot step in input-handler.ts', () => {
    expect(STUDIO_PATCHES).toContain('studio-multi-object-delete')
    const source = [
      "import * as _picture from './input-handler-picture';",
      '  performDelete(): void {',
      '    if (this.cursor.isInPictureObjectSelection()) {',
      '      const ref = this.cursor.getSelectedPictureRef();',
      '      if (ref) {',
      '        this.cursor.moveOutOfSelectedPicture();',
      '        this.pictureObjectRenderer?.clear();',
      "        this.eventBus.emit('picture-object-selection-changed', false);",
      "        this.executeOperation({ kind: 'snapshot', operationType: 'deleteObject', operation: (wasm: WasmBridge) => {",
      '          this.deleteObjectControl(ref);',
      '          return this.cursor.getPosition();',
      '        }});',
      '      }',
      '      return;',
      '    }',
      '  }',
    ].join('\n')
    const patched = applyPatch('studio-multi-object-delete', source)
    expect(patched).toContain(`import { sortObjectsForDelete } from '${HANCOM_KEYS_MODULE}';`)
    expect(patched).toContain('const refs = this.cursor.getSelectedPictureRefs();')
    expect(patched).toContain(
      'const targets = sortObjectsForDelete(refs.length > 0 ? refs : ref ? [ref] : []);',
    )
    expect(patched).toContain('for (const target of targets) {')
  })
})
