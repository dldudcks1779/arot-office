/**
 * The AI of a note. It gets the text and never the sound, and it works with the tools
 * of the desktop: read, correct words, name speakers, make a document.
 */
import type { AgentSkill } from '@genoffice/agent-core'
import type { AiChangeLine } from '@genoffice/ui'
import { changedWords } from '../../../../../../voice/src/renderer/ai/changed-words'
import {
  createNoteSkill,
  type DocumentByAi,
  type StepText,
} from '../../../../../../voice/src/renderer/ai/note-skill'
import { AiRun, type NoteAiHost } from '../../../../../../voice/src/renderer/ai/run'
import { textOfTurn } from '../../../../../../voice/src/renderer/editor/TurnText'
import { noteLabels } from '../../../../../../voice/src/shared/labels'
import { translateMobile, type MobileStringKey } from '../../../i18n'
import type { EditorAiContext, EditorAiRun, EditorAiStart } from '../../editorKind'
import type { NoteView, VoiceDocument } from '../document'
import { documentBytes, fileNameOf, noteBytes } from '../export/make'
import { peopleOf } from '../speakers/people'

const STEPS: Record<StepText, MobileStringKey> = {
  aiToolRead: 'voiceAiRead',
  aiToolCorrected: 'voiceAiCorrected',
  aiToolNamed: 'voiceAiNamed',
  aiToolNotChanged: 'voiceAiNotChanged',
  aiToolDocument: 'voiceAiDocument',
  aiToolDocumentMade: 'voiceAiDocumentMade',
}

const viewOf = (doc: VoiceDocument): NoteView | null =>
  doc.screen.screen === 'note' ? doc.screen.view : null

/** What the panel shows before the first message. */
export const voiceAiStart = (doc: VoiceDocument): EditorAiStart => ({
  requests: [
    ['minutes', 'voiceAiMinutes', 'voiceAiMinutesPrompt'],
    ['tasks', 'voiceAiTasks', 'voiceAiTasksPrompt'],
    ['words', 'voiceAiWords', 'voiceAiWordsPrompt'],
  ],
  lines: () => {
    const memos = viewOf(doc)?.note.notes.items.length ?? 0
    return memos > 0 ? ['voiceAiOnlyText', 'voiceAiMemosToo'] : ['voiceAiOnlyText']
  },
})

interface Changed {
  line: AiChangeLine
  turn: string | null
}

/** Word by word what the answer did, against the note as it is now. */
function changesOf(doc: VoiceDocument, run: AiRun, lang: EditorAiContext['getLang']): Changed[] {
  const { transcript } = doc.note
  const texts = transcript.turns.flatMap(({ id, text }) => {
    const before = run.before.get(id)
    if (before === undefined || before === text) return []
    const now = changedWords(before, text).map(({ start, end }) => text.slice(start, end))
    const was = changedWords(text, before).map(({ start, end }) => before.slice(start, end))
    const [from, to] = [was.join(' … '), now.join(' … ')]
    const line: AiChangeLine = !from
      ? { kind: 'insert', to, showable: true }
      : !to
        ? { kind: 'delete', from, showable: true }
        : { kind: 'replace', from, to, showable: true }
    return [{ line, turn: id }]
  })
  const people = new Map(peopleOf(transcript, lang()).map(({ id, name }) => [id, name]))
  const numbers = new Map(
    peopleOf(
      { ...transcript, speakers: transcript.speakers.map((one) => ({ ...one, name: null })) },
      lang(),
    ).map(({ id, name }) => [id, name]),
  )
  const names = [...run.names].flatMap(([id, before]) => {
    const to = people.get(id)
    if (to === undefined) return []
    const line: AiChangeLine = { kind: 'named', from: before ?? numbers.get(id) ?? '', to }
    return [{ line, turn: null }]
  })
  return [...names, ...texts]
}

export function createVoiceAiRun(doc: VoiceDocument, ctx: EditorAiContext): EditorAiRun {
  const run = new AiRun()
  const say = (key: MobileStringKey, params?: Record<string, string | number>) =>
    translateMobile(ctx.getLang(), key, params)

  const host = (): NoteAiHost => ({
    open: doc,
    title: viewOf(doc)?.title ?? '',
    readOnly: viewOf(doc)?.readOnly ?? true,
    marked: viewOf(doc)?.marked ?? null,
    onMark: (marked) => {
      if (marked && ctx.getMode() !== 'edit') ctx.switchToEdit()
      doc.mark(marked)
      if (!marked) return ctx.setUndo(null)
      const changes = changesOf(doc, run, ctx.getLang)
      ctx.setUndo({
        summary: say('aiChangedPlaces', { count: run.places }),
        changes: {
          lines: changes.map(({ line }) => line),
          show: (i) => {
            const turn = changes[i]?.turn
            if (turn) textOfTurn(turn)?.scrollIntoView({ block: 'center' })
          },
          clearMarks: () => doc.mark(null),
        },
        undo: () => {
          if (run.takeBack(host())) return true
          doc.host.showToast({ message: say('aiUndoRefused'), tone: 'error' })
          return false
        },
      })
    },
  })

  const handOver = async (
    fileName: string,
    bytes: Uint8Array,
    signal: AbortSignal | undefined,
  ): Promise<DocumentByAi> => {
    if (signal?.aborted) return { ok: false, canceled: true, error: '' }
    try {
      await doc.service.files.shareBytes(fileName, bytes)
    } catch {
      return { ok: false, canceled: false, error: 'the phone could not write the file' }
    }
    const told = `Made "${fileName}". The phone now asks the user which app or folder it goes to.`
    return { ok: true, fileName, told }
  }

  const skill: AgentSkill = createNoteSkill({
    host,
    lang: () => ctx.getLang(),
    run: () => run,
    t: (key, params) => say(STEPS[key], params),
    documentsGo: ', and then the phone asks the user where it goes',
    makeDocument: async ({ kind, title, markdown, signal }) =>
      handOver(fileNameOf(title, kind), await documentBytes(kind, markdown), signal),
    makeTranscript: async ({ kind, choice, signal }) => {
      const title = viewOf(doc)?.title ?? ''
      const labels = { ...noteLabels(ctx.getLang()), title }
      return handOver(
        fileNameOf(title, kind),
        await noteBytes(kind, doc.note, labels, choice),
        signal,
      )
    },
  })
  return { skill }
}

/** What is selected in the text of the note, for a message about it. */
export function selectedInNote(): { text: string } | null {
  const selection = getSelection()
  const text = selection?.toString().trim() ?? ''
  const inside = selection?.anchorNode?.parentElement?.closest('.voice-text')
  return text && inside ? { text } : null
}
