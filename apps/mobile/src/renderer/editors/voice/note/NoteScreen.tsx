/** A note: its text, its people and its sound, and everything that can be done with it. */
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { AppPlatform } from '@genoffice/mobile-bridge/home'
import { addItem, alikeGroups, formatNoteTime } from '@genoffice/voice-note'
import { markChangedWords } from '../../../../../../voice/src/renderer/ai/changed-words'
import { watchComposing } from '../../../../../../voice/src/renderer/editor/composing'
import { followPlayer } from '../../../../../../voice/src/renderer/player/following'
import { comingText } from '../../../../../../voice/src/renderer/progress/coming'
import {
  IconVoiceAgain,
  IconVoiceFlag,
  IconVoiceMic,
  IconVoicePause,
  IconVoicePeople,
  IconVoicePlay,
  IconVoiceSplit,
  IconVoiceTrash,
} from '../../../components/icons/voice'
import { Button, iconPx, InlineNotice, PageIndicator } from '../../../ds'
import { HomeConfirmDialog } from '../../../home/actions/HomeConfirmDialog'
import { useMobileLocale, type MobileStringKey } from '../../../i18n'
import { EditorShell, type EditorQuickActionItem } from '../../../shell/EditorShell'
import type { EditorWorkspaceProps } from '../../editorKind'
import type { NoteView, VoiceDocument } from '../document'
import { ExportSheet } from '../export/ExportSheet'
import { VOICE_NOTE_EXT } from '../host/files'
import { ListenSheet } from '../player/ListenSheet'
import { PlayTime } from '../player/PlayTime'
import { SeekStrip } from '../player/SeekStrip'
import { usePlayer } from '../player/usePlayer'
import { HearingBand, saysOfHearing } from '../progress/HearingBand'
import { ModelsSheet } from '../progress/ModelsSheet'
import { SettleSheet } from '../record/SettleSheet'
import { remembered } from '../remembered'
import { peopleOf } from '../speakers/people'
import { SpeakersSheet } from '../speakers/SpeakersSheet'
import { WhoSheet } from '../speakers/WhoSheet'
import { AgainSheet } from './AgainSheet'
import { ItemsSheet } from './ItemsSheet'
import { finishLetters, splitAtCaret } from './letters'
import { NoteText } from './NoteText'

type Open =
  | { readonly sheet: 'speakers' | 'listen' | 'items' | 'again' | 'delete-sound' }
  | { readonly sheet: 'who'; readonly turn: string }
  | { readonly sheet: 'export'; readonly whole: boolean; readonly asNote?: boolean }

export function NoteScreen({
  doc,
  view,
  platform,
  frame,
  mode,
  canEdit,
}: EditorWorkspaceProps & {
  readonly doc: VoiceDocument
  readonly view: NoteView
  readonly platform: AppPlatform
}) {
  const { lang, t } = useMobileLocale()
  const { board } = doc.service
  const engine = useSyncExternalStore(board.subscribe, board.getState, board.getState)
  const [asksForModels, setAsksForModels] = useState(false)
  const [open, setOpen] = useState<Open | null>(null)
  const close = () => setOpen(null)
  const [busy, setBusy] = useState(false)
  const saving = frame.saveState === 'saving'
  const { note, hearing, readOnly, marked } = view
  const { manifest, transcript, notes } = note
  const { durationMs } = manifest
  const mayEdit = canEdit && !readOnly
  const editing = mode === 'edit' && mayEdit
  const say = (key: MobileStringKey, params?: Record<string, string | number>) =>
    doc.host.showToast(t(key, params))

  useEffect(() => {
    document.documentElement.dataset.voiceNote = ''
    return () => void delete document.documentElement.dataset.voiceNote
  }, [])
  useEffect(watchComposing, [])
  useEffect(
    () => doc.onShareAsked(() => setOpen({ sheet: 'export', whole: false, asNote: true })),
    [doc],
  )

  // Right after a recording, and for an audio file, the models are asked for once. Later there is the button.
  const { justRecorded } = view
  const recorded = useRef(view.justOpened)
  useEffect(() => {
    if (justRecorded) recorded.current = true
    else if (hearing.kind === 'no-models' && recorded.current) {
      recorded.current = false
      setAsksForModels(true)
    }
  }, [hearing.kind, justRecorded])

  // ---- who speaks ------------------------------------------------------------------

  const writing = hearing.kind === 'hearing' && !hearing.again
  const text = useMemo(
    () => (writing ? comingText(note, view.heard) : transcript),
    [writing, note, view.heard, transcript],
  )
  const people = useMemo(() => peopleOf(text, lang), [text, lang])
  const { alike, speakers, lanes } = transcript
  const question = useMemo(
    () => alikeGroups(doc.note)[0] ?? null,
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the rest of the note does not matter
    [doc, alike, speakers, lanes],
  )

  // ---- listening ---------------------------------------------------------------------

  const listening = usePlayer(doc, view)
  const { player, playing, failed, cannot } = listening
  const hasSound = cannot !== 'no-sound'
  const scroller = useRef<HTMLElement>(null)
  useEffect(() => {
    const { current } = scroller
    return current ? followPlayer(player, () => doc.note.transcript.turns, current) : undefined
  }, [player, doc])
  const listen = useCallback((atMs: number) => player.play(atMs), [player])
  const onListen = cannot === null ? listen : null
  useEffect(() => {
    if (failed) doc.host.showToast({ message: t('voiceSoundFailed'), tone: 'error' })
  }, [failed, doc, t])
  const playLabel = t(playing ? 'voicePauseSound' : 'voicePlaySound')
  const playIcon = playing ? (
    <IconVoicePause size={iconPx('m')} />
  ) : (
    <IconVoicePlay size={iconPx('m')} />
  )
  const toggle = () => {
    if (cannot === 'recording') say('voiceNotWhileRecording')
    else player.toggle()
  }

  // ---- what the AI changed -------------------------------------------------------------

  const shownRun = frame.aiEnabled ? marked : null
  useEffect(() => {
    markChangedWords(shownRun?.before ?? null, transcript.turns)
  }, [shownRun, transcript.turns])
  useEffect(() => () => markChangedWords(null, []), [])

  // ---- what the person can do ------------------------------------------------------------

  const { onEnterEdit } = frame
  /** Both of them change the note, so it is being edited from here on. */
  const openSpeakers = () => {
    if (mayEdit && !editing) onEnterEdit()
    setOpen({ sheet: 'speakers' })
  }
  const askWho = useCallback(
    (turn: string) => {
      if (!editing) onEnterEdit()
      setOpen({ sheet: 'who', turn })
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the app gives another one each time
    [editing],
  )
  const mark = () => {
    const atMs = player.nowMs
    doc.edit(addItem(doc.note, { kind: 'mark', atMs, text: '' }))
    say('voiceMarkAdded', { time: formatNoteTime(atMs) })
  }
  const recordMore = async () => {
    player.pause()
    const microphone = remembered('microphone')
    const known = doc.service.desk.view.recorder?.microphones.some(({ id }) => id === microphone)
    setBusy(true)
    const why = await doc.recordMore(known ? microphone : null)
    setBusy(false)
    if (why) doc.host.showToast({ message: t(why), tone: 'error' })
  }
  const deleteSound = async () => {
    close()
    player.pause()
    setBusy(true)
    const gone = await doc.deleteSound()
    setBusy(false)
    doc.host.showToast(
      gone ? t('voiceSoundDeleted') : { message: t('voiceDeleteSoundFailed'), tone: 'error' },
    )
  }

  // ---- what cannot be done now, and why ------------------------------------------------------

  const isHearing = hearing.kind === 'hearing' || hearing.kind === 'waiting'
  const isRecording = cannot === 'recording'
  const noNote: MobileStringKey | null = readOnly
    ? 'voiceWhyReadOnly'
    : manifest.soundRemoved
      ? 'voiceWhyNoSound'
      : isRecording
        ? 'voiceWhyRecording'
        : null
  const notAgain =
    noNote ?? (isHearing ? 'voiceWhyBusy' : !engine.available ? 'voiceWhyNoEngine' : null)
  const isSaved = view.saved && !view.dirty && !view.behind && view.unsavedSound === null
  const notDeleted =
    noNote ??
    (isHearing
      ? 'voiceWhyBusy'
      : transcript.state !== 'done'
        ? 'voiceWhyNotWritten'
        : view.leftOut
          ? 'voiceWhyUnread'
          : isSaved
            ? null
            : 'voiceWhyNotSaved')
  const row = (
    id: string,
    label: MobileStringKey,
    Icon: typeof IconVoiceMic,
    why: MobileStringKey | null,
    onPress: () => void,
  ): EditorQuickActionItem => ({
    id,
    label: why ? t('voiceCannot', { what: t(label), why: t(why) }) : t(label),
    icon: <Icon size={iconPx('m')} />,
    disabled: busy || why !== null,
    onPress,
  })

  const notice = readOnly
    ? 'voiceReadOnlyNote'
    : view.damaged
      ? 'voiceDamaged'
      : view.leftOut
        ? 'voiceLeftOut'
        : view.mended
          ? 'voiceMended'
          : null
  // One band at a time, the one that matters most. What is asked about voices is also in [Speakers].
  const band = view.behind
    ? 'behind'
    : saysOfHearing(view)
      ? 'hearing'
      : notice
        ? 'notice'
        : question && mayEdit
          ? 'alike'
          : null
  const { models } = engine
  return (
    <EditorShell
      {...frame}
      docTitle={`${view.title}${VOICE_NOTE_EXT}`}
      mode={mode}
      canEdit={mayEdit}
      // One that has no file yet offers to be saved, and is never asked about: nothing is lost.
      saveState={saving ? 'saving' : view.saved && !view.dirty && !view.behind ? 'saved' : 'dirty'}
      onSave={() => finishLetters(frame.onSave)}
      onDone={() => finishLetters(frame.onDone)}
      onShare={() => setOpen({ sheet: 'export', whole: false, asNote: true })}
      quickActions={[
        {
          id: 'undo',
          label: t('undo'),
          disabled: !view.canUndo,
          onPress: () => finishLetters(() => doc.undo()),
        },
        {
          id: 'redo',
          label: t('redo'),
          disabled: !view.canRedo,
          onPress: () => finishLetters(() => doc.redoStep()),
        },
        ...(hasSound
          ? [
              {
                id: 'voice-play',
                label: playing ? t('voicePauseSound') : t('voiceListen'),
                icon: playIcon,
                showLabel: true,
                onPress: toggle,
                testId: 'voice-edit-play',
              },
            ]
          : []),
        {
          id: 'voice-split',
          label: t('voiceSplit'),
          icon: <IconVoiceSplit size={iconPx('m')} />,
          showLabel: true,
          onPress: () => {
            if (!splitAtCaret()) say('voiceSplitWhere')
          },
          testId: 'voice-split',
        },
        {
          id: 'voice-speakers',
          label: t('voiceSpeakersShort'),
          icon: <IconVoicePeople size={iconPx('m')} />,
          showLabel: true,
          onPress: openSpeakers,
          testId: 'voice-edit-speakers',
        },
        ...(hasSound
          ? [
              {
                id: 'voice-mark',
                label: t('voiceMark'),
                icon: <IconVoiceFlag size={iconPx('m')} />,
                showLabel: true,
                onPress: mark,
                testId: 'voice-edit-mark',
              },
            ]
          : []),
      ]}
      viewTools={[
        {
          id: 'voice-speakers',
          label: t('voiceSpeakersShort'),
          icon: <IconVoicePeople size={iconPx('l')} />,
          onPress: openSpeakers,
          testId: 'voice-view-speakers',
        },
      ]}
      moreItems={[
        row('voice-items', 'voiceItems', IconVoiceFlag, null, () => setOpen({ sheet: 'items' })),
        row('voice-more', 'voiceResumeRecording', IconVoiceMic, noNote, () => void recordMore()),
        row('voice-again', 'voiceAgain', IconVoiceAgain, notAgain, () =>
          setOpen({ sheet: 'again' }),
        ),
        row('voice-delete-sound', 'voiceDeleteSound', IconVoiceTrash, notDeleted, () =>
          setOpen({ sheet: 'delete-sound' }),
        ),
      ]}
      keyboardLockable={false}
      onFitToWidth={() => {}}
    >
      <div className="voice-note">
        {band === 'behind' && (
          <div className="voice-band" data-testid="voice-behind">
            <div className="voice-band-row">
              <span className="voice-grow" role="status">
                {t('voiceBehind')}
              </span>
              <Button
                variant="primary"
                disabled={saving}
                onClick={() => finishLetters(frame.onSave)}
                data-testid="voice-behind-save"
              >
                {t('saveAs')}
              </Button>
            </div>
          </div>
        )}
        {band === 'notice' && notice && <InlineNotice message={t(notice)} />}
        {band === 'hearing' && (
          <HearingBand
            view={view}
            engine={engine}
            platform={platform}
            onStop={() => void doc.stopHearing()}
            onGoOn={() => void doc.goOnHearing()}
            onGetModels={() => setAsksForModels(true)}
            onSendToPc={() => setOpen({ sheet: 'export', whole: true })}
          />
        )}
        {band === 'alike' && (
          <div className="voice-band" data-testid="voice-alike-hint">
            <div className="voice-band-row">
              <span className="voice-grow" role="status">
                {t('voiceAlikeHint')}
              </span>
              <Button onClick={openSpeakers} data-testid="voice-alike-open">
                {t('voiceLook')}
              </Button>
            </div>
          </div>
        )}
        {hasSound && (
          <SeekStrip
            listening={listening}
            people={people}
            lanes={text.lanes}
            durationMs={durationMs}
            testId="voice-strip"
          />
        )}
        <NoteText
          doc={doc}
          view={view}
          text={text}
          people={people}
          editing={editing}
          scroller={scroller}
          onWho={mayEdit ? askWho : null}
          onListen={onListen}
        />
        {hasSound && mode === 'view' && (
          <PageIndicator
            text={<PlayTime player={player} durationMs={durationMs} />}
            label={t('voiceListening')}
            onPress={() => setOpen({ sheet: 'listen' })}
            previous={{
              label: playLabel,
              icon: playIcon,
              onPress: toggle,
              testId: 'voice-play',
            }}
            maxInlineSize="calc(9rem + var(--m-hit))"
            testId="voice-time"
          />
        )}
      </div>
      <SettleSheet
        doc={doc}
        view={view}
        saving={saving}
        platform={platform}
        onSave={frame.onSave}
      />
      <ModelsSheet
        open={asksForModels}
        bytes={Math.max(0, models.bytes - models.have)}
        onClose={() => setAsksForModels(false)}
        onGet={(fetch) => {
          setAsksForModels(false)
          void doc.goOnHearing(fetch)
        }}
      />
      <WhoSheet
        doc={doc}
        turn={open?.sheet === 'who' ? open.turn : null}
        people={people}
        onClose={close}
      />
      <SpeakersSheet
        open={open?.sheet === 'speakers'}
        doc={doc}
        view={view}
        people={people}
        question={isHearing ? null : question}
        readOnly={!mayEdit}
        listening={listening}
        onClose={close}
      />
      <ListenSheet
        open={open?.sheet === 'listen'}
        listening={listening}
        people={people}
        lanes={text.lanes}
        durationMs={durationMs}
        onClose={close}
      />
      <ItemsSheet
        open={open?.sheet === 'items'}
        doc={doc}
        items={notes.items}
        readOnly={!mayEdit}
        onListen={onListen}
        onClose={close}
      />
      <AgainSheet open={open?.sheet === 'again'} doc={doc} onClose={close} />
      <ExportSheet
        open={open?.sheet === 'export'}
        doc={doc}
        view={view}
        whole={open?.sheet === 'export' && open.whole}
        asNote={open?.sheet === 'export' && open.asNote === true}
        onClose={close}
      />
      <HomeConfirmDialog
        open={open?.sheet === 'delete-sound'}
        title={t('voiceDeleteSoundTitle')}
        message={t('voiceDeleteSoundText')}
        confirmLabel={t('voiceDeleteSoundNow')}
        cancelLabel={t('voiceBack')}
        danger
        platform={platform}
        onConfirm={() => void deleteSound()}
        onCancel={close}
        testId="voice-delete-sound"
      />
    </EditorShell>
  )
}
