// The page editor's frame may load anew under the app: the studio is then empty. Nothing of that
// may leave the app: the document is lost, and the person opens it again.
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MobileClient, MobileDocSession } from '@genoffice/mobile-bridge/transport'

interface Studio {
  frame: HTMLIFrameElement
  /** What the page editor holds; null is the empty document of a studio that just started. */
  holds: string | null
}
const EMPTY = 'EMPTY'
const studios = vi.hoisted(() => ({
  all: [] as Array<{ frame: HTMLIFrameElement; holds: string | null }>,
  /** Runs while the studio exports. */
  duringExport: null as (() => void) | null,
  /** What the studio does when it is given a command. */
  command: null as (() => Promise<void>) | null,
  /** Runs while the studio is told of a save. */
  duringSaved: null as (() => void) | null,
  /** The studio does not answer an export. */
  silent: false,
  /** What the studio answers when asked whether the document is protected. */
  context: null as (() => Promise<{ passwordProtected?: boolean }>) | null,
  /** Holds back loading a document into a studio. */
  beforeLoad: null as Promise<void> | null,
}))

vi.mock('@rhwp/editor', () => ({
  createStudio: vi.fn(async (container: HTMLElement) => {
    const frame = document.createElement('iframe')
    container.appendChild(frame)
    const studio = { frame, holds: null as string | null }
    studios.all.push(studio)
    const text = async () => {
      const run = studios.duringExport
      studios.duringExport = null
      run?.()
      if (studios.silent) return new Promise<Uint8Array>(() => {})
      return new TextEncoder().encode(studio.holds ?? 'EMPTY')
    }
    return {
      element: frame,
      chrome: { set: async () => {} },
      commands: {
        execute: async () => studios.command?.(),
        context: async () => studios.context?.() ?? { passwordProtected: false },
      },
      plugins: { load: async () => {}, invoke: async () => null },
      loadFile: async (bytes: Uint8Array) => {
        await studios.beforeLoad
        studio.holds = new TextDecoder().decode(bytes)
      },
      exportHwp: text,
      exportHwpx: text,
      exportHwpVerify: async () => ({ pageCountBefore: 1, pageCountAfter: 1, recovered: true }),
      notifySaved: async () => {
        const run = studios.duringSaved
        studios.duringSaved = null
        run?.()
      },
      destroy: () => frame.remove(),
    }
  }),
}))
vi.mock('../src/renderer/assets/fonts', () => ({ registerMobileKoreanFonts: async () => {} }))
vi.mock('../src/renderer/editors/rhwpEngine', () => ({
  openFlowDocument: async () => ({ free: () => {} }),
  releaseRhwpEngine: () => {},
}))

import type { EditorDocument } from '../src/renderer/editors/editorKind'
import {
  HwpMobileEditor,
  type HwpMobileEditorHandle,
} from '../src/renderer/editors/HwpMobileEditor'
import { hwpEditorKind } from '../src/renderer/editors/hwpKind'
import { MobileLocaleProvider } from '../src/renderer/i18n'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root
const b64 = (text: string) => btoa(text)
const last = (): Studio => studios.all[studios.all.length - 1]
const settle = () =>
  act(async () => {
    for (let i = 0; i < 15; i++) await new Promise((r) => setTimeout(r, 0))
  })

/** The frame of the newest studio loads another document. `holds` is empty from then on. */
function reload({ event = true } = {}) {
  const studio = last()
  const spare = document.createElement('iframe')
  document.body.appendChild(spare)
  const doc = spare.contentDocument!
  spare.remove()
  Object.defineProperty(studio.frame, 'contentDocument', { value: doc, configurable: true })
  studio.holds = null
  if (event) act(() => void studio.frame.dispatchEvent(new Event('load')))
}

const session: MobileDocSession = {
  sessionId: 's',
  docKey: 'k',
  name: 'sample.hwpx',
  ext: 'hwpx',
  format: 'hwpx',
  writable: true,
  ephemeral: false,
}

async function open(options: { untitled?: boolean; recovery?: string } = {}) {
  const files = { disk: 'DISK', recovery: null as string | null }
  /** Everything that left the app. */
  const out: string[] = []
  const client = {
    readFileBytes: vi.fn(async () => ({ bytesBase64: b64(files.disk) })),
    hwpNewTabs: vi.fn(async (): Promise<unknown[]> => []),
    saveFileBytes: vi.fn(async (_id: string, bytes: string) => {
      files.disk = atob(bytes)
      out.push(`save ${files.disk}`)
      return {}
    }),
    saveAsFileBytes: vi.fn(async (params: { bytesBase64: string }) => {
      files.disk = atob(params.bytesBase64)
      out.push(`saveAs ${files.disk}`)
      return session
    }),
    shareFile: vi.fn(async (params: { bytesBase64?: string }) => {
      out.push(`share ${atob(params.bytesBase64 ?? '')}`)
      return { ok: true }
    }),
    recoveryWrite: vi.fn(async (params: { bytesBase64: string }) => {
      files.recovery = atob(params.bytesBase64)
      out.push(`recovery ${files.recovery}`)
      return { ok: true }
    }),
    recoveryRead: vi.fn(async () => b64(files.recovery ?? '')),
    recoveryDiscard: vi.fn(async () => {
      files.recovery = null
      return { ok: true }
    }),
  }
  const opened = await hwpEditorKind.open({
    session,
    client: client as unknown as MobileClient,
    isUntitled: options.untitled ?? false,
    recoveryBytesBase64: options.recovery === undefined ? undefined : b64(options.recovery),
  })
  const marks: boolean[] = []
  const notices: Array<string | null> = []
  const toasts: string[] = []
  const reopen = vi.fn(async () => {})
  const noop = () => {}
  const doc: EditorDocument = opened.start({
    client: client as unknown as MobileClient,
    markDirty: (dirty) => void marks.push(dirty),
    updateSession: noop,
    setNotice: (text) => void notices.push(text),
    showToast: (input) => void toasts.push(typeof input === 'string' ? input : input.message),
    contentChanged: noop,
    refreshHome: async () => {},
    openSession: async () => {},
    reopen,
    translate: (name) => name,
    windowClass: () => 'compact',
  })
  const Workspace = doc.Workspace
  act(() =>
    root.render(
      <MobileLocaleProvider lang="en">
        <Workspace
          frame={{
            docTitle: 'sample.hwpx',
            docFormat: 'hwpx',
            saveState: 'saved',
            mode: 'edit',
            canEdit: true,
            aiEnabled: false,
            aiPanelContent: null,
            onBack: noop,
            onEnterEdit: noop,
            onDone: noop,
            onExitEdit: noop,
            onSave: noop,
            onShare: noop,
            onOpenBackups: noop,
          }}
          mode="edit"
          canEdit
          lang="en"
          theme="light"
        />
      </MobileLocaleProvider>,
    ),
  )
  await settle()
  const state = {
    session,
    dirty: true,
    isUntitled: options.untitled ?? false,
    encrypted: false,
    distribution: false,
  } as Parameters<NonNullable<EditorDocument['save']>>[0]
  return {
    state,
    out,
    files,
    marks,
    notices,
    toasts,
    reopen,
    client,
    notice: () => host.querySelector('[data-testid="hwp-lost-reopen"]'),
    doc,
    /** The reader types in the page editor. */
    type(text: string) {
      const studio = last()
      studio.holds = text
      act(() => {
        studio.frame.contentWindow!.dispatchEvent(new CustomEvent('ieum:dirty', { detail: true }))
      })
    },
    run: (what: 'save' | 'saveAs' | 'share' | 'recovery') =>
      act(async () => {
        if (what === 'save') return void (await doc.save!(state, false))
        if (what === 'saveAs') return void (await doc.save!(state, true))
        if (what === 'share') return doc.share(state)
        await doc.writeRecovery!(state)
      }),
    dispose: () => act(() => doc.dispose!()),
  }
}

const everything = ['save', 'saveAs', 'share', 'recovery'] as const

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true, writable: true })
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  studios.all.length = 0
  studios.duringExport = null
  studios.command = null
  studios.duringSaved = null
  studios.silent = false
  studios.context = null
  studios.beforeLoad = null
  window.localStorage.clear()
  vi.restoreAllMocks()
})

/** Lost for good: the notice is there, no page editor is, and nothing leaves the app any more. */
async function expectLost(it: Awaited<ReturnType<typeof open>>, out: string[]) {
  await settle()
  expect(it.doc.lost!()).toBe(true)
  expect(it.notice()).not.toBeNull()
  expect(host.querySelector('.mobile-hwp-frame-host')).toBeNull()
  it.toasts.length = 0
  for (const what of everything) await it.run(what)
  await expect(it.doc.exportPdf!(it.state, 'share')).rejects.toThrow()
  await expect(it.doc.createAiRun!({} as never)).rejects.toThrow()
  await settle()
  expect(it.out).toEqual(out)
  expect(it.toasts).toEqual(['hwpLostNotice', 'hwpLostNotice', 'hwpLostNotice'])
  // and it does not come back by itself
  expect(studios.all).toHaveLength(1)
  expect(it.doc.lost!()).toBe(true)
}

describe('a page editor whose frame loaded anew', () => {
  it('is lost, edited or not, and hands nothing out', async () => {
    for (const edited of [false, true]) {
      const it = await open()
      if (edited) it.type('EDITED')
      reload()
      await expectLost(it, [])
      expect(it.client.readFileBytes).toHaveBeenCalledTimes(1)
      act(() => root.render(null))
      studios.all.length = 0
    }
  })

  it('takes away a new or recovered document as well, without calling it saved', async () => {
    const it = await open({ untitled: true, recovery: 'RECOVERED' })
    reload()
    await expectLost(it, [])
    expect(it.marks).toEqual([])
  })

  it.each(everything)('is noticed by %s before the frame says so', async (what) => {
    const it = await open()
    it.type('EDITED')
    reload({ event: false })
    await it.run(what)
    await expectLost(it, [])
  })

  it.each(everything)('is noticed by %s in the middle of an export', async (what) => {
    const it = await open()
    it.type('EDITED')
    studios.duringExport = () => reload({ event: false })
    await it.run(what)
    await expectLost(it, [])
  })

  it.each(everything)('does not keep %s waiting for an answer', async (what) => {
    const it = await open()
    it.type('EDITED')
    studios.silent = true
    const running = it.run(what)
    await settle()
    reload()
    await running
    await it.doc.settled!()
    await expectLost(it, [])
  })

  it.each(['save', 'saveAs'] as const)(
    'drops the bytes of a %s not begun to write',
    async (what) => {
      const it = await open()
      it.type('EDITED')
      it.client.hwpNewTabs.mockImplementation(async () => {
        reload()
        return []
      })
      await it.run(what)
      await expectLost(it, [])
    },
  )

  it('lets a save that is being written go on to its end', async () => {
    const it = await open()
    it.type('EDITED')
    let write = () => {}
    it.client.saveFileBytes.mockImplementationOnce(async (_id, bytes) => {
      await new Promise<void>((resolve) => {
        write = resolve
      })
      it.out.push(`save ${atob(bytes)}`)
      return {}
    })
    const saving = it.run('save')
    await settle()
    reload()
    await settle()
    let settled = false
    const waiting = it.doc.settled!().then(() => {
      settled = true
    })
    await settle()
    expect(settled).toBe(false)
    await act(async () => write())
    await saving
    await waiting
    expect(it.marks.at(-1)).toBe(false)
    expect(it.toasts).toContain('savedNotice')
    await expectLost(it, ['save EDITED'])
  })

  it('that is lost while a save begins writes nothing, and stays unsaved', async () => {
    const it = await open()
    it.type('EDITED')
    studios.duringSaved = () => reload({ event: false })
    await it.run('save')
    expect(it.marks).toEqual([true])
    await expectLost(it, [])
  })

  it('leaves a document unsaved that was changed while it was written', async () => {
    const it = await open()
    it.type('FIRST')
    const write = it.client.saveFileBytes.getMockImplementation()!
    it.client.saveFileBytes.mockImplementationOnce(async (id, bytes) => {
      it.type('SECOND')
      reload()
      return write(id, bytes)
    })
    await it.run('save')
    expect(it.marks.at(-1)).toBe(true)
    await expectLost(it, ['save FIRST'])
  })

  it('leaves a document unsaved whose write failed', async () => {
    const it = await open()
    it.type('EDITED')
    it.client.saveFileBytes.mockImplementationOnce(async () => {
      reload()
      throw new Error('disk')
    })
    await it.run('save')
    expect(it.marks).toEqual([true])
    await expectLost(it, [])
  })

  it('offers to open the document again', async () => {
    const it = await open()
    reload()
    await settle()
    act(() => host.querySelector<HTMLElement>('[data-testid="hwp-lost-reopen"]')!.click())
    expect(it.reopen).toHaveBeenCalledTimes(1)
  })

  it('that was only let go by closing the document is not lost', async () => {
    const it = await open()
    it.dispose()
    reload()
    await settle()
    expect(it.doc.lost!()).toBe(false)
  })
})

describe('loading bytes into a page editor', () => {
  it('does not wait for a fit to the width that is never answered', async () => {
    const handle: { current: HwpMobileEditorHandle | null } = { current: null }
    act(() =>
      root.render(
        <MobileLocaleProvider lang="en">
          <HwpMobileEditor
            ref={handle}
            fileName="sample.hwpx"
            documentBytes={new TextEncoder().encode('DISK')}
            mode="edit"
            lang="en"
            theme="light"
            onDirty={() => {}}
          />
        </MobileLocaleProvider>,
      ),
    )
    await settle()
    studios.command = () => new Promise(() => {})
    const loading = handle.current!.loadBytes(new TextEncoder().encode('FLOW')).then(
      () => 'loaded',
      () => 'lost',
    )
    await settle()
    expect(last().holds).toBe('FLOW')
    reload()
    await settle()
    const waited = new Promise<string>((resolve) => setTimeout(() => resolve('waiting'), 200))
    expect(await Promise.race([loading, waited])).toBe('lost')
  })
})

describe('sharing', () => {
  it('does not take a question without an answer for a protected document', async () => {
    const it = await open()
    it.type('EDITED')
    studios.context = async () => {
      throw new Error('no answer')
    }
    await it.run('share')
    expect(it.client.shareFile).not.toHaveBeenCalled()
    expect(it.toasts).toEqual(['checkFailed'])
  })

  it.each(['save', 'saveAs'] as const)('nor does %s, which says so', async (what) => {
    const it = await open()
    it.type('EDITED')
    studios.context = async () => {
      throw new Error('no answer')
    }
    await it.run(what)
    expect(it.out).toEqual([])
    expect(it.toasts).toEqual(['checkFailed'])
    expect(it.notices).toEqual([])
  })

  it.each(['share', 'save', 'saveAs'] as const)(
    'nor does %s an answer that does not say it',
    async (what) => {
      const it = await open()
      it.type('EDITED')
      studios.context = async () => ({})
      await it.run(what)
      expect(it.client.shareFile).not.toHaveBeenCalled()
      expect(it.out).toEqual([])
      expect(it.toasts).toEqual(['checkFailed'])
      expect(it.notices).toEqual([])
    },
  )

  it('stops when the page editor is lost while it is asked', async () => {
    const it = await open()
    studios.context = async () => {
      reload()
      return { passwordProtected: true }
    }
    await it.run('share')
    expect(it.client.shareFile).not.toHaveBeenCalled()
  })

  it('still shares a protected document as its file', async () => {
    const it = await open()
    studios.context = async () => ({ passwordProtected: true })
    await it.run('share')
    expect(it.client.shareFile).toHaveBeenCalledWith(expect.objectContaining({ mode: 'original' }))
  })
})

describe('a recovery copy', () => {
  it('begun before a save is not written after it', async () => {
    const it = await open()
    it.type('FIRST')
    let answer = () => {}
    const gate = new Promise<void>((resolve) => {
      answer = resolve
    })
    let asked = 0
    studios.context = async () => {
      asked += 1
      if (asked === 1) await gate
      return { passwordProtected: false }
    }
    const copying = it.run('recovery')
    await settle()
    await it.run('save')
    await act(async () => answer())
    await copying
    expect(it.out).toEqual(['save FIRST'])
    expect(it.files.recovery).toBeNull()
    // the next one is
    await it.run('recovery')
    expect(it.out).toEqual(['save FIRST', 'recovery FIRST'])
  })

  it('being made when it is to be deleted is not written', async () => {
    const it = await open()
    it.type('FIRST')
    studios.duringExport = () => it.doc.dropRecovery!()
    await it.run('recovery')
    expect(it.out).toEqual([])
  })

  it('being made when the document is closed is not written', async () => {
    const it = await open()
    it.type('FIRST')
    studios.duringExport = () => it.dispose()
    await it.run('recovery')
    expect(it.out).toEqual([])
  })
})

describe('a page editor whose document is not in it yet', () => {
  it('hands out the document, never the empty one', async () => {
    let back = () => {}
    studios.beforeLoad = new Promise((resolve) => {
      back = resolve
    })
    const it = await open()
    expect(last().holds).toBeNull()
    await it.run('recovery')
    const saving = it.run('save')
    await settle()
    back()
    await saving
    expect(it.out.join()).not.toContain(EMPTY)
    expect(it.out.at(-1)).toBe('save DISK')
  })
})
