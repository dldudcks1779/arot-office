import { createI18n, defineStrings } from '@genoffice/i18n'

/**
 * Text the main process shows for Google Drive: the page the browser shows
 * after the Google sign-in, and the dialogs about saving back to Drive.
 * `zh` defines the key set.
 */
const zh = {
  pageDoneTitle: 'Google 云端硬盘已连接',
  pageDoneBody: '可以关闭此标签页并返回 GenOffice。',
  pageFailedTitle: '未能连接 Google 云端硬盘',
  pageFailedBody: '请返回 GenOffice 后重试。',
  dialogTitle: 'Google 云端硬盘',
  askChanged: '打开“{name}”之后，它在 Google 云端硬盘中被更改了。',
  askReadOnly: '你无权在 Google 云端硬盘中编辑“{name}”。',
  askGone: '“{name}”已不在 Google 云端硬盘中，或此账号无法访问它。',
  askDetail: '你的更改已保存在这台电脑上。要如何处理云端硬盘中的文件？',
  btnOverwrite: '覆盖云端硬盘中的文件',
  btnCopy: '另存副本到云端硬盘',
  btnLocal: '只保存在这台电脑上',
  copySuffix: '副本',
  noticeOfficeCopy:
    '“{name}”是 Google 文档，因此保持原样。你的更改已作为“{copyName}”保存到 Google 云端硬盘。',
  noticeCopy: '你的更改已作为“{copyName}”保存到 Google 云端硬盘。',
  noticeUploadFailed:
    '“{name}”未能上传到 Google 云端硬盘。更改已保存在这台电脑上，应用会再次尝试上传。',
  pagePickedTitle: '已选择文件',
  pagePickedBody: '可以关闭此标签页并返回 GenOffice。',
  freeAiDocRefusal:
    '免费 AI 连接可能会用收到的内容进行训练，因此不会向其发送云端硬盘文件。请先选择其他 AI',
  solarFreeDocRefusal:
    'Solar Free 的数据使用同意开启期间，不会向其发送 Google 云端硬盘文件。请在 设置 → AI 中关闭同意，或选择其他 AI',
  ok: '确定',
}

type Keys = Record<keyof typeof zh, string>

export const DRIVE_MAIN_STRINGS = defineStrings({
  zh,
  en: {
    pageDoneTitle: 'Google Drive is connected',
    pageDoneBody: 'You can close this tab and go back to GenOffice.',
    pageFailedTitle: 'Google Drive was not connected',
    pageFailedBody: 'Go back to GenOffice and try again.',
    dialogTitle: 'Google Drive',
    askChanged: '“{name}” was changed in Google Drive after you opened it.',
    askReadOnly: 'You can’t edit “{name}” in Google Drive.',
    askGone: '“{name}” is no longer in Google Drive, or this account can’t see it.',
    askDetail: 'Your changes are saved on this PC. What should happen in Drive?',
    btnOverwrite: 'Overwrite it in Drive',
    btnCopy: 'Save a copy to Drive',
    btnLocal: 'Keep on this PC only',
    copySuffix: 'copy',
    noticeOfficeCopy:
      '“{name}” is a Google document, so it was left as it is. Your changes were saved to Google Drive as “{copyName}”.',
    noticeCopy: 'Your changes were saved to Google Drive as “{copyName}”.',
    noticeUploadFailed:
      '“{name}” could not be uploaded to Google Drive. Your changes are saved on this PC, and the app will try again.',
    pagePickedTitle: 'Files chosen',
    pagePickedBody: 'You can close this tab and go back to GenOffice.',
    freeAiDocRefusal:
      'Drive files are not given to a free AI connection, which may train on them. Choose another AI first',
    solarFreeDocRefusal:
      'While the data-use consent for Solar Free is on, Google Drive files are not sent to it. Turn the consent off in Settings → AI, or choose another AI',
    ok: 'OK',
  } satisfies Keys,
  ja: {
    pageDoneTitle: 'Google ドライブに接続しました',
    pageDoneBody: 'このタブを閉じて GenOffice に戻ってください。',
    pageFailedTitle: 'Google ドライブに接続できませんでした',
    pageFailedBody: 'GenOffice に戻ってもう一度お試しください。',
    dialogTitle: 'Google ドライブ',
    askChanged: '「{name}」は開いた後に Google ドライブで変更されました。',
    askReadOnly: 'Google ドライブで「{name}」を編集する権限がありません。',
    askGone: '「{name}」は Google ドライブにないか、このアカウントでは表示できません。',
    askDetail: '変更はこの PC に保存されています。ドライブではどうしますか？',
    btnOverwrite: 'ドライブのファイルを上書き',
    btnCopy: 'コピーをドライブに保存',
    btnLocal: 'この PC にだけ保存',
    copySuffix: 'コピー',
    noticeOfficeCopy:
      '「{name}」は Google ドキュメントなので、そのまま残しました。変更は Google ドライブに「{copyName}」として保存しました。',
    noticeCopy: '変更を Google ドライブに「{copyName}」として保存しました。',
    noticeUploadFailed:
      '「{name}」を Google ドライブにアップロードできませんでした。変更はこの PC に保存されており、アプリが再度アップロードを試みます。',
    pagePickedTitle: 'ファイルを選びました',
    pagePickedBody: 'このタブを閉じて GenOffice に戻ってください。',
    freeAiDocRefusal:
      '無料の AI 接続は受け取った内容を学習に使うことがあるため、ドライブのファイルは送りません。先に別の AI を選んでください',
    solarFreeDocRefusal:
      'Solar Free のデータ活用への同意がオンの間は、Google ドライブのファイルを Solar Free に送りません。設定 → AI で同意をオフにするか、別の AI を選んでください',
    ok: 'OK',
  } satisfies Keys,
  ko: {
    pageDoneTitle: 'Google 드라이브를 연결했습니다',
    pageDoneBody: '이 탭을 닫고 GenOffice로 돌아가세요.',
    pageFailedTitle: 'Google 드라이브를 연결하지 못했습니다',
    pageFailedBody: 'GenOffice로 돌아가 다시 시도하세요.',
    dialogTitle: 'Google 드라이브',
    askChanged: '“{name}”을(를) 연 뒤에 Google 드라이브에서 누군가 고쳤습니다.',
    askReadOnly: 'Google 드라이브에서 “{name}”을(를) 고칠 권한이 없습니다.',
    askGone: '“{name}”이(가) Google 드라이브에 없거나, 이 계정으로는 볼 수 없습니다.',
    askDetail: '고친 내용은 이 PC에 저장돼 있습니다. 드라이브는 어떻게 할까요?',
    btnOverwrite: '드라이브의 파일 덮어쓰기',
    btnCopy: '드라이브에 사본으로 저장',
    btnLocal: '이 PC에만 저장',
    copySuffix: '사본',
    noticeOfficeCopy:
      '“{name}”은(는) Google 문서라서 그대로 두었습니다. 고친 내용은 Google 드라이브에 “{copyName}”(으)로 저장했습니다.',
    noticeCopy: '고친 내용을 Google 드라이브에 “{copyName}”(으)로 저장했습니다.',
    noticeUploadFailed:
      '“{name}”을(를) Google 드라이브에 올리지 못했습니다. 고친 내용은 이 PC에 저장돼 있고, 앱이 다시 올려 봅니다.',
    pagePickedTitle: '파일을 골랐습니다',
    pagePickedBody: '이 탭을 닫고 GenOffice로 돌아가세요.',
    freeAiDocRefusal:
      '무료 AI 연결은 받은 내용을 학습에 쓸 수 있어 드라이브 파일을 보내지 않습니다. 다른 AI를 먼저 고르세요',
    solarFreeDocRefusal:
      'Solar Free의 데이터 활용 동의를 켠 동안에는 Google 드라이브 파일을 Solar Free로 보내지 않습니다. 설정 → AI에서 동의를 끄거나 다른 AI를 고르세요',
    ok: '확인',
  } satisfies Keys,
  fr: {
    pageDoneTitle: 'Google Drive est connecté',
    pageDoneBody: 'Vous pouvez fermer cet onglet et revenir à GenOffice.',
    pageFailedTitle: "Google Drive n'a pas été connecté",
    pageFailedBody: 'Revenez à GenOffice et réessayez.',
    dialogTitle: 'Google Drive',
    askChanged: '« {name} » a été modifié dans Google Drive après son ouverture.',
    askReadOnly: 'Vous ne pouvez pas modifier « {name} » dans Google Drive.',
    askGone: "« {name} » n'est plus dans Google Drive, ou ce compte ne peut pas le voir.",
    askDetail: 'Vos modifications sont enregistrées sur ce PC. Que faire dans Drive ?',
    btnOverwrite: 'Le remplacer dans Drive',
    btnCopy: 'Enregistrer une copie dans Drive',
    btnLocal: 'Garder sur ce PC uniquement',
    copySuffix: 'copie',
    noticeOfficeCopy:
      '« {name} » est un document Google, il a donc été laissé tel quel. Vos modifications ont été enregistrées dans Google Drive sous « {copyName} ».',
    noticeCopy: 'Vos modifications ont été enregistrées dans Google Drive sous « {copyName} ».',
    noticeUploadFailed:
      "« {name} » n'a pas pu être envoyé vers Google Drive. Vos modifications sont enregistrées sur ce PC et l'application réessaiera.",
    pagePickedTitle: 'Fichiers choisis',
    pagePickedBody: 'Vous pouvez fermer cet onglet et revenir à GenOffice.',
    freeAiDocRefusal:
      'Les fichiers Drive ne sont pas transmis à une connexion d’IA gratuite, qui peut s’en servir pour l’entraînement. Choisissez d’abord une autre IA',
    solarFreeDocRefusal:
      'Tant que le consentement à l’utilisation des données de Solar Free est activé, les fichiers Google Drive ne lui sont pas envoyés. Désactivez ce consentement dans Paramètres → IA, ou choisissez une autre IA',
    ok: 'OK',
  } satisfies Keys,
  de: {
    pageDoneTitle: 'Google Drive ist verbunden',
    pageDoneBody: 'Sie können diesen Tab schließen und zu GenOffice zurückkehren.',
    pageFailedTitle: 'Google Drive wurde nicht verbunden',
    pageFailedBody: 'Kehren Sie zu GenOffice zurück und versuchen Sie es erneut.',
    dialogTitle: 'Google Drive',
    askChanged: '„{name}“ wurde nach dem Öffnen in Google Drive geändert.',
    askReadOnly: 'Sie dürfen „{name}“ in Google Drive nicht bearbeiten.',
    askGone:
      '„{name}“ ist nicht mehr in Google Drive, oder dieses Konto kann die Datei nicht sehen.',
    askDetail: 'Ihre Änderungen sind auf diesem PC gespeichert. Was soll in Drive geschehen?',
    btnOverwrite: 'In Drive überschreiben',
    btnCopy: 'Kopie in Drive speichern',
    btnLocal: 'Nur auf diesem PC behalten',
    copySuffix: 'Kopie',
    noticeOfficeCopy:
      '„{name}“ ist ein Google-Dokument und wurde daher nicht verändert. Ihre Änderungen wurden in Google Drive als „{copyName}“ gespeichert.',
    noticeCopy: 'Ihre Änderungen wurden in Google Drive als „{copyName}“ gespeichert.',
    noticeUploadFailed:
      '„{name}“ konnte nicht in Google Drive hochgeladen werden. Ihre Änderungen sind auf diesem PC gespeichert, und die App versucht es erneut.',
    pagePickedTitle: 'Dateien ausgewählt',
    pagePickedBody: 'Sie können diesen Tab schließen und zu GenOffice zurückkehren.',
    freeAiDocRefusal:
      'Drive-Dateien gehen nicht an eine kostenlose KI-Verbindung, die damit trainieren kann. Wählen Sie zuerst eine andere KI',
    solarFreeDocRefusal:
      'Solange die Einwilligung zur Datennutzung für Solar Free eingeschaltet ist, werden Google-Drive-Dateien nicht an Solar Free gesendet. Schalten Sie die Einwilligung unter Einstellungen → KI aus oder wählen Sie eine andere KI',
    ok: 'OK',
  } satisfies Keys,
  es: {
    pageDoneTitle: 'Google Drive está conectado',
    pageDoneBody: 'Puedes cerrar esta pestaña y volver a GenOffice.',
    pageFailedTitle: 'No se conectó Google Drive',
    pageFailedBody: 'Vuelve a GenOffice e inténtalo de nuevo.',
    dialogTitle: 'Google Drive',
    askChanged: '«{name}» se modificó en Google Drive después de que lo abrieras.',
    askReadOnly: 'No puedes editar «{name}» en Google Drive.',
    askGone: '«{name}» ya no está en Google Drive o esta cuenta no puede verlo.',
    askDetail: 'Tus cambios están guardados en este PC. ¿Qué hacemos en Drive?',
    btnOverwrite: 'Sobrescribirlo en Drive',
    btnCopy: 'Guardar una copia en Drive',
    btnLocal: 'Mantener solo en este PC',
    copySuffix: 'copia',
    noticeOfficeCopy:
      '«{name}» es un documento de Google, así que se dejó como estaba. Tus cambios se guardaron en Google Drive como «{copyName}».',
    noticeCopy: 'Tus cambios se guardaron en Google Drive como «{copyName}».',
    noticeUploadFailed:
      'No se pudo subir «{name}» a Google Drive. Tus cambios están guardados en este PC y la aplicación lo volverá a intentar.',
    pagePickedTitle: 'Archivos elegidos',
    pagePickedBody: 'Puedes cerrar esta pestaña y volver a GenOffice.',
    freeAiDocRefusal:
      'Los archivos de Drive no se envían a una conexión de IA gratuita, que puede entrenar con ellos. Elige otra IA primero',
    solarFreeDocRefusal:
      'Mientras el consentimiento de uso de datos de Solar Free esté activado, los archivos de Google Drive no se le envían. Desactiva el consentimiento en Configuración → IA o elige otra IA',
    ok: 'Aceptar',
  } satisfies Keys,
  th: {
    pageDoneTitle: 'เชื่อมต่อ Google ไดรฟ์แล้ว',
    pageDoneBody: 'ปิดแท็บนี้แล้วกลับไปที่ GenOffice ได้เลย',
    pageFailedTitle: 'ไม่ได้เชื่อมต่อ Google ไดรฟ์',
    pageFailedBody: 'กลับไปที่ GenOffice แล้วลองอีกครั้ง',
    dialogTitle: 'Google ไดรฟ์',
    askChanged: '“{name}” ถูกแก้ไขใน Google ไดรฟ์หลังจากที่คุณเปิด',
    askReadOnly: 'คุณไม่มีสิทธิ์แก้ไข “{name}” ใน Google ไดรฟ์',
    askGone: '“{name}” ไม่อยู่ใน Google ไดรฟ์แล้ว หรือบัญชีนี้มองไม่เห็นไฟล์',
    askDetail: 'การแก้ไขของคุณบันทึกไว้ในพีซีเครื่องนี้แล้ว จะให้ทำอย่างไรกับไดรฟ์',
    btnOverwrite: 'เขียนทับในไดรฟ์',
    btnCopy: 'บันทึกสำเนาลงไดรฟ์',
    btnLocal: 'เก็บไว้ในพีซีเครื่องนี้เท่านั้น',
    copySuffix: 'สำเนา',
    noticeOfficeCopy:
      '“{name}” เป็นเอกสาร Google จึงไม่ได้แก้ไขต้นฉบับ การแก้ไขของคุณบันทึกลง Google ไดรฟ์เป็น “{copyName}” แล้ว',
    noticeCopy: 'บันทึกการแก้ไขของคุณลง Google ไดรฟ์เป็น “{copyName}” แล้ว',
    noticeUploadFailed:
      'อัปโหลด “{name}” ไปยัง Google ไดรฟ์ไม่สำเร็จ การแก้ไขบันทึกไว้ในพีซีเครื่องนี้แล้ว และแอปจะลองอีกครั้ง',
    pagePickedTitle: 'เลือกไฟล์แล้ว',
    pagePickedBody: 'ปิดแท็บนี้แล้วกลับไปที่ GenOffice ได้เลย',
    freeAiDocRefusal:
      'จะไม่ส่งไฟล์ในไดรฟ์ไปยังการเชื่อมต่อ AI ฟรี เพราะอาจนำไปฝึกโมเดล โปรดเลือก AI อื่นก่อน',
    solarFreeDocRefusal:
      'ระหว่างที่เปิดความยินยอมให้ใช้ข้อมูลของ Solar Free จะไม่ส่งไฟล์ Google ไดรฟ์ไปยัง Solar Free ปิดความยินยอมใน การตั้งค่า → AI หรือเลือก AI อื่น',
    ok: 'ตกลง',
  } satisfies Keys,
  id: {
    pageDoneTitle: 'Google Drive tersambung',
    pageDoneBody: 'Anda dapat menutup tab ini dan kembali ke GenOffice.',
    pageFailedTitle: 'Google Drive tidak tersambung',
    pageFailedBody: 'Kembali ke GenOffice dan coba lagi.',
    dialogTitle: 'Google Drive',
    askChanged: '“{name}” diubah di Google Drive setelah Anda membukanya.',
    askReadOnly: 'Anda tidak dapat mengedit “{name}” di Google Drive.',
    askGone: '“{name}” sudah tidak ada di Google Drive, atau akun ini tidak dapat melihatnya.',
    askDetail: 'Perubahan Anda tersimpan di PC ini. Apa yang harus dilakukan di Drive?',
    btnOverwrite: 'Timpa di Drive',
    btnCopy: 'Simpan salinan ke Drive',
    btnLocal: 'Simpan di PC ini saja',
    copySuffix: 'salinan',
    noticeOfficeCopy:
      '“{name}” adalah dokumen Google, jadi dibiarkan apa adanya. Perubahan Anda disimpan ke Google Drive sebagai “{copyName}”.',
    noticeCopy: 'Perubahan Anda disimpan ke Google Drive sebagai “{copyName}”.',
    noticeUploadFailed:
      '“{name}” tidak dapat diunggah ke Google Drive. Perubahan Anda tersimpan di PC ini, dan aplikasi akan mencoba lagi.',
    pagePickedTitle: 'File sudah dipilih',
    pagePickedBody: 'Anda dapat menutup tab ini dan kembali ke GenOffice.',
    freeAiDocRefusal:
      'File Drive tidak diberikan ke koneksi AI gratis, yang dapat memakainya untuk pelatihan. Pilih AI lain dulu',
    solarFreeDocRefusal:
      'Selama persetujuan penggunaan data Solar Free menyala, file Google Drive tidak dikirim ke Solar Free. Matikan persetujuan di Pengaturan → AI, atau pilih AI lain',
    ok: 'OK',
  } satisfies Keys,
  ru: {
    pageDoneTitle: 'Google Диск подключён',
    pageDoneBody: 'Можно закрыть эту вкладку и вернуться в GenOffice.',
    pageFailedTitle: 'Google Диск не подключён',
    pageFailedBody: 'Вернитесь в GenOffice и попробуйте ещё раз.',
    dialogTitle: 'Google Диск',
    askChanged: '«{name}» изменили на Google Диске после того, как вы его открыли.',
    askReadOnly: 'У вас нет прав на изменение «{name}» на Google Диске.',
    askGone: '«{name}» больше нет на Google Диске, или этот аккаунт его не видит.',
    askDetail: 'Ваши изменения сохранены на этом компьютере. Что сделать на Диске?',
    btnOverwrite: 'Заменить на Диске',
    btnCopy: 'Сохранить копию на Диск',
    btnLocal: 'Оставить только на этом компьютере',
    copySuffix: 'копия',
    noticeOfficeCopy:
      '«{name}» — документ Google, поэтому он остался без изменений. Ваши изменения сохранены на Google Диск как «{copyName}».',
    noticeCopy: 'Ваши изменения сохранены на Google Диск как «{copyName}».',
    noticeUploadFailed:
      'Не удалось загрузить «{name}» на Google Диск. Изменения сохранены на этом компьютере, приложение попробует ещё раз.',
    pagePickedTitle: 'Файлы выбраны',
    pagePickedBody: 'Можно закрыть эту вкладку и вернуться в GenOffice.',
    freeAiDocRefusal:
      'Бесплатному ИИ-подключению файлы с Диска не передаются: оно может обучаться на них. Сначала выберите другой ИИ',
    solarFreeDocRefusal:
      'Пока согласие на использование данных Solar Free включено, файлы Google Диска ему не отправляются. Отключите согласие в Настройки → ИИ или выберите другой ИИ',
    ok: 'ОК',
  } satisfies Keys,
  ar: {
    pageDoneTitle: 'تم ربط Google Drive',
    pageDoneBody: 'يمكنك إغلاق علامة التبويب هذه والعودة إلى GenOffice.',
    pageFailedTitle: 'لم يتم ربط Google Drive',
    pageFailedBody: 'عد إلى GenOffice وحاول مرة أخرى.',
    dialogTitle: 'Google Drive',
    askChanged: 'تم تغيير “{name}” في Google Drive بعد أن فتحته.',
    askReadOnly: 'لا يمكنك تعديل “{name}” في Google Drive.',
    askGone: 'لم يعد “{name}” موجودًا في Google Drive، أو لا يستطيع هذا الحساب رؤيته.',
    askDetail: 'تغييراتك محفوظة على هذا الكمبيوتر. ماذا تريد أن يحدث في Drive؟',
    btnOverwrite: 'استبداله في Drive',
    btnCopy: 'حفظ نسخة في Drive',
    btnLocal: 'الاحتفاظ به على هذا الكمبيوتر فقط',
    copySuffix: 'نسخة',
    noticeOfficeCopy:
      '“{name}” مستند Google، لذلك تُرك كما هو. حُفظت تغييراتك في Google Drive باسم “{copyName}”.',
    noticeCopy: 'حُفظت تغييراتك في Google Drive باسم “{copyName}”.',
    noticeUploadFailed:
      'تعذّر رفع “{name}” إلى Google Drive. تغييراتك محفوظة على هذا الكمبيوتر، وسيحاول التطبيق مرة أخرى.',
    pagePickedTitle: 'تم اختيار الملفات',
    pagePickedBody: 'يمكنك إغلاق علامة التبويب هذه والعودة إلى GenOffice.',
    freeAiDocRefusal:
      'لا تُعطى ملفات Drive لاتصال ذكاء اصطناعي مجاني، فقد يستخدمها للتدريب. اختر ذكاءً اصطناعيًا آخر أولًا',
    solarFreeDocRefusal:
      'ما دامت الموافقة على استخدام البيانات في Solar Free مفعّلة، لا تُرسل إليه ملفات Google Drive. أوقف الموافقة من الإعدادات ← الذكاء الاصطناعي، أو اختر ذكاءً اصطناعيًا آخر',
    ok: 'موافق',
  } satisfies Keys,
  pt: {
    pageDoneTitle: 'O Google Drive está conectado',
    pageDoneBody: 'Pode fechar esta aba e voltar ao GenOffice.',
    pageFailedTitle: 'O Google Drive não foi conectado',
    pageFailedBody: 'Volte ao GenOffice e tente novamente.',
    dialogTitle: 'Google Drive',
    askChanged: '“{name}” foi alterado no Google Drive depois que você o abriu.',
    askReadOnly: 'Você não pode editar “{name}” no Google Drive.',
    askGone: '“{name}” não está mais no Google Drive ou esta conta não consegue vê-lo.',
    askDetail: 'Suas alterações estão salvas neste PC. O que fazer no Drive?',
    btnOverwrite: 'Substituir no Drive',
    btnCopy: 'Salvar uma cópia no Drive',
    btnLocal: 'Manter só neste PC',
    copySuffix: 'cópia',
    noticeOfficeCopy:
      '“{name}” é um documento Google, por isso ficou como estava. Suas alterações foram salvas no Google Drive como “{copyName}”.',
    noticeCopy: 'Suas alterações foram salvas no Google Drive como “{copyName}”.',
    noticeUploadFailed:
      'Não foi possível enviar “{name}” para o Google Drive. Suas alterações estão salvas neste PC e o aplicativo tentará novamente.',
    pagePickedTitle: 'Arquivos escolhidos',
    pagePickedBody: 'Pode fechar esta aba e voltar ao GenOffice.',
    freeAiDocRefusal:
      'Arquivos do Drive não são enviados a uma conexão de IA gratuita, que pode treinar com eles. Escolha outra IA primeiro',
    solarFreeDocRefusal:
      'Enquanto o consentimento de uso de dados do Solar Free estiver ligado, os arquivos do Google Drive não são enviados a ele. Desligue o consentimento em Configurações → IA ou escolha outra IA',
    ok: 'OK',
  } satisfies Keys,
  it: {
    pageDoneTitle: 'Google Drive è collegato',
    pageDoneBody: 'Puoi chiudere questa scheda e tornare a GenOffice.',
    pageFailedTitle: 'Google Drive non è stato collegato',
    pageFailedBody: 'Torna a GenOffice e riprova.',
    dialogTitle: 'Google Drive',
    askChanged: '“{name}” è stato modificato in Google Drive dopo che lo hai aperto.',
    askReadOnly: 'Non puoi modificare “{name}” in Google Drive.',
    askGone: '“{name}” non è più in Google Drive, oppure questo account non può vederlo.',
    askDetail: 'Le modifiche sono salvate su questo PC. Cosa fare in Drive?',
    btnOverwrite: 'Sovrascrivi in Drive',
    btnCopy: 'Salva una copia in Drive',
    btnLocal: 'Tieni solo su questo PC',
    copySuffix: 'copia',
    noticeOfficeCopy:
      '“{name}” è un documento Google, quindi è stato lasciato com’era. Le modifiche sono state salvate in Google Drive come “{copyName}”.',
    noticeCopy: 'Le modifiche sono state salvate in Google Drive come “{copyName}”.',
    noticeUploadFailed:
      'Impossibile caricare “{name}” su Google Drive. Le modifiche sono salvate su questo PC e l’app riproverà.',
    pagePickedTitle: 'File scelti',
    pagePickedBody: 'Puoi chiudere questa scheda e tornare a GenOffice.',
    freeAiDocRefusal:
      'I file di Drive non vengono dati a una connessione IA gratuita, che può usarli per l’addestramento. Scegli prima un’altra IA',
    solarFreeDocRefusal:
      'Finché il consenso all’uso dei dati di Solar Free è attivo, i file di Google Drive non gli vengono inviati. Disattiva il consenso in Impostazioni → IA, oppure scegli un’altra IA',
    ok: 'OK',
  } satisfies Keys,
  pl: {
    pageDoneTitle: 'Dysk Google jest połączony',
    pageDoneBody: 'Możesz zamknąć tę kartę i wrócić do GenOffice.',
    pageFailedTitle: 'Nie połączono Dysku Google',
    pageFailedBody: 'Wróć do GenOffice i spróbuj ponownie.',
    dialogTitle: 'Dysk Google',
    askChanged: 'Plik „{name}” został zmieniony na Dysku Google po jego otwarciu.',
    askReadOnly: 'Nie możesz edytować pliku „{name}” na Dysku Google.',
    askGone: 'Pliku „{name}” nie ma już na Dysku Google albo to konto go nie widzi.',
    askDetail: 'Zmiany są zapisane na tym komputerze. Co zrobić na Dysku?',
    btnOverwrite: 'Zastąp na Dysku',
    btnCopy: 'Zapisz kopię na Dysku',
    btnLocal: 'Zachowaj tylko na tym komputerze',
    copySuffix: 'kopia',
    noticeOfficeCopy:
      '„{name}” to dokument Google, więc pozostał bez zmian. Twoje zmiany zapisano na Dysku Google jako „{copyName}”.',
    noticeCopy: 'Twoje zmiany zapisano na Dysku Google jako „{copyName}”.',
    noticeUploadFailed:
      'Nie udało się wysłać pliku „{name}” na Dysk Google. Zmiany są zapisane na tym komputerze, a aplikacja spróbuje ponownie.',
    pagePickedTitle: 'Wybrano pliki',
    pagePickedBody: 'Możesz zamknąć tę kartę i wrócić do GenOffice.',
    freeAiDocRefusal:
      'Pliki z Dysku nie trafiają do darmowego połączenia AI, które może na nich trenować. Najpierw wybierz inne AI',
    solarFreeDocRefusal:
      'Dopóki zgoda na wykorzystanie danych w Solar Free jest włączona, pliki z Dysku Google nie są do niego wysyłane. Wyłącz zgodę w Ustawienia → AI lub wybierz inną AI',
    ok: 'OK',
  } satisfies Keys,
  cs: {
    pageDoneTitle: 'Disk Google je připojen',
    pageDoneBody: 'Tuto kartu můžete zavřít a vrátit se do GenOffice.',
    pageFailedTitle: 'Disk Google se nepřipojil',
    pageFailedBody: 'Vraťte se do GenOffice a zkuste to znovu.',
    dialogTitle: 'Disk Google',
    askChanged: 'Soubor „{name}“ byl po otevření změněn na Disku Google.',
    askReadOnly: 'Soubor „{name}“ na Disku Google nemůžete upravovat.',
    askGone: 'Soubor „{name}“ už na Disku Google není, nebo ho tento účet nevidí.',
    askDetail: 'Změny jsou uložené v tomto počítači. Co se má stát na Disku?',
    btnOverwrite: 'Přepsat na Disku',
    btnCopy: 'Uložit kopii na Disk',
    btnLocal: 'Ponechat jen v tomto počítači',
    copySuffix: 'kopie',
    noticeOfficeCopy:
      '„{name}“ je dokument Google, proto zůstal beze změny. Vaše změny se uložily na Disk Google jako „{copyName}“.',
    noticeCopy: 'Vaše změny se uložily na Disk Google jako „{copyName}“.',
    noticeUploadFailed:
      'Soubor „{name}“ se nepodařilo nahrát na Disk Google. Změny jsou uložené v tomto počítači a aplikace to zkusí znovu.',
    pagePickedTitle: 'Soubory vybrány',
    pagePickedBody: 'Tuto kartu můžete zavřít a vrátit se do GenOffice.',
    freeAiDocRefusal:
      'Soubory z Disku se bezplatnému připojení AI nedávají, protože na nich může trénovat. Nejdřív vyberte jinou AI',
    solarFreeDocRefusal:
      'Dokud je zapnutý souhlas s využitím dat pro Solar Free, soubory z Disku Google se mu neposílají. Vypněte souhlas v Nastavení → AI, nebo zvolte jinou AI',
    ok: 'OK',
  } satisfies Keys,
  nl: {
    pageDoneTitle: 'Google Drive is gekoppeld',
    pageDoneBody: 'Je kunt dit tabblad sluiten en teruggaan naar GenOffice.',
    pageFailedTitle: 'Google Drive is niet gekoppeld',
    pageFailedBody: 'Ga terug naar GenOffice en probeer het opnieuw.',
    dialogTitle: 'Google Drive',
    askChanged: '“{name}” is in Google Drive gewijzigd nadat je het opende.',
    askReadOnly: 'Je mag “{name}” in Google Drive niet bewerken.',
    askGone: '“{name}” staat niet meer in Google Drive, of dit account kan het niet zien.',
    askDetail: 'Je wijzigingen zijn op deze pc opgeslagen. Wat moet er in Drive gebeuren?',
    btnOverwrite: 'In Drive overschrijven',
    btnCopy: 'Kopie in Drive opslaan',
    btnLocal: 'Alleen op deze pc houden',
    copySuffix: 'kopie',
    noticeOfficeCopy:
      '“{name}” is een Google-document en is daarom ongewijzigd gelaten. Je wijzigingen zijn in Google Drive opgeslagen als “{copyName}”.',
    noticeCopy: 'Je wijzigingen zijn in Google Drive opgeslagen als “{copyName}”.',
    noticeUploadFailed:
      '“{name}” kon niet naar Google Drive worden geüpload. Je wijzigingen staan op deze pc en de app probeert het opnieuw.',
    pagePickedTitle: 'Bestanden gekozen',
    pagePickedBody: 'Je kunt dit tabblad sluiten en teruggaan naar GenOffice.',
    freeAiDocRefusal:
      'Drive-bestanden gaan niet naar een gratis AI-verbinding, die erop kan trainen. Kies eerst een andere AI',
    solarFreeDocRefusal:
      'Zolang de toestemming voor gegevensgebruik van Solar Free aanstaat, worden Google Drive-bestanden er niet naartoe gestuurd. Zet de toestemming uit in Instellingen → AI, of kies een andere AI',
    ok: 'OK',
  } satisfies Keys,
  ms: {
    pageDoneTitle: 'Google Drive telah disambungkan',
    pageDoneBody: 'Anda boleh menutup tab ini dan kembali ke GenOffice.',
    pageFailedTitle: 'Google Drive tidak disambungkan',
    pageFailedBody: 'Kembali ke GenOffice dan cuba lagi.',
    dialogTitle: 'Google Drive',
    askChanged: '“{name}” telah diubah dalam Google Drive selepas anda membukanya.',
    askReadOnly: 'Anda tidak boleh mengedit “{name}” dalam Google Drive.',
    askGone: '“{name}” tiada lagi dalam Google Drive, atau akaun ini tidak dapat melihatnya.',
    askDetail: 'Perubahan anda disimpan pada PC ini. Apakah yang perlu dilakukan dalam Drive?',
    btnOverwrite: 'Tulis ganti dalam Drive',
    btnCopy: 'Simpan salinan ke Drive',
    btnLocal: 'Simpan pada PC ini sahaja',
    copySuffix: 'salinan',
    noticeOfficeCopy:
      '“{name}” ialah dokumen Google, jadi ia dibiarkan seperti asal. Perubahan anda disimpan ke Google Drive sebagai “{copyName}”.',
    noticeCopy: 'Perubahan anda disimpan ke Google Drive sebagai “{copyName}”.',
    noticeUploadFailed:
      '“{name}” tidak dapat dimuat naik ke Google Drive. Perubahan anda disimpan pada PC ini, dan aplikasi akan mencuba lagi.',
    pagePickedTitle: 'Fail telah dipilih',
    pagePickedBody: 'Anda boleh menutup tab ini dan kembali ke GenOffice.',
    freeAiDocRefusal:
      'Fail Drive tidak diberikan kepada sambungan AI percuma, yang mungkin menggunakannya untuk latihan. Pilih AI lain dahulu',
    solarFreeDocRefusal:
      'Selagi persetujuan penggunaan data Solar Free dihidupkan, fail Google Drive tidak dihantar kepadanya. Matikan persetujuan dalam Tetapan → AI, atau pilih AI lain',
    ok: 'OK',
  } satisfies Keys,
  he: {
    pageDoneTitle: 'Google Drive מחובר',
    pageDoneBody: 'אפשר לסגור את הכרטיסייה ולחזור ל-GenOffice.',
    pageFailedTitle: 'Google Drive לא חובר',
    pageFailedBody: 'חזרו ל-GenOffice ונסו שוב.',
    dialogTitle: 'Google Drive',
    askChanged: '“{name}” שונה ב-Google Drive אחרי שפתחת אותו.',
    askReadOnly: 'אין לך הרשאה לערוך את “{name}” ב-Google Drive.',
    askGone: '“{name}” כבר לא נמצא ב-Google Drive, או שהחשבון הזה לא יכול לראות אותו.',
    askDetail: 'השינויים שלך שמורים במחשב הזה. מה לעשות ב-Drive?',
    btnOverwrite: 'להחליף ב-Drive',
    btnCopy: 'לשמור עותק ב-Drive',
    btnLocal: 'לשמור רק במחשב הזה',
    copySuffix: 'עותק',
    noticeOfficeCopy:
      '“{name}” הוא מסמך Google, ולכן נשאר כמו שהוא. השינויים שלך נשמרו ב-Google Drive בשם “{copyName}”.',
    noticeCopy: 'השינויים שלך נשמרו ב-Google Drive בשם “{copyName}”.',
    noticeUploadFailed:
      'לא ניתן היה להעלות את “{name}” ל-Google Drive. השינויים שמורים במחשב הזה, והאפליקציה תנסה שוב.',
    pagePickedTitle: 'הקבצים נבחרו',
    pagePickedBody: 'אפשר לסגור את הכרטיסייה ולחזור ל-GenOffice.',
    freeAiDocRefusal: 'קובצי Drive לא נשלחים לחיבור AI חינמי, שעלול להתאמן עליהם. בחרו קודם AI אחר',
    solarFreeDocRefusal:
      'כל עוד ההסכמה לשימוש בנתונים של Solar Free מופעלת, קבצי Google Drive לא נשלחים אליו. כבו את ההסכמה בהגדרות ← AI, או בחרו AI אחר',
    ok: 'אישור',
  } satisfies Keys,
  hi: {
    pageDoneTitle: 'Google Drive कनेक्ट हो गया',
    pageDoneBody: 'आप यह टैब बंद करके GenOffice पर लौट सकते हैं।',
    pageFailedTitle: 'Google Drive कनेक्ट नहीं हुआ',
    pageFailedBody: 'GenOffice पर लौटकर फिर से कोशिश करें।',
    dialogTitle: 'Google Drive',
    askChanged: '“{name}” को खोलने के बाद Google Drive में बदला गया।',
    askReadOnly: 'आप Google Drive में “{name}” को संपादित नहीं कर सकते।',
    askGone: '“{name}” अब Google Drive में नहीं है, या यह खाता इसे नहीं देख सकता।',
    askDetail: 'आपके बदलाव इस पीसी पर सहेजे गए हैं। Drive में क्या करें?',
    btnOverwrite: 'Drive में बदल दें',
    btnCopy: 'Drive में एक प्रति सहेजें',
    btnLocal: 'केवल इस पीसी पर रखें',
    copySuffix: 'प्रति',
    noticeOfficeCopy:
      '“{name}” एक Google दस्तावेज़ है, इसलिए उसे वैसा ही छोड़ा गया। आपके बदलाव Google Drive में “{copyName}” के रूप में सहेजे गए।',
    noticeCopy: 'आपके बदलाव Google Drive में “{copyName}” के रूप में सहेजे गए।',
    noticeUploadFailed:
      '“{name}” को Google Drive पर अपलोड नहीं किया जा सका। आपके बदलाव इस पीसी पर सहेजे गए हैं, और ऐप फिर से कोशिश करेगा।',
    pagePickedTitle: 'फ़ाइलें चुन ली गईं',
    pagePickedBody: 'आप यह टैब बंद करके GenOffice पर लौट सकते हैं।',
    freeAiDocRefusal:
      'मुफ़्त AI कनेक्शन को Drive फ़ाइलें नहीं दी जातीं, क्योंकि वह उन पर प्रशिक्षण कर सकता है। पहले कोई दूसरा AI चुनें',
    solarFreeDocRefusal:
      'जब तक Solar Free के डेटा उपयोग की सहमति चालू है, Google Drive की फ़ाइलें उसे नहीं भेजी जातीं। सेटिंग्स → AI में सहमति बंद करें या कोई दूसरा AI चुनें',
    ok: 'ठीक है',
  } satisfies Keys,
  'zh-TW': {
    pageDoneTitle: 'Google 雲端硬碟已連結',
    pageDoneBody: '可以關閉此分頁並返回 GenOffice。',
    pageFailedTitle: '未能連結 Google 雲端硬碟',
    pageFailedBody: '請返回 GenOffice 後再試一次。',
    dialogTitle: 'Google 雲端硬碟',
    askChanged: '開啟「{name}」之後，它在 Google 雲端硬碟中被修改了。',
    askReadOnly: '你沒有在 Google 雲端硬碟中編輯「{name}」的權限。',
    askGone: '「{name}」已不在 Google 雲端硬碟中，或此帳戶無法查看。',
    askDetail: '你的變更已儲存在這台電腦上。要如何處理雲端硬碟中的檔案？',
    btnOverwrite: '覆寫雲端硬碟中的檔案',
    btnCopy: '另存副本到雲端硬碟',
    btnLocal: '只儲存在這台電腦上',
    copySuffix: '副本',
    noticeOfficeCopy:
      '「{name}」是 Google 文件，因此保持原樣。你的變更已以「{copyName}」儲存到 Google 雲端硬碟。',
    noticeCopy: '你的變更已以「{copyName}」儲存到 Google 雲端硬碟。',
    noticeUploadFailed:
      '「{name}」無法上傳到 Google 雲端硬碟。變更已儲存在這台電腦上，應用程式會再試一次。',
    pagePickedTitle: '已選擇檔案',
    pagePickedBody: '可以關閉此分頁並返回 GenOffice。',
    freeAiDocRefusal:
      '免費 AI 連結可能會用收到的內容進行訓練，因此不會傳送雲端硬碟檔案。請先選擇其他 AI',
    solarFreeDocRefusal:
      'Solar Free 的資料運用同意開啟期間，不會將 Google 雲端硬碟檔案傳送給它。請在 設定 → AI 中關閉同意，或選擇其他 AI',
    ok: '確定',
  } satisfies Keys,
  vi: {
    pageDoneTitle: 'Đã kết nối Google Drive',
    pageDoneBody: 'Bạn có thể đóng thẻ này và quay lại GenOffice.',
    pageFailedTitle: 'Chưa kết nối được Google Drive',
    pageFailedBody: 'Hãy quay lại GenOffice và thử lại.',
    dialogTitle: 'Google Drive',
    askChanged: '“{name}” đã bị thay đổi trên Google Drive sau khi bạn mở.',
    askReadOnly: 'Bạn không có quyền chỉnh sửa “{name}” trên Google Drive.',
    askGone: '“{name}” không còn trên Google Drive, hoặc tài khoản này không xem được.',
    askDetail: 'Thay đổi của bạn đã được lưu trên máy tính này. Bạn muốn làm gì trên Drive?',
    btnOverwrite: 'Ghi đè trên Drive',
    btnCopy: 'Lưu bản sao vào Drive',
    btnLocal: 'Chỉ giữ trên máy tính này',
    copySuffix: 'bản sao',
    noticeOfficeCopy:
      '“{name}” là tài liệu Google nên được giữ nguyên. Thay đổi của bạn đã được lưu vào Google Drive thành “{copyName}”.',
    noticeCopy: 'Thay đổi của bạn đã được lưu vào Google Drive thành “{copyName}”.',
    noticeUploadFailed:
      'Không thể tải “{name}” lên Google Drive. Thay đổi đã được lưu trên máy tính này và ứng dụng sẽ thử lại.',
    pagePickedTitle: 'Đã chọn tệp',
    pagePickedBody: 'Bạn có thể đóng thẻ này và quay lại GenOffice.',
    freeAiDocRefusal:
      'Tệp Drive không được gửi cho kết nối AI miễn phí vì nó có thể dùng chúng để huấn luyện. Hãy chọn AI khác trước',
    solarFreeDocRefusal:
      'Trong khi đồng ý sử dụng dữ liệu của Solar Free đang bật, tệp Google Drive sẽ không được gửi tới Solar Free. Hãy tắt đồng ý trong Cài đặt → AI hoặc chọn AI khác',
    ok: 'OK',
  } satisfies Keys,
  tr: {
    pageDoneTitle: 'Google Drive bağlandı',
    pageDoneBody: "Bu sekmeyi kapatıp GenOffice'e dönebilirsiniz.",
    pageFailedTitle: 'Google Drive bağlanmadı',
    pageFailedBody: "GenOffice'e dönüp tekrar deneyin.",
    dialogTitle: 'Google Drive',
    askChanged: '“{name}” siz açtıktan sonra Google Drive üzerinde değiştirildi.',
    askReadOnly: '“{name}” dosyasını Google Drive üzerinde düzenleyemezsiniz.',
    askGone: '“{name}” artık Google Drive üzerinde değil veya bu hesap onu göremiyor.',
    askDetail: "Değişiklikleriniz bu PC'de kaydedildi. Drive üzerinde ne yapılsın?",
    btnOverwrite: 'Drive üzerindekinin üzerine yaz',
    btnCopy: "Drive'a kopya kaydet",
    btnLocal: "Yalnızca bu PC'de sakla",
    copySuffix: 'kopya',
    noticeOfficeCopy:
      '“{name}” bir Google belgesi olduğu için olduğu gibi bırakıldı. Değişiklikleriniz aynı klasöre “{copyName}” olarak kaydedildi.',
    noticeCopy: 'Değişiklikleriniz Google Drive üzerine “{copyName}” olarak kaydedildi.',
    noticeUploadFailed:
      "“{name}” Google Drive üzerine yüklenemedi. Değişiklikleriniz bu PC'de kaydedildi ve uygulama tekrar deneyecek.",
    pagePickedTitle: 'Dosyalar seçildi',
    pagePickedBody: 'Bu sekmeyi kapatıp GenOffice’e dönebilirsiniz.',
    freeAiDocRefusal:
      'Drive dosyaları, onlarla eğitim yapabilecek ücretsiz bir AI bağlantısına verilmez. Önce başka bir AI seçin',
    solarFreeDocRefusal:
      'Solar Free için veri kullanım onayı açıkken Google Drive dosyaları ona gönderilmez. Onayı Ayarlar → AI bölümünden kapatın veya başka bir yapay zekâ seçin',
    ok: 'Tamam',
  } satisfies Keys,
})

export const driveText = createI18n(DRIVE_MAIN_STRINGS)

/** "report (copy).docx": the suffix goes before the extension */
export function copyFileName(name: string, suffix: string): string {
  const dot = name.lastIndexOf('.')
  return dot > 0 ? `${name.slice(0, dot)} (${suffix})${name.slice(dot)}` : `${name} (${suffix})`
}
