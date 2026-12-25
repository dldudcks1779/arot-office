import type { zh } from './zh'

export const ko = {
  pdfDropPagesAdded: '{n}쪽을 넣고 파일에 저장했습니다',
  pdfDropSkipped: '넣지 못한 파일 {n}개',
  pdfDropNone: '끌어다 놓은 파일 중에 넣을 수 있는 PDF나 그림이 없습니다.',
  pdfDropPwBody: '"{name}"에 암호가 걸려 있습니다. 페이지를 넣으려면 암호를 입력하세요.',
  pdfDropPwSubmit: '넣기',
} satisfies Record<keyof typeof zh, string>
