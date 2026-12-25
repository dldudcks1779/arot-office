import type { zh } from './zh'

export const ko = {
  imagePagesAdded: '그림 {n}장을 페이지로 넣고 파일에 저장했습니다',
  imagePagesSkipped: '읽을 수 없는 그림 {n}장은 넣지 않았습니다',
  imagePagesNone:
    '끌어다 놓은 파일 중에 페이지로 넣을 수 있는 그림(JPG, PNG, WebP, GIF, BMP)이 없습니다.',
} satisfies Record<keyof typeof zh, string>
