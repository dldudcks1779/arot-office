import type { zh } from './zh'

export const ko = {
  scanHomeActionDocument: '문서',
  scanHomeActionBook: '책',
  scanHomeActionPhotos: '사진에서 가져오기',
  scanHomeDraftsHeading: '찍던 묶음',
  scanHomeDraftPages: '{n}쪽',
  scanHomeDraftExported: '내보냄',
  scanHomeDraftMenu: '{name} 메뉴',
  scanHomeDraftDelete: '지우기',
  scanHomeDraftDeleteConfirm: '"{name}" 묶음을 영구적으로 지울까요? 되돌릴 수 없어요.',
  scanHomeDraftDeletedToast: '묶음을 지웠습니다.',
  scanHomeEmptyTitle: '찍던 묶음이 없어요.',
  scanHomeEmptyBody: '위에서 문서 스캔을 시작하거나 사진을 가져오면 여기에 남아요.',
  scanHomeMlKitDeclinedHint:
    'Google 스캐너 안내를 거절해 문서 스캔은 사진 가져오기로, 글자 인식은 꺼진 상태로 동작해요.',
  scanStorageTitle: '찍던 묶음',
  scanStorageSummary: '{count}개 · {size}',
  scanStorageDeleteAll: '모두 지우기',
  scanStorageDeleteAllAria: '찍던 묶음 모두 지우기',
  scanStorageDeleteAllTitle: '찍던 묶음을 모두 지울까요?',
  scanStorageDeleteAllBody:
    '저장된 스캔 묶음 {count}개({size})를 영구적으로 지워요. 되돌릴 수 없어요.',
  scanShortcutDisabledToast: '설정에서 PDF 도구를 켜면 문서 스캔을 쓸 수 있어요.',
  scanHomeDraftDeleteBusy: '열려 있거나 촬영 중인 묶음은 지울 수 없어요.',
  scanStorageDeleteAllPartial: '{size} 비웠어요. 사용 중인 묶음 {remaining}개는 남겼어요.',
  scanStorageDeleteAllBusy: '사용 중인 묶음 {remaining}개는 지울 수 없어요.',
} as const satisfies Record<keyof typeof zh, string>
