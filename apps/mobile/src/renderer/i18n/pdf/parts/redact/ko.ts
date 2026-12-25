import type { zh } from './zh'

export const ko = {
  pdfRedactTitle: '영구 가림',
  pdfRedactModeGroup: '가림 방식',
  pdfRedactModeText: '글자',
  pdfRedactModeRect: '사각형',
  pdfRedactModeFind: '찾기',
  pdfRedactCount: '{count}곳 표시',
  pdfRedactCountEmpty: '표시 없음',
  pdfRedactClearAll: '모두 지우기',
  pdfRedactApply: '적용',
  pdfRedactClose: '영구 가림 닫기',
  pdfRedactMarkAction: '가림 표시',
  pdfRedactDeleteMark: '표시 삭제',
  pdfRedactMarkLabel: '영구 가림 표시 {index}',
  pdfRedactResizeCorner: '가림 영역 크기 조절',
  pdfRedactTooSmall: '가릴 영역을 조금 더 크게 그려 주세요.',
  pdfRedactNoTextOnPage: '이 쪽에는 고를 수 있는 글자가 없어요. 사각형으로 그려 가려 주세요.',
  pdfRedactCapReached:
    '한 번에 최대 500곳까지 적용할 수 있어요. 앞 500곳을 먼저 표시하고 적용한 뒤 나머지를 이어서 가릴 수 있습니다.',
  pdfRedactStructureBlocked:
    '영구 가림 표시가 남아 있는 동안에는 쪽 구성을 바꿀 수 없어요. 가림을 적용하거나 지운 뒤 진행해 주세요.',
  pdfRedactFindTitle: '찾아서 모두 가리기',
  pdfRedactFindPlaceholder: '가릴 글자 입력',
  pdfRedactFindRun: '찾기',
  pdfRedactFindMatchCase: '대소문자 구분',
  pdfRedactFindWholeWord: '단어 단위',
  pdfRedactFindScanning: '문서 찾는 중… ({scanned}/{total}쪽)',
  pdfRedactFindStop: '멈추기',
  pdfRedactFindEmptyQuery: '가릴 글자를 입력해 문서 전체에서 찾아보세요.',
  pdfRedactFindNoHits: '일치하는 글자를 찾지 못했어요.',
  pdfRedactFindNoTextLayer:
    '이 문서는 글자 정보가 없어 찾을 수 없어요. 사각형으로 직접 그려 가려 주세요.',
  pdfRedactFindSwitchRect: '사각형으로 가리기',
  pdfRedactFindPageHeader: '{page}쪽',
  pdfRedactFindSelectAll: '모두 선택',
  pdfRedactFindMarkSelected: '선택한 {count}곳 표시',
  pdfRedactFindMarkAll: '모두 표시 ({count}곳)',
  pdfRedactSaveFirstTitle: '다른 편집을 먼저 저장할까요?',
  pdfRedactSaveFirstBody: '영구 가림을 적용하기 전에 고쳐 둔 다른 내용을 먼저 저장해야 합니다.',
  pdfRedactSaveFirstConfirm: '먼저 저장하고 계속',
  pdfRedactConfirmTitle: '영구 가림 적용',
  pdfRedactConfirmSummary: '{pages}쪽에서 {count}곳의 내용을 영구적으로 지웁니다.',
  pdfRedactConfirmIrreversible:
    '적용하면 가린 영역의 글자·그림·주석이 파일에서 실제로 지워져 되살릴 수 없습니다.',
  pdfRedactConfirmResidualGeneral:
    '문서 제목·작성자 같은 문서 정보, 목차, 첨부 파일의 글자는 영역 가림으로 지워지지 않습니다.',
  pdfRedactConfirmResidualFound: '주의: {channels}에 “{term}”이 남아 있어요.',
  pdfRedactConfirmAttachments:
    '이 문서에는 첨부 파일 {count}개가 들어 있으며 영역 가림으로 지워지지 않습니다.',
  pdfRedactConfirmSaveNew: '원본 파일은 그대로 두고 새 파일({name})로 저장한 뒤 그 파일을 엽니다.',
  pdfRedactConfirmSaveInPlace:
    '이 가림 사본에 이어서 바로 반영합니다. 적용하면 되살릴 수 없습니다.',
  pdfRedactConfirmApply: '영구 가림 적용',
  pdfRedactChannelTitle: '문서 제목',
  pdfRedactChannelAuthor: '작성자',
  pdfRedactChannelSubject: '주제',
  pdfRedactChannelKeywords: '키워드',
  pdfRedactChannelCreator: '만든 앱',
  pdfRedactChannelProducer: '생성 도구',
  pdfRedactChannelXmp: 'XMP 메타데이터',
  pdfRedactChannelOutline: '목차',
  pdfRedactProgressTitle: '영구 가림 적용 중',
  pdfRedactStageChecking: '파일 확인 중…',
  pdfRedactStageApplying: '영구 가림 적용 중…',
  pdfRedactStageSaving: '저장 중…',
  pdfRedactAppliedNew: '영구 가림을 적용해 새 파일로 저장했습니다.',
  pdfRedactAppliedCopy: '영구 가림을 이 사본에 반영했습니다.',
  pdfRedactErrFormField:
    '양식 입력란 위에는 영구 가림을 할 수 없어요. [⋯] › 다른 이름으로 저장 › “페이지에 굽기” 사본을 만든 뒤 가려 주세요.',
  pdfRedactErrSharedImage: '여러 곳에 함께 쓰이는 그림 위에는 안전을 위해 영구 가림을 막고 있어요.',
  pdfRedactErrFormXObject: '특수 그림 묶음 안의 내용은 안전하게 지울 수 없어 영구 가림을 멈췄어요.',
  pdfRedactErrOom:
    '기기 메모리가 부족해 처리하지 못했어요. 다른 앱을 닫거나 가릴 영역을 나누어 다시 시도해 주세요.',
  pdfRedactErrFailed:
    '영구 가림을 적용하지 못했습니다. 원본 파일과 가림 표시는 그대로 남아 있습니다.',
  pdfRedactErrSameTarget: '원본 파일은 덮어쓸 수 없어요. 다른 이름으로 저장해 주세요.',
  pdfRedactSaveStructureFirst:
    '쪽 구성을 바꾼 내용이 남아 있어요. 먼저 저장한 뒤 영구 가림을 시작해 주세요.',
  pdfRedactMarksClearedAfterStructureSave:
    '쪽 구성이 바뀌어 기존 가림 표시를 비웠어요. 바뀐 쪽에서 다시 표시해 주세요.',
  pdfRedactFindSkipped:
    '자동으로 영역을 잡지 못한 {count}곳은 목록에서 뺐어요. 사각형으로 직접 가려 주세요.',
  pdfRedactPostCheckResidual:
    '주의: 적용한 쪽에 가릴 글자(“{terms}”)가 아직 남아 있어요. 사각형으로 직접 확인해 주세요.',
  pdfRedactLeaveTitle: '가림 표시를 버리고 나갈까요?',
  pdfRedactLeaveBody:
    '적용하지 않은 영구 가림 표시가 {count}곳 있어요. 적용하지 않고 나가면 가려지지 않은 원문이 그대로 남습니다.',
  pdfRedactLeaveContinue: '계속 표시하기',
  pdfRedactLeaveDiscard: '표시 버리고 나가기',
} as const satisfies Record<keyof typeof zh, string>
