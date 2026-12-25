import { defineStrings } from '@genoffice/i18n'

// Owned by Word part D2 (save, recovery, editability); every key starts with `docxSave`.
// Turn this file into a folder with one file per language when it grows (keep the export name).
export const docxSaveStrings = defineStrings({
  zh: {
    docxSaveEncrypted: '此 Word 文件已加密。',
    docxSaveProtected: '此 Word 文件限制编辑。',
    docxSaveTrackedChanges: '此 Word 文件已开启修订。',
    docxSaveTooLarge: '此 Word 文件过大，无法在移动设备上编辑。',
    docxSaveUnsupported: '此 Word 文件包含移动设备无法编辑的结构。',
    docxSaveFailed: '无法保存 Word 文件。',
  },
  en: {
    docxSaveEncrypted: 'This Word document is encrypted.',
    docxSaveProtected: 'This Word document restricts editing.',
    docxSaveTrackedChanges: 'Track Changes is on in this Word document.',
    docxSaveTooLarge: 'This Word document is too large to edit on mobile.',
    docxSaveUnsupported: 'This Word document contains a structure that can’t be edited on mobile.',
    docxSaveFailed: 'Couldn’t save the Word document.',
  },
  ja: {
    docxSaveEncrypted: 'この Word 文書は暗号化されています。',
    docxSaveProtected: 'この Word 文書は編集が制限されています。',
    docxSaveTrackedChanges: 'この Word 文書では変更履歴の記録がオンです。',
    docxSaveTooLarge: 'この Word 文書は大きすぎるため、モバイルでは編集できません。',
    docxSaveUnsupported: 'この Word 文書にはモバイルで編集できない構造が含まれています。',
    docxSaveFailed: 'Word 文書を保存できませんでした。',
  },
  ko: {
    docxSaveEncrypted: '암호가 걸린 Word 문서입니다.',
    docxSaveProtected: '이 Word 문서는 편집이 제한되어 있습니다.',
    docxSaveTrackedChanges: '이 Word 문서는 변경 내용 추적이 켜져 있습니다.',
    docxSaveTooLarge: '이 Word 문서는 크기가 커서 모바일에서 편집할 수 없습니다.',
    docxSaveUnsupported: '이 Word 문서에는 모바일에서 편집할 수 없는 구조가 있습니다.',
    docxSaveFailed: 'Word 문서를 저장하지 못했습니다.',
  },
  fr: {
    docxSaveEncrypted: 'Ce document Word est chiffré.',
    docxSaveProtected: 'La modification de ce document Word est restreinte.',
    docxSaveTrackedChanges: 'Le suivi des modifications est activé dans ce document Word.',
    docxSaveTooLarge: 'Ce document Word est trop volumineux pour être modifié sur mobile.',
    docxSaveUnsupported:
      'Ce document Word contient une structure impossible à modifier sur mobile.',
    docxSaveFailed: 'Impossible d’enregistrer le document Word.',
  },
  de: {
    docxSaveEncrypted: 'Dieses Word-Dokument ist verschlüsselt.',
    docxSaveProtected: 'Die Bearbeitung dieses Word-Dokuments ist eingeschränkt.',
    docxSaveTrackedChanges: 'In diesem Word-Dokument ist die Änderungsverfolgung aktiviert.',
    docxSaveTooLarge: 'Dieses Word-Dokument ist zu groß für die mobile Bearbeitung.',
    docxSaveUnsupported:
      'Dieses Word-Dokument enthält eine Struktur, die sich mobil nicht bearbeiten lässt.',
    docxSaveFailed: 'Das Word-Dokument konnte nicht gespeichert werden.',
  },
  es: {
    docxSaveEncrypted: 'Este documento de Word está cifrado.',
    docxSaveProtected: 'Este documento de Word tiene restricciones de edición.',
    docxSaveTrackedChanges: 'El control de cambios está activado en este documento de Word.',
    docxSaveTooLarge: 'Este documento de Word es demasiado grande para editarlo en el móvil.',
    docxSaveUnsupported:
      'Este documento de Word contiene una estructura que no se puede editar en el móvil.',
    docxSaveFailed: 'No se pudo guardar el documento de Word.',
  },
  th: {
    docxSaveEncrypted: 'เอกสาร Word นี้ถูกเข้ารหัส',
    docxSaveProtected: 'เอกสาร Word นี้จำกัดการแก้ไข',
    docxSaveTrackedChanges: 'เอกสาร Word นี้เปิดการติดตามการเปลี่ยนแปลงอยู่',
    docxSaveTooLarge: 'เอกสาร Word นี้มีขนาดใหญ่เกินกว่าจะแก้ไขบนมือถือได้',
    docxSaveUnsupported: 'เอกสาร Word นี้มีโครงสร้างที่แก้ไขบนมือถือไม่ได้',
    docxSaveFailed: 'บันทึกเอกสาร Word ไม่สำเร็จ',
  },
  id: {
    docxSaveEncrypted: 'Dokumen Word ini terenkripsi.',
    docxSaveProtected: 'Penyuntingan dokumen Word ini dibatasi.',
    docxSaveTrackedChanges: 'Lacak Perubahan aktif dalam dokumen Word ini.',
    docxSaveTooLarge: 'Dokumen Word ini terlalu besar untuk disunting di ponsel.',
    docxSaveUnsupported: 'Dokumen Word ini berisi struktur yang tidak dapat disunting di ponsel.',
    docxSaveFailed: 'Dokumen Word tidak dapat disimpan.',
  },
  ru: {
    docxSaveEncrypted: 'Этот документ Word зашифрован.',
    docxSaveProtected: 'Редактирование этого документа Word ограничено.',
    docxSaveTrackedChanges: 'В этом документе Word включена запись исправлений.',
    docxSaveTooLarge:
      'Этот документ Word слишком велик для редактирования на мобильном устройстве.',
    docxSaveUnsupported:
      'Этот документ Word содержит структуру, которую нельзя редактировать на мобильном устройстве.',
    docxSaveFailed: 'Не удалось сохранить документ Word.',
  },
  ar: {
    docxSaveEncrypted: 'مستند Word هذا مشفّر.',
    docxSaveProtected: 'تحرير مستند Word هذا مقيّد.',
    docxSaveTrackedChanges: 'ميزة تعقّب التغييرات مفعّلة في مستند Word هذا.',
    docxSaveTooLarge: 'مستند Word هذا أكبر من أن يُحرَّر على الهاتف.',
    docxSaveUnsupported: 'يحتوي مستند Word هذا على بنية لا يمكن تحريرها على الهاتف.',
    docxSaveFailed: 'تعذّر حفظ مستند Word.',
  },
  pt: {
    docxSaveEncrypted: 'Este documento do Word está encriptado.',
    docxSaveProtected: 'Este documento do Word tem restrições de edição.',
    docxSaveTrackedChanges: 'O registo de alterações está ativo neste documento do Word.',
    docxSaveTooLarge: 'Este documento do Word é demasiado grande para ser editado no telemóvel.',
    docxSaveUnsupported:
      'Este documento do Word tem uma estrutura que não pode ser editada no telemóvel.',
    docxSaveFailed: 'Não foi possível guardar o documento do Word.',
  },
  it: {
    docxSaveEncrypted: 'Questo documento Word è crittografato.',
    docxSaveProtected: 'La modifica di questo documento Word è limitata.',
    docxSaveTrackedChanges: 'La funzione Revisioni è attiva in questo documento Word.',
    docxSaveTooLarge: 'Questo documento Word è troppo grande per essere modificato da telefono.',
    docxSaveUnsupported:
      'Questo documento Word contiene una struttura che non si può modificare da telefono.',
    docxSaveFailed: 'Impossibile salvare il documento Word.',
  },
  pl: {
    docxSaveEncrypted: 'Ten dokument Word jest zaszyfrowany.',
    docxSaveProtected: 'Edycja tego dokumentu Word jest ograniczona.',
    docxSaveTrackedChanges: 'W tym dokumencie Word włączono śledzenie zmian.',
    docxSaveTooLarge: 'Ten dokument Word jest za duży do edycji na telefonie.',
    docxSaveUnsupported:
      'Ten dokument Word zawiera strukturę, której nie można edytować na telefonie.',
    docxSaveFailed: 'Nie udało się zapisać dokumentu Word.',
  },
  cs: {
    docxSaveEncrypted: 'Tento dokument Word je zašifrovaný.',
    docxSaveProtected: 'Úpravy tohoto dokumentu Word jsou omezené.',
    docxSaveTrackedChanges: 'V tomto dokumentu Word je zapnuté sledování změn.',
    docxSaveTooLarge: 'Tento dokument Word je příliš velký pro úpravy na telefonu.',
    docxSaveUnsupported:
      'Tento dokument Word obsahuje strukturu, kterou nelze upravit na telefonu.',
    docxSaveFailed: 'Dokument Word se nepodařilo uložit.',
  },
  nl: {
    docxSaveEncrypted: 'Dit Word-document is versleuteld.',
    docxSaveProtected: 'Bewerken van dit Word-document is beperkt.',
    docxSaveTrackedChanges: 'Wijzigingen bijhouden staat aan in dit Word-document.',
    docxSaveTooLarge: 'Dit Word-document is te groot om op een mobiel apparaat te bewerken.',
    docxSaveUnsupported: 'Dit Word-document bevat een structuur die je niet mobiel kunt bewerken.',
    docxSaveFailed: 'Het Word-document kon niet worden opgeslagen.',
  },
  ms: {
    docxSaveEncrypted: 'Dokumen Word ini disulitkan.',
    docxSaveProtected: 'Penyuntingan dokumen Word ini dihadkan.',
    docxSaveTrackedChanges: 'Jejak Perubahan aktif dalam dokumen Word ini.',
    docxSaveTooLarge: 'Dokumen Word ini terlalu besar untuk disunting pada telefon.',
    docxSaveUnsupported:
      'Dokumen Word ini mengandungi struktur yang tidak boleh disunting pada telefon.',
    docxSaveFailed: 'Dokumen Word tidak dapat disimpan.',
  },
  he: {
    docxSaveEncrypted: 'מסמך Word זה מוצפן.',
    docxSaveProtected: 'העריכה של מסמך Word זה מוגבלת.',
    docxSaveTrackedChanges: 'מעקב אחר שינויים מופעל במסמך Word זה.',
    docxSaveTooLarge: 'מסמך Word זה גדול מדי לעריכה בטלפון.',
    docxSaveUnsupported: 'מסמך Word זה מכיל מבנה שאי אפשר לערוך בטלפון.',
    docxSaveFailed: 'לא ניתן היה לשמור את מסמך Word.',
  },
  hi: {
    docxSaveEncrypted: 'यह Word दस्तावेज़ एन्क्रिप्ट किया गया है।',
    docxSaveProtected: 'इस Word दस्तावेज़ के संपादन पर पाबंदी है।',
    docxSaveTrackedChanges: 'इस Word दस्तावेज़ में परिवर्तन ट्रैक करना चालू है।',
    docxSaveTooLarge: 'यह Word दस्तावेज़ मोबाइल पर संपादन के लिए बहुत बड़ा है।',
    docxSaveUnsupported:
      'इस Word दस्तावेज़ में ऐसी संरचना है जिसे मोबाइल पर संपादित नहीं किया जा सकता।',
    docxSaveFailed: 'Word दस्तावेज़ सहेजा नहीं जा सका।',
  },
  'zh-TW': {
    docxSaveEncrypted: '此 Word 文件已加密。',
    docxSaveProtected: '此 Word 文件限制編輯。',
    docxSaveTrackedChanges: '此 Word 文件已開啟追蹤修訂。',
    docxSaveTooLarge: '此 Word 文件過大，無法在行動裝置上編輯。',
    docxSaveUnsupported: '此 Word 文件含有無法在行動裝置上編輯的結構。',
    docxSaveFailed: '無法儲存 Word 文件。',
  },
  vi: {
    docxSaveEncrypted: 'Tài liệu Word này đã được mã hóa.',
    docxSaveProtected: 'Tài liệu Word này bị hạn chế chỉnh sửa.',
    docxSaveTrackedChanges: 'Tài liệu Word này đang bật theo dõi thay đổi.',
    docxSaveTooLarge: 'Tài liệu Word này quá lớn để chỉnh sửa trên điện thoại.',
    docxSaveUnsupported: 'Tài liệu Word này chứa cấu trúc không thể chỉnh sửa trên điện thoại.',
    docxSaveFailed: 'Không lưu được tài liệu Word.',
  },
  tr: {
    docxSaveEncrypted: 'Bu Word belgesi şifrelenmiş.',
    docxSaveProtected: 'Bu Word belgesinde düzenleme kısıtlanmış.',
    docxSaveTrackedChanges: 'Bu Word belgesinde Değişiklikleri İzle açık.',
    docxSaveTooLarge: 'Bu Word belgesi telefonda düzenlenemeyecek kadar büyük.',
    docxSaveUnsupported: 'Bu Word belgesi telefonda düzenlenemeyen bir yapı içeriyor.',
    docxSaveFailed: 'Word belgesi kaydedilemedi.',
  },
})
