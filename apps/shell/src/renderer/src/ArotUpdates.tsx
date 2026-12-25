import { useEffect, useRef, useState } from 'react'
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
    disconnected: '',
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
    case 'disconnected':
      return '비공개 저장소를 연결하면 이 기기에서 자동 업데이트가 켜집니다.'
    case 'idle':
      return '자동 업데이트가 켜져 있습니다.'
    case 'checking':
      return 'GitHub에서 새 버전을 확인하고 있습니다.'
    case 'current':
      return '최신 버전입니다.'
    case 'downloading':
      return `${version} 설치 파일을 받고 있습니다.`
    case 'staging':
      return `${version} 설치를 준비하고 있습니다.`
    case 'ready':
      return `${version} 설치 준비가 끝났습니다. 앱을 종료하면 설치됩니다.`
    case 'error':
      return state.error || '업데이트를 확인하지 못했습니다. 잠시 후 다시 시도하세요.'
  }
}

export function ArotUpdates() {
  const api = window.aiOffice.arotUpdate
  const state = useUpdateState()
  const tokenInput = useRef<HTMLInputElement>(null)
  const [mode, setMode] = useState<'replace' | 'disconnect' | null>(null)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')

  async function run(command: () => Promise<void>, fallback: string) {
    setFailure('')
    setBusy(true)
    try {
      await command()
      setMode(null)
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
  const { phase, configured, mounted } = state
  const processing = phase === 'checking' || phase === 'downloading' || phase === 'staging'
  const ready = phase === 'ready'
  const showInput = !configured || mode === 'replace'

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
        {configured && !mounted && (
          <button
            className={ready ? 'set-btn primary' : 'set-btn'}
            disabled={processing || busy}
            onClick={() =>
              ready
                ? void run(
                    () => api.restart(),
                    '다시 시작하지 못했습니다. 앱을 종료한 뒤 다시 여세요.',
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
      <p>
        앱을 시작할 때와 이후 6시간마다 새 버전을 확인합니다. 설치 파일을 자동으로 받아 검증한 뒤
        앱을 정상 종료할 때 설치합니다.
      </p>
      {!mounted && (
        <>
          <h4>GitHub 연결</h4>
          {showInput ? (
            <form
              autoComplete="off"
              onSubmit={(event) => {
                event.preventDefault()
                const input = tokenInput.current
                if (!input || busy || processing) return
                const token = input.value.trim()
                input.value = ''
                if (!token.startsWith('github_pat_')) {
                  setFailure('GitHub에서 발급한 Fine-grained 토큰을 입력하세요.')
                  return
                }
                void run(
                  () => api.configure(token),
                  '연결하지 못했습니다. 토큰과 권한을 확인하세요.',
                )
              }}
            >
              <ol>
                <li>
                  <button
                    type="button"
                    className="update-link"
                    disabled={busy}
                    onClick={() =>
                      void api
                        .openTokenPage()
                        .catch(() => setFailure('브라우저를 열지 못했습니다.'))
                    }
                  >
                    GitHub에서 토큰 만들기
                  </button>
                  를 눌러 Fine-grained 토큰 발급 화면을 여세요.
                </li>
                <li>
                  <b>Only select repositories</b>에서 <b>dldudcks1779/arot-office</b>만 선택하세요.
                </li>
                <li>
                  <b>Contents</b> 권한을 <b>Read-only</b>로 설정하고 발급한 토큰을 붙여 넣으세요.
                </li>
              </ol>
              <div className="update-controls">
                <input
                  className="set-input"
                  type="password"
                  aria-label="GitHub 토큰"
                  placeholder="github_pat_…"
                  autoComplete="off"
                  spellCheck={false}
                  autoCapitalize="none"
                  required
                  disabled={busy || processing}
                  ref={tokenInput}
                />
                {configured && (
                  <button type="button" className="set-btn" onClick={() => setMode(null)}>
                    취소
                  </button>
                )}
                <button className="set-btn primary" disabled={busy || processing} type="submit">
                  연결하고 확인
                </button>
              </div>
              <p>토큰은 이 기기에 암호화해 저장합니다. 만료되면 새 토큰으로 교체하세요.</p>
            </form>
          ) : mode === 'disconnect' ? (
            <>
              <p>이 기기에 저장된 토큰을 삭제하고 자동 업데이트를 끌까요?</p>
              <div className="update-controls">
                <button className="set-btn" disabled={busy} onClick={() => setMode(null)}>
                  취소
                </button>
                <button
                  className="set-btn danger"
                  disabled={busy}
                  onClick={() => void run(() => api.disconnect(), '토큰을 삭제하지 못했습니다.')}
                >
                  토큰 삭제 및 연결 해제
                </button>
              </div>
            </>
          ) : (
            <>
              <p>dldudcks1779/arot-office · 토큰이 만료되면 새 토큰으로 교체하세요.</p>
              <div className="update-controls">
                <button
                  className="set-btn"
                  disabled={busy || processing || ready}
                  onClick={() => setMode('replace')}
                >
                  토큰 교체
                </button>
                <button className="set-btn" disabled={busy} onClick={() => setMode('disconnect')}>
                  연결 해제
                </button>
              </div>
            </>
          )}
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
