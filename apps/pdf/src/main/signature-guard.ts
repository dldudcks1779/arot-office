/**
 * Rewriting a certificate-signed PDF ends its signatures: this editor writes the whole
 * file again, so the bytes a signature covers are gone. Every write over the open file
 * therefore asks here first. A save the person asked for raises a prompt; an automatic
 * one is held back. A copy (Save As) never asks: the signed file stays as it is.
 */
import type { BrowserWindow } from 'electron'
import { createI18n, defineStrings, normalizeLang } from '@genoffice/i18n'
import { pdfLooksEncrypted } from './pdf-recovery'

const zh = {
  message: '此 PDF 带有证书签名。',
  detail: '更改此文件后签名将失效。要保留已签名的文件，请取消，然后使用文件菜单中的“另存为”。',
  save: '仍然保存',
  cancel: '取消',
}

type Keys = Record<keyof typeof zh, string>

export const SIGNATURE_GUARD_STRINGS = defineStrings({
  zh,
  en: {
    message: 'This PDF has a certificate signature.',
    detail:
      'Changing this file makes the signature invalid. To keep the signed file, cancel and use Save As in the File menu.',
    save: 'Save Anyway',
    cancel: 'Cancel',
  } satisfies Keys,
  ja: {
    message: 'この PDF には証明書による署名があります。',
    detail:
      'このファイルを変更すると署名は無効になります。署名済みのファイルを残すには、キャンセルしてファイルメニューの「名前を付けて保存」を使ってください。',
    save: 'このまま保存',
    cancel: 'キャンセル',
  } satisfies Keys,
  ko: {
    message: '이 PDF에는 인증서 서명이 있습니다.',
    detail:
      '이 파일을 바꾸면 서명이 무효가 됩니다. 서명된 파일을 남기려면 취소하고 파일 메뉴의 "다른 이름으로 저장"을 쓰세요.',
    save: '그래도 저장',
    cancel: '취소',
  } satisfies Keys,
  fr: {
    message: 'Ce PDF porte une signature par certificat.',
    detail:
      'Modifier ce fichier rend la signature non valide. Pour conserver le fichier signé, annulez et utilisez « Enregistrer sous » dans le menu Fichier.',
    save: 'Enregistrer quand même',
    cancel: 'Annuler',
  } satisfies Keys,
  de: {
    message: 'Diese PDF enthält eine Zertifikatssignatur.',
    detail:
      'Wird diese Datei geändert, ist die Signatur ungültig. Um die signierte Datei zu behalten, brechen Sie ab und verwenden Sie „Speichern unter“ im Menü „Datei“.',
    save: 'Trotzdem speichern',
    cancel: 'Abbrechen',
  } satisfies Keys,
  es: {
    message: 'Este PDF tiene una firma con certificado.',
    detail:
      'Si se modifica este archivo, la firma deja de ser válida. Para conservar el archivo firmado, cancele y use «Guardar como» en el menú Archivo.',
    save: 'Guardar de todos modos',
    cancel: 'Cancelar',
  } satisfies Keys,
  th: {
    message: 'PDF นี้มีลายเซ็นใบรับรอง',
    detail:
      'หากเปลี่ยนแปลงไฟล์นี้ ลายเซ็นจะใช้ไม่ได้ หากต้องการเก็บไฟล์ที่ลงนามไว้ ให้ยกเลิกแล้วใช้ "บันทึกเป็น" ในเมนูไฟล์',
    save: 'บันทึกต่อไป',
    cancel: 'ยกเลิก',
  } satisfies Keys,
  id: {
    message: 'PDF ini memiliki tanda tangan sertifikat.',
    detail:
      'Mengubah file ini membuat tanda tangan tidak valid. Untuk mempertahankan file yang ditandatangani, batalkan lalu gunakan "Simpan Sebagai" di menu File.',
    save: 'Tetap Simpan',
    cancel: 'Batal',
  } satisfies Keys,
  ru: {
    message: 'Этот PDF подписан сертификатом.',
    detail:
      'После изменения файла подпись станет недействительной. Чтобы сохранить подписанный файл, нажмите «Отмена» и выберите «Сохранить как» в меню «Файл».',
    save: 'Всё равно сохранить',
    cancel: 'Отмена',
  } satisfies Keys,
  ar: {
    message: 'يحتوي ملف PDF هذا على توقيع بشهادة.',
    detail:
      'تغيير هذا الملف يجعل التوقيع غير صالح. للاحتفاظ بالملف الموقّع، ألغِ الأمر ثم استخدم "حفظ باسم" من قائمة ملف.',
    save: 'الحفظ على أي حال',
    cancel: 'إلغاء',
  } satisfies Keys,
  pt: {
    message: 'Este PDF tem uma assinatura com certificado.',
    detail:
      'Alterar este arquivo torna a assinatura inválida. Para manter o arquivo assinado, cancele e use "Salvar Como" no menu Arquivo.',
    save: 'Salvar mesmo assim',
    cancel: 'Cancelar',
  } satisfies Keys,
  it: {
    message: 'Questo PDF contiene una firma con certificato.',
    detail:
      'Se si modifica questo file, la firma non è più valida. Per conservare il file firmato, annullare e usare "Salva con nome" nel menu File.',
    save: 'Salva comunque',
    cancel: 'Annulla',
  } satisfies Keys,
  pl: {
    message: 'Ten plik PDF ma podpis certyfikatem.',
    detail:
      'Zmiana tego pliku unieważni podpis. Aby zachować podpisany plik, anuluj i użyj polecenia „Zapisz jako” w menu Plik.',
    save: 'Zapisz mimo to',
    cancel: 'Anuluj',
  } satisfies Keys,
  cs: {
    message: 'Tento PDF soubor je podepsán certifikátem.',
    detail:
      'Změnou souboru přestane být podpis platný. Chcete-li podepsaný soubor zachovat, zvolte Zrušit a použijte „Uložit jako“ v nabídce Soubor.',
    save: 'Přesto uložit',
    cancel: 'Zrušit',
  } satisfies Keys,
  nl: {
    message: 'Deze PDF heeft een certificaathandtekening.',
    detail:
      'Als u dit bestand wijzigt, wordt de handtekening ongeldig. Annuleer en gebruik "Opslaan als" in het menu Bestand om het ondertekende bestand te behouden.',
    save: 'Toch opslaan',
    cancel: 'Annuleren',
  } satisfies Keys,
  ms: {
    message: 'PDF ini mempunyai tandatangan sijil.',
    detail:
      'Mengubah fail ini menjadikan tandatangan tidak sah. Untuk mengekalkan fail yang ditandatangani, batalkan dan gunakan "Simpan Sebagai" dalam menu Fail.',
    save: 'Simpan Juga',
    cancel: 'Batal',
  } satisfies Keys,
  he: {
    message: 'קובץ PDF זה חתום באמצעות אישור.',
    detail:
      'שינוי הקובץ יבטל את תוקף החתימה. כדי לשמור את הקובץ החתום, בטלו והשתמשו ב"שמירה בשם" בתפריט קובץ.',
    save: 'שמירה בכל זאת',
    cancel: 'ביטול',
  } satisfies Keys,
  hi: {
    message: 'इस PDF में प्रमाणपत्र हस्ताक्षर है।',
    detail:
      'इस फ़ाइल को बदलने पर हस्ताक्षर अमान्य हो जाएगा। हस्ताक्षरित फ़ाइल बनाए रखने के लिए रद्द करें और फ़ाइल मेनू में "इस रूप में सहेजें" का उपयोग करें।',
    save: 'फिर भी सहेजें',
    cancel: 'रद्द करें',
  } satisfies Keys,
  'zh-TW': {
    message: '此 PDF 帶有憑證簽章。',
    detail:
      '變更此檔案後簽章將失效。若要保留已簽署的檔案，請取消，然後使用檔案選單中的「另存新檔」。',
    save: '仍要儲存',
    cancel: '取消',
  } satisfies Keys,
  vi: {
    message: 'PDF này có chữ ký bằng chứng chỉ.',
    detail:
      'Thay đổi tệp này sẽ làm chữ ký mất hiệu lực. Để giữ tệp đã ký, hãy hủy và dùng "Lưu dưới dạng" trong menu Tệp.',
    save: 'Vẫn lưu',
    cancel: 'Hủy',
  } satisfies Keys,
  tr: {
    message: 'Bu PDF bir sertifika imzası taşıyor.',
    detail:
      'Bu dosyayı değiştirmek imzayı geçersiz kılar. İmzalı dosyayı korumak için iptal edin ve Dosya menüsündeki "Farklı kaydet" komutunu kullanın.',
    save: 'Yine de kaydet',
    cancel: 'İptal',
  } satisfies Keys,
})

const label = createI18n(SIGNATURE_GUARD_STRINGS)

/** What a rewrite of these bytes would do to their certificate signatures */
export type SignatureRisk =
  /** no signature, or every one of them is broken already */
  | 'none'
  /** at least one signature still holds */
  | 'breaks'
  /** a password hides whether the signatures still hold */
  | 'unknown'

export async function signatureRisk(bytes: Uint8Array): Promise<SignatureRisk> {
  const raw = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  // a signature dictionary is never compressed, so most files stop at this scan
  if (!raw.includes('/ByteRange')) return 'none'
  if (pdfLooksEncrypted(bytes)) return 'unknown'
  const { readPdfSignatures } = await import('./pdf-signatures')
  const signatures = await readPdfSignatures(bytes)
  return signatures.some((signature) => signature.status !== 'invalid') ? 'breaks' : 'none'
}

/** Ask whether the open signed file may be written over; Cancel is the default */
export async function confirmSignatureLoss(
  parent: BrowserWindow | null,
  lang: string,
): Promise<boolean> {
  const t = (key: keyof Keys) => label(normalizeLang(lang), key)
  const { dialog } = await import('electron')
  const box = {
    type: 'warning' as const,
    message: t('message'),
    detail: t('detail'),
    buttons: [t('save'), t('cancel')],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
  }
  const { response } =
    parent && !parent.isDestroyed()
      ? await dialog.showMessageBox(parent, box)
      : await dialog.showMessageBox(box)
  return response === 0
}
