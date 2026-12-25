; What a person is told when installing would end a recording (decision 0260).
; Picked by the installer's language at run time: a LangString would have to be
; set for every language the installer carries, and one left out stops the build.
; This file is UTF-8 with a byte order mark, so that NSIS reads it as such.
!macro GenOfficeRecordingWarning OUT
  StrCpy ${OUT} "A voice note is being recorded. Press OK to finish the recording and install; the sound so far stays in the list of unsaved recordings. Press Cancel to keep recording and not install."
  ${If} $LANGUAGE == 1042 ; ko
    StrCpy ${OUT} "녹음 노트가 지금 녹음하고 있습니다. [확인]을 누르면 녹음을 마치고 설치합니다. 지금까지의 소리는 저장하지 않은 녹음 목록에 남습니다. [취소]를 누르면 설치하지 않고 녹음을 계속합니다."
  ${ElseIf} $LANGUAGE == 1025 ; ar
    StrCpy ${OUT} "تسجيل صوتي جارٍ الآن. اضغط «موافق» لإنهاء التسجيل والتثبيت؛ يبقى الصوت المسجّل حتى الآن في قائمة التسجيلات غير المحفوظة. اضغط «إلغاء» لمتابعة التسجيل دون التثبيت."
  ${ElseIf} $LANGUAGE == 1029 ; cs
    StrCpy ${OUT} "Právě probíhá nahrávání hlasové poznámky. Stisknutím OK nahrávání ukončíte a nainstalujete; dosavadní zvuk zůstane v seznamu neuložených nahrávek. Stisknutím Zrušit budete nahrávat dál bez instalace."
  ${ElseIf} $LANGUAGE == 1031 ; de
    StrCpy ${OUT} "Gerade wird eine Sprachnotiz aufgenommen. Mit OK wird die Aufnahme beendet und installiert; der bisherige Ton bleibt in der Liste der nicht gespeicherten Aufnahmen. Mit Abbrechen geht die Aufnahme ohne Installation weiter."
  ${ElseIf} $LANGUAGE == 1034 ; es
    StrCpy ${OUT} "Se está grabando una nota de voz. Pulsa Aceptar para terminar la grabación e instalar; el sonido grabado hasta ahora queda en la lista de grabaciones sin guardar. Pulsa Cancelar para seguir grabando sin instalar."
  ${ElseIf} $LANGUAGE == 3082 ; es
    StrCpy ${OUT} "Se está grabando una nota de voz. Pulsa Aceptar para terminar la grabación e instalar; el sonido grabado hasta ahora queda en la lista de grabaciones sin guardar. Pulsa Cancelar para seguir grabando sin instalar."
  ${ElseIf} $LANGUAGE == 1036 ; fr
    StrCpy ${OUT} "Une note vocale est en cours d’enregistrement. Appuyez sur OK pour terminer l’enregistrement et installer ; le son obtenu jusqu’ici reste dans la liste des enregistrements non sauvegardés. Appuyez sur Annuler pour continuer à enregistrer sans installer."
  ${ElseIf} $LANGUAGE == 1037 ; he
    StrCpy ${OUT} "מתבצעת עכשיו הקלטה של פתק קולי. לחצו על אישור כדי לסיים את ההקלטה ולהתקין; הקול שהוקלט עד עכשיו נשאר ברשימת ההקלטות שלא נשמרו. לחצו על ביטול כדי להמשיך להקליט בלי להתקין."
  ${ElseIf} $LANGUAGE == 1081 ; hi
    StrCpy ${OUT} "अभी एक वॉइस नोट रिकॉर्ड हो रहा है। रिकॉर्डिंग समाप्त करके इंस्टॉल करने के लिए ठीक दबाएँ; अब तक की आवाज़ बिना सहेजी रिकॉर्डिंग की सूची में रहेगी। इंस्टॉल किए बिना रिकॉर्डिंग जारी रखने के लिए रद्द करें दबाएँ।"
  ${ElseIf} $LANGUAGE == 1057 ; id
    StrCpy ${OUT} "Catatan suara sedang direkam. Tekan OK untuk mengakhiri perekaman dan memasang; suara sejauh ini tetap ada di daftar rekaman yang belum disimpan. Tekan Batal untuk terus merekam tanpa memasang."
  ${ElseIf} $LANGUAGE == 1040 ; it
    StrCpy ${OUT} "È in corso la registrazione di una nota vocale. Premi OK per terminare la registrazione e installare; il suono registrato finora resta nell’elenco delle registrazioni non salvate. Premi Annulla per continuare a registrare senza installare."
  ${ElseIf} $LANGUAGE == 1041 ; ja
    StrCpy ${OUT} "ボイスメモを録音中です。［OK］を押すと録音を終了してインストールします。ここまでの音声は保存していない録音の一覧に残ります。［キャンセル］を押すとインストールせずに録音を続けます。"
  ${ElseIf} $LANGUAGE == 1086 ; ms
    StrCpy ${OUT} "Nota suara sedang dirakam. Tekan OK untuk menamatkan rakaman dan memasang; bunyi setakat ini kekal dalam senarai rakaman yang belum disimpan. Tekan Batal untuk terus merakam tanpa memasang."
  ${ElseIf} $LANGUAGE == 1043 ; nl
    StrCpy ${OUT} "Er wordt een spraaknotitie opgenomen. Druk op OK om de opname te beëindigen en te installeren; het geluid tot nu toe blijft in de lijst met niet-opgeslagen opnamen. Druk op Annuleren om door te gaan met opnemen zonder te installeren."
  ${ElseIf} $LANGUAGE == 1045 ; pl
    StrCpy ${OUT} "Trwa nagrywanie notatki głosowej. Naciśnij OK, aby zakończyć nagrywanie i zainstalować; dotychczasowy dźwięk zostanie na liście niezapisanych nagrań. Naciśnij Anuluj, aby nagrywać dalej bez instalacji."
  ${ElseIf} $LANGUAGE == 1046 ; pt
    StrCpy ${OUT} "Uma nota de voz está sendo gravada. Toque em OK para encerrar a gravação e instalar; o som até agora fica na lista de gravações não salvas. Toque em Cancelar para continuar gravando sem instalar."
  ${ElseIf} $LANGUAGE == 2070 ; pt
    StrCpy ${OUT} "Uma nota de voz está sendo gravada. Toque em OK para encerrar a gravação e instalar; o som até agora fica na lista de gravações não salvas. Toque em Cancelar para continuar gravando sem instalar."
  ${ElseIf} $LANGUAGE == 1049 ; ru
    StrCpy ${OUT} "Сейчас идёт запись голосовой заметки. Нажмите «ОК», чтобы завершить запись и установить; записанный звук останется в списке несохранённых записей. Нажмите «Отмена», чтобы продолжить запись без установки."
  ${ElseIf} $LANGUAGE == 1054 ; th
    StrCpy ${OUT} "กำลังอัดบันทึกเสียงอยู่ กดตกลงเพื่อจบการอัดเสียงและติดตั้ง เสียงจนถึงตอนนี้จะอยู่ในรายการเสียงที่ยังไม่ได้บันทึก กดยกเลิกเพื่ออัดเสียงต่อโดยไม่ติดตั้ง"
  ${ElseIf} $LANGUAGE == 1055 ; tr
    StrCpy ${OUT} "Şu anda bir sesli not kaydediliyor. Kaydı bitirip yüklemek için Tamam’a basın; şimdiye kadarki ses kaydedilmemiş ses kayıtları listesinde kalır. Yüklemeden kayda devam etmek için İptal’e basın."
  ${ElseIf} $LANGUAGE == 1066 ; vi
    StrCpy ${OUT} "Đang ghi âm một ghi chú thoại. Nhấn OK để kết thúc ghi âm và cài đặt; âm thanh đến lúc này vẫn nằm trong danh sách bản ghi chưa lưu. Nhấn Hủy để tiếp tục ghi âm mà không cài đặt."
  ${ElseIf} $LANGUAGE == 1028 ; zh-TW
    StrCpy ${OUT} "正在錄製語音筆記。按［確定］會結束錄音並安裝，到目前為止的聲音會留在未儲存錄音清單中。按［取消］則繼續錄音，不安裝。"
  ${ElseIf} $LANGUAGE == 2052 ; zh
    StrCpy ${OUT} "正在录制语音笔记。按［确定］会结束录音并安装，到目前为止的声音会留在未保存录音列表中。按［取消］则继续录音，不安装。"
  ${EndIf}
!macroend
