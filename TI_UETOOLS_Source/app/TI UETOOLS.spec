# -*- mode: python ; coding: utf-8 -*-
from PyInstaller.utils.hooks import collect_all
from pathlib import Path
import os

# Directory builds avoid extracting the toolchain at startup.
portable = os.environ.get("TI_PORTABLE") == "1"

# Collect shipped resources only. Runtime keys, caches and editor backups stay local.
datas = [('catalog.json', '.'), ('changelog.md', '.'), ('ai.py', '.'), ('ai_tools.py', '.')]
# 体积大的外部工具不打进单文件：exe 与 tools\ 同目录时要读磁盘上的那份（FModel / UAssetGUI / UnrealPak / nodejs 合计 240MB+）
BIG_TOOLS = {'fmodel', 'uassetgui', 'unrealpak', 'nodejs'}
for folder in ('ui', 'tools'):
    for path in Path(folder).rglob('*'):
        if folder == 'tools' and path.parts and path.parts[1].lower() in BIG_TOOLS:
            continue
        if not path.is_file() or {'cache','__pycache__','.git'} & set(path.parts):
            continue
        if '.bak' in path.name or path.name.lower() in {'aeskey.txt','target.json','dpapi_cands.txt','ai-settings.json'}:
            continue
        if path.suffix.lower() in {'.pyc','.log','.tmp'}:
            continue
        datas.append((str(path), str(path.parent)))
binaries = []
hiddenimports = ['webview.platforms.edgechromium', 'ai', 'ai_tools', 'encodings.idna']
tmp_ret = collect_all('webview')
datas += tmp_ret[0]; binaries += tmp_ret[1]; hiddenimports += tmp_ret[2]


a = Analysis(
    ['desktop.py'],
    pathex=[],
    binaries=binaries,
    datas=datas,
    hiddenimports=hiddenimports,
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=[],
    noarchive=False,
    optimize=0,
)
pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    *([] if portable else [a.binaries, a.datas]),
    [],
    exclude_binaries=portable,
    name='TI UETOOLS',
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=True,
    upx_exclude=[],
    runtime_tmpdir=None,
    console=False,
    disable_windowed_traceback=False,
    argv_emulation=False,
    target_arch=None,
    codesign_identity=None,
    entitlements_file=None,
    icon=['ui/logo.ico'],
)
if portable:
    app = COLLECT(exe, a.binaries, a.datas, strip=False, upx=False, name='TI UETOOLS')
