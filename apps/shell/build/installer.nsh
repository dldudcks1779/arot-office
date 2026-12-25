; Keeps the genoffice command line (resources\cli, holding genoffice.cmd and the
; extension-less genoffice for Git Bash) on the installing user's PATH for the
; lifetime of the install. The value is read and written unexpanded
; (REG_EXPAND_SZ) so entries such as %USERPROFILE%\bin survive, and Explorer
; is told about the change so terminals opened afterwards see it.
; electron-builder compiles the script twice (the second pass, with
; BUILD_UNINSTALLER, only produces the uninstaller); an unreferenced function
; in either pass is a warning makensis treats as an error, hence the guards.
!include "WinMessages.nsh"
!include "StrFunc.nsh"

; Broadcast Environment changes with SMTO_ABORTIFHUNG (matching
; packages/cli/src/install.ts) so hung top-level windows elsewhere on the
; desktop cannot stall install or uninstall for minutes (NSIS's built-in
; SendMessage /TIMEOUT uses SMTO_NORMAL, which waits out the full timeout
; sequentially for every unresponsive window).
!ifndef SMTO_ABORTIFHUNG
  !define SMTO_ABORTIFHUNG 0x0002
!endif
!macro GenOfficeBroadcastEnvironmentChange
  System::Call 'user32::SendMessageTimeoutW(p ${HWND_BROADCAST}, i ${WM_WININICHANGE}, p 0, w "Environment", i ${SMTO_ABORTIFHUNG}, i 5000, p 0)'
!macroend

!define GENOFFICE_PATH_MAX 7900

; Scope templates to our ProgIDs (electron-builder uses win.fileAssociations.name).
; A shared .ext\ShellNew would overwrite Office/WPS templates. OOXML files
; must be copied from valid packages, never created with NullFile.
!macro GenOfficeRegisterShellNew EXT PROGID
  WriteRegStr SHELL_CONTEXT "Software\Classes\.${EXT}\${PROGID}\ShellNew" "FileName" "$INSTDIR\resources\shell-new\blank.${EXT}"
!macroend

!macro GenOfficeUnregisterShellNew EXT PROGID
  ; Only remove our own registration, including when uninstalling for an update.
  ReadRegStr $0 SHELL_CONTEXT "Software\Classes\.${EXT}\${PROGID}\ShellNew" "FileName"
  ${If} $0 == "$INSTDIR\resources\shell-new\blank.${EXT}"
    DeleteRegKey SHELL_CONTEXT "Software\Classes\.${EXT}\${PROGID}\ShellNew"
    DeleteRegKey /ifempty SHELL_CONTEXT "Software\Classes\.${EXT}\${PROGID}"
  ${EndIf}
!macroend

; .odt is only offered in Explorer's "Open with": a product-own ProgId plus a
; value under .odt\OpenWithProgids. A win.fileAssociations entry would also
; write .odt's default value (APP_ASSOCIATE) and take over the user's ODT
; program, so ODT is registered here instead. ODT opens in the Word tab, so the
; ProgId borrows the Word icon the installer already places for .docx.
!define GENOFFICE_ODT_PROGID "IeumOffice.OpenDocumentText"

!macro GenOfficeRegisterOpenWithOdt
  WriteRegStr SHELL_CONTEXT "Software\Classes\${GENOFFICE_ODT_PROGID}" "" "OpenDocument Text"
  WriteRegStr SHELL_CONTEXT "Software\Classes\${GENOFFICE_ODT_PROGID}\DefaultIcon" "" "$INSTDIR\resources\docx.ico"
  WriteRegStr SHELL_CONTEXT "Software\Classes\${GENOFFICE_ODT_PROGID}\shell\open\command" "" '"$appExe" "%1"'
  WriteRegNone SHELL_CONTEXT "Software\Classes\.odt\OpenWithProgids" "${GENOFFICE_ODT_PROGID}"
!macroend

!macro GenOfficeUnregisterOpenWithOdt
  ; Only our value and our ProgId: the .odt key, its default value and other
  ; programs' OpenWithProgids entries belong to whoever wrote them.
  DeleteRegValue SHELL_CONTEXT "Software\Classes\.odt\OpenWithProgids" "${GENOFFICE_ODT_PROGID}"
  DeleteRegKey SHELL_CONTEXT "Software\Classes\${GENOFFICE_ODT_PROGID}"
!macroend

; .ods is offered in Explorer's "Open with" for the same reason: it opens as a
; converted .xlsx copy that saves as .xlsx (decision 0119), so taking over the
; user's ODS program would hide that the original is not what gets written
; back. The spreadsheet opens in the Sheets tab, so the ProgId borrows the
; spreadsheet icon the installer already places for .xlsx.
!define GENOFFICE_ODS_PROGID "IeumOffice.OpenDocumentSpreadsheet"

!macro GenOfficeRegisterOpenWithOds
  WriteRegStr SHELL_CONTEXT "Software\Classes\${GENOFFICE_ODS_PROGID}" "" "OpenDocument Spreadsheet"
  WriteRegStr SHELL_CONTEXT "Software\Classes\${GENOFFICE_ODS_PROGID}\DefaultIcon" "" "$INSTDIR\resources\xlsx.ico"
  WriteRegStr SHELL_CONTEXT "Software\Classes\${GENOFFICE_ODS_PROGID}\shell\open\command" "" '"$appExe" "%1"'
  WriteRegNone SHELL_CONTEXT "Software\Classes\.ods\OpenWithProgids" "${GENOFFICE_ODS_PROGID}"
!macroend

!macro GenOfficeUnregisterOpenWithOds
  ; Only our value and our ProgId: the .ods key, its default value and other
  ; programs' OpenWithProgids entries belong to whoever wrote them.
  DeleteRegValue SHELL_CONTEXT "Software\Classes\.ods\OpenWithProgids" "${GENOFFICE_ODS_PROGID}"
  DeleteRegKey SHELL_CONTEXT "Software\Classes\${GENOFFICE_ODS_PROGID}"
!macroend

; .hwp, .hwpx, .xmind, .epub and .vsdx are offered in Explorer's "Open with" and
; never made the default, for the same reason as .odt above: a
; win.fileAssociations entry would also write the extension's default value and
; take it over (from Hancom Office for the Hangul formats, from whatever opens
; the mind map, reads the book or draws the Visio drawing today). Each gets a
; product-own ProgId whose DefaultIcon is the per-type document icon
; (resources\hwp.ico / resources\mindmap.ico / resources\epub.ico /
; resources\diagram.ico, placed by the win.extraResources entries in
; electron-builder.cjs), so choosing this app in "Open with" shows the Hangul,
; mind-map, book or diagram icon instead of the bare app icon. The ProgIds match
; the name-to-ProgId rule electron-builder.cjs uses for its Windows list
; (see tests/product-identity.test.ts).
!define GENOFFICE_HWP_PROGID "IeumOffice.HWPDocument"
!define GENOFFICE_HWPX_PROGID "IeumOffice.HWPXDocument"
!define GENOFFICE_MINDMAP_PROGID "IeumOffice.MindMap"
!define GENOFFICE_EPUB_PROGID "IeumOffice.EPUBBook"
; a Visio drawing opens as a new diagram (it is never written), with the diagram icon
!define GENOFFICE_VSDX_PROGID "IeumOffice.VSDXDrawing"
; an Excalidraw scene is imported into a new whiteboard (never overwritten), with the whiteboard icon
!define GENOFFICE_EXCALIDRAW_PROGID "IeumOffice.ExcalidrawDrawing"

!macro GenOfficeRegisterOpenWithHwp
  WriteRegStr SHELL_CONTEXT "Software\Classes\${GENOFFICE_HWP_PROGID}" "" "HWP Document"
  WriteRegStr SHELL_CONTEXT "Software\Classes\${GENOFFICE_HWP_PROGID}\DefaultIcon" "" "$INSTDIR\resources\hwp.ico"
  WriteRegStr SHELL_CONTEXT "Software\Classes\${GENOFFICE_HWP_PROGID}\shell\open\command" "" '"$appExe" "%1"'
  WriteRegNone SHELL_CONTEXT "Software\Classes\.hwp\OpenWithProgids" "${GENOFFICE_HWP_PROGID}"
!macroend

!macro GenOfficeUnregisterOpenWithHwp
  DeleteRegValue SHELL_CONTEXT "Software\Classes\.hwp\OpenWithProgids" "${GENOFFICE_HWP_PROGID}"
  DeleteRegKey SHELL_CONTEXT "Software\Classes\${GENOFFICE_HWP_PROGID}"
!macroend

!macro GenOfficeRegisterOpenWithHwpx
  WriteRegStr SHELL_CONTEXT "Software\Classes\${GENOFFICE_HWPX_PROGID}" "" "HWPX Document"
  WriteRegStr SHELL_CONTEXT "Software\Classes\${GENOFFICE_HWPX_PROGID}\DefaultIcon" "" "$INSTDIR\resources\hwp.ico"
  WriteRegStr SHELL_CONTEXT "Software\Classes\${GENOFFICE_HWPX_PROGID}\shell\open\command" "" '"$appExe" "%1"'
  WriteRegNone SHELL_CONTEXT "Software\Classes\.hwpx\OpenWithProgids" "${GENOFFICE_HWPX_PROGID}"
!macroend

!macro GenOfficeUnregisterOpenWithHwpx
  DeleteRegValue SHELL_CONTEXT "Software\Classes\.hwpx\OpenWithProgids" "${GENOFFICE_HWPX_PROGID}"
  DeleteRegKey SHELL_CONTEXT "Software\Classes\${GENOFFICE_HWPX_PROGID}"
!macroend

!macro GenOfficeRegisterOpenWithMindmap
  WriteRegStr SHELL_CONTEXT "Software\Classes\${GENOFFICE_MINDMAP_PROGID}" "" "Mind Map"
  WriteRegStr SHELL_CONTEXT "Software\Classes\${GENOFFICE_MINDMAP_PROGID}\DefaultIcon" "" "$INSTDIR\resources\mindmap.ico"
  WriteRegStr SHELL_CONTEXT "Software\Classes\${GENOFFICE_MINDMAP_PROGID}\shell\open\command" "" '"$appExe" "%1"'
  WriteRegNone SHELL_CONTEXT "Software\Classes\.xmind\OpenWithProgids" "${GENOFFICE_MINDMAP_PROGID}"
!macroend

!macro GenOfficeUnregisterOpenWithMindmap
  DeleteRegValue SHELL_CONTEXT "Software\Classes\.xmind\OpenWithProgids" "${GENOFFICE_MINDMAP_PROGID}"
  DeleteRegKey SHELL_CONTEXT "Software\Classes\${GENOFFICE_MINDMAP_PROGID}"
!macroend

!macro GenOfficeRegisterOpenWithEpub
  WriteRegStr SHELL_CONTEXT "Software\Classes\${GENOFFICE_EPUB_PROGID}" "" "EPUB Book"
  WriteRegStr SHELL_CONTEXT "Software\Classes\${GENOFFICE_EPUB_PROGID}\DefaultIcon" "" "$INSTDIR\resources\epub.ico"
  WriteRegStr SHELL_CONTEXT "Software\Classes\${GENOFFICE_EPUB_PROGID}\shell\open\command" "" '"$appExe" "%1"'
  WriteRegNone SHELL_CONTEXT "Software\Classes\.epub\OpenWithProgids" "${GENOFFICE_EPUB_PROGID}"
!macroend

!macro GenOfficeUnregisterOpenWithEpub
  DeleteRegValue SHELL_CONTEXT "Software\Classes\.epub\OpenWithProgids" "${GENOFFICE_EPUB_PROGID}"
  DeleteRegKey SHELL_CONTEXT "Software\Classes\${GENOFFICE_EPUB_PROGID}"
!macroend

!macro GenOfficeRegisterOpenWithVsdx
  WriteRegStr SHELL_CONTEXT "Software\Classes\${GENOFFICE_VSDX_PROGID}" "" "VSDX Drawing"
  WriteRegStr SHELL_CONTEXT "Software\Classes\${GENOFFICE_VSDX_PROGID}\DefaultIcon" "" "$INSTDIR\resources\diagram.ico"
  WriteRegStr SHELL_CONTEXT "Software\Classes\${GENOFFICE_VSDX_PROGID}\shell\open\command" "" '"$appExe" "%1"'
  WriteRegNone SHELL_CONTEXT "Software\Classes\.vsdx\OpenWithProgids" "${GENOFFICE_VSDX_PROGID}"
!macroend

!macro GenOfficeUnregisterOpenWithVsdx
  DeleteRegValue SHELL_CONTEXT "Software\Classes\.vsdx\OpenWithProgids" "${GENOFFICE_VSDX_PROGID}"
  DeleteRegKey SHELL_CONTEXT "Software\Classes\${GENOFFICE_VSDX_PROGID}"
!macroend

!macro GenOfficeRegisterOpenWithExcalidraw
  WriteRegStr SHELL_CONTEXT "Software\Classes\${GENOFFICE_EXCALIDRAW_PROGID}" "" "Excalidraw Drawing"
  WriteRegStr SHELL_CONTEXT "Software\Classes\${GENOFFICE_EXCALIDRAW_PROGID}\DefaultIcon" "" "$INSTDIR\resources\whiteboard.ico"
  WriteRegStr SHELL_CONTEXT "Software\Classes\${GENOFFICE_EXCALIDRAW_PROGID}\shell\open\command" "" '"$appExe" "%1"'
  WriteRegNone SHELL_CONTEXT "Software\Classes\.excalidraw\OpenWithProgids" "${GENOFFICE_EXCALIDRAW_PROGID}"
!macroend

!macro GenOfficeUnregisterOpenWithExcalidraw
  DeleteRegValue SHELL_CONTEXT "Software\Classes\.excalidraw\OpenWithProgids" "${GENOFFICE_EXCALIDRAW_PROGID}"
  DeleteRegKey SHELL_CONTEXT "Software\Classes\${GENOFFICE_EXCALIDRAW_PROGID}"
!macroend

; Pictures are offered in "Open with" only, and left out of the capabilities below:
; they already have the viewer the person is used to.
!define GENOFFICE_IMAGE_PROGID "IeumOffice.Image"
; In step with apps/image/release.json (decisions 0249 and 0265).
; Uninstalling takes the entries away either way.
!define GENOFFICE_IMAGE_RELEASED

!macro GenOfficeRegisterOpenWithImage
  WriteRegStr SHELL_CONTEXT "Software\Classes\${GENOFFICE_IMAGE_PROGID}" "" "Image"
  WriteRegStr SHELL_CONTEXT "Software\Classes\${GENOFFICE_IMAGE_PROGID}\DefaultIcon" "" "$INSTDIR\resources\image.ico"
  WriteRegStr SHELL_CONTEXT "Software\Classes\${GENOFFICE_IMAGE_PROGID}\shell\open\command" "" '"$appExe" "%1"'
  WriteRegNone SHELL_CONTEXT "Software\Classes\.png\OpenWithProgids" "${GENOFFICE_IMAGE_PROGID}"
  WriteRegNone SHELL_CONTEXT "Software\Classes\.jpg\OpenWithProgids" "${GENOFFICE_IMAGE_PROGID}"
  WriteRegNone SHELL_CONTEXT "Software\Classes\.jpeg\OpenWithProgids" "${GENOFFICE_IMAGE_PROGID}"
  WriteRegNone SHELL_CONTEXT "Software\Classes\.webp\OpenWithProgids" "${GENOFFICE_IMAGE_PROGID}"
  WriteRegNone SHELL_CONTEXT "Software\Classes\.gif\OpenWithProgids" "${GENOFFICE_IMAGE_PROGID}"
  WriteRegNone SHELL_CONTEXT "Software\Classes\.bmp\OpenWithProgids" "${GENOFFICE_IMAGE_PROGID}"
!macroend

!macro GenOfficeUnregisterOpenWithImage
  DeleteRegValue SHELL_CONTEXT "Software\Classes\.png\OpenWithProgids" "${GENOFFICE_IMAGE_PROGID}"
  DeleteRegValue SHELL_CONTEXT "Software\Classes\.jpg\OpenWithProgids" "${GENOFFICE_IMAGE_PROGID}"
  DeleteRegValue SHELL_CONTEXT "Software\Classes\.jpeg\OpenWithProgids" "${GENOFFICE_IMAGE_PROGID}"
  DeleteRegValue SHELL_CONTEXT "Software\Classes\.webp\OpenWithProgids" "${GENOFFICE_IMAGE_PROGID}"
  DeleteRegValue SHELL_CONTEXT "Software\Classes\.gif\OpenWithProgids" "${GENOFFICE_IMAGE_PROGID}"
  DeleteRegValue SHELL_CONTEXT "Software\Classes\.bmp\OpenWithProgids" "${GENOFFICE_IMAGE_PROGID}"
  DeleteRegKey SHELL_CONTEXT "Software\Classes\${GENOFFICE_IMAGE_PROGID}"
!macroend

; Voice notes are released (apps/voice/release.json).
!define GENOFFICE_VOICE_RELEASED

; The stock check for a running app (electron-builder's
; allowOnlyOneInstallerInstance.nsh) ends every program whose path begins with
; $INSTDIR. With an empty value that is every program of the person, with C:\
; every one on the drive: "/S /D=C:\" or a silent run of an uninstaller that was
; moved there is enough. So it runs only for a folder that holds the app and is
; not one that others share. What the stock file leaves out when there is a
; customCheckAppRunning comes first.
!include "getProcessInfo.nsh"
Var pid

; $R5 is 1 when the programs of $INSTDIR may be ended, else 0
!macro GenOfficeMayEndPrograms
  StrCpy $R5 1
  StrCpy $R2 $INSTDIR
  StrCpy $R3 $R2 1 -1
  ${If} $R3 == "\"
    StrCpy $R2 $R2 -1
  ${EndIf}
  StrLen $R3 $R2
  ${If} $R3 < 4
  ${OrIf} $R2 == $WINDIR
  ${OrIf} $R2 == $SYSDIR
  ${OrIf} $R2 == $PROGRAMFILES
  ${OrIf} $R2 == $PROGRAMFILES32
  ${OrIf} $R2 == $PROGRAMFILES64
  ${OrIf} $R2 == $LOCALAPPDATA
  ${OrIf} $R2 == "$LOCALAPPDATA\Programs"
  ${OrIf} $R2 == $APPDATA
  ${OrIf} $R2 == $PROFILE
  ${OrIf} $R2 == $DESKTOP
  ${OrIf} $R2 == $DOCUMENTS
  ${OrIf} $R2 == $TEMP
    StrCpy $R5 0
  ${EndIf}
  ; an app that runs from here is here
  ${IfNot} ${FileExists} "$R2\${APP_EXECUTABLE_FILENAME}"
    StrCpy $R5 0
  ${EndIf}
!macroend

; A recording goes on while the app is closed. The stock check would end the
; recorder at once, with the last seconds not yet on the disk; and a recorder
; that outlives the app brings it back. So the recorder is asked first: closing
; its hidden window makes it finish the recording. A recorder of another install
; (the Store's) is left alone.
!include "installer-voice-strings.nsh"
!macro GenOfficeFinishRecording
  StrCpy $R0 0
  ${Do}
    FindWindow $R0 "IeumVoiceRecorder" "" 0 $R0
    ${If} $R0 == 0
      ${ExitDo}
    ${EndIf}
    System::Call 'user32::GetWindowThreadProcessId(p R0, *i .R2)'
    ; SYNCHRONIZE | PROCESS_QUERY_LIMITED_INFORMATION
    System::Call 'kernel32::OpenProcess(i 0x101000, i 0, i R2) p .R3'
    StrCpy $R4 ""
    System::Call 'kernel32::QueryFullProcessImageNameW(p R3, i 0, w .R4, *i ${NSIS_MAX_STRLEN})'
    StrLen $R5 "$INSTDIR\"
    StrCpy $R4 $R4 $R5
    ${If} $R4 == "$INSTDIR\"
      ${IfNot} ${isUpdated}
        ; the question, before anything is ended: it says what becomes of the recording
        !insertmacro GenOfficeRecordingWarning $R6
        MessageBox MB_OKCANCEL|MB_ICONEXCLAMATION "$R6" /SD IDOK IDOK +2
        Quit
      ${EndIf}
      DetailPrint "$(appClosing)"
      ; WM_CLOSE
      System::Call 'user32::PostMessageW(p R0, i 0x10, p 0, p 0)'
      System::Call 'kernel32::WaitForSingleObject(p R3, i 10000)'
      System::Call 'kernel32::CloseHandle(p R3)'
      ; the app was agreed to as well; it has a moment to hear of the end
      Sleep 1000
      !insertmacro KILL_PROCESS "${APP_EXECUTABLE_FILENAME}" 1
      ${ExitDo}
    ${EndIf}
    System::Call 'kernel32::CloseHandle(p R3)'
  ${Loop}
!macroend

!macro customCheckAppRunning
  !include "installer-processes.nsh"
  !insertmacro GenOfficeMayEndPrograms
  ${If} $R5 == 1
    !insertmacro IS_POWERSHELL_AVAILABLE
    !ifdef GENOFFICE_VOICE_RELEASED
      !insertmacro GenOfficeFinishRecording
    !endif
    !insertmacro _CHECK_APP_RUNNING
  ${EndIf}
!macroend

; Windows' "Default apps" page picks an app by its registered capabilities and
; records the ProgId the app declared for the type. Without this entry Windows
; only knows the bare IeumOffice.exe application and records
; Applications\IeumOffice.exe, whose icon is the app logo: a .hwp chosen that way
; shows the logo instead of hwp.ico, while a .hwpx chosen from our Open-With
; ProgId shows the document icon. Registering capabilities does not change any
; default by itself; it makes the user's choice land on the per-type ProgId
; (whose DefaultIcon is the document icon). The .hwp/.hwpx/.xmind/.epub/.vsdx/.odt ProgIds
; are the product-own Open-With ones defined above; the rest are the ProgIds
; electron-builder writes for the Windows file associations.
!define GENOFFICE_CAPABILITIES_KEY "Software\IeumOffice\Capabilities"

!macro GenOfficeRegisterApplicationCapabilities
  WriteRegStr SHELL_CONTEXT "Software\RegisteredApplications" "${PRODUCT_NAME}" "${GENOFFICE_CAPABILITIES_KEY}"
  WriteRegStr SHELL_CONTEXT "${GENOFFICE_CAPABILITIES_KEY}" "ApplicationName" "${PRODUCT_NAME}"
  WriteRegStr SHELL_CONTEXT "${GENOFFICE_CAPABILITIES_KEY}" "ApplicationIcon" "$appExe,0"
  WriteRegStr SHELL_CONTEXT "${GENOFFICE_CAPABILITIES_KEY}\FileAssociations" ".docx" "IeumOffice.WordDocument"
  WriteRegStr SHELL_CONTEXT "${GENOFFICE_CAPABILITIES_KEY}\FileAssociations" ".xlsx" "IeumOffice.ExcelWorkbook"
  WriteRegStr SHELL_CONTEXT "${GENOFFICE_CAPABILITIES_KEY}\FileAssociations" ".xlsm" "IeumOffice.ExcelMacroEnabledWorkbook"
  WriteRegStr SHELL_CONTEXT "${GENOFFICE_CAPABILITIES_KEY}\FileAssociations" ".xls" "IeumOffice.Excel972003Workbook"
  WriteRegStr SHELL_CONTEXT "${GENOFFICE_CAPABILITIES_KEY}\FileAssociations" ".pptx" "IeumOffice.PowerPointPresentation"
  WriteRegStr SHELL_CONTEXT "${GENOFFICE_CAPABILITIES_KEY}\FileAssociations" ".csv" "IeumOffice.CSVDocument"
  WriteRegStr SHELL_CONTEXT "${GENOFFICE_CAPABILITIES_KEY}\FileAssociations" ".tsv" "IeumOffice.TSVDocument"
  WriteRegStr SHELL_CONTEXT "${GENOFFICE_CAPABILITIES_KEY}\FileAssociations" ".pdf" "IeumOffice.PDFDocument"
  WriteRegStr SHELL_CONTEXT "${GENOFFICE_CAPABILITIES_KEY}\FileAssociations" ".md" "IeumOffice.MarkdownDocument"
  WriteRegStr SHELL_CONTEXT "${GENOFFICE_CAPABILITIES_KEY}\FileAssociations" ".markdown" "IeumOffice.MarkdownDocument"
  WriteRegStr SHELL_CONTEXT "${GENOFFICE_CAPABILITIES_KEY}\FileAssociations" ".html" "IeumOffice.HTMLDocument"
  WriteRegStr SHELL_CONTEXT "${GENOFFICE_CAPABILITIES_KEY}\FileAssociations" ".htm" "IeumOffice.HTMLDocument"
  WriteRegStr SHELL_CONTEXT "${GENOFFICE_CAPABILITIES_KEY}\FileAssociations" ".hwp" "${GENOFFICE_HWP_PROGID}"
  WriteRegStr SHELL_CONTEXT "${GENOFFICE_CAPABILITIES_KEY}\FileAssociations" ".hwpx" "${GENOFFICE_HWPX_PROGID}"
  WriteRegStr SHELL_CONTEXT "${GENOFFICE_CAPABILITIES_KEY}\FileAssociations" ".xmind" "${GENOFFICE_MINDMAP_PROGID}"
  WriteRegStr SHELL_CONTEXT "${GENOFFICE_CAPABILITIES_KEY}\FileAssociations" ".epub" "${GENOFFICE_EPUB_PROGID}"
  WriteRegStr SHELL_CONTEXT "${GENOFFICE_CAPABILITIES_KEY}\FileAssociations" ".drawio" "IeumOffice.Diagram"
  WriteRegStr SHELL_CONTEXT "${GENOFFICE_CAPABILITIES_KEY}\FileAssociations" ".dio" "IeumOffice.Diagram"
  WriteRegStr SHELL_CONTEXT "${GENOFFICE_CAPABILITIES_KEY}\FileAssociations" ".vsdx" "${GENOFFICE_VSDX_PROGID}"
  WriteRegStr SHELL_CONTEXT "${GENOFFICE_CAPABILITIES_KEY}\FileAssociations" ".whiteboard" "IeumOffice.Whiteboard"
  WriteRegStr SHELL_CONTEXT "${GENOFFICE_CAPABILITIES_KEY}\FileAssociations" ".excalidraw" "${GENOFFICE_EXCALIDRAW_PROGID}"
  WriteRegStr SHELL_CONTEXT "${GENOFFICE_CAPABILITIES_KEY}\FileAssociations" ".odt" "${GENOFFICE_ODT_PROGID}"
  !ifdef GENOFFICE_VOICE_RELEASED
    WriteRegStr SHELL_CONTEXT "${GENOFFICE_CAPABILITIES_KEY}\FileAssociations" ".voicenote" "IeumOffice.VoiceNote"
  !endif
!macroend

!macro GenOfficeUnregisterApplicationCapabilities
  ; only our registration and our key; a future sibling under Software\IeumOffice
  ; keeps that parent alive
  DeleteRegValue SHELL_CONTEXT "Software\RegisteredApplications" "${PRODUCT_NAME}"
  DeleteRegKey SHELL_CONTEXT "${GENOFFICE_CAPABILITIES_KEY}"
  DeleteRegKey /ifempty SHELL_CONTEXT "Software\IeumOffice"
!macroend

; An update the app starts in this installer's own window ("Restart & Install",
; decision 0077) shows the progress page only. It keeps the install it updates:
; the mode .onInit read from the registry, which is the same choice a silent
; update makes, so "who should this be installed for" is not asked again (an
; "all users" install still gets its administrator prompt from that page's
; elevation). A first install still asks.
!macro customInstallMode
  ${if} ${isUpdated}
    ${if} $installMode == "all"
      StrCpy $isForceMachineInstall "1"
    ${else}
      StrCpy $isForceCurrentInstall "1"
    ${endIf}
  ${endIf}
!macroend

; The stock finish page (electron-builder's assistedInstaller.nsh: StartApp
; plus the "Run" checkbox), with one change: an update asked to reopen the app
; (--updated --force-run) reopens it and ends here instead of waiting on the
; finish page. electron-builder starts the app itself only after a silent
; update, so without this the app would not come back after a visible one.
!macro customFinishPage
  Function StartApp
    ${if} ${isUpdated}
      StrCpy $1 "--updated"
    ${else}
      StrCpy $1 ""
    ${endif}
    ${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" "$1"
  FunctionEnd

  Function GenOfficeFinishPagePre
    ${if} ${isUpdated}
    ${andIf} ${isForceRun}
      ; otherwise the app window opens behind this one
      HideWindow
      Call StartApp
      Abort
    ${endIf}
  FunctionEnd

  !define MUI_FINISHPAGE_RUN
  !define MUI_FINISHPAGE_RUN_FUNCTION "StartApp"
  !define MUI_PAGE_CUSTOMFUNCTION_PRE GenOfficeFinishPagePre
  !insertmacro MUI_PAGE_FINISH
!macroend

!macro customInstall
  Push "$INSTDIR\resources\cli"
  Call GenOfficeAddToUserPath
  !insertmacro GenOfficeRegisterShellNew "docx" "IeumOffice.WordDocument"
  !insertmacro GenOfficeRegisterShellNew "xlsx" "IeumOffice.ExcelWorkbook"
  !insertmacro GenOfficeRegisterShellNew "pptx" "IeumOffice.PowerPointPresentation"
  !insertmacro GenOfficeRegisterOpenWithOdt
  !insertmacro GenOfficeRegisterOpenWithOds
  !insertmacro GenOfficeRegisterOpenWithHwp
  !insertmacro GenOfficeRegisterOpenWithHwpx
  !insertmacro GenOfficeRegisterOpenWithMindmap
  !insertmacro GenOfficeRegisterOpenWithEpub
  !insertmacro GenOfficeRegisterOpenWithVsdx
  !insertmacro GenOfficeRegisterOpenWithExcalidraw
  !ifdef GENOFFICE_IMAGE_RELEASED
    !insertmacro GenOfficeRegisterOpenWithImage
  !endif
  !insertmacro GenOfficeRegisterApplicationCapabilities
  !insertmacro UPDATEFILEASSOC
!macroend

!macro customUnInstall
  Push "$INSTDIR\resources\cli"
  Call un.GenOfficeRemoveFromUserPath
  Push $0
  !insertmacro GenOfficeUnregisterShellNew "docx" "IeumOffice.WordDocument"
  !insertmacro GenOfficeUnregisterShellNew "xlsx" "IeumOffice.ExcelWorkbook"
  !insertmacro GenOfficeUnregisterShellNew "pptx" "IeumOffice.PowerPointPresentation"
  !insertmacro GenOfficeUnregisterOpenWithOdt
  !insertmacro GenOfficeUnregisterOpenWithOds
  !insertmacro GenOfficeUnregisterOpenWithHwp
  !insertmacro GenOfficeUnregisterOpenWithHwpx
  !insertmacro GenOfficeUnregisterOpenWithMindmap
  !insertmacro GenOfficeUnregisterOpenWithEpub
  !insertmacro GenOfficeUnregisterOpenWithVsdx
  !insertmacro GenOfficeUnregisterOpenWithExcalidraw
  !insertmacro GenOfficeUnregisterOpenWithImage
  !insertmacro GenOfficeUnregisterApplicationCapabilities
  Pop $0
  !insertmacro UPDATEFILEASSOC
!macroend

!ifndef BUILD_UNINSTALLER
${StrStr}

Function GenOfficeAddToUserPath
  Exch $0 ; directory
  Push $1
  Push $2
  Push $3
  ReadRegStr $1 HKCU "Environment" "Path"
  StrLen $2 $1
  ; leave an already oversized PATH alone rather than truncate it
  IntCmp $2 ${GENOFFICE_PATH_MAX} done 0 done
  ${StrStr} $3 ";$1;" ";$0;"
  StrCmp $3 "" 0 done
  StrCmp $1 "" 0 +3
    StrCpy $1 "$0"
    Goto write
  StrCpy $1 "$1;$0"
write:
  WriteRegExpandStr HKCU "Environment" "Path" $1
  !insertmacro GenOfficeBroadcastEnvironmentChange
done:
  Pop $3
  Pop $2
  Pop $1
  Pop $0
FunctionEnd
!endif

!ifdef BUILD_UNINSTALLER
${UnStrStr}
${UnStrRep}

Function un.GenOfficeRemoveFromUserPath
  Exch $0 ; directory
  Push $1
  Push $2
  ReadRegStr $1 HKCU "Environment" "Path"
  StrCmp $1 "" done
  ${UnStrStr} $2 ";$1;" ";$0;"
  StrCmp $2 "" done
  StrCpy $1 ";$1;"
  ${UnStrRep} $1 $1 ";$0;" ";"
  ; strip the sentinels added above
  StrCpy $1 $1 -1
  StrCpy $1 $1 "" 1
  WriteRegExpandStr HKCU "Environment" "Path" $1
  !insertmacro GenOfficeBroadcastEnvironmentChange
done:
  Pop $2
  Pop $1
  Pop $0
FunctionEnd
!endif

; What is in the install folder goes when the app is uninstalled or updated:
; the stock uninstaller removes the folder whole (uninstaller.nsh, RMDir /r),
; and an update runs the uninstaller of the install that is there. A silent
; install takes "/D=" as it is, so "/S /D=C:\" put the app at the top of a
; drive, and its removal would take the drive's files along. Folders that others
; share are never removed whole now, a silent install goes into a folder of its
; own as the directory page makes sure (assistedInstaller.nsh, instFilesPre),
; and an install that is already in such a folder is not updated, because its
; uninstaller cannot be changed.

; $R5 is 0 when ${FOLDER} is one that others share, else 1. A trailing "\" and
; the case of letters make no difference.
!macro GenOfficeIsUnshared FOLDER
  Push $R2
  Push $R3
  Push $R4
  Push $R6
  StrCpy $R2 "${FOLDER}"
  StrCpy $R3 $R2 1 -1
  ${If} $R3 == "\"
    StrCpy $R2 $R2 -1
  ${EndIf}
  ; the folder that holds the person's own: C:\Users
  StrCpy $R4 $PROFILE
  StrLen $R3 $R4
  ${Do}
    IntOp $R3 $R3 - 1
    ${If} $R3 <= 0
      ${ExitDo}
    ${EndIf}
    StrCpy $R6 $R4 1 $R3
    ${If} $R6 == "\"
      StrCpy $R4 $R4 $R3
      ${ExitDo}
    ${EndIf}
  ${Loop}
  StrCpy $R5 1
  StrLen $R3 $R2
  ; empty or a drive (C:)
  ${If} $R3 < 4
  ${OrIf} $R2 == $WINDIR
  ${OrIf} $R2 == $SYSDIR
  ${OrIf} $R2 == $PROGRAMFILES
  ${OrIf} $R2 == $PROGRAMFILES32
  ${OrIf} $R2 == $PROGRAMFILES64
  ${OrIf} $R2 == $LOCALAPPDATA
  ${OrIf} $R2 == "$LOCALAPPDATA\Programs"
  ${OrIf} $R2 == $APPDATA
  ${OrIf} $R2 == $PROFILE
  ${OrIf} $R2 == $R4
  ${OrIf} $R2 == $DESKTOP
  ${OrIf} $R2 == $DOCUMENTS
  ${OrIf} $R2 == $TEMP
    StrCpy $R5 0
  ${EndIf}
  ; a share of the network itself (\\server\share): one "\" after the server
  StrCpy $R3 $R2 2
  ${If} $R3 == "\\"
    StrCpy $R4 0
    StrLen $R3 $R2
    ${Do}
      IntOp $R3 $R3 - 1
      ${If} $R3 < 2
        ${ExitDo}
      ${EndIf}
      StrCpy $R6 $R2 1 $R3
      ${If} $R6 == "\"
        IntOp $R4 $R4 + 1
      ${EndIf}
    ${Loop}
    ${If} $R4 < 2
      StrCpy $R5 0
    ${EndIf}
  ${EndIf}
  Pop $R6
  Pop $R4
  Pop $R3
  Pop $R2
!macroend

; $R5 is 1 when ${FOLDER} names the app anywhere, in any case, else 0: the rule
; of the directory page (assistedInstaller.nsh, instFilesPre)
!macro GenOfficeNamesApp FOLDER
  Push $R2
  Push $R3
  Push $R4
  Push $R6
  StrCpy $R2 "${FOLDER}"
  StrCpy $R5 0
  StrLen $R6 "${APP_FILENAME}"
  StrLen $R3 $R2
  IntOp $R3 $R3 - $R6
  ${DoWhile} $R3 >= 0
    StrCpy $R4 $R2 $R6 $R3
    ; StrCmp, under ==, does not look at the case
    ${If} $R4 == "${APP_FILENAME}"
      StrCpy $R5 1
      ${ExitDo}
    ${EndIf}
    IntOp $R3 $R3 - 1
  ${Loop}
  Pop $R6
  Pop $R4
  Pop $R3
  Pop $R2
!macroend

; $R5 is 1 when ${FOLDER} may be removed whole: it names the app and is none
; that others share, else 0. Every folder this installer makes is such a one.
!macro GenOfficeMayRemove FOLDER
  Push $R0
  Push $R1
  ; ${FOLDER} may be $R0 itself: it is read before anything is written there
  StrCpy $R1 "${FOLDER}"
  !insertmacro GenOfficeIsUnshared $R1
  StrCpy $R0 $R5
  !insertmacro GenOfficeNamesApp $R1
  ${If} $R0 == 0
    StrCpy $R5 0
  ${EndIf}
  Pop $R1
  Pop $R0
!macroend

!ifndef BUILD_UNINSTALLER
  ; An install that is there is updated by running its uninstaller on its folder,
  ; which an old uninstaller removes whole. One whose folder may not be removed
  ; is forgotten instead: its files stay, and the new install goes into a folder
  ; of its own below, which the new uninstaller looks after.
  !macro GenOfficeForgetUnsafeInstall ROOT
    ReadRegStr $R0 ${ROOT} "${INSTALL_REGISTRY_KEY}" InstallLocation
    ReadRegStr $R1 ${ROOT} "${UNINSTALL_REGISTRY_KEY}" UninstallString
    ${If} $R0 == ""
    ${AndIf} $R1 != ""
      ; the folder of "<folder>\Uninstall IeumOffice.exe" /currentuser
      StrCpy $R0 $R1 1
      ${If} $R0 == '"'
        StrCpy $R0 $R1 "" 1
        StrLen $R2 $R0
        StrCpy $R3 0
        ${Do}
          ${If} $R3 >= $R2
            ${ExitDo}
          ${EndIf}
          StrCpy $R4 $R0 1 $R3
          ${If} $R4 == '"'
            ${ExitDo}
          ${EndIf}
          IntOp $R3 $R3 + 1
        ${Loop}
        StrCpy $R0 $R0 $R3
      ${Else}
        StrCpy $R0 $R1
      ${EndIf}
      Push $R0
      Call GetFileParent
      Pop $R0
    ${EndIf}
    ${If} $R0 != ""
      !insertmacro GenOfficeMayRemove $R0
      ${If} $R5 == 0
        DeleteRegValue ${ROOT} "${INSTALL_REGISTRY_KEY}" InstallLocation
        DeleteRegValue ${ROOT} "${UNINSTALL_REGISTRY_KEY}" UninstallString
        !ifdef UNINSTALL_REGISTRY_KEY_2
          DeleteRegValue ${ROOT} "${UNINSTALL_REGISTRY_KEY_2}" UninstallString
        !endif
        ${If} $INSTDIR == $R0
          StrCpy $INSTDIR "$R0\${APP_FILENAME}"
        ${EndIf}
      ${EndIf}
    ${EndIf}
  !macroend

  !macro customInit
    Push $R0
    Push $R1
    Push $R2
    Push $R3
    Push $R4
    Push $R5
    !insertmacro GenOfficeForgetUnsafeInstall HKCU
    !insertmacro GenOfficeForgetUnsafeInstall HKLM
    !insertmacro GenOfficeMayRemove $INSTDIR
    ${If} $R5 == 0
      StrCpy $R0 $INSTDIR 1 -1
      ${If} $R0 == "\"
        StrCpy $INSTDIR $INSTDIR -1
      ${EndIf}
      StrCpy $INSTDIR "$INSTDIR\${APP_FILENAME}"
    ${EndIf}
    ; With an install for all users, the install section reads "/D=" again
    ; (setInstallModePerAllUsers), past what is set here: such a folder is refused.
    ${If} ${Silent}
    ${AndIf} $hasPerMachineInstallation == "1"
      !insertmacro GetDParameter $R0
      ${If} $R0 != ""
        !insertmacro GenOfficeMayRemove $R0
        ${If} $R5 == 0
          MessageBox MB_OK|MB_ICONEXCLAMATION "$(uninstallFailed): $R0" /SD IDOK
          SetErrorLevel 2
          Quit
        ${EndIf}
      ${EndIf}
    ${EndIf}
    Pop $R5
    Pop $R4
    Pop $R3
    Pop $R2
    Pop $R1
    Pop $R0
  !macroend
!endif

; An uninstaller in a folder it may not remove ends before it does anything:
; one moved to the top of a drive takes nothing, not even the registration of
; the install it came from.
!macro customUnInit
  Push $R5
  !insertmacro GenOfficeMayRemove $INSTDIR
  ${If} $R5 == 0
    SetErrorLevel 2
    Quit
  ${EndIf}
  Pop $R5
!macroend

; The stock removal (uninstaller.nsh), but never of a folder it may not remove.
!macro customRemoveFiles
  Push $R5
  !insertmacro GenOfficeMayRemove $INSTDIR
  ${if} $R5 == 0
    DetailPrint "Not removed, it is not the app's own: $INSTDIR"
  ${else}
    ${if} ${isUpdated}
      CreateDirectory "$PLUGINSDIR\old-install"

      Push ""
      Call un.atomicRMDir
      Pop $R0

      ${if} $R0 != 0
        DetailPrint "File is busy, aborting: $R0"

        # Attempt to restore previous directory
        Push ""
        Call un.restoreFiles
        Pop $R0

        Abort `Can't rename "$INSTDIR" to "$PLUGINSDIR\old-install".`
      ${endif}
    ${endif}

    # Move out of $INSTDIR so it can be removed
    SetOutPath $TEMP
    # Remove all files (or remaining shallow directories from the block above)
    RMDir /r $INSTDIR
  ${endif}
  Pop $R5
!macroend
