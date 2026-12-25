import type { zh } from './zh'

export const ko = {
  recordingName: '녹음 {when}',
  noteFiles: '녹음 노트',
  dlgSaveTitle: '녹음 노트 저장',
  dlgPickModel: '받아쓰기 모델 파일 고르기',
  modelFiles: '받아쓰기 모델',
  dlgOpenSound: '오디오 파일 열기',
  soundFiles: '오디오 파일',
  allFiles: '모든 파일',

  dlgMakeTitle: '문서로 만들기',
  filesHwp: '한글 문서',
  filesWord: '워드 문서',
  filesExcel: '엑셀 문서',
  filesCsv: 'CSV',
  filesMarkdown: '마크다운',
  filesText: '텍스트',
  filesSubtitles: '자막',
  replaceMsg: '“{name}” 파일이 이미 있습니다. 바꿀까요?',
  replaceDetail: '바꾸면 지금 있는 파일의 내용이 사라집니다.',
  openNow: '그 파일은 지금 열려 있습니다. 다른 이름을 고르세요.',
  failMake: '만들지 못했습니다. 노트는 그대로 있습니다. 다른 이름이나 다른 자리로 다시 해 보세요.',

  btnSave: '저장',
  btnDontSave: '저장 안 함',
  btnCancel: '취소',
  btnLater: '나중에',
  btnDiscard: '버리기',
  btnDelete: '지우기',
  btnReplace: '바꾸기',
  btnKeepRecording: '계속 녹음',
  btnFinishAndClose: '녹음 마치고 닫기',
  btnSaveAs: '다른 이름으로 저장',
  btnTryAgain: '다시 시도',
  btnOk: '확인',

  closeUnsavedMsg: '“{name}”의 변경 내용을 저장할까요?',
  closeUnsavedDetail: '저장하지 않으면 고친 내용이 사라집니다. 받아쓴 글은 남습니다.',

  recordingMsg: '녹음하고 있습니다.',
  recordingTabDetail: '계속 녹음하면 탭만 닫힙니다. 탭 줄의 “녹음 중” 단추로 돌아올 수 있습니다.',
  recordingHideDetail: '계속 녹음하면 창만 숨깁니다. 시계 옆 아이콘을 누르면 창이 돌아옵니다.',
  recordingMinimizeDetail: '계속 녹음하면 창을 내려 둡니다.',

  noAnswerMsg:
    '녹음기가 답하지 않아 아직 마치지 못했습니다. 지금까지의 소리는 이 PC에 남아 있습니다. 잠시 뒤 다시 해 보세요.',
  endedUnsettledMsg: '녹음은 마쳤습니다. 소리는 이 PC의 저장하지 않은 녹음 목록에 있습니다.',

  settleMsg: '녹음을 저장할까요?',
  settleDetail: '[나중에]를 누르면 이 PC의 저장하지 않은 녹음 목록에 남습니다.',
  discardMsg: '이 녹음을 버릴까요?',
  discardDetail: '소리를 지웁니다. 되돌릴 수 없습니다.',
  discardAddedDetail: '방금 더한 녹음만 지웁니다. 원래 노트는 그대로 둡니다. 되돌릴 수 없습니다.',

  deleteMsg: '이 녹음을 지울까요?',
  deleteWithAddedDetail: '이어서 녹음한 것까지 모두 지웁니다. 되돌릴 수 없습니다.',
  deleteChangesMsg: '고친 글도 함께 없어집니다.',
  deleteChangesDetail:
    '이 녹음을 더한 노트 파일을 읽을 수 없어, 노트에서 고치고 저장하지 않은 글을 옮겨 두지 못했습니다. 그래도 지울까요?',
  deleteRefusedMsg: '탭에 열려 있거나 아직 확인하는 중이라 지우지 않았습니다.',

  changedMsg: '이 노트가 다른 곳에서 바뀌었습니다.',
  changedDetail:
    '두 내용을 모두 남기려고 지금 보이는 내용을 다른 이름으로 저장합니다. 원래 파일은 그대로 둡니다.',
  goneMsg: '이 노트의 파일이 없어졌습니다.',
  goneDetail: '옮겼거나 지웠을 수 있습니다. 지금 보이는 내용을 다른 이름으로 저장하세요.',
  notReplacedMsg:
    '여기서는 파일을 안전하게 바꿔 쓸 수 없습니다. 원래 파일은 그대로 두었습니다. 다른 이름이나 다른 자리에 저장하세요.',
  inUseMsg: '다른 프로그램이 이 파일을 쓰고 있어 저장하지 못했습니다.',
  inUseDetail:
    '그 프로그램에서 파일을 닫거나 잠시 기다린 뒤 다시 시도하세요. 원래 파일은 그대로입니다.',
  openElsewhere: '그 파일은 다른 탭에 열려 있습니다. 다른 이름을 고르세요.',

  updateHeldMsg: '녹음을 마치면 업데이트를 설치합니다.',

  failNotANote: '녹음 노트 파일이 아닙니다.',
  failTooLarge: '녹음 노트가 너무 커서 열 수 없습니다.',
  failUnreadable: '파일을 읽을 수 없습니다.',
  failGone: '이 녹음이 더는 없습니다.',
  failNoRecorder: '녹음 노트에 필요한 GenOffice의 부품이 없습니다. GenOffice를 다시 설치하세요.',
  failSave: '노트를 저장하지 못했습니다. 녹음은 이 PC에 그대로 있습니다.',
  failNoSpace: '디스크가 가득 찼습니다. 녹음은 이 PC에 그대로 있습니다.',
  failDeleteSound: '소리를 지우지 못했습니다.',

  trayRecording: '녹음 중',
  trayPaused: '녹음 잠시 멈춤',
  trayOpen: '녹음 화면 열기',
} satisfies Record<keyof typeof zh, string>
