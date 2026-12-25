// Changes made in an HWP document after it was saved are unsaved again, also when they come while
// the save is still writing, and nothing is called unsaved that is in the file.
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  MobileCommandError,
  type MobileClient,
  type MobileDocSession,
} from '@genoffice/mobile-bridge/transport'

/** The page editor: its text and the flag it keeps of unsaved changes, as the studio does. */
const studio = vi.hoisted(() => ({
  frame: null as HTMLIFrameElement | null,
  text: '',
  dirty: false,
  /** Runs right after the studio made the bytes of an export. */
  afterExport: null as (() => void) | null,
  verified: true,
  notified: [] as Array<string | undefined>,
  /** Runs right after the studio was told of a save. */
  afterNotified: null as (() => void) | null,
  deaf: false,
  /** Answers the question for the state instead of the studio. */
  context: null as (() => Promise<unknown>) | null,
  /** Holds back loading a document. */
  loading: null as Promise<void> | null,
  /** Holds back the bytes of an export asked for from now on. */
  exporting: null as Promise<void> | null,
  loads: 0,
  /** The methods of the page editor's plugin that were called. */
  invoked: [] as string[],
  onInvoke: null as ((method: string) => Promise<void>) | null,
}))
const ai = vi.hoisted(() => ({
  call: null as ((method: string) => Promise<unknown>) | null,
  /** A run changes the document. */
  changed: true,
}))
const check = vi.hoisted(() => ({
  replaceFont: undefined as ((from: string, to: string) => Promise<void>) | undefined,
}))
vi.mock('../src/renderer/components/DocCheckSheet', () => ({
  DocCheckSheet: (props: { onReplaceFont?: (from: string, to: string) => Promise<void> }) => {
    check.replaceFont = props.onReplaceFont
    return null
  },
}))
vi.mock('../src/renderer/editors/pageNumbers', async (original) => ({
  ...(await original<typeof import('../src/renderer/editors/pageNumbers')>()),
  readPageNumber: () => null,
  applyPageNumber: () => {
    flow.text += ' #'
  },
}))
vi.mock('../src/renderer/ai/hwpAgent', () => ({
  createMobileHwpAgent: (call: (method: string) => Promise<unknown>) => {
    ai.call = call
    return {
      skill: { id: 'hwp', systemPrompt: '', tools: [], executeTool: async () => ({ output: '' }) },
      editTools: new Set<string>(),
      begin: async () => {},
      setSelection: () => {},
      finish: () =>
        ai.changed
          ? { places: 1, lines: [], placeOf: () => undefined, undo: async () => 'reverted' }
          : null,
    }
  },
}))
const flow = vi.hoisted(() => ({
  text: '',
  opened: 0,
  change: () => {},
  /** Holds back opening a document with the engine. */
  opening: null as Promise<void> | null,
}))

vi.mock('@rhwp/editor', () => ({
  createStudio: vi.fn(async (container: HTMLElement) => {
    const frame = document.createElement('iframe')
    container.appendChild(frame)
    studio.frame = frame
    const bytes = async () => {
      const held = studio.exporting
      const out = new TextEncoder().encode(studio.text)
      const run = studio.afterExport
      studio.afterExport = null
      run?.()
      await held
      return out
    }
    return {
      element: frame,
      chrome: { set: async () => {} },
      commands: {
        execute: async () => {},
        context: async () =>
          studio.context?.() ?? { passwordProtected: false, isDirty: studio.dirty },
      },
      plugins: {
        load: async () => {},
        invoke: async (_id: string, method: string) => {
          studio.invoked.push(method)
          if (studio.onInvoke) await studio.onInvoke(method)
          if (method === 'replaceFont') studio.text += ' font'
          return null
        },
      },
      loadFile: async (data: Uint8Array) => {
        studio.loads += 1
        await studio.loading
        studio.text = new TextDecoder().decode(data)
        studio.dirty = false
      },
      exportHwp: bytes,
      exportHwpx: bytes,
      exportHwpVerify: async () => ({
        pageCountBefore: 1,
        pageCountAfter: 1,
        recovered: studio.verified,
      }),
      notifySaved: async (name?: string) => {
        if (studio.deaf) throw new Error('no answer')
        const wasDirty = studio.dirty
        studio.dirty = false
        const run = studio.afterNotified
        studio.afterNotified = null
        run?.()
        studio.notified.push(name)
        return { ok: true, wasDirty }
      },
      destroy: () => frame.remove(),
    }
  }),
}))
vi.mock('../src/renderer/assets/fonts', () => ({ registerMobileKoreanFonts: async () => {} }))
vi.mock('../src/renderer/editors/rhwpEngine', () => ({
  openFlowDocument: async (data: Uint8Array) => {
    flow.opened += 1
    await flow.opening
    flow.text = new TextDecoder().decode(data)
    const out = () => new TextEncoder().encode(flow.text)
    return { free: () => {}, exportHwp: out, exportHwpx: out }
  },
  releaseRhwpEngine: () => {},
}))
vi.mock('../src/renderer/editors/hwpFlow', async (original) => ({
  ...(await original<typeof import('../src/renderer/editors/hwpFlow')>()),
  buildFlowHtml: () => '<div class="flow-p">text</div>',
}))
vi.mock('../src/renderer/editors/flowEditing', () => ({
  createFlowEditor: ({ onChange }: { onChange: () => void }) => {
    flow.change = onChange
    return { setEditable: () => {}, dispose: () => {} }
  },
}))

import type { EditorDocument } from '../src/renderer/editors/editorKind'
import { hwpEditorKind } from '../src/renderer/editors/hwpKind'
import { MobileLocaleProvider, translateMobile } from '../src/renderer/i18n'
import { rememberLayout } from '../src/renderer/shell/layoutMemory'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root
const byId = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`)
const settle = () =>
  act(async () => {
    for (let i = 0; i < 12; i++) await new Promise((r) => setTimeout(r, 0))
  })
/** The app asks the page editor every two seconds while it is edited. */
const poll = async () => {
  act(() => void vi.advanceTimersByTime(2000))
  await settle()
}

async function open(
  options: { format?: 'hwp' | 'hwpx'; flow?: boolean; writable?: boolean; untitled?: boolean } = {},
) {
  const { format = 'hwpx', writable = true } = options
  if (options.flow) rememberLayout(window.localStorage, 'k', 'flow')
  const session: MobileDocSession = {
    sessionId: 's',
    docKey: 'k',
    name: `sample.${format}`,
    ext: format,
    format,
    writable,
    ephemeral: false,
  }
  const files: string[] = []
  const recovered: string[] = []
  const sharedRecovery: string[] = []
  let nextSession: Partial<MobileDocSession> = {}
  /** Runs while the app writes, before the file has the bytes. */
  let whileWriting: (() => void) | null = null
  let refuse: boolean | Error = false
  const write = (bytes: string) => {
    const run = whileWriting
    whileWriting = null
    run?.()
    if (refuse) throw refuse === true ? new Error('no room') : refuse
    files.push(atob(bytes))
  }
  const client = {
    readFileBytes: async () => ({ bytesBase64: btoa('DISK') }),
    hwpNewTabs: async () => [],
    saveFileBytes: async (_id: string, bytes: string) => {
      write(bytes)
      return {}
    },
    saveAsFileBytes: async (params: { bytesBase64: string }) => {
      write(params.bytesBase64)
      return { ...session, ...nextSession, writable: true }
    },
    shareFile: async ({ mode, bytesBase64 }: { mode: string; bytesBase64?: string }) => {
      if (mode === 'edited' && bytesBase64) sharedRecovery.push(atob(bytesBase64))
      return { ok: true }
    },
    recoveryWrite: vi.fn(async (entry: { bytesBase64: string }) => {
      recovered.push(atob(entry.bytesBase64))
      return { ok: true }
    }),
    recoveryDiscard: async () => ({ ok: true }),
  } as unknown as MobileClient
  const opened = await hwpEditorKind.open({
    session,
    client,
    isUntitled: options.untitled ?? false,
  })
  const noop = () => {}
  let dirty = false
  const saves: boolean[] = []
  const calls: string[] = []
  const state = () =>
    ({
      session,
      dirty,
      isUntitled: options.untitled ?? false,
      encrypted: false,
      distribution: false,
    }) as Parameters<NonNullable<EditorDocument['save']>>[0]
  const doc = opened.start({
    client,
    markDirty: (next) => {
      dirty = next
    },
    updateSession: (meta) => {
      dirty = meta.dirty
    },
    setNotice: noop,
    showToast: noop,
    contentChanged: noop,
    refreshHome: async () => {},
    openSession: async () => {},
    translate: (name) => name,
    windowClass: () => 'compact',
  })
  const save = async (as = false) => {
    const ok = await doc.save!(state(), as)
    saves.push(ok)
    return ok
  }
  let mode: 'view' | 'edit' = 'edit'
  // as App does it
  const onDone = async () => {
    calls.push(`done ${dirty}`)
    if (dirty && !(await save())) return
    setMode('view')
  }
  const Workspace = doc.Workspace
  const render = () =>
    root.render(
      <MobileLocaleProvider lang="en">
        <Workspace
          frame={{
            docTitle: session.name,
            docFormat: format,
            saveState: 'saved',
            mode,
            canEdit: true,
            aiEnabled: false,
            aiPanelContent: null,
            onBack: () => calls.push(`back ${dirty}`),
            onEnterEdit: noop,
            onDone: () => void onDone(),
            onExitEdit: () => {
              calls.push('exit')
              setMode('view')
            },
            onSave: noop,
            onShare: noop,
            onOpenBackups: noop,
          }}
          mode={mode}
          canEdit
          lang="en"
          theme="light"
        />
      </MobileLocaleProvider>,
    )
  const setMode = (next: 'view' | 'edit') => {
    mode = next
    act(render)
  }
  act(render)
  await settle()
  if (options.flow) {
    act(() => void host.querySelector('iframe')!.dispatchEvent(new Event('load')))
    await settle()
  }
  const createAiRun = () =>
    doc.createAiRun!({
      getMode: () => mode,
      getCapabilities: () => ({
        writable: true,
        encrypted: false,
        distribution: false,
        isUntitled: false,
      }),
      switchToEdit: noop,
      setUndo: noop,
      getLang: () => 'en',
    })
  return {
    files,
    recovered,
    sharedRecovery,
    failRecovery: () =>
      vi.mocked(client.recoveryWrite).mockRejectedValueOnce(new Error('disk full')),
    saves,
    calls,
    doc,
    state,
    setMode,
    isDirty: () => dirty,
    save: (as = false) =>
      act(async () => {
        await save(as)
      }),
    whileWriting: (run: () => void) => {
      whileWriting = run
    },
    saveAsGives: (sessionId: string) => {
      nextSession = { sessionId }
    },
    refuseWriting: (on: boolean | Error) => {
      refuse = on
    },
    /** The layout is chosen in the [More] sheet. */
    toReadingView: async () => {
      act(() => byId('editor-more-btn')!.click())
      await settle()
      const item = [...document.querySelectorAll<HTMLElement>('button')].find(
        (el) => el.textContent?.trim() === translateMobile('en', 'flowView'),
      )
      act(() => item!.click())
      await settle()
    },
    createAiRun,
    startAi: () => act(createAiRun),
    toPageView: async () => {
      act(() => byId('editor-more-btn')!.click())
      await settle()
      act(() => byId('more-pair-hwpView-pageView')!.click())
      await settle()
    },
    press: async (id: string) => {
      act(() => byId(id)!.click())
      await settle()
    },
  }
}
const type = (text: string) => {
  studio.text = text
  studio.dirty = true
}
const typeInFlow = (text: string) => {
  flow.text = text
  act(() => flow.change())
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  studio.exporting = null
  studio.loading = null
  flow.opening = null
  ai.changed = true
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  // the blank document a new one starts from
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('BLANK'))
  Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true, writable: true })
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  studio.afterExport = null
  studio.verified = true
  studio.notified = []
  studio.dirty = false
  studio.afterNotified = null
  studio.deaf = false
  studio.onInvoke = null
  studio.context = null
  studio.loading = null
  window.localStorage.clear()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe.each(['hwp', 'hwpx'] as const)('changes after a save of an .%s', (format) => {
  it('are unsaved again, and saved with Done', async () => {
    const app = await open({ format })
    type('ONE')
    await poll()
    expect(app.isDirty()).toBe(true)
    await app.save()
    expect(app.isDirty()).toBe(false)
    await poll()
    expect(app.isDirty()).toBe(false)
    type('ONE TWO')
    await poll()
    expect(app.isDirty()).toBe(true)
    await app.press('editor-mode-toggle')
    expect(app.files).toEqual(['ONE', 'ONE TWO'])
    expect(app.isDirty()).toBe(false)
  })

  it('that come while the file is written stay unsaved', async () => {
    const app = await open({ format })
    type('ONE')
    await poll()
    app.whileWriting(() => type('ONE TWO'))
    await app.save()
    expect(app.files).toEqual(['ONE'])
    expect(app.isDirty()).toBe(true)
    await app.save()
    expect(app.files).toEqual(['ONE', 'ONE TWO'])
    expect(app.isDirty()).toBe(false)
    await poll()
    expect(app.isDirty()).toBe(false)
  })

  it('that come right after the bytes were made stay unsaved', async () => {
    const app = await open({ format })
    type('ONE')
    await poll()
    studio.afterExport = () => type('ONE TWO')
    await app.save()
    expect(app.isDirty()).toBe(true)
  })

  it('that were asked about while the file is written stay unsaved', async () => {
    const app = await open({ format })
    type('ONE')
    await poll()
    app.whileWriting(() => {
      type('ONE TWO')
      vi.advanceTimersByTime(2000)
    })
    await app.save()
    await settle()
    expect(app.isDirty()).toBe(true)
  })

  it('go the same way with Save As', async () => {
    const app = await open({ format })
    type('ONE')
    await poll()
    await app.save(true)
    expect(app.isDirty()).toBe(false)
    app.whileWriting(() => type('THREE'))
    type('TWO')
    await poll()
    expect(app.isDirty()).toBe(true)
    await app.save(true)
    expect(app.files).toEqual(['ONE', 'TWO'])
    expect(app.isDirty()).toBe(true)
    await poll()
    expect(app.isDirty()).toBe(true)
  })
})

describe('an HWP save that fails', () => {
  it.each(['write', 'verify'] as const)('leaves the changes unsaved (%s)', async (how) => {
    const app = await open({ format: 'hwp' })
    type('ONE')
    await poll()
    if (how === 'write') app.refuseWriting(true)
    else studio.verified = false
    await app.save()
    await poll()
    expect(app.saves).toEqual([false])
    expect(app.isDirty()).toBe(true)
    app.refuseWriting(false)
    studio.verified = true
    await app.press('editor-mode-toggle')
    expect(app.files).toEqual(['ONE'])
    expect(app.isDirty()).toBe(false)
  })

  it.each(['save that fails', 'Save As that is cancelled'])(
    'leaves what the app had not asked about unsaved (%s)',
    async (how) => {
      const app = await open()
      type('ONE')
      const as = how !== 'save that fails'
      app.refuseWriting(
        as ? new MobileCommandError({ code: 'USER_CANCELLED', messageKey: 'test' }) : true,
      )
      await app.save(as)
      expect(app.saves).toEqual([false])
      expect(app.isDirty()).toBe(true)
      // nothing changes after that
      await poll()
      expect(app.isDirty()).toBe(true)
      app.refuseWriting(false)
      await app.press('editor-mode-toggle')
      expect(app.files).toEqual(['ONE'])
      expect(app.isDirty()).toBe(false)
    },
  )

  it('leaves them unsaved also when the bytes cannot be made', async () => {
    const app = await open()
    type('ONE')
    studio.afterExport = () => {
      throw new Error('no bytes')
    }
    await act(async () => {
      await app.doc.save!(app.state(), false).catch(() => {})
    })
    expect(app.files).toEqual([])
    expect(app.isDirty()).toBe(true)
  })
})

describe('an HWP save of what the app had not asked about', () => {
  it('is a save', async () => {
    const app = await open()
    type('ONE')
    await app.save()
    expect(app.files).toEqual(['ONE'])
    expect(app.isDirty()).toBe(false)
    await poll()
    expect(app.isDirty()).toBe(false)
    type('TWO')
    await poll()
    expect(app.isDirty()).toBe(true)
  })

  it('takes what comes between the start and the bytes for unsaved, and has it in the file', async () => {
    const app = await open()
    type('ONE')
    studio.afterNotified = () => type('ONE TWO')
    await app.save()
    expect(app.files).toEqual(['ONE TWO'])
    expect(app.isDirty()).toBe(true)
    await app.save()
    expect(app.isDirty()).toBe(false)
  })

  it('is written when the page editor does not take the start, and stays unsaved', async () => {
    const app = await open()
    type('ONE')
    studio.deaf = true
    await app.save()
    expect(app.files).toEqual(['ONE'])
    expect(app.isDirty()).toBe(true)
    studio.deaf = false
    await app.save()
    expect(app.isDirty()).toBe(false)
  })
})

describe('a page editor that does not tell whether it was changed', () => {
  const answers = {
    'answers too late': () => new Promise<unknown>(() => {}),
    refuses: () => Promise.reject(new Error('no answer')),
  }
  const late = () => act(() => new Promise((r) => setTimeout(r, 1100)))

  it.each(Object.keys(answers) as Array<keyof typeof answers>)(
    'is taken for changed when it %s',
    async (how) => {
      const app = await open()
      type('ONE')
      studio.context = answers[how]
      await app.press('editor-back-btn')
      await late()
      expect(app.calls).toEqual(['back true'])
      app.calls.length = 0
      await app.press('editor-mode-toggle')
      await late()
      expect(app.calls).toEqual(['done true'])
    },
  )

  it('is taken for changed when edit mode ends in another way', async () => {
    const app = await open()
    type('ONE')
    studio.context = answers.refuses
    app.setMode('view')
    await settle()
    expect(app.isDirty()).toBe(true)
  })

  it('is left at once in view mode, and before the document is in it', async () => {
    const app = await open()
    app.setMode('view')
    await settle()
    studio.context = answers.refuses
    await app.press('editor-back-btn')
    expect(app.calls).toEqual(['back false'])
    act(() => root.unmount())
    root = createRoot(host)
    studio.loading = new Promise(() => {})
    const next = await open()
    studio.context = answers['answers too late']
    await next.press('editor-back-btn')
    expect(next.calls).toEqual(['back false'])
  })
})

describe('leaving the editor while the page editor is asked', () => {
  /** Holds back the answer. */
  const hold = () => {
    let go = () => {}
    const answer = new Promise<unknown>((resolve) => {
      go = () => resolve({ passwordProtected: false, isDirty: studio.dirty })
    })
    studio.context = () => answer
    return async () => {
      studio.context = null
      go()
      await settle()
    }
  }

  it('happens once, as it was asked first', async () => {
    const app = await open()
    const answer = hold()
    await app.press('editor-back-btn')
    await app.press('editor-back-btn')
    await app.press('editor-mode-toggle')
    expect(app.calls).toEqual([])
    await answer()
    expect(app.calls).toEqual(['back false'])
    // and again later
    await app.press('editor-back-btn')
    expect(app.calls).toEqual(['back false', 'back false'])
  })

  it.each(['mode', 'document', 'session', 'screen'])(
    'does not happen after another %s',
    async (what) => {
      const app = await open()
      const answer = hold()
      await app.press('editor-mode-toggle')
      if (what === 'mode') app.setMode('view')
      else if (what === 'document') act(() => app.doc.dispose!())
      else if (what === 'screen') act(() => root.render(null))
      else {
        app.saveAsGives('another')
        studio.context = null
        await app.save(true)
      }
      await answer()
      expect(app.calls).toEqual([])
    },
  )
})

describe('leaving the editor right after typing', () => {
  it('saves with Done', async () => {
    const app = await open()
    type('ONE')
    await app.press('editor-mode-toggle')
    expect(app.calls).toEqual(['done true'])
    expect(app.files).toEqual(['ONE'])
  })

  it('does not write with Done what did not change', async () => {
    const app = await open()
    await app.press('editor-mode-toggle')
    expect(app.calls).toEqual(['done false'])
    expect(app.files).toEqual([])
  })

  it('is known to be unsaved on the way back', async () => {
    const app = await open()
    type('ONE')
    await app.press('editor-back-btn')
    expect(app.calls).toEqual(['back true'])
  })

  it('is known to be unsaved when edit mode ends in another way', async () => {
    const app = await open()
    type('ONE')
    app.setMode('view')
    await settle()
    expect(app.isDirty()).toBe(true)
  })

  it.each(['view', 'edit'] as const)(
    'keeps it in the reading view, entered from %s mode',
    async (from) => {
      const app = await open()
      type('ONE')
      if (from === 'view') app.setMode('view')
      await app.toReadingView()
      await settle()
      expect(host.querySelector('.mobile-hwp-frame-host')).toBeNull()
      expect(app.isDirty()).toBe(true)
      await app.save()
      expect(app.files).toEqual(['ONE'])
    },
  )

  it('stays unsaved in the next edit', async () => {
    const app = await open()
    type('ONE')
    await poll()
    await app.press('editor-mode-toggle')
    app.setMode('edit')
    await settle()
    expect(studio.text).toBe('ONE')
    expect(app.isDirty()).toBe(false)
    type('ONE TWO')
    await poll()
    expect(app.isDirty()).toBe(true)
    await app.press('editor-mode-toggle')
    expect(app.files).toEqual(['ONE', 'ONE TWO'])
  })
})

describe('asking the page editor while it is edited', () => {
  it('stops once a change is known, and starts again after a save', async () => {
    const app = await open()
    let asked = 0
    studio.context = async () => {
      asked += 1
      return { passwordProtected: false, isDirty: studio.dirty }
    }
    await poll()
    await poll()
    expect(asked).toBe(2)
    type('ONE')
    await poll()
    expect(app.isDirty()).toBe(true)
    asked = 0
    // nothing more can be learned until the change is saved: the page editor is not asked
    type('ONE TWO')
    for (let i = 0; i < 5; i++) await poll()
    expect(asked).toBe(0)
    expect(app.isDirty()).toBe(true)
    await app.save()
    expect(app.isDirty()).toBe(false)
    expect(app.files).toEqual(['ONE TWO'])
    asked = 0
    await poll()
    expect(asked).toBe(1)
    expect(app.isDirty()).toBe(false)
    type('ONE TWO THREE')
    await poll()
    expect(app.isDirty()).toBe(true)
  })
})

describe('what is no save', () => {
  it('leaves the changes unsaved', async () => {
    const app = await open()
    type('ONE')
    await poll()
    await act(async () => {
      await app.doc.writeRecovery!(app.state())
      await app.doc.share(app.state())
    })
    expect(studio.dirty).toBe(true)
    expect(studio.notified).toEqual([])
    expect(app.isDirty()).toBe(true)
  })
})

describe('HWP documents of other kinds', () => {
  it('a new one is saved to a file and unsaved again after that', async () => {
    const app = await open({ untitled: true, writable: false })
    type('ONE')
    await poll()
    await app.save()
    expect(app.isDirty()).toBe(false)
    type('TWO')
    await poll()
    expect(app.isDirty()).toBe(true)
  })

  it('changes in the reading view go the same way', async () => {
    const app = await open({ flow: true })
    typeInFlow('ONE')
    expect(app.isDirty()).toBe(true)
    await app.save()
    expect(app.isDirty()).toBe(false)
    typeInFlow('TWO')
    expect(app.isDirty()).toBe(true)
    app.whileWriting(() => typeInFlow('THREE'))
    await app.save()
    expect(app.files).toEqual(['ONE', 'TWO'])
    expect(app.isDirty()).toBe(true)
    await app.save()
    expect(app.files.at(-1)).toBe('THREE')
    expect(app.isDirty()).toBe(false)
  })
})

describe('a page editor that is gone', () => {
  it.each(['hwp', 'hwpx'] as const)('is not replaced by older bytes (%s)', async (format) => {
    const app = await open({ format })
    type('TYPED')
    await poll()
    await act(async () => app.doc.writeRecovery!(app.state()))
    expect(app.recovered).toEqual(['TYPED'])
    act(() => root.unmount())
    await act(async () => app.doc.writeRecovery!(app.state()))
    expect(app.recovered).toEqual(['TYPED'])
    await app.save()
    expect(app.saves).toEqual([false])
    expect(app.files).toEqual([])
    expect(app.isDirty()).toBe(true)
  })
})

describe('the bytes for the reading view, made after Done', () => {
  /** [Done] after `text` was typed; its bytes for the reading view are held back. */
  const doneWith = async (app: Awaited<ReturnType<typeof open>>, text: string) => {
    type(text)
    await poll()
    let go = () => {}
    const held = new Promise<void>((resolve) => {
      go = resolve
    })
    studio.afterExport = () => {
      studio.exporting = held
    }
    await app.press('editor-mode-toggle')
    studio.exporting = null
    expect(app.files).toEqual([text])
    studio.loads = 0
    return async () => {
      await act(async () => go())
      await settle()
    }
  }
  /** The frame of the reading view has its document. */
  const readingViewLoaded = async () => {
    act(() => void host.querySelector('iframe')!.dispatchEvent(new Event('load')))
    await settle()
  }

  it.each(['hwp', 'hwpx'] as const)('do not take what is typed by then (%s)', async (format) => {
    const app = await open({ format })
    const arrive = await doneWith(app, 'ONE')
    app.setMode('edit')
    type('TWO')
    await arrive()
    expect(studio.loads).toBe(0)
    expect(studio.text).toBe('TWO')
    await poll()
    await app.press('editor-mode-toggle')
    expect(app.files).toEqual(['ONE', 'TWO'])
    await app.toReadingView()
    expect(flow.text).toBe('TWO')
  })

  it('do not load the page editor anew', async () => {
    const app = await open()
    const arrive = await doneWith(app, 'ONE')
    await arrive()
    expect(studio.loads).toBe(0)
    await app.toReadingView()
    expect(flow.text).toBe('ONE')
    // and nothing older is written from there
    await act(async () => app.doc.writeRecovery!(app.state()))
    expect(app.recovered.at(-1)).toBe('ONE')
    await app.save()
    expect(app.files.at(-1)).toBe('ONE')
  })

  it('are asked for again when nothing was typed after all', async () => {
    const app = await open()
    const arrive = await doneWith(app, 'ONE')
    app.setMode('edit')
    await arrive()
    await app.toReadingView()
    expect(flow.text).toBe('ONE')
  })

  it('do not come over the reading view chosen meanwhile', async () => {
    const app = await open()
    const arrive = await doneWith(app, 'ONE')
    await app.toReadingView()
    expect(flow.text).toBe('ONE')
    const opened = flow.opened
    await readingViewLoaded()
    app.setMode('edit')
    typeInFlow('TWO')
    await arrive()
    expect(flow.opened).toBe(opened)
    await app.save()
    expect(app.files.at(-1)).toBe('TWO')
  })
})

describe('the recovery copy of the reading view', () => {
  it('leaves the view as it is being typed in', async () => {
    const app = await open({ flow: true })
    typeInFlow('ONE')
    const opened = flow.opened
    await act(async () => app.doc.writeRecovery!(app.state()))
    await settle()
    expect(app.recovered).toEqual(['ONE'])
    expect(flow.opened).toBe(opened)
    typeInFlow('TWO')
    await app.save()
    expect(app.files).toEqual(['TWO'])
    expect(flow.opened).toBe(opened)
  })

  it('is what another view starts from', async () => {
    const app = await open({ flow: true })
    typeInFlow('ONE')
    await act(async () => app.doc.writeRecovery!(app.state()))
    await act(async () => byId('view-tool-pageView')?.click())
    app.setMode('view')
    await settle()
    act(() => byId('view-tool-pageView')?.click())
    await settle()
    expect(studio.text).toBe('ONE')
    await app.toReadingView()
    expect(flow.text).toBe('ONE')
  })
})

describe('the reading view beside a page editor', () => {
  it('hands its changes over and is saved', async () => {
    const app = await open({ flow: true })
    // anything that needs the page editor brings it up
    await act(async () => {
      await app.doc.exportPdf!(app.state(), 'print').catch(() => {})
    })
    studio.loads = 0
    typeInFlow('ONE')
    const opened = flow.opened
    await app.save()
    await settle()
    expect(app.saves).toEqual([true])
    expect(app.files).toEqual(['ONE'])
    expect(studio.loads).toBe(1)
    expect(flow.opened).toBe(opened)
  })
})

const hold = () => {
  let go = () => {}
  let fail = () => {}
  const held = new Promise<void>((resolve, reject) => {
    go = resolve
    fail = () => reject(new Error('no bytes'))
  })
  held.catch(() => {})
  const end = (run: () => void) => async () => {
    if (studio.exporting === held) studio.exporting = null
    if (studio.loading === held) studio.loading = null
    if (flow.opening === held) flow.opening = null
    await act(async () => run())
    await settle()
  }
  return { held, go: end(() => go()), fail: end(() => fail()) }
}
const inReadingView = () => byId('hwp-flow-view') !== null
/** Types if the frame lets it. */
const tryTyping = (frame: HTMLIFrameElement, run: () => void): boolean => {
  const at = frame.contentDocument!.body
  const events = ['keydown', 'beforeinput', 'input', 'paste', 'pointerdown'].map(
    (name) => new Event(name, { bubbles: true, cancelable: true }),
  )
  let seen = 0
  const see = () => {
    seen += 1
  }
  for (const event of events) {
    at.addEventListener(event.type, see)
    at.dispatchEvent(event)
    at.removeEventListener(event.type, see)
  }
  // all or nothing
  expect([0, events.length]).toContain(seen)
  expect(events.every((event) => event.defaultPrevented)).toBe(seen === 0)
  if (seen > 0) run()
  return seen > 0
}
const onPage = (text: string) => tryTyping(studio.frame!, () => type(text))
const compose = (name: string, frame = studio.frame!) =>
  act(() => void frame.contentDocument!.body.dispatchEvent(new Event(name, { bubbles: true })))

const flowFrame = () => host.querySelector<HTMLIFrameElement>('.mobile-hwp-flow-frame')!
const inFlow = (text: string) => tryTyping(flowFrame(), () => typeInFlow(text))
const loaded = async () => {
  act(() => void flowFrame().dispatchEvent(new Event('load')))
  await settle()
}
/** The reading view with the page editor beside it. */
const beside = async (format: 'hwp' | 'hwpx' = 'hwpx') => {
  const app = await open({ flow: true, format })
  await act(async () => {
    await app.doc.exportPdf!(app.state(), 'print').catch(() => {})
  })
  return app
}

describe('going to the reading view', () => {
  it.each(['hwp', 'hwpx'] as const)('refuses input until it is there (%s)', async (format) => {
    const app = await open({ format })
    expect(onPage('ONE')).toBe(true)
    // it is known already that there are changes
    await poll()
    const { held, go } = hold()
    studio.exporting = held
    await app.toReadingView()
    expect(onPage('TWO')).toBe(false)
    await go()
    expect(inReadingView()).toBe(true)
    expect(flow.text).toBe('ONE')
    // nor does the page editor that comes back
    await app.toPageView()
    expect(studio.text).toBe('ONE')
    expect(onPage('TWO')).toBe(true)
  })

  it('refuses input also when Edit is pressed meanwhile', async () => {
    const app = await open()
    type('ONE')
    await poll()
    const { held, go } = hold()
    studio.exporting = held
    app.setMode('view')
    await settle()
    await app.toReadingView()
    app.setMode('edit')
    expect(onPage('TWO')).toBe(false)
    await go()
    expect(flow.text).toBe('ONE')
  })

  it('refuses input between the answer that nothing was changed and the view', async () => {
    const app = await open()
    let answer = () => {}
    const asked = new Promise<void>((resolve) => {
      answer = resolve
    })
    studio.context = async () => {
      await asked
      return { isDirty: false }
    }
    await app.toReadingView()
    expect(onPage('ONE')).toBe(false)
    await act(async () => answer())
    studio.context = null
    await settle()
    expect(inReadingView()).toBe(true)
    expect(app.isDirty()).toBe(false)
  })

  it('takes along what is being composed', async () => {
    const app = await open()
    compose('compositionstart')
    await app.toReadingView()
    expect(inReadingView()).toBe(false)
    type('ONE')
    compose('compositionend')
    await settle()
    expect(inReadingView()).toBe(true)
    expect(flow.text).toBe('ONE')
  })

  it('stays with the page when a composition does not end', async () => {
    const app = await open()
    compose('compositionstart')
    await app.toReadingView()
    await act(() => new Promise((r) => setTimeout(r, 1100)))
    await settle()
    expect(inReadingView()).toBe(false)
    expect(onPage('ONE')).toBe(true)
  })

  it('stays with the page that was changed all the same', async () => {
    const app = await open({ untitled: true, writable: false })
    const { held, go } = hold()
    studio.exporting = held
    await app.toReadingView()
    act(() => {
      studio.frame!.contentWindow!.dispatchEvent(
        new CustomEvent('ieum:dirty-changed', { detail: true }),
      )
    })
    await go()
    expect(inReadingView()).toBe(false)
    expect(app.isDirty()).toBe(true)
    expect(onPage('TWO')).toBe(true)
  })

  it('keeps the page layout while an AI run is using it', async () => {
    const app = await open()
    ai.changed = false
    const run = await app.startAi()
    studio.invoked = []
    await app.toReadingView()
    expect(inReadingView()).toBe(false)
    await ai.call!('readText')
    expect(studio.invoked).toEqual(['readText'])
    await act(async () => run.finish!())
    await app.toReadingView()
    expect(inReadingView()).toBe(true)
  })

  it('shows nothing of a page editor whose frame loads anew meanwhile', async () => {
    const app = await open()
    type('ONE')
    await poll()
    const { held, go } = hold()
    studio.exporting = held
    await app.toReadingView()
    const frame = studio.frame!
    const spare = document.createElement('iframe')
    document.body.appendChild(spare)
    Object.defineProperty(frame, 'contentDocument', {
      value: spare.contentDocument,
      configurable: true,
    })
    Object.defineProperty(frame, 'contentWindow', {
      value: spare.contentWindow,
      configurable: true,
    })
    act(() => void frame.dispatchEvent(new Event('load')))
    expect(app.doc.lost!()).toBe(true)
    await go()
    expect(inReadingView()).toBe(false)
    await app.save()
    expect(app.saves).toEqual([false])
    expect(app.files).toEqual([])
    spare.remove()
  })

  it('lets go when the document is closed', async () => {
    const app = await open()
    type('ONE')
    await poll()
    const { held, go } = hold()
    studio.exporting = held
    await app.toReadingView()
    expect(onPage('TWO')).toBe(false)
    app.doc.dispose!()
    expect(onPage('TWO')).toBe(true)
    await go()
    expect(inReadingView()).toBe(false)
  })

  it('stays with the page when there are no bytes', async () => {
    const app = await open()
    type('ONE')
    await poll()
    const { held, fail } = hold()
    studio.exporting = held
    await app.toReadingView()
    expect(onPage('TWO')).toBe(false)
    await fail()
    expect(inReadingView()).toBe(false)
    expect(app.isDirty()).toBe(true)
    expect(onPage('TWO')).toBe(true)
    await app.save()
    expect(app.files).toEqual(['TWO'])
  })

  it('is given up when the page is asked for again', async () => {
    const app = await open()
    type('ONE')
    await poll()
    const { held, go } = hold()
    studio.exporting = held
    await app.toReadingView()
    expect(onPage('TWO')).toBe(false)
    await app.toPageView()
    // at once, not when the bytes arrive
    expect(onPage('TWO')).toBe(true)
    await go()
    expect(inReadingView()).toBe(false)
    expect(studio.text).toBe('TWO')
  })

  it('leaves the view alone that is there already', async () => {
    const app = await open({ flow: true })
    await act(async () => {
      await app.doc.exportPdf!(app.state(), 'print').catch(() => {})
    })
    typeInFlow('ONE')
    await app.toReadingView()
    await app.save()
    expect(app.files).toEqual(['ONE'])
  })

  describe('and back to the page', () => {
    it('refuses input until it is there', async () => {
      const app = await beside()
      expect(inFlow('ONE')).toBe(true)
      const { held, go } = hold()
      studio.loading = held
      await app.toPageView()
      expect(inFlow('TWO')).toBe(false)
      await go()
      expect(inReadingView()).toBe(false)
      expect(studio.text).toBe('ONE')
    })

    it('takes along what is being composed', async () => {
      const app = await open({ flow: true })
      const frame = host.querySelector<HTMLIFrameElement>('.mobile-hwp-flow-frame')!
      compose('compositionstart', frame)
      await app.toPageView()
      expect(inReadingView()).toBe(true)
      typeInFlow('ONE')
      compose('compositionend', frame)
      await settle()
      expect(inReadingView()).toBe(false)
      expect(studio.text).toBe('ONE')
    })

    it('is given up when the reading view is asked for again', async () => {
      const app = await beside()
      inFlow('ONE')
      const { held, go } = hold()
      studio.loading = held
      await app.toPageView()
      await app.toReadingView()
      expect(inFlow('TWO')).toBe(true)
      await go()
      expect(inReadingView()).toBe(true)
      await app.save()
      expect(app.files.at(-1)).toBe('TWO')
    })

    it('keeps the changes when the page editor does not take them', async () => {
      const app = await beside()
      inFlow('ONE')
      const { held, fail } = hold()
      studio.loading = held
      await app.toPageView()
      expect(inFlow('TWO')).toBe(false)
      await fail()
      expect(inReadingView()).toBe(true)
      await app.save()
      expect(app.files.at(-1)).toBe('ONE')
      expect(inFlow('TWO')).toBe(true)
    })

    describe('while its changes are being handed over', () => {
      /** The recovery copy has them handed over; the page editor still loads them. */
      const handingOver = async () => {
        const app = await beside()
        inFlow('ONE')
        const { held, go, fail } = hold()
        studio.loading = held
        studio.loads = 0
        studio.invoked = []
        let recovered: Promise<void> = Promise.resolve()
        act(() => {
          recovered = app.doc.writeRecovery!(app.state())
        })
        await settle()
        expect(studio.loads).toBe(1)
        return {
          app,
          /** The load ends; the recovery copy may still wait for another. */
          loaded: go,
          go: async () => {
            await go()
            await act(async () => recovered)
          },
          fail: async () => {
            await fail()
            await act(async () => recovered)
          },
        }
      }

      it('waits for them', async () => {
        const { app, go } = await handingOver()
        await app.toPageView()
        expect(inReadingView()).toBe(true)
        expect(inFlow('LATE')).toBe(false)
        await go()
        await settle()
        expect(inReadingView()).toBe(false)
        expect(onPage('TWO')).toBe(true)
        await settle()
        expect(studio.text).toBe('TWO')
        expect(studio.loads).toBe(1)
      })

      it('takes what was typed since along', async () => {
        const { app, go } = await handingOver()
        inFlow('TWO')
        await app.toPageView()
        await go()
        await settle()
        expect(inReadingView()).toBe(false)
        expect(studio.text).toBe('TWO')
      })

      it('waits also for those that another call hands over next', async () => {
        const { app, loaded } = await handingOver()
        inFlow('TWO')
        act(() => void app.doc.writeRecovery!(app.state()))
        await settle()
        await app.toPageView()
        const next = hold()
        // the first one ends, the second one is held
        studio.loading = next.held
        await loaded()
        expect(inReadingView()).toBe(true)
        await next.go()
        await settle()
        expect(inReadingView()).toBe(false)
        expect(onPage('THREE')).toBe(true)
        await settle()
        expect(studio.text).toBe('THREE')
      })

      it('is saved and read by the AI only after that', async () => {
        const { app, go } = await handingOver()
        let saved: Promise<boolean> | null = null
        act(() => {
          saved = app.doc.save!(app.state(), false)
        })
        await settle()
        expect(app.files).toEqual([])
        expect(studio.invoked).toEqual([])
        await go()
        await act(async () => void (await saved))
        const run = await app.startAi()
        await ai.call!('readText')
        expect(app.files).toEqual(['ONE'])
        expect(studio.invoked).toEqual(['readText'])
        expect(studio.loads).toBe(1)
        await act(async () => run.finish!())
      })

      it('keeps them when they are not taken', async () => {
        const { app, fail } = await handingOver()
        await app.toPageView()
        await fail()
        await settle()
        // asked again by the switch: this time they are taken
        expect(studio.loads).toBe(2)
        expect(inReadingView()).toBe(false)
        expect(studio.text).toBe('ONE')
        await app.save()
        expect(app.files).toEqual(['ONE'])
      })
    })

    it('keeps reading-view input closed until the AI result is published', async () => {
      const app = await beside()
      inFlow('ONE')
      const run = await app.startAi()
      expect(studio.text).toBe('ONE')
      expect(inFlow('RACE')).toBe(false)
      const refresh = hold()
      studio.exporting = refresh.held
      studio.text = 'ONE AI'
      act(() => void run.finish!())
      await settle()
      expect(inFlow('RACE')).toBe(false)
      await refresh.go()
      expect(inFlow('RACE')).toBe(false)
      await loaded()
      expect(flow.text).toBe('ONE AI')
      expect(inFlow('ONE AI USER')).toBe(true)
      await app.save()
      expect(app.files).toEqual(['ONE AI USER'])
    })

    it('keeps input closed while a stopped run still has a tool writing', async () => {
      const app = await beside()
      const run = await app.startAi()
      const tool = hold()
      studio.onInvoke = async (method) => {
        if (method !== 'replaceText') return
        await tool.held
        studio.text = 'AI EDIT'
      }
      const writing = ai.call!('replaceText')
      await settle()
      let finishing: void | Promise<void> = undefined
      act(() => {
        finishing = run.finish!()
      })
      await settle()
      expect(inFlow('RACE')).toBe(false)
      await expect(ai.call!('replaceText')).rejects.toThrow()
      await tool.go()
      await writing
      await act(async () => finishing)
      await loaded()
      expect(flow.text).toBe('AI EDIT')
      expect(inFlow('AI EDIT USER')).toBe(true)
    })
  })
})

describe('a change to the whole document', () => {
  const openPageNumberSheet = async () => {
    act(() => byId('insert-panel-btn')!.click())
    await settle()
    act(() => byId('editor-insert-pageNumber')!.click())
    await settle()
  }

  /** [+] > page numbers > apply */
  const applyPageNumbers = async () => {
    await openPageNumberSheet()
    const { held, go, fail } = hold()
    flow.opening = held
    studio.loads = 0
    act(() => byId('hwp-page-number-apply')!.click())
    await settle()
    return { go, fail }
  }

  it.each(['hwp', 'hwpx'] as const)(
    'refuses input on the page until it is in (%s)',
    async (format) => {
      const app = await open({ format })
      onPage('ONE')
      await poll()
      const { go } = await applyPageNumbers()
      expect(onPage('LOST')).toBe(false)
      const loading = hold()
      studio.loading = loading.held
      await go()
      expect(onPage('LOST')).toBe(false)
      await loading.go()
      expect(studio.text).toBe('ONE #')
      expect(onPage('ONE # TWO')).toBe(true)
      await settle()
      // loaded once, not again over what is typed since
      expect(studio.loads).toBe(1)
      await app.save()
      expect(app.files).toEqual(['ONE # TWO'])
    },
  )

  it.each(['alone', 'beside the page editor'])(
    'refuses input in the reading view (%s)',
    async (how) => {
      const app = how === 'alone' ? await open({ flow: true }) : await beside()
      inFlow('ONE')
      const { go } = await applyPageNumbers()
      expect(inFlow('LOST')).toBe(false)
      await go()
      await loaded()
      expect(flow.text).toBe('ONE #')
      expect(inFlow('ONE # TWO')).toBe(true)
      await app.save()
      expect(app.files).toEqual(['ONE # TWO'])
    },
  )

  it('does not come over what the reading view gets before it is built anew', async () => {
    await open({ flow: true })
    const { go } = await applyPageNumbers()
    const old = flowFrame()
    const built = hold()
    await go()
    flow.opening = built.held
    expect(old.isConnected && tryTyping(old, () => {})).toBe(false)
    await built.go()
  })

  it('lets go when it cannot be made', async () => {
    const app = await open()
    onPage('ONE')
    await poll()
    const { fail } = await applyPageNumbers()
    expect(onPage('LOST')).toBe(false)
    await fail()
    expect(studio.loads).toBe(0)
    expect(onPage('TWO')).toBe(true)
    await app.save()
    expect(app.files).toEqual(['TWO'])
  })

  it('lets go in the reading view when it cannot be made', async () => {
    const app = await open({ flow: true })
    inFlow('ONE')
    const { fail } = await applyPageNumbers()
    expect(inFlow('LOST')).toBe(false)
    await fail()
    expect(inFlow('TWO')).toBe(true)
    await app.save()
    expect(app.files).toEqual(['TWO'])
  })

  it('starts the page editor anew when it does not take it', async () => {
    const app = await open()
    onPage('ONE')
    await poll()
    const { go } = await applyPageNumbers()
    const loading = hold()
    studio.loading = loading.held
    await go()
    const before = studio.frame
    await loading.fail()
    await settle()
    expect(studio.frame).not.toBe(before)
    expect(studio.text).toBe('ONE')
    expect(onPage('TWO')).toBe(true)
    await poll()
    await app.save()
    expect(app.files).toEqual(['TWO'])
  })

  it('is given up when a composition does not end', async () => {
    await open()
    compose('compositionstart')
    const { go } = await applyPageNumbers()
    await act(() => new Promise((r) => setTimeout(r, 1100)))
    await go()
    expect(studio.loads).toBe(0)
    expect(onPage('ONE')).toBe(true)
  })

  it('lets go when the document is closed', async () => {
    const app = await open()
    const { go } = await applyPageNumbers()
    expect(onPage('LOST')).toBe(false)
    app.doc.dispose!()
    expect(onPage('TWO')).toBe(true)
    await go()
    expect(studio.loads).toBe(0)
  })

  it('is waited for by a switch of the view', async () => {
    const app = await open()
    onPage('ONE')
    await poll()
    const { go } = await applyPageNumbers()
    await app.toReadingView()
    expect(inReadingView()).toBe(false)
    await go()
    await settle()
    expect(inReadingView()).toBe(true)
    expect(flow.text).toBe('ONE #')
  })

  it('refuses a page-number command from an open sheet during AI publication', async () => {
    const app = await beside()
    await openPageNumberSheet()
    const run = await app.startAi()
    expect(byId('insert-panel-btn')).toBeNull()
    const publication = hold()
    studio.exporting = publication.held
    studio.text = 'AI'
    act(() => void run.finish!())
    await settle()
    const { loads } = studio
    await app.press('hwp-page-number-apply')
    expect(studio.loads).toBe(loads)
    expect(inFlow('LOST')).toBe(false)
    await publication.go()
    await loaded()
    expect(flow.text).toBe('AI')
    expect(byId('insert-panel-btn')).not.toBeNull()
    const { go } = await applyPageNumbers()
    await go()
    await loaded()
    expect(flow.text).toBe('AI #')
  })

  it('refuses stale replaceText and waits for page numbers before exposing a new AI run', async () => {
    const app = await beside()
    ai.changed = false
    const previousRun = await app.startAi()
    const staleCall = ai.call!
    await act(async () => previousRun.finish!())
    const pageNumbers = await applyPageNumbers()
    const load = hold()
    studio.loading = load.held
    studio.invoked = []
    let starting: ReturnType<typeof app.createAiRun> | undefined
    const ready = vi.fn()
    act(() => {
      starting = app.createAiRun()
      void starting.then(ready)
    })
    await settle()
    expect(ready).not.toHaveBeenCalled()
    await expect(staleCall('replaceText')).rejects.toThrow()
    expect(studio.invoked).toEqual([])
    await pageNumbers.go()
    expect(ready).not.toHaveBeenCalled()
    expect(studio.loads).toBe(1)
    const rejected = vi.fn()
    const staleWhileLoading = staleCall('replaceText')
    void staleWhileLoading.catch(rejected)
    await settle()
    const rejectedBeforeLoad = rejected.mock.calls.length
    expect(studio.invoked).toEqual([])
    await load.go()
    await expect(staleWhileLoading).rejects.toThrow()
    expect(rejectedBeforeLoad).toBe(1)
    const run = await act(async () => starting!)
    expect(ready).toHaveBeenCalledOnce()
    expect(studio.text).toBe('DISK #')
    await expect(ai.call!('replaceText')).resolves.toBeNull()
    expect(studio.invoked).toEqual(['replaceText'])
    await act(async () => run.finish!())
  })

  it('keeps input closed when the reading view is ready again meanwhile', async () => {
    const app = await beside()
    const run = await app.startAi()
    await act(async () => run.finish!())
    await settle()
    // built anew, its frame not yet loaded
    const { go } = await applyPageNumbers()
    await loaded()
    expect(inFlow('LOST')).toBe(false)
    await go()
    await loaded()
    expect(flow.text).toBe('DISK #')
    expect(inFlow('TWO')).toBe(true)
  })
})

describe('the reading view built anew from the page editor', () => {
  it('drops an older refresh that was waiting for composition when AI took over', async () => {
    const app = await beside()
    ai.changed = false
    const fontRefresh = hold()
    studio.exporting = fontRefresh.held
    let replaced = Promise.resolve()
    act(() => {
      replaced = check.replaceFont!('a', 'b')
    })
    await settle()
    expect(studio.text).toBe('DISK font')
    await fontRefresh.fail()
    await act(async () => replaced)
    expect(app.isDirty()).toBe(true)
    const { opened } = flow
    const frame = flowFrame()
    compose('compositionstart', frame)
    const exported = vi.fn()
    studio.afterExport = exported
    await app.setMode('view')
    await settle()
    expect(exported).toHaveBeenCalledOnce()
    expect(flow.opened).toBe(opened)
    let starting: ReturnType<typeof app.createAiRun> | undefined
    act(() => {
      starting = app.createAiRun()
    })
    compose('compositionend', frame)
    const run = await act(async () => starting!)
    await settle()
    expect(flow.opened).toBe(opened)
    await act(async () => run.finish!())
    await loaded()
    expect(flow.text).toBe('DISK font')
  })

  it('waits for what is being composed', async () => {
    const app = await beside()
    compose('compositionstart', flowFrame())
    ai.changed = false
    const starting = app.startAi()
    typeInFlow('ONE')
    compose('compositionend', flowFrame())
    const run = await starting
    expect(studio.text).toBe('ONE')
    await act(async () => run.finish!())
    await app.save()
    expect(app.files).toEqual(['ONE'])
  })

  it('refuses input while a font is replaced, and has both', async () => {
    const app = await beside()
    inFlow('ONE')
    const { held, go } = hold()
    studio.exporting = held
    let replaced: Promise<void> = Promise.resolve()
    act(() => {
      replaced = check.replaceFont!('a', 'b')
    })
    await settle()
    expect(inFlow('LOST')).toBe(false)
    await go()
    await act(async () => replaced)
    await settle()
    act(() => void flowFrame().dispatchEvent(new Event('load')))
    expect(flow.text).toBe('ONE font')
    expect(inFlow('ONE font TWO')).toBe(true)
    await app.save()
    expect(app.files).toEqual(['ONE font TWO'])
  })

  it('lets go when the font cannot be replaced', async () => {
    const app = await beside()
    inFlow('ONE')
    const { held, fail } = hold()
    studio.loading = held
    let replaced: Promise<unknown> = Promise.resolve()
    act(() => {
      replaced = check.replaceFont!('a', 'b').catch(() => {})
    })
    await settle()
    expect(inFlow('LOST')).toBe(false)
    await fail()
    await act(async () => void (await replaced))
    expect(inFlow('TWO')).toBe(true)
    await app.save()
    expect(app.files).toEqual(['TWO'])
  })
})

describe('the reading view whose hidden page editor is lost', () => {
  /** The frame of the page editor loads anew, empty; the app may be told so only later. */
  const lose = (event = true) => {
    const frame = studio.frame!
    const spare = document.createElement('iframe')
    document.body.appendChild(spare)
    for (const key of ['contentDocument', 'contentWindow'] as const) {
      Object.defineProperty(frame, key, { value: spare[key], configurable: true })
    }
    spare.remove()
    studio.text = 'EMPTY'
    if (event) act(() => void frame.dispatchEvent(new Event('load')))
  }
  const hasPageEditor = () => host.querySelector('.mobile-hwp-frame-host') !== null

  it.each(['hwp', 'hwpx'] as const)('keeps what was typed (%s)', async (format) => {
    const app = await beside(format)
    inFlow('ONE')
    const { opened } = flow
    lose()
    await settle()
    expect(app.doc.lost!()).toBe(false)
    expect(inReadingView()).toBe(true)
    expect(flow.opened).toBe(opened)
    expect(hasPageEditor()).toBe(false)
    await act(async () => app.doc.writeRecovery!(app.state()))
    expect(app.recovered.at(-1)).toBe('ONE')
    expect(inFlow('TWO')).toBe(true)
    await app.save()
    expect(app.saves).toEqual([true])
    expect(app.files).toEqual(['TWO'])
  })

  it('starts the page editor anew with it when that is needed', async () => {
    const app = await beside()
    inFlow('ONE')
    lose()
    await settle()
    await act(async () => {
      await app.doc.exportPdf!(app.state(), 'print').catch(() => {})
    })
    expect(hasPageEditor()).toBe(true)
    expect(studio.text).toBe('ONE')
    inFlow('TWO')
    await app.toPageView()
    expect(inReadingView()).toBe(false)
    expect(studio.text).toBe('TWO')
  })

  it.each(['hwp', 'hwpx'] as const)('is noticed by a save, which goes on (%s)', async (format) => {
    const app = await beside(format)
    inFlow('ONE')
    lose(false)
    await app.save()
    await settle()
    expect(app.doc.lost!()).toBe(false)
    expect(app.saves).toEqual([true])
    expect(app.files).toEqual(['ONE'])
    expect(app.isDirty()).toBe(false)
  })

  it('is noticed by a recovery copy; the next one has it all', async () => {
    const app = await beside()
    inFlow('ONE')
    lose(false)
    await act(async () => app.doc.writeRecovery!(app.state()))
    expect(app.recovered).not.toContain('EMPTY')
    expect(app.doc.lost!()).toBe(false)
    await act(async () => app.doc.writeRecovery!(app.state()))
    expect(app.recovered.at(-1)).toBe('ONE')
  })

  it('keeps what was being handed over', async () => {
    const app = await beside()
    inFlow('ONE')
    const { held, go } = hold()
    studio.loading = held
    act(() => void app.doc.writeRecovery!(app.state()))
    await settle()
    lose()
    await go()
    expect(app.doc.lost!()).toBe(false)
    await act(async () => app.doc.writeRecovery!(app.state()))
    expect(app.recovered.at(-1)).toBe('ONE')
    await app.save()
    expect(app.files).toEqual(['ONE'])
  })

  it('keeps the view when it was on the way to the page', async () => {
    const app = await beside()
    inFlow('ONE')
    const { held, go } = hold()
    studio.loading = held
    await app.toPageView()
    lose()
    await go()
    expect(app.doc.lost!()).toBe(false)
    expect(inReadingView()).toBe(true)
    expect(inFlow('TWO')).toBe(true)
    await app.save()
    expect(app.files).toEqual(['TWO'])
  })

  it('is not changed by the AI only reading in it', async () => {
    const app = await beside()
    await app.startAi()
    await ai.call!('readText')
    lose()
    await settle()
    expect(app.doc.lost!()).toBe(false)
  })

  it.each(['after a change', 'in the middle of a run'])(
    'keeps what was typed when the AI had changed the page editor (%s)',
    async (how) => {
      const app = await beside()
      const run = await app.startAi()
      const { held } = hold()
      await ai.call!('replaceText')
      studio.exporting = held
      if (how === 'after a change') act(() => void run.finish!())
      // Inject a divergent edit to exercise recovery independently of the input gate.
      typeInFlow('TYPED')
      lose()
      await settle()
      expect(app.recovered).toEqual(['TYPED'])
      expect(app.doc.lost!()).toBe(true)
      expect(inReadingView()).toBe(false)
      expect(byId('hwp-lost-reopen')).not.toBeNull()
      await app.save()
      expect(app.saves).toEqual([false])
      expect(app.files).toEqual([])
    },
  )

  it('keeps what was being handed over when the AI had changed it', async () => {
    const app = await beside()
    const run = await app.startAi()
    const refresh = hold()
    studio.exporting = refresh.held
    act(() => void run.finish!())
    typeInFlow('TYPED')
    const { held, go } = hold()
    studio.loading = held
    act(() => void app.doc.writeRecovery!(app.state()))
    await settle()
    lose()
    await go()
    await act(async () => app.doc.settled!())
    expect(app.doc.lost!()).toBe(true)
    expect(app.recovered.at(-1)).toBe('TYPED')
  })

  it('keeps all of it once the page editor had taken what was typed', async () => {
    const app = await beside()
    const run = await app.startAi()
    await act(async () => run.finish!())
    await loaded()
    expect(inFlow('TYPED')).toBe(true)
    await act(async () => app.doc.writeRecovery!(app.state()))
    expect(studio.text).toBe('TYPED')
    lose()
    await settle()
    expect(app.doc.lost!()).toBe(false)
    await app.save()
    expect(app.files).toEqual(['TYPED'])
  })

  it('writes no older copy when the AI had changed it and nothing was typed', async () => {
    const app = await beside()
    const run = await app.startAi()
    const { held } = hold()
    studio.exporting = held
    act(() => void run.finish!())
    lose()
    await settle()
    expect(app.doc.lost!()).toBe(true)
    expect(app.recovered).toEqual([])
  })

  it('retains the reading-view bytes after recovery fails and retries the same bytes', async () => {
    const app = await beside()
    const run = await app.startAi()
    await ai.call!('replaceText')
    typeInFlow('TYPED')
    app.failRecovery()
    lose()
    await act(async () => app.doc.settled!())
    expect(app.doc.lost!()).toBe(true)
    expect(app.recovered).toEqual([])
    expect(byId('hwp-lost-reopen')).toBeNull()
    await app.press('hwp-lost-share-recovery')
    expect(app.sharedRecovery).toEqual(['TYPED'])
    expect(app.files).toEqual([])
    expect(app.doc.hasVolatileRecovery!()).toBe(true)
    await app.press('hwp-lost-retry-recovery')
    expect(app.recovered).toEqual(['TYPED'])
    expect(app.doc.hasVolatileRecovery!()).toBe(false)
    expect(byId('hwp-lost-reopen')).not.toBeNull()
    await act(async () => run.finish!())
  })

  it('has nothing to keep when the AI changed nothing in the end', async () => {
    const app = await beside()
    const run = await app.startAi()
    ai.changed = false
    await ai.call!('replaceText')
    await act(async () => run.finish!())
    await loaded()
    inFlow('ONE')
    lose()
    await settle()
    expect(app.doc.lost!()).toBe(false)
  })
})
