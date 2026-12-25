import type { zh } from './zh'

export const ko = {
  sectionDesc:
    '끈 편집기는 새 문서 목록에서 빠지고, 그 형식의 파일을 열 때 켤지 묻습니다. 열려 있는 문서는 닫히지 않습니다.',
  aiOffKeeps:
    'AI를 꺼도 로그인·키·스킬·설정은 지워지지 않고, 다시 켜면 그대로 돌아옵니다. 터미널 명령어와 MCP는 AI를 꺼도 그대로 동작합니다.',
  aiOffAsk: '돌고 있는 AI 작업 {count}개를 멈추고 끌까요?',
  aiOffStop: '멈추고 끄기',
  aiOffCancel: '취소',
  saveFailed: '바꾸지 못했습니다. 다시 해 보세요.',
  videoName: '영상 편집기',
  videoNone:
    '영상을 자르고 자막을 넣어 MP4로 저장합니다. 필요할 때만 추가하세요(약 {size}MB 받기).',
  videoOutdated:
    '이 버전에 맞는 파일을 다시 받아야 합니다(약 {size}MB). 만든 영상은 그대로 있습니다.',
  videoAdd: '추가',
  videoAddFile: '파일에서 추가…',
  videoUpdate: '업데이트',
  videoGetting: '받는 중 {percent}%',
  videoUnpacking: '설치하는 중 {percent}%',
  videoReady: '추가했습니다. 탭 줄의 +에서 새 영상을 만듭니다({size}MB 사용).',
  videoRemove: '지우기',
  videoRemoving: '지우는 중…',
  videoRemoveAsk: '영상 편집기를 지울까요? 만든 영상은 남습니다.',
  videoFailedDownload: '받지 못했습니다. 인터넷 연결을 확인하고 다시 눌러 주세요.',
  videoFailedFile: '이 버전에 맞는 파일이 아닙니다.',
  videoFailedDisk: '저장하지 못했습니다. 디스크의 남은 공간을 확인해 주세요.',
  videoFailedOpen: '열려 있는 영상 탭을 모두 닫은 뒤 지울 수 있습니다.',
  videoFailedRemove: '일부 파일을 지우지 못했습니다. 앱을 다시 켠 뒤 지워 보세요.',
} satisfies Record<keyof typeof zh, string>
