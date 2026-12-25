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

; An in-app update shows progress, keeps the previous install scope and
; reopens only after an explicit "Restart and install".
!macro customInstallMode
  ${if} ${isUpdated}
    ${if} $installMode == "all"
      StrCpy $isForceMachineInstall "1"
    ${else}
      StrCpy $isForceCurrentInstall "1"
    ${endIf}
  ${endIf}
!macroend

!macro customFinishPage
  Function ArotFinishPre
    ${if} ${isUpdated}
      HideWindow
      ${if} ${isForceRun}
        ${StdUtils.ExecShellAsUser} $0 "$INSTDIR\${APP_EXECUTABLE_FILENAME}" "open" "--updated"
      ${endIf}
      Abort
    ${endIf}
  FunctionEnd
  !define MUI_PAGE_CUSTOMFUNCTION_PRE ArotFinishPre
  !insertmacro MUI_PAGE_FINISH
!macroend

; Never force-kill a second session with unsaved documents, even on update.
!macro customCheckAppRunning
  Push $R0
  Push $R1
  StrCpy $R1 0
  ${Do}
    ${nsProcess::FindProcess} "${APP_EXECUTABLE_FILENAME}" $R0
    ${If} $R0 != 0
      ${ExitDo}
    ${EndIf}
    IntOp $R1 $R1 + 1
    ${If} $R1 >= 20
      MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "$(appCannotBeClosed)" /SD IDCANCEL IDRETRY +2
      Quit
      StrCpy $R1 0
    ${EndIf}
    Sleep 250
  ${Loop}
  ${nsProcess::Unload}
  Pop $R1
  Pop $R0
!macroend
