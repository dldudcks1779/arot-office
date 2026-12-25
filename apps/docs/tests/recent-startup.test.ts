// @vitest-environment node
import { readFileSync } from 'node:fs'
import { basename } from 'node:path'
import { createContext, runInContext } from 'node:vm'
import ts from 'typescript'
import { expect, it, vi } from 'vitest'

const source = ts.createSourceFile(
  'docs-main.ts',
  readFileSync(new URL('../src/main/docs-main.ts', import.meta.url), 'utf8'),
  ts.ScriptTarget.Latest,
  true,
)

function fixture(record = true) {
  const paths = ['/offline/share.docx', '/local/document.docx']
  let stored = paths
  const existsSync = vi.fn(() => {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50)
    return true
  })
  const installMenu = vi.fn((_menu: unknown) => {})
  let recentHandler: (() => unknown) | undefined
  // Execute the production entry points without booting Electron or opening a window.
  const context = createContext({
    exports: {},
    process: { platform: 'linux' },
    docsMenuGate: null,
    isDev: false,
    readJson: () => stored,
    writeJsonAtomic: (_path: string, paths: string[]) => {
      stored = paths
    },
    recentFileRecordingEnabled: () => record,
    RECENT_LIMIT: 100,
    RECENT_PATH: () => '/synthetic/recent.json',
    existsSync,
    basename,
    tm: (key: string) => key,
    getUiLang: () => 'en',
    appMenuLabels: () => ({}),
    appMenuTemplate: () => null,
    settingsMenuItem: () => ({}),
    windowMenuTemplate: () => ({}),
    checkUpdatesMenuItem: () => ({}),
    aboutMenuItem: () => ({}),
    app: { name: 'Synthetic' },
    extraFileMenuItems: [],
    // this fork's File and Help menus add their own items (none here)
    documentLinkMenuItems: null,
    helpCheckUpdatesItems: () => [],
    shellHooks: null,
    activeViewMenuState: () => ({}),
    // the AI menu entries follow Settings › Editors and AI (on here)
    aiFeaturesOn: () => true,
    Menu: { buildFromTemplate: (template: unknown) => template, setApplicationMenu: installMenu },
    ipcMain: {
      handle: (_channel: string, handler: () => unknown) => {
        recentHandler = handler
      },
    },
  })
  const execute = (code: string) =>
    runInContext(
      ts.transpileModule(code, {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
      }).outputText,
      context,
    )
  for (const name of ['readRecentFiles', 'buildDocsMenu', 'pushRecent', 'clearRecentFiles']) {
    const node = source.statements.find((n) => ts.isFunctionDeclaration(n) && n.name?.text === name)
    execute(node!.getText(source))
  }
  return {
    paths,
    stored: () => stored,
    existsSync,
    installMenu,
    execute,
    recent: () => recentHandler!(),
  }
}

it('builds the startup Docs menu without probing recent paths', () => {
  const f = fixture()
  f.execute('buildDocsMenu()')
  expect(f.existsSync).not.toHaveBeenCalled()
  expect(f.installMenu).toHaveBeenCalledOnce()
})

it('hides paths in the File menu and leaves saved history untouched with recording off', () => {
  const f = fixture(false)
  f.execute("pushRecent('/private/new.docx'); buildDocsMenu()")
  expect(f.execute('readRecentFiles()')).toEqual([])
  expect(f.stored()).toEqual(f.paths)
  const menu = JSON.stringify(f.installMenu.mock.calls[0]?.[0])
  expect(menu).toContain('menuNoRecent')
  expect(menu).not.toContain('share.docx')
})

it('clears the stored list even when recording is off', () => {
  const f = fixture(false)
  f.execute('clearRecentFiles()')
  expect(f.stored()).toEqual([])
  expect(f.installMenu).toHaveBeenCalledOnce()
})

it('returns saved recent paths without checking offline mounts at the legacy startup IPC', () => {
  const f = fixture()
  let registration: ts.CallExpression | undefined
  function visit(node: ts.Node) {
    if (
      ts.isCallExpression(node) &&
      node.expression.getText(source) === 'ipcMain.handle' &&
      node.arguments[0]?.getText(source) === "'docs:recent'"
    )
      registration = node
    ts.forEachChild(node, visit)
  }
  visit(source)
  expect(registration).toBeDefined()
  f.execute(registration!.getText(source))
  expect(f.recent()).toEqual(f.paths)
  expect(f.existsSync).not.toHaveBeenCalled()
})
