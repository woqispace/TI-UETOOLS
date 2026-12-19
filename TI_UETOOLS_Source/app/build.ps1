# TI 工具箱单文件发布。用 -Python 指定已安装 PyInstaller 的解释器。
[CmdletBinding()]
param([string]$Python = $env:TI_BUILD_PYTHON)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
Push-Location -LiteralPath $PSScriptRoot
$envNames = 'TEMP','TMP','TMPDIR','PYINSTALLER_CONFIG_DIR','PYTHONDONTWRITEBYTECODE','PYTHONUTF8','TI_PORTABLE'
$oldEnv = @{}
foreach ($name in $envNames) { $oldEnv[$name] = [Environment]::GetEnvironmentVariable($name) }

try {
    $buildRoot = Join-Path (Split-Path -Parent $PSScriptRoot) '_build'
    $pyiOut = Join-Path $buildRoot 'out'
    $pyiWork = Join-Path $buildRoot 'pyi'
    $scratch = Join-Path $pyiWork 'temp'
    New-Item -ItemType Directory -Path $scratch -Force | Out-Null
    $env:TEMP = $env:TMP = $env:TMPDIR = $scratch
    $env:PYINSTALLER_CONFIG_DIR = $scratch
    $env:PYTHONDONTWRITEBYTECODE = '1'
    $env:PYTHONUTF8 = '1'
    $env:TI_PORTABLE = '0'

    # 本地游戏窗口 OCR。随包分发编译好的助手，只有更新 C# 源码时才需要 Windows SDK。
    $screen = Join-Path $PSScriptRoot 'tools\LocCheck\textmap_screen.exe'
    $source = [IO.Path]::ChangeExtension($screen,'.cs')
    if (!(Test-Path -LiteralPath $screen) -or (Get-Item $source).LastWriteTimeUtc -gt (Get-Item $screen).LastWriteTimeUtc) {
        $framework = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319'
        $kits = Join-Path ([Environment]::GetFolderPath('ProgramFilesX86')) 'Windows Kits\10\UnionMetadata'
        $meta = Get-ChildItem -Path "$kits\10.*\Windows.winmd" -File | Sort-Object FullName -Descending | Select-Object -First 1
        if (!$meta) { throw '重新编译游戏窗口 OCR 助手需要 Windows 10 或 11 SDK。' }
        $refs = 'System.Runtime','System.Runtime.InteropServices.WindowsRuntime','System.Runtime.WindowsRuntime' |
            ForEach-Object { "/r:$framework\$_.dll" }
        & "$framework\csc.exe" /nologo /optimize+ /target:exe /platform:x64 /codepage:65001 /r:System.Drawing.dll /r:System.Web.Extensions.dll @refs "/r:$($meta.FullName)" "/out:$scratch\textmap_screen.exe" $source
        if ($LASTEXITCODE -ne 0) { throw '编译游戏窗口 OCR 助手失败。' }
        Copy-Item -LiteralPath "$scratch\textmap_screen.exe" -Destination $screen -Force
    }

    if (!$Python) {
        $candidates = @(
            Get-Command python.exe -CommandType Application -All -ErrorAction SilentlyContinue |
                Where-Object { $_.Source -notlike '*\Microsoft\WindowsApps\python.exe' } |
                Select-Object -ExpandProperty Source
            Join-Path $env:USERPROFILE '.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\python\python.exe'
        )
        foreach ($candidate in $candidates) {
            if (Test-Path -LiteralPath $candidate -PathType Leaf) {
                & $candidate -c 'import importlib.util,sys;sys.exit(0 if importlib.util.find_spec("PyInstaller") else 1)'
                if ($LASTEXITCODE -eq 0) { $Python = $candidate; break }
            }
        }
    }
    if (!$Python) { throw '未找到带有 PyInstaller 的 Python，请使用 -Python 指定路径。' }
    $app = (Get-Content -LiteralPath 'catalog.json' -Raw -Encoding UTF8 | ConvertFrom-Json).app
    $version = 'V' + $app.version + $app.verSuffix
    $artifact = Join-Path $pyiOut 'TI UETOOLS.exe'
    $prior = if (Test-Path -LiteralPath $artifact) { (Get-Item -LiteralPath $artifact).LastWriteTimeUtc }
    Write-Output "Build $version"
    Write-Output "python -m PyInstaller TI UETOOLS.spec --noconfirm --distpath $pyiOut --workpath $pyiWork"
    $buildStart = Get-Date
    $pyiPrev = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    & $Python -m PyInstaller 'TI UETOOLS.spec' --noconfirm --clean --distpath $pyiOut --workpath $pyiWork
    $pyiRc = $LASTEXITCODE
    $ErrorActionPreference = $pyiPrev
    if ($pyiRc -ne 0) { throw "PyInstaller 失败，退出码 $pyiRc" }
    $binary = Get-Item -LiteralPath $artifact
    if ($binary.Length -le 20MB -or $binary.LastWriteTimeUtc -lt $buildStart.ToUniversalTime().AddSeconds(-5)) {
        throw '未生成新的有效 exe（应大于 20 MB），原文件未被替换。'
    }
    $digest = (Get-FileHash -LiteralPath $artifact -Algorithm SHA256).Hash
    $rootDir = Split-Path -Parent $PSScriptRoot
    New-Item -ItemType Directory -Path (Join-Path $rootDir 'dist') -Force | Out-Null
    $stamp = Get-Date -Format 'yyyyMMdd-HHmm'
    $targets = @((Join-Path $rootDir 'TI UETOOLS.exe'), (Join-Path $rootDir 'dist\TI UETOOLS.exe'))
    $backups = @{}
    $installed = @()
    foreach ($target in $targets) {
        if (Test-Path -LiteralPath $target) {
            $backup = "$target.bak-$stamp"
            $i = 0
            while (Test-Path -LiteralPath $backup) { $i++; $backup = "$target.bak-$stamp-$i" }
            Copy-Item -LiteralPath $target -Destination $backup
            if ((Get-FileHash -LiteralPath $backup).Hash -ne (Get-FileHash -LiteralPath $target).Hash) {
                throw "备份校验失败 $target"
            }
            $backups[$target] = $backup
            Write-Output "Backup $backup"
        }
    }
    try {
        foreach ($target in $targets) {
            $staged = Join-Path $scratch ([guid]::NewGuid().ToString('N') + '.exe')
            Copy-Item -LiteralPath $artifact -Destination $staged
            if (Test-Path -LiteralPath $target) { Remove-Item -LiteralPath $target -Force }
            [IO.File]::Move($staged, $target)
            $installed += $target
            if ((Get-FileHash -LiteralPath $target).Hash -ne $digest) { throw "发布文件校验失败 $target" }
            Write-Output ("Installed {0}  {1} bytes  {2:yyyy-MM-dd HH:mm:ss}" -f $target, $binary.Length, $binary.LastWriteTime)
        }
    } catch {
        foreach ($target in $installed) {
            if ($backups.ContainsKey($target)) { Copy-Item -LiteralPath $backups[$target] -Destination $target -Force }
        }
        throw
    }
    Write-Output ("OK {0}  {1:yyyy-MM-dd HH:mm:ss}  SHA256 {2}" -f $version, $binary.LastWriteTime, $digest)
} finally {
    foreach ($name in $envNames) { [Environment]::SetEnvironmentVariable($name, $oldEnv[$name]) }
    Pop-Location
}
