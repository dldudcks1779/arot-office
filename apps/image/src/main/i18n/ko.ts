import type { zh } from './zh'

export const ko = {
  untitled: '제목 없는 이미지',
  dlgSaveTitle: '이미지 저장',
  btnSave: '저장',
  btnDontSave: '저장 안 함',
  btnCancel: '취소',
  closeUnsavedMsg: '이 이미지의 변경 내용을 저장할까요?',
  closeUnsavedDetail: '저장하지 않으면 바뀐 내용이 사라집니다.',
  flattenMsg: '투명한 부분이 흰색으로 바뀝니다. JPEG로 저장할까요?',
  flattenDetail: '투명한 부분을 남기려면 PNG나 WebP로 저장하세요.',
  failUnreadable: '파일을 읽을 수 없습니다.',
  failNotPicture: 'PNG, JPEG, WebP, GIF, BMP 이미지가 아닙니다.',
  photoFiles: '이미지',
  dlgPickPhotos: '사진 고르기',
  dlgPickFolder: '폴더 고르기',
  dlgPickSaveFolder: '저장할 곳 고르기',
  btnSaveHere: '여기에 저장',
  coveredFolder: '얼굴 가린 사진',
  convertedFolder: '바꾼 사진',
} satisfies Record<keyof typeof zh, string>
