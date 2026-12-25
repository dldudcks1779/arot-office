/** Who said this turn. Only this one changes; names are given in the list of speakers. */
import { setTurnSpeaker, setTurnToNewSpeaker } from '@genoffice/voice-note'
import { spokenTimes } from '../../../../../../voice/src/renderer/speakers/shares'
import { IconPlus } from '../../../components/MobileIcons'
import { Sheet } from '../../../components/Sheet'
import { Button, ChoiceGroup, iconPx } from '../../../ds'
import { useMobileLocale } from '../../../i18n'
import type { VoiceDocument } from '../document'
import { percentText } from '../format'
import { colorOf, Spot, type Person } from './people'

export function WhoSheet({
  doc,
  turn,
  people,
  onClose,
}: {
  readonly doc: VoiceDocument
  /** null: the sheet is closed */
  readonly turn: string | null
  readonly people: readonly Person[]
  readonly onClose: () => void
}) {
  const { lang, t } = useMobileLocale()
  const about = turn === null ? undefined : doc.turn(turn)
  // More may be known to speak while the rest is still written down.
  const listed = new Set(about ? doc.note.transcript.speakers.map(({ id }) => id) : [])
  const times = about ? spokenTimes(doc.note.transcript) : null
  const choose = (change: () => void) => {
    change()
    onClose()
  }
  return (
    <Sheet
      open={about !== undefined}
      title={t('voiceWhoSaid')}
      closeLabel={t('voiceClose')}
      onClose={onClose}
      initialDetent="auto"
      // The keyboard would come back over the text.
      returnFocus={false}
      testId="voice-who"
    >
      {about && (
        <div className="voice-sheet">
          {about.text && (
            <p className="voice-quote" dir="auto">
              {about.text}
            </p>
          )}
          <ChoiceGroup
            label={t('voiceWhoSaid')}
            tiles="list"
            activation="manual"
            value={about.speaker}
            onChange={(id) => choose(() => doc.edit(setTurnSpeaker(doc.note, about.id, id)))}
            options={people.flatMap(({ id, name }, i) =>
              listed.has(id)
                ? {
                    value: id,
                    icon: <Spot color={colorOf(i)} />,
                    label: (
                      <span className="voice-choice">
                        <bdi>{name}</bdi>
                        <span className="voice-caption">
                          {percentText(times?.get(id)?.share ?? 0, lang)}
                        </span>
                      </span>
                    ),
                    testId: `voice-who-${i}`,
                  }
                : [],
            )}
          />
          <Button
            wide
            icon={<IconPlus size={iconPx('m')} />}
            onClick={() => choose(() => doc.edit(setTurnToNewSpeaker(doc.note, about.id)))}
            data-testid="voice-who-new"
          >
            {t('voiceNewSpeaker')}
          </Button>
          <p className="voice-caption">{t('voiceOnlyThisTurn')}</p>
        </div>
      )}
    </Sheet>
  )
}
