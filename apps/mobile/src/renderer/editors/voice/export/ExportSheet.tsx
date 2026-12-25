/** [Share]: what the note becomes, what goes into it, and then the phone asks where it goes. */
import { useState } from 'react'
import type { ExportChoice } from '@genoffice/voice-note'
import { noteLabels } from '../../../../../../voice/src/shared/labels'
import { DocTypeIcon } from '../../../components/MobileIcons'
import { Sheet } from '../../../components/Sheet'
import { Button, ChoiceGroup, StickyActions, SwitchRow } from '../../../ds'
import { useMobileLocale, type MobileStringKey } from '../../../i18n'
import type { NoteView, VoiceDocument } from '../document'
import { isFull } from '../host/files'
import { fileNameOf, noteBytes, type DocumentKind } from './make'

type Kind = DocumentKind | 'voicenote'
const KINDS: readonly [
  Kind,
  icon: 'hwpx' | 'docx' | 'xlsx' | 'md' | 'txt' | 'voicenote',
  MobileStringKey,
][] = [
  ['hwp', 'hwpx', 'voiceKindHwp'],
  ['docx', 'docx', 'voiceKindWord'],
  ['xlsx', 'xlsx', 'voiceKindExcel'],
  ['csv', 'xlsx', 'voiceKindCsv'],
  ['md', 'md', 'voiceKindMarkdown'],
  ['txt', 'txt', 'voiceKindText'],
  ['srt', 'txt', 'voiceKindSubtitles'],
  ['voicenote', 'voicenote', 'voiceKindLabel'],
]

export function ExportSheet({
  open,
  ...rest
}: {
  readonly open: boolean
  readonly doc: VoiceDocument
  readonly view: NoteView
  /** The whole note with its sound is to go to a computer. */
  readonly whole: boolean
  /** [Share]: the note file is chosen, with only its text unless the person chooses more. */
  readonly asNote?: boolean
  readonly onClose: () => void
}) {
  const { t } = useMobileLocale()
  const [making, setMaking] = useState(false)
  return (
    <Sheet
      open={open}
      title={t('voiceMakeDocument')}
      closeLabel={t('voiceClose')}
      onClose={() => !making && rest.onClose()}
      initialDetent="auto"
      returnFocus={false}
      testId="voice-export"
    >
      {/* Every time anew: what was chosen last was about another moment of the note. */}
      {open && <Choices {...rest} making={making} setMaking={setMaking} />}
    </Sheet>
  )
}

function Choices({
  doc,
  view,
  whole,
  asNote = false,
  making,
  setMaking,
  onClose,
}: {
  readonly doc: VoiceDocument
  readonly view: NoteView
  readonly whole: boolean
  readonly asNote?: boolean
  readonly making: boolean
  readonly setMaking: (making: boolean) => void
  readonly onClose: () => void
}) {
  const { lang, t } = useMobileLocale()
  const { note, title, readOnly } = view
  const { soundRemoved, audio } = note.manifest
  const hasText = note.transcript.turns.length > 0
  const hasSound = !soundRemoved && audio.length > 0
  const [kind, setKind] = useState<Kind>(
    whole || !hasText || (asNote && !readOnly) ? 'voicenote' : lang === 'ko' ? 'hwp' : 'docx',
  )
  const [sound, setSound] = useState(hasSound && (whole || !hasText))
  const [choice, setChoice] = useState<ExportChoice>({
    speakers: true,
    times: true,
    items: whole,
  })
  const [failed, setFailed] = useState<MobileStringKey | null>(null)

  const cannot = (which: Kind): boolean => (which === 'voicenote' ? readOnly : !hasText)
  const isNote = kind === 'voicenote'
  // A copy of the note always has names and times, and subtitles always have times.
  const parts = (
    [
      ['speakers', 'voicePartNames', !isNote],
      ['times', 'voicePartTimes', !isNote && kind !== 'srt'],
      ['items', 'voicePartItems', kind !== 'srt'],
    ] as const
  ).filter(([, , isAsked]) => isAsked)

  const make = async () => {
    setFailed(null)
    setMaking(true)
    try {
      if (isNote) {
        // It tells by itself when it did not work.
        if (await doc.share({ sound, items: choice.items })) onClose()
        return
      }
      const labels = { ...noteLabels(lang), title }
      const bytes = await noteBytes(kind, note, labels, choice)
      await doc.service.files.shareBytes(fileNameOf(title, kind), bytes)
      onClose()
    } catch (error) {
      setFailed(isFull(error) ? 'voiceMakeNoSpace' : 'voiceMakeFailed')
    } finally {
      setMaking(false)
    }
  }

  return (
    <>
      <div className="voice-sheet">
        <ChoiceGroup
          label={t('voiceDocumentKind')}
          tiles="list"
          value={kind}
          onChange={setKind}
          options={KINDS.map(([value, icon, name]) => ({
            value,
            label: t(name),
            icon: <DocTypeIcon format={icon} size={24} />,
            disabled: making || cannot(value),
            testId: `voice-export-${value}`,
          }))}
        />
        {!hasText && <p className="voice-caption">{t('voiceOnlyAsNote')}</p>}
        {isNote && hasSound && (
          <ChoiceGroup
            label={t('voiceWhatToSend')}
            layout="row"
            value={sound ? 'sound' : 'text'}
            onChange={(value) => setSound(value === 'sound')}
            options={[
              { value: 'text', label: t('voiceOnlyText'), disabled: making },
              {
                value: 'sound',
                label: t('voiceWithSound'),
                disabled: making,
                testId: 'voice-export-sound',
              },
            ]}
          />
        )}
        <div className="mobile-set-card" role="group" aria-label={t('voiceWhatToPutIn')}>
          {parts.map(([part, name]) => (
            <SwitchRow
              key={part}
              title={t(name)}
              checked={choice[part]}
              disabled={making}
              onChange={(checked) => setChoice({ ...choice, [part]: checked })}
              testId={`voice-export-${part}`}
            />
          ))}
        </div>
        {hasText && note.transcript.state !== 'done' && (
          <p className="voice-caption">{t('voiceOnlySoFar')}</p>
        )}
        {failed && (
          <p className="voice-say voice-danger" role="alert">
            {t(failed)}
          </p>
        )}
      </div>
      <StickyActions>
        <Button
          variant="primary"
          wide
          busy={making}
          busyLabel={t('voiceMaking')}
          disabled={cannot(kind)}
          onClick={() => void make()}
          data-testid="voice-export-make"
        >
          {t('voiceMakeAndShare')}
        </Button>
      </StickyActions>
    </>
  )
}
