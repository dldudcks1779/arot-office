import type { zh } from './zh'

export const hi = {
  scanInsertEntry: 'स्कैन कर जोड़ें',
  scanInsertTitle: 'स्कैन करके जोड़ें',
  scanInsertStartHint:
    'स्कैन किए गए पृष्ठ सीधे इस PDF में जुड़ जाते हैं और बंद करने पर अस्थायी स्कैन हट जाता है।',
  scanInsertAction: 'जोड़ें',
  scanInsertPageSizeHint:
    'जुड़ने वाले पृष्ठ पिछले पृष्ठ के आकार के बराबर होंगे (शुरुआत में जोड़ने पर अगले पृष्ठ के)।',
  scanInsertSheetCount: '{n} स्कैन किए गए पृष्ठ जोड़ें।',
  scanInsertPreparing: 'स्कैन किए गए पृष्ठ तैयार हो रहे हैं…',
  scanInsertFailed: 'स्कैन किए गए पृष्ठ नहीं जोड़े जा सके।',
} as const satisfies Record<keyof typeof zh, string>
