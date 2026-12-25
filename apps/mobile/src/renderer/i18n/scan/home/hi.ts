import type { zh } from './zh'

export const hi = {
  scanHomeActionDocument: 'दस्तावेज़',
  scanHomeActionBook: 'पुस्तक',
  scanHomeActionPhotos: 'फ़ोटो से आयात करें',
  scanHomeDraftsHeading: 'जारी स्कैन',
  scanHomeDraftPages: '{n} पृष्ठ',
  scanHomeDraftExported: 'निर्यात किया गया',
  scanHomeDraftMenu: '{name} के लिए मेनू',
  scanHomeDraftDelete: 'हटाएँ',
  scanHomeDraftDeleteConfirm: 'क्या "{name}" को स्थायी रूप से हटाएँ? इसे वापस नहीं लाया जा सकता।',
  scanHomeDraftDeletedToast: 'स्कैन बंडल हटाया गया।',
  scanHomeEmptyTitle: 'कोई जारी स्कैन नहीं है।',
  scanHomeEmptyBody: 'ऊपर दस्तावेज़ स्कैन शुरू करें या फ़ोटो आयात करें, आपका काम यहाँ सहेजा रहेगा।',
  scanHomeMlKitDeclinedHint:
    'Google स्कैनर सूचना अस्वीकार की गई: दस्तावेज़ फ़ोटो आयात करता है और टेक्स्ट पहचान बंद है।',
  scanStorageTitle: 'जारी स्कैन',
  scanStorageSummary: '{count} बंडल · {size}',
  scanStorageDeleteAll: 'सभी हटाएँ',
  scanStorageDeleteAllAria: 'सभी जारी स्कैन हटाएँ',
  scanStorageDeleteAllTitle: 'क्या सभी जारी स्कैन हटाएँ?',
  scanStorageDeleteAllBody:
    'यह {count} सहेजे गए स्कैन बंडल ({size}) को स्थायी रूप से हटा देगा। इसे वापस नहीं लाया जा सकता।',
  scanShortcutDisabledToast: 'दस्तावेज़ स्कैन का उपयोग करने के लिए सेटिंग्स में PDF टूल चालू करें।',
  scanHomeDraftDeleteBusy: 'खुले हुए या कैप्चर हो रहे स्कैन बंडल को हटाया नहीं जा सकता।',
  scanStorageDeleteAllPartial: '{size} खाली किया गया। उपयोग में चल रहे {remaining} बंडल रखे गए।',
  scanStorageDeleteAllBusy:
    'वर्तमान में उपयोग में चल रहे {remaining} स्कैन बंडल हटाए नहीं जा सकते।',
} as const satisfies Record<keyof typeof zh, string>
