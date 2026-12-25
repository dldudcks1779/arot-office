; electron-builder's FIND_PROCESS and KILL_PROCESS (26.15.3,
; allowOnlyOneInstallerInstance.nsh), but for the backslash behind $INSTDIR.
; Without it they also end the programs of a folder whose name only begins like
; the install folder: C:\IeumOther beside C:\Ieum. What calls them stays the stock
; one. installer.nsh includes this in the place where they are used, because the
; stock file is read after it.
!macroundef FIND_PROCESS
!macroundef KILL_PROCESS

!macro FIND_PROCESS _FILE _RETURN
  ${if} $IsPowerShellAvailable == 0
    nsExec::Exec `"$PowerShellPath" -C "if ((Get-CimInstance -ClassName Win32_Process | ? {$$_.Path -and $$_.Path.StartsWith('$INSTDIR\', 'CurrentCultureIgnoreCase')}).Count -gt 0) { exit 0 } else { exit 1 }"`
    Pop ${_RETURN}
  ${else}
    nsExec::Exec `"$CmdPath" /C tasklist /FI "USERNAME eq %USERNAME%" /FI "IMAGENAME eq ${_FILE}" /FO CSV /NH | "$SYSDIR\findstr.exe" /B /I /C:"\"${_FILE}\""`
    Pop ${_RETURN}
  ${endIf}
!macroend

!macro KILL_PROCESS _FILE _FORCE
  Push $0
  ${if} $IsPowerShellAvailable == 0
    StrCpy $0 ""
    ${if} ${_FORCE} == 1
      StrCpy $0 "-Force"
    ${endIf}
    nsExec::Exec `"$PowerShellPath" -C "Get-CimInstance -ClassName Win32_Process | ? {$$_.Path -and $$_.Path.StartsWith('$INSTDIR\', 'CurrentCultureIgnoreCase')} | % { Stop-Process -Id $$_.ProcessId $0 }"`
  ${else}
    StrCpy $0 ""
    ${if} ${_FORCE} == 1
      StrCpy $0 "/F"
    ${endIf}
    nsExec::Exec `"$CmdPath" /C taskkill $0 /IM "${_FILE}" /FI "PID ne $pid" /FI "USERNAME eq %USERNAME%"`
  ${endIf}
  Pop $0
!macroend
