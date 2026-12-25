import type { zh } from './zh'

export const ko = {
  homeRunSaveAsReceived: '받은 파일이라 저장하면 새 파일로 저장해요.',
  homeRunEditorOffTitle: '{name} 편집기가 꺼져 있어요',
  homeRunEditorOffBody: '켜면 이 파일을 열 수 있어요. 설정에서 언제든 다시 끌 수 있어요.',
  homeRunEditorOffConfirm: '켜고 열기',
  homeRunReceiveTitle: '받은 파일',
  homeRunReceiveCount: '파일 {count}개',
  homeRunReceiveClose: '받은 파일 닫기',
  homeRunReceiveOpen: '열기',
  homeRunReceivePdfOff: 'PDF 도구가 꺼져 있어요',
  homeRunReceivePdfOn: '켜고 계속',
  homeRunNext: '다음',
  homeRunSkip: '건너뛰기',
  homeHelpAccessTitle: '권한과 접근',
  homeAccessFiles: '파일',
  homeAccessFilesBody: '고른 파일, 다른 앱에서 받은 파일, 연결한 폴더 안의 파일만 열어요.',
  homeAccessFolders: '폴더',
  homeAccessFoldersBody: '[폴더] 탭에는 연결한 폴더만 보여요.',
  homeAccessCamera: '카메라',
  homeAccessCameraAndroid:
    '[문서]로 찍을 때는 Google 스캐너가 자기 화면에서 카메라를 써요. [책]을 처음 쓸 때 GenOffice가 카메라 권한을 물어요. 찍은 사진은 기기 밖으로 나가지 않아요.',
  homeAccessCameraIos:
    '문서를 스캔할 때 카메라를 써요. 처음 스캔할 때 iOS가 카메라 허용을 물을 수 있어요. 찍은 사진은 기기 밖으로 나가지 않아요.',
  homeAccessCameraBody: '문서를 스캔할 때 카메라를 써요.',
  homeAccessInternetBody:
    'AI를 쓰거나 인터넷 자료가 든 HTML을 열 때 인터넷에 연결해요. 새 버전이 나왔는지 앱 스토어에 물어보기도 해요. 설정에서 끌 수 있어요.',
  homeAccessInternetAndroid:
    'Android에서는 Google이 스캔·글자 인식에 필요한 파일을 내려받을 수 있고, 사용 기록과 진단 정보를 받아요. 스캔한 내용은 기기에 남아요.',
  homeAccessInternet: '인터넷',
  homeRunGuideLabel: '처음 안내',
  homeRunStart: '시작하기',
  homeRunTipEditButton: '고치려면 [편집]을 누르세요',
  homeRunTipFlowView: '화면에 맞춰 읽으려면 [{view}] 단추를 누르세요',
  homeRunTipFirstEdit: '복구 사본을 자동으로 만들어요. 원본은 [완료]를 누를 때 저장돼요',
  homeRunTipFirstKeyboard: '[Aa]로 글자 모양을 바꿔요',
  homeRunIntroTitle: 'GenOffice',
  homeRunIntroBody: '한글·Word·Excel·PowerPoint·PDF·마크다운 문서를 한 앱에서 열고 고쳐요.',
  homeRunDocsTitle: '이런 문서를 열어요',
  homeRunDocsOfficeTitle: '한글·Word·Excel·PowerPoint',
  homeRunDocsOfficeBody: '휴대폰에서 바로 읽고 고쳐요.',
  homeRunDocsPdfTitle: 'PDF 보기·편집·스캔',
  homeRunDocsPdfBody: '메모와 서명을 넣고, 종이 문서를 찍어 PDF로 만들어요.',
  homeRunDocsMoreTitle: '마크다운·마인드맵 등',
  homeRunDocsMoreBody: '텍스트·HTML·전자책(EPUB)도 열어요.',
  homeRunEditTitle: '고치고 저장해요',
  homeRunEditTextTitle: '글과 글자 모양',
  homeRunEditTextBody: '[편집]을 누르고 고쳐요. [Aa]로 글자 모양을 바꿔요.',
  homeRunEditTableTitle: '표',
  homeRunEditTableBody: '행과 열을 넣거나 지우고, 칸을 합치거나 나눠요.',
  homeRunEditSaveTitle: '저장',
  homeRunEditSaveBody:
    '[완료]를 누르면 원본에 저장해요. 고치는 동안에는 복구 사본을 따로 만들어 둬요.',
  homeRunFreeTitle: '무료로 써요',
  homeRunFreeAccount: '계정 없음',
  homeRunFreeAds: '광고 없음',
  homeRunFreePayment: '결제 없음',
  homeRunFreeBody:
    '앱 안에서 결제할 일이 없어요. AI는 처음엔 꺼져 있고, 켜면 쓰는 분의 구독이나 키로 돌아가요.',
  homeRunProgress: '{current} / {total}',
  homeAccessDevice: '기기 전체 문서',
  homeAccessDeviceBody:
    '허용하면 휴대폰의 문서를 저절로 찾아 [폴더] 탭의 "{section}"에 보여줘요. 파일은 열 때만 읽고, 찾은 목록은 기기 밖으로 보내지 않아요.',
  homeAccessDeviceNote:
    '[허용하기]를 누르면 Android 설정 화면이 열려요. 허용하지 않아도 앱을 쓸 수 있어요.',
  homeAccessDeviceAllow: '허용하기',
  homeAccessDeviceGranted: '허용됨',
  homeAccessFilesBodyDevice:
    '고른 파일, 다른 앱에서 받은 파일, 연결한 폴더 안의 파일을 열어요. 기기 전체 문서를 허용하면 휴대폰의 문서도 찾아요.',
  homeAccessFoldersBodyDevice:
    '[폴더] 탭에는 연결한 폴더가 보여요. 기기 전체 문서를 허용하면 "{section}"도 보여요.',
  homeRunPermTitle: '문서를 찾을 수 있게 해 주세요',
  homeRunPermSub: '허용하지 않아도 앱을 쓸 수 있어요.',
  homeRunPermOptional: '선택',
  homeRunPermDeviceBody:
    '휴대폰의 한글·Word·Excel·PDF 문서를 [폴더] 탭의 "{section}"에 모아요. 기기 밖으로는 보내지 않아요.',
  homeRunPermFolderBody: '자주 쓰는 폴더를 [폴더] 탭에 두고 바로 열어요.',
  homeRunPermMore:
    '카메라와 인터넷을 언제 쓰는지는 {settings} > {help} > [{access}]에서 볼 수 있어요.',
} as const satisfies Record<keyof typeof zh, string>
