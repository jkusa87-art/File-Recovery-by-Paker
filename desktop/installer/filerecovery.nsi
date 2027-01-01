; Instalator „File Recovery by Paker” – NSIS 3, kodowanie UTF-8
Unicode true
ManifestDPIAware true
!define APPNAME "File Recovery by Paker"
!define EXE "File Recovery by Paker.exe"
!ifndef VERSION
  !define VERSION "0.9.3"
!endif
!ifndef SRCDIR
  !define SRCDIR "dist\win-unpacked"
!endif
!define UNINSTKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\PakerFileRecovery"

Name "${APPNAME}"
!ifdef LEGACY ; 32 bity, Windows 7 i nowsze
OutFile "FileRecovery-Windows7.exe"
InstallDir "$PROGRAMFILES32\File Recovery by Paker"
!else
OutFile "FileRecovery-Setup-${VERSION}.exe"
InstallDir "$PROGRAMFILES64\File Recovery by Paker"
!endif
InstallDirRegKey HKLM "${UNINSTKEY}" "InstallLocation"
RequestExecutionLevel admin
SetCompressor /SOLID lzma
SetCompressorDictSize 64
BrandingText "${APPNAME} ${VERSION}"
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "${APPNAME}"
VIAddVersionKey "FileDescription" "Instalator ${APPNAME}"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "Copyright © 2026 PakerSoft (pakersoft.com) – licencja GPL v3"
VIAddVersionKey "CompanyName" "PakerSoft"

!include "MUI2.nsh"
!include "x64.nsh"
!include "FileFunc.nsh"
!include "LogicLib.nsh"
!ifdef LEGACY
  !include "WinVer.nsh"
!endif
!include "nsDialogs.nsh"
!include "skroty.nsh"
!include "wznowienie.nsh"

!define MUI_ICON "icon.ico"
!define MUI_UNICON "icon.ico"
!define MUI_WELCOMEFINISHPAGE_BITMAP "welcome.bmp"
!define MUI_UNWELCOMEFINISHPAGE_BITMAP "welcome.bmp"
!define MUI_HEADERIMAGE
!define MUI_HEADERIMAGE_RIGHT
!define MUI_HEADERIMAGE_BITMAP "header.bmp"
!define MUI_ABORTWARNING
!define MUI_LANGDLL_REGISTRY_ROOT "HKLM"
!define MUI_LANGDLL_REGISTRY_KEY "Software\Paker\FileRecovery"
!define MUI_LANGDLL_REGISTRY_VALUENAME "InstallerLanguage"

!define MUI_WELCOMEPAGE_TITLE "$(T_WELCOME)"
!ifdef LEGACY
  !define MUI_WELCOMEPAGE_TEXT "$(T_WELCOME_TEXT)$\r$\n$\r$\n$(T_WIN7)"
!else
  !define MUI_WELCOMEPAGE_TEXT "$(T_WELCOME_TEXT)"
!endif

!define MUI_PAGE_CUSTOMFUNCTION_SHOW WelcomeAnimShow
!define MUI_PAGE_CUSTOMFUNCTION_LEAVE WelcomeAnimLeave
!insertmacro MUI_PAGE_WELCOME
Page custom LangPageShow LangPageLeave

; ───── animowany ekran powitalny (4 klatki, kolejność tam i z powrotem) ─────
Var AnimIdx
Var AnimImg
Function WelcomeAnimShow
  InitPluginsDir
  File "/oname=$PLUGINSDIR\wa1.bmp" "welcome-1.bmp"
  File "/oname=$PLUGINSDIR\wa2.bmp" "welcome-2.bmp"
  File "/oname=$PLUGINSDIR\wa3.bmp" "welcome-3.bmp"
  File "/oname=$PLUGINSDIR\wa4.bmp" "welcome-4.bmp"
  StrCpy $AnimIdx 0
  StrCpy $AnimImg ""
  ${NSD_CreateTimer} WelcomeAnimTick 200
FunctionEnd
Function WelcomeAnimTick
  Push $0
  IntOp $AnimIdx $AnimIdx + 1
  ${If} $AnimIdx >= 6
    StrCpy $AnimIdx 0
  ${EndIf}
  ${If} $AnimIdx > 3
    IntOp $0 7 - $AnimIdx
  ${Else}
    IntOp $0 $AnimIdx + 1
  ${EndIf}
  ${If} $AnimImg != ""
    ${NSD_FreeImage} $AnimImg
  ${EndIf}
  ${NSD_SetStretchedImage} $mui.WelcomePage.Image "$PLUGINSDIR\wa$0.bmp" $AnimImg
  Pop $0
FunctionEnd
Function WelcomeAnimLeave
  ${NSD_KillTimer} WelcomeAnimTick
FunctionEnd

!insertmacro MUI_PAGE_LICENSE "license.txt"
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES

!define MUI_FINISHPAGE_TITLE "$(T_FINISH)"
!define MUI_FINISHPAGE_TEXT "$(T_FINISH_TEXT)"
!define MUI_FINISHPAGE_RUN ""
!define MUI_FINISHPAGE_RUN_TEXT "$(T_RUN)"
!define MUI_FINISHPAGE_RUN_FUNCTION RunApp
!define MUI_PAGE_CUSTOMFUNCTION_SHOW FinishImgShow
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "English"
!insertmacro MUI_LANGUAGE "Polish"
!insertmacro MUI_LANGUAGE "German"
!insertmacro MUI_LANGUAGE "French"
!insertmacro MUI_LANGUAGE "Spanish"
!insertmacro MUI_LANGUAGE "Italian"
!insertmacro MUI_LANGUAGE "PortugueseBR"
!insertmacro MUI_LANGUAGE "Dutch"
!insertmacro MUI_LANGUAGE "Czech"
!insertmacro MUI_LANGUAGE "Slovak"
!insertmacro MUI_LANGUAGE "Ukrainian"
!insertmacro MUI_LANGUAGE "Russian"
!insertmacro MUI_LANGUAGE "Turkish"
!insertmacro MUI_LANGUAGE "SimpChinese"
!include "langpage.nsh"
!ifdef LEGACY
  !include "win7.nsh"
!endif
!insertmacro MUI_RESERVEFILE_LANGDLL

LangString T_WELCOME ${LANG_ENGLISH} "File Recovery by Paker"
LangString T_WELCOME_TEXT ${LANG_ENGLISH} "Recovers deleted files from drives, USB sticks and memory cards (test version).$\r$\n$\r$\nImportant: do not install the program on the drive your files disappeared from. Installing could destroy them.$\r$\n$\r$\nClick Next to continue."
LangString T_FINISH_TEXT ${LANG_ENGLISH} "File Recovery by Paker is installed.$\r$\n$\r$\nThe program sends nothing from your computer. Windows asks for administrator consent at start, because reading a drive directly requires it."
LangString T_RUN ${LANG_ENGLISH} "Run File Recovery by Paker"
LangString M_SHORTCUT ${LANG_ENGLISH} "Recovers deleted files"
LangString T_WELCOME ${LANG_POLISH} "Odzyskiwanie plików by Paker"
LangString T_WELCOME_TEXT ${LANG_POLISH} "Odzyskuje skasowane pliki z dysków, pendrive'ów i kart pamięci (wersja testowa).$\r$\n$\r$\nWażne: nie instaluj programu na dysku, z którego zniknęły pliki. Instalacja mogłaby je zniszczyć.$\r$\n$\r$\nKliknij Dalej, aby kontynuować."
LangString T_FINISH_TEXT ${LANG_POLISH} "Program Odzyskiwanie plików by Paker jest zainstalowany.$\r$\n$\r$\nProgram niczego nie wysyła z Twojego komputera. Przy uruchomieniu Windows zapyta o zgodę administratora, bo wymaga jej bezpośredni odczyt dysku."
LangString T_RUN ${LANG_POLISH} "Uruchom Odzyskiwanie plików by Paker"
LangString M_SHORTCUT ${LANG_POLISH} "Odzyska skasowane pliki"
LangString T_WELCOME ${LANG_GERMAN} "Dateiwiederherstellung by Paker"
LangString T_WELCOME_TEXT ${LANG_GERMAN} "Rettet gelöschte Dateien von Laufwerken, USB-Sticks und Speicherkarten (Testversion).$\r$\n$\r$\nWichtig: Installieren Sie das Programm nicht auf dem Laufwerk, von dem Ihre Dateien verschwunden sind. Die Installation könnte sie zerstören.$\r$\n$\r$\nKlicken Sie auf Weiter."
LangString T_FINISH_TEXT ${LANG_GERMAN} "Dateiwiederherstellung by Paker wurde installiert.$\r$\n$\r$\nDas Programm sendet nichts von Ihrem Computer. Windows fragt beim Start nach der Administratorzustimmung, weil das direkte Lesen eines Laufwerks sie erfordert."
LangString T_RUN ${LANG_GERMAN} "Dateiwiederherstellung by Paker starten"
LangString M_SHORTCUT ${LANG_GERMAN} "Holt gelöschte Dateien zurück"
LangString T_WELCOME ${LANG_FRENCH} "Récupération de fichiers by Paker"
LangString T_WELCOME_TEXT ${LANG_FRENCH} "Récupère les fichiers supprimés des disques, clés USB et cartes mémoire (version de test).$\r$\n$\r$\nImportant : n’installez pas le programme sur le disque d’où vos fichiers ont disparu. L’installation pourrait les détruire.$\r$\n$\r$\nCliquez sur Suivant pour continuer."
LangString T_FINISH_TEXT ${LANG_FRENCH} "Récupération de fichiers by Paker est installé.$\r$\n$\r$\nLe programme n’envoie rien depuis votre ordinateur. Windows demande l’autorisation administrateur au démarrage, nécessaire pour lire un disque directement."
LangString T_RUN ${LANG_FRENCH} "Lancer Récupération de fichiers by Paker"
LangString M_SHORTCUT ${LANG_FRENCH} "Récupère les fichiers supprimés"
LangString T_WELCOME ${LANG_SPANISH} "Recuperación de archivos by Paker"
LangString T_WELCOME_TEXT ${LANG_SPANISH} "Recupera archivos borrados de discos, memorias USB y tarjetas (versión de prueba).$\r$\n$\r$\nImportante: no instales el programa en el disco del que desaparecieron tus archivos. La instalación podría destruirlos.$\r$\n$\r$\nHaz clic en Siguiente para continuar."
LangString T_FINISH_TEXT ${LANG_SPANISH} "Recuperación de archivos by Paker está instalado.$\r$\n$\r$\nEl programa no envía nada desde tu equipo. Windows pide permiso de administrador al iniciar, necesario para leer un disco directamente."
LangString T_RUN ${LANG_SPANISH} "Ejecutar Recuperación de archivos by Paker"
LangString M_SHORTCUT ${LANG_SPANISH} "Recupera archivos borrados"
LangString T_WELCOME ${LANG_ITALIAN} "Recupero file by Paker"
LangString T_WELCOME_TEXT ${LANG_ITALIAN} "Recupera i file eliminati da dischi, chiavette USB e schede di memoria (versione di prova).$\r$\n$\r$\nImportante: non installare il programma sul disco da cui sono spariti i file. L’installazione potrebbe distruggerli.$\r$\n$\r$\nFai clic su Avanti per continuare."
LangString T_FINISH_TEXT ${LANG_ITALIAN} "Recupero file by Paker è installato.$\r$\n$\r$\nIl programma non invia nulla dal computer. All’avvio Windows chiede il consenso dell’amministratore, necessario per leggere direttamente un disco."
LangString T_RUN ${LANG_ITALIAN} "Avvia Recupero file by Paker"
LangString M_SHORTCUT ${LANG_ITALIAN} "Recupera i file eliminati"
LangString T_WELCOME ${LANG_PORTUGUESEBR} "Recuperação de arquivos by Paker"
LangString T_WELCOME_TEXT ${LANG_PORTUGUESEBR} "Recupera arquivos excluídos de discos, pen drives e cartões de memória (versão de teste).$\r$\n$\r$\nImportante: não instale o programa no disco de onde seus arquivos sumiram. A instalação pode destruí-los.$\r$\n$\r$\nClique em Avançar para continuar."
LangString T_FINISH_TEXT ${LANG_PORTUGUESEBR} "Recuperação de arquivos by Paker foi instalado.$\r$\n$\r$\nO programa não envia nada do seu computador. O Windows pede consentimento de administrador ao iniciar, necessário para ler um disco diretamente."
LangString T_RUN ${LANG_PORTUGUESEBR} "Executar Recuperação de arquivos by Paker"
LangString M_SHORTCUT ${LANG_PORTUGUESEBR} "Recupera arquivos excluídos"
LangString T_WELCOME ${LANG_DUTCH} "Bestandsherstel by Paker"
LangString T_WELCOME_TEXT ${LANG_DUTCH} "Herstelt verwijderde bestanden van schijven, USB-sticks en geheugenkaarten (testversie).$\r$\n$\r$\nBelangrijk: installeer het programma niet op de schijf waarvan uw bestanden zijn verdwenen. De installatie kan ze vernietigen.$\r$\n$\r$\nKlik op Volgende om door te gaan."
LangString T_FINISH_TEXT ${LANG_DUTCH} "Bestandsherstel by Paker is geïnstalleerd.$\r$\n$\r$\nHet programma verzendt niets van uw computer. Windows vraagt bij het starten om beheerderstoestemming, die nodig is om een schijf rechtstreeks te lezen."
LangString T_RUN ${LANG_DUTCH} "Bestandsherstel by Paker starten"
LangString M_SHORTCUT ${LANG_DUTCH} "Haalt verwijderde bestanden terug"
LangString T_WELCOME ${LANG_CZECH} "Obnova souborů by Paker"
LangString T_WELCOME_TEXT ${LANG_CZECH} "Obnovuje smazané soubory z disků, flash disků a paměťových karet (testovací verze).$\r$\n$\r$\nDůležité: neinstalujte program na disk, ze kterého soubory zmizely. Instalace by je mohla zničit.$\r$\n$\r$\nPokračujte tlačítkem Další."
LangString T_FINISH_TEXT ${LANG_CZECH} "Program Obnova souborů by Paker je nainstalován.$\r$\n$\r$\nProgram z vašeho počítače nic neodesílá. Windows se při spuštění zeptá na souhlas správce, který je potřeba k přímému čtení disku."
LangString T_RUN ${LANG_CZECH} "Spustit Obnova souborů by Paker"
LangString M_SHORTCUT ${LANG_CZECH} "Obnoví smazané soubory"
LangString T_WELCOME ${LANG_SLOVAK} "Obnova súborov by Paker"
LangString T_WELCOME_TEXT ${LANG_SLOVAK} "Obnovuje zmazané súbory z diskov, USB kľúčov a pamäťových kariet (testovacia verzia).$\r$\n$\r$\nDôležité: neinštalujte program na disk, z ktorého súbory zmizli. Inštalácia by ich mohla zničiť.$\r$\n$\r$\nPokračujte tlačidlom Ďalej."
LangString T_FINISH_TEXT ${LANG_SLOVAK} "Program Obnova súborov by Paker je nainštalovaný.$\r$\n$\r$\nProgram z vášho počítača nič neodosiela. Windows sa pri spustení opýta na súhlas správcu, ktorý je potrebný na priame čítanie disku."
LangString T_RUN ${LANG_SLOVAK} "Spustiť Obnova súborov by Paker"
LangString M_SHORTCUT ${LANG_SLOVAK} "Obnoví zmazané súbory"
LangString T_WELCOME ${LANG_UKRAINIAN} "Відновлення файлів by Paker"
LangString T_WELCOME_TEXT ${LANG_UKRAINIAN} "Відновлює видалені файли з дисків, флешок і карт пам’яті (тестова версія).$\r$\n$\r$\nВажливо: не встановлюйте програму на диск, з якого зникли файли. Встановлення може їх знищити.$\r$\n$\r$\nНатисніть «Далі», щоб продовжити."
LangString T_FINISH_TEXT ${LANG_UKRAINIAN} "Програму Відновлення файлів by Paker встановлено.$\r$\n$\r$\nПрограма нічого не надсилає з вашого комп’ютера. Windows під час запуску запитує згоду адміністратора, потрібну для прямого читання диска."
LangString T_RUN ${LANG_UKRAINIAN} "Запустити Відновлення файлів by Paker"
LangString M_SHORTCUT ${LANG_UKRAINIAN} "Відновить видалені файли"
LangString T_WELCOME ${LANG_RUSSIAN} "Восстановление файлов by Paker"
LangString T_WELCOME_TEXT ${LANG_RUSSIAN} "Восстанавливает удалённые файлы с дисков, флешек и карт памяти (тестовая версия).$\r$\n$\r$\nВажно: не устанавливайте программу на диск, с которого пропали файлы. Установка может их уничтожить.$\r$\n$\r$\nНажмите «Далее», чтобы продолжить."
LangString T_FINISH_TEXT ${LANG_RUSSIAN} "Программа Восстановление файлов by Paker установлена.$\r$\n$\r$\nПрограмма ничего не отправляет с вашего компьютера. При запуске Windows запрашивает согласие администратора, нужное для прямого чтения диска."
LangString T_RUN ${LANG_RUSSIAN} "Запустить Восстановление файлов by Paker"
LangString M_SHORTCUT ${LANG_RUSSIAN} "Восстановит удалённые файлы"
LangString T_WELCOME ${LANG_TURKISH} "Dosya Kurtarma by Paker"
LangString T_WELCOME_TEXT ${LANG_TURKISH} "Disklerden, USB belleklerden ve hafıza kartlarından silinen dosyaları kurtarır (test sürümü).$\r$\n$\r$\nÖnemli: programı dosyalarınızın kaybolduğu diske kurmayın. Kurulum onları yok edebilir.$\r$\n$\r$\nDevam etmek için İleri’ye tıklayın."
LangString T_FINISH_TEXT ${LANG_TURKISH} "Dosya Kurtarma by Paker kuruldu.$\r$\n$\r$\nProgram bilgisayarınızdan hiçbir şey göndermez. Windows başlangıçta yönetici onayı ister; diski doğrudan okumak için gereklidir."
LangString T_RUN ${LANG_TURKISH} "Dosya Kurtarma by Paker uygulamasını çalıştır"
LangString M_SHORTCUT ${LANG_TURKISH} "Silinen dosyaları kurtarır"
LangString T_WELCOME ${LANG_SIMPCHINESE} "文件恢复 by Paker"
LangString T_WELCOME_TEXT ${LANG_SIMPCHINESE} "从磁盘、U 盘和存储卡恢复已删除的文件（测试版）。$\r$\n$\r$\n重要：请勿将程序安装到丢失文件的磁盘上。安装可能会破坏这些文件。$\r$\n$\r$\n点击“下一步”继续。"
LangString T_FINISH_TEXT ${LANG_SIMPCHINESE} "文件恢复 by Paker 已安装。$\r$\n$\r$\n本程序不会从您的电脑发送任何内容。Windows 启动时会请求管理员授权，因为直接读取磁盘需要它。"
LangString T_RUN ${LANG_SIMPCHINESE} "运行 文件恢复 by Paker"
LangString M_SHORTCUT ${LANG_SIMPCHINESE} "找回已删除的文件"
LangString T_FINISH ${LANG_POLISH} "Gotowe"
LangString T_FINISH ${LANG_ENGLISH} "Done"
LangString M_X64 ${LANG_POLISH} "Ten program wymaga 64-bitowego Windows 10 lub 11."
LangString M_X64 ${LANG_ENGLISH} "This program requires 64-bit Windows 10 or 11."
LangString T_FINISH ${LANG_GERMAN} "Fertig"
LangString M_X64 ${LANG_GERMAN} "Dieses Programm benötigt Windows 10 oder 11 (64 Bit)."
LangString T_FINISH ${LANG_FRENCH} "Terminé"
LangString M_X64 ${LANG_FRENCH} "Ce programme nécessite Windows 10 ou 11 en 64 bits."
LangString T_FINISH ${LANG_SPANISH} "Listo"
LangString M_X64 ${LANG_SPANISH} "Este programa requiere Windows 10 u 11 de 64 bits."
LangString T_FINISH ${LANG_ITALIAN} "Fine"
LangString M_X64 ${LANG_ITALIAN} "Questo programma richiede Windows 10 o 11 a 64 bit."
LangString T_FINISH ${LANG_PORTUGUESEBR} "Concluído"
LangString M_X64 ${LANG_PORTUGUESEBR} "Este programa requer Windows 10 ou 11 de 64 bits."
LangString T_FINISH ${LANG_DUTCH} "Klaar"
LangString M_X64 ${LANG_DUTCH} "Dit programma vereist 64-bits Windows 10 of 11."
LangString T_FINISH ${LANG_CZECH} "Hotovo"
LangString M_X64 ${LANG_CZECH} "Tento program vyžaduje 64bitový Windows 10 nebo 11."
LangString T_FINISH ${LANG_SLOVAK} "Hotovo"
LangString M_X64 ${LANG_SLOVAK} "Tento program vyžaduje 64-bitový Windows 10 alebo 11."
LangString T_FINISH ${LANG_UKRAINIAN} "Готово"
LangString M_X64 ${LANG_UKRAINIAN} "Для програми потрібна 64-бітна Windows 10 або 11."
LangString T_FINISH ${LANG_RUSSIAN} "Готово"
LangString M_X64 ${LANG_RUSSIAN} "Для программы нужна 64-разрядная Windows 10 или 11."
LangString T_FINISH ${LANG_TURKISH} "Bitti"
LangString M_X64 ${LANG_TURKISH} "Bu program 64 bit Windows 10 veya 11 gerektirir."
LangString T_FINISH ${LANG_SIMPCHINESE} "完成"
LangString M_X64 ${LANG_SIMPCHINESE} "本程序需要 64 位 Windows 10 或 11。"

; Program wymaga administratora, a instalator już go ma – uruchamiamy bez drugiego pytania o zgodę.
Function RunApp
  Exec '"$INSTDIR\${EXE}"'
FunctionEnd

Var FinImg
Function FinishImgShow
  InitPluginsDir
  File "/oname=$PLUGINSDIR\fin.bmp" "welcome.bmp"
  ${NSD_SetStretchedImage} $mui.FinishPage.Image "$PLUGINSDIR\fin.bmp" $FinImg
FunctionEnd

Section "Program" SecMain
  SectionIn RO
  SetShellVarContext all
  ; zamknij działającą wersję (aktualizacja)
  !insertmacro PakerZapiszPrace "File Recovery by Paker"
  nsExec::Exec 'taskkill /im "${EXE}" /f'
  Sleep 400
  ; folder instalacji zawsze kończy się na „File Recovery by Paker” – odinstalowanie nie usunie cudzych plików
  ${GetFileName} "$INSTDIR" $0
  ${If} $0 != "File Recovery by Paker"
    StrCpy $INSTDIR "$INSTDIR\File Recovery by Paker"
  ${EndIf}
!ifdef LEGACY
  !insertmacro PakerInnaKopia "${UNINSTKEY}"
!endif
  SetOutPath "$INSTDIR"
  ; stary interfejs usuwany, by nie zostały nieużywane pliki po aktualizacji
  Delete "$INSTDIR\Uninstall File Recovery by Paker.exe"
  Delete "$DESKTOP\File Recovery by Paker.lnk"
  File /r /x "*.pdb" "${SRCDIR}\*.*"
  File "license.txt"
  WriteUninstaller "$INSTDIR\Odinstaluj.exe"

  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\App Paths\${EXE}" "" "$INSTDIR\${EXE}"
  CreateShortCut "$SMPROGRAMS\File Recovery by Paker.lnk" "$INSTDIR\${EXE}" "" "$INSTDIR\${EXE}" 0 SW_SHOWNORMAL "" "$(M_SHORTCUT)"

  WriteRegStr HKLM "${UNINSTKEY}" "DisplayName" "${APPNAME}"
  WriteRegStr HKLM "${UNINSTKEY}" "DisplayIcon" "$INSTDIR\${EXE},0"
  WriteRegStr HKLM "${UNINSTKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKLM "${UNINSTKEY}" "Publisher" "pakersoft.com"
  WriteRegStr HKLM "${UNINSTKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKLM "${UNINSTKEY}" "UninstallString" '"$INSTDIR\Odinstaluj.exe"'
  WriteRegStr HKLM "${UNINSTKEY}" "QuietUninstallString" '"$INSTDIR\Odinstaluj.exe" /S'
  WriteRegDWORD HKLM "${UNINSTKEY}" "NoModify" 1
  WriteRegDWORD HKLM "${UNINSTKEY}" "NoRepair" 1
  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  WriteRegDWORD HKLM "${UNINSTKEY}" "EstimatedSize" "$0"

  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
SectionEnd

; po cichej aktualizacji z programu (/S /RUN) – uruchom nową wersję
Function .onInstSuccess
  ${GetParameters} $R0
  ClearErrors
  ${GetOptions} $R0 "/RUN" $R1
  ${IfNot} ${Errors}
    Exec '"$INSTDIR\${EXE}"'
  ${EndIf}
FunctionEnd

Function .onInit
  Call LangParse
!ifdef LEGACY
  ${IfNot} ${AtLeastWin7}
    MessageBox MB_ICONSTOP "$(M_WIN7)"
    Abort
  ${EndIf}
  ${If} ${RunningX64} ; ten sam wpis co wydanie 64-bitowe, żeby widział go Menedżer
    SetRegView 64
  ${EndIf}
!else
  ${IfNot} ${RunningX64}
    MessageBox MB_ICONSTOP "$(M_X64)"
    Abort
  ${EndIf}
  SetRegView 64
!endif
FunctionEnd

Function un.onInit
  !insertmacro MUI_UNGETLANGUAGE
  ${If} ${RunningX64}
    SetRegView 64
  ${EndIf}
FunctionEnd

Section "Uninstall"
  SetShellVarContext all
  nsExec::Exec 'taskkill /im "${EXE}" /f'
  Sleep 300
  DeleteRegKey HKLM "Software\Microsoft\Windows\CurrentVersion\App Paths\${EXE}"
  DeleteRegKey HKLM "Software\Paker\FileRecovery"
  !insertmacro PakerUsunSkroty "$INSTDIR\${EXE}" all
  Delete "$SMPROGRAMS\File Recovery by Paker.lnk"
  ${un.GetFileName} "$INSTDIR" $0
  ${If} $0 == "File Recovery by Paker"
    RMDir /r "$INSTDIR"
  ${Else}
    Delete "$INSTDIR\${EXE}"
    Delete "$INSTDIR\license.txt"
  Delete "$INSTDIR\Odinstaluj.exe"
    RMDir "$INSTDIR"
  ${EndIf}
  DeleteRegKey HKLM "${UNINSTKEY}"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
SectionEnd
