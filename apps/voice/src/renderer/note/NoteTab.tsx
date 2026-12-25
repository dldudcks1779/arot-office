/** The tab of a note: its text, its people and its sound, and what becomes of a new recording. */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react'
import {
  aiVisible,
  FindPanel,
  useAppChoice,
  useAutoSavePref,
  type FindFocusRequest,
} from '@genoffice/ui'
import {
  addItem,
  clearestMoment,
  noteToPlainText,
  speakerNames,
  type VoiceNote,
} from '@genoffice/voice-note'
import { noteLabels } from '../../shared/labels'
import { AiDock, useAiDock } from '../ai/AiDock'
import { markChangedWords } from '../ai/changed-words'
import type { AiRun } from '../ai/run'
import { Button } from '../components/controls'
import { Frame } from '../components/Frame'
import type { MenuItem } from '../components/Menu'
import { ModelsDialog } from '../dialogs/ModelsDialog'
import { DeleteSoundDialog, HearAgainDialog } from '../dialogs/NoteDialogs'
import { SettleDialog } from '../dialogs/SettleDialog'
import { afterComposing, watchComposing } from '../editor/composing'
import { ExportDialog } from '../export/ExportDialog'
import { findTarget } from '../find/find-target'
import { useI18n, type StringKey } from '../i18n/locale'
import { followPlayer } from '../player/following'
import { PlayerBar, STEP_MS, type Person } from '../player/PlayerBar'
import { Player } from '../player/player'
import { comingText } from '../progress/coming'
import { HearingBar } from '../progress/HearingBar'
import { useModels } from '../progress/use-models'
import { spokenTimes } from '../speakers/shares'
import { SpeakerPanel } from '../speakers/SpeakerPanel'
import type { OpenedSound } from '../start/StartScreen'
import { chosenMicrophone, WHY_NOT } from '../start/why-not'
import { ItemsPanel } from './ItemsPanel'
import type { NoteView, OpenNote } from './open-note'
import { TextView } from './TextView'
import { Tool, Tools } from './Tools'

const AUTO_SAVE_AFTER_MS = 2_000
const TOAST_MS = 5_000
const SIDE_KEY = 'voice.side'
const ITEMS_KEY = 'voice.itemsInText'
const SPEED_KEY = 'voice.speed'
const SKIP_KEY = 'voice.skipQuiet'

/** What is typed here is no part of the note and has an undo of its own. A button there has none. */
const TYPED = 'input:not([type="checkbox"]):not([type="radio"]), textarea, [contenteditable]'
const hasOwnKeys = (target: EventTarget | null): boolean =>
  target instanceof Element &&
  target.matches(TYPED) &&
  target.closest('.find-panel, .vn-dialog, .ai-dock') !== null

/** How long the recording is that just ended: all of the note, or what was added to it. */
function newLength({ manifest, notes }: VoiceNote, added: boolean): number {
  const from = added ? notes.gaps.filter(({ reason }) => reason === 'append').at(-1)?.atMs : 0
  return manifest.durationMs - (from ?? 0)
}

/** The player of this note, with what the person chose for all notes. */
function usePlayer(view: NoteView) {
  const { sounds, note } = view
  const { durationMs } = note.manifest
  // The sounds of an open note stay the same, also when it is saved.
  const player = useMemo(() => new Player(sounds, durationMs), [sounds, durationMs])
  useEffect(() => () => player.close(), [player])
  const [speed, setSpeed] = useState(() => Number(localStorage.getItem(SPEED_KEY)) || 1)
  const [skipQuiet, setSkipQuiet] = useState(() => localStorage.getItem(SKIP_KEY) !== '0')
  const { lanes } = note.transcript
  useEffect(() => void (player.lanes = lanes), [player, lanes])
  useEffect(() => {
    player.speed = speed
    localStorage.setItem(SPEED_KEY, String(speed))
  }, [player, speed])
  useEffect(() => {
    player.skipQuiet = skipQuiet
    localStorage.setItem(SKIP_KEY, skipQuiet ? '1' : '0')
  }, [player, skipQuiet])
  return { player, speed, setSpeed, skipQuiet, setSkipQuiet }
}

/** A line that goes by itself, for something that was done or cannot be done. */
function useToast(): [string | null, (text: string) => void] {
  const [toast, setToast] = useState<{ text: string } | null>(null)
  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(null), TOAST_MS)
    return () => clearTimeout(timer)
  }, [toast])
  return [toast?.text ?? null, useCallback((text: string) => setToast({ text }), [])]
}

export function NoteTab({
  open,
  view,
  opened,
}: {
  open: OpenNote
  view: NoteView
  /** The note was just made of an audio file. */
  opened: OpenedSound | null
}): ReactElement {
  const { lang, t } = useI18n()
  const { note, hearing, readOnly, dirty, filePath, unsavedSound } = view
  const { transcript, manifest, notes } = note
  const models = useModels()
  const [getting, setGetting] = useState(false)
  const [asking, setAsking] = useState<'again' | 'delete-sound' | 'make' | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [discarding, setDiscarding] = useState(false)
  const [discardError, setDiscardError] = useState(false)
  const [starting, setStarting] = useState(false)
  const [autoSave, setAutoSave] = useAutoSavePref('voice.autoSave', window.voiceApi)
  const [side, setSide] = useState(() => localStorage.getItem(SIDE_KEY) !== '0')
  const [withItems, setWithItems] = useState(() => localStorage.getItem(ITEMS_KEY) !== '0')
  const [find, setFind] = useState<FindFocusRequest | null>(null)
  const [toast, say] = useToast()
  const { player, speed, setSpeed, skipQuiet, setSkipQuiet } = usePlayer(view)
  const scroller = useRef<HTMLElement>(null)
  useEffect(watchComposing, [])

  // ---- who speaks -------------------------------------------------------------

  const writing = hearing.kind === 'hearing' && !hearing.again
  const text = useMemo(
    () => (writing ? comingText(note, view.heard) : transcript),
    [writing, note, view.heard, transcript],
  )
  const people = useMemo(
    (): Person[] => [...speakerNames(text, noteLabels(lang))].map(([id, name]) => ({ id, name })),
    [text, lang],
  )
  const times = useMemo(() => spokenTimes(transcript), [transcript])

  useEffect(() => {
    const element = scroller.current
    return element ? followPlayer(player, () => open.note.transcript.turns, element) : undefined
  }, [player, open])

  // ---- AI -------------------------------------------------------------------------

  const aiOn = aiVisible(useAppChoice(window.aiOfficeEditorChoice))
  const aiDock = useAiDock()
  const [marked, setMarked] = useState<AiRun | null>(null)
  const changedByAi = aiOn ? marked : null
  useEffect(() => {
    markChangedWords(changedByAi?.before ?? null, transcript.turns)
  }, [changedByAi, transcript.turns])
  useEffect(() => () => markChangedWords(null, []), [])

  // ---- writing down -------------------------------------------------------------

  const { look } = models
  const askForModels = useCallback(async () => {
    if (await look().catch(() => true)) await window.voiceApi.goOnHearing()
    else setGetting(true)
  }, [look])
  // What a new recording becomes is settled first; writing down asks after that.
  const [settled, setSettled] = useState(false)
  useEffect(() => {
    if (opened) setSettled(true)
  }, [opened])
  const needsModels = hearing.kind === 'no-models'
  useEffect(() => {
    if (!settled || !needsModels) return
    setSettled(false)
    void askForModels()
  }, [settled, needsModels, askForModels])
  const nothingMissing = models.missing.length === 0
  useEffect(() => {
    if (getting && nothingMissing) setGetting(false)
  }, [getting, nothingMissing])

  // ---- saving -------------------------------------------------------------------

  useEffect(() => {
    if (!autoSave || !dirty || filePath === null || unsavedSound) return
    const timer = setTimeout(() => void open.save('save', true), AUTO_SAVE_AFTER_MS)
    return () => clearTimeout(timer)
  }, [autoSave, dirty, filePath, unsavedSound, note, open])

  const save = async () => {
    const { justRecorded } = view
    if ((await open.save('save')).ok && justRecorded) setSettled(true)
  }
  const later = async () => {
    await open.keepForLater()
    setSettled(true)
  }
  const discard = async () => {
    setDiscardError(false)
    setDiscarding(true)
    try {
      // The start screen, or the note as it was, comes by itself.
      await window.voiceApi.discardRecording()
    } catch {
      setDiscardError(true)
      setDiscarding(false)
    }
  }

  // ---- what the person can do -----------------------------------------------------

  const listen = useCallback((atMs: number) => player.play(atMs), [player])
  const mark = () => {
    if (readOnly) return
    open.edit(addItem(open.note, { kind: 'mark', atMs: player.nowMs, text: '' }))
  }
  const showSide = (shown: boolean) => {
    localStorage.setItem(SIDE_KEY, shown ? '1' : '0')
    setSide(shown)
  }
  const showItems = (shown: boolean) => {
    localStorage.setItem(ITEMS_KEY, shown ? '1' : '0')
    setWithItems(shown)
  }
  const openFind = (field: FindFocusRequest['field']) =>
    setFind((before) => ({ field, nonce: (before?.nonce ?? 0) + 1 }))
  const recordMore = async () => {
    if (manifest.soundRemoved) return say(t('moreNoSound'))
    player.pause()
    setStarting(true)
    const unsaved = await open.beforeRecording()
    const result = await window.voiceApi
      .recordMore({ microphone: chosenMicrophone(), unsaved })
      .catch(() => ({ ok: false, why: 'failed' }) as const)
    setStarting(false)
    if (!result.ok) say(t(WHY_NOT[result.why]))
  }
  const hearAgain = (language: string) => {
    setAsking(null)
    void window.voiceApi.hearAgain(language)
  }
  const copyText = async () => {
    const text = noteToPlainText(open.note, noteLabels(lang), {
      speakers: true,
      times: true,
      items: false,
    })
    await navigator.clipboard.writeText(text).then(
      () => say(t('copied')),
      () => say(t('copyFailed')),
    )
  }
  const deleteSound = async () => {
    player.pause()
    setDeleteError(null)
    setDeleting(true)
    const result = await window.voiceApi
      .deleteSound()
      .catch(() => ({ ok: false, error: t('saveFailed') }) as const)
    setDeleting(false)
    if (result.ok) setAsking(null)
    else setDeleteError(result.error)
  }

  const keys = useRef<(event: KeyboardEvent) => (() => void) | null>(() => null)
  keys.current = (event) => {
    const { code, shiftKey, altKey } = event
    const command = event.ctrlKey || event.metaKey
    if (!command && !shiftKey && !altKey) {
      // The keys for the ones before, play and the next on many keyboards.
      if (code === 'F7') return () => player.jump(-STEP_MS)
      if (code === 'F8') return () => player.toggle()
      if (code === 'F9') return () => player.jump(STEP_MS)
      return null
    }
    if (!command || altKey) return null
    if (code === 'KeyZ') return () => (shiftKey ? open.redoStep() : open.undoStep())
    if (shiftKey) return null
    switch (code) {
      case 'KeyY':
        return () => open.redoStep()
      case 'Space':
        return () => player.toggle()
      case 'KeyM':
        return mark
      case 'KeyF':
        return () => openFind('find')
      case 'KeyH':
        return () => openFind('replace')
      case 'KeyP':
        return () => say(t('printHint'))
      default:
        return null
    }
  }
  const busy = view.justRecorded || getting || asking !== null
  useEffect(() => {
    if (busy) return
    const onKey = (event: KeyboardEvent) => {
      const own = hasOwnKeys(event.target)
      const editing = event.code === 'KeyZ' || event.code === 'KeyY'
      const work = own && editing ? null : keys.current(event)
      if (!work) return
      event.preventDefault()
      // A letter that is being put together is finished first.
      const repeats = editing || event.code === 'F7' || event.code === 'F9'
      if (!event.repeat || repeats) afterComposing(work)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [busy])
  const fromMenu = useRef<(command: 'undo' | 'redo' | 'find') => void>(() => {})
  fromMenu.current = (command) => {
    if (command === 'find') return openFind('find')
    // On a Mac these keys go to the menu first, also while somebody types in a field of its own.
    if (hasOwnKeys(document.activeElement)) return void document.execCommand(command)
    if (!busy) afterComposing(() => (command === 'undo' ? open.undoStep() : open.redoStep()))
  }
  useEffect(() => window.voiceApi.onMenuCommand((command) => fromMenu.current(command)), [])

  // ---- what cannot be done now, and why ---------------------------------------------

  const { engine } = models
  const isHearing = hearing.kind === 'hearing' || hearing.kind === 'waiting'
  const noSound: StringKey | null = manifest.soundRemoved ? 'whyNoSound' : null
  const cannot: StringKey | null = readOnly
    ? 'whyReadOnly'
    : (noSound ?? (isHearing ? 'whyBusy' : null))
  const notAgain = cannot ?? (engine && !engine.available ? 'whyNoEngine' : null)
  const saved = filePath !== null && !dirty && !unsavedSound
  const notDeleted =
    cannot ??
    (transcript.state !== 'done'
      ? 'whyNotWritten'
      : view.leftOut
        ? 'whyUnread'
        : saved
          ? null
          : 'whyNotSaved')
  const menu: MenuItem[] = [
    {
      key: 'copy',
      content: t('copyText'),
      ...(transcript.turns.length === 0 && { whyNot: t('whyNoText') }),
      run: () => void copyText(),
    },
    {
      key: 'again',
      content: t('hearAgain'),
      ...(notAgain && { whyNot: t(notAgain) }),
      run: () => setAsking('again'),
    },
    {
      key: 'delete-sound',
      content: t('deleteSound'),
      ...(notDeleted && { whyNot: t(notDeleted) }),
      run: () => {
        setDeleteError(null)
        setAsking('delete-sound')
      },
    },
  ]

  const said: StringKey[] = []
  if (readOnly) said.push('readOnlyNote')
  if (view.damaged) said.push('damaged')
  if (opened?.damaged) said.push('soundDamaged')
  if (view.leftOut) said.push('leftOut')
  else if (view.mendedSound) said.push('mended')
  if (view.soundMissing) said.push('soundMissing')
  const state: StringKey = view.saving
    ? 'saving'
    : filePath === null || unsavedSound !== null
      ? 'notSaved'
      : dirty
        ? 'changed'
        : 'saved'
  const target = useMemo(() => findTarget(open, !readOnly), [open, readOnly])
  const findWords = {
    findPlaceholder: t('findPlaceholder'),
    replacePlaceholder: t('replacePlaceholder'),
    matchCase: t('matchCase'),
    wholeWord: t('wholeWord'),
    noResults: t('noResults'),
    prevMatch: t('prevMatch'),
    nextMatch: t('nextMatch'),
    closeEsc: t('closeEsc'),
    replace: t('replace'),
    replaceAll: t('replaceAll'),
  }

  return (
    <Frame
      quick={{
        onSave: readOnly ? undefined : () => void save(),
        onUndo: view.canUndo ? () => open.undoStep() : undefined,
        onRedo: view.canRedo ? () => open.redoStep() : undefined,
        autoSave: { on: autoSave, set: setAutoSave },
      }}
      status={[
        t(state),
        hearing.kind === 'hearing'
          ? t('hearingHere')
          : people.length > 0
            ? t('speakers', { count: people.length })
            : '',
      ]}
    >
      <Tools
        menu={menu}
        onMake={() => {
          player.pause()
          setAsking('make')
        }}
      >
        {aiOn && (
          <Tool icon="ai" on={aiDock.open} onClick={aiDock.toggle}>
            {t('ai')}
          </Tool>
        )}
        <Tool icon="people" on={side} onClick={() => showSide(!side)}>
          {t('showSpeakers')}
        </Tool>
        <Tool icon="flag" kbd="Ctrl+M" disabled={readOnly} onClick={mark}>
          {t('addMarkHere')}
        </Tool>
        <Tool icon="pen" on={withItems} onClick={() => showItems(!withItems)}>
          {t('itemsInText')}
        </Tool>
        <Tool icon="search" kbd="Ctrl+F" onClick={() => openFind('find')}>
          {t('findReplace')}
        </Tool>
        <Tool icon="mic" disabled={readOnly || starting} onClick={() => void recordMore()}>
          {t(starting ? 'startingMore' : 'recordMore')}
        </Tool>
      </Tools>
      {said.map((key) => (
        <p key={key} className="vn-line" role="status">
          {t(key)}
        </p>
      ))}
      {view.saveError !== null && !view.justRecorded && (
        <div className="vn-line danger" role="alert">
          <span>{view.saveError || t('saveFailed')}</span>
          <Button onClick={() => void save()}>{t('tryAgain')}</Button>
        </div>
      )}
      <HearingBar
        view={view}
        models={models}
        onStop={() => void open.stopHearing()}
        onGetModels={() => void askForModels()}
      />
      <div className="vn-body">
        {aiOn && (
          <AiDock
            dock={aiDock}
            host={{ open, title: view.title, readOnly, marked, onMark: setMarked }}
            filePath={filePath}
          />
        )}
        {side && (
          <aside className="vn-side" aria-label={t('side')}>
            {people.length > 0 && (
              <SpeakerPanel
                open={open}
                people={people}
                times={times}
                namesBefore={changedByAi?.names ?? null}
                readOnly={readOnly}
                player={player}
                onHear={
                  player.canPlay
                    ? (id) => {
                        const moment = clearestMoment(open.note, id)
                        if (moment) player.play(moment.startMs, moment.endMs)
                        else say(t('neverAlone'))
                      }
                    : null
                }
                onMerged={(id) => {
                  const now = speakerNames(open.note.transcript, noteLabels(lang))
                  say(t('merged', { name: now.get(id) ?? '' }))
                }}
              />
            )}
            <ItemsPanel open={open} items={notes.items} readOnly={readOnly} onListen={listen} />
          </aside>
        )}
        <TextView
          open={open}
          view={view}
          text={text}
          people={people}
          withItems={withItems}
          scroller={scroller}
          onListen={listen}
        />
        {find && (
          <FindPanel
            target={target}
            strings={findWords}
            focusRequest={find}
            onClose={() => setFind(null)}
          />
        )}
      </div>
      {manifest.soundRemoved ? (
        <p className="vn-player vn-cap">{t('noSound')}</p>
      ) : (
        <PlayerBar
          player={player}
          people={people}
          lanes={transcript.lanes}
          durationMs={manifest.durationMs}
          speed={speed}
          onSpeed={setSpeed}
          skipQuiet={skipQuiet}
          onSkipQuiet={setSkipQuiet}
        />
      )}
      {toast && (
        <div className="vn-toast" role="status">
          {toast}
        </div>
      )}
      {view.justRecorded && (
        <SettleDialog
          added={unsavedSound === 'append'}
          lengthMs={newLength(note, unsavedSound === 'append')}
          saving={view.saving}
          discarding={discarding}
          error={
            discardError
              ? t('discardFailed')
              : view.saveError === ''
                ? t('saveFailed')
                : view.saveError
          }
          onSave={() => void save()}
          onLater={() => void later()}
          onDiscard={() => void discard()}
        />
      )}
      {getting && <ModelsDialog models={models} onClose={() => setGetting(false)} />}
      {asking === 'again' && (
        <HearAgainDialog
          language={manifest.language}
          languages={engine?.languages ?? []}
          onAgain={hearAgain}
          onClose={() => setAsking(null)}
        />
      )}
      {asking === 'make' && (
        <ExportDialog
          open={open}
          title={view.title}
          readOnly={readOnly}
          onMade={({ fileName, soundMissing: missing }) => {
            setAsking(null)
            say(t(missing ? 'madeWithoutSound' : 'made', { name: fileName }))
          }}
          onClose={() => setAsking(null)}
        />
      )}
      {asking === 'delete-sound' && (
        <DeleteSoundDialog
          deleting={deleting}
          error={deleteError}
          onDelete={() => void deleteSound()}
          onClose={() => setAsking(null)}
        />
      )}
    </Frame>
  )
}
