import { useEffect, useState } from 'react'
import type { ArotUpdateState } from '../../shared/arot-update'

export function UpdateIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M8 1.5v8.8M4.5 7 8 10.5 11.5 7M2 10v3.5h12V10"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function useUpdateState() {
  const [state, setState] = useState<ArotUpdateState | null>()
  useEffect(() => {
    const api = window.aiOffice.arotUpdate
    if (!api) {
      setState(null)
      return
    }
    // A live event takes precedence over an earlier, still pending snapshot.
    let pending = true
    const unsubscribe = api.onChange((next) => {
      pending = false
      setState(next)
    })
    void api.get().then(
      (next) => pending && setState(next),
      () => pending && setState(null),
    )
    return () => {
      pending = false
      unsubscribe()
    }
  }, [])
  return state
}

export function UpdateStatusButton({ onClick }: { onClick: () => void }) {
  const state = useUpdateState()
  if (!state || state.mounted) return null
  const label = {
    downloading: '업데이트 받는 중',
    staging: '설치 준비 중',
    ready: '업데이트 준비 완료',
    error: '업데이트 확인 필요',
    checking: '',
    disabled: '',
    idle: '',
    current: '',
  }[state.phase]
  if (!label) return null
  return (
    <button className="office-update-status" title="업데이트 설정 열기" onClick={onClick}>
      <UpdateIcon />
      {label}
    </button>
  )
}

function describe(state: ArotUpdateState) {
  const version = state.availableVersion ?? '새 버전'
  switch (state.phase) {
    case 'disabled':
      return '자동 업데이트가 꺼져 있습니다. 지금 확인을 눌러 새 버전을 받을 수 있습니다.'
    case 'idle':
      return '자동 업데이트가 켜져 있습니다.'
    case 'checking':
      return '새 버전을 확인하고 있습니다.'
    case 'current':
      return '최신 버전입니다.'
    case 'downloading':
      return `${version} 설치 파일을 받고 있습니다.`
    case 'staging':
      return `${version} 설치를 준비하고 있습니다.`
    case 'ready':
      return state.enabled
        ? `${version} 설치 준비가 끝났습니다. 앱을 종료하면 설치됩니다.`
        : `${version} 설치 준비가 끝났습니다. ‘다시 시작 및 설치’를 눌러 적용하세요.`
    case 'error':
      return state.error || '업데이트를 확인하지 못했습니다. 잠시 후 다시 시도하세요.'
  }
}

export function ArotUpdates() {
  const api = window.aiOffice.arotUpdate
  const state = useUpdateState()
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')

  async function run(command: () => Promise<void>, fallback: string) {
    setFailure('')
    setBusy(true)
    try {
      await command()
    } catch {
      // Never render IPC exceptions. Only main's public state carries user-facing errors.
      setFailure(fallback)
    } finally {
      setBusy(false)
    }
  }

  if (!state) {
    return (
      <p role="status">
        {state === null
          ? '업데이트 설정을 불러올 수 없습니다. 앱을 다시 시작하세요.'
          : '업데이트 설정을 불러오고 있습니다.'}
      </p>
    )
  }
  const { phase, enabled, mounted } = state
  const processing = phase === 'checking' || phase === 'downloading' || phase === 'staging'
  const ready = phase === 'ready'

  return (
    <section className="office-updates" data-testid="arot-updates" lang="ko">
      <h3 className="set-pane-title">업데이트</h3>
      <div className="set-field">
        <div className="set-field-stack">
          <strong>현재 버전 {state.currentVersion}</strong>
          <div role="status" className={phase === 'error' || mounted ? 'update-error' : undefined}>
            {mounted
              ? '디스크 이미지에서 실행 중입니다. 앱을 응용 프로그램 폴더로 복사한 뒤 다시 여세요.'
              : describe(state)}
          </div>
        </div>
        {!mounted && (
          <button
            className={ready ? 'set-btn primary' : 'set-btn'}
            disabled={processing || busy}
            onClick={() =>
              ready
                ? void run(
                    () => api.restart(),
                    '다시 시작하지 못했습니다. 문서를 저장한 뒤 다시 시도하세요.',
                  )
                : void run(() => api.check(), '업데이트 확인을 시작하지 못했습니다.')
            }
          >
            {ready ? '다시 시작 및 설치' : '지금 확인'}
          </button>
        )}
      </div>
      {phase === 'downloading' && (
        <div className="update-controls">
          <progress aria-label="업데이트 다운로드" max={100} value={state.percent} />
          {state.percent != null && <span>{Math.round(state.percent)}%</span>}
        </div>
      )}
      {!mounted && (
        <>
          <div className="set-field">
            <div className="set-field-stack">
              <strong>자동 업데이트</strong>
              <div id="arot-update-schedule" className="set-field-desc">
                기본 설정은 켜짐입니다. 켜 두면 앱을 시작할 때와 이후 6시간마다 새 버전을 확인하고
                설치 파일을 받습니다.
              </div>
            </div>
            <button
              className="set-switch"
              role="switch"
              aria-label="자동 업데이트"
              aria-describedby="arot-update-schedule"
              aria-checked={enabled}
              disabled={busy}
              onClick={() =>
                void run(
                  () => api.setEnabled(!enabled),
                  '자동 업데이트 설정을 저장하지 못했습니다. 다시 시도하세요.',
                )
              }
            />
          </div>
          <p>
            {enabled
              ? '설치 파일을 검증한 뒤 앱을 종료할 때 설치합니다. 바로 설치하려면 문서를 저장하고 ‘다시 시작 및 설치’를 누르세요.'
              : '자동 업데이트를 끄면 앱을 종료해도 새 버전이 설치되지 않습니다. 직접 설치하려면 ‘지금 확인’을 누르고 다운로드가 끝난 뒤 ‘다시 시작 및 설치’를 선택하세요.'}
          </p>
        </>
      )}
      {failure && (
        <p role="alert" className="update-error">
          {failure}
        </p>
      )}
    </section>
  )
}
