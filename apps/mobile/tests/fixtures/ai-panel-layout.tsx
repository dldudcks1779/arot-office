import '../../src/renderer/styles/mobile-tokens.css'
import React from 'react'
import { createRoot } from 'react-dom/client'
import type { AgentMessage } from '@genoffice/agent-core'
import { evaluateMobileAiSendGate } from '@genoffice/mobile-bridge/ai-bridge'
import type {
  MobileAiSettingsSnapshot,
  MobileChatGptStatus,
} from '@genoffice/mobile-bridge/transport'
import { MobileLocaleProvider } from '../../src/renderer/i18n'
import { Sheet } from '../../src/renderer/components/Sheet'
import { AiPanelHeader } from '../../src/renderer/components/AiPanelHeader'
import { AiSheetPanel, type AiSheetPanelProps } from '../../src/renderer/components/AiSheetPanel'

// A key provider that is configured: the send gate runs, so the composer is enabled.
const settings: MobileAiSettingsSnapshot = {
  selectedProvider: 'openrouter',
  modelByProvider: {},
  configuredProviders: { openrouter: { hasKey: true, models: [] } },
  chatgptVisible: false,
  subscriptionNoticeVersion: 0,
}
const chatgpt: MobileChatGptStatus = { state: 'signed-out' }

export interface DrawOptions {
  readonly mode: 'dock' | 'sheet'
  /** many messages, the read-only hint and a recovery notice with its button */
  readonly crowded: boolean
  /** the AI is on and nothing is connected yet */
  readonly unconnected?: boolean
  /** a question being answered: 'working' with steps, 'done' with a table and its row of actions */
  readonly talk?: 'working' | 'done'
  /** the title row folded, as with the keyboard up */
  readonly folded?: boolean
}

const noop = () => {}
const root = createRoot(document.getElementById('root')!)

const ANSWER = `직원은 모두 20명입니다. 부서별로는 이렇습니다.

| 부서 | 인원 |
|---|---|
| 교육팀 | 7 |
| 기획팀 | 5 |
| 총무팀 | 5 |
| 재무팀 | 2 |
| 홍보팀 | 1 |
| **합계** | **20** |

명단은 [명단!C2:C21](sheetnav://명단!C2:C21)에 있고, 같은 집계가 [부서별!A1:B6](sheetnav://부서별!A1:B6)에 이미 있습니다.`

function talkProps(talk: 'working' | 'done'): Partial<AiSheetPanelProps> {
  const working = talk === 'working'
  return {
    messages: [
      { role: 'user', text: '부서별 인원을 세어 표로 알려 줘' },
      ...(working ? [] : [{ role: 'assistant' as const, text: ANSWER }]),
    ],
    turns: [
      {
        runId: 1,
        messageIndex: 0,
        running: working,
        liveText: working ? ANSWER.slice(0, 80) : '',
        steps: [
          { name: 'read_sheet', summary: '명단 시트 읽음' },
          { name: 'read_sheet', summary: '부서별 시트 읽음' },
          ...(working ? [{ name: 'read_sheet', summary: '', running: true }] : []),
        ],
      },
    ],
    links: { scheme: 'sheetnav://', follow: () => true },
    streaming: working,
    spreadsheet: true,
    onAnswerAgain: noop,
    onReportAnswer: noop,
  }
}

const header = (
  <AiPanelHeader
    model={{ provider: 'upstage-free', model: '' }}
    busy={false}
    onOpenModelSheet={noop}
    onNewChat={noop}
  />
)

function panel(crowded: boolean, unconnected = false, talk?: 'working' | 'done') {
  const messages: AgentMessage[] = crowded
    ? Array.from({ length: 30 }, (_, i) => ({
        role: i % 2 === 0 ? ('user' as const) : ('assistant' as const),
        text: `message ${i} `.repeat(i % 2 === 0 ? 3 : 20),
      }))
    : []
  const props: AiSheetPanelProps = {
    aiEnabled: true,
    aiSettings: unconnected ? { ...settings, configuredProviders: {} } : settings,
    chatgptStatus: chatgpt,
    messages,
    streaming: false,
    canMutate: !crowded,
    autoSwitchedNotice: false,
    recoveryNotice: crowded ? 'connection-error' : null,
    onRetryLast: noop,
    currentModel: { provider: 'openrouter', model: 'test/model' },
    onOpenModelSheet: noop,
    onSend: noop,
    onStop: noop,
    onOpenSettings: noop,
    onAcknowledgeSubscriptionNotice: noop,
    onChatgptReconsent: noop,
    onChatgptReconnect: noop,
    onAddPhoto: noop,
    ...(talk ? talkProps(talk) : {}),
  }
  return <AiSheetPanel {...props} />
}

/** The editor shell's markup around the AI dock (EditorShell.tsx, wide screens). */
function Dock({ crowded }: { readonly crowded: boolean }) {
  return (
    <div className="mobile-shell mobile-shell-tablet">
      <header className="mobile-editor-header">
        <span className="mobile-header-title">doc</span>
      </header>
      <div className="mobile-workspace-row">
        <section className="mobile-editor-stage" />
        <aside className="mobile-tablet-ai-dock" data-testid="tablet-ai-dock">
          <header className="mobile-sheet-header">
            <div className="mobile-sheet-title-wrap">
              <h2 className="mobile-sheet-title">AI</h2>
            </div>
            {header}
            <button type="button" className="mobile-icon-btn" aria-label="close" />
          </header>
          {panel(crowded)}
        </aside>
      </div>
    </div>
  )
}

function draw({ mode, crowded, unconnected, talk, folded }: DrawOptions) {
  root.render(
    <MobileLocaleProvider lang="ko">
      {mode === 'dock' ? (
        <Dock crowded={crowded} />
      ) : (
        <div className="mobile-shell">
          <Sheet
            open
            title="AI 도우미"
            closeLabel="close"
            onClose={noop}
            headerContent={header}
            headerHidden={folded}
            testId="editor-ai-sheet"
          >
            {panel(crowded, unconnected, talk)}
          </Sheet>
        </div>
      )}
    </MobileLocaleProvider>,
  )
}

const gateKind = () => evaluateMobileAiSendGate(settings, chatgpt).kind

Object.assign(window, { draw, gateKind })
