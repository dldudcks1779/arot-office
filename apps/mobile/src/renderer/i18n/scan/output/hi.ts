import type { zh } from './zh'

export const hi = {
  scanPaperLabel: 'कागज़ का आकार',
  scanPaperImageSize: 'छवि का आकार',
  scanQualityLabel: 'गुणवत्ता',
  scanQualityOriginal: 'मूल गुणवत्ता',
  scanQualityBalanced: 'संतुलित',
  scanQualityCompact: 'छोटा',
  scanQualityEstimate: 'अनुमानित आकार: ~{size}',
  scanRecentNamesLabel: 'हाल के नाम',
  scanCopyAllText: 'सभी टेक्स्ट कॉपी करें',
  scanCopiedTextToast: 'सभी पृष्ठों का टेक्स्ट कॉपी हो गया।',
  scanAskAi: 'AI से पूछें',
  scanDeleteAfterExportConfirm: 'एक्सपोर्ट पूरा हो गया। क्या यह बंडल हटाएं?',
  scanDeleteAfterExportDelete: 'हटाएं',
  scanDeleteAfterExportKeep: 'रखें',
  scanErrStorageFull: 'स्टोरेज स्थान पर्याप्त नहीं है। आपका बंडल सुरक्षित है।',
  scanErrCopyFailed: 'टेक्स्ट कॉपी नहीं हो सका।',
} as const satisfies Record<keyof typeof zh, string>
