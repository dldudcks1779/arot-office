import type { zh } from './zh'

export const th = {
  pageGrid: 'ตารางหน้า',
  pageGridTip:
    'ดูทุกหน้าแบบตาราง ดับเบิลคลิกหรือกด Enter เพื่อเปิดหน้าที่เลือก หรือกด Esc เพื่อปิด',
  pageGridCount: '{total} หน้า',
  pageGridSelected: 'เลือกแล้ว {count} หน้า',
  pageGridSizeLabel: 'ขนาดภาพขนาดย่อ',
  pageGridSmaller: 'ย่อขนาด',
  pageGridLarger: 'ขยายขนาด',
  pageGridClose: 'กลับสู่มุมมองอ่าน',
  pageGridPageLabel: 'หน้า {page}',
} satisfies Record<keyof typeof zh, string>
