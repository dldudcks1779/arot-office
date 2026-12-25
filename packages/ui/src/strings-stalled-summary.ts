import { format, type Lang } from '@genoffice/i18n'

/** Maximum number of completed step summaries listed in a stalled-run wrap-up. */
export const MAX_STALLED_SUMMARY_ITEMS = 5

export interface StalledRunSummaryLabels {
  /** Lead sentence explaining that repeated verification ended the run cleanly. */
  readonly lead: string
  /** Heading introducing the concise list of completed work steps. */
  readonly completedHeader: string
  /** Overflow bullet when more than MAX_STALLED_SUMMARY_ITEMS unique steps ran; contains `{n}`. */
  readonly moreSteps: string
}

export interface StalledRunSummaryTool {
  readonly summary?: string | undefined
  readonly isError?: boolean | undefined
  readonly hiddenFromSteps?: boolean | undefined
}

export const STALLED_RUN_SUMMARY_LABELS: Record<Lang, StalledRunSummaryLabels> = {
  zh: {
    lead: '由于连续出现重复核对步骤，已在此结束并保留目前已应用的修改。',
    completedHeader: '已完成的操作：',
    moreSteps: '其余 {n} 项',
  },
  en: {
    lead: 'Stopped after repeated verification steps and kept the changes applied so far.',
    completedHeader: 'Completed steps:',
    moreSteps: '{n} more',
  },
  ja: {
    lead: '確認の繰り返しが続いたため、ここまでに反映した内容で完了しました。',
    completedHeader: '完了した作業:',
    moreSteps: 'ほか {n} 件',
  },
  ko: {
    lead: '반복 확인 단계가 이어져 여기까지 적용된 내용으로 마무리했습니다.',
    completedHeader: '완료된 작업:',
    moreSteps: '외 {n}건',
  },
  fr: {
    lead: 'Arrêté après plusieurs étapes de vérification répétées, tout en conservant les modifications déjà appliquées.',
    completedHeader: 'Étapes terminées :',
    moreSteps: '{n} autres',
  },
  de: {
    lead: 'Nach wiederholten Prüfschritten beendet; die bisher vorgenommenen Änderungen bleiben erhalten.',
    completedHeader: 'Abgeschlossene Schritte:',
    moreSteps: '{n} weitere',
  },
  es: {
    lead: 'Se detuvo tras varios pasos repetidos de verificación y se conservaron los cambios aplicados hasta aquí.',
    completedHeader: 'Pasos completados:',
    moreSteps: '{n} más',
  },
  th: {
    lead: 'หยุดการทำงานหลังมีขั้นตอนตรวจสอบซ้ำหลายครั้ง โดยคงการแก้ไขที่ทำไว้จนถึงตรงนี้',
    completedHeader: 'ขั้นตอนที่เสร็จแล้ว:',
    moreSteps: 'และอีก {n} รายการ',
  },
  id: {
    lead: 'Dihentikan setelah langkah pemeriksaan berulang dan perubahan yang sudah diterapkan tetap dipertahankan.',
    completedHeader: 'Langkah selesai:',
    moreSteps: '{n} lainnya',
  },
  ru: {
    lead: 'Работа завершена из-за повторяющихся проверок; все уже внесённые изменения сохранены.',
    completedHeader: 'Выполненные шаги:',
    moreSteps: 'и ещё {n}',
  },
  ar: {
    lead: 'توقف العمل بعد تكرار خطوات التحقق، مع الإبقاء على التعديلات المطبّقة حتى الآن.',
    completedHeader: 'الخطوات المكتملة:',
    moreSteps: 'و{n} أخرى',
  },
  pt: {
    lead: 'Encerrado após etapas repetidas de verificação, mantendo as alterações aplicadas até aqui.',
    completedHeader: 'Etapas concluídas:',
    moreSteps: 'mais {n}',
  },
  it: {
    lead: 'Interrotto dopo ripetuti passaggi di verifica, mantenendo le modifiche applicate fin qui.',
    completedHeader: 'Passaggi completati:',
    moreSteps: 'altri {n}',
  },
  pl: {
    lead: 'Zakończono po powtarzających się krokach weryfikacji i zachowano dotąd wprowadzone zmiany.',
    completedHeader: 'Wykonane kroki:',
    moreSteps: 'i jeszcze {n}',
  },
  cs: {
    lead: 'Ukončeno po opakovaných krocích ověřování; dosud provedené změny zůstaly zachovány.',
    completedHeader: 'Dokončené kroky:',
    moreSteps: 'a dalších {n}',
  },
  nl: {
    lead: 'Gestopt na herhaalde controlestappen; de tot nu toe doorgevoerde wijzigingen zijn behouden.',
    completedHeader: 'Voltooide stappen:',
    moreSteps: 'nog {n}',
  },
  ms: {
    lead: 'Dihentikan selepas langkah semakan berulang dan perubahan yang telah digunakan setakat ini dikekalkan.',
    completedHeader: 'Langkah selesai:',
    moreSteps: '{n} lagi',
  },
  he: {
    lead: 'העבודה הסתיימה לאחר שלבי בדיקה חוזרים, והשינויים שבוצעו עד כאן נשמרו.',
    completedHeader: 'שלבים שהושלמו:',
    moreSteps: 'ועוד {n}',
  },
  hi: {
    lead: 'बार-बार जाँच के चरण दोहराए जाने के कारण काम यहीं पूरा किया गया और अब तक किए गए बदलाव सुरक्षित रखे गए हैं।',
    completedHeader: 'पूर्ण हुए चरण:',
    moreSteps: 'और {n} अन्य',
  },
  'zh-TW': {
    lead: '由於連續出現重複核對步驟，已在此結束並保留目前已套用的修改。',
    completedHeader: '已完成的操作：',
    moreSteps: '其餘 {n} 項',
  },
  vi: {
    lead: 'Đã dừng sau nhiều bước kiểm tra lặp lại và giữ nguyên các thay đổi đã áp dụng đến đây.',
    completedHeader: 'Các bước đã hoàn thành:',
    moreSteps: 'và {n} bước khác',
  },
  tr: {
    lead: 'Yinelenen doğrulama adımları nedeniyle çalışma burada sonlandırıldı ve şimdiye kadar uygulanan değişiklikler korundu.',
    completedHeader: 'Tamamlanan adımlar:',
    moreSteps: '{n} adım daha',
  },
}

/**
 * Deterministic localized summary used when an AI run auto-finishes after
 * repeated verification steps without producing a final reply. Appends a short,
 * deduplicated list of completed non-error, non-hidden tool summaries when any
 * exist.
 */
export function formatStalledRunSummary(
  lang: Lang,
  tools: readonly StalledRunSummaryTool[],
): string {
  const labels = STALLED_RUN_SUMMARY_LABELS[lang] ?? STALLED_RUN_SUMMARY_LABELS.en
  const uniqueSummaries: string[] = []
  const seen = new Set<string>()

  for (const tool of tools) {
    if (tool.isError === true || tool.hiddenFromSteps === true) continue
    const summary = (tool.summary ?? '').replace(/\s+/g, ' ').trim()
    if (summary.length === 0 || seen.has(summary)) continue
    seen.add(summary)
    uniqueSummaries.push(summary)
  }

  if (uniqueSummaries.length === 0) return labels.lead

  const shown = uniqueSummaries.slice(0, MAX_STALLED_SUMMARY_ITEMS)
  const remaining = uniqueSummaries.length - shown.length
  const lines = shown.map((summary) => `- ${summary}`)
  if (remaining > 0) {
    lines.push(`- ${format(labels.moreSteps, { n: remaining })}`)
  }

  return `${labels.lead}\n\n${labels.completedHeader}\n${lines.join('\n')}`
}
