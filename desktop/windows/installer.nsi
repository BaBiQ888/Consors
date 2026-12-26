Unicode true
RequestExecutionLevel user
SetCompressor /SOLID zlib
CRCCheck force
ManifestDPIAware true
!include "MUI2.nsh"
!include "x64.nsh"
!include "FileFunc.nsh"
!include "WordFunc.nsh"
!ifdef CERT
!uninstfinalize 'signtool.exe sign /sha1 ${CERT} /fd SHA256 /tr ${TIMESTAMP} /td SHA256 "%1"' = 0
!define EDITION "已签名"
!else
!define EDITION "本机试用版"
!endif
!define PRODUCT "Consors Desktop"
!define ROOT "$LOCALAPPDATA\Programs\Consors Desktop"
!define KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\Consors.Office.Desktop"
!define WEBVIEW "Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"
Name "${PRODUCT}"
OutFile "Consors-Setup-x64.exe"
VIProductVersion "${VERSION}.${BUILD}"
VIAddVersionKey "ProductName" "${PRODUCT}"
VIAddVersionKey "FileDescription" "Consors Desktop · Windows x64"
VIAddVersionKey "FileVersion" "${VERSION}.${BUILD}"
VIAddVersionKey "LegalCopyright" "Consors contributors"
Var Lock
Var Updating

!define MUI_WELCOMEPAGE_TITLE "安装 Consors Desktop"
!define MUI_WELCOMEPAGE_TEXT "Windows 11 x64 ${EDITION} · 仅当前用户$\r$\n$\r$\n升级前请先在「我的公司」备份工作区，保留原安装包，再从系统托盘完全退出。$\r$\n$\r$\n安装和卸载均保留公司、备份和通知偏好。"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN
!define MUI_FINISHPAGE_RUN_TEXT "打开我的办公室"
!define MUI_FINISHPAGE_RUN_FUNCTION StartOffice
!define MUI_FINISHPAGE_TEXT "已添加开始菜单快捷方式。$\r$\n$\r$\n收起窗口后，已接单的工作可能继续计费。点击系统托盘的楼宇图标返回，右键可完全退出。"
!insertmacro MUI_PAGE_FINISH
!define MUI_UNCONFIRMPAGE_TEXT_TOP "仅删除应用程序和快捷方式，保留本机公司、工作记录、设置与备份。"
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "SimpChinese"

!macro Guard
  SetShellVarContext current
  StrCpy $INSTDIR "${ROOT}"
  StrCpy $2 80
  waitForExit:
  System::Call 'kernel32::CreateMutexW(p 0, i 0, w "Local\Consors.Office.Desktop") p.r0 ?e'
  Pop $1
  ${If} $Updating == 1
  ${AndIf} $0 != 0
  ${AndIf} $1 == 183
  ${AndIf} $2 > 0
    System::Call 'kernel32::CloseHandle(p r0)'
    IntOp $2 $2 - 1
    Sleep 250
    Goto waitForExit
  ${EndIf}
  ${If} $0 == 0
  ${OrIf} $1 == 183
    MessageBox MB_ICONSTOP "请从系统托盘完全退出 Consors 并关闭其他安装程序，再重试。" /SD IDOK
    SetErrorLevel 2
    Abort
  ${EndIf}
  StrCpy $Lock $0
  SetRegView 64
!macroend

Function .onInit
  ${IfNot} ${IsNativeAMD64}
    MessageBox MB_ICONSTOP "请使用 Windows 11 x64 电脑。" /SD IDOK
    SetErrorLevel 3
    Abort
  ${EndIf}
  ${GetParameters} $0
  ClearErrors
  ${GetOptions} $0 "/CONSORSUPDATE" $1
  ${IfNot} ${Errors}
    StrCpy $Updating 1
  ${EndIf}
  !insertmacro Guard
  ReadRegStr $0 HKCU "${KEY}" "DisplayVersion"
  ${If} $0 != ""
    ${VersionCompare} "$0" "${VERSION}.${BUILD}" $1
    ${If} $1 == 1
      MessageBox MB_ICONSTOP "已安装的版本更新。请使用相同或更新的安装包。" /SD IDOK
      SetErrorLevel 8
      Abort
    ${EndIf}
  ${EndIf}
  SetRegView 32
  ReadRegStr $0 HKLM "${WEBVIEW}" "pv"
  ${If} $0 == ""
  ${OrIf} $0 == "0.0.0.0"
    ReadRegStr $0 HKCU "${WEBVIEW}" "pv"
  ${EndIf}
  SetRegView 64
  ${If} $0 == ""
  ${OrIf} $0 == "0.0.0.0"
    MessageBox MB_YESNO|MB_ICONQUESTION "未检测到 WebView2。安装或修复 Evergreen 运行时后请重新安装。现在打开 Microsoft 下载页？" /SD IDNO IDNO stop
    ExecShell "open" "https://developer.microsoft.com/microsoft-edge/webview2/"
    stop:
    SetErrorLevel 4
    Abort
  ${EndIf}
FunctionEnd

Function un.onInit
  !insertmacro Guard
FunctionEnd

Function StartOffice
  System::Call 'kernel32::CloseHandle(p $Lock)'
  SetOutPath "$INSTDIR\app"
  Exec '"$INSTDIR\app\Consors.exe"'
FunctionEnd

!macro CheckFolder path
  System::Call 'kernel32::GetFileAttributesW(w "${path}") i.r9'
  ${If} $9 != -1
    IntOp $9 $9 & 0x400
    ${If} $9 != 0
      MessageBox MB_ICONSTOP "程序目录中包含链接或重解析点。请核对程序目录后重试。" /SD IDOK
      SetErrorLevel 7
      Abort
    ${EndIf}
  ${EndIf}
!macroend

!macro Cleanup folder
  StrCpy $0 "$INSTDIR\${folder}"
  !insertmacro CheckFolder "$0"
  !include "cleanup.nsh"
  Delete "$0\Uninstall.exe"
  RMDir "$0"
!macroend

Section
  !insertmacro CheckFolder "$INSTDIR"
  !insertmacro CheckFolder "$INSTDIR\app"
  !insertmacro CheckFolder "$INSTDIR\previous"
  !insertmacro CheckFolder "$INSTDIR\.next"
  ; Recover an interrupted swap before staging another build.
  SetOutPath "$INSTDIR"
  IfFileExists "$INSTDIR\app\*.*" check
  IfFileExists "$INSTDIR\previous\Consors.exe" 0 check
  Rename "$INSTDIR\previous" "$INSTDIR\app"
  IfErrors failed
  check:
  IfFileExists "$INSTDIR\previous\*.*" failed
  IfFileExists "$INSTDIR\app\*.*" 0 stage
  IfFileExists "$INSTDIR\app\Uninstall.exe" 0 failed
  stage:
  IfFileExists "$INSTDIR\.next\*.*" 0 fresh
  !insertmacro Cleanup .next
  IfFileExists "$INSTDIR\.next\*.*" failed
  fresh:
  ClearErrors
  SetOutPath "$INSTDIR\.next"
  IfErrors failed
  File /r "Office\*"
  IfErrors discard
  WriteUninstaller "$INSTDIR\.next\Uninstall.exe"
  IfErrors discard
  SetOutPath "$INSTDIR"
  IfFileExists "$INSTDIR\app\Consors.exe" 0 swap
  Rename "$INSTDIR\app" "$INSTDIR\previous"
  IfErrors discard
  swap:
  Rename "$INSTDIR\.next" "$INSTDIR\app"
  IfErrors rollback
  CreateShortcut "$SMPROGRAMS\Consors Desktop.lnk" "$INSTDIR\app\Consors.exe"
  WriteRegStr HKCU "${KEY}" "DisplayName" "${PRODUCT}"
  WriteRegStr HKCU "${KEY}" "DisplayVersion" "${VERSION}.${BUILD}"
  WriteRegStr HKCU "${KEY}" "DisplayIcon" "$INSTDIR\app\Consors.exe"
  WriteRegStr HKCU "${KEY}" "InstallLocation" "$INSTDIR\app"
  WriteRegStr HKCU "${KEY}" "UninstallString" '"$INSTDIR\app\Uninstall.exe"'
  WriteRegDWORD HKCU "${KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${KEY}" "NoRepair" 1
  IfErrors undo
  IfFileExists "$INSTDIR\previous\Consors.exe" 0 done
  !insertmacro Cleanup previous
  Goto done
  undo:
  Rename "$INSTDIR\app" "$INSTDIR\.next"
  IfErrors failed
  IfFileExists "$INSTDIR\previous\Consors.exe" rollback
  Delete "$SMPROGRAMS\Consors Desktop.lnk"
  DeleteRegKey HKCU "${KEY}"
  rollback:
  IfFileExists "$INSTDIR\previous\Consors.exe" 0 discard
  Rename "$INSTDIR\previous" "$INSTDIR\app"
  discard:
  SetOutPath "$INSTDIR"
  !insertmacro Cleanup .next
  failed:
  MessageBox MB_ICONSTOP "安装未完成。请核对磁盘空间和程序目录，关闭占用文件的程序后重试。保留原安装包与工作区备份。" /SD IDOK
  SetErrorLevel 5
  Abort
  done:
  ${If} $Updating == 1
    Call StartOffice
  ${EndIf}
SectionEnd

Section "Uninstall"
  !insertmacro CheckFolder "$INSTDIR"
  !insertmacro CheckFolder "$INSTDIR\app"
  SetOutPath "$TEMP"
  IfFileExists "$INSTDIR\app\Uninstall.exe" 0 failed
  ClearErrors
  Rename "$INSTDIR\app" "$INSTDIR\.removing"
  IfErrors failed
  !insertmacro Cleanup .removing
  Delete "$SMPROGRAMS\Consors Desktop.lnk"
  DeleteRegKey HKCU "${KEY}"
  RMDir "$INSTDIR"
  Goto done
  failed:
  MessageBox MB_ICONSTOP "未能卸载，请完全退出 Consors 并关闭占用文件的程序。" /SD IDOK
  SetErrorLevel 6
  Abort
  done:
SectionEnd
