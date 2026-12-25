import { useSyncExternalStore } from 'react'
import { DocTypeIcon } from '../../components/MobileIcons'
import { EmptyState, Spinner } from '../../ds'
import { useMobileLocale } from '../../i18n'
import { useAppInfo } from '../../settings/sections/settingsHooks'
import type { EditorWorkspaceProps } from '../editorKind'
import type { VoiceDocument } from './document'
import { NoteScreen } from './note/NoteScreen'
import { RecordScreen } from './record/RecordScreen'
import { StartScreen } from './start/StartScreen'
import { VoiceFrame } from './VoiceFrame'
import './voice.css'

export function VoiceWorkspace({
  doc,
  ...props
}: EditorWorkspaceProps & { readonly doc: VoiceDocument }) {
  const { t } = useMobileLocale()
  const { onBack } = props.frame
  const screen = useSyncExternalStore(doc.subscribe, doc.getScreen, doc.getScreen)
  const platform = useAppInfo(doc.host.client)?.platform ?? 'other'

  switch (screen.screen) {
    case 'start':
      return (
        <StartScreen
          doc={doc}
          service={doc.service}
          nothingRecorded={screen.nothingRecorded}
          onBack={onBack}
        />
      )
    case 'recording':
      return <RecordScreen service={doc.service} platform={platform} onBack={onBack} />
    case 'note':
      return <NoteScreen doc={doc} view={screen.view} platform={platform} {...props} />
    case 'opening':
      return (
        <VoiceFrame title={t('voiceKindLabel')} onBack={onBack}>
          <Spinner label={t('voiceOpening')} />
        </VoiceFrame>
      )
    case 'failed':
      return (
        <VoiceFrame title={t('voiceKindLabel')} onBack={onBack}>
          <EmptyState
            icon={<DocTypeIcon format="voicenote" size={32} />}
            title={t('voiceCannotOpen')}
            body={t(screen.why)}
            testId="voice-failed"
          />
        </VoiceFrame>
      )
  }
}
