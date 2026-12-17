Unicode True
!include "MUI2.nsh"
Name "CADAVER"
OutFile "CADAVER-Setup.exe"
InstallDir "$LOCALAPPDATA\Programs\CADAVER"
RequestExecutionLevel user
Icon "CADAVER.ico"
UninstallIcon "CADAVER.ico"
SetCompressor /SOLID lzma
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"
Section
SetOutPath "$INSTDIR"
File "cadaver.exe"
File "CADAVER.ico"
File "Tray.scad"
File "Three-LICENSE.txt"
File "OpenSCAD-COPYING.txt"
File "README.md"
File "openscad-2021.01.src.tar.gz"
SetOutPath "$INSTDIR\openscad-2021.01"
File /r "openscad-2021.01\*"
SetOutPath "$INSTDIR"
WriteUninstaller "$INSTDIR\Uninstall.exe"
CreateShortcut "$SMPROGRAMS\CADAVER.lnk" "$INSTDIR\cadaver.exe" "" "$INSTDIR\CADAVER.ico"
CreateShortcut "$DESKTOP\CADAVER.lnk" "$INSTDIR\cadaver.exe" "" "$INSTDIR\CADAVER.ico"
WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\CADAVER" "DisplayName" "CADAVER"
WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\CADAVER" "DisplayVersion" "0.1.1"
WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\CADAVER" "UninstallString" '"$INSTDIR\Uninstall.exe"'
SectionEnd
Section "Uninstall"
Delete "$SMPROGRAMS\CADAVER.lnk"
Delete "$DESKTOP\CADAVER.lnk"
Delete "$INSTDIR\cadaver.exe"
Delete "$INSTDIR\CADAVER.ico"
Delete "$INSTDIR\Tray.scad"
Delete "$INSTDIR\slicer.txt"
Delete "$INSTDIR\Three-LICENSE.txt"
Delete "$INSTDIR\OpenSCAD-COPYING.txt"
Delete "$INSTDIR\README.md"
Delete "$INSTDIR\openscad-2021.01.src.tar.gz"
RMDir /r "$INSTDIR\openscad-2021.01"
Delete "$INSTDIR\Uninstall.exe"
RMDir "$INSTDIR"
DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\CADAVER"
SectionEnd
