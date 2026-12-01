; KasaOS Kurulum Paketi (Inno Setup 6 — Tam Çevrimdışı)
[Setup]
AppId={{A94F1C32-4E81-47C5-8E77-5C6A812D9022}
AppName=KasaOS — Şifreli Sanal Masaüstü
AppVerName=KasaOS 2.0.0
AppVersion=2.0.0
AppPublisher=Erol Dizdar
AppPublisherURL=https://www.eroldizdar.tr
AppSupportURL=https://github.com/edizdar/KasaOS
DefaultDirName={localappdata}\Programs\KasaOS
DefaultGroupName=KasaOS
AllowNoIcons=yes
PrivilegesRequired=lowest
OutputDir=..\..
OutputBaseFilename=KasaOS-Kurulum
Compression=lzma2/fast
SolidCompression=yes
WizardStyle=modern
SetupIconFile=..\assets\kasaos.ico
UninstallDisplayIcon={app}\assets\kasaos.ico

[Languages]
Name: "turkish"; MessagesFile: "compiler:Languages\Turkish.isl"

[Tasks]
Name: "desktopicon"; Description: "Masaüstüne KasaOS kısayolu oluştur"; GroupDescription: "Ek Görevler:"

[Files]
Source: "..\package.json"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\README.md"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\KULLANIM-REHBERI.html"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\assets\kasaos.ico"; DestDir: "{app}\assets"; Flags: ignoreversion
Source: "..\KasaOS-Baslat.bat"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\KasaOS-Gizli-Baslat.vbs"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\Masaustu-Kisayol-Olustur.bat"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\src\*"; DestDir: "{app}\src"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "..\node_modules\electron\dist\*"; DestDir: "{app}\node_modules\electron\dist"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\KasaOS"; Filename: "{app}\node_modules\electron\dist\electron.exe"; Parameters: """{app}"""; WorkingDir: "{app}"; IconFilename: "{app}\assets\kasaos.ico"
Name: "{group}\KasaOS Kullanım Rehberi"; Filename: "{app}\KULLANIM-REHBERI.html"
Name: "{group}\KasaOS Kaldır"; Filename: "{uninstallexe}"
Name: "{userdesktop}\KasaOS"; Filename: "{app}\node_modules\electron\dist\electron.exe"; Parameters: """{app}"""; WorkingDir: "{app}"; IconFilename: "{app}\assets\kasaos.ico"; Tasks: desktopicon

[Run]
Filename: "{app}\KULLANIM-REHBERI.html"; Description: "Kullanım rehberini aç"; Flags: shellexec nowait postinstall skipifsilent unchecked
Filename: "{app}\node_modules\electron\dist\electron.exe"; Parameters: """{app}"""; WorkingDir: "{app}"; Description: "KasaOS'u şimdi başlat"; Flags: nowait postinstall skipifsilent
