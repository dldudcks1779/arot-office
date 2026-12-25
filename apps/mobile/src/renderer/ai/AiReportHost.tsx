import { sendMobileAiReport } from '@genoffice/mobile-bridge/ai-bridge'
import type { MobileClient } from '@genoffice/mobile-bridge/transport'
import { feedbackOsLabel, useAppInfo } from '../home/help/feedback'
import { AiReportSheet } from './AiReportSheet'
import type { MobileCurrentModel } from './modelChoice'

export interface AiReportTarget {
  readonly answer: string
  readonly model: MobileCurrentModel | null
}

/** A self-hosted server's model name can be private, so only "custom" is named. */
export function reportModelLabel(model: MobileCurrentModel | null): string {
  if (!model) return ''
  if (model.provider === 'custom') return 'custom'
  return model.model ? `${model.provider} / ${model.model}` : model.provider
}

export interface AiReportHostProps {
  readonly client: MobileClient
  readonly target: AiReportTarget | null
  readonly onClose: () => void
}

export function AiReportHost({ client, target, onClose }: AiReportHostProps) {
  const info = useAppInfo(target ? client : null)
  if (!target) return null
  return (
    <AiReportSheet
      answer={target.answer}
      appVersion={info?.version ?? ''}
      os={info ? feedbackOsLabel(info) : ''}
      model={reportModelLabel(target.model)}
      onSend={(report) => sendMobileAiReport(client, report)}
      onClose={onClose}
    />
  )
}
