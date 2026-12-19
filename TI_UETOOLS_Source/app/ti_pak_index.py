"""Direct PAK sources for the text map. All extraction stays under the local cache."""
from __future__ import annotations

import json
import os
import re
import shutil
import sqlite3
import struct
import subprocess
import tempfile
import time
import uuid
from contextlib import closing, contextmanager
from pathlib import Path, PurePosixPath

_ASSETS = {".uasset", ".uexp", ".umap"}
_SIDECARS = _ASSETS | {".ubulk", ".uptnl"}
_LIMIT = 96 * 1024 * 1024


class PakError(Exception):
    """Only these messages are safe to return to the UI."""


def source_path(data):
    explicit = str(data.get("pak") or "").strip().strip('"')
    if explicit:
        return explicit
    path = str(data.get("root") or "").strip().strip('"')
    if path and (Path(path).suffix.lower() == ".pak" or Path(path).name.lower() == "paks"):
        return path
    return ""


def aes_key(value):
    value = str(value or "").strip()
    if not value:
        return ""
    if value[:2].lower() == "0x":
        value = value[2:]
    if not re.fullmatch(r"[0-9A-Fa-f]{64}", value):
        raise PakError("AES Key 应为 64 位十六进制，可带 0x 前缀")
    return value


def repak_exe(here, bundle):
    for base in (here, bundle):
        folder = Path(base) / "tools"
        for path in (folder / "repak" / "repak.exe", folder / "repak.exe",
                     folder / "repak" / "bin" / "repak.exe"):
            if path.is_file():
                return path
    raise PakError("未找到工具箱内置的 repak.exe，请检查 tools/repak")


def archives(path):
    p = Path(path).expanduser()
    if not p.is_absolute() or str(p).startswith(("\\\\", "//")):
        raise PakError("请选择本机的 .pak 文件或 Paks 目录")
    if p.is_file() and p.suffix.lower() == ".pak":
        if p.is_symlink():
            raise PakError("请选择实际的 PAK 文件")
        return [p.resolve()]
    if p.is_dir():
        found = sorted((f.resolve() for f in p.iterdir()
                        if f.suffix.lower() == ".pak" and f.is_file() and not f.is_symlink()),
                       key=lambda f: f.name.lower())
        if found:
            return found
    raise PakError("未找到 .pak 文件，请检查文件路径或 Paks 目录")


def member(path):
    name = str(path).replace("\\", "/")
    reserved = r"(?i)(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?"
    if not name or any(c in name for c in ':*?"<>|') or any(ord(c)<32 for c in name):
        raise PakError("PAK 包含无法安全读取的条目路径")
    for part in name.split("/"):
        if not part or part.endswith((" ", ".")) or re.fullmatch(reserved, part):
            raise PakError("PAK 包含越界或无效的条目路径")
    return name


def package_name(name):
    parts = list(PurePosixPath(name).with_suffix("").parts)
    for i, part in enumerate(parts):
        if part.lower() == "content":
            return ("/Engine/" if i and parts[i-1].lower() == "engine" else "/Game/") + "/".join(parts[i+1:])
    if parts and parts[0].lower() == "game":
        parts = parts[1:]
    return "/Game/" + "/".join(parts)


class Archive:
    def __init__(self, exe, path, key, cache):
        self.exe, self.path, self.key, self.cache = exe, path, key, cache
        self.stamp = self._stamp()
        self.entries = {}

    def _stamp(self):
        st = self.path.stat()
        return st.st_size, st.st_mtime_ns

    def run(self, *args, timeout=180):
        if self._stamp() != self.stamp:
            raise PakError(f"{self.path.name} 在读取时已变化，请重新索引")
        # Never report argv, a subprocess exception or raw stderr: repak can echo its key.
        cmd = [str(self.exe)]
        if self.key:
            cmd += ["--aes-key", "0x" + self.key]
        cmd.extend(args)
        env = dict(os.environ, TEMP=str(self.cache), TMP=str(self.cache), TMPDIR=str(self.cache))
        try:
            result = subprocess.run(cmd, cwd=self.cache, shell=False, stdin=subprocess.DEVNULL,
                                    stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=timeout, env=env,
                                    creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        except subprocess.TimeoutExpired:
            raise PakError(f"{self.path.name} 读取超时，已停止") from None
        except OSError:
            raise PakError("无法启动 repak，请检查工具和缓存目录") from None
        if result.returncode:
            err = result.stderr.decode("utf-8", "replace").lower()
            if "unexpected argument" in err or "unrecognized subcommand" in err:
                reason = "内置 repak 版本不支持按条目读取"
            elif "compression" in err or "oodle" in err:
                reason = "压缩格式不受支持，或缺少解压组件"
            elif self.key:
                reason = "无法读取，请检查 AES Key 是否正确及 PAK 版本是否受支持"
            else:
                reason = "加密包需要 AES Key，或 PAK 版本不受支持"
            raise PakError(f"{self.path.name}：{reason}")
        return result.stdout

    def catalog(self):
        try:
            listing = self.run("list", str(self.path)).decode("utf-8-sig")
        except UnicodeError:
            raise PakError(f"{self.path.name} 条目列表编码无效") from None
        for raw in listing.splitlines():
            if not raw:
                continue
            name = member(raw)
            if PurePosixPath(name).suffix.lower() not in _SIDECARS:
                continue
            normal = name.casefold()
            if normal in self.entries and self.entries[normal] != name:
                raise PakError(f"{self.path.name} 存在大小写冲突的条目")
            self.entries[normal] = name
        return self

    @contextmanager
    def extract(self, names):
        requested = [member(s) for s in names]
        if not requested or any(self.entries.get(n.casefold()) != n for n in requested):
            raise PakError("条目不在此 PAK 中，请重新索引")
        with tempfile.TemporaryDirectory(prefix="pak-", dir=self.cache) as tmp:
            dest = Path(tmp).resolve()
            files = {name: dest / name for name in requested}
            # Use a bounded list of literal names. Never pass an empty include filter.
            special = [n for n in requested if "[" in n or "]" in n]
            normal = [n for n in requested if n not in special]
            if normal:
                args = ["unpack", str(self.path), "-o", str(dest / "assets"), "-q"]
                for name in normal:
                    args.append("--include=" + name)
                self.run(*args, timeout=300)
                for name in normal:
                    files[name] = dest / "assets" / name
            for name in special:
                target = dest / "single" / name
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(self.run("get", str(self.path), "--", name))
                files[name] = target
            for name, path in files.items():
                if not path.is_file() or not path.resolve().is_relative_to(dest):
                    raise PakError(f"{self.path.name} 未能按条目读取 {name}，请核对 repak 版本")
            yield files


def batches(names):
    batch = []
    length = 0
    for name in names:
        size = len(name.encode("utf-16-le")) // 2 + 20
        if size > 18000:
            raise PakError("PAK 内部路径过长")
        if batch and (len(batch) >= 128 or length + size > 18000):
            yield batch
            batch, length = [], 0
        batch.append(name)
        length += size
    if batch:
        yield batch


def _locres_pairs(path):
    # The original CLI imports locresfmt beside its own script. Package builds
    # must be able to resolve the module without changing the global sys.path.
    from tools.LocCheck.locresfmt import Loc
    for namespace in Loc.read(path).namespaces:
        for entry in namespace.entries:
            if entry.key and entry.text:
                yield entry.text, entry.key


def rows_for(archive, names, parser, report, completed, total, language="auto"):
    """资产文本行。locres 不参与本地文本定位（由 locres 功能单独查看）。"""
    local_ok = getattr(parser, "local_ok", None) or (lambda *_: True)
    for batch in batches(names):
        with archive.extract(batch) as files:
            for name, file in files.items():
                completed += 1
                if not 0 < file.stat().st_size <= _LIMIT:
                    report("[!] 跳过空文件或超过 96 MiB 的资产 " + name)
                    continue
                blob = file.read_bytes()
                strings = parser.scan_fstrings(blob, min_len=3)
                scan_bc = getattr(parser, "scan_bytecode_strings", None)
                if scan_bc:
                    strings.extend(scan_bc(blob, min_len=3))
                if len(strings) < 3:
                    strings.extend(parser.scan_ascii_runs(blob, min_len=3))
                scan_keyed = getattr(parser, "scan_keyed_ftexts", None)
                keyed = scan_keyed(blob, min_len=3) if scan_keyed else {}
                del blob
                seen = set()
                pkg = package_name(name)
                for text in strings:
                    if text in seen or not local_ok(text, language):
                        continue
                    seen.add(text)
                    yield text, name, pkg, "fstring", keyed.get(text, "")
                for text, key in keyed.items():
                    if text in seen or not local_ok(text, language):
                        continue
                    seen.add(text)
                    yield text, name, pkg, "fstring", key
        report(f"[i] {completed}/{total} 条目")


def _publish(temp, output, dbtemp, database):
    """Keep the previous offset database available if publishing JSONL fails."""
    previous = dbtemp.with_name(dbtemp.name + ".previous")
    restore = database.is_file()
    if restore:
        try:
            os.link(database, previous)
        except OSError:
            # Filesystems without hard links can still retain a rollback copy.
            try:
                shutil.copy2(database, previous)
            except BaseException:
                previous.unlink(missing_ok=True)
                raise
    try:
        os.replace(dbtemp, database)
    except BaseException:
        previous.unlink(missing_ok=True)
        raise
    try:
        os.replace(temp, output)
    except BaseException:
        if restore:
            os.replace(previous, database)
        else:
            database.unlink(missing_ok=True)
        raise
    previous.unlink(missing_ok=True)


def build(source, key, exe, output, parser, report, language="auto"):
    started = time.monotonic()
    output.parent.mkdir(parents=True, exist_ok=True)
    cache = output.parent / "pak"
    cache.mkdir(exist_ok=True)
    plans = []
    total = 0
    for path in archives(source):
        report("[i] 正在读取 " + path.name)
        archive = Archive(exe, path, key, cache).catalog()
        names = [v for v in archive.entries.values() if PurePosixPath(v).suffix.lower() in _ASSETS]
        plans.append((archive, names))
        total += len(names)
    if not total:
        raise PakError("包中没有可索引资产，已保留原索引")
    report(f"[i] 0/{total} 条目")
    database = output.with_suffix(".sqlite3")
    tag = "." + uuid.uuid4().hex + ".tmp"
    temp = output.with_name(output.name + tag)
    dbtemp = database.with_name(database.name + tag)
    count = completed = 0
    try:
        with closing(sqlite3.connect(dbtemp)) as db:
            db.executescript("PRAGMA journal_mode=OFF; PRAGMA temp_store=MEMORY; PRAGMA cache_size=-65536;"
                             "CREATE TABLE offsets(text TEXT, pos INTEGER, PRIMARY KEY(text,pos)) WITHOUT ROWID;"
                             "CREATE TABLE source(size INTEGER,mtime INTEGER,root TEXT,rows INTEGER);")
            with temp.open("wb") as fp:
                for archive, names in plans:
                    report("[i] 当前 PAK " + archive.path.name)
                    for text, name, pkg, kind, keyref in rows_for(archive, names, parser, report, completed, total, language):
                        row = dict(text=text, file=name, pak=str(archive.path), pkg=pkg, kind=kind, key=keyref)
                        db.execute("INSERT INTO offsets VALUES (?,?)", (text, fp.tell()))
                        fp.write((json.dumps(row, ensure_ascii=False, separators=(",", ":")) + "\n").encode())
                        count += 1
                    completed += len(names)
            if count == 0:
                raise PakError("未找到可索引文本，已保留原索引")
            st = temp.stat()
            db.execute("INSERT INTO source VALUES (?,?,?,?)", (st.st_size, st.st_mtime_ns, source, count))
            db.commit()
        # Readers validate JSONL size/mtime, so replace the offsets first.
        for archive, _ in plans:
            if archive._stamp() != archive.stamp:
                raise PakError(f"{archive.path.name} 在读取时已变化，已保留原索引")
        _publish(temp, output, dbtemp, database)
    finally:
        dbtemp.unlink(missing_ok=True)
        temp.unlink(missing_ok=True)
    report(f"[ok] 写出 {count} 行，用时 {time.monotonic()-started:.1f}s")
    return dict(ok=True, entries=count, root=source, pak=source, out=str(output), name=output.parent.name)


def pin(data, exe, cache, pin_file):
    key = aes_key(data.get("aes"))
    source = Path(str(data["pak"]))
    if source.suffix.lower() != ".pak" or not source.is_absolute() or str(source).startswith(("\\\\", "//")) or not source.is_file():
        raise PakError("PAK 文件不存在或已移动")
    name = member(data.get("entry") or data.get("path") or data.get("file") or "")
    if PurePosixPath(name).suffix.lower() not in _ASSETS:
        raise PakError("仅支持定位 .uasset、.umap 和 .uexp")
    cache.mkdir(parents=True, exist_ok=True)
    archive = Archive(exe, archives(str(source))[0], key, cache).catalog()
    base = name.rsplit(".", 1)[0].casefold()
    if name.casefold() not in archive.entries:
        raise PakError("原条目已变化，请重新建立索引")
    names = [archive.entries[base + ext] for ext in sorted(_SIDECARS) if base + ext in archive.entries]
    header = next((p for p in names if p.lower().endswith((".umap", ".uasset"))), None)
    if not header:
        raise PakError("未找到同包内配套的 .umap 或 .uasset 文件")
    with archive.extract(names) as files:
        result = pin_file({"text":data.get("text"), "path":str(files[header])})
        result.update(file=name, entry=name, pak=str(source))
        for offset in result.get("offsets", []):
            if isinstance(offset, dict) and offset.get("file"):
                offset["file"] = str(PurePosixPath(name).parent / Path(offset["file"]).name)
        return result
