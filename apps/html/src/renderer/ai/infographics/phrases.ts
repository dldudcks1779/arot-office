/**
 * The few words an infographic writes into the document itself, in the
 * document's language. These are document content, not screen texts, so they
 * live here and not in the UI dictionaries: they follow the page's
 * `<html lang>`, not the app language.
 */
import { normalizeLang, type Lang } from '@genoffice/i18n'

export interface InfographicPhrases {
  /** Shown in every diagram drawn from made-up example data. */
  sample: string
  /** Starts the line that names the material the values come from. */
  source: string
  /** Explains the computed share written next to an original value. */
  shareNote: string
  /** The computed total of a donut's parts. */
  total: string
  /** A time of a line chart without a value. */
  noData: string
  /** The computed rate of an actual value against its target. */
  achieved: string
  /** The part of the actual value above the target. */
  above: string
  /** The part still missing to reach the target. */
  below: string
  /** Tells the reader that a pyramid's level widths are not quantities. */
  pyramidNote: string
  /** The link from the last stage of a cycle back to the first. */
  cycleBack: string
}

export const INFOGRAPHIC_PHRASES: Record<Lang, InfographicPhrases> = {
  en: {
    sample: 'Example data – not real figures',
    source: 'Source',
    shareNote: '% = share of the total, calculated from the values',
    total: 'Total',
    noData: 'No data',
    achieved: 'Achieved',
    above: 'Above target',
    below: 'Short of target',
    pyramidNote: 'Level widths show order, not amounts',
    cycleBack: 'Back to the first stage',
  },
  ko: {
    sample: '예시 자료 – 실제 수치가 아닙니다',
    source: '출처',
    shareNote: '% = 전체에서 차지하는 비중(값으로 계산)',
    total: '합계',
    noData: '자료 없음',
    achieved: '달성률',
    above: '목표 초과',
    below: '목표까지 남음',
    pyramidNote: '층의 너비는 순서만 나타내며 양이 아닙니다',
    cycleBack: '처음 단계로 돌아감',
  },
  ja: {
    sample: '例示データ – 実際の数値ではありません',
    source: '出典',
    shareNote: '% = 合計に占める割合(値から計算)',
    total: '合計',
    noData: 'データなし',
    achieved: '達成率',
    above: '目標超過',
    below: '目標まで残り',
    pyramidNote: '段の幅は順序を示し、量ではありません',
    cycleBack: '最初の段階に戻る',
  },
  zh: {
    sample: '示例数据 – 非真实数值',
    source: '来源',
    shareNote: '% = 占总数的比例(根据数值计算)',
    total: '合计',
    noData: '无数据',
    achieved: '达成率',
    above: '超出目标',
    below: '距目标尚差',
    pyramidNote: '各层宽度仅表示顺序,不表示数量',
    cycleBack: '回到第一阶段',
  },
  'zh-TW': {
    sample: '示例資料 – 非真實數值',
    source: '來源',
    shareNote: '% = 占總數的比例(依數值計算)',
    total: '合計',
    noData: '無資料',
    achieved: '達成率',
    above: '超出目標',
    below: '距目標尚差',
    pyramidNote: '各層寬度僅表示順序,不表示數量',
    cycleBack: '回到第一階段',
  },
  fr: {
    sample: 'Données d’exemple – pas de chiffres réels',
    source: 'Source',
    shareNote: '% = part du total, calculée à partir des valeurs',
    total: 'Total',
    noData: 'Pas de données',
    achieved: 'Taux de réalisation',
    above: 'Au-delà de l’objectif',
    below: 'Reste pour atteindre l’objectif',
    pyramidNote: 'La largeur des niveaux indique l’ordre, pas une quantité',
    cycleBack: 'Retour à la première étape',
  },
  de: {
    sample: 'Beispieldaten – keine echten Zahlen',
    source: 'Quelle',
    shareNote: '% = Anteil an der Summe, aus den Werten berechnet',
    total: 'Summe',
    noData: 'Keine Daten',
    achieved: 'Zielerreichung',
    above: 'Über dem Ziel',
    below: 'Bis zum Ziel fehlen',
    pyramidNote: 'Die Breite der Stufen zeigt die Reihenfolge, keine Menge',
    cycleBack: 'Zurück zur ersten Stufe',
  },
  es: {
    sample: 'Datos de ejemplo: no son cifras reales',
    source: 'Fuente',
    shareNote: '% = proporción del total, calculada a partir de los valores',
    total: 'Total',
    noData: 'Sin datos',
    achieved: 'Cumplimiento',
    above: 'Por encima del objetivo',
    below: 'Falta para el objetivo',
    pyramidNote: 'El ancho de cada nivel indica el orden, no una cantidad',
    cycleBack: 'Vuelta a la primera etapa',
  },
  th: {
    sample: 'ข้อมูลตัวอย่าง – ไม่ใช่ตัวเลขจริง',
    source: 'แหล่งที่มา',
    shareNote: '% = สัดส่วนของทั้งหมด คำนวณจากค่า',
    total: 'รวม',
    noData: 'ไม่มีข้อมูล',
    achieved: 'อัตราความสำเร็จ',
    above: 'เกินเป้าหมาย',
    below: 'ยังขาดจากเป้าหมาย',
    pyramidNote: 'ความกว้างของแต่ละชั้นแสดงลำดับ ไม่ใช่ปริมาณ',
    cycleBack: 'กลับไปยังขั้นแรก',
  },
  id: {
    sample: 'Data contoh – bukan angka sebenarnya',
    source: 'Sumber',
    shareNote: '% = bagian dari total, dihitung dari nilai',
    total: 'Total',
    noData: 'Tidak ada data',
    achieved: 'Capaian',
    above: 'Di atas target',
    below: 'Kurang dari target',
    pyramidNote: 'Lebar tingkat menunjukkan urutan, bukan jumlah',
    cycleBack: 'Kembali ke tahap pertama',
  },
  ru: {
    sample: 'Пример данных – не реальные цифры',
    source: 'Источник',
    shareNote: '% = доля от общего, рассчитана по значениям',
    total: 'Итого',
    noData: 'Нет данных',
    achieved: 'Выполнение',
    above: 'Сверх цели',
    below: 'До цели осталось',
    pyramidNote: 'Ширина уровня показывает порядок, а не количество',
    cycleBack: 'Возврат к первому этапу',
  },
  ar: {
    sample: 'بيانات توضيحية – ليست أرقامًا حقيقية',
    source: 'المصدر',
    shareNote: '% = الحصة من الإجمالي، محسوبة من القيم',
    total: 'الإجمالي',
    noData: 'لا توجد بيانات',
    achieved: 'نسبة الإنجاز',
    above: 'فوق الهدف',
    below: 'المتبقي لبلوغ الهدف',
    pyramidNote: 'عرض المستويات يبيّن الترتيب لا الكمية',
    cycleBack: 'العودة إلى المرحلة الأولى',
  },
  pt: {
    sample: 'Dados de exemplo – não são números reais',
    source: 'Fonte',
    shareNote: '% = parcela do total, calculada a partir dos valores',
    total: 'Total',
    noData: 'Sem dados',
    achieved: 'Atingimento',
    above: 'Acima da meta',
    below: 'Falta para a meta',
    pyramidNote: 'A largura dos níveis indica a ordem, não uma quantidade',
    cycleBack: 'Volta à primeira etapa',
  },
  it: {
    sample: 'Dati di esempio – non sono cifre reali',
    source: 'Fonte',
    shareNote: '% = quota del totale, calcolata dai valori',
    total: 'Totale',
    noData: 'Nessun dato',
    achieved: 'Raggiungimento',
    above: 'Oltre l’obiettivo',
    below: 'Mancante all’obiettivo',
    pyramidNote: 'La larghezza dei livelli indica l’ordine, non una quantità',
    cycleBack: 'Ritorno alla prima fase',
  },
  pl: {
    sample: 'Dane przykładowe – nie są to prawdziwe liczby',
    source: 'Źródło',
    shareNote: '% = udział w całości, obliczony z wartości',
    total: 'Razem',
    noData: 'Brak danych',
    achieved: 'Realizacja',
    above: 'Powyżej celu',
    below: 'Brakuje do celu',
    pyramidNote: 'Szerokość poziomów pokazuje kolejność, nie ilość',
    cycleBack: 'Powrót do pierwszego etapu',
  },
  cs: {
    sample: 'Ukázková data – nejde o skutečná čísla',
    source: 'Zdroj',
    shareNote: '% = podíl na celku, vypočtený z hodnot',
    total: 'Celkem',
    noData: 'Bez údajů',
    achieved: 'Plnění',
    above: 'Nad cílem',
    below: 'Do cíle chybí',
    pyramidNote: 'Šířka úrovní ukazuje pořadí, ne množství',
    cycleBack: 'Návrat k první fázi',
  },
  nl: {
    sample: 'Voorbeeldgegevens – geen echte cijfers',
    source: 'Bron',
    shareNote: '% = aandeel in het totaal, berekend uit de waarden',
    total: 'Totaal',
    noData: 'Geen gegevens',
    achieved: 'Behaald',
    above: 'Boven het doel',
    below: 'Nog tot het doel',
    pyramidNote: 'De breedte van een niveau geeft de volgorde aan, geen hoeveelheid',
    cycleBack: 'Terug naar de eerste fase',
  },
  ms: {
    sample: 'Data contoh – bukan angka sebenar',
    source: 'Sumber',
    shareNote: '% = bahagian daripada jumlah, dikira daripada nilai',
    total: 'Jumlah',
    noData: 'Tiada data',
    achieved: 'Pencapaian',
    above: 'Melebihi sasaran',
    below: 'Kurang daripada sasaran',
    pyramidNote: 'Lebar peringkat menunjukkan susunan, bukan kuantiti',
    cycleBack: 'Kembali ke peringkat pertama',
  },
  he: {
    sample: 'נתוני דוגמה – לא מספרים אמיתיים',
    source: 'מקור',
    shareNote: '% = חלק מהסך הכול, מחושב מהערכים',
    total: 'סך הכול',
    noData: 'אין נתונים',
    achieved: 'שיעור עמידה ביעד',
    above: 'מעל היעד',
    below: 'חסר עד היעד',
    pyramidNote: 'רוחב הרמות מציין סדר, לא כמות',
    cycleBack: 'חזרה לשלב הראשון',
  },
  hi: {
    sample: 'उदाहरण डेटा – वास्तविक आँकड़े नहीं',
    source: 'स्रोत',
    shareNote: '% = कुल में हिस्सा, मानों से गणना किया गया',
    total: 'कुल',
    noData: 'कोई डेटा नहीं',
    achieved: 'उपलब्धि',
    above: 'लक्ष्य से अधिक',
    below: 'लक्ष्य तक शेष',
    pyramidNote: 'स्तरों की चौड़ाई क्रम दिखाती है, मात्रा नहीं',
    cycleBack: 'पहले चरण पर वापस',
  },
  vi: {
    sample: 'Dữ liệu mẫu – không phải số liệu thật',
    source: 'Nguồn',
    shareNote: '% = tỷ lệ trên tổng, tính từ các giá trị',
    total: 'Tổng',
    noData: 'Không có dữ liệu',
    achieved: 'Mức đạt',
    above: 'Vượt mục tiêu',
    below: 'Còn thiếu so với mục tiêu',
    pyramidNote: 'Độ rộng các tầng chỉ thể hiện thứ tự, không phải số lượng',
    cycleBack: 'Quay lại giai đoạn đầu',
  },
  tr: {
    sample: 'Örnek veriler – gerçek rakamlar değildir',
    source: 'Kaynak',
    shareNote: '% = toplam içindeki pay, değerlerden hesaplandı',
    total: 'Toplam',
    noData: 'Veri yok',
    achieved: 'Gerçekleşme',
    above: 'Hedefin üstünde',
    below: 'Hedefe kalan',
    pyramidNote: 'Katman genişliği sırayı gösterir, miktarı değil',
    cycleBack: 'İlk aşamaya dönüş',
  },
}

/** The phrases for a document language tag such as `ko-KR`; English when the tag is empty or unknown. */
export function infographicPhrases(lang: string): InfographicPhrases {
  return INFOGRAPHIC_PHRASES[normalizeLang(lang)]
}
