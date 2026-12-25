import type { zh } from './zh'

export const hi = {
  homeFolderListLabel: 'जोड़े गए फ़ोल्डर',
  homeFolderEmptyTitle: 'अभी कोई फ़ोल्डर नहीं जोड़ा गया',
  homeFolderEmptyBody:
    'अक्सर इस्तेमाल होने वाला फ़ोल्डर जोड़ें, उसके दस्तावेज़ और तस्वीरें यहीं दिखेंगी।',
  homeFolderLink: 'फ़ोल्डर जोड़ें',
  homeFolderRelink: 'फिर से जोड़ें',
  homeFolderRelinkNamed: '{name} फिर से जोड़ें',
  homeFolderOk: 'जुड़ा हुआ',
  homeFolderLostRevoked: 'इस फ़ोल्डर की अनुमति खत्म हो गई है। इसे फिर से जोड़ें।',
  homeFolderLostMissing:
    'यह फ़ोल्डर नहीं मिला। अगर आपने इसे हटाया या कहीं और ले गए हैं, तो फिर से जोड़ें।',
  homeFolderLost: 'फ़ोल्डर तक पहुँच नहीं हो पा रही। फ़ोल्डर फिर से जोड़ें।',
  homeFolderMenu: '{name} का मेनू',
  homeFolderRemove: 'हटाएँ',
  homeFolderRemoveTitle: '"{name}" फ़ोल्डर हटाएँ?',
  homeFolderRemoveBody:
    'इस फ़ोल्डर की फ़ाइलों की हाल की और पसंदीदा सूची की {count} प्रविष्टियाँ भी हट जाएँगी। फ़ाइलें खुद नहीं हटेंगी।',
  homeFolderRemoved: 'फ़ोल्डर हटा दिया गया।',
  homeFolderBack: 'ऊपर वाला फ़ोल्डर',
  homeFolderPath: 'मौजूदा फ़ोल्डर',
  homeFolderSubfolder: 'फ़ोल्डर',
  homeFolderInsideEmpty: 'इस फ़ोल्डर में खोलने लायक कोई दस्तावेज़ या तस्वीर नहीं है।',
  homeDeviceDocsTitle: 'इस डिवाइस के दस्तावेज़',
  homeDeviceDocsRowMeta: 'फ़ोन के सभी दस्तावेज़ एक सूची में',
  homeDeviceDocsAskBody:
    'इस फ़ोन पर HWP, Word, Excel, PDF और दूसरे दस्तावेज़ अपने-आप ढूँढकर यहाँ एक साथ दिखाता है।',
  homeDeviceDocsAskPrivacy:
    'दस्तावेज़ सिर्फ़ खोलने पर पढ़ा जाता है और कहीं भी भेजा नहीं जाता। अनुमति न देने पर भी सब कुछ पहले की तरह चलता है।',
  homeDeviceDocsAllow: 'अनुमति दें',
  homeDeviceDocsAllowHint:
    'खुलने वाले सेटिंग पेज में इस ऐप के लिए सभी फ़ाइलों का ऐक्सेस चालू करें, फिर वापस आएँ।',
  homeDeviceDocsNotGranted: 'अभी अनुमति नहीं मिली है। ज़रूरत हो तब फिर से टैप करें।',
  homeDeviceDocsBack: 'फ़ोल्डर सूची पर वापस',
  homeDeviceDocsLoading: 'दस्तावेज़ ढूँढे जा रहे हैं',
  homeDeviceDocsFailed: 'दस्तावेज़ों की सूची नहीं मिल सकी।',
  homeDeviceDocsRetry: 'फिर से ढूँढें',
  homeDeviceDocsEmpty: 'इस डिवाइस पर खोले जा सकने वाले दस्तावेज़ नहीं मिले।',
  homeDeviceDocsSearch: 'दस्तावेज़ के नाम से खोजें',
  homeDeviceDocsKinds: 'दस्तावेज़ का प्रकार',
  homeDeviceDocsKindAll: 'सभी',
  homeDeviceDocsKindHwp: 'HWP',
  homeDeviceDocsKindWord: 'Word',
  homeDeviceDocsKindExcel: 'Excel',
  homeDeviceDocsKindPdf: 'PDF',
  homeDeviceDocsKindPpt: 'PowerPoint',
  homeDeviceDocsKindOther: 'अन्य',
  homeDeviceDocsCount: '{count} दस्तावेज़',
  homeDeviceDocsNoMatch: 'कोई मेल खाता दस्तावेज़ नहीं है।',
  homeDeviceDocsMore: '{count} और दिखाएँ',
  homeDeviceDocsOpenFailed:
    'दस्तावेज़ नहीं खुल सका। हो सकता है वह हटा दिया गया हो, या सभी फ़ाइलों का ऐक्सेस बंद हो।',
} as const satisfies Record<keyof typeof zh, string>
