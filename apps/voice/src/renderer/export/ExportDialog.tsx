/** [Make a document]: which kind, what goes into it, and how it begins. */
import { useMemo, useState, type ReactElement } from 'react'
import type { ExportChoice, VoiceNote } from '@genoffice/voice-note'
import fileDocx from '../../../../shell/src/renderer/src/assets/file-docx.svg'
import fileHwp from '../../../../shell/src/renderer/src/assets/file-hwp.svg'
import fileMd from '../../../../shell/src/renderer/src/assets/file-md.svg'
import fileTxt from '../../../../shell/src/renderer/src/assets/file-txt.svg'
import fileVoice from '../../../../shell/src/renderer/src/assets/file-voice.svg'
import fileXlsx from '../../../../shell/src/renderer/src/assets/file-xlsx.svg'
import type { DocumentKind, MakeResult } from '../../shared/ipc'
import { noteLabels } from '../../shared/labels'
import { Button, Dialog } from '../components/controls'
import { useI18n, type StringKey } from '../i18n/locale'
import type { OpenNote } from '../note/open-note'
import { noteBytes } from './make'
import { Preview } from './Preview'

type Kind = DocumentKind | 'voicenote'
const KINDS: readonly [Kind, icon: string, name: StringKey][] = [
  ['hwp', fileHwp, 'kindHwp'],
  ['docx', fileDocx, 'kindWord'],
  ['xlsx', fileXlsx, 'kindExcel'],
  ['csv', fileXlsx, 'kindCsv'],
  ['md', fileMd, 'kindMarkdown'],
  ['txt', fileTxt, 'kindText'],
  ['srt', fileTxt, 'kindSubtitles'],
  ['voicenote', fileVoice, 'kindNote'],
]
const PARTS: readonly [keyof ExportChoice, StringKey][] = [
  ['speakers', 'partNames'],
  ['times', 'partTimes'],
  ['items', 'partItems'],
]
const hasText = ({ transcript }: VoiceNote): boolean => transcript.turns.length > 0

export function ExportDialog({
  open,
  title,
  readOnly,
  onMade,
  onClose,
}: {
  open: OpenNote
  title: string
  readOnly: boolean
  onMade(made: Extract<MakeResult, { ok: true }>): void
  onClose(): void
}): ReactElement {
  const { lang, t } = useI18n()
  // What the document is made of does not change under the question.
  const [note] = useState(open.note)
  const text = hasText(note)
  const [kind, setKind] = useState<Kind>(!text ? 'voicenote' : lang === 'ko' ? 'hwp' : 'docx')
  const [choice, setChoice] = useState<ExportChoice>({ speakers: true, times: true, items: false })
  const [sound, setSound] = useState(!text)
  const [making, setMaking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const labels = useMemo(() => ({ ...noteLabels(lang), title }), [lang, title])
  const { soundRemoved } = note.manifest

  /** A copy of the note always has names and times, and subtitles always have times. */
  const fixed = (part: keyof ExportChoice): boolean | null =>
    part === 'items'
      ? kind === 'srt'
        ? false
        : null
      : kind === 'voicenote' || (kind === 'srt' && part === 'times')
        ? true
        : null
  const shown: ExportChoice = {
    speakers: fixed('speakers') ?? choice.speakers,
    times: fixed('times') ?? choice.times,
    items: fixed('items') ?? choice.items,
  }
  const cannot = (which: Kind): boolean => (which === 'voicenote' ? readOnly : !text)

  const make = async () => {
    setMaking(true)
    setError(null)
    const failed = (): MakeResult => ({ ok: false, why: 'failed', error: t('makeFailed') })
    const result = await (
      kind === 'voicenote'
        ? window.voiceApi.makeCopy({
            note: open.edited(),
            choice: { sound: sound && !soundRemoved, items: shown.items },
          })
        : noteBytes(kind, note, labels, shown).then((bytes) =>
            window.voiceApi.makeDocument({ kind, title, bytes }),
          )
    ).catch(failed)
    setMaking(false)
    if (result.ok) onMade(result)
    else if (result.why === 'failed') setError(result.error)
  }

  return (
    <Dialog
      title={t('makeDocument')}
      wide
      onClose={() => !making && onClose()}
      buttons={
        <>
          <Button disabled={making} onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button
            kind="primary"
            first
            disabled={making || cannot(kind)}
            onClick={() => void make()}
          >
            {t(making ? 'making' : 'make')}
          </Button>
        </>
      }
    >
      <div className="vn-two">
        <div className="vn-group">
          <div className="vn-kinds" role="radiogroup" aria-label={t('documentKind')}>
            {KINDS.map(([which, icon, name]) => (
              <label key={which} data-on={kind === which || undefined}>
                <input
                  type="radio"
                  name="kind"
                  checked={kind === which}
                  disabled={making || cannot(which)}
                  onChange={() => setKind(which)}
                />
                <img src={icon} width={20} height={20} alt="" />
                {t(name)}
              </label>
            ))}
          </div>
          {!text && <p className="vn-cap">{t('onlyAsNote')}</p>}
          {kind === 'voicenote' && (
            <div className="vn-parts" role="radiogroup" aria-label={t('whatToSend')}>
              <span className="vn-cap">{t('whatToSend')}</span>
              {[false, true].map((withSound) => (
                <label key={String(withSound)}>
                  <input
                    type="radio"
                    name="sound"
                    checked={sound === withSound}
                    disabled={making || (withSound && soundRemoved)}
                    onChange={() => setSound(withSound)}
                  />
                  {t(withSound ? 'withSound' : 'onlyText')}
                </label>
              ))}
            </div>
          )}
          <div className="vn-parts" role="group" aria-label={t('whatToPutIn')}>
            <span className="vn-cap">{t('whatToPutIn')}</span>
            {PARTS.map(([part, name]) => (
              <label key={part}>
                <input
                  type="checkbox"
                  checked={shown[part]}
                  disabled={making || fixed(part) !== null}
                  onChange={(event) => setChoice({ ...choice, [part]: event.target.checked })}
                />
                {t(name)}
              </label>
            ))}
          </div>
        </div>
        <Preview note={note} labels={labels} choice={shown} kind={kind} />
      </div>
      {note.transcript.state !== 'done' && text && <p className="vn-cap">{t('onlySoFar')}</p>}
      {error && (
        <p className="vn-error" role="alert">
          {error}
        </p>
      )}
    </Dialog>
  )
}
