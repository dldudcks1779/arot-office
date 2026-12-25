import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FolderEntry, IncomingBatch } from '@genoffice/mobile-bridge/home'
import type { MobileClient } from '@genoffice/mobile-bridge/transport'
import { FoldersTab } from '../src/renderer/home/FoldersTab'
import type { HomeHost } from '../src/renderer/home/homeHost'
import { resetHomeRuntimeForTest } from '../src/renderer/home/homeRuntime'
import { ReceiveScreen } from '../src/renderer/home/layer/ReceiveScreen'
import { resetHomePrefsForTest } from '../src/renderer/home/prefsStore'
import { MobileLocaleProvider } from '../src/renderer/i18n'
import { BackStackProvider } from '../src/renderer/shell/backStack'
import {
  beginAnew,
  byId,
  command,
  openApp,
  phone,
  press,
  putAway,
  recorded,
  settle,
  text,
  until,
} from './helpers/voiceApp'
import { SAID } from './helpers/voicePhone'

// [Share] on a voice note outside of the note: everybody's voices are in the file, so it is said first.
vi.mock('../src/renderer/editors/voice/released', () => ({ hasVoiceNotes: true }))

const ASKS = 'home-act-share-voice'

describe('sharing a voice note from the recent files', () => {
  beforeEach(beginAnew)
  afterEach(putAway)
  const shared = () => command('mobile_home_share_files').map(({ args }) => args.refs)
  const said = () => byId(ASKS)!.textContent!

  async function twoNotes(): Promise<void> {
    await openApp()
    await recorded()
    await press('voice-settle-save')
    await until(() => phone.hearing)
    await act(async () => phone.hear(SAID))
    await until(() => command('mobile_voice_note_write').length === 2)
    await settle(200)
    phone.documents.set('second', { ...phone.documents.get('saved')!, name: '면담.voicenote' })
    await openApp()
    await until(() => byId('home-file-row-more-recent:second'))
  }
  const shareRow = async () => {
    await press('home-file-row-more-recent:saved')
    await press('home-act-menu-share')
    await until(() => byId(ASKS))
  }

  it('says what goes with it, and sends it whole only when the person says so', async () => {
    await twoNotes()
    await shareRow()
    expect(said()).toContain('모든 사람의 목소리와 적어 둔 메모')
    await press(`${ASKS}-cancel`)
    expect([byId(ASKS), shared()]).toEqual([null, []])
    await shareRow()
    await press(`${ASKS}-other`)
    await until(() => shared().length === 1)
    expect(shared()).toEqual([[{ kind: 'recent', id: 'saved' }]])
    expect(byId(ASKS)).toBeNull()
  })

  it('opens the note, where [Share] sends only the text', async () => {
    await twoNotes()
    await shareRow()
    await press(`${ASKS}-ok`)
    await until(() => text().includes('시작합시다.'))
    expect(shared()).toEqual([])
    await press('editor-share-btn')
    await until(() => byId('voice-export'))
  })

  it('asks once for several files', async () => {
    await twoNotes()
    await press('home-file-row-more-recent:saved')
    await press('home-act-menu-select')
    await press(document.querySelectorAll('[data-testid="home-recent-list"] li button')[1])
    await press('home-act-bar-share')
    await until(() => byId(ASKS))
    expect(said()).toContain('노트를 하나씩 열고')
    expect(byId(`${ASKS}-other`)).toBeNull()
    expect(shared()).toEqual([])
    await press(`${ASKS}-ok`)
    await until(() => shared().length === 1)
    expect(shared()[0]).toHaveLength(2)
  })
})

describe('sharing a voice note from the other lists', () => {
  let root: Root
  let container: HTMLElement
  let invoke: ReturnType<typeof vi.fn>
  let host: HomeHost
  const shared = () => invoke.mock.calls.filter(([name]) => name === 'mobile_home_share_files')
  const opened = { sessionId: 's1', format: 'voicenote', name: '회의.voicenote' }

  const files: FolderEntry[] = [
    { id: 'v', name: '회의.voicenote', isDir: false, isPicture: false, format: 'voicenote' },
    { id: 'm', name: '안내.md', isDir: false, isPicture: false, format: 'md' },
  ]
  const batch = {
    id: 'b1',
    entries: files.map(({ id, name, format }) => ({ id, name, format, isPicture: false })),
  } as unknown as IncomingBatch

  beforeEach(() => {
    resetHomePrefsForTest()
    resetHomeRuntimeForTest()
    invoke = vi.fn(async (name: string) => {
      if (name === 'mobile_home_list_folders') {
        return [{ id: 'f1', name: '자료', status: 'ok', addedAt: 1 }]
      }
      if (name === 'mobile_home_list_folder') return files
      return /open/.test(name) ? opened : { ok: true }
    })
    host = {
      client: { transport: { invoke, listen: vi.fn() } } as unknown as MobileClient,
      openSession: vi.fn(async () => {}),
      createNew: vi.fn(async () => {}),
      showToast: vi.fn(),
      refreshHome: vi.fn(async () => {}),
      openSettings: vi.fn(),
    }
    container = document.body.appendChild(document.createElement('div'))
    root = createRoot(container)
  })
  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })
  const show = async (screen: ReactNode) => {
    await act(async () =>
      root.render(
        <MobileLocaleProvider lang="ko">
          <BackStackProvider>{screen}</BackStackProvider>
        </MobileLocaleProvider>,
      ),
    )
    await settle(20)
  }
  const share = async (row: string) => {
    await press(`home-file-row-more-${row}`)
    await press('home-act-menu-share')
    await settle(20)
  }

  for (const [list, prefix, draw] of [
    [
      'a folder',
      'folder:f1',
      async () => {
        await show(<FoldersTab host={host} />)
        await press('home-folders-open-f1')
        await settle(20)
      },
    ],
    [
      'the files another app sent',
      'incoming:b1',
      () => show(<ReceiveScreen batch={batch} host={host} onClose={() => {}} />),
    ],
  ] as const) {
    it(`asks in ${list}, and not about other files`, async () => {
      await draw()
      await share(`${prefix}:m`)
      expect([byId(ASKS), shared().length]).toEqual([null, 1])
      await share(`${prefix}:v`)
      expect([byId(ASKS) !== null, shared().length]).toEqual([true, 1])
      await press(`${ASKS}-ok`)
      await settle(20)
      expect(host.openSession).toHaveBeenCalledWith(opened)
      expect(shared()).toHaveLength(1)

      // One among others is enough.
      await press(`home-file-row-more-${prefix}:m`)
      await press('home-act-menu-select')
      const rows = [...document.querySelectorAll('.mobile-doc-list li')]
      await press(rows.find((row) => row.textContent!.includes('회의'))!.querySelector('button'))
      await press('home-act-bar-share')
      await settle(20)
      expect([byId(ASKS) !== null, shared().length]).toEqual([true, 1])
      await press(`${ASKS}-ok`)
      await settle(20)
      expect(shared()).toHaveLength(2)
    })
  }
})
