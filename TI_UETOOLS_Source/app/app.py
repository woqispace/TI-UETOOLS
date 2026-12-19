#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
TI工具箱 - 本地后端

设计原则：**工具全部写在 catalog.json 里**。
新增一个工具 = 往 catalog.json 加一个 module（含 tasks 的 cmd 模板），
后端只负责把模板里的占位符换成真实路径、起进程、把输出回传前端。
以后接 GitHub 仓库，就是让远端下发同样结构的 catalog 条目。
"""
from __future__ import annotations

import csv
import json
import os
import tempfile
import shutil
import re
import socket
import sqlite3
import subprocess
import ctypes
import struct
import sys
import threading
import time
import uuid
from contextlib import closing, contextmanager
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
from urllib.parse import urlparse, parse_qs, quote, unquote
import html
import urllib.request
import urllib.error

# ROUND 772: 文件夹重整 —— 根目录只留 exe / 配置 / output / cache / data；
# 代码 + ui + tools 统一在 app/，数据（mapping / AESKEY / 文本索引）统一在 data/。
if getattr(sys, "frozen", False):
    HERE = Path(sys.executable).resolve().parent     # 根目录（exe 同目录，用户可写）
    CODE = HERE / "app"
    if not CODE.is_dir():
        CODE = HERE                                  # 兼容旧包（代码在根目录）
else:
    CODE = Path(__file__).resolve().parent
    HERE = CODE.parent if CODE.name.lower() == "app" else CODE
if str(CODE) not in sys.path:
    sys.path.insert(0, str(CODE))
BUNDLE = Path(getattr(sys, "_MEIPASS", HERE))
DATA = HERE / "data"                                 # mapping / AESKEY.txt / indexes
try:
    DATA.mkdir(parents=True, exist_ok=True)
except Exception:
    pass
UI = CODE / "ui"
if not UI.is_dir():
    UI = BUNDLE / "ui"
# 外置清单优先：用户/GitHub 下发的 catalog.json 放在 app/ 或 exe 旁边即可热更新工具列表
CATALOG = CODE / "catalog.json"
if not CATALOG.exists():
    CATALOG = HERE / "catalog.json"
if not CATALOG.exists():
    CATALOG = BUNDLE / "catalog.json"

TARGET_JSON = HERE / "target.json"          # 用户改的目标，写在 exe 旁边
SETTINGS_JSON = HERE / "settings.json"      # 用户改的路径（工具目录 / node），写在 exe 旁边
DOCS = CODE / "ui" / "docs"                 # ROUND 92: 更新日志放进 ui/docs，根目录更干净
if not DOCS.exists():
    DOCS = CODE / "docs"                    # 兼容老包/手动摆放
if not DOCS.exists():
    DOCS = HERE / "docs"
# ROUND 81: 进程启动那一刻的判断，之后不管写没写盘都不再变（用来决定要不要弹使用说明）
FIRST_RUN = not SETTINGS_JSON.exists()

# 文本汉化使用现有供应商配置和 DPAPI 密钥。
try:
    import ai as _ai
    _ai.init(HERE, lambda: _vars())
except Exception as _ai_err:  # 缺文件也不能让整个工具箱起不来
    _ai = None
    print("[ai] 接入层不可用:", _ai_err)

# ROUND 165: mapping 只是临时选择，关软件就清；工具/程序路径（uasset、fmodel、dumper_dll 等）保留
EPHEMERAL_KEYS = ("fmodel_mapping", "mapping")  # ROUND 735: uasset_mapping 持久化，重启后仍能带着 mapping 打开资产


def clear_ephemeral_settings() -> None:
    """启动时清掉临时选择类字段（mapping），工具/程序路径不动。"""
    try:
        cur = read_json(SETTINGS_JSON, {}) or {}
        hit = [k for k in EPHEMERAL_KEYS if str(cur.get(k) or "").strip()]
        if not hit:
            return
        for k in hit:
            cur[k] = ""
        write_json(SETTINGS_JSON, cur)
    except Exception:
        pass
def _uag_mappings_dir(exe: str) -> str:
    """ROUND 735: UAssetGUI 真正扫描的 Mappings 目录（便携模式 <exe>\\Data\\Mappings，否则 %LOCALAPPDATA%\\UAssetGUI\\Mappings）。"""
    exe_dir = os.path.dirname(os.path.abspath(exe))
    data_cfg = os.path.join(exe_dir, "Data", "config.json")
    try:
        if os.path.isfile(data_cfg):
            with open(data_cfg, "r", encoding="utf-8", errors="ignore") as fh:
                if "UAssetGUI" in fh.read():
                    return os.path.join(exe_dir, "Data", "Mappings")
    except Exception:
        pass
    base = os.environ.get("LOCALAPPDATA") or os.path.join(os.path.expanduser("~"), "AppData", "Local")
    return os.path.join(base, "UAssetGUI", "Mappings")


def _uag_install_mapping(exe: str, maps_path: str) -> str:
    """ROUND 735: 把 .usmap 放进 UAssetGUI 的 Mappings 目录并返回登记名（文件名去扩展名）；失败返回空串。"""
    try:
        import shutil as _sh
        base = os.path.basename(maps_path)
        stem, ext = os.path.splitext(base)
        if not stem:
            return ""
        target_dir = _uag_mappings_dir(exe)
        os.makedirs(target_dir, exist_ok=True)
        dst = os.path.join(target_dir, stem + (ext or ".usmap"))
        need = True
        try:
            if os.path.isfile(dst) and os.path.getsize(dst) == os.path.getsize(maps_path):
                need = False
        except Exception:
            pass
        if need:
            _sh.copy2(maps_path, dst)
        return stem
    except Exception:
        return ""


def _uag_set_preferred(exe: str, name: str) -> None:
    # ROUND 736: 把 UAssetGUI 配置里的 PreferredMappings 改成 name（便携 Data/config.json 或 LOCALAPPDATA/UAssetGUI/config.json）。
    try:
        maps_dir = _uag_mappings_dir(exe)
        cfg = os.path.join(os.path.dirname(maps_dir), "config.json")
        if not os.path.isfile(cfg) or not name:
            return
        cfgp = Path(cfg)
        data = read_json(cfgp, {}) or {}
        if not isinstance(data, dict) or data.get("PreferredMappings") == name:
            return
        data["PreferredMappings"] = name
        write_json(cfgp, data)
    except Exception:
        pass


_UAG_VERSIONS = ["Unknown", "4.0", "4.1", "4.2", "4.3", "4.4", "4.5", "4.6", "4.7", "4.8", "4.9",
                 "4.10", "4.11", "4.12", "4.13", "4.14", "4.15", "4.16", "4.17", "4.18", "4.19",
                 "4.20", "4.21", "4.22", "4.23", "4.24", "4.25", "4.26", "4.27",
                 "5.0EA", "5.0", "5.1", "5.2", "5.3", "5.4", "5.5", "5.6", "5.7", "5.8"]


def _uag_config_path(exe: str) -> str:
    """ROUND 768: UAssetGUI 的 config.json（与 Mappings 目录同级）。"""
    try:
        maps_dir = _uag_mappings_dir(exe)
        return os.path.join(os.path.dirname(maps_dir), "config.json")
    except Exception:
        return ""


def _uag_get_version(exe: str) -> str:
    """ROUND 768: 读 PreferredVersion（如 5.4 / Unknown）。"""
    try:
        cfg = _uag_config_path(exe)
        if not cfg:
            return ""
        data = read_json(Path(cfg), {}) or {}
        return str(data.get("PreferredVersion") or "").strip()
    except Exception:
        return ""


def _uag_set_version(exe: str, version: str) -> bool:
    """ROUND 768: 写 PreferredVersion；成功返回 True。"""
    try:
        version = str(version or "").strip()
        if not version:
            return False
        cfg = _uag_config_path(exe)
        if not cfg or not os.path.isfile(cfg):
            return False
        cfgp = Path(cfg)
        data = read_json(cfgp, {}) or {}
        data["PreferredVersion"] = version
        write_json(cfgp, data)
        return True
    except Exception:
        return False

AESKEY_NAME = "AESKEY.txt"

CREATE_NO_WINDOW = 0x08000000 if os.name == "nt" else 0
DETACHED_PROCESS = 0x00000008
CREATE_NEW_PROCESS_GROUP = 0x00000200
JOBS: dict[str, dict] = {}
_D7_HOSTS: dict[str, object] = {}
LOCK = threading.Lock()


# ---------------------------------------------------------------- 基础
def read_json(path: Path, default):
    try:
        return json.loads(path.read_text(encoding="utf-8-sig"))
    except Exception:
        return default


def write_json(path: Path, data) -> None:
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")


def catalog() -> dict:
    return read_json(CATALOG, {"modules": [], "vars": {}})


def tool_dir() -> Path:
    # 走 _vars() 才能展开 {app} 这类嵌套占位符
    # ROUND 319: settings 里没写 tool 时不能返回 Path('')（= cwd），
    # 否则内置 tools/Dumper-7 永远找不到，又回去用外置 DLL 了
    _tv = str(_vars().get("tool") or "").strip()
    if not _tv:
        try:
            _tv = str(Path(sys.executable).resolve().parent) if getattr(sys, "frozen", False) else str(Path(__file__).resolve().parent)
        except Exception:
            _tv = "."
    return Path(_tv)


def aeskey_path() -> Path:
    """AES KEY 抽屉的存储文件：设置里的 aeskey_dir，留空则用工具箱目录。"""
    try:
        d = str((read_json(SETTINGS_JSON, {}) or {}).get("aeskey_dir") or "").strip()
    except Exception:
        d = ""
    if d:
        try:
            p = Path(d)
            p.mkdir(parents=True, exist_ok=True)
            return p / AESKEY_NAME
        except Exception:
            pass
    return DATA / AESKEY_NAME


def python_exe():
    """内置/系统 python：settings → 本机 DSH 运行时 → PATH → python。"""
    st = read_json(SETTINGS_JSON, {})
    cand = []
    if st.get("py"):
        cand.append(st["py"])
    local = CODE / "tools" / "python" / "python.exe"
    cand.append(str(local))
    cand.append(os.path.expanduser(r"~\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\python\python.exe"))
    cand += [shutil.which("python"), shutil.which("python3")]
    for c in cand:
        if c and Path(c).exists():
            return c
    return "python"


def node_exe() -> str:
    cand = (read_json(SETTINGS_JSON, {}) or {}).get("node") or catalog().get("vars", {}).get("node", "")
    if cand:
        cand = cand.replace("{app}", str(CODE))
        if Path(cand).exists():
            return cand
    # 内置优先：tools\node\node.exe（将来把便携 node 塞进来就能全自带）
    found = shutil.which("node")
    if found:
        return found
    for p in (CODE / "tools" / "node" / "node.exe",
              Path(r"C:\Program Files\nodejs\node.exe"),
              Path(r"C:\Program Files (x86)\nodejs\node.exe"),
              Path(r"F:\模型\rea-runtime\node-v24.22.2-win-x64\node.exe")):
        if Path(p).exists():
            return str(p)
    return "node"


def game_name(path: str) -> str:
    """从 key 的落盘路径猜游戏名：优先取 Content/Binaries 的上一级，否则用所在目录名。"""
    if not path:
        return ""
    parts = [x for x in re.split(r"[\\/]+", path) if x]
    for i, seg in enumerate(parts[:-1]):
        if parts[i + 1].lower() in ("content", "binaries"):
            return seg
    for seg in reversed(parts[:-1]):
        if seg.lower() not in ("content", "paks", "win64", "binaries"):
            return seg
    return ""



# ---------------------------------------------------------------- 窗口控制（Win32）
_WIN_TITLE = "TI UETOOLS"
_drag = {}


def _hwnd():
    """本进程（pywebview 同进程）最大的可见顶层窗口句柄。"""
    import ctypes
    from ctypes import wintypes

    if sys.platform != "win32":
        return 0
    u = ctypes.windll.user32
    pid = os.getpid()
    best = {"h": 0, "area": 0}
    CB = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)

    class RECT(ctypes.Structure):
        _fields_ = [("l", ctypes.c_long), ("t", ctypes.c_long),
                    ("r", ctypes.c_long), ("b", ctypes.c_long)]

    def _cb(h, _lp):
        wpid = wintypes.DWORD()
        h = wintypes.HWND(h)
        u.GetWindowThreadProcessId(h, ctypes.byref(wpid))
        if wpid.value != pid or not u.IsWindowVisible(h):
            return True
        rc = RECT()
        u.GetWindowRect(h, ctypes.byref(rc))
        area = max(0, rc.r - rc.l) * max(0, rc.b - rc.t)
        if area > best["area"]:
            best["h"], best["area"] = h.value, area
        return True

    u.EnumWindows(CB(_cb), 0)
    return best["h"]


def _decode_console(b):
    """ROUND 40: PowerShell 管道输出可能是 OEM(936) 也可能是 UTF-8，逐种试。"""
    for enc in ("utf-8", "gbk", "mbcs"):
        try:
            return b.decode(enc)
        except Exception:
            continue
    return b.decode("utf-8", "ignore")


# ==== ROUND 153: FModel 启动前把游戏目录 / mapping / AES 写进它的设置 ====
def _fmodel_cfg_path():
    base = os.environ.get("APPDATA") or str(Path.home() / "AppData" / "Roaming")
    return Path(base) / "FModel" / "AppSettings.json"



def _fmodel_paks_dir(game: str) -> tuple:
    """ROUND 158: FModel 的 GameDirectory 必须指向含 .pak/.utoc 的目录。
    用户常填解包后的 Content 目录，这里自动上找到 Paks；找不到就把原值还回去并给提示。"""
    import glob

    def has_archives(d):
        if not d or not os.path.isdir(d):
            return False
        for pat in ("*.pak", "*.utoc", "*.ucas"):
            if glob.glob(os.path.join(d, pat)):
                return True
        return False

    g = (game or "").rstrip("\\/")
    if not g:
        return "", ""
    if has_archives(g):
        return g, ""
    cands = []
    for rel in ("Content/Paks", "Content/paks", "Paks", "paks"):
        cands.append(os.path.join(g, rel))
    parent = os.path.dirname(g)
    if parent:
        cands.append(os.path.join(parent, "Content", "Paks"))
        cands.append(os.path.join(parent, "Paks"))
        up2 = os.path.dirname(parent)
        if up2:
            cands.append(os.path.join(up2, "Content", "Paks"))
    for c in cands:
        if has_archives(c):
            return c, "已把游戏目录改到 %s（FModel 需要含 .pak 的目录）" % c
    return g, "该目录里没有 .pak/.utoc，FModel 会显示 0 Packages；请指到 …\\Content\\Paks"

# ROUND 377: FModel 的 PerDirectory[...].UeVersion 是 CUE4Parse 的 EGame 整数。
# UE5.x = 0x05000000 | (minor << 16)（实测 DeltaZone = 84082688 = 0x05030000 = UE5.3）
# ROUND 378: 与 FModel 的 GAME_UE* 枚举对齐（UE4.0-4.27 + UE5.0-5.7）
UE_VERSION_CHOICES = (
    [("5.%d" % m, 0x05000000 | (m << 16)) for m in range(7, -1, -1)]
    + [("4.%d" % m, 0x04000000 | (m << 16)) for m in range(27, -1, -1)]
)
UE_VERSION_MAP = dict(UE_VERSION_CHOICES)
UE_VERSION_LABEL = {v: ("UE " + k) for k, v in UE_VERSION_CHOICES}


def _ue_from_exe(exe: str) -> str:
    """从 Shipping.exe 的版本资源 / 字符串里推 UE 版本，拿不到小版本就返回 ""。"""
    # 1) 版本资源：Paralogue 是 "UE5-CL-0"（只有大版本），有些游戏会写 "5.3.2"。
    try:
        import subprocess
        out = subprocess.run(
            ["powershell", "-NoProfile", "-Command",
             "$v=(Get-Item -LiteralPath '%s').VersionInfo; $v.FileVersion; $v.ProductVersion" % exe.replace("'", "''")],
            capture_output=True, text=True, timeout=12, creationflags=CREATE_NO_WINDOW)
        blob = (out.stdout or "")
        m = re.search(r"(\d+)\.(\d+)\.", blob)
        if m:
            v = "%s.%s" % (m.group(1), m.group(2))
            if v in UE_VERSION_MAP:
                return v
    except Exception:
        pass
    # 2) 字符串：++UE5+Release-5.3 / ++UE4+Release-4.27
    try:
        with open(exe, "rb") as f:
            data = f.read(64 * 1024 * 1024)
        m = re.search(rb"\+\+UE(\d)\+Release-(\d+)\.(\d+)", data)
        if m:
            v = "%s.%s" % (m.group(2).decode(), m.group(3).decode())
            if v in UE_VERSION_MAP:
                return v
        m = re.search(rb"Engine Version:\s*(\d+)\.(\d+)", data)
        if m:
            v = "%s.%s" % (m.group(1).decode(), m.group(2).decode())
            if v in UE_VERSION_MAP:
                return v
    except Exception:
        pass
    return ""


def _detect_ue_from_dir(game: str) -> str:
    """ROUND 378: 在用户填的游戏/资产路径里找子文件夹的 *-Win64-Shipping.exe，读它推版本。

    顺序：直接子目录 -> 3 层内的 Binaries/Win64 / 任意子目录；再退到 *.uproject 的 EngineAssociation。
    """
    if not game or not os.path.isdir(game):
        return ""
    seen, cand = set(), []
    base_depth = game.rstrip("\\/").count(os.sep)
    for dp, dn, fn in os.walk(game):
        if dp.count(os.sep) - base_depth > 3:
            dn[:] = []
            continue
        for f in fn:
            low = f.lower()
            if low.endswith("-win64-shipping.exe") or (low.endswith(".exe") and "shipping" in low):
                p = os.path.join(dp, f)
                if p not in seen:
                    seen.add(p)
                    cand.append(p)
        if len(cand) >= 3:
            break
    for exe in cand:
        v = _ue_from_exe(exe)
        if v:
            return v
    # 退路：.uproject 的 EngineAssociation
    for dp, dn, fn in os.walk(game):
        if dp.count(os.sep) - base_depth > 2:
            dn[:] = []
            continue
        for f in fn:
            if f.lower().endswith(".uproject"):
                try:
                    j = json.loads(Path(os.path.join(dp, f)).read_text(encoding="utf-8-sig"))
                    ea = str(j.get("EngineAssociation") or "").strip()
                    m = re.search(r"(\d+)\.(\d+)", ea)
                    if m:
                        v = "%s.%s" % (m.group(1), m.group(2))
                        if v in UE_VERSION_MAP:
                            return v
                except Exception:
                    pass
    return ""


def fmodel_detect(game: str, timeout: float = 45.0) -> dict:
    """ROUND 377e: 从 FModel 已记录的配置里读回 UE 版本。

    实测结论（本机 FModel 5c0387f）：它**不会**把自己识别到的版本写回
    AppSettings.json（无论启动多久、也无论是不是用 WM_CLOSE 干净退出），
    所以不再去启动它猜，直接读用户/工具箱写进去的值。
    """
    p = _fmodel_cfg_path()
    if not p.exists():
        return {"ok": False, "error": "找不到 FModel 配置：%s" % p}
    try:
        cfg = json.loads(Path(p).read_text(encoding="utf-8-sig"))
    except Exception as e:
        return {"ok": False, "error": "FModel 配置读取失败：%s" % e}
    if not game:
        # ROUND 378b: 没填目录时，若只有一条已记录版本，直接用它
        cands = [(k, int((v or {}).get("UeVersion") or 0)) for k, v in (cfg.get("PerDirectory") or {}).items()]
        cands = [(k, v) for k, v in cands if v]
        if len(cands) == 1:
            v = cands[0][1]
            return {"ok": True, "ue": UE_VERSION_LABEL.get(v, "").replace("UE ", ""),
                    "value": v, "source": "fmodel", "error": ""}
        return {"ok": False, "error": "先在上面选或填一个游戏/资产路径，再点「读取 FModel」"}
    g, _note = _fmodel_paks_dir(game)
    ent = (cfg.get("PerDirectory") or {}).get(g) or {}
    try:
        val = int(ent.get("UeVersion") or 0)
    except Exception:
        val = 0
    if not val and not game:
        # ROUND 378b: 没填目录时，若只有一条已记录的版本，直接用它
        cands = [(k, int((v or {}).get("UeVersion") or 0)) for k, v in (cfg.get("PerDirectory") or {}).items()]
        cands = [(k, v) for k, v in cands if v]
        if len(cands) == 1:
            val = cands[0][1]
            lab = UE_VERSION_LABEL.get(val, "")
            return {"ok": True, "ue": lab.replace("UE ", ""), "value": val,
                    "source": "fmodel", "error": ""}
    if not val:
        # ROUND 378: 配置里没有 -> 就地扫用户填的路径里的 shipping.exe
        local = _detect_ue_from_dir(game)
        if local:
            val = int(UE_VERSION_MAP.get(local, 0))
            try:
                ent2 = (cfg.get("PerDirectory") or {}).setdefault(g, {})
                ent2["UeVersion"] = val
                Path(p).write_text(json.dumps(cfg, ensure_ascii=False, indent=2), encoding="utf-8")
            except Exception:
                pass
            return {"ok": True, "ue": local, "value": val, "source": "local",
                    "error": ""}
        return {"ok": False, "error": "没找到可用的 Shipping.exe，请在下拉里手动选一次"}
    label = ""
    for k, vv in UE_VERSION_MAP.items():
        if vv == val:
            label = k
            break
    return {"ok": bool(label), "ue": label, "value": val,
            "error": "" if label else "读到未知枚举 0x%08X" % val}


def fmodel_prep(game: str, mapping: str, aes: str, out: str = "", ue: str = "") -> dict:
    p = _fmodel_cfg_path()
    if not p.exists():
        return {"ok": False, "error": "找不到 FModel 配置：%s" % p}
    bak = p.with_suffix(".json.ti-bak")
    if not bak.exists():
        shutil.copy2(p, bak)
    try:
        cfg = json.loads(Path(p).read_text(encoding="utf-8-sig"))
    except Exception as e:
        return {"ok": False, "error": "FModel 配置读取失败：%s" % e}
    changed = []
    # ROUND 159: FModel 运行时会在退出时把内存里的设置写回，覆盖我们刚写的内容 ⇒ 先关掉它
    closed = False
    try:
        out_task = subprocess.run(["tasklist", "/FI", "IMAGENAME eq FModel.exe", "/NH"],
                                  capture_output=True, timeout=10,
                                  creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        if b"FModel.exe" in (out_task.stdout or b""):
            subprocess.run(["taskkill", "/IM", "FModel.exe", "/F"], capture_output=True, timeout=15,
                           creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
            time.sleep(1.0)
            closed = True
    except Exception:
        pass
    game = (game or "").strip().strip('"')
    mapping = (mapping or "").strip().strip('"')
    aes = (aes or "").strip().strip('"').lower()
    if aes.startswith("0x"):
        aes = aes[2:]
    if aes and not re.fullmatch(r"(?:[0-9a-f]{32}|[0-9a-f]{64})", aes):
        return {"ok": False, "error": "AES 必须是 32 或 64 位 hex（可带 0x 前缀）"}
    if aes:
        aes_write = "0x" + aes          # ROUND 156: FModel 的 AesKeys 要 0x 前缀
    else:
        aes_write = ""
    out = (out or "").strip().strip('"')
    if out:
        # ROUND 156: FModel 有 6 个输出目录（General 的 OutputDirectory 之外，还有
        # 模型/贴图/音频/代码/属性各自一格），全部一起写，避免「只改了一个」
        for _k in ("OutputDirectory", "RawDataDirectory", "PropertiesDirectory",
                   "TextureDirectory", "AudioDirectory", "CodeDirectory", "ModelDirectory"):
            cfg[_k] = out
        cfg["RawDataDirectory"] = out
        changed.append("OutputDirectory")
    note = ""
    ue_label = (ue or "").strip()
    ue_src = ""
    if ue_label in ("", "auto", "\u81ea\u52a8", "\u81ea\u52a8\u8bc6\u522b"):
        ue_label = _detect_ue_from_dir(game) if game else ""
        ue_src = "\u81ea\u52a8\u8bc6\u522b" if ue_label else ""
    ue_val = UE_VERSION_MAP.get(ue_label)
    if ue_val is None:
        ue_val = 0
        ue_label = ""
    if game:
        game, note = _fmodel_paks_dir(game)
        cfg["GameDirectory"] = game
        per = cfg.get("PerDirectory")
        if not isinstance(per, dict):
            per = {}
            cfg["PerDirectory"] = per
        ent = per.get(game)
        if not isinstance(ent, dict):
            ent = {"GameName": os.path.basename(game.rstrip("\\/")) or game,
                   "GameDirectory": game, "IsManual": True, "UeVersion": ue_val,
                   "TexturePlatform": 0,
                   "Versioning": {"CustomVersions": None, "Options": None, "MapStructTypes": None},
                   "Endpoints": [{"Url": None, "Path": None, "Overwrite": False, "FilePath": None, "IsValid": False} for _ in range(2)],
                   "AesKeys": {"mainKey": "", "dynamicKeys": []},
                   "Directories": []}
            per[game] = ent
        ent["GameDirectory"] = game
        _parts = [x for x in game.replace("/", "\\").rstrip("\\").split("\\") if x]
        _gn = _parts[-1] if _parts else game
        _k = len(_parts) - 1
        while _k > 0 and _gn.lower() in ("paks", "content", "binaries", "win64", "x64", "win32"):
            _k -= 1
            _gn = _parts[_k]
        if ent.get("GameName") in (None, "", "Paks", "Content", "Binaries", "Win64", "Win32", "x64"):
            ent["GameName"] = _gn
        if ue_val and ent.get("UeVersion") != ue_val:
            ent["UeVersion"] = ue_val
            changed.append("UeVersion")
        elif ue_label and ent.get("UeVersion") != ue_val:
            ent["UeVersion"] = ue_val

        changed.append("GameDirectory")
        if mapping and os.path.isfile(mapping):
            eps = ent.get("Endpoints")
            if not isinstance(eps, list) or not eps:
                eps = [{}, {}]
            # ROUND 158: FModel 4.4 的 GameSelector→Mappings 有两条 endpoint，
            # 0 号是「按游戏映射」，1 号是「Local Mapping File（拖拽）」。两条都写，
            # 免得 UI 上那个开关还显示 Disabled 而实际没生效。
            _ep = {"Url": mapping, "Path": mapping, "Overwrite": True,
                   "FilePath": mapping, "IsValid": True}
            eps[0] = dict(_ep)
            if len(eps) < 2:
                eps.append({})
            eps[1] = dict(_ep)
            ent["Endpoints"] = eps
            changed.append("Mappings(2)")
        # ROUND 801b (2026-12-19): 新建或没填 AES 的条目以前不给 AesKeys，FModel 反序列化成 null →
        #   AesManagerViewModel.InitAes 空引用 (NullReferenceException) → GAME ARCHIVES 永远空 → 红色报错。
        #   因此无论有没有 AES，每条 PerDirectory 条目都保证是一个合法的 {"mainKey":"","dynamicKeys":[]}。
        ak = ent.get("AesKeys")
        if not isinstance(ak, dict):
            ak = {"mainKey": "", "dynamicKeys": []}
        if not isinstance(ak.get("mainKey"), str):
            ak["mainKey"] = ""
        if not isinstance(ak.get("dynamicKeys"), list):
            ak["dynamicKeys"] = []
        if aes:
            ak["mainKey"] = aes_write
            ent["LastAesReload"] = time.strftime("%Y-%m-%dT00:00:00+08:00")
            changed.append("AesKey")
        ent["AesKeys"] = ak
    try:
        Path(p).write_text(json.dumps(cfg, ensure_ascii=False, indent=2), encoding="utf-8")
    except Exception as e:
        return {"ok": False, "error": "FModel 配置写入失败：%s" % e}
    return {"ok": True, "path": str(p), "changed": changed, "backup": str(bak),
            "game": game, "note": note, "closed": closed,
            "ue": ue_label, "ueValue": ue_val, "ueSource": ue_src}


def pick_dir(timeout: int = 300):
    """ROUND 148: 选择文件夹改用 IFileOpenDialog(FOS_PICKFOLDERS)，与「选择文件」同一套系统对话框。"""
    import subprocess
    ps1 = CODE / "tools" / "PickDir" / "pickdir.ps1"
    if not ps1.exists():
        ps1 = CODE / "tools" / "pickdir.ps1"
    if not ps1.exists():
        return ""
    flags = 0x08000000 if sys.platform == "win32" else 0
    try:
        r = subprocess.run(
            ["powershell", "-NoProfile", "-STA", "-ExecutionPolicy", "Bypass",
             "-File", str(ps1), "-Title", "选择文件夹"],
            capture_output=True, timeout=timeout, creationflags=flags,
        )
        return _decode_console(r.stdout).strip()
    except Exception:
        return ""


def pick_save(filter_desc: str = "所有文件 (*.*)|*.*", default_name: str = "") -> str:
    """ROUND 129: 弹系统「另存为」对话框（输出路径用），返回路径（取消则空串）。"""
    import subprocess
    name_ps = ("$d.FileName = '%s'; " % default_name.replace("'", "''")) if default_name else ""
    ps = (
        "[Console]::OutputEncoding=[Text.Encoding]::UTF8; Add-Type -AssemblyName System.Windows.Forms | Out-Null; "
        "$d = New-Object System.Windows.Forms.SaveFileDialog; "
        "$d.Filter = '%s'; "
        "$d.OverwritePrompt = $true; "
        "%s"
        "if ($d.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { "
        "[Console]::Out.Write($d.FileName) }" % (filter_desc.replace("'", "''"), name_ps)
    )
    flags = 0x08000000 if sys.platform == "win32" else 0
    try:
        r = subprocess.run(
            ["powershell", "-NoProfile", "-STA", "-Command", ps],
            capture_output=True, timeout=300, creationflags=flags,
        )
        return _decode_console(r.stdout).strip()
    except Exception:
        return ""


def pick_file(filter_desc: str = "可执行文件 (*.exe)|*.exe|所有文件 (*.*)|*.*") -> str:
    """弹系统「选择文件」对话框，返回路径（取消则空串）。"""
    ps = (
        "[Console]::OutputEncoding=[Text.Encoding]::UTF8; Add-Type -AssemblyName System.Windows.Forms | Out-Null; "
        "$d = New-Object System.Windows.Forms.OpenFileDialog; "
        "$d.Filter = '%s'; "
        "$d.CheckFileExists = $true; "
        "if ($d.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { "
        "[Console]::Out.Write($d.FileName) }" % filter_desc.replace("'", "''")
    )
    flags = 0x08000000 if sys.platform == "win32" else 0
    try:
        r = subprocess.run(
            ["powershell", "-NoProfile", "-STA", "-Command", ps],
            capture_output=True, timeout=300, creationflags=flags,
        )
        return _decode_console(r.stdout).strip()
    except Exception:
        return ""


TOOL_KEYS = ("uasset", "fmodel", "dumper", "uasset_mapping", "dumper_dll", "dump_out")


# ==== ROUND 20B: UPDATE HELPERS ====
def _new_version_paths():
    """返回 (当前 exe, 待替换的新 exe) 路径。"""
    return (str(HERE / "\u0054\u0049\u5de5\u5177\u7bb1.exe"),
            str(HERE / "\u0054\u0049\u5de5\u5177\u7bb1.new.exe"))


def _extract_exe_from_zip(zip_path: str, out_path: str) -> str:
    """从 zip 里挑最像主程序的 exe 解到 out_path。"""
    import zipfile
    with zipfile.ZipFile(zip_path) as zf:
        cand = [n for n in zf.namelist() if n.lower().endswith(".exe") and not n.startswith("__MACOSX")]
        if not cand:
            raise ValueError("压缩包里没有 .exe")
        cand.sort(key=lambda n: (0 if "\u5de5\u5177\u7bb1" in n else 1, -zf.getinfo(n).file_size))
        with zf.open(cand[0]) as src, open(out_path, "wb") as dst:
            shutil.copyfileobj(src, dst, 1024 * 256)
    return out_path


def _stage_new_exe(src_file: str) -> dict:
    """校验 PE 头并落盘成 <exe>.new.exe；返回 {ok, staged, size, error}。"""
    size = os.path.getsize(src_file) if os.path.exists(src_file) else 0
    if size < 2 * 1024 * 1024:
        return {"ok": False, "error": "下载到的文件不像主程序（%d 字节）" % size}
    with open(src_file, "rb") as f:
        if f.read(2) != b"MZ":
            return {"ok": False, "error": "下载到的文件不是 Windows 可执行文件"}
    _cur, staged = _new_version_paths()
    try:
        shutil.copyfile(src_file, staged)
    except Exception as e:
        return {"ok": False, "error": "写入新版本失败：" + str(e)}
    return {"ok": True, "staged": staged, "size": size}


def _http_get(url: str, headers: dict | None = None, timeout: int = 30):
    """带代理与重试的 GET；返回 response 对象。"""
    hdrs = dict(headers or {})
    proxies = urllib.request.getproxies()
    st = read_json(SETTINGS_JSON, {}) or {}
    pset = str(st.get("proxy") or "").strip()
    if pset:
        proxies = {"http": pset, "https": pset}
    opener = urllib.request.build_opener(urllib.request.ProxyHandler(proxies))
    last = None
    for _ in range(3):
        try:
            return opener.open(urllib.request.Request(url, headers=hdrs), timeout=timeout)
        except Exception as e:
            last = e
            time.sleep(0.8)
    raise last if last else RuntimeError("请求失败")


# GitHub release updates. Keep the transport used by other TI UETOOLS requests.
import ti_update as _ti_release


def _update_repo():
    return str((read_json(SETTINGS_JSON, {}) or {}).get("github_repo") or
               _vars().get("github_repo") or _ti_release.DEFAULT_REPO)


def _update_version():
    return str((catalog().get("app") or {}).get("version") or "0.0.0")


_updater = _ti_release.Updater(HERE, _http_get, _update_version, _update_repo)


def _pending_install():
    return _ti_release.read_json(_updater.pending)


def _run_installer(path):
    # Compatibility with desktop launchers that check pending files themselves.
    if path != str(_updater.stage / "TI-Setup.exe"):
        return False
    return _updater.request("apply-update", {}).get("ok", False)


def _clear_cache_for_update():
    # Older desktop launchers call this after spawning Setup. Setup owns cleanup.
    return None


def _path_state(path: str) -> dict:
    pth = (path or "").strip().strip('"')
    if not pth:
        return {"path": "", "exists": False, "size": 0}
    pp = Path(pth)
    ok = pp.is_file()
    return {"path": pth, "exists": ok, "size": (pp.stat().st_size if ok else 0)}


def tool_state() -> dict:
    v = _vars()
    out = {}
    for k in ("uasset", "fmodel", "dumper", "uasset_mapping", "dumper_dll"):
        out[k] = _path_state(str(v.get(k) or ""))
    out["dump_out"] = {"path": str(v.get("dump_out") or ""), "exists": bool(str(v.get("dump_out") or ""))}
    return out


def _proc_list() -> list:
    """ROUND 143: 冻结 exe 里 tasklist 取不到输出，改用 EnumProcesses + QueryFullProcessImageNameW。"""
    rows = []
    try:
        from ctypes import wintypes
        k32 = ctypes.windll.kernel32
        psapi = ctypes.WinDLL("psapi.dll")
        psapi.EnumProcesses.argtypes = [ctypes.POINTER(wintypes.DWORD), wintypes.DWORD,
                                        ctypes.POINTER(wintypes.DWORD)]
        k32.OpenProcess.restype = wintypes.HANDLE
        k32.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
        k32.QueryFullProcessImageNameW.argtypes = [wintypes.HANDLE, wintypes.DWORD,
                                                   wintypes.LPWSTR, ctypes.POINTER(wintypes.DWORD)]
        k32.CloseHandle.argtypes = [wintypes.HANDLE]
        buf = (wintypes.DWORD * 4096)()
        need = wintypes.DWORD(0)
        if psapi.EnumProcesses(buf, ctypes.sizeof(buf), ctypes.byref(need)):
            n = int(need.value) // ctypes.sizeof(wintypes.DWORD)
            for i in range(n):
                pid = int(buf[i])
                if pid <= 0:
                    continue
                h = k32.OpenProcess(0x1000, False, pid)
                if not h:
                    continue
                try:
                    name = ctypes.create_unicode_buffer(1024)
                    size = wintypes.DWORD(1024)
                    if k32.QueryFullProcessImageNameW(h, 0, name, ctypes.byref(size)):
                        base = name.value.rsplit("\\", 1)[-1]
                        if base:
                            row = {"pid": pid, "name": base}
                            if "\\binaries\\win" in name.value.lower():
                                from tools.LocCheck.textmap_mem import is_game
                                row["game"] = is_game(name.value)
                            rows.append(row)
                finally:
                    k32.CloseHandle(h)
    except Exception:
        rows = []
    if rows:
        rows.sort(key=lambda x: x["name"].lower())
        return rows
    flags = 0x08000000 if sys.platform == "win32" else 0
    try:
        r = subprocess.run(["tasklist", "/fo", "csv", "/nh"], capture_output=True,
                           timeout=30, creationflags=flags)
        txt = r.stdout.decode("gbk", "ignore")
    except Exception:
        return []
    for line in txt.splitlines():
        parts = [x.strip('"') for x in line.split('","')]
        if len(parts) < 2:
            continue
        name, pid = parts[0].strip('"'), parts[1].strip('"')
        if not pid.isdigit():
            continue
        rows.append({"pid": int(pid), "name": name})
    rows.sort(key=lambda x: x["name"].lower())
    return rows



def _proc_image_name(pid: int) -> str:
    """取进程可执行文件名（不含路径）；用 psapi 避开 tasklist 的编码坑。"""
    try:
        from ctypes import wintypes
        k32 = ctypes.windll.kernel32
        k32.OpenProcess.restype = wintypes.HANDLE
        k32.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
        h = k32.OpenProcess(0x1000, False, int(pid))
        if not h:
            return ""
        try:
            buf = ctypes.create_unicode_buffer(1024)
            size = wintypes.DWORD(1024)
            if not k32.QueryFullProcessImageNameW(h, 0, buf, ctypes.byref(size)):
                return ""
            return os.path.basename(buf.value)
        finally:
            k32.CloseHandle(h)
    except Exception:
        return ""


def inject_dll(pid: int, dll: str) -> dict:
    """把 dll 注入到指定进程（LoadLibraryW 远程线程），返回结果。"""
    if _ct is None:
        return {"ok": False, "error": "ctypes 不可用"}
    src = Path(dll).resolve()
    if not src.is_file():
        return {"ok": False, "error": "找不到 dll：" + str(src)}
    # 复刻 launcher：先把 dll 拷成 %TEMP%\D7xxxx.dll 再注入
    try:
        import uuid
        tmpdll = Path(tempfile.gettempdir()) / ("D7" + uuid.uuid4().hex[:6] + ".dll")
        shutil.copyfile(str(src), str(tmpdll))
        dllp = str(tmpdll)
    except Exception:
        dllp = str(src)
    k32 = _ct.WinDLL("kernel32", use_last_error=True)
    k32.OpenProcess.restype = _ct.c_void_p
    k32.OpenProcess.argtypes = [_ct.c_ulong, _ct.c_int, _ct.c_ulong]
    k32.VirtualAllocEx.restype = _ct.c_void_p
    k32.VirtualAllocEx.argtypes = [_ct.c_void_p, _ct.c_void_p, _ct.c_size_t, _ct.c_ulong, _ct.c_ulong]
    k32.WriteProcessMemory.restype = _ct.c_int
    k32.WriteProcessMemory.argtypes = [_ct.c_void_p, _ct.c_void_p, _ct.c_void_p, _ct.c_size_t, _ct.POINTER(_ct.c_size_t)]
    # 关键：GetModuleHandleW 若不声明 restype，返回值会被截成 32 位，
    # 后面 GetProcAddress 拿到的 LoadLibraryW 地址就是错的，远程线程执行垃圾地址，
    # 表现成「注入返回成功、游戏里却什么都没发生」。
    k32.GetModuleHandleW.restype = _ct.c_void_p
    k32.GetModuleHandleW.argtypes = [_ct.c_wchar_p]
    k32.GetProcAddress.restype = _ct.c_void_p
    k32.GetProcAddress.argtypes = [_ct.c_void_p, _ct.c_char_p]
    k32.CreateRemoteThread.restype = _ct.c_void_p
    k32.CreateRemoteThread.argtypes = [_ct.c_void_p, _ct.c_void_p, _ct.c_size_t, _ct.c_void_p, _ct.c_void_p, _ct.c_ulong, _ct.c_void_p]
    k32.CloseHandle.argtypes = [_ct.c_void_p]
    # launcher 用的掩码：CREATE_THREAD|QUERY_INFORMATION|VM_OPERATION|VM_WRITE|VM_READ
    PROCESS_ALL = 0x043A
    MEM_COMMIT_RESERVE = 0x3000
    PAGE_RWX = 0x40
    h = k32.OpenProcess(PROCESS_ALL, False, int(pid))
    if not h:
        return {"ok": False, "error": "OpenProcess 失败（权限不足？请用管理员运行）err=%d" % _ct.get_last_error()}
    try:
        buf = dllp.encode("utf-16-le") + b"\x00\x00"
        size = len(buf)
        addr = k32.VirtualAllocEx(h, None, size, MEM_COMMIT_RESERVE, PAGE_RWX)
        if not addr:
            return {"ok": False, "error": "VirtualAllocEx 失败 err=%d" % _ct.get_last_error()}
        wrote = _ct.c_size_t(0)
        if not k32.WriteProcessMemory(h, addr, buf, size, _ct.byref(wrote)):
            return {"ok": False, "error": "WriteProcessMemory 失败 err=%d" % _ct.get_last_error()}
        hmod = k32.GetModuleHandleW("kernel32.dll")
        fn = k32.GetProcAddress(_ct.c_void_p(hmod), b"LoadLibraryW")
        if not hmod or not fn:
            return {"ok": False, "error": "定位 LoadLibraryW 失败 err=%d" % _ct.get_last_error()}
        th = k32.CreateRemoteThread(h, None, 0, fn, addr, 0, None)
        if not th:
            return {"ok": False, "error": "CreateRemoteThread 失败 err=%d" % _ct.get_last_error()}
        k32.WaitForSingleObject.argtypes = [_ct.c_void_p, _ct.c_ulong]
        k32.WaitForSingleObject(th, 8000)
        code = _ct.c_ulong(0)
        k32.GetExitCodeThread.argtypes = [_ct.c_void_p, _ct.POINTER(_ct.c_ulong)]
        k32.GetExitCodeThread(th, _ct.byref(code))
        k32.CloseHandle(th)
        return {"ok": True, "pid": int(pid), "dll": dllp, "ret": int(code.value)}
    finally:
        k32.CloseHandle(h)



try:
    import ctypes as _ct
except Exception:
    _ct = None

_WINRS: dict = {}



def _clear_cache_dir():
    """ROUND 115: 清掉 cache 目录里的临时文件（拖入的 locres/usmap 等），目录本身保留。"""
    import shutil
    n = 0
    base = HERE / "cache"
    if not base.exists():
        return 0
    for child in list(base.iterdir()):
        try:
            if child.is_dir():
                shutil.rmtree(child, ignore_errors=True)
            else:
                child.unlink()
            n += 1
        except Exception:
            pass
    return n


_NATIVE_HIT = {"": 2, "w": 10, "e": 11, "n": 12, "nw": 13, "ne": 14, "s": 15, "sw": 16, "se": 17}
_window_dispatch = None  # desktop.py 提供 UI 线程调度；普通浏览器不接管系统窗口。
_window_lock = threading.Lock()


def _left_down(u):
    u.GetAsyncKeyState.argtypes = [ctypes.c_int]
    u.GetAsyncKeyState.restype = ctypes.c_short
    return bool(u.GetAsyncKeyState(1) & 0x8000)


def _resize_bounds(left, top, right, bottom, edge, dx, dy):
    if "e" in edge:
        right = max(left + 1120, right + dx)
    if "s" in edge:
        bottom = max(top + 720, bottom + dy)
    if "w" in edge:
        left = min(right - 1120, left + dx)
    if "n" in edge:
        top = min(bottom - 720, top + dy)
    return left, top, right, bottom


def _align_pointer(u, hwnd, edge, anchor, pt):
    """补回按下到 UI 线程接管之间的第一段位移，按客户区比例换算以兼容不同 DPI。"""
    from ctypes import wintypes
    if not isinstance(anchor, list) or len(anchor) != 2 or not all(
            isinstance(n, (int, float)) and 0 <= n <= 1 for n in anchor):
        return
    client, rect = wintypes.RECT(), wintypes.RECT()
    if not u.GetClientRect(hwnd, ctypes.byref(client)) or not u.GetWindowRect(hwnd, ctypes.byref(rect)):
        return
    origin = wintypes.POINT(round(client.right * anchor[0]), round(client.bottom * anchor[1]))
    if not u.ClientToScreen(hwnd, ctypes.byref(origin)):
        return
    dx, dy = pt.x - origin.x, pt.y - origin.y
    if max(abs(dx), abs(dy)) <= 1 or not _left_down(u):
        return
    flags = 0x0004 | 0x0010  # SWP_NOZORDER | SWP_NOACTIVATE
    if edge:
        l, t, r, b = _resize_bounds(rect.left, rect.top, rect.right, rect.bottom, edge, dx, dy)
        u.SetWindowPos(hwnd, None, l, t, r-l, b-t, flags)
    else:
        u.SetWindowPos(hwnd, None, rect.left+dx, rect.top+dy, 0, 0, flags | 0x0001)


def _move_native(u, hwnd, edge, anchor=None):
    """在窗口所属线程释放捕获。一次请求只在系统移动/缩放循环结束时返回。"""
    from ctypes import wintypes
    hit = _NATIVE_HIT.get(edge)
    if hit is None or not _window_dispatch:
        return False
    if not _left_down(u):
        return True  # 请求姗姗来迟，已经松手，不能启动兜底拖动。
    u.ReleaseCapture.argtypes = []
    u.ReleaseCapture.restype = wintypes.BOOL
    u.GetCursorPos.argtypes = [ctypes.POINTER(wintypes.POINT)]
    u.GetCursorPos.restype = wintypes.BOOL
    u.SendMessageW.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
    u.SendMessageW.restype = ctypes.c_ssize_t
    done = threading.Event()
    started = threading.Event()
    deadline = time.monotonic() + 1.0

    def move():
        try:
            if time.monotonic() > deadline or not _left_down(u):
                return
            pt = wintypes.POINT()
            if not u.GetCursorPos(ctypes.byref(pt)):
                return
            started.set()
            u.ReleaseCapture()
            _align_pointer(u, hwnd, edge, anchor, pt)
            if _left_down(u):
                coords = (pt.x & 0xffff) | ((pt.y & 0xffff) << 16)
                u.SendMessageW(hwnd, 0x00A1, hit, coords)  # WM_NCLBUTTONDOWN
        finally:
            done.set()

    if not _window_dispatch(move):
        return False
    if not done.wait(1.1) and started.is_set():
        done.wait()
    return True


def win_action(action: str, edge="", gesture="", anchor=None):
    if action.startswith(("drag_", "resize_")) and action != "drag_native":
        with _window_lock:
            return _win_action(action, edge, gesture)
    return _win_action(action, edge, gesture, anchor)


def _win_action(action, edge, gesture, anchor=None):
    """最小化 / 最大化 / 关闭 / 拖动 —— 由页面按钮通过本地 HTTP 调用。"""
    import ctypes
    from ctypes import wintypes

    if sys.platform != "win32":
        return False
    u = ctypes.windll.user32
    if action in ("drag_end", "resize_end"):
        st = _drag if action == "drag_end" else _WINRS.setdefault("job", {})
        if not gesture or st.get("gesture") == gesture:
            st.clear()
        return True
    if action in ("drag_begin", "drag_tick", "resize_begin", "resize_tick"):
        st = _drag if action.startswith("drag_") else _WINRS.setdefault("job", {})
        if action.endswith("_tick") and (not st or st.get("gesture", "") != gesture):
            return False
        if not _left_down(u):
            st.clear()
            return False
    h = _hwnd()
    if not h:
        return False

    if action == "drag_native":
        return _move_native(u, wintypes.HWND(h), edge, anchor)

    def _anim_to(hwnd, r0, r1, dur=0.24, frames=20):
        """ROUND 128: 最大化/还原用 SetWindowPos 逐帧补间，看起来是「滑」过去的，不再是硬跳。"""
        import threading as _th, time as _t

        def _run():
            for i in range(1, frames + 1):
                k = i / float(frames)
                e = 1 - (1 - k) ** 3            # easeOutCubic
                x = int(round(r0[0] + (r1[0] - r0[0]) * e))
                y = int(round(r0[1] + (r1[1] - r0[1]) * e))
                w = max(320, int(round(r0[2] + (r1[2] - r0[2]) * e)))
                hh = max(240, int(round(r0[3] + (r1[3] - r0[3]) * e)))
                try:
                    ctypes.windll.user32.SetWindowPos(hwnd, None, x, y, w, hh, 0x0004 | 0x0010)
                except Exception:
                    return
                _t.sleep(dur / frames)

        _th.Thread(target=_run, daemon=True).start()

    if action == "minimize":
        class RMIN(ctypes.Structure):
            _fields_ = [("l", ctypes.c_long), ("t", ctypes.c_long),
                        ("r", ctypes.c_long), ("b", ctypes.c_long)]
        rmin = RMIN()
        u.GetWindowRect(wintypes.HWND(h), ctypes.byref(rmin))
        _WINRS["pre_min"] = [rmin.l, rmin.t, rmin.r - rmin.l, rmin.b - rmin.t]
        u.ShowWindow(wintypes.HWND(h), 6)          # SW_MINIMIZE
        return True
    if action == "maximize":
        u.ShowWindow(wintypes.HWND(h), 3)          # SW_MAXIMIZE
        return True
    if action == "restore":
        u.ShowWindow(wintypes.HWND(h), 9)          # SW_RESTORE
        r = _WINRS.get("pre_min")
        if r:
            # WinForms 的 RestoreBounds 与我们 SetWindowPos 过的尺寸不一致，会逐次缩水，这里钉回去
            u.SetWindowPos(wintypes.HWND(h), None, r[0], r[1], r[2], r[3], 0x0004 | 0x0010)
        return True
    if action == "toggle_max":
        # 无边框窗口用 SW_MAXIMIZE 会多出约 6px 边框溢出，这里自己贴工作区
        class MRECT(ctypes.Structure):
            _fields_ = [("l", ctypes.c_long), ("t", ctypes.c_long),
                        ("r", ctypes.c_long), ("b", ctypes.c_long)]

        class MONITORINFO(ctypes.Structure):
            _fields_ = [("cbSize", ctypes.c_ulong), ("rcMonitor", MRECT),
                        ("rcWork", MRECT), ("dwFlags", ctypes.c_ulong)]

        hwnd = wintypes.HWND(h)
        st = _WINRS
        rc = MRECT()
        u.GetWindowRect(hwnd, ctypes.byref(rc))
        cur = [rc.l, rc.t, rc.r - rc.l, rc.b - rc.t]
        if st.get("maxed"):
            r = st.get("restore_rect") or cur
            _anim_to(hwnd, cur, r)
            st["maxed"] = False
            return True
        st["restore_rect"] = cur
        hmon = u.MonitorFromWindow(hwnd, 2)   # MONITOR_DEFAULTTONEAREST
        mi = MONITORINFO(); mi.cbSize = ctypes.sizeof(MONITORINFO)
        work = rc
        if hmon and u.GetMonitorInfoW(wintypes.HANDLE(hmon), ctypes.byref(mi)):
            work = mi.rcWork
        _anim_to(hwnd, cur, [work.l, work.t, work.r - work.l, work.b - work.t])
        st["maxed"] = True
        return True
    if action in ("resize_begin", "resize_tick"):
        class PT(ctypes.Structure):
            _fields_ = [("x", ctypes.c_long), ("y", ctypes.c_long)]

        class RC(ctypes.Structure):
            _fields_ = [("l", ctypes.c_long), ("t", ctypes.c_long),
                        ("r", ctypes.c_long), ("b", ctypes.c_long)]

        st = _WINRS.setdefault("job", {})
        hwnd = wintypes.HWND(h)
        if action == "resize_begin":
            pt = PT(); u.GetCursorPos(ctypes.byref(pt))
            rc = RC(); u.GetWindowRect(hwnd, ctypes.byref(rc))
            st.clear()
            st.update(edge=edge or "e", gesture=gesture, cx=pt.x, cy=pt.y,
                      l=rc.l, t=rc.t, r=rc.r, b=rc.b)
            return True
        if not st:
            return False
        pt = PT(); u.GetCursorPos(ctypes.byref(pt))
        dx, dy = pt.x - st["cx"], pt.y - st["cy"]
        e = st["edge"]
        left, top, right, bottom = _resize_bounds(st["l"], st["t"], st["r"], st["b"], e, dx, dy)
        u.SetWindowPos(hwnd, None, left, top, right - left, bottom - top, 0x0004 | 0x0010)
        _WINRS["last"] = {"edge": e, "dx": dx, "dy": dy,
                          "rect": [left, top, right - left, bottom - top]}
        return True

    if action == "close":
        u.PostMessageW(wintypes.HWND(h), 0x0010, 0, 0)   # WM_CLOSE
        return True
    if action == "drag_begin":
        class POINT(ctypes.Structure):
            _fields_ = [("x", ctypes.c_long), ("y", ctypes.c_long)]

        class RECT(ctypes.Structure):
            _fields_ = [("l", ctypes.c_long), ("t", ctypes.c_long),
                        ("r", ctypes.c_long), ("b", ctypes.c_long)]
        pt, rc = POINT(), RECT()
        u.GetCursorPos(ctypes.byref(pt))
        u.GetWindowRect(wintypes.HWND(h), ctypes.byref(rc))
        _drag.update(cur=(pt.x, pt.y), rect=(rc.l, rc.t), gesture=gesture)
        return True
    if action == "drag_tick":
        if not _drag["cur"] or not _drag["rect"]:
            return False
        class POINT2(ctypes.Structure):
            _fields_ = [("x", ctypes.c_long), ("y", ctypes.c_long)]
        p2 = POINT2()
        u.GetCursorPos(ctypes.byref(p2))
        dx = p2.x - _drag["cur"][0]
        dy = p2.y - _drag["cur"][1]
        u.SetWindowPos(wintypes.HWND(h), None,
                       _drag["rect"][0] + dx, _drag["rect"][1] + dy,
                       0, 0, 0x0001 | 0x0004 | 0x0010)
        return True
    return False


def aeskey_sources() -> list[Path]:
    """AES KEY 来源文件：设置/数据目录里的 AESKEY.txt，以及扫描脚本默认写入的 tools/UEKeyHunter/AESKEY.txt。"""
    out: list[Path] = []
    try:
        out.append(aeskey_path())
    except Exception:
        pass
    try:
        p = CODE / "tools" / "UEKeyHunter" / AESKEY_NAME
        if all(str(p) != str(x) for x in out):
            out.append(p)
    except Exception:
        pass
    return out


def aeskeys() -> list[dict]:
    out: list[dict] = []
    seen: set[str] = set()
    for path in aeskey_sources():
        try:
            if not path.exists():
                continue
            text = path.read_text(encoding="utf-8", errors="replace")
        except Exception:
            continue
        for line in text.splitlines():
            line = line.strip()
            if not line or line.startswith("#"):
                continue
            parts = [x.strip() for x in line.split("\t")]
            key = parts[0]
            if not re.fullmatch(r"[0-9a-fA-F]{64}", key):
                continue
            if key.lower() in seen:
                continue
            seen.add(key.lower())
            note = parts[2] if len(parts) > 2 else ""
            out.append({"key": key.lower(),
                        "how": parts[1] if len(parts) > 1 else "",
                        "note": note,
                        "game": game_name(note)})
    return out


# ---------------------------------------------------------------- 命令拼装
TOKEN = re.compile(r"\{([a-zA-Z0-9_:]+)\}")


def _vars() -> dict:
    cat = catalog()
    v = dict(cat.get("vars", {}))
    # 用户设置覆盖内置默认（catalog 打包在 exe 里是只读的）
    for k, val in (read_json(SETTINGS_JSON, {}) or {}).items():
        if val:
            v[k] = val
    v["node"] = node_exe()
    v["py"] = python_exe()
    v["tool"] = v.get("tool", "")
    v["pwsh"] = v.get("pwsh", "powershell.exe")
    v["localappdata"] = os.environ.get("LOCALAPPDATA", "")
    v["out"] = str(HERE)
    v["app"] = str(CODE if (CODE / "tools").exists() else BUNDLE)  # 内置工具根目录 = app/（ROUND 772）
    v["root"] = str(HERE)
    if not str(v.get("mapping_dir") or "").strip():
        v["mapping_dir"] = str(DATA / "mapping")   # ROUND 772: 默认 mapping 目录
    # ROUND 26: 先把 {app} 展开再建目录，否则会在 exe 旁边建出一个字面量 "{app}" 文件夹
    v["outdir"] = (v.get("outdir") or str(HERE / "output")).replace("{app}", v["app"]).replace("{root}", str(HERE))
    try:
        os.makedirs(v["outdir"], exist_ok=True)
    except Exception:
        pass
    tgt = read_json(TARGET_JSON, {})
    v.update({k: tgt.get(k, "") for k in ("game", "exe", "pak", "utoc", "ucas")})
    # 变量里可能嵌套占位符（如 tool = "{app}\\tools\\UEKeyHunter"），展开到稳定
    for _ in range(4):
        changed = False
        for k, val in list(v.items()):
            if not isinstance(val, str) or "{" not in val:
                continue
            expanded = re.sub(r"\{([a-zA-Z0-9_]+)\}", lambda m: str(v.get(m.group(1), m.group(0))), val)
            if expanded != val:
                v[k] = expanded
                changed = True
        if not changed:
            break
    return v


def find_task(task_id: str):
    for mod in catalog().get("modules", []):
        for t in mod.get("tasks", []) or []:
            if t.get("id") == task_id:
                return t
    return None


def build_cmd(task_id: str, params: dict) -> tuple[list[str], str]:
    task = find_task(task_id)
    if not task:
        raise ValueError("catalog 里没有任务 " + task_id)

    base = _vars()
    vals: dict[str, object] = {}
    for p in task.get("params", []):
        d = p.get("default")
        if d:
            # ROUND 341: 复选框的 default 是布尔值，不能直接进 TOKEN.sub
            if isinstance(d, str):
                vals[p["id"]] = TOKEN.sub(lambda m: str(base.get(m.group(1), "")), d)
            else:
                vals[p["id"]] = d
    for pid, val in params.items():
        if isinstance(val, bool):
            vals[pid] = val
        elif str(val).strip():
            vals[pid] = str(val).strip()

    # ROUND 145: 输出留空的兜底 —— 从输入路径推导，避免模板 token 被整段丢掉导致 argparse 报错
    # task_id -> {参数: (来源参数, 追加后缀, 新扩展名)}
    AUTO_OUT = {
        "loc_export": {"csv": ("locres", "", ".csv")},
        "loc_build": {"out": ("dir", "build", ".locres")},
        "loc_import": {"out": ("base", "_cn", ".locres")},
        "text_scan": {"out": ("dir", "strings", ".csv")},
        # ROUND 146: PAK 也走同一套「顶部输出目录」兜底
        "pak_ue4_unpack": {"out": ("pak", "_unpack", "")},
        "pak_io_unpack": {"out": ("utoc", "_unpack", "")},
        "pak_ue4_pack": {"out": ("dir", "", ".pak")},
        "pak_io_pack": {"out": ("dir", "", ".utoc")},
    }
    _auto = AUTO_OUT.get(task_id) or AUTO_OUT.get(task_id.split(":")[-1]) or {}
    # ROUND 772: 留空输出统一进 output\\<工具名>\\ —— 每个工具单独一个子文件夹
    # ROUND 821: 输出子目录名统一英文（中文路径会被部分外部命令行工具弄坏）
    OUT_SUBDIR_EN = {
        "file": "scan_exe", "code": "scan_code", "dump": "dump_mem", "mem": "scan_mem",
        "text": "scan_text", "dpapi": "dpapi", "verify": "verify_key",
        "loc_export": "locres_export", "loc_import": "locres_import", "loc_build": "locres_build",
        "pak_locres": "pak_locres", "text_font": "font_ufont",
        "textmap": "local_text_locate", "textmap_proc": "proc_text_locate", "text_ai": "ai_translate",
        "sig_list": "sig_list", "sig_auto": "sig_deploy", "sig_build": "sig_build", "sig_uninstall": "sig_uninstall",
        "pak_ue4_unpack": "pak_ue4_unpack", "pak_ue4_pack": "pak_ue4_pack",
        "pak_io_unpack": "pak_io_unpack", "pak_io_pack": "pak_io_pack",
        "launch_uasset": "launch_uasset", "launch_fmodel": "launch_fmodel", "launch_dumper": "launch_dumper",
        "utoc_aes": "aes_check", "utoc_usmap": "usmap_export", "utoc_unpack": "utoc_unpack",
        "utoc_assets": "assets_view", "utoc_assets_info": "assets_view_info", "utoc_font": "font_replace",
        "utoc_loc_export": "locres_export", "utoc_text_scan": "text_scan", "utoc_open_tsv": "open_tsv",
        "utoc_uassetgui": "uassetgui_hans", "utoc_loc_import": "locres_import",
        "utoc_open_locres_csv": "open_locres_csv", "utoc_loc_pack": "locres_pack_p",
        "utoc_pak_fontloc": "pak_font_loc", "utoc_repack": "utoc_repack", "utoc_find": "find_game",
        "utoc_clean_workspace": "clean_workspace", "loc_unpack": "pak_unpack",
        "loc_pack": "pak_pack", "loc_deploy": "pak_deploy",
    }
    def _out_name() -> str:
        tid = str(task_id).split(":")[-1]
        if tid in OUT_SUBDIR_EN:
            return OUT_SUBDIR_EN[tid]
        nm = str(task.get("nav") or task.get("name") or tid).strip()
        nm = re.sub(r"^[\s\u2460-\u24ff0-9.．\-]+", "", nm).strip()
        nm = re.sub(r'[\\/:*?"<>|]', "", nm).strip(" .")
        if not nm or re.search(r"[\u4e00-\u9fff]", nm):
            nm = re.sub(r"[^A-Za-z0-9_.-]+", "_", tid).strip("_") or "task"
        return nm
    try:
        _od0 = str(vals.get("outdir") or base.get("outdir") or (HERE / "output"))
        _tool_out = os.path.join(_od0, _out_name())
    except Exception:
        _tool_out = str(base.get("outdir") or (HERE / "output"))
    def _mk(d: str) -> None:
        try:
            os.makedirs(d, exist_ok=True)
        except Exception:
            pass
    for pid, (src, suffix, ext) in _auto.items():
        if vals.get(pid):
            continue
        base_path = str(vals.get(src) or "").strip()
        if not base_path:
            continue
        # ROUND 145d: 输出统一落到设置里的默认输出目录；没设才用输入文件所在目录
        od2 = str(vals.get("outdir") or base.get("outdir") or "")
        # ROUND 407: 打包任务留空输出 = 输入目录的**同级** <目录名>.pak（界面文案就是这么写的）。
        # 以前落进 outdir 或输入目录内部，导致 ① 找不到产物 ② 产物被下一次打包当成输入。
        _tid = task_id.split(":")[-1]
        if _tid in ("pak_ue4_pack", "pak_io_pack") and os.path.isdir(base_path):
            nd = os.path.normpath(base_path)
            _mk(_tool_out)
            vals[pid] = os.path.join(_tool_out, os.path.basename(nd) + suffix + ext)
            continue
        # ROUND 408: locres 两个任务同样按界面文案「留空 = 与输入同级」落地，而不是塞进 outdir。
        # ROUND 535: 输入若是拖进来的临时件（在 cache/drop/<ts>/ 下），产物不能跟着掉进缓存——
        # 依次改用「顶部输出路径」→ 设置里的默认输出目录 → 才回退到输入同级。
        if _tid in ("loc_export", "loc_import"):
            bp = os.path.normpath(base_path)
            nm = os.path.basename(bp) if os.path.isdir(bp) else os.path.splitext(os.path.basename(bp))[0]
            _mk(_tool_out)
            vals[pid] = os.path.join(_tool_out, nm + suffix + ext)
            continue
        if os.path.isdir(base_path):
            stem = os.path.basename(os.path.normpath(base_path)) + suffix
            src_dir = base_path
        else:
            stem = os.path.splitext(os.path.basename(base_path))[0] + suffix
            src_dir = os.path.dirname(base_path) or "."
        _mk(_tool_out)
        vals[pid] = os.path.join(_tool_out, stem + ext)

    # ROUND 380: 手填的相对输出（例如输出 CSV 里写 "111"）会被工具按**自己的 cwd** 落地，
    # 用户在源目录里当然找不到。统一做法：
    #   纯文件名 → 拼到「顶部输出路径」（界面上的「输出路径」框，即 vals["outdir"]）
    #   带子目录的相对路径 → 同样以顶部输出路径为基准
    #   顶部没填 → 回落到输入同级目录 → 设置里的默认输出目录
    # 缺扩展名按规则补齐。
    for pid, (src, suffix, ext) in _auto.items():
        cur = str(vals.get(pid) or "").strip()
        if not cur:
            continue
        base_path = str(vals.get(src) or "").strip()
        if base_path:
            src_dir = base_path if os.path.isdir(base_path) else (os.path.dirname(base_path) or ".")
        else:
            src_dir = os.path.dirname(HERE)
        top_out = str(vals.get("outdir") or base.get("outdir") or "").strip()
        if not os.path.isabs(cur):
            cur = os.path.join(_tool_out if top_out else src_dir, cur)
        if ext and not os.path.splitext(cur)[1]:
            cur = cur + ext
        vals[pid] = os.path.normpath(cur)
        try:
            _d = os.path.dirname(vals[pid])
            if _d and not os.path.isdir(_d):
                os.makedirs(_d, exist_ok=True)
        except Exception:
            pass

    # 输出目录兜底（只给没有 AUTO_OUT 规则的任务用，避免把 .locres 写成 .csv）
    od = vals.get("outdir") or base.get("outdir")
    if od and not vals.get("outdir"):
        # ROUND 145b: 输出目录留空时回落到设置里的默认输出目录（text_font 的 --out 依赖它）
        vals["outdir"] = str(od)
    if od and not _auto:
        for key in ("out", "csv"):
            if not vals.get(key):
                _mk(_tool_out)
                vals[key] = os.path.join(_tool_out, str(task.get("outDefault") or "output.csv"))
                break

    def expand(tok: str) -> str:
        def rep(m):
            name = m.group(1)
            if name.startswith("p:"):
                return str(vals.get(name[2:], ""))
            if name.startswith("f:"):
                return ""
            return str(base.get(name, m.group(0)))
        return TOKEN.sub(rep, tok)

    argv: list[str] = []
    for tok in task.get("cmd", []):
        m = re.fullmatch(r"\{f:([^:}]+):(.+)\}", tok)
        if m:
            if vals.get(m.group(1)):
                argv.append(m.group(2))
            continue
        # {j:param:--flag} → 有值时展开成 "--flag=值" 一个 token（值以 - 开头时必须用这个）
        j = re.fullmatch(r"\{j:([^:}]+):(.+)\}", tok)
        if j:
            v = vals.get(j.group(1))
            if v not in (None, "", False):
                argv.append(f"{j.group(2)}={v}")
            continue
        # {k:param:--flag} → 有值时展开成 "--flag 值" 两个 token
        k = re.fullmatch(r"\{k:([^:}]+):(.+)\}", tok)
        if k:
            v = vals.get(k.group(1))
            if v not in (None, "", False):
                argv += [k.group(2), str(v)]
            continue
        names = re.findall(r"\{p:([^}]+)\}", tok)
        if names and any(not vals.get(n) for n in names):
            continue
        argv.append(expand(tok))
    if not argv:
        raise ValueError("命令模板为空")
    return argv, subprocess.list2cmdline(argv)


# ---------------------------------------------------------------- 子进程
def _run_capture(argv: list[str], timeout: int = 60) -> str:
    env = dict(os.environ)
    env.setdefault("PYTHONIOENCODING", "utf-8")
    env.setdefault("PYTHONUTF8", "1")
    try:
        r = subprocess.run(argv, cwd=str(tool_dir() or HERE), stdout=subprocess.PIPE,
                           stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL,
                           creationflags=CREATE_NO_WINDOW, env=env, timeout=timeout)
        return r.stdout.decode("utf-8", "replace")
    except Exception as e:
        return "ERROR: " + str(e)


def _upper_csv_keys(path: str) -> None:
    """UE 的 locres key 一律大写 32hex：导出 CSV 时把第 1 列 key 统一大写，避免回灌时大小写不匹配。"""
    try:
        raw = open(path, "rb").read()
        text = raw.decode("utf-8-sig", "replace")
        lines = text.splitlines()
        if not lines:
            return
        out = []
        for i, line in enumerate(lines):
            if i == 0 or not line.strip():
                out.append(line)
                continue
            # 只处理第一列（key），后面可能含引号包裹的译文，不能整体 split
            if line.startswith('"'):
                out.append(line)
                continue
            head, sep, rest = line.partition(",")
            if sep and len(head.strip().lstrip("/")) == 32:
                line = "/" + head.strip().lstrip("/").upper() + sep + rest if head.startswith("/") \
                    else head.strip().upper() + sep + rest
            out.append(line)
        open(path, "w", encoding="utf-8-sig", newline="").write("\r\n".join(out) + "\r\n")
    except Exception as exc:
        print("uppercase keys failed: %s" % exc)


def _ensure_utf8_bom(path: str) -> None:
    """外部工具导出的 CSV 一般不带 BOM，Excel 按 GBK 打开就是乱码；这里补上 BOM（已有则跳过）。"""
    try:
        if not path or not os.path.isfile(path):
            return
        with open(path, "rb") as f:
            data = f.read()
        if data[:3] == b"\xef\xbb\xbf" or data[:2] in (b"\xff\xfe", b"\xfe\xff"):
            return
        with open(path, "wb") as f:
            f.write(b"\xef\xbb\xbf" + data)
    except Exception:
        pass


def _pump(job: dict, proc: subprocess.Popen) -> None:
    # ROUND 101: stderr 已并进 stdout，只读一路即可；之前分两路读，
    # 一旦某个工具只往 stderr 吐，界面上就只看到命令行、看不到报错。
    stream = proc.stdout
    if stream is not None:
        def _emit(raw):
            try:
                line = raw.decode("utf-8").rstrip("\r\n")
            except UnicodeDecodeError:
                # 有些老工具（raosig 等）仍按 GBK 输出，回退一次
                line = raw.decode("gbk", "replace").rstrip("\r\n")
            with LOCK:
                job["lines"].append(line)
        buf = b""
        while True:
            chunk = stream.read1(512) if hasattr(stream, "read1") else stream.read(512)
            if not chunk:
                break
            buf += chunk
            parts = buf.replace(b"\r\n", b"\n").replace(b"\r", b"\n").split(b"\n")
            buf = parts.pop()
            for p0 in parts:
                _emit(p0)
        if buf:
            _emit(buf)
    rc = proc.wait()
    # 导出类任务产出的 CSV 统一补 UTF-8 BOM，Excel 直接双击不乱码
    if job.get("post_csv"):
        _ensure_utf8_bom(job["post_csv"])
        _upper_csv_keys(job["post_csv"])
    with LOCK:
        job["rc"] = rc
        job["done"] = True


def detect_targets(game: str) -> dict:
    g = Path(game)
    found = {"game": str(g)}
    if not g.exists():
        return found
    for pat in ("**/Binaries/Win64/*-Win64-Shipping.exe", "**/*Shipping.exe", "**/*.exe"):
        hits = sorted(g.glob(pat), key=lambda p: p.stat().st_size, reverse=True)
        if hits:
            found["exe"] = str(hits[0])
            break
    paks = []
    for pat in ("**/Content/Paks/*.pak", "**/Paks/*.pak"):
        paks += list(g.glob(pat))
    if paks:
        paks = sorted(set(paks), key=lambda p: p.stat().st_size, reverse=True)
        found["pak"] = str(paks[0])
        found["pak_count"] = len(paks)
    return found


# ---------------------------------------------------------------- HTTP
class Handler(SimpleHTTPRequestHandler):
    server_version = "TIUETOOLS/1.0"

    # Windows 注册表把 .js 映射成 text/plain，浏览器会拒绝执行 <script src>，
    # 这里显式声明常见静态类型。
    extensions_map = {
        **SimpleHTTPRequestHandler.extensions_map,
        ".js": "application/javascript",
        ".mjs": "application/javascript",
        ".css": "text/css",
        ".json": "application/json",
        ".map": "application/json",
        ".webp": "image/webp",
        ".png": "image/png",
        ".ico": "image/x-icon",
        ".svg": "image/svg+xml",
        ".woff2": "font/woff2",
    }

    def __init__(self, *a, **kw):
        super().__init__(*a, directory=str(UI), **kw)

    def translate_path(self, path):
        bundled = Path(super().translate_path(path))
        if bundled.parent == UI and bundled.suffix in (".js", ".css"):
            external = CODE / "ui" / bundled.name
            if external.is_file():
                return str(external)
        return str(bundled)

    def log_message(self, fmt, *args):
        pass

    def _json(self, obj, code=200):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _body(self) -> dict:
        n = int(self.headers.get("Content-Length") or 0)
        if not n:
            return {}
        try:
            return json.loads(self.rfile.read(n).decode("utf-8"))
        except Exception:
            return {}

    def do_GET(self):
        if self.path.startswith("/api/textmap/"):
            # ROUND 700: 文本溯源（运行时抓取 / 离线索引查询）
            p2 = self.path.split("?")[0]
            q = parse_qs(urlparse(self.path).query)
            if p2 == "/api/textmap/languages":
                from tools.LocCheck.textmap_mem import available_languages
                return self._json(available_languages())
            if p2.endswith("/lookup"):
                return self._json(textmap_lookup((q.get("text") or [""])[0], (q.get("offset") or [0])[0]))
            return self._json({"ok": False, "error": "textmap 路由不认识：" + p2})
        if self.path.startswith("/api/catalog"):
            return self._json({"ok": True, "catalog": catalog(), "vars": _vars()})
        if self.path.startswith("/api/settings"):
            # ROUND 81: exists 用来判断是不是第一次使用（没有 settings.json = 新用户）
            return self._json({"ok": True, "settings": _vars(),
                               "saved": read_json(SETTINGS_JSON, {}),
                               "exists": SETTINGS_JSON.exists(),
                               "firstRun": FIRST_RUN})
        if self.path.startswith("/api/state"):
            return self._json({
                "target": read_json(TARGET_JSON, {}),
                "aeskeys": aeskeys(),
                "tool_dir": str(tool_dir()),
                "node": node_exe(),
            })
        if self.path.startswith("/api/log"):
            q = parse_qs(urlparse(self.path).query)
            jid = (q.get("id") or [""])[0]
            since = int((q.get("since") or ["0"])[0])
            job = JOBS.get(jid)
            if not job:
                return self._json({"error": "no such job"})
            with LOCK:
                return self._json({"lines": job["lines"][since:], "done": job["done"], "rc": job["rc"]})
        p0 = self.path.split("?")[0]
        if p0 in ("/", "/index.html"):
            try:
                html = (CODE / "ui" / "index.html").read_text(encoding="utf-8")
                th = str(read_json(SETTINGS_JSON, {}).get("theme") or "").lower()
                if th in ("light", "dark", "pink"):
                    # 内联脚本形如 (_t==="dark"||_t==="pink")?_t:"light"，
                    # 把末尾兜底值换成已保存的主题，首帧就不会闪。
                    html = re.sub(r'(\?_t\s*:\s*)"light"', r'\1"%s"' % th, html, count=1)
                body = html.encode("utf-8")
                self.send_response(200)
                self.send_header("Content-Type", "text/html; charset=utf-8")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
                return
            except Exception:
                pass
        return super().do_GET()

    def _invalidate_window(self):
        """强制重绘整个顶层窗口（WebView2 偶尔把旧面板留成残影）"""
        try:
            import ctypes
            from ctypes import wintypes
            u = ctypes.windll.user32
            hwnd = u.FindWindowW(None, "TI UETOOLS")
            if not hwnd:
                return {"ok": False, "error": "window not found"}
            u.InvalidateRect(wintypes.HWND(hwnd), None, True)
            u.UpdateWindow(wintypes.HWND(hwnd))
            return {"ok": True}
        except Exception as e:
            return {"ok": False, "error": str(e)}

    def do_POST(self):




        p = self.path.split("?")[0]
        if p.startswith("/api/text/hanhua/"):
            try:
                if self.headers.get_content_type() != "application/json":
                    return self._json({"ok": False, "error": "需要 JSON 请求"}, 415)
                origin = self.headers.get("Origin")
                if origin and origin != "http://" + self.headers.get("Host", ""):
                    return self._json({"ok": False, "error": "仅限本机工具箱"}, 403)
                if int(self.headers.get("Content-Length") or 0) > 1024 * 1024:
                    return self._json({"ok": False, "error": "请求过大"}, 413)
                import text_hanhua
                result = text_hanhua.dispatch(p.rsplit("/", 1)[1], self._body(),
                                               sys.modules[__name__], _ai)
                return self._json(result)
            except Exception as exc:
                return self._json({"ok": False, "error": str(exc)[:500]})
        if p == "/api/uasset_conv":
            try:
                data = self._body() or {}
                mode = str(data.get("mode") or "").strip().lower()
                src = str(data.get("src") or "").strip().strip('"')
                dst = str(data.get("dst") or "").strip().strip('"')
                mapping = str(data.get("mapping") or "").strip().strip('"')
                ue = str(data.get("ue") or "").strip()
                if mode not in ("tojson", "fromjson"):
                    return self._json({"ok": False, "error": "mode 只能是 tojson / fromjson"})
                if not src or not os.path.isfile(src):
                    return self._json({"ok": False, "error": "源文件不存在：" + (src or "(空)")})
                want = ".json" if mode == "tojson" else ".uasset"
                if not dst:
                    base = os.path.splitext(src)[0]
                    dst = base + want
                    if mode == "fromjson" and os.path.normcase(dst) == os.path.normcase(src):
                        dst = base + "_new" + want
                elif not os.path.splitext(dst)[1]:
                    dst = dst + want
                d = os.path.dirname(os.path.abspath(dst))
                if d:
                    os.makedirs(d, exist_ok=True)
                import shutil as _sh  # 本函数后面别处有 import shutil，提前绑定避免 UnboundLocalError
                dot = _sh.which("dotnet") or ""
                if not dot:
                    for c in (r"C:\Program Files\dotnet\dotnet.exe", r"C:\Program Files (x86)\dotnet\dotnet.exe"):
                        if os.path.isfile(c):
                            dot = c
                            break
                if not dot:
                    return self._json({"ok": False, "error": "没找到 dotnet 运行时（需要 .NET 8）"})
                dll = os.path.join(str(CODE), "tools", "uassetconv", "uassetconv.dll")
                if not os.path.isfile(dll):
                    return self._json({"ok": False, "error": "缺少 tools/uassetconv/uassetconv.dll"})
                argv = [dot, dll, mode, src, dst]
                if mapping and os.path.isfile(mapping):
                    argv += ["--map", mapping]
                if ue:
                    argv += ["--ue", ue]
                cp = subprocess.run(argv, capture_output=True, timeout=180,
                                    creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
                out = (cp.stdout or b"").decode("utf-8", "replace").strip()
                err = (cp.stderr or b"").decode("utf-8", "replace").strip()
                log = (out + ("\n" + err if err else "")).strip()
                ok = cp.returncode == 0 and os.path.isfile(dst)
                res = {"ok": ok, "rc": cp.returncode, "log": log, "dst": dst}
                if ok:
                    res["size"] = os.path.getsize(dst)
                    uexp = os.path.splitext(dst)[0] + ".uexp"
                    if os.path.isfile(uexp):
                        res["uexp"] = os.path.getsize(uexp)
                return self._json(res)
            except Exception as e:
                return self._json({"ok": False, "error": str(e)})
        # ROUND 383: 批量 JSON -> uasset（保持子目录结构，进度走 JOBS + /api/log）
        if p == "/api/uasset_batch":
            try:
                data = self._body() or {}
                src = str(data.get("src") or "").strip().strip('"')
                dst = str(data.get("dst") or "").strip().strip('"')
                mapping = str(data.get("mapping") or "").strip().strip('"')
                ue = str(data.get("ue") or "").strip()
                if not src or not os.path.isdir(src):
                    return self._json({"ok": False, "error": "源目录不存在：" + (src or "(空)")})
                if not dst:
                    dst = os.path.join(src, "_uasset")
                d = os.path.dirname(os.path.abspath(dst))
                os.makedirs(d, exist_ok=True)
                os.makedirs(dst, exist_ok=True)
                import shutil as _sh  # 同 /api/uasset_conv：提前绑定，避免 UnboundLocalError
                dot = _sh.which("dotnet") or ""
                if not dot:
                    for c in (r"C:\Program Files\dotnet\dotnet.exe", r"C:\Program Files (x86)\dotnet\dotnet.exe"):
                        if os.path.isfile(c):
                            dot = c
                            break
                if not dot:
                    return self._json({"ok": False, "error": "没找到 dotnet 运行时（需要 .NET 8）"})
                dll = os.path.join(str(CODE), "tools", "uassetconv", "uassetconv.dll")
                if not os.path.isfile(dll):
                    return self._json({"ok": False, "error": "缺少 tools/uassetconv/uassetconv.dll"})
                targets = []
                for dp, _dn, fs in os.walk(src):
                    _dn[:] = [d for d in _dn if not d.startswith('_') and d.lower() not in ('cache', 'build')]
                    if os.path.normcase(os.path.abspath(dp)).startswith(os.path.normcase(os.path.abspath(dst))):
                        continue
                    for f in fs:
                        lf = f.lower()
                        if lf.endswith(".json") or lf.endswith(".uasset"):
                            targets.append(os.path.join(dp, f))
                targets.sort()
                if not targets:
                    return self._json({"ok": False, "error": "该目录下没有 .json / .uasset"})
                job_id = uuid.uuid4().hex[:12]
                job = {"id": job_id, "lines": ["$ uassetconv batch %s  ->  %s" % (src, dst)],
                       "done": False, "rc": None, "proc": None, "t0": time.time(), "cmd": "uasset-batch"}
                JOBS[job_id] = job

                def _run_batch():
                    n = ok = bad = 0

                    def _json_kind(path):
                        """'ours' = UAssetAPI JSON（对象，含 Exports）；'fmodel' = FModel 导出的数组"""
                        try:
                            with open(path, "rb") as fh:
                                head = fh.read(4096).lstrip()
                            if head[:1] == b"[":
                                return "fmodel"
                            if b'"Exports"' in head or b'"NameMap"' in head:
                                return "ours"
                            return "unknown"
                        except Exception:
                            return "unknown"

                    def _verify_conv(dotp, dllp, upath, uev):
                        """回写后再导出一次：属性一条都没有就是空壳（父类蓝图 schema 缺失）"""
                        chk = upath + ".chk.json"
                        try:
                            a = [dotp, dllp, "tojson", upath, chk]
                            if uev:
                                a += ["--ue", uev]
                            subprocess.run(a, capture_output=True, timeout=120,
                                           creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
                            if not os.path.isfile(chk):
                                return False
                            with open(chk, "rb") as fh:
                                blob = fh.read()
                            return b'"CultureInvariantString"' in blob
                        except Exception:
                            return False
                        finally:
                            try:
                                if os.path.isfile(chk):
                                    os.remove(chk)
                            except Exception:
                                pass

                    try:
                        tot = len(targets)
                        for i, tp in enumerate(targets, 1):
                            rel = os.path.relpath(tp, src)
                            lf = tp.lower()
                            mode = "tojson" if lf.endswith(".uasset") else "fromjson"
                            ext = ".json" if mode == "tojson" else ".uasset"
                            out = os.path.join(dst, os.path.splitext(rel)[0] + ext)
                            if mode == "fromjson" and _json_kind(tp) == "fmodel":
                                n += 1
                                bad += 1
                                with LOCK:
                                    job["lines"].append("[%d/%d] %s  ->  跳过：这是 FModel 导出的 JSON（数组），不是 UAssetAPI 格式；请改用 .uasset 让它反向导出" % (i, tot, rel))
                                continue
                            dd = os.path.dirname(out)
                            if dd:
                                os.makedirs(dd, exist_ok=True)
                            argv = [dot, dll, mode, tp, out]
                            if mapping and os.path.isfile(mapping) and mode == "tojson":
                                argv += ["--map", mapping]
                            if ue:
                                argv += ["--ue", ue]
                            try:
                                cp = subprocess.run(argv, capture_output=True, timeout=180,
                                                    creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
                                out_t = (cp.stdout or b"").decode("utf-8", "replace").strip()
                                err_t = (cp.stderr or b"").decode("utf-8", "replace").strip()
                                good = cp.returncode == 0 and os.path.isfile(out)
                                hollow = False
                                if good and mode == "fromjson":
                                    if not _verify_conv(dot, dll, out, ue):
                                        good = False
                                        hollow = True
                            except Exception as e2:
                                out_t = ""
                                err_t = str(e2)
                                good = False
                            n += 1
                            if good:
                                ok += 1
                                tail = (out_t.splitlines() or ["ok"])[-1]
                            else:
                                bad += 1
                                if hollow:
                                    tail = "产物是空壳（父类蓝图 schema 缺失，属性全丢）；这批资产请改用 locres 汉化"
                                else:
                                    tail = ((err_t or out_t).splitlines() or ["失败"])[-1]
                                    if mode == "fromjson" and "NullReference" in tail:
                                        tail = "转换失败：这个 JSON 缺映射/父类信息（UAssetAPI 读不全），改用 UAssetGUI 或走 locres"
                                if mode == "tojson" and not os.path.isfile(os.path.splitext(tp)[0] + ".uexp"):
                                    tail += "（同目录缺同名 .uexp，uasset 与 uexp 必须放在一起）"
                            with LOCK:
                                job["lines"].append("[%d/%d] %s  ->  %s" % (i, tot, rel, tail))
                    except Exception as e3:
                        with LOCK:
                            job["lines"].append("批量失败：" + str(e3))
                    finally:
                        with LOCK:
                            job["lines"].append("完成：%d 个文件，成功 %d，失败 %d  ->  %s" % (n, ok, bad, dst))
                            job["done"] = True
                            job["rc"] = 0

                threading.Thread(target=_run_batch, daemon=True).start()
                return self._json({"ok": True, "id": job_id, "count": len(targets), "dst": dst})
            except Exception as e:
                return self._json({"ok": False, "error": str(e)})
        # ROUND 117: 把表格里改过的译文写回原 .locres（先备份 .bak，再用 UnrealLocres import 覆盖）
        if p == "/api/locres_save":
            try:
                data = self._body() or {}
                src_path = str(data.get("path") or "").strip().strip('"')
                edits = data.get("edits") or []
                if not src_path or not os.path.isfile(src_path):
                    return self._json({"ok": False, "error": "文件不存在：" + (src_path or "(空)")})
                if not edits:
                    return self._json({"ok": False, "error": "没有改动"})
                tool = os.path.join(str(CODE), "tools", "UnrealLocres", "UnrealLocres.exe")
                if not os.path.isfile(tool):
                    return self._json({"ok": False, "error": "缺少 tools/UnrealLocres/UnrealLocres.exe"})
                tmp = tempfile.mkdtemp(prefix="tilocsave_")
                csv_path = os.path.join(tmp, "full.csv")
                cp = subprocess.run([tool, "export", src_path, "-o", csv_path], capture_output=True,
                                    timeout=180, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
                if not os.path.isfile(csv_path):
                    msg = (cp.stderr or cp.stdout or b"").decode("utf-8", "replace")[-300:]
                    return self._json({"ok": False, "error": "导出失败：" + msg})
                # 读全量 -> 用 edits 覆盖 target -> 写回同一个 csv
                table = []
                with open(csv_path, "r", encoding="utf-8-sig", newline="") as f:
                    rd = csv.reader(f)
                    header = next(rd, None) or ["key", "source", "target"]
                    for r in rd:
                        if r:
                            table.append([r[0] if len(r) > 0 else "",
                                          r[1] if len(r) > 1 else "",
                                          r[2] if len(r) > 2 else ""])
                want = {}
                for e in edits:
                    if isinstance(e, (list, tuple)) and len(e) >= 2:
                        want[str(e[0])] = str(e[1])
                hit = 0
                for r in table:
                    if r[0] in want:
                        r[2] = want[r[0]]
                        hit += 1
                with open(csv_path, "w", encoding="utf-8-sig", newline="") as f:
                    wr = csv.writer(f)
                    wr.writerow(header)
                    for r in table:
                        wr.writerow(r)
                # ROUND 121: 备份到 cache\backup\<原名>_<时间戳><扩展名>，不再往原目录丢 .bak
                import shutil, time as _bk
                bak_dir = os.path.join(str(HERE), "cache", "backup")
                os.makedirs(bak_dir, exist_ok=True)
                _stem, _ext = os.path.splitext(os.path.basename(src_path))
                _ts = _bk.strftime("%Y%m%d-%H%M%S")
                bak = os.path.join(bak_dir, _stem + "_" + _ts + _ext)
                _n = 1
                while os.path.exists(bak):
                    _n += 1
                    bak = os.path.join(bak_dir, _stem + "_" + _ts + "_" + str(_n) + _ext)
                try:
                    shutil.copy2(src_path, bak)
                except Exception:
                    bak = ""
                # 必须和原文件同盘，os.replace 跨盘会报 WinError 17
                out_new = src_path + ".tmp.locres"
                cp2 = subprocess.run([tool, "import", src_path, csv_path, "-o", out_new], capture_output=True,
                                     timeout=180, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
                if not os.path.isfile(out_new):
                    msg = (cp2.stderr or cp2.stdout or b"").decode("utf-8", "replace")[-300:]
                    return self._json({"ok": False, "error": "写回失败：" + msg})
                # ROUND 129: 指定了 out 就另存到那里（原文件不动），否则写回原文件
                out_path = str(data.get("out") or "").strip().strip('"')
                if out_path:
                    try:
                        os.makedirs(os.path.dirname(out_path) or ".", exist_ok=True)
                    except Exception:
                        pass
                    if os.path.abspath(out_path) != os.path.abspath(src_path):
                        shutil.copy2(out_new, out_path)
                        try:
                            os.remove(out_new)
                        except Exception:
                            pass
                        shutil.rmtree(tmp, ignore_errors=True)
                        return self._json({"ok": True, "path": out_path, "count": hit, "backup": bak, "savedAs": True})
                os.replace(out_new, src_path)
                shutil.rmtree(tmp, ignore_errors=True)
                return self._json({"ok": True, "path": src_path, "count": hit, "backup": bak})
            except Exception as e:
                return self._json({"ok": False, "error": "写入失败：" + str(e)})
        if p == "/api/droptmp":
            # ROUND 108: WebView2 里拖进来的 File 没有 .path（Chromium 不暴露真实路径），
            # 所以前端把文件内容 POST 上来，这里落到临时目录再把路径回填给输入框。
            import tempfile as _tf, time as _t
            n = int(self.headers.get("Content-Length") or 0)
            if n <= 0:
                return self._json({"ok": False, "error": "没有收到文件内容"})
            if n > 2 * 1024 * 1024 * 1024:
                return self._json({"ok": False, "error": "文件超过 2GB，太大"})
            name = "drop.bin"
            try:
                raw = self.headers.get("X-File-Name") or ""
                if raw:
                    from urllib.parse import unquote as _uq
                    name = os.path.basename(_uq(raw)) or "drop.bin"
            except Exception:
                pass
            base = _tf.gettempdir()
            # ROUND 115: 缓存放工具箱目录下，别丢在 C 盘临时目录里
            folder = os.path.join(str(HERE), "cache", "drop")
            try:
                os.makedirs(folder, exist_ok=True)
            except Exception:
                pass
            # ROUND 112: 每次拖入放独立子目录，保留原文件名（映射下拉里看得清）
            sub = os.path.join(folder, str(int(_t.time() * 1000)))
            try:
                os.makedirs(sub, exist_ok=True)
            except Exception:
                sub = folder
            target = os.path.join(sub, name)
            left = n
            try:
                with open(target, "wb") as fh:
                    while left > 0:
                        chunk = self.rfile.read(min(1024 * 512, left))
                        if not chunk:
                            break
                        fh.write(chunk)
                        left -= len(chunk)
            except Exception as e:
                return self._json({"ok": False, "error": "写入失败：%s" % e})
            return self._json({"ok": True, "path": target, "size": n, "name": name})

        data = self._body()

        if p == "/api/changelog":
            # ROUND 44: 英文界面读 changelog.en.md（有就用，没有退回中文）
            _lang = str((data or {}).get("lang") or "").lower()
            if not _lang:
                try:
                    _lang = str(read_json(SETTINGS_JSON, {}).get("lang") or "").lower()
                except Exception:
                    _lang = ""
            # ROUND 91: 文件在 docs/ 下；兼容老版本仍放根目录的情况
            _zh = DOCS / "changelog.md"
            if not _zh.exists():
                _zh = CODE / "changelog.md"
            f = _zh
            if _lang.startswith("en"):
                _en = DOCS / "changelog.en.md"
                if not _en.exists():
                    _en = CODE / "changelog.en.md"
                if _en.exists():
                    f = _en
            txt = ""
            try:
                if f.exists():
                    txt = f.read_text(encoding="utf-8-sig")  # ROUND 91: 文件带 BOM 时去掉，别显示成怪字符
            except Exception:
                txt = ""
            return self._json({"ok": True, "text": txt, "lang": _lang or "zh"})

        if p == "/api/pick":
            if data.get("dry"):
                return self._json({"ok": True, "path": "", "dry": True})
            return self._json({"ok": True, "path": pick_dir()})

        if p == "/api/listassets":
            d = (data.get("dir") or "").strip().strip('"')
            _lim = data.get("limit")
            limit = 1200 if _lim is None else int(_lim)
            # ROUND 109: limit<=0 表示不截断（资产树要全量路径）
            if not d or not os.path.isdir(d):
                return self._json({"ok": False, "error": "目录不存在：" + (d or "(空)"), "counts": {}, "items": []})
            exts = (".uasset", ".umap", ".uexp")
            counts = {"uasset": 0, "umap": 0, "uexp": 0}
            paks = 0
            _cexts = (".pak", ".utoc", ".ucas")
            items = []
            base_depth = d.rstrip("\\/").count(os.sep) + 1
            for root, dirs, files in os.walk(d):
                dirs[:] = [x for x in dirs if not x.startswith(".")]
                if root.count(os.sep) + 1 - base_depth >= 6:
                    dirs[:] = []
                for fn in files:
                    low = fn.lower()
                    if low.endswith(_cexts):
                        paks += 1
                    for e in exts:
                        if low.endswith(e):
                            counts[e[1:]] += 1
                            rel = os.path.relpath(os.path.join(root, fn), d).replace("\\", "/")
                            items.append(rel)
                            break
            counts["total"] = counts["uasset"] + counts["umap"] + counts["uexp"]
            counts["paks"] = paks
            items.sort(key=lambda x: x.lower())
            if limit > 0:
                items = items[:limit]
            return self._json({"ok": True, "dir": d, "counts": counts, "items": items})
        if p == "/api/listdir":
            d = (data.get("dir") or "").strip().strip('"')
            ext = (data.get("ext") or "usmap").strip().lstrip("*.").lower()
            if not d or not os.path.isdir(d):
                return self._json({"ok": False, "error": "目录不存在：" + (d or "(空)"), "files": []})
            deep = bool(data.get("deep", True))
            try:
                if deep:
                    names = []
                    base = d.rstrip("\\/")
                    base_depth = base.count(os.sep)
                    for root, dirs, fns in os.walk(d):
                        dirs[:] = [x for x in dirs if not x.startswith(".")]
                        if root.count(os.sep) - base_depth >= 3:
                            dirs[:] = []
                        for f in fns:
                            if f.lower().endswith("." + ext):
                                rel = os.path.relpath(os.path.join(root, f), d)
                                names.append(rel.replace("\\", "/"))
                    names.sort(key=lambda x: x.lower())
                else:
                    names = sorted([f for f in os.listdir(d) if f.lower().endswith("." + ext)], key=lambda x: x.lower())
            except Exception as e:
                return self._json({"ok": False, "error": str(e), "files": []})
            return self._json({"ok": True, "dir": d, "deep": deep, "files": names})
        if p in ("/api/ghcheck", "/api/update", "/api/update-progress",
                 "/api/update-result", "/api/apply-update"):
            result = _updater.request(p.rsplit("/", 1)[1], data)
            if not result.get("restarting"):
                return self._json(result)
            try:
                self._json(result)
                self.wfile.flush()
            finally:
                threading.Timer(0.8, lambda: os._exit(0)).start()
            return

        if p == "/api/quit":
            # ROUND 45: 前端更新完主动让老进程退出（收尾脚本随后拉起新版）
            self._json({"ok": True, "bye": True})
            threading.Timer(0.3, lambda: os._exit(0)).start()
            return

        if p == "/api/locres":
            src = (data.get("path") or "").strip().strip('"')
            if not src or not os.path.isfile(src):
                return self._json({"ok": False, "error": "文件不存在：" + (src or "(空)"), "count": 0, "entries": []})
            # ROUND 536: 直接查看三列对照表 CSV（key,source,target），不绕 UnrealLocres，
            # 免得它把 locres 里存的串写回 source 列，看起来像"译文跑到原文列"。
            if os.path.splitext(src)[1].lower() == ".csv":
                rows = []
                try:
                    raw = open(src, "rb").read()
                    if raw[:2] == b"\xff\xfe":
                        text = raw.decode("utf-16", "replace")
                    elif raw[:3] == b"\xef\xbb\xbf":
                        text = raw[3:].decode("utf-8", "replace")
                    else:
                        text = raw.decode("utf-8", "replace")
                    for _i, r in enumerate(csv.reader(text.splitlines())):
                        if not r:
                            continue
                        if _i == 0 and r[0].strip().lower() in ("key", "id", "keys"):
                            continue
                        rows.append({"key": r[0] if len(r) > 0 else "",
                                     "source": r[1] if len(r) > 1 else "",
                                     "target": r[2] if len(r) > 2 else ""})
                except Exception as e:
                    return self._json({"ok": False, "error": "解析 CSV 失败：" + str(e), "count": 0, "entries": []})
                _lim = data.get("limit")
                limit = 600 if _lim is None else int(_lim)
                out_rows = rows if limit <= 0 else rows[:limit]
                return self._json({"ok": True, "path": src, "count": len(rows),
                                   "entries": out_rows, "truncated": len(out_rows) < len(rows), "fromCsv": True})
            tool = os.path.join(str(CODE), "tools", "UnrealLocres", "UnrealLocres.exe")
            if not os.path.isfile(tool):
                return self._json({"ok": False, "error": "缺少 tools/UnrealLocres/UnrealLocres.exe", "count": 0, "entries": []})
            tmp = tempfile.mkdtemp(prefix="tiloc_")
            out = os.path.join(tmp, "loc.csv")
            try:
                cp = subprocess.run([tool, "export", src, "-o", out], capture_output=True,
                                    timeout=120, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
            except Exception as e:
                return self._json({"ok": False, "error": "导出失败：" + str(e), "count": 0, "entries": []})
            if not os.path.isfile(out):
                msg = (cp.stderr or cp.stdout or b"").decode("utf-8", "replace")[-400:]
                return self._json({"ok": False, "error": "导出失败：" + msg, "count": 0, "entries": []})
            rows = []
            try:
                with open(out, "r", encoding="utf-8-sig", newline="") as f:
                    rd = csv.reader(f)
                    header = next(rd, None)
                    for r in rd:
                        if not r:
                            continue
                        rows.append({"key": r[0] if len(r) > 0 else "",
                                     "source": r[1] if len(r) > 1 else "",
                                     "target": r[2] if len(r) > 2 else ""})
            except Exception as e:
                return self._json({"ok": False, "error": "解析 CSV 失败：" + str(e), "count": 0, "entries": []})
            _lim = data.get("limit")
            limit = 600 if _lim is None else int(_lim)
            # ROUND 118: limit<=0 = 全量返回（要像 UE4LocalizationsTool 那样能看到每一条）
            out_rows = rows if limit <= 0 else rows[:limit]
            return self._json({"ok": True, "path": src, "count": len(rows),
                               "entries": out_rows, "truncated": len(out_rows) < len(rows)})
        if p == "/api/clipboard":
            txt = ""
            try:
                import ctypes
                from ctypes import wintypes
                CF_UNICODETEXT = 13
                GMEM_MOVEABLE = 0x0002
                user32 = ctypes.WinDLL("user32", use_last_error=True)
                k32 = ctypes.WinDLL("kernel32", use_last_error=True)
                user32.OpenClipboard.argtypes = [wintypes.HWND]
                user32.OpenClipboard.restype = wintypes.BOOL
                user32.GetClipboardData.argtypes = [wintypes.UINT]
                user32.GetClipboardData.restype = wintypes.HANDLE
                user32.CloseClipboard.restype = wintypes.BOOL
                k32.GlobalLock.argtypes = [wintypes.HGLOBAL]
                k32.GlobalLock.restype = wintypes.LPVOID
                k32.GlobalUnlock.argtypes = [wintypes.HGLOBAL]
                k32.GlobalUnlock.restype = wintypes.BOOL
                k32.GlobalSize.argtypes = [wintypes.HGLOBAL]
                k32.GlobalSize.restype = ctypes.c_size_t
                ok = False
                for _ in range(6):
                    if user32.OpenClipboard(None):
                        ok = True
                        break
                    time.sleep(0.05)
                if not ok:
                    return self._json({"ok": False, "error": "剪贴板正被其它程序占用", "text": ""})
                try:
                    h = user32.GetClipboardData(CF_UNICODETEXT)
                    if h:
                        n = k32.GlobalSize(h)
                        ptr = k32.GlobalLock(h)
                        if ptr:
                            try:
                                txt = ctypes.wstring_at(ptr, max(0, n // 2))
                            finally:
                                k32.GlobalUnlock(h)
                finally:
                    user32.CloseClipboard()
            except Exception as e:
                return self._json({"ok": False, "error": "读取剪贴板失败：" + str(e), "text": ""})
            txt = (txt or "").split("\x00")[0].strip().strip('"').strip("'")
            return self._json({"ok": True, "text": txt})
        if p == "/api/picksave":
            # ROUND 129: 输出路径用「另存为」，别用「打开」（打开要求文件已存在）
            try:
                data = self._body() or {}
                flt = str(data.get("filter") or "所有文件 (*.*)|*.*")
                name = str(data.get("name") or "")
                got = pick_save(flt, name)
                return self._json({"ok": bool(got), "path": got})
            except Exception as e:
                return self._json({"ok": False, "error": str(e)})
        if p == "/api/pickfile":
            return self._json({"ok": True, "path": pick_file(data.get("filter") or "可执行文件 (*.exe)|*.exe|所有文件 (*.*)|*.*")})

        if p == "/api/toolstate":
            return self._json({"ok": True, "state": tool_state()})

        if p == "/api/invalidate":
            return self._json(self._invalidate_window())
        if p == "/api/procs":
            return self._json({"ok": True, "procs": _tm_processes()})

        if p == "/api/inject":
            try:
                pid = int(data.get("pid") or 0)
            except Exception:
                pid = 0
            dll = str(data.get("dll") or "").strip().strip('"')
            if not pid or not dll:
                return self._json({"ok": False, "error": "需要 pid 和 dll"})
            return self._json(inject_dll(pid, dll))

        if p == "/api/target":
            cur = read_json(TARGET_JSON, {})
            for k, v in data.items():
                if v:
                    cur[k] = v
            # ROUND 145c: 直接给一个 .exe 时自动补上 exe/pak/utoc，避免模板里 {exe} 是空串
            g = str(cur.get("game") or "")
            if g.lower().endswith(".exe") and Path(g).exists():
                cur["exe"] = g
                try:
                    cur.update({k: v for k, v in detect_targets(g).items() if v})
                except Exception:
                    pass
            write_json(TARGET_JSON, cur)
            return self._json({"ok": True, "target": cur})

        if p == "/api/detect":
            game = data.get("game") or ""
            if not game or not Path(game).exists():
                return self._json({"ok": False, "error": "目录不存在"})
            return self._json({"ok": True, "found": detect_targets(game)})

        if p == "/api/pakpreview":
            pak = (data.get("pak") or "").strip().strip('"')
            if not pak or not Path(pak).exists():
                return self._json({"ok": False, "error": "pak not found"})
            aes = (data.get("aes") or "").strip()
            v = _vars()
            repak = v.get("repak") or "repak"
            base = [repak] + (["--aes-key", aes] if aes else [])
            info = _run_capture(base + ["info", pak])
            listing = _run_capture(base + ["list", pak])
            rows = [x for x in listing.splitlines() if x.strip()]
            return self._json({"ok": True, "info": info.strip(), "list": listing, "count": len(rows)})

        if p == "/api/dump7":
            # ROUND 142: 复刻 Dumper-7 Launcher —— 先建 ipc/Dumper7_<pid>.bin + gui 标志 + log，
            # 写 C:\\Dumper-7\\Dumper-7.ini 的 SDKGenerationPath，再注入内嵌 DLL 并轮询进度
            try:
                pid = int(data.get("pid") or 0)
            except Exception:
                pid = 0
            if not pid:
                return self._json({"ok": False, "error": "缺少目标进程 PID"})
            # 安全闸：默认只允许 UE 游戏进程（避免把随便什么进程打崩）
            if not data.get("force"):
                try:
                    _img = _proc_image_name(int(pid)) or ""
                except Exception:
                    _img = ""
                if not re.search(r"-Win64-(Shipping|Debug)\.exe$", _img, re.I):
                    return self._json({"ok": False,
                                       "error": "目标不是 UE 游戏进程（%s），已拦下；确认要注入请加 force" % (_img or "?" )})

            dll = str(data.get("dll") or "").strip().strip('"')
            # ROUND 305: 默认用工具箱内置的 Dumper-7.dll（就是 Launcher 里那一份），
            # 外置那些直接注入会让 UE5.7 崩
            if not dll or not os.path.isfile(dll):
                _bundled = CODE / "tools" / "Dumper-7" / "Dumper-7.dll"
                if _bundled.is_file():
                    dll = str(_bundled)
            if not dll:
                dll = str(_vars().get("dumper_dll") or "").strip()
            if not (dll and os.path.isfile(dll)):
                _bt = CODE / "tools" / "Dumper-7" / "Dumper-7.dll"
                if _bt.is_file():
                    dll = str(_bt)
            if not dll or not os.path.isfile(dll):
                return self._json({"ok": False, "error": "找不到 Dumper-7.dll：" + (dll or "(未设置)")})
            _d7out = str(data.get("outdir") or "").strip().strip('"')
            if not _d7out:
                _cfg7 = read_json(SETTINGS_JSON, {}) or {}
                _d7out = str(_cfg7.get("dump_outdir") or _cfg7.get("outdir") or _cfg7.get("mapping_dir") or "").strip()
            outdir = _d7out or str(Path.home() / "Dumper-7")
            job_id = uuid.uuid4().hex[:12]
            job = {"id": job_id, "lines": ["$ dumper7 pid=%d" % pid], "done": False, "rc": None,
                   "proc": None, "t0": time.time(), "cmd": "dumper7"}
            try:
                standalone = bool(data.get("standalone"))
                if standalone:
                    # 只写 ini，不建 ipc/flag（让 DLL 走“无 launcher”路径）
                    paths = None
                    _d = r"C:\Dumper-7"
                    os.makedirs(_d, exist_ok=True)
                    _sleep = int(float(data.get("wait") or 0))
                    with open(os.path.join(_d, "Dumper-7.ini"), "w", encoding="utf-8", newline="\r\n") as f:
                        f.write("[Settings]\r\nSDKGenerationPath=" + outdir.replace("\\", "/") + "\r\n")
                        if _sleep > 0:
                            f.write("SleepTimeout=%d\r\n" % _sleep)
                    job["lines"].append("[dumper7] standalone（不建 ipc）")
                else:
                    paths = _d7_prepare(pid, outdir)
                    job["lines"].append("[dumper7] ipc: " + paths["ipc"])
                job["lines"].append("[dumper7] dll: " + dll)
                job["lines"].append("[dumper7] out: " + outdir)
                # ROUND 323: 起一个隐藏的 "Dumper-7 Launcher" 窗口，
                # 让 DLL 的 DetectLauncherSession() 命中，并接收 WM_COPYDATA
                try:
                    _host = D7Host(lambda _pid, _line: job["lines"].append("[dll] " + _line))
                    _host.start()
                    job["lines"].append("[dumper7] launcher-window: %s" % ("ok" if _host.hwnd else "failed"))
                    _D7_HOSTS[job_id] = _host
                except Exception as _he:
                    job["lines"].append("[dumper7] launcher-window 失败: " + str(_he))
                job["lines"].append("[dumper7] 注入结果: " + json.dumps(inject_dll(pid, dll), ensure_ascii=False))
            except Exception as exc:
                job["lines"].append("[dumper7] 准备失败: " + str(exc))
                job["done"], job["rc"] = True, 1
                JOBS[job_id] = job
                return self._json({"ok": False, "error": str(exc), "id": job_id})
            JOBS[job_id] = job
            threading.Thread(target=_d7_watch, args=(job, pid, paths, outdir), daemon=True).start()
            return self._json({"ok": True, "id": job_id})

        if p == "/api/run":
            try:
                argv, shown = build_cmd(data.get("task") or "", data.get("params") or {})
            except Exception as e:
                return self._json({"ok": False, "error": str(e)})
            job_id = uuid.uuid4().hex[:12]
            try:
                env = dict(os.environ)
                env.setdefault("PYTHONIOENCODING", "utf-8")
                env.setdefault("PYTHONUTF8", "1")
                # ROUND 101: python -u / PYTHONUNBUFFERED —— 否则长时间任务一行都不吐，
                # 界面上只看到命令行，很容易以为没跑起来
                env["PYTHONUNBUFFERED"] = "1"
                # ROUND 342: 绕签名的临时编译目录放工具箱自己的 cache/
                env["RAOSIG_CACHE"] = str(HERE / "cache")
                if argv and os.path.basename(argv[0]).lower().startswith("python") and "-u" not in argv[1:3]:
                    argv = [argv[0], "-u"] + argv[1:]
                    shown = shown.replace(argv[0] + " ", argv[0] + " -u ", 1)
                proc = subprocess.Popen(
                    argv, cwd=str(tool_dir() or HERE),
                    stdout=subprocess.PIPE, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL,
                    creationflags=CREATE_NO_WINDOW, env=env,
                )
            except Exception as e:
                return self._json({"ok": False, "error": str(e)})
            job = {"id": job_id, "lines": ["$ " + shown], "done": False, "rc": None,
                   "proc": proc, "t0": time.time(), "cmd": shown}
            # ROUND 536: loc_export 产物是 UnrealLocres 导出的 CSV，不带 BOM -> 补上
            try:
                if str(data.get("task") or "").split(":")[-1] == "loc_export" and "-o" in argv:
                    job["post_csv"] = argv[argv.index("-o") + 1]
            except Exception:
                pass
            JOBS[job_id] = job
            threading.Thread(target=_pump, args=(job, proc), daemon=True).start()
            return self._json({"ok": True, "id": job_id, "cmd": shown})

        if p == "/api/fmodel_prep":
            return self._json(fmodel_prep(data.get("game") or "", data.get("mapping") or "",
                                          data.get("aes") or "", data.get("out") or "",
                                          data.get("ue") or ""))

        if p == "/api/fmodel_detect":
            # ROUND 377b: 让 FModel 自己读一次 UE 版本：先把 UeVersion 清 0，启动 FModel，
            # 它会在加载实例后把识别到的 EGame 写回 AppSettings.json，这里轮询回读。
            _dir = (data.get("dir") or "").strip().strip('"')
            return self._json(fmodel_detect(_dir))

        # ROUND 700: 文本溯源
        if p in ("/api/textmap/screen", "/api/textmap/mem", "/api/textmap/mem_start"):
            host = self.headers.get("Host", "")
            origin = self.headers.get("Origin")
            port = self.server.server_port
            if (host not in (f"127.0.0.1:{port}", f"localhost:{port}")
                    or (origin and origin != "http://" + host)
                    or self.headers.get_content_type() != "application/json"):
                return self._json({"ok": False, "msg": "仅限本机工具箱操作"}, 403)
            try:
                if p == "/api/textmap/mem_start":
                    return self._json(textmap_mem_start(data))
                return self._json(textmap_capture(data, "mem" if p.endswith("/mem") else "screen"))
            except Exception as exc:
                _tm_log_error(exc)
                return self._json({"ok": False, "msg": "服务端异常：" + str(exc), "error": str(exc),
                                   "rows": [], "count": 0}, 500)
        if p == "/api/textmap/mem_poll":
            return self._json(textmap_mem_poll(data.get("id") or ""))
        if p == "/api/textmap/workspace" or (p == "/api/textmap/lookup" and data.get("name")):
            port = self.server.server_port
            host = self.headers.get("Host", "")
            origin = self.headers.get("Origin")
            if (host not in (f"127.0.0.1:{port}", f"localhost:{port}")
                    or (origin and origin != "http://" + host)
                    or self.headers.get_content_type() != "application/json"):
                return self._json({"ok": False, "error": "仅限本机工具箱操作"}, 403)
            try:
                library = _text_workspace()
                if data.get("name"):
                    _tm_set_active(data["name"])
                if p.endswith("/lookup"):
                    answer = textmap_lookup(data.get("text"), data.get("offset", 0), library.target(data["name"]), data.get("language") or "auto")
                else:
                    answer = library.handle(data)
            except (ValueError, OSError, TypeError, sqlite3.Error, RuntimeError) as exc:
                answer = {"ok": False, "error": str(exc)}
            return self._json(answer)
        if p == "/api/textmap/index":
            return self._json(textmap_build_index(data))
        if p == "/api/textmap/index_status":
            return self._json(textmap_index_status(data))
        if p == "/api/textmap/lookup":
            if "text" in data:
                return self._json(textmap_lookup(data["text"], data.get("offset", 0), None, data.get("language") or "auto"))
            return self._json(textmap_lookup_many(data.get("texts") or [], data.get("language") or "auto"))
        if p == "/api/textmap/fragments":
            try:
                idx = None
                if data.get("name"):
                    idx = _text_workspace().target(data["name"])
                return self._json(textmap_fragments(data.get("text") or "", data.get("language") or "auto", idx))
            except (ValueError, OSError, TypeError, sqlite3.Error, RuntimeError) as exc:
                return self._json({"ok": False, "error": str(exc)})
        if p == "/api/textmap/pin":
            try:
                return self._json(textmap_pin(data))
            except Exception as exc:
                return self._json({"ok": False, "error": "精准定位异常：" + str(exc)}, 500)
        if p == "/api/textmap/jump":
            try:
                return self._json(textmap_jump_uag(data))
            except Exception as exc:
                return self._json({"ok": False, "error": "跳转异常：" + str(exc)}, 500)
        if p == "/api/textmap/export":
            return self._json(textmap_export(data.get("rows") or [], data.get("name") or "", data.get("source") or ""))
        if p == "/api/textmap/export_txt":
            return self._json(textmap_export_txt(data))
        if p == "/api/textmap/open":
            return self._json(textmap_open(data))

        if p == "/api/openasset":
            # ROUND 111: 资产树里双击 .uasset/.umap 直接用 UAssetGUI 打开
            # ROUND 777: 先把路径洗净并解析成真实存在的绝对路径（支持带引号粘贴/混合斜杠/相对路径+dir），
            # .uexp 自动换成同名 .uasset/.umap；传给 UAssetGUI 的必须是解析成功的真实文件路径。
            raw = str(data.get("file") or "").strip()
            while len(raw) >= 2 and raw[0] == raw[-1] and raw[0] in ('"', "'"):
                raw = raw[1:-1].strip()
            raw = raw.replace("\u00a0", " ")
            d = str(data.get("dir") or "").strip()
            while len(d) >= 2 and d[0] == d[-1] and d[0] in ('"', "'"):
                d = d[1:-1].strip()
            cands = []
            def _cand(x):
                if not x:
                    return
                x = str(x).strip()
                if x and x not in cands:
                    cands.append(x)
            _cand(raw)
            _cand(raw.replace('"', "").replace("'", ""))
            if raw and d and not os.path.isabs(raw):
                _cand(os.path.join(d, raw))
            hit = ""
            for c in list(cands):
                try:
                    c2 = os.path.normpath(c.replace("/", "\\") if os.name == "nt" else c)
                except (OSError, ValueError):
                    continue
                if os.path.isfile(c2):
                    hit = c2
                    break
            if not hit:
                return self._json({"ok": False, "error": "文件不存在：" + (raw or "(空)")})
            pth = Path(os.path.abspath(hit))
            if pth.suffix.lower() == ".uexp":
                for ext in (".umap", ".uasset"):
                    c = pth.with_suffix(ext)
                    if c.is_file():
                        pth = c
                        break
            if pth.suffix.lower() not in (".uasset", ".umap"):
                return self._json({"ok": False, "error": "只有 .uasset / .umap 资产能用 UAssetGUI 打开：" + str(pth)})
            try:
                pth = pth.resolve()
            except OSError:
                pass
            f = str(pth)
            if not os.path.isfile(f):
                return self._json({"ok": False, "error": "文件不存在：" + f})
            v = _vars()
            exe = (read_json(SETTINGS_JSON, {}) or {}).get("uasset") or v.get("uasset") or ""
            exe = str(exe).strip().strip('"')
            if not exe or not os.path.exists(exe):
                return self._json({"ok": False, "error": "找不到 UAssetGUI：" + (exe or "(未设置)")})
            argv = [exe, f]
            # ROUND 735: UAssetGUI 命令行 = <file> <engine version|UNKNOWN> <mappings 名>。
            # 旧代码把 usmap 路径塞给第 2 位（版本位）→ 解析成 UNKNOWN 且无 mapping → "No mapping"。
            # 现在：把 .usmap 复制进 UAssetGUI 的 Mappings 目录，传文件名（无扩展名），版本位传 UNKNOWN 让它按 mapping 自动定版本。
            maps = v.get("uasset_mapping") or v.get("mapping") or ""
            maps = str(maps).strip().strip('"')
            if maps and os.path.isfile(maps):
                _mname = _uag_install_mapping(exe, maps)
                if _mname:
                    _uag_set_preferred(exe, _mname)
                    argv += ["UNKNOWN", _mname]
            try:
                subprocess.Popen(
                    argv, cwd=str(Path(exe).parent),
                    stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                    creationflags=DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP,
                )
            except Exception as e:
                return self._json({"ok": False, "error": "启动失败：%s" % e})
            return self._json({"ok": True, "cmd": " ".join(argv), "file": f})

        if p == "/api/launch":
            direct = (data.get("exe") or "").strip().strip('"')
            if direct:
                # ROUND 736: 启动 UAssetGUI 前，把当前选的 .usmap 同步进它的 Mappings 目录并写成 PreferredMappings；
                # 若已有 UAssetGUI 窗口，先关掉（它退出时会用自己的旧配置覆盖 config.json）。
                try:
                    if os.path.basename(direct).lower() == "uassetgui.exe" and os.path.isfile(direct):
                        _v3 = _vars()
                        _m3 = str(_v3.get("uasset_mapping") or _v3.get("mapping") or "").strip().strip('"')
                        if _m3 and os.path.isfile(_m3):
                            _n3 = _uag_install_mapping(direct, _m3)
                            if _n3:
                                try:
                                    subprocess.run(["taskkill", "/IM", "UAssetGUI.exe", "/F"], capture_output=True, timeout=15,
                                                   creationflags=CREATE_NO_WINDOW)
                                except Exception:
                                    pass
                                _uag_set_preferred(direct, _n3)
                except Exception:
                    pass
                argv, shown = [direct], direct
            else:
                try:
                    argv, shown = build_cmd(data.get("task") or "", data.get("params") or {})
                except Exception as e:
                    return self._json({"ok": False, "error": str(e)})
            exe = argv[0]
            if not os.path.exists(exe):
                return self._json({"ok": False, "error": "找不到程序：" + exe})
            try:
                subprocess.Popen(
                    argv, cwd=str(Path(exe).parent),
                    stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                    creationflags=DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP,
                )
            except Exception as e:
                return self._json({"ok": False, "error": str(e)})
            return self._json({"ok": True, "cmd": shown})

        if p == "/api/stop":
            job = JOBS.get(data.get("id") or "")
            if job and job["proc"].poll() is None:
                job["proc"].kill()
                return self._json({"ok": True})
            return self._json({"ok": False, "error": "没有在跑的任务"})

        if p == "/api/uag":
            # ROUND 768: UAssetGUI 配置（版本 / mapping 文件）读取与替换；文本定位与资产查看共用
            _vu = _vars() or {}
            _st0 = read_json(SETTINGS_JSON, {}) or {}
            _exe = str(_st0.get("uasset") or _vu.get("uasset") or "").strip().strip('"')
            if not _exe or not os.path.isfile(_exe):
                return self._json({"ok": False, "error": "找不到 UAssetGUI：" + (_exe or "(未设置)")})
            _err = ""
            _mp = data.get("mapping")
            if _mp is not None:
                _mp = str(_mp).strip().strip('"')
                if not _mp or not os.path.isfile(_mp):
                    _err = "mapping 文件不存在：" + (_mp or "(空)")
                else:
                    _mn = _uag_install_mapping(_exe, _mp)
                    if not _mn:
                        _err = "复制 mapping 到 UAssetGUI 目录失败"
                    else:
                        _uag_set_preferred(_exe, _mn)
                        _st0["uasset_mapping"] = _mp
                        write_json(SETTINGS_JSON, _st0)
            _ver = data.get("version")
            if not _err and _ver is not None:
                _ver = str(_ver).strip()
                if _ver and _ver != _uag_get_version(_exe):
                    # UAssetGUI 退出时会用内存里的旧配置覆盖 config.json，先关掉
                    try:
                        subprocess.run(["taskkill", "/IM", "UAssetGUI.exe", "/F"], capture_output=True,
                                       timeout=15, creationflags=CREATE_NO_WINDOW)
                    except Exception:
                        pass
                    if not _uag_set_version(_exe, _ver):
                        _err = "写入 UAssetGUI 配置失败：" + _uag_config_path(_exe)
            if _err:
                return self._json({"ok": False, "error": _err})
            _st1 = read_json(SETTINGS_JSON, {}) or {}
            return self._json({"ok": True, "version": _uag_get_version(_exe),
                               "mapping": str(_st1.get("uasset_mapping") or ""),
                               "versions": _UAG_VERSIONS})

        if p == "/api/settings":
            cur = read_json(SETTINGS_JSON, {})
            for k in ("tool", "node", "pwsh", "theme", "lang", "outdir", "uasset", "fmodel", "dumper",
              "uasset_mapping", "fmodel_mapping", "fmodel_aes", "dumper_dll", "dump_out",
              "mapping_dir", "uasset_mapping_dir", "fmodel_mapping_dir",
              "dump_mapping", "dump_wait", "dump_outdir", "github_repo", "aeskey_dir",
              "fmodel_ue", "textmap_root"):
                if k in data and str(data[k]).strip():
                    cur[k] = str(data[k]).strip()
            if "dump_outdir" in data:
                cur["dump_outdir"] = str(data["dump_outdir"] or "").strip()
            if "aeskey_dir" in data and not str(data["aeskey_dir"]).strip():
                cur["aeskey_dir"] = ""
            perf = data.get("perf")
            if isinstance(perf, dict):
                merged = dict(cur.get("perf") or {})
                merged.update({k: bool(v) for k, v in perf.items() if k in ("noAnim", "gpu", "vsync")})
                if "fps" in perf:
                    try:
                        merged["fps"] = max(30, min(200, int(perf.get("fps") or 60)))
                    except Exception:
                        merged["fps"] = 60
                cur["perf"] = merged
            write_json(SETTINGS_JSON, cur)
            return self._json({"ok": True, "settings": _vars(), "saved": cur})

        if p == "/api/clearcache":
            # ROUND 46: 手动清缓存顺带清掉上次更新留下的旧资源
            try:
                cleanup_leftovers()
            except Exception:
                pass
            removed = 0
            for f in list(HERE.glob("_*")):
                try:
                    f.unlink()
                    removed += 1
                except Exception:
                    pass
            # ROUND 115: 工具箱自己的 cache 目录（拖入的临时文件都在这儿）
            removed += _clear_cache_dir()
            return self._json({"ok": True, "removed": removed, "cachedir": str(HERE / "cache"), "outdir": str(_vars().get("outdir"))})

        if p == "/api/win":
            act = str(data.get("action") or "")
            okk = bool(win_action(act, str(data.get("edge") or ""), str(data.get("gesture") or ""),
                                  data.get("anchor")))
            out = {"ok": okk, "action": act}
            return self._json(out)

        if p == "/api/link":
            url = str(data.get("url") or "").strip()
            try:
                from urllib.parse import urlparse

                u = urlparse(url)
                host = (u.hostname or "").lower()
                if u.scheme not in ("https", "http") or not (host.endswith("ifdian.net") or host.endswith("github.com") or host.endswith("objects.githubusercontent.com")):
                    return self._json({"ok": False, "error": "host not allowed"}, 400)
                os.startfile(url)
            except Exception as exc:  # noqa: BLE001
                return self._json({"ok": False, "error": str(exc)}, 500)
            return self._json({"ok": True, "url": url})

        if p == "/api/writelog":
            text = str(data.get("text") or "")
            if not text.strip():
                return self._json({"ok": False, "error": "内容为空"})
            try:
                base = Path(str((read_json(SETTINGS_JSON, {}) or {}).get("outdir") or "")).expanduser()
                if not str(base) or not base.is_absolute():
                    base = tool_dir()
                base = base / "logs"
                base.mkdir(parents=True, exist_ok=True)
                name = str(data.get("name") or "").strip()
                if not name:
                    name = "TI-log-" + time.strftime("%Y%m%d-%H%M%S") + ".txt"
                if not name.lower().endswith(".txt"):
                    name += ".txt"
                fp = base / name
                fp.write_text(text, encoding="utf-8")
                return self._json({"ok": True, "path": str(fp), "bytes": fp.stat().st_size})
            except Exception as exc:
                return self._json({"ok": False, "error": str(exc)})

        if p == "/api/open":
            what = data.get("what") or "tool"
            if what == "key":
                f = aeskey_path()
                if f.exists():
                    os.startfile(str(f))
            elif what == "url":
                # ROUND 601: AI 供应商的「去拿 Key」链接（只放行 http/https）
                u = str(data.get("url") or "").strip()
                if not u.lower().startswith(("http://", "https://")):
                    return self._json({"ok": False, "error": "只允许 http/https 链接"}, 400)
                import webbrowser
                webbrowser.open(u)
            elif what == "path":
                tgt = str(data.get("path") or "").strip()
                if not tgt:
                    return self._json({"ok": False, "error": "缺少 path"}, 400)
                tp = Path(tgt)
                if not tp.exists():
                    return self._json({"ok": False, "error": f"路径不存在：{tgt}"}, 400)
                os.startfile(str(tp))
            elif what == "app":
                os.startfile(str(HERE))
            else:
                d = tool_dir()
                if d.exists():
                    os.startfile(str(d))
            return self._json({"ok": True})

        return self._json({"ok": False, "error": "unknown endpoint"}, 404)



# ---------------- ROUND 142: Dumper-7 Launcher 等价流程 ----------------
D7_IPC_MAGIC = 0xD7717D7
D7_IPC_VER = 1
D7_IPC_FMT = "<IIIIf128s128s64s260s512sQQI16384s"
D7_IPC_SIZE = struct.calcsize(D7_IPC_FMT)
D7_STATUS = ["Idle", "Injected", "Initializing", "InitEngineCore", "InitInternal",
             "GeneratingCpp", "GeneratingMapping", "GeneratingIDA", "GeneratingDumpspace",
             "Complete", "Failed", "ProcessExited"]
D7_COMPLETE_MARKER = "[[DUMPER7_COMPLETE]]"


def _d7_roots():
    out = []
    pd = os.environ.get("ProgramData") or r"C:\ProgramData"
    out.append(os.path.join(pd, "Dumper-7"))
    la = os.environ.get("LOCALAPPDATA") or ""
    if la:
        out.append(os.path.join(la, "Dumper7"))
    out.append(r"C:\Dumper-7")
    return out


def _d7_paths(pid: int) -> dict:
    """launcher 会先建 ipc/<pid>.bin 再注入；三个候选根依次试。"""
    root = ""
    for cand in _d7_roots():
        try:
            ipc = os.path.join(cand, "ipc")
            os.makedirs(ipc, exist_ok=True)
            root = cand
            break
        except Exception:
            continue
    if not root:
        raise RuntimeError("无法创建 Dumper-7 ipc 目录")
    ipc = os.path.join(root, "ipc")
    return {
        "root": root,
        "ipc": ipc,
        "bin": os.path.join(ipc, "Dumper7_%u.bin" % pid),
        "flag": os.path.join(ipc, "gui_%u.flag" % pid),
        "log": os.path.join(ipc, "log_%u.txt" % pid),
    }


def _d7_prepare(pid: int, outdir: str) -> dict:
    paths = _d7_paths(pid)
    blob = struct.pack(
        D7_IPC_FMT, D7_IPC_MAGIC, D7_IPC_VER, pid, 0, 0.0,
        b"", b"", b"", outdir.encode("utf-8", "replace")[:259], b"", 0, 0, 0, b"")
    with open(paths["bin"], "wb") as f:
        f.write(blob)
    try:
        open(paths["flag"], "wb").close()
    except Exception:
        pass
    try:
        open(paths["log"], "a", encoding="utf-8", errors="ignore").close()
    except Exception:
        pass
    # launcher 用 NULL DACL 建这三个文件，否则游戏进程可能打不开映射
    for _f in (paths["bin"], paths["flag"], paths["log"]):
        try:
            subprocess.run(["icacls", _f, "/grant", "*S-1-1-0:(F)"],
                           capture_output=True, creationflags=CREATE_NO_WINDOW, timeout=10)
        except Exception:
            pass
    try:
        ini_dir = r"C:\Dumper-7"
        os.makedirs(ini_dir, exist_ok=True)
        _sleep = 0
        try:
            _sleep = int(float(_vars().get("dumper_wait") or 0))
        except Exception:
            _sleep = 0
        with open(os.path.join(ini_dir, "Dumper-7.ini"), "w", encoding="utf-8", newline="\r\n") as f:
            f.write("[Settings]\r\nSDKGenerationPath=" + outdir.replace("\\", "/") + "\r\n")
            if _sleep > 0:
                f.write("SleepTimeout=%d\r\n" % _sleep)
    except Exception:
        pass
    return paths


def _d7_read(paths: dict):
    if not paths:
        return None
    try:
        with open(paths["bin"], "rb") as f:
            raw = f.read(D7_IPC_SIZE)
        if len(raw) < D7_IPC_SIZE:
            return None
        vals = struct.unpack(D7_IPC_FMT, raw)
        if vals[0] != D7_IPC_MAGIC:
            return None
        def _s(b):
            return b.split(b"\x00")[0].decode("utf-8", "replace")
        st = vals[3]
        return {
            "status": st,
            "statusName": D7_STATUS[st] if 0 <= st < len(D7_STATUS) else str(st),
            "progress": vals[4],
            "phase": _s(vals[5]), "game": _s(vals[6]), "version": _s(vals[7]),
            "out": _s(vals[8]), "last": _s(vals[9]), "elapsed": vals[11], "log": _s(vals[13]),
        }
    except Exception:
        return None



class D7Host:
    """ROUND 322: 复现 Dumper-7 Launcher 的隐藏窗口（类 Dumper7Launcher / 标题 "Dumper-7 Launcher"）。
    DLL 侧 DetectLauncherSession() 靠它判定“是 launcher 注入”，并用 WM_COPYDATA 回传日志/状态。"""

    WM_COPYDATA = 0x004A
    MAGIC_LOG = 0xD7C0DE01
    MAGIC_STATUS = 0xD7C0DE02
    MAGIC_COMPLETE = 0xD7C0DE03

    def __init__(self, sink):
        self.sink = sink
        self.hwnd = 0
        self.thread = None
        self.ready = threading.Event()
        self._wndproc = None

    def start(self, timeout=3.0):
        t = threading.Thread(target=self._run, daemon=True)
        t.start()
        self.thread = t
        self.ready.wait(timeout)
        return self.hwnd

    def _run(self):
        from ctypes import wintypes
        u = ctypes.windll.user32
        k = ctypes.windll.kernel32
        WNDPROC = ctypes.WINFUNCTYPE(ctypes.c_longlong, wintypes.HWND, wintypes.UINT, ctypes.c_ulonglong, ctypes.c_longlong)
        LRESULT = ctypes.c_longlong

        class WNDCLASSW(ctypes.Structure):
            _fields_ = [("style", wintypes.UINT), ("lpfnWndProc", WNDPROC),
                        ("cbClsExtra", ctypes.c_int), ("cbWndExtra", ctypes.c_int),
                        ("hInstance", wintypes.HINSTANCE), ("hIcon", wintypes.HICON),
                        ("hCursor", wintypes.HANDLE), ("hbrBackground", wintypes.HBRUSH),
                        ("lpszMenuName", wintypes.LPCWSTR), ("lpszClassName", wintypes.LPCWSTR)]

        def _proc(hwnd, msg, wp, lp):
            try:
                if msg == self.WM_COPYDATA:
                    cds = ctypes.cast(lp, ctypes.POINTER(ctypes.c_void_p))
                    # COPYDATASTRUCT{dwData, cbData, lpData}
                    class CDS(ctypes.Structure):
                        _fields_ = [("dwData", ctypes.c_ulonglong), ("cbData", wintypes.DWORD), ("lpData", ctypes.c_void_p)]
                    c = ctypes.cast(lp, ctypes.POINTER(CDS)).contents
                    raw = ctypes.string_at(c.lpData, min(int(c.cbData), 65536))
                    self._on_packet(raw)
                    return 1
                if msg == 0x0010:  # WM_CLOSE
                    return 0
            except Exception:
                pass
            return u.DefWindowProcW(hwnd, msg, wp, lp)

        self._wndproc = WNDPROC(_proc)
        wc = WNDCLASSW()
        wc.lpfnWndProc = self._wndproc
        wc.lpszClassName = "Dumper7Launcher"
        wc.hInstance = k.GetModuleHandleW(None)
        u.RegisterClassW(ctypes.byref(wc))
        h = u.CreateWindowExW(0, "Dumper7Launcher", "Dumper-7 Launcher", 0, 0, 0, 0, 0, None, None, wc.hInstance, None)
        self.hwnd = h
        self.ready.set()
        msg = wintypes.MSG()
        while u.GetMessageW(ctypes.byref(msg), None, 0, 0) > 0:
            u.TranslateMessage(ctypes.byref(msg))
            u.DispatchMessageW(ctypes.byref(msg))
        try:
            u.DestroyWindow(h)
        except Exception:
            pass

    def _on_packet(self, raw):
        try:
            magic = struct.unpack_from("<I", raw, 0)[0]
            pid = struct.unpack_from("<I", raw, 4)[0]
            if magic == self.MAGIC_LOG:
                txt = raw[8:].split(b"\x00")[0].decode("utf-8", "replace").strip()
                if txt:
                    self.sink(pid, txt)
            elif magic == self.MAGIC_STATUS:
                st, pr = struct.unpack_from("<If", raw, 8)
                phase = raw[16:16 + 128].split(b"\x00")[0].decode("utf-8", "replace")
                self.sink(pid, "[status] %s (%d%%) %s" % (D7_STATUS[st] if 0 <= st < len(D7_STATUS) else st, int(pr), phase))
            elif magic == self.MAGIC_COMPLETE:
                out = raw[8:8 + 260].split(b"\x00")[0].decode("utf-8", "replace")
                self.sink(pid, "[complete] " + out)
        except Exception:
            pass


def _pid_alive(pid: int) -> bool:
    """ROUND 143: OpenProcess+GetExitCodeProcess（argtypes/restype 必须显式声明，wintypes 走局部 import）。"""
    try:
        from ctypes import wintypes
        k32 = ctypes.windll.kernel32
        k32.OpenProcess.restype = wintypes.HANDLE
        k32.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
        k32.GetExitCodeProcess.argtypes = [wintypes.HANDLE, ctypes.POINTER(wintypes.DWORD)]
        k32.CloseHandle.argtypes = [wintypes.HANDLE]
        h = k32.OpenProcess(0x1000, False, int(pid))
        if not h:
            return False
        code = wintypes.DWORD(0)
        ok = k32.GetExitCodeProcess(h, ctypes.byref(code))
        k32.CloseHandle(h)
        return bool(ok) and code.value == 259
    except Exception:
        return False


def _d7_out_snapshot(root: str) -> dict:
    """扫描 SDK 输出目录，返回 {"files": n, "usmap": 路径或"", "bytes": 总大小}。
    DLL 走 launcher 模式时不一定写 ipc 状态，所以用产物判断完成度。"""
    files, usmap, total = 0, "", 0
    try:
        base = Path(root)
        if not base.is_dir():
            return {"files": 0, "usmap": "", "bytes": 0}
        for cur, _dirs, names in os.walk(str(base)):
            for n in names:
                fp = os.path.join(cur, n)
                try:
                    sz = os.path.getsize(fp)
                except OSError:
                    continue
                files += 1
                total += sz
                if not usmap and n.lower().endswith(".usmap"):
                    usmap = fp
    except Exception:
        pass
    return {"files": files, "usmap": usmap, "bytes": total}


def _d7_watch(job: dict, pid: int, paths: dict, outdir: str = "") -> None:
    seen, last_msg, last_status = 0, "", None
    _snap_prev, _snap_same, _out_root = None, 0, ""
    _stdalone = (paths is None)
    _outlog = str(outdir or "")
    if not _outlog:
        try:
            _outlog = str(_d7_last_outdir or "")
        except Exception:
            _outlog = ""
    deadline = time.time() + 900
    while time.time() < deadline:
        if not _pid_alive(pid):
            with LOCK:
                job["lines"].append("[dumper7] 目标进程已退出")
                job["done"], job["rc"] = True, 1
                try:
                    _h = _D7_HOSTS.pop(job.get("id") or "", None)
                    if _h and _h.hwnd:
                        import ctypes as _ct
                        _ct.windll.user32.PostMessageW(_h.hwnd, 0x0010, 0, 0)
                except Exception:
                    pass
            return
        # 产物侧判定：DLL 不写 ipc 时靠目录增长/稳定来收尾
        try:
            _root = _outlog or (str(_d7_last_outdir) if _d7_last_outdir else "")
        except Exception:
            _root = ""
        if _root:
            snap = _d7_out_snapshot(_root)
            if snap["files"] != (_snap_prev or {}).get("files"):
                _snap_same = 0
                if snap["files"]:
                    with LOCK:
                        job["lines"].append("[dumper7] 产出 %d 个文件%s" % (
                            snap["files"], ("，mapping: " + os.path.basename(snap["usmap"])) if snap["usmap"] else ""))
            else:
                _snap_same += 1
            _snap_prev = snap
            if snap["files"] and snap["usmap"] and _snap_same >= 2:
                with LOCK:
                    job["lines"].append("[dumper7] 完成：%d 个文件，mapping 已生成" % snap["files"])
                    job["lines"].append("[dumper7] " + snap["usmap"])
                    job["done"], job["rc"] = True, 0
                return
        info = _d7_read(paths)
        if info:
            if info["status"] == 0:
                idle_start = job.setdefault("_idle", time.time())
                if time.time() - idle_start > 90 and not info.get("log"):
                    with LOCK:
                        job["lines"].append("[dumper7] 90 秒没有任何进度（可能不是 UE 游戏，或 DLL 没起来）")
                        job["done"], job["rc"] = True, 1
                    return
            else:
                job.pop("_idle", None)
            if info["status"] != last_status:
                last_status = info["status"]
                with LOCK:
                    job["lines"].append("[dumper7] %s%s" % (
                        info["statusName"], (" · " + info["phase"]) if info["phase"] else ""))
            text = info["log"] or ""
            if len(text) > seen:
                with LOCK:
                    for ln in text[seen:].splitlines():
                        if ln.strip():
                            job["lines"].append(ln.rstrip())
                seen = len(text)
            if info["last"] and info["last"] != last_msg:
                last_msg = info["last"]
                with LOCK:
                    job["lines"].append("[dumper7] " + last_msg)
            if info["status"] == 9:
                with LOCK:
                    job["lines"].append("[dumper7] 完成：%s" % (info["out"] or ""))
                    job["done"], job["rc"] = True, 0
                return
            if info["status"] in (10, 11):
                with LOCK:
                    job["lines"].append("[dumper7] 状态 %s，结束" % info["statusName"])
                    job["done"], job["rc"] = True, 1
                return
        try:
            with open(paths["log"], "r", encoding="utf-8", errors="replace") as f:
                lines = f.readlines()
            if len(lines) > job.get("_seen", 0):
                with LOCK:
                    for ln in lines[job.get("_seen", 0):]:
                        job["lines"].append(ln.rstrip())
                job["_seen"] = len(lines)
                if any(D7_COMPLETE_MARKER in ln for ln in lines):
                    with LOCK:
                        job["lines"].append("[dumper7] 检测到完成标记")
                        job["done"], job["rc"] = True, 0
                    return
        except Exception:
            pass
        time.sleep(0.4)
    with LOCK:
        job["lines"].append("[dumper7] 超时（15 分钟）")
        job["done"], job["rc"] = True, 1


def pick_port(start=8777, tries=40, wait_pref=8.0) -> int:
    """ROUND 47: 更新重启时旧进程可能还没完全退出，先在首选端口上等一小会儿，
    这样新版仍旧开在 8777，而不是漂到 8778 变成两个实例。"""
    deadline = time.time() + max(0.0, float(wait_pref))
    while True:
        with socket.socket() as s:
            if s.connect_ex(("127.0.0.1", start)) != 0:
                return start
        if time.time() >= deadline:
            break
        time.sleep(0.25)
    for p in range(start, start + tries):
        with socket.socket() as s:
            if s.connect_ex(("127.0.0.1", p)) != 0:
                return p
    return start


def cleanup_leftovers():
    """ROUND 46: 清掉更新留下的旧资源（<exe>.old 与临时解压目录）。
    .new.exe 是「已下载待安装」的新版本，绝对不在这里删。
    刚换完 exe 时旧进程/引导器可能还捏着 .old 的句柄，所以多次重试。"""
    removed = []
    targets = []
    try:
        for name in os.listdir(HERE):
            if name.lower().endswith(".old"):
                targets.append(os.path.join(str(HERE), name))
    except Exception:
        pass
    try:
        tmp_root = tempfile.gettempdir()
        for name in os.listdir(tmp_root):
            if name.startswith("tiupd_"):
                targets.append(os.path.join(tmp_root, name))
    except Exception:
        pass
    for fp in targets:
        for _ in range(3):
            try:
                if os.path.isdir(fp):
                    shutil.rmtree(fp)
                else:
                    os.remove(fp)
                removed.append(os.path.basename(fp))
                break
            except Exception:
                time.sleep(0.6)
    return removed


def schedule_cleanup(delay=5.0, tries=12):
    """起一个后台线程，稍后再清一遍（给旧进程/引导器留释放句柄的时间）。"""
    def _run():
        time.sleep(delay)
        for _ in range(tries):
            try:
                left = [n for n in os.listdir(HERE) if n.lower().endswith(".old")]
            except Exception:
                left = []
            if not left:
                return
            cleanup_leftovers()
            time.sleep(3.0)
    try:
        threading.Thread(target=_run, daemon=True).start()
    except Exception:
        pass


def _finish_update_ps1(target, old_path, pid):
    """写一个延迟收尾脚本：等旧进程退出 -> 启动新版 -> 删掉旧 exe 与临时目录。"""
    log_path = os.path.join(tempfile.gettempdir(), "ti_update.log")
    ps_path = os.path.join(tempfile.gettempdir(), "ti_finish_update.ps1")
    src = (
        "$ErrorActionPreference='SilentlyContinue'\n"
        "function L($m){ Add-Content -LiteralPath '__LOG__' -Value ((Get-Date -Format 'HH:mm:ss') + ' ' + $m) -Encoding UTF8 }\n"
        "L 'finish start oldpid=__PID__'\n"
        "for($i=0;$i -lt 100;$i++){ if(-not (Get-Process -Id __PID__ -ErrorAction SilentlyContinue)){ break }; Start-Sleep -Milliseconds 250 }\n"
        "L 'old process gone'\n"
        "Start-Sleep -Milliseconds 300\n"
        "Start-Process -FilePath '__TARGET__' -WorkingDirectory '__DIR__'\n"
        "L 'new process started'\n"
        "Start-Sleep -Milliseconds 1500\n"
        "if(Test-Path -LiteralPath '__OLD__'){ Remove-Item -LiteralPath '__OLD__' -Force; L 'old exe removed' }\n"
        "Get-ChildItem -LiteralPath $env:TEMP -Filter 'tiupd_*' -Directory | Remove-Item -Recurse -Force\n"
        "L 'cleanup done'\n"
    )
    src = (src.replace("__LOG__", log_path.replace("\\", "\\\\"))
              .replace("__PID__", str(pid))
              .replace("__TARGET__", target.replace("'", "''"))
              .replace("__DIR__", (os.path.dirname(target) or "").replace("'", "''"))
              .replace("__OLD__", old_path.replace("'", "''")))
    try:
        with open(ps_path, "w", encoding="utf-8-sig", newline="\r\n") as f:
            f.write(src)
    except Exception:
        return None
    return ps_path


def _finish_bat(target, old_path, pid):
    """ROUND 52: 离线升级批处理。
    1) 先等一会儿（旧进程退出、引导器放手）
    2) 重试「旧 exe -> .old」，直到成功或超时
    3) 把 .new.exe 顶上去，启动，删 .old，自删
    换不上就退而求其次：把旧 exe 起起来，至少程序还能用（.new.exe 留着下次再试）。
    """
    staged = _new_version_paths()[1]
    t, o, n = target, old_path, staged
    lines = [
        "@echo off",
        "setlocal enabledelayedexpansion",
        "ping -n 8 127.0.0.1 >nul",
        "set /a tries=0",
        ":retry",
        "if exist \"%s\" if exist \"%s\" del /f /q \"%s\" >nul 2>&1" % (t, o, o),
        "if exist \"%s\" move /y \"%s\" \"%s\" >nul 2>&1" % (t, t, o),
        "if exist \"%s\" (" % t,
        "  set /a tries+=1",
        "  if !tries! GEQ 40 goto giveup",
        "  ping -n 2 127.0.0.1 >nul",
        "  goto retry",
        ")",
        "if exist \"%s\" move /y \"%s\" \"%s\" >nul 2>&1" % (n, n, t),
        "set _PYI_APPLICATION_HOME_DIR=",
        "set _MEIPASS2=",
        "set _PYI_ARCHIVE_FILE=",
        "if exist \"%s\" start \"\" \"%s\"" % (t, t),
        "ping -n 6 127.0.0.1 >nul",
        "if exist \"%s\" del /f /q \"%s\" >nul 2>&1" % (o, o),
        "goto done",
        ":giveup",
        "if exist \"%s\" start \"\" \"%s\"" % (t, t),
        ":done",
        "del /f /q \"%~f0\" >nul 2>&1",
    ]
    try:
        with open(os.path.join(tempfile.gettempdir(), "ti_finish.bat"), "w",
                  encoding="mbcs", newline="\r\n") as f:
            f.write("\r\n".join(lines) + "\r\n")
        return os.path.join(tempfile.gettempdir(), "ti_finish.bat")
    except Exception:
        return ""


def _run_finish_bat(bat):
    """分离启动批处理（旧进程随后自己退出，退不掉会被批处理 taskkill）。"""
    if not bat:
        return False
    try:
        flags = (getattr(subprocess, "DETACHED_PROCESS", 0)
                 | getattr(subprocess, "CREATE_NO_WINDOW", 0)
                 | getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0))
        subprocess.Popen(["cmd.exe", "/c", bat], close_fds=True, creationflags=flags,
                         stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        return True
    except Exception:
        return False


def _spawn_finisher(target, old_path):
    """后台拉起收尾脚本（旧进程随后自行退出）。"""
    ps1 = _finish_update_ps1(target, old_path, os.getpid())
    if not ps1:
        return False
    try:
        subprocess.Popen(
            ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden", "-File", ps1],
            creationflags=getattr(subprocess, "DETACHED_PROCESS", 0) | getattr(subprocess, "CREATE_NO_WINDOW", 0),
            close_fds=True,
        )
        return True
    except Exception:
        return False


def swap_and_restart(target, staged):
    """ROUND 51: 只在文件层面确认新包已就位，真正换名交给批处理（此时进程已退出）。"""
    try:
        with open(os.path.join(tempfile.gettempdir(), "ti_update.log"), "a", encoding="utf-8") as f:
            f.write("[inproc] hand over to bat: staged=%r\n" % (staged,))
    except Exception:
        pass
    return os.path.isfile(staged) and os.path.getsize(staged) > 2 * 1024 * 1024


def _exec_self(target):
    """把当前进程换成新 exe（同一端口会被释放，新进程重新 bind）。"""
    try:
        os.execv(target, [target])
    except Exception as e:
        try:
            with open(os.path.join(tempfile.gettempdir(), "ti_update.log"), "a", encoding="utf-8") as f:
                f.write("[inproc] execv failed: %r\n" % (e,))
        except Exception:
            pass
        return False
    return True


def _restart_via_bat(target, old_path):
    """ROUND 51: 起批处理，然后本进程立刻退出；剩下的换文件/启动/清理全由批处理做。"""
    bat = _finish_bat(target, old_path, os.getpid())
    ok = _run_finish_bat(bat)
    try:
        with open(os.path.join(tempfile.gettempdir(), "ti_update.log"), "a", encoding="utf-8") as f:
            f.write("[inproc] bat=%s spawned=%s pid=%s\n" % (bat, ok, os.getpid()))
    except Exception:
        pass
    try:
        os._exit(0)
    except Exception:
        return


def apply_pending_update():
    """Apply a verified, previously deferred installer on desktop and server startup."""
    return _updater.startup()


# ===================== ROUND 700: 文本溯源 =====================
TM_DIR = HERE / "cache" / "textmap"
TM_INDEX = TM_DIR / "index.jsonl"

# ===================== ROUND 763: 索引按游戏名存放在 indexes/<游戏名>/ =====================
TM_INDEXES = DATA / "indexes"
_TM_ACTIVE = {"name": "", "migrated": False}


def _tm_guess_name(source: str) -> str:
    """按来源路径推断游戏名（目录末尾 Content/Exports/Paks 取上一级；*.pak 去掉扩展名与平台后缀）。"""
    p = str(source or "").strip().strip('"').rstrip("\\/")
    parts = [x for x in re.split(r"[\\/]+", p) if x]
    if not parts:
        return ""
    base = parts[-1]
    if base.lower().endswith(".pak"):
        base = re.sub(r"\.pak$", "", base, flags=re.I)
        base = re.sub(r"[-_](?:windows|win64|windowsnoeditor)$", "", base, flags=re.I)
    elif base.lower() in ("content", "exports", "paks", "binaries", "win64") and len(parts) >= 2:
        base = parts[-2]
    base = re.sub(r"[^\w ()（）.\-]", "_", base).strip(" .")
    return base[:64] or ""


def _tm_strip_locres_offsets(dest: Path) -> None:
    """迁移旧索引后去掉 kind=locres 的偏移行（locres 由独立功能查看，不参与本地文本定位）。"""
    jsonl, dbp = dest / "index.jsonl", dest / "index.sqlite3"
    if not (jsonl.is_file() and dbp.is_file()):
        return
    try:
        with closing(sqlite3.connect(dbp)) as db:
            if not db.execute("SELECT 1 FROM offsets LIMIT 1").fetchone():
                return
        with jsonl.open("rb") as fp:
            pending = []
            for line in fp:
                if b'"locres"' not in line:
                    continue
                try:
                    row = json.loads(line)
                except ValueError:
                    continue
                if isinstance(row, dict) and row.get("kind") == "locres":
                    pending.append((row.get("text"), fp.tell() - len(line)))
                if len(pending) >= 500:
                    with closing(sqlite3.connect(dbp)) as db:
                        db.executemany("DELETE FROM offsets WHERE text=? AND pos=?", pending)
                        db.commit()
                    pending.clear()
        if pending:
            with closing(sqlite3.connect(dbp)) as db:
                db.executemany("DELETE FROM offsets WHERE text=? AND pos=?", pending)
                db.commit()
    except (OSError, sqlite3.Error, ValueError):
        pass


def _tm_migrate_indexes() -> None:
    """一次性迁移：旧 cache/textmap/index.jsonl(+sqlite3) → HERE/indexes/<游戏名>/，旧 indexes/* 一并搬过来。"""
    if _TM_ACTIVE.get("migrated"):
        return
    _TM_ACTIVE["migrated"] = True
    try:
        legacy = TM_DIR / "index.jsonl"
        if legacy.is_file():
            name = ""
            try:
                with closing(sqlite3.connect((TM_DIR / "index.sqlite3").as_uri() + "?mode=ro", uri=True)) as db:
                    row = db.execute("SELECT root FROM source").fetchone()
                name = _tm_guess_name(row[0] if row else "") or "索引"
            except (sqlite3.Error, OSError, ValueError):
                name = "索引"
            dest = TM_INDEXES / name
            if dest.exists():
                dest = TM_INDEXES / (name + "_" + time.strftime("%m%d%H%M"))
            dest.mkdir(parents=True, exist_ok=True)
            for ext in (".jsonl", ".sqlite3"):
                src = TM_DIR / ("index" + ext)
                if src.is_file() and not (dest / ("index" + ext)).exists():
                    os.replace(src, dest / ("index" + ext))
            _tm_strip_locres_offsets(dest)
        old = TM_DIR / "indexes"
        if old.is_dir() and not old.is_symlink():
            for d in sorted(old.iterdir()):
                if d.is_dir() and not d.is_symlink() and (d / "index.jsonl").is_file() and not (TM_INDEXES / d.name).exists():
                    TM_INDEXES.mkdir(parents=True, exist_ok=True)
                    os.replace(d, TM_INDEXES / d.name)
    except OSError:
        pass


def _tm_indexes_dir() -> Path:
    _tm_migrate_indexes()
    return TM_INDEXES


def _tm_active_index() -> Path:
    root = _tm_indexes_dir()
    cur = str(_TM_ACTIVE.get("name") or "")
    if cur and (root / cur / "index.jsonl").is_file():
        return root / cur / "index.jsonl"
    try:
        for d in sorted(root.iterdir()):
            if d.is_dir() and not d.name.startswith(".") and not d.is_symlink() and (d / "index.jsonl").is_file():
                _TM_ACTIVE["name"] = d.name
                return d / "index.jsonl"
    except OSError:
        pass
    return root / "index.jsonl"


def _tm_set_active(name: str) -> None:
    if name:
        _TM_ACTIVE["name"] = str(name)




def _tm_dir() -> Path:
    TM_DIR.mkdir(parents=True, exist_ok=True)
    return TM_DIR


def _tm_outdir() -> Path:
    d = Path(str(read_json(SETTINGS_JSON, {}).get("outdir") or "") or (HERE / "output"))
    try:
        d.mkdir(parents=True, exist_ok=True)
    except Exception:
        d = HERE / "output"
    return d


def _tm_tool_dir(name: str) -> Path:
    """ROUND 821: output\\<name>\\ 子目录（名称改英文：local_text_locate / proc_text_locate）。"""
    d = _tm_outdir() / name
    try:
        d.mkdir(parents=True, exist_ok=True)
    except Exception:
        pass
    return d


_TM_BUILD_LOCK = threading.Lock()
_TM_CAPTURE_LOCK = threading.Lock()
_TM_INDEX_JOB_LOCK = threading.Lock()
_TM_INDEX_JOB = {"state": "idle", "lines": [], "seq": 0, "first": 0, "result": None}


def _tm_processes():
    """复用 DUMP 的进程列表，仅给游戏候选项补窗口标题。"""
    from tools.LocCheck.textmap_mem import is_game
    rows = _proc_list()
    games = {r["pid"]: r for r in rows if r.get("game") or is_game(r["name"])}
    if games and os.name == "nt":
        from ctypes import wintypes as w
        user = ctypes.WinDLL("user32")
        @ctypes.WINFUNCTYPE(w.BOOL, w.HWND, w.LPARAM)
        def visit(hwnd, _):
            pid = w.DWORD()
            user.GetWindowThreadProcessId(w.HWND(hwnd), ctypes.byref(pid))
            row = games.get(pid.value)
            if row and not row.get("title") and user.IsWindowVisible(w.HWND(hwnd)):
                title = ctypes.create_unicode_buffer(512)
                if user.GetWindowTextW(w.HWND(hwnd), title, len(title)):
                    row["title"] = title.value
            return True
        user.EnumWindows(visit, 0)
    return rows


@contextmanager
def _tm_index_db(stat, index=None):
    """仅复用与当前 JSONL 文件一致的只读偏移表，不在查询路径重建索引。"""
    dbfile = (index or _tm_active_index()).with_suffix(".sqlite3")
    if not dbfile.is_file():
        yield None
        return
    with closing(sqlite3.connect(dbfile.as_uri() + "?mode=ro", uri=True)) as db:
        source = db.execute("SELECT size,mtime FROM source").fetchone()
        yield db if source == (stat.st_size, stat.st_mtime_ns) else None


def _tm_index_rows(texts=None, limit=200, index=None):
    """按原文查偏移表；无表、过期、损坏、旧版 JSONL 均回退到流式读取。"""
    index = index or _tm_active_index()
    if not index.is_file():
        return
    wanted = set(texts) if texts is not None else None
    if wanted is not None and (not wanted or (limit is not None and limit <= 0)):
        return
    with index.open("rb") as src:
        counts = {}
        resume = 0
        if wanted is not None:
            try:
                with _tm_index_db(os.fstat(src.fileno()), index) as db:
                    if db is not None:
                        # 单原文详情流式遍历，无需先创建所有偏移的副本。
                        sql = "SELECT pos FROM offsets WHERE text=? ORDER BY pos LIMIT ?"
                        cap = -1 if limit is None else limit
                        if len(wanted) == 1:
                            offsets = (p for p, in db.execute(sql, (next(iter(wanted)), cap)))
                        else:
                            offsets = sorted(p for t in wanted for p, in db.execute(sql, (t, cap)))
                        for pos in offsets:
                            if not isinstance(pos, int) or pos < resume:
                                raise ValueError("索引偏移无效")
                            src.seek(pos)
                            row = json.loads(src.readline())
                            text = row.get("text") if isinstance(row, dict) else None
                            if not isinstance(text, str) or text not in wanted:
                                raise ValueError("索引偏移与原文不符")
                            resume = src.tell()
                            if row.get("kind") == "locres":
                                continue
                            counts[text] = counts.get(text, 0) + 1
                            yield row
                        return
            except (sqlite3.Error, ValueError, OSError):
                # 按文件顺序继续，避免偏移表中途损坏时重复返回已展示的记录。
                src.seek(resume)
        remaining = None if wanted is None else {
            t for t in wanted if limit is None or counts.get(t, 0) < limit
        }
        if remaining is not None and not remaining:
            return
        for line in src:
            try:
                row = json.loads(line)
                t = row.get("text")
            except (ValueError, AttributeError):
                continue
            if not isinstance(t, str) or row.get("kind") == "locres":
                continue
            if remaining is not None:
                if t not in remaining:
                    continue
                counts[t] = counts.get(t, 0) + 1
                if limit is not None and counts[t] >= limit:
                    remaining.remove(t)
            yield row
            if remaining is not None and not remaining:
                break


def _tm_hit(row):
    hit = {k: row.get(k) or "" for k in ("pkg", "obj", "kind", "file", "key")}
    if row.get("pak"):
        hit.update(pak=row["pak"], entry=hit["file"])
    return hit


_TM_PIN_LOCK = threading.Lock()
_PIN_VER_FALLBACK = ["VER_UE5_4", "VER_UE5_5", "VER_UE5_3", "VER_UE5_2", "VER_UE5_1", "VER_UE5_0",
                     "VER_UE4_27", "VER_UE4_26", "VER_UE4_25"]


def _uag_config_version(exe: str) -> str:
    # ROUND 737: 读 UAssetGUI 配置里的 PreferredVersion（如 5.4）→ VER_UE5_4
    try:
        maps_dir = _uag_mappings_dir(exe)
        cfg = os.path.join(os.path.dirname(maps_dir), "config.json")
        data = read_json(Path(cfg), {}) or {}
        v = str(data.get("PreferredVersion") or "").strip()
        if not v:
            return ""
        if v.upper().startswith("VER_"):
            return v
        if "." in v:
            return "VER_UE" + v.replace(".", "_")
        return v
    except Exception:
        return ""


def _pin_byte_offsets(files, text, ci=False):
    pats = []
    try:
        pats.append(("utf-8", text.encode("utf-8")))
    except Exception:
        pass
    try:
        pats.append(("utf-16-le", text.encode("utf-16-le")))
    except Exception:
        pass
    if not pats:
        return []
    chunk = 8 * 1024 * 1024
    keep = max(len(p) for _, p in pats) - 1
    out = []
    for fp in files:
        if len(out) >= 8:
            break
        try:
            if not fp.is_file() or fp.stat().st_size > 2 * 1024 * 1024 * 1024:
                continue
            with fp.open("rb") as fh:
                base = 0
                tail = b""
                while len(out) < 8:
                    buf = fh.read(chunk)
                    if not buf:
                        break
                    data = tail + buf
                    origin = base - len(tail)
                    first = len(tail) if base else 0
                    hay = data.lower() if ci else data
                    for enc, pat in pats:
                        if ci:
                            pat = pat.lower()
                        pos = hay.find(pat, first)
                        while pos >= 0 and len(out) < 8:
                            out.append({"file": fp.name, "offset": origin + pos, "enc": enc})
                            pos = hay.find(pat, pos + 1)
                    base += len(buf)
                    tail = data[-keep:] if keep else b""
        except OSError:
            continue
    return out


def _pin_walk(node, trail, out, text, limit=60, depth=0, ci=False):
    if depth > 32 or len(out) >= limit:
        return
    if isinstance(node, str):
        if text in node or (ci and text.lower() in node.lower()):
            out.append((".".join(trail), node[:600]))
        return
    if isinstance(node, dict):
        nm = node.get("Name")
        named = isinstance(nm, str) and "$type" in node
        t2 = trail + [nm] if named else trail
        for k, v in node.items():
            if len(out) >= limit:
                return
            if named and k in ("Name", "$type"):
                continue
            if k in ("Extras", "ObjectGuid", "PackageGuid"):
                continue
            if k == "Value":
                _pin_walk(v, t2, out, text, limit, depth + 1, ci)
            elif k == "Data":
                _pin_walk(v, t2 + ["Data"], out, text, limit, depth + 1, ci)
            else:
                _pin_walk(v, t2, out, text, limit, depth + 1, ci)
        return
    if isinstance(node, list):
        for i, v in enumerate(node):
            if len(out) >= limit:
                return
            _pin_walk(v, trail[:-1] + [trail[-1] + "[%d]" % i] if trail else ["[%d]" % i],
                      out, text, limit, depth + 1, ci)


def textmap_pin(data: dict) -> dict:
    if isinstance(data, dict) and data.get("pak"):
        import ti_pak_index as pak
        try:
            return pak.pin(data, pak.repak_exe(CODE, BUNDLE), _tm_dir() / "pin", textmap_pin)
        except pak.PakError as exc:
            return {"ok": False, "error": str(exc)}
        except Exception as exc:
            return {"ok": False, "error": "无法读取或定位包内资产 (" + type(exc).__name__ + ")"}
    # ROUND 737: 精准定位——UAssetGUI tojson 后找出原文所在 Export / 对象 / 类 / 属性路径
    t0 = time.time()
    text = data.get("text") if isinstance(data, dict) else ""
    path = data.get("path") if isinstance(data, dict) else ""
    if not isinstance(text, str) or not text.strip():
        return {"ok": False, "error": "缺少要定位的原文"}
    if not isinstance(path, str) or not path.strip():
        return {"ok": False, "error": "缺少资产路径"}
    p = Path(path.strip().strip('"'))
    if p.suffix.lower() == ".uexp":
        for ext in (".umap", ".uasset"):
            c = p.with_suffix(ext)
            if c.is_file():
                p = c
                break
    if not p.is_file():
        return {"ok": False, "error": "资产文件不存在：" + str(p)}
    if p.suffix.lower() not in (".uasset", ".umap"):
        return {"ok": False, "error": "只有 .uasset / .umap 资产能精准定位"}
    v = _vars() or {}
    st = read_json(SETTINGS_JSON, {}) or {}
    exe = str(st.get("uasset") or v.get("uasset") or "").strip().strip('"')
    if not exe or not os.path.isfile(exe):
        return {"ok": False, "error": "找不到 UAssetGUI：" + (exe or "(未设置)")}
    maps = str(v.get("uasset_mapping") or v.get("mapping") or "").strip().strip('"')
    margs = []
    if maps and os.path.isfile(maps):
        mname = _uag_install_mapping(exe, maps)
        margs = [mname] if mname else [maps]
    outdir = _tm_dir() / "pin"
    try:
        outdir.mkdir(parents=True, exist_ok=True)
    except OSError:
        pass
    out = outdir / ("pin_%s_%d.json" % (p.stem[:24], os.getpid()))
    vers = []
    pref = _uag_config_version(exe)
    if pref:
        vers.append(pref)
    vers += [x for x in _PIN_VER_FALLBACK if x not in vers]
    cflags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    got = False
    last_err = ""
    try:
        with _TM_PIN_LOCK:
            for ver in (vers if margs else vers[:3]):
                try:
                    out.unlink(missing_ok=True)
                except OSError:
                    pass
                try:
                    subprocess.run([exe, "tojson", str(p), str(out), ver] + margs,
                                   cwd=str(Path(exe).parent), capture_output=True, timeout=300,
                                   creationflags=cflags)
                except subprocess.TimeoutExpired:
                    last_err = "UAssetGUI 解析超时"
                    continue
                if out.is_file() and out.stat().st_size > 0:
                    got = True
                    break
                last_err = "UAssetGUI 解析失败（版本 %s）" % ver
            if not got:
                return {"ok": False, "error": last_err or "UAssetGUI 未能解析该资产"}
            try:
                with out.open("r", encoding="utf-8", errors="replace") as fh:
                    asset = json.load(fh)
            except Exception as e:
                return {"ok": False, "error": "解析 JSON 失败：" + str(e)}
            finally:
                try:
                    out.unlink(missing_ok=True)
                except OSError:
                    pass
        exports = asset.get("Exports") or []
        imports = asset.get("Imports") or []

        def _cls(ci):
            try:
                ci = int(ci)
            except (TypeError, ValueError):
                return ""
            if ci < 0:
                i = -ci - 1
                if 0 <= i < len(imports) and isinstance(imports[i], dict):
                    return str(imports[i].get("ClassName") or imports[i].get("ObjectName") or "")
            elif ci > 0:
                i = ci - 1
                if i < len(exports) and isinstance(exports[i], dict):
                    return str(exports[i].get("ObjectName") or "")
            return ""

        hits, total = [], 0
        # ROUND 745: 精确大小写没命中时再按大小写不敏感走一遍（UI 显示 UNDRESS、资产里存 Undress）
        # ROUND 746: 两遍都跑并去重，避免精确遍只命中了包含关系的另一个串（如 REPAIR_UNDRESS）就停
        _seen = set()
        for _ci in (False, True):
            for i, e in enumerate(exports):
                if not isinstance(e, dict):
                    continue
                acc = []
                _pin_walk(e.get("Data"), ["Data"], acc, text, ci=_ci)
                _pin_walk(e.get("ScriptBytecode"), ["ScriptBytecode"], acc, text, ci=_ci)
                for pth, val in acc:
                    key = (i + 1, pth)
                    if key in _seen:
                        continue
                    _seen.add(key)
                    total += 1
                    if total <= 60:
                        hits.append({
                            "export": i + 1,
                            "object": str(e.get("ObjectName") or ""),
                            "class": _cls(e.get("ClassIndex")),
                            "path": pth,
                            "value": val,
                            "offset": int(e.get("SerialOffset") or 0),
                        })
        offsets = _pin_byte_offsets([p, p.with_suffix(".uexp")], text)
        if total:
            _more = _pin_byte_offsets([p, p.with_suffix(".uexp")], text, True)
            _have = {(o.get("file"), o.get("offset")) for o in offsets}
            for o in _more:
                if (o.get("file"), o.get("offset")) not in _have:
                    offsets.append(o); _have.add((o.get("file"), o.get("offset")))
            if len(offsets) > 8:
                offsets = offsets[:8]
        return {"ok": True, "file": str(p), "hits": hits, "total": total,
                "offsets": offsets, "seconds": round(time.time() - t0, 1)}
    finally:
        try:
            out.unlink(missing_ok=True)
        except OSError:
            pass


def textmap_jump_uag(data: dict) -> dict:
    """ROUND 747: one-click jump — open UAssetGUI with the asset, then run tools/LocCheck/uag_jump.ps1
    (UI Automation) to expand Export N, select the ScriptBytecode node and scroll the JSON view to
    the located text."""
    path = str((data or {}).get("file") or "").strip().strip('"')
    pth = str((data or {}).get("path") or "") if (data or {}).get("file") else ""
    text = str((data or {}).get("text") or "")
    try:
        export = int((data or {}).get("export") or 0)
    except (TypeError, ValueError):
        export = 0
    if not path:
        return {"ok": False, "error": "缺少资产路径"}
    p = Path(path)
    if p.suffix.lower() == ".uexp":
        for ext in (".umap", ".uasset"):
            c = p.with_suffix(ext)
            if c.is_file():
                p = c
                break
    if not p.is_file():
        return {"ok": False, "error": "资产文件不存在：" + str(p)}
    if p.suffix.lower() not in (".uasset", ".umap"):
        return {"ok": False, "error": "只有 .uasset / .umap 资产能跳转"}
    v = _vars() or {}
    st = read_json(SETTINGS_JSON, {}) or {}
    exe = str(st.get("uasset") or v.get("uasset") or "").strip().strip('"')
    if not exe or not os.path.isfile(exe):
        return {"ok": False, "error": "找不到 UAssetGUI：" + (exe or "(未设置)")}
    maps = str(v.get("uasset_mapping") or v.get("mapping") or "").strip().strip('"')
    mname = ""
    if maps and os.path.isfile(maps):
        try:
            mname = _uag_install_mapping(exe, maps) or ""
        except OSError:
            mname = ""
    if mname:
        try:
            _uag_set_preferred(exe, mname)
        except OSError:
            pass
    argv = [exe, str(p)]
    if mname:
        argv += ["UNKNOWN", mname]
    try:
        proc = subprocess.Popen(
            argv, cwd=str(Path(exe).parent),
            stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            creationflags=DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP,
        )
    except Exception as exc:
        return {"ok": False, "error": "启动 UAssetGUI 失败：" + str(exc)}
    ps1 = CODE / "tools" / "LocCheck" / "uag_jump.ps1"
    if export > 0 and ps1.is_file():
        winps = os.path.join(os.environ.get("SystemRoot", r"C:\Windows"), "System32",
                             "WindowsPowerShell", "v1.0", "powershell.exe")
        jargs = [winps, "-NoProfile", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden",
                 "-File", str(ps1), "-TargetPid", str(proc.pid),
                 "-Export", str(export), "-Path", pth]
        if text:
            jargs += ["-Text", text]
        try:
            subprocess.Popen(
                jargs, cwd=str(HERE),
                stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                creationflags=CREATE_NO_WINDOW | CREATE_NEW_PROCESS_GROUP,
            )
        except Exception:
            pass
    return {"ok": True, "pid": proc.pid,
            "msg": "已打开 UAssetGUI，正在跳转到 Export %d …" % export}

def _tm_ci_texts(text: str, index=None) -> list:
    """精确原文没有命中时，按大小写不敏感找索引里的原文（如 UI 写 UNDRESS、资产里存 Undress）。"""
    try:
        with (index or _tm_active_index()).open("rb") as src:
            with _tm_index_db(os.fstat(src.fileno()), index) as db:
                if db is None:
                    return []
                pat = "%" + text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
                return [r[0] for r in db.execute(
                    "SELECT DISTINCT text FROM offsets WHERE text LIKE ? ESCAPE '\\' LIMIT 50", (pat,))]
    except (sqlite3.Error, OSError, ValueError):
        return []


_TM_TEXT_SET_CACHE = {}


def _tm_text_set(index=None) -> set:
    """ROUND 778: index.sqlite3 里全部不同原文（约 9 千条），按索引文件 size/mtime_ns 缓存。"""
    index = index or _tm_active_index()
    try:
        st = index.stat()
    except OSError:
        return set()
    key = (str(index), st.st_size, st.st_mtime_ns)
    hit = _TM_TEXT_SET_CACHE.get(key)
    if hit is not None:
        return hit
    texts = set()
    try:
        with _tm_index_db(st, index) as db:
            if db is not None:
                for (t,) in db.execute("SELECT DISTINCT text FROM offsets"):
                    if isinstance(t, str) and t:
                        texts.add(t)
    except (sqlite3.Error, OSError, ValueError):
        texts = set()
    _TM_TEXT_SET_CACHE.clear()
    _TM_TEXT_SET_CACHE[key] = texts
    return texts


def textmap_fragments(text: str, language="auto", index=None) -> dict:
    """ROUND 778: 把运行时拼接出来的整串文本切成本地索引里存在的片段（每个位置取最长匹配）。
    每段带 start/end（字符下标，前端据此按 u16=2 字节 / utf8=字节数换算地址），命中的片段给出本地出处。"""
    index = index or _tm_active_index()
    if not isinstance(text, str) or not text:
        return {"ok": False, "error": "文本为空"}
    texts = _tm_text_set(index)
    if not texts:
        return {"ok": True, "indexed": False, "fragments": [
            {"text": text, "start": 0, "end": len(text), "matched": False, "hits": [], "total": 0}]}
    try:
        from tools.LocCheck.textmap_filter import local_ok
    except Exception:
        def local_ok(*_a, **_k):
            return True
    n = len(text)
    cap = 240 if n <= 600 else 80
    lengths = sorted({len(t) for t in texts if 2 <= len(t) <= cap}, reverse=True)
    segs = []
    i = 0
    while i < n:
        found = None
        for length in lengths:
            j = i + length
            if j > n:
                continue
            chunk = text[i:j]
            if chunk in texts and local_ok(chunk, language):
                found = chunk
                break
        if found is not None:
            segs.append({"text": found, "start": i, "end": i + len(found), "matched": True, "hits": [], "total": 0})
            i += len(found)
        else:
            if segs and not segs[-1]["matched"]:
                segs[-1]["text"] += text[i]
                segs[-1]["end"] = i + 1
            else:
                segs.append({"text": text[i], "start": i, "end": i + 1, "matched": False, "hits": [], "total": 0})
            i += 1
    for seg in segs:
        if not seg["matched"]:
            continue
        res = textmap_lookup(seg["text"], 0, index, language)
        seg["total"] = res.get("total") or 0
        seg["hits"] = (res.get("hits") or [])[:6]
    return {"ok": True, "indexed": True, "fragments": segs}


def textmap_lookup(text: str, offset=0, index=None, language="auto") -> dict:
    index = index or _tm_active_index()
    if not isinstance(text, str) or not text.strip():
        return {"ok": False, "error": "文本为空"}
    try:
        from tools.LocCheck.textmap_filter import local_ok
    except Exception:
        local_ok = lambda *_: True
    try:
        offset = max(0, int(offset))
    except (TypeError, ValueError, OverflowError):
        return {"ok": False, "error": "无效的分页位置"}
    import ntpath
    seen, hits = set(), []
    limit = 200
    raw_total = 0
    ci = False
    try:
        texts = [text]
        if not any(True for _ in _tm_index_rows([text], limit=1, index=index)):
            got = _tm_ci_texts(text, index)
            if got:
                texts, ci = got, True
        for row in _tm_index_rows(texts, limit=None, index=index):
            raw_total += 1
            if not local_ok(row.get("text") or "", language or "auto"):
                continue
            file = row.get("file")
            # Windows 路径忽略斜杠与大小写差异；无文件记录保留包、对象和键的差异。
            key = ("file", ntpath.normcase(row.get("pak") or ""), ntpath.normcase(ntpath.normpath(file))) if file else (
                "asset", row.get("pkg"), row.get("obj"), row.get("key"))
            if key in seen:
                continue
            seen.add(key)
            if offset < len(seen) <= offset + limit:
                hits.append(_tm_hit(row))
    except OSError as exc:
        return {"ok": False, "error": f"索引暂时无法读取，{exc}"}
    total = len(seen)
    indexed = index.is_file()
    end = min(offset + len(hits), total)
    if not total:
        msg = "索引中没有完全相同的文本" if indexed else "请先选择解包目录并重建索引"
    elif offset:
        msg = f"共 {total} 处，已显示 {end} 处"
    elif total > limit:
        msg = f"共 {total} 处，显示前 {limit} 处"
    else:
        msg = f"命中 {total} 处"
    if ci and total:
        msg += "（按大小写不敏感匹配）"
    return {"ok": True, "text": text, "hits": hits, "index": str(index),
            "indexed": indexed, "total": total, "raw_total": raw_total, "ci": ci,
            "next": end if end < total else None, "msg": msg}


def textmap_lookup_many(texts: list, language="auto") -> dict:
    out = {t: [] for t in texts[:500] if isinstance(t, str) and t.strip()}
    try:
        from tools.LocCheck.textmap_filter import local_ok
    except Exception:
        local_ok = lambda *_: True
    for row in _tm_index_rows(out):
        if not local_ok(row.get("text") or "", language or "auto"):
            continue
        out[row["text"]].append(_tm_hit(row))
    return {"ok": True, "result": out, "indexed": _tm_active_index().is_file()}


def _tm_preferred():
    """仅在达到展示上限时使用。位表只作候选筛选，最终命中仍按原文精确校验。"""
    flags = None

    def preferred(text):
        nonlocal flags
        mask = (1 << 24) - 1
        if flags is None:
            flags = bytearray()
            try:
                with _tm_index_db(_tm_active_index().stat()) as db:
                    if db is not None:
                        flags = bytearray(mask + 1)
                        for value, in db.execute("SELECT DISTINCT text FROM offsets"):
                            h = hash(value)
                            flags[h & mask] |= 1 << ((h >> 24) & 7)
            except (sqlite3.Error, OSError):
                flags = bytearray()
        h = hash(text)
        return bool(flags and flags[h & mask] & (1 << ((h >> 24) & 7)))
    return preferred


def textmap_capture(data, mode="screen"):
    from tools.LocCheck.textmap_mem import textmap_screen_capture, textmap_mem_capture
    if not _TM_CAPTURE_LOCK.acquire(blocking=False):
        return {"ok": False, "msg": "正在抓取游戏文本，请稍候", "rows": [], "count": 0}
    try:
        matches = {}
        index_error = False

        def lookup(texts):
            nonlocal index_error
            try:
                for row in _tm_index_rows(texts, 2):
                    text = row["text"]
                    if text not in matches or matches[text].get("pkg") == "(locres)":
                        matches[text] = row
            except OSError:
                index_error = True
            return matches

        if mode == "mem":
            result = textmap_mem_capture(data.get("pid") or 0, data.get("max_mb", 2048),
                                         _tm_preferred(), data.get("language") or "auto")
            if not result["ok"]:
                return result
            rows = result["rows"]
            lookup({item["text"] for item in rows})
            for item in rows:
                hit = matches.get(item["text"], {})
                item.update({k: hit.get(k) or "" for k in ("pkg", "key", "file")})
            rows.sort(key=lambda r: not (r["pkg"] or r["key"]))
            result["indexed"] = _tm_active_index().is_file() and not index_error
            result["matched"] = len(matches)
            if index_error:
                result["msg"] += "，索引暂时无法读取"
            elif result["indexed"]:
                result["msg"] += f"，命中 {len(matches)} 种原文"
            else:
                result["msg"] += "，尚未建索引"
            return result

        result = textmap_screen_capture(data.get("pid") or 0, data.get("language", "auto"), lookup)
        if not result["ok"]:
            return result
        result["indexed"] = _tm_active_index().is_file() and not index_error
        result["matched"] = sum(bool(r["pkg"] or r["key"]) for r in result["rows"])
        if index_error:
            result["msg"] += "，索引暂时无法读取"
        elif result["count"]:
            result["msg"] += (f"，{result['matched']} 条命中索引" if result["indexed"] else "，尚未建索引")
        return result
    finally:
        _TM_CAPTURE_LOCK.release()


_TM_MEM_JOBS: dict[str, dict] = {}
_TM_MEM_LOCK = threading.Lock()


def _tm_log_error(exc):
    try:
        d = _tm_dir()
        d.mkdir(parents=True, exist_ok=True)
        import traceback
        with (d / "error.log").open("a", encoding="utf-8") as fh:
            fh.write(time.strftime("[%Y-%m-%d %H:%M:%S] ") + "".join(
                traceback.format_exception(type(exc), exc, exc.__traceback__)) + "\n")
    except Exception:
        pass


def textmap_mem_start(data):
    jid = str(data.get("id") or "").strip()
    if not jid or len(jid) > 64:
        return {"ok": False, "msg": "参数错误"}
    with _TM_MEM_LOCK:
        if jid in _TM_MEM_JOBS:
            return {"ok": True, "id": jid}
        now = time.time()
        for k in [k for k, v in _TM_MEM_JOBS.items() if now - v["t"] > 600]:
            _TM_MEM_JOBS.pop(k, None)
        job = {"t": now, "done": False, "result": None}
        _TM_MEM_JOBS[jid] = job

    def run():
        try:
            job["result"] = textmap_capture(data, "mem")
        except Exception as exc:
            _tm_log_error(exc)
            job["result"] = {"ok": False, "msg": "服务端异常：" + str(exc), "rows": [], "count": 0}
        finally:
            job["done"] = True

    threading.Thread(target=run, daemon=True, name="tm-mem").start()
    return {"ok": True, "id": jid}


def textmap_mem_poll(jid):
    jid = str(jid or "").strip()
    with _TM_MEM_LOCK:
        job = _TM_MEM_JOBS.get(jid)
    if not job:
        return {"ok": False, "state": "unknown"}
    if not job["done"]:
        return {"ok": True, "state": "running"}
    with _TM_MEM_LOCK:
        _TM_MEM_JOBS.pop(jid, None)
    res = dict(job["result"] or {})
    res["state"] = "done"
    return res


def _text_workspace():
    from ti_text_workspace import Workspace
    return Workspace(_tm_indexes_dir(), _TM_BUILD_LOCK, lambda: _tm_tool_dir("local_text_locate"), _tm_dir() / "locations.sqlite3")


def _cleanup_failed_index(target):
    """索引失败后清掉新建的空目录与临时文件，避免留下不可用的空索引。"""
    try:
        index = Path(target)
        folder = index.parent
        if not folder.is_dir() or index.is_file() or index.with_suffix(".sqlite3").is_file():
            return
        for child in list(folder.iterdir()):
            if child.is_file():
                try:
                    child.unlink()
                except OSError:
                    pass
        folder.rmdir()
    except OSError:
        pass


def _textmap_index_worker(root: str, output_index=None, language="auto") -> None:
    output_index = output_index or _tm_active_index()
    """后台建索引：实时把 textmap_index.py 的 stdout 行进 _TM_INDEX_JOB 供轮询。"""
    result = {"ok": False, "error": "索引未生成，检查 Python 运行环境"}
    try:
        log = _tm_dir() / "index.log"
        script = Path("tools/LocCheck/textmap_index.py")
        script = (CODE if (CODE / script).is_file() else (HERE if (HERE / script).is_file() else BUNDLE)) / script
        with log.open("wb") as output:
            proc = subprocess.Popen(
                [python_exe(), "-B", "-u", str(script), "--root", root,
                 "--out", str(output_index),
                 "--language", str(language or "auto")],
                cwd=str(HERE), stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                creationflags=CREATE_NO_WINDOW)
            try:
                for raw in iter(proc.stdout.readline, b""):
                    try:
                        output.write(raw)
                        output.flush()
                    except OSError:
                        pass
                    line = raw.decode("utf-8", errors="replace").rstrip("\r\n")
                    with _TM_INDEX_JOB_LOCK:
                        buf = _TM_INDEX_JOB["lines"]
                        buf.append(line)
                        _TM_INDEX_JOB["seq"] += 1
                        if len(buf) > 4000:
                            del buf[:len(buf) - 4000]
                            _TM_INDEX_JOB["first"] = _TM_INDEX_JOB["seq"] - len(buf)
                rc = proc.wait()
            finally:
                try:
                    proc.stdout.close()
                except OSError:
                    pass
        if rc != 0 or not output_index.is_file():
            tail = log.read_text("utf-8", errors="replace")[-500:]
            result = {"ok": False, "error": tail or "索引未生成，检查 Python 运行环境"}
        else:
            with closing(sqlite3.connect(output_index.with_suffix(".sqlite3"))) as db:
                n = db.execute("SELECT rows FROM source").fetchone()[0]
            result = {"ok": True, "root": root, "entries": n, "out": str(output_index), "name": output_index.parent.name}
    except Exception as exc:  # noqa: BLE001 - 后台线程必须把异常交给状态接口
        result = {"ok": False, "error": str(exc)}
    finally:
        if not result.get("ok"):
            _cleanup_failed_index(output_index)
        with _TM_INDEX_JOB_LOCK:
            _TM_INDEX_JOB["state"] = "done" if result.get("ok") else "error"
            _TM_INDEX_JOB["result"] = result
        try:
            _TM_BUILD_LOCK.release()
        except RuntimeError:
            pass


def _pak_worker(source, key, output_index=None, language="auto"):
    import ti_pak_index as pak

    def report(line):
        with _TM_INDEX_JOB_LOCK:
            job = _TM_INDEX_JOB
            job["lines"].append(line)
            job["seq"] += 1
            if len(job["lines"]) > 4000:
                del job["lines"][:-4000]
            job["first"] = job["seq"] - len(job["lines"])

    result = {"ok": False, "error": "PAK 索引中断"}
    try:
        from tools.LocCheck import textmap_index as parser
        result = pak.build(source, key, pak.repak_exe(CODE, BUNDLE), output_index or _tm_active_index(), parser, report, language)
    except pak.PakError as exc:
        result["error"] = str(exc)
    except (OSError, sqlite3.Error) as exc:
        result["error"] = "PAK 或索引文件读写失败，请检查磁盘空间、文件占用和权限 (" + type(exc).__name__ + ")"
    except Exception as exc:
        result["error"] = "PAK 索引失败，请检查内置组件和文件格式 (" + type(exc).__name__ + ")"
    finally:
        if not result["ok"]:
            report("[x] " + result["error"])
            if output_index:
                _cleanup_failed_index(output_index)
        with _TM_INDEX_JOB_LOCK:
            _TM_INDEX_JOB.update(state="done" if result["ok"] else "error", result=result)
        _TM_BUILD_LOCK.release()


def _start_pak_index(source, value, name="", language="auto", create_only=False):
    import ti_pak_index as pak
    try:
        key = pak.aes_key(value)
    except pak.PakError as exc:
        return {"ok": False, "error": str(exc)}
    if not _TM_BUILD_LOCK.acquire(blocking=False):
        return {"ok": False, "error": "正在重建索引，请勿重复提交"}
    try:
        target = _text_workspace().build_target(
            str(name or "").strip() or _tm_guess_name(source), create_only=create_only)
    except (ValueError, OSError) as exc:
        _TM_BUILD_LOCK.release()
        return {"ok": False, "error": str(exc)}
    with _TM_INDEX_JOB_LOCK:
        _TM_INDEX_JOB.update(state="running", lines=[], seq=0, first=0, result=None)
    try:
        threading.Thread(target=_pak_worker, args=(source, key, target, language), daemon=True).start()
    except RuntimeError:
        _TM_BUILD_LOCK.release()
        failure = {"ok": False, "error": "无法启动 PAK 索引任务"}
        with _TM_INDEX_JOB_LOCK:
            _TM_INDEX_JOB.update(state="error", result=failure)
        return failure
    return {"ok": True, "started": True, "running": True}


def textmap_build_index(data: dict) -> dict:
    """按输入来源选择异步索引任务，进度统一由 textmap_index_status 提供。"""
    import ti_pak_index as pak
    source = pak.source_path(data)
    if source:
        return _start_pak_index(source, data.get("aes"), data.get("name", ""),
                                data.get("language") or "auto", data.get("createOnly") is True)
    return _start_directory_index(data)


def _start_directory_index(data: dict) -> dict:
    """启动后台建索引任务（立即返回，前端轮询 /api/textmap/index_status 看进度）。"""
    root = str(data.get("root") or "").strip().strip('"')
    if not root:
        root = str((read_json(SETTINGS_JSON, {}) or {}).get("textmap_root") or "").strip()
    if not root or not Path(root).is_dir():
        return {"ok": False, "error": "请先选择解包后的 Content 或 Exports 目录"}
    if not _TM_BUILD_LOCK.acquire(blocking=False):
        return {"ok": False, "error": "正在重建索引，请勿重复提交"}
    with _TM_INDEX_JOB_LOCK:
        _TM_INDEX_JOB.update({"state": "running", "lines": [], "seq": 0, "first": 0, "result": None})
    try:
        target = _text_workspace().build_target(
            str(data.get("name") or "").strip() or _tm_guess_name(root),
            create_only=data.get("createOnly") is True)
        threading.Thread(target=_textmap_index_worker, args=(root, target, data.get("language") or "auto"), daemon=True).start()
    except (ValueError, OSError, RuntimeError) as exc:
        failure = {"ok": False, "error": str(exc)}
        with _TM_INDEX_JOB_LOCK:
            _TM_INDEX_JOB.update(state="error", result=failure)
        _TM_BUILD_LOCK.release()
        return failure
    return {"ok": True, "started": True, "running": True}


def textmap_index_status(data: dict) -> dict:
    """返回建索引进度：state=idle/running/done/error，lines 为新增日志行，seq 为总行号游标。"""
    try:
        since = max(0, int(data.get("since", 0)))
    except (TypeError, ValueError):
        since = 0
    with _TM_INDEX_JOB_LOCK:
        job = _TM_INDEX_JOB
        first = job["first"]
        lines = job["lines"][max(0, since - first):] if since < job["seq"] else []
        return {"ok": True, "pak_enabled": True, "state": job["state"], "seq": job["seq"], "first": first,
                "lines": lines, "result": job["result"]}



def textmap_export(rows: list, name: str, source: str = "") -> dict:
    if not rows:
        return {"ok": False, "error": "没有行可导出"}
    fn = Path(name).name if name else "文本溯源_" + time.strftime("%Y%m%d-%H%M%S")
    _proc = str(source) == "proc" or any(r.get("addr") or r.get("rect") for r in rows[:20])
    path = _tm_tool_dir("proc_text_locate" if _proc else "local_text_locate") / (fn if fn.lower().endswith(".csv") else fn + ".csv")
    cols = ("text", "pkg", "key", "file", "rect", "kind", "addr", "module")
    try:
        with path.open("w", encoding="utf-8-sig", newline="") as f:
            writer = csv.writer(f)
            writer.writerow(["文本", "包路径", "locres key", "文件", "窗口位置 (x,y,宽,高)", "来源", "地址", "模块偏移"])
            for row in rows:
                writer.writerow([",".join(map(str, row.get("rect") or [])) if c == "rect" else row.get(c, "") for c in cols])
        return {"ok": True, "path": str(path), "rows": len(rows)}
    except OSError as exc:
        return {"ok": False, "error": str(exc)}

def textmap_export_txt(data: dict) -> dict:
    """ROUND 744: 导出 <原文>.txt 到 <outdir>/TEXT/，含原文、数据记录、来源路径、精确位置。"""
    text = str(data.get("text") or "")
    if not text.strip():
        return {"ok": False, "error": "原文为空"}
    _sub = "proc_text_locate" if str(data.get("source")) == "proc" else "local_text_locate"
    outdir = _tm_tool_dir(_sub)
    try:
        outdir.mkdir(parents=True, exist_ok=True)
        import re as _re
        _name = _re.sub(r'[\x00-\x1f<>:"/\\|?*]+', "_", text)
        _name = " ".join(_name.split())
        _name = _name.strip().strip(".")[:80].strip().strip(".")
        if not _name or _name in (".", ".."):
            _name = "文本"
        path = outdir / (_name + ".txt")
        rows = data.get("rows") if isinstance(data.get("rows"), list) else []
        hits = data.get("hits") if isinstance(data.get("hits"), list) else []
        pins = data.get("pins") if isinstance(data.get("pins"), list) else []
        L = []
        L.append("文本溯源导出")
        L.append("导出时间：" + time.strftime("%Y-%m-%d %H:%M:%S"))
        L.append("原文：" + text)
        L.append("")
        L.append("=" * 60)
        L.append("一、数据记录（%d 条）" % len(rows))
        L.append("-" * 60)
        if not rows:
            L.append("（无：本次是按原文直接反查，不是从列表选中一行进入）")
        for i, r in enumerate(rows, 1):
            if not isinstance(r, dict):
                continue
            kind = {"screen": "画面", "u16": "UTF-16", "mem": "内存", "fstring": "FString"}.get(
                str(r.get("kind") or ""), str(r.get("kind") or ""))
            loc = []
            rect = r.get("rect") or []
            if isinstance(rect, list) and rect:
                loc.append("窗口位置 (%s)" % ", ".join(map(str, rect[:2])))
                if len(rect) >= 4:
                    loc.append("尺寸 %s × %s" % (rect[2], rect[3]))
            if r.get("addr"):
                loc.append("地址 " + str(r.get("addr")))
            if r.get("module"):
                loc.append("模块 " + str(r.get("module")))
            L.append("[%d] %s" % (i, r.get("text") or text))
            if kind or loc:
                L.append("    数据：" + " · ".join([x for x in [kind] + loc if x]))
            for k, lab in (("pkg", "包路径"), ("key", "locres key"), ("file", "文件"), ("entry", "PAK 条目")):
                if r.get(k):
                    L.append("    %s：%s" % (lab, r.get(k)))
        L.append("")
        L.append("=" * 60)
        L.append("二、来源路径（%d 处）" % len(hits))
        L.append("-" * 60)
        if not hits:
            L.append("（无：索引未命中或尚未查询）")
        for i, h in enumerate(hits, 1):
            if not isinstance(h, dict):
                continue
            L.append("[%d]" % i)
            for k, lab in (("pkg", "包路径"), ("pak", "PAK"), ("entry", "条目"), ("file", "文件"), ("key", "locres key")):
                if h.get(k):
                    L.append("    %s：%s" % (lab, h.get(k)))
        L.append("")
        L.append("=" * 60)
        L.append("三、精确位置（UAssetGUI 解析）")
        L.append("-" * 60)
        if not pins:
            L.append("（尚未精准定位：在命中条目上点「精准定位」后再导出）")
        for pz in pins:
            if not isinstance(pz, dict):
                continue
            r = pz.get("result") if isinstance(pz.get("result"), dict) else pz
            f = pz.get("file") or r.get("file") or ""
            if f:
                L.append("文件：" + str(f))
            total = r.get("total")
            if total is not None:
                L.append("共 %s 处" % total)
            for j, x in enumerate(r.get("hits") or [], 1):
                if not isinstance(x, dict):
                    continue
                L.append("  [%d] Export %s · %s%s" % (
                    j, x.get("export"), x.get("object") or "",
                    (" · " + str(x.get("class"))) if x.get("class") else ""))
                if x.get("path"):
                    L.append("      属性路径：" + str(x.get("path")))
                if x.get("value") is not None:
                    L.append("      值：" + str(x.get("value")))
                if x.get("offset") is not None:
                    try:
                        L.append("      对象序列化偏移：%d (0x%X)" % (int(x.get("offset")), int(x.get("offset"))))
                    except (TypeError, ValueError):
                        pass
            for o in (r.get("offsets") or []):
                if isinstance(o, dict):
                    try:
                        L.append("      字节位置：%s@0x%X" % (o.get("file"), int(o.get("offset"))))
                    except (TypeError, ValueError):
                        pass
            L.append("")
        with path.open("w", encoding="utf-8-sig", newline="") as _f:
            _f.write("\r\n".join(L) + "\r\n")
        return {"ok": True, "path": str(path), "rows": len(rows), "hits": len(hits), "pins": len(pins)}
    except OSError as exc:
        return {"ok": False, "error": str(exc)}


def textmap_open(data: dict) -> dict:
    p = str(data.get("path") or data.get("pkg") or "").strip().strip('"')
    if not p:
        return {"ok": False, "error": "路径为空"}
    if not os.path.exists(p):
        cand = CODE / p
        if cand.exists():
            p = str(cand)
    if not os.path.exists(p):
        return {"ok": False, "error": "找不到：" + p}
    try:
        if os.path.isdir(p):
            os.startfile(p)  # noqa: S606
        else:
            subprocess.Popen(["explorer", "/select,", p])
    except Exception as e:
        return {"ok": False, "error": str(e)}
    return {"ok": True, "path": p}


def main() -> int:
    clear_ephemeral_settings()
    cleanup_leftovers()
    schedule_cleanup(5.0, 12)
    if apply_pending_update():
        os._exit(0)
    port = pick_port()
    srv = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    print("TI工具箱  http://127.0.0.1:%d/" % port)
    srv.serve_forever()
    return 0


if __name__ == "__main__":
    sys.exit(main())
