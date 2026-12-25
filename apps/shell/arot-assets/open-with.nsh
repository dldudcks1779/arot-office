; Show as an option in Open With without overriding the user's default.
!macro arotType ext
  WriteRegStr SHCTX "Software\Classes\arot-office.${ext}" "" "arot-office (.${ext})"
  WriteRegStr SHCTX "Software\Classes\arot-office.${ext}\DefaultIcon" "" "$INSTDIR\arot-office.exe,0"
  WriteRegStr SHCTX "Software\Classes\arot-office.${ext}\shell\open\command" "" '"$INSTDIR\arot-office.exe" "%1"'
  WriteRegStr SHCTX "Software\Classes\.${ext}\OpenWithProgids" "arot-office.${ext}" ""
!macroend
!macro arotRemove ext
  DeleteRegValue SHCTX "Software\Classes\.${ext}\OpenWithProgids" "arot-office.${ext}"
  DeleteRegKey SHCTX "Software\Classes\arot-office.${ext}"
!macroend
!macro arotFormats operation
  !insertmacro ${operation} "hwp"
  !insertmacro ${operation} "hwpx"
  !insertmacro ${operation} "xls"
  !insertmacro ${operation} "xlsx"
  !insertmacro ${operation} "ppt"
  !insertmacro ${operation} "pptx"
  !insertmacro ${operation} "doc"
  !insertmacro ${operation} "docx"
!macroend
!macro customInstall
  !insertmacro arotFormats arotType
!macroend
!macro customUnInstall
  !insertmacro arotFormats arotRemove
!macroend
