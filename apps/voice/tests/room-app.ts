/** An app that records, for real-recorder.test.ts: it is ended the hard way. */
import type { FolderNote } from '@genoffice/voice-note'
import { writeFileSync } from 'node:fs'
import { RecordingDesk } from '../src/main/recording-desk'
import { VoiceTool } from '../src/main/voice-tool'
import { WorkFolders } from '../src/main/work-folders'

const { home, program, tool, said, note } = JSON.parse(process.env.ROOM ?? '{}') as {
  home: string
  program: string
  tool: string
  said: string
  note: FolderNote
}
const desk = new RecordingDesk({
  folders: new WorkFolders(home),
  tool: new VoiceTool(tool),
  recorder: () =>
    Promise.resolve({
      home,
      program,
      // Nobody brings it back: the test does, when it is ready.
      relaunch: [],
      mayUseMicrophone: () => Promise.resolve(true),
    }),
})
const { session } = await desk.start(note, 'test-1')
desk.on('status', () => {
  if (desk.live!.status.durationMs < 1_500 || desk.live!.items.length > 0) return
  desk.addItem({ kind: 'memo', text: 'said before the crash' })
  writeFileSync(said, session)
})
setInterval(() => {}, 1_000)
