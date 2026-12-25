import type { zh } from './zh'

export const hi = {
  pageGrid: 'पृष्ठ ग्रिड',
  pageGridTip:
    'सभी पृष्ठों को ग्रिड में देखें। पृष्ठ खोलने के लिए डबल-क्लिक करें या Enter दबाएँ, या बंद करने के लिए Esc दबाएँ।',
  pageGridCount: '{total} पृष्ठ',
  pageGridSelected: '{count} चयनित',
  pageGridSizeLabel: 'थंबनेल आकार',
  pageGridSmaller: 'छोटा',
  pageGridLarger: 'बड़ा',
  pageGridClose: 'पढ़ने के दृश्य पर लौटें',
  pageGridPageLabel: 'पृष्ठ {page}',
} satisfies Record<keyof typeof zh, string>
