#define MyAppName "TI工具箱"
#define MyAppDirName "TI UETOOLS"
#define MyAppExeName "TI UETOOLS.exe"
#define MyAppVersion "1.5.0"
#define MyAppURL "https://github.com/woqispace/TI-ToolBox"
#define SrcDir AddBackslash(SourcePath) + ".."
#define Assets AddBackslash(SourcePath) + "installer_assets\"

[Setup]
AppId={{9E3C7A54-2B61-4F0D-8C5A-7D1E9B2F4A60}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
VersionInfoVersion={#MyAppVersion}.0
AppVerName={#MyAppName} V{#MyAppVersion}
AppPublisher=woqispace
AppPublisherURL={#MyAppURL}
AppSupportURL={#MyAppURL}
DefaultDirName={autopf}\{#MyAppDirName}
DefaultGroupName={#MyAppDirName}
PrivilegesRequired=lowest
UsePreviousAppDir=no
DisableDirPage=no
DisableWelcomePage=yes
DisableProgramGroupPage=yes
ShowLanguageDialog=yes
WizardStyle=modern
WizardImageFile={#Assets}wizard.bmp
WizardSmallImageFile={#Assets}wizardsmall.png
SetupIconFile={#Assets}ti_logo.ico
OutputDir=release
OutputBaseFilename=TI_UETOOLS_V{#MyAppVersion}_Setup
Compression=lzma2/normal
SolidCompression=yes
CloseApplications=yes
RestartApplications=no
UninstallDisplayIcon={app}\{#MyAppExeName}
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible

[Languages]
Name: "chinesesimplified"; MessagesFile: "compiler:Default.isl,ChineseSimplified.isl"
Name: "english"; MessagesFile: "compiler:Default.isl"

[CustomMessages]
chinesesimplified.DesktopLink=创建桌面快捷方式
english.DesktopLink=Create a desktop shortcut
chinesesimplified.Extras=附加任务
english.Extras=Additional tasks
chinesesimplified.RemoveToolbox=卸载 TI工具箱
english.RemoveToolbox=Uninstall TI UETOOLS
chinesesimplified.OpenToolbox=立即打开 TI工具箱
english.OpenToolbox=Launch TI UETOOLS now
chinesesimplified.ChooseFolder=请选空文件夹或已有的 TI UETOOLS 安装目录。
english.ChooseFolder=Select an empty folder or the existing TI UETOOLS installation folder.
chinesesimplified.CloseToolbox=请先关闭此目录下运行的 TI工具箱，再重试安装。
english.CloseToolbox=Close TI UETOOLS in this folder and retry the installation.

[Messages]
chinesesimplified.SetupWindowTitle=安装 TI工具箱 V{#MyAppVersion}
chinesesimplified.WelcomeLabel1=欢迎安装 [name/ver]
chinesesimplified.WelcomeLabel2=此向导将安装 [name/ver]。%n%n继续前请保存工作并退出正在运行的工具箱。
english.SetupWindowTitle=TI UETOOLS V{#MyAppVersion} Setup
english.WelcomeLabel1=Welcome to [name/ver]
english.WelcomeLabel2=This will install [name/ver] on your computer.%n%nPlease close any running TI UETOOLS before continuing.

[Tasks]
Name: "desktopicon"; Description: "{cm:DesktopLink}"; GroupDescription: "{cm:Extras}"; Flags: unchecked

[Files]
Source: "{#SrcDir}\{#MyAppExeName}"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#SrcDir}\README.md"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#SrcDir}\README.en.md"; DestDir: "{app}"; Flags: ignoreversion
; Generated from the runtime allowlist. No wildcard copy of the installation tree.
#include "runtime-files.iss"

[InstallDelete]
Type: filesandordirs; Name: "{app}\cache"; Check: IsUpgrade
Type: files; Name: "{app}\{#MyAppExeName}.bak-*"; Check: IsUpgrade

[Icons]
Name: "{group}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; WorkingDir: "{app}"
Name: "{group}\{cm:RemoveToolbox}"; Filename: "{uninstallexe}"
Name: "{autodesktop}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; WorkingDir: "{app}"; Tasks: desktopicon

[Run]
Filename: "{app}\{#MyAppExeName}"; WorkingDir: "{app}"; Description: "{cm:OpenToolbox}"; Flags: nowait postinstall skipifsilent
Filename: "{app}\{#MyAppExeName}"; WorkingDir: "{app}"; Flags: nowait; Check: WizardSilent

[Code]
var
  Upgrading: Boolean;

function IsUpgrade: Boolean;
begin
  Result := Upgrading;
end;

function IsTargetSafe(const Dir: String): Boolean;
var
  Entry: TFindRec;
begin
  Result := False;
  if (Dir = '') or (RemoveBackslashUnlessRoot(Dir) = AddBackslash(Dir)) then Exit;
  if FileExists(AddBackslash(Dir) + '{#MyAppExeName}') and
     FileExists(AddBackslash(Dir) + 'app\catalog.json') then begin
    Result := True;
    Exit;
  end;
  if DirExists(Dir) and FindFirst(AddBackslash(Dir) + '*', Entry) then begin
    try
      repeat
        if (Entry.Name <> '.') and (Entry.Name <> '..') then Exit;
      until not FindNext(Entry);
    finally
      FindClose(Entry);
    end;
  end;
  Result := True;
end;

function NextButtonClick(CurPageID: Integer): Boolean;
begin
  Result := True;
  if CurPageID = wpSelectDir then begin
    Result := IsTargetSafe(WizardDirValue);
    if not Result then
      SuppressibleMsgBox(CustomMessage('ChooseFolder'), mbError, MB_OK, IDOK);
  end;
end;

function OpenProcess(Access: LongWord; Inherit: Boolean; PID: LongWord): THandle;
  external 'OpenProcess@kernel32.dll stdcall';
function WaitForSingleObject(Handle: THandle; Milliseconds: LongWord): LongWord;
  external 'WaitForSingleObject@kernel32.dll stdcall';
function CloseHandle(Handle: THandle): Boolean;
  external 'CloseHandle@kernel32.dll stdcall';

function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  Dir: String;
  PID: Integer;
  Handle: THandle;
begin
  Result := '';
  Dir := ExpandConstant('{app}');
  if not IsTargetSafe(Dir) then begin
    Result := CustomMessage('ChooseFolder');
    Exit;
  end;
  Upgrading := FileExists(AddBackslash(Dir) + '{#MyAppExeName}');
  if not (Upgrading and WizardSilent) then Exit;
  PID := StrToIntDef(ExpandConstant('{param:TIPID|0}'), 0);
  if PID <= 0 then Exit;
  { Only wait on the requesting TI UETOOLS. Restart Manager handles other file locks. }
  Handle := OpenProcess($00100000, False, PID);
  if Handle <> 0 then begin
    try
      if WaitForSingleObject(Handle, 20000) <> 0 then
        Result := CustomMessage('CloseToolbox');
    finally
      CloseHandle(Handle);
    end;
  end;
end;
