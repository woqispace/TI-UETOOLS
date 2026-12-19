"""Allow-listed TI localization operations. Model input never selects an executable."""
from __future__ import annotations

import csv
import os
from pathlib import Path
import re
import subprocess
import threading
import time
import uuid

SCHEMAS = {
    "search_text": {"level": "read", "desc": "在导出目录的 CSV、TSV、TXT 中查找文本", "args": {"dir": "dir", "q": "str"}},
    "scan_key": {"level": "read", "desc": "列出翻译表的本地化条目键", "args": {"dir": "dir"}},
    "locres_export": {"level": "read", "desc": "导出一份新的三列翻译 CSV", "args": {"path": ".locres"}},
    "locres_import": {"level": "write", "desc": "把翻译 CSV 写回 locres", "args": {"path": ".locres", "csv": ".csv", "out": ".locres?"}},
    "pak_build": {"level": "write", "desc": "把指定目录封装为 PAK", "args": {"tree": "dir", "out": ".pak", "version": "str?"}},
}
_WRITE_LOCK = threading.Lock()
_HOME = None
_VARIABLES = None


def init(home, variables):
    global _HOME, _VARIABLES
    _HOME = home
    _VARIABLES = variables


def roots():
    options = _VARIABLES() if _VARIABLES else {}
    paths = [Path(r"E:\model"), Path(options.get("outdir") or _HOME / "output")]
    return [p.resolve() for p in paths if p.is_absolute() and p.parent != p and p.is_dir()]


def redact(text):
    return re.sub(r"(?i)(?:\bBearer\s+\S+|\bsk-[\w.-]+|(?:api[_-]?key|protectedKey)[\"'\s:=]+[^\s,}]+)",
                  "[已隐藏]", text)


def _path(raw, suffix, output=False):
    p = Path(raw)
    if (not p.is_absolute() or raw.startswith(("\\\\", "//")) or ":" in raw[2:]
            or any(part.endswith((" ", ".")) and part not in ("..", ".") for part in p.parts)):
        raise ValueError("请使用本机绝对路径")
    p = p.resolve()
    if not any(p.is_relative_to(root) for root in roots()):
        raise ValueError("路径超出允许的工作目录")
    if suffix == "dir":
        if not p.is_dir():
            raise ValueError("目录不存在")
    elif p.suffix.lower() != suffix or (not output and not p.is_file()):
        raise ValueError("未找到所需的 " + suffix + " 文件")
    if output and (not p.parent.is_dir() or p.drive.lower() == "c:" or p.is_dir()):
        raise ValueError("请指定已有的非系统盘输出目录")
    return p


def _validate(name, args):
    schema = SCHEMAS[name]["args"]
    if set(args) - set(schema):
        raise ValueError("包含未定义参数")
    values = {}
    for key, kind in schema.items():
        if key not in args and kind.endswith("?"):
            continue
        raw = args.get(key)
        if not isinstance(raw, str) or not raw.strip() or len(raw) > 1024 or "\x00" in raw:
            raise ValueError("缺少或无效的参数 " + key)
        kind = kind.rstrip("?")
        values[key] = raw if kind == "str" else _path(raw, kind, key == "out")
    if "version" in values and not re.fullmatch(r"V(?:[0-7]|8[AB]|9|10|11)", values["version"]):
        raise ValueError("无效的 PAK 版本")
    if name == "locres_import" and "out" not in values:
        src = values["path"]
        values["out"] = _path(str(src.with_name(src.stem + "_translated.locres")), ".locres", True)
    if name == "pak_build" and values["out"].is_relative_to(values["tree"]):
        raise ValueError("PAK 必须输出到打包目录之外")
    return values


def _search(args, turn, log):
    directory = args["dir"]
    query = args.get("q", "").casefold()
    hits = 0
    for file in directory.rglob("*"):
        turn.check()
        if (file.is_symlink() or file.is_junction() or not file.is_file()
                or file.suffix.lower() not in (".csv", ".tsv", ".txt")
                or not file.resolve().is_relative_to(directory)
                or re.search(r"aeskey|password|credential|secret|token", file.name, re.I)):
            continue
        if not query and file.suffix.lower() == ".txt":
            continue
        with file.open(encoding="utf-8-sig", errors="replace") as source:
            for idx, line in enumerate(source, 1):
                turn.check()
                if query:
                    if query not in line.casefold():
                        continue
                    value = line.strip()[:500]
                else:
                    if idx == 1:
                        continue
                    row = next(csv.reader([line[:4096]], delimiter="\t" if file.suffix.lower() == ".tsv" else ","), [])
                    if not row:
                        continue
                    value = row[0][:256]
                log(f"{file.relative_to(directory)}:{idx}  {value}")
                hits += 1
                if hits == 200:
                    log("已显示前 200 项")
                    return
    log(f"找到 {hits} 项")


def _command(cmd, turn, log):
    flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    # All three commands run the installed executable directly, without a shell.
    env = dict(os.environ, TEMP=str(_HOME / "cache" / "ai-runs"), TMP=str(_HOME / "cache" / "ai-runs"))
    with subprocess.Popen(cmd, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                          creationflags=flags, env=env, cwd=_HOME) as proc:
        started = time.monotonic()
        try:
            while True:
                turn.check()
                if time.monotonic() - started > 120:
                    raise ValueError("工具执行超时")
                try:
                    buf, _ = proc.communicate(timeout=.08)
                    break
                except subprocess.TimeoutExpired:
                    continue
        except BaseException:
            if proc.poll() is None:
                proc.kill()
            proc.communicate()
            raise
        try:
            text = buf.decode("utf-8-sig")
        except UnicodeDecodeError:
            text = buf.decode("mbcs" if os.name == "nt" else "utf8", "replace")
        for line in text.splitlines():
            log(line)
        if proc.returncode:
            raise ValueError(f"工具退出码 {proc.returncode}")


def _convert(name, args, turn, log, ident):
    tools = (_HOME if (_HOME / "tools").is_dir() else Path(_VARIABLES()["app"])) / "tools"
    locres = tools / "UnrealLocres" / "UnrealLocres.exe"
    if name == "locres_export":
        dest = roots()[-1] / (args["path"].stem + "_" + ident[:10] + ".csv")
        dest = _path(str(dest), ".csv", True)
    else:
        dest = args["out"]
    tmp = dest.with_name(".ti-" + ident + dest.suffix)
    try:
        if name == "locres_export":
            cmd = [locres, "export", args["path"], "-o", tmp]
        elif name == "locres_import":
            cmd = [locres, "import", args["path"], args["csv"], "-o", tmp]
        else:
            for p in args["tree"].rglob("*"):
                turn.check()
                if p.is_symlink() or p.is_junction() or not p.resolve().is_relative_to(args["tree"]):
                    raise ValueError("打包目录包含外部链接")
            cmd = [tools / "repak" / "repak.exe", "pack", args["tree"], tmp]
            if "version" in args:
                cmd.extend(["--version", args["version"]])
        _command(cmd, turn, log)
        turn.check()
        if not tmp.is_file() or not tmp.stat().st_size:
            raise ValueError("工具未生成有效输出")
        if name == "locres_export":
            tmp.rename(dest)
        else:
            os.replace(tmp, dest)
        log("输出 " + str(dest))
    finally:
        tmp.unlink(missing_ok=True)


def execute(call, level, turn):
    name = call["tool"]
    ident = uuid.uuid4().hex
    started = time.monotonic()
    lines = []
    def log(line):
        lines.append(redact(str(line)))
    result = {"tool": name, "ok": False}
    event = {"type": "tool", "name": name, "id": ident}
    try:
        if name not in SCHEMAS:
            raise ValueError("工具未列入白名单")
        write = SCHEMAS[name]["level"] == "write"
        if write and level not in ("write", "full"):
            raise ValueError("只读权限不允许写入")
        args = _validate(name, call["args"])
        event["args"] = {k: redact(str(v)) for k, v in args.items()}
        if write and level != "full" and not turn.confirm(name, event["args"]):
            raise ValueError("用户没有确认，未执行")
        turn.check()
        turn.send({"type": "state", "state": "tool"})
        turn.send({**event, "status": "run"})
        if name in ("search_text", "scan_key"):
            _search(args, turn, log)
        else:
            if write and not _WRITE_LOCK.acquire(blocking=False):
                raise ValueError("另一项写入任务正在执行")
            try:
                if _validate(name, call["args"]) != args:
                    raise ValueError("路径已变更，操作已取消")
                _convert(name, args, turn, log, ident)
            finally:
                if write:
                    _WRITE_LOCK.release()
        result["ok"] = True
    except (OSError, ValueError, subprocess.SubprocessError) as exc:
        result["error"] = redact(str(exc))
        log(result["error"])
    finally:
        path = _HOME / "cache" / "ai-runs" / (ident + ".log")
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text("\n".join(lines), encoding="utf8")
    important = [x for x in lines[:-60] if re.search(r"error|失败|traceback", x, re.I)]
    result["result"] = "\n".join(important[-6:] + lines[-60:])[-10000:]
    turn.send({**event, "status": "ok" if result["ok"] else "error",
               "tail": "\n".join(lines[-40:])[-8000:], "ms": round((time.monotonic()-started)*1000)})
    return result
