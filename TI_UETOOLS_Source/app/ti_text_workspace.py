"""Independent local indexes and the asset text locator used by the desktop UI."""
from __future__ import annotations

import csv
import json
import mmap
import os
import re
import shutil
import sqlite3
import struct
import tempfile
import threading
import time
import uuid
from contextlib import closing
from pathlib import Path
from tools.LocCheck.textmap_filter import local_ok

_SCAN_LOCK = threading.Lock()
_CACHE_LOCK = threading.Lock()
_SCAN = dict(state="idle", done=0, total=0, a=0, b=0, skipped=0, error="")
_PAGE = 180
# A little-endian FString length ending in 00 00 / FF FF can start at ANY alignment.
_HEAD = re.compile(rb"\x00\x00(?=[^\x00])|\xff\xff(?=.)", re.S)
_HISTORY = re.compile(rb"(?=[\x00-\x3f]\x00{4}(?:\x00{4})?(?:[^\x00].\x00\x00|.\xff\xff\xff))", re.S)
_KEY = re.compile(rb"\x21\x00\x00\x00([0-9a-fA-F]{32})\x00?")
_OPCODE = re.compile(rb"\x1f([\x20-\x7e\x80-\xff]{2,4096})\x00")
_TOKEN = re.compile(r"(?:[0-9a-fA-F]{16,}|[A-Za-z_][A-Za-z0-9_]*_[0-9]+|[A-Za-z0-9]*__[A-Za-z0-9_]+)")


def _string(buf, pos, empty=False):
    if pos < 0 or pos + 4 > len(buf):
        return
    size = struct.unpack_from("<i", buf, pos)[0]
    if size == 0 and empty:
        return "", pos + 4
    if not 1 <= abs(size) <= 65536:
        return
    width = 2 if size < 0 else 1
    end = pos + 4 + abs(size) * width
    if end > len(buf) or buf[end-width:end] != b"\0" * width:
        return
    try:
        text = buf[pos+4:end-width].decode("utf-16-le" if size < 0 else "utf-8")
    except UnicodeDecodeError:
        return
    if (empty or text.strip()) and all(c.isprintable() or c in "\r\n\t\u00a0\u3000" for c in text):
        return text, end


def _candidate(text, language="auto"):
    t = text.strip()
    if not t or "\ufffd" in t or _TOKEN.fullmatch(t) or not any(c.isalpha() for c in t):
        return False
    if t.lower().startswith(("/game/", "/script/", "/engine/", "default__", "bptype_")):
        return False
    if t.isascii() and " " not in t and ("_" in t or re.match(r"^[FUEA][A-Z][a-z]+[A-Z]", t)):
        return False
    return local_ok(t, language)


def locate(buf, language="auto"):
    """Yield one row per physical location. Offsets point to the length prefix, or opcode payload."""
    keyed, fields = {}, set()
    # STFinder's cooked 32-hex key form also occurs without the terminating NUL.
    for m in _KEY.finditer(buf):
        for pos in (m.end(), m.start() + 36):
            pair = _string(buf, pos)
            if pair and pair[0]:
                keyed[pos] = (pair[0], m[1].decode("ascii"), m.start())
                fields.add(m.start())
                break
    # Base FText history: flags, type 0, namespace, key, source string.
    # The key may be human-readable rather than a GUID.
    for m in _HISTORY.finditer(buf):
        start = m.start()
        ns = _string(buf, start+5, True)
        if not ns or len(ns[0]) > 1024:
            continue
        ident = _string(buf, ns[1], True)
        if not ident or not ident[0].strip() or len(ident[0]) > 1024:
            continue
        value = _string(buf, ident[1])
        if not value:
            continue
        fields.update((start+5, ns[1]))
        keyed[ident[1]] = (value[0], ident[0], ns[1])
    used = set()
    for pos, (text, key, keypos) in keyed.items():
        if _candidate(text, language):
            yield "A", text, key, pos, keypos, "FText"
            used.add(pos)
    for m in _HEAD.finditer(buf, 2):
        pos = m.start() - 2
        if pos in used or pos in fields:
            continue
        pair = _string(buf, pos)
        if pair and _candidate(pair[0], language):
            yield "B", pair[0], "", pos, None, "SourceString"
            used.add(pos)
    for m in _OPCODE.finditer(buf):
        if m.start(1) - 4 in used:
            continue
        try:
            text = m[1].decode("utf-8")
        except UnicodeDecodeError:
            continue
        if _candidate(text, language):
            yield "B", text, "", m.start(1), None, "EX_StringConst"


_COUNT_CACHE = {}


def _position_counts(db, path, language):
    # Called under _CACHE_LOCK. Refresh lazily after atomic replacement.
    info = path.stat()
    version = (path, info.st_mtime_ns, info.st_size, language)
    if version not in _COUNT_CACHE:
        counts = dict(db.execute("SELECT kind, COUNT(*) FROM hits WHERE readable(text) GROUP BY kind"))
        _COUNT_CACHE.clear()
        _COUNT_CACHE[version] = counts
    return _COUNT_CACHE[version]


def _query(db_path):
    return sqlite3.connect(db_path.resolve().as_uri() + "?mode=ro", uri=True)


def _like(value):
    return "%" + value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"


def _progress(**values):
    with _SCAN_LOCK:
        _SCAN.update(values)


def _scan(root, cache, language="auto"):
    temp = cache.with_name(uuid.uuid4().hex + ".tmp")
    a = b = skipped = 0
    try:
        cache.parent.mkdir(parents=True, exist_ok=True)
        files = []
        for base, dirs, names in os.walk(root):
            dirs[:] = sorted(d for d in dirs if not (Path(base)/d).is_symlink())
            files.extend(Path(base)/n for n in sorted(names)
                         if n.lower().endswith((".umap", ".uasset", ".uexp")) and not (Path(base)/n).is_symlink())
        if not files:
            raise ValueError("目录中未找到 .uasset、.uexp 或 .umap，已保留上次结果")
        _progress(total=len(files))
        with closing(sqlite3.connect(temp)) as db:
            db.executescript("PRAGMA journal_mode=OFF; PRAGMA temp_store=MEMORY;"
                             "CREATE TABLE hits(kind TEXT,text TEXT,key TEXT,file TEXT,offset INTEGER,key_offset INTEGER,format TEXT);"
                             "CREATE TABLE info(root TEXT,a INTEGER,b INTEGER,skipped INTEGER);")
            for i, path in enumerate(files, 1):
                try:
                    with path.open("rb") as fp:
                        if os.fstat(fp.fileno()).st_size:
                            with mmap.mmap(fp.fileno(), 0, access=mmap.ACCESS_READ) as data:
                                for kind, text, key, pos, kpos, fmt in locate(data, language):
                                    db.execute("INSERT INTO hits VALUES (?,?,?,?,?,?,?)",
                                               (kind, text, key, str(path), pos, kpos, fmt))
                                    if kind == "A":
                                        a += 1
                                    else:
                                        b += 1
                except OSError:
                    skipped += 1
                if i % 20 == 0 or i == len(files):
                    _progress(done=i, a=a, b=b, skipped=skipped)
            if skipped == len(files):
                raise OSError("所有资产均无法读取，已保留上次结果")
            db.execute("INSERT INTO info VALUES (?,?,?,?)", (str(root), a, b, skipped))
            db.execute("CREATE INDEX by_kind ON hits(kind)")
            db.commit()
        with _CACHE_LOCK:
            os.replace(temp, cache)
        _progress(state="done")
    except Exception as exc:
        _progress(state="error", error=str(exc))
    finally:
        temp.unlink(missing_ok=True)


class Workspace:
    def __init__(self, folder, build_lock, outdir, cache=None):
        self.folder, self.build_lock, self.outdir = Path(folder), build_lock, outdir
        # ROUND 772: 索引挪到 data\indexes 后缓存位置单独传入（默认沿用旧布局）
        self.cache = Path(cache) if cache else (self.folder.parent / "cache" / "textmap" / "locations.sqlite3")

    def _folder(self, name):
        if not isinstance(name, str) or not re.fullmatch(r"[\w ()（）.\-]{1,64}", name) or name != name.strip(" ."):
            raise ValueError("索引名可用文字、数字、空格、括号、点和短横线，最长 64 个字符")
        p = self.folder/name
        if (re.match(r"^(?:aux|nul|prn|con|lpt\d|com\d)(?:\.|$)", name, re.I)
                or p.is_symlink() or self.folder.is_symlink()
                or p.resolve().parent != self.folder.resolve()):
            raise ValueError("无效的索引名或存放路径")
        return p

    def target(self, name):
        if not name:
            raise ValueError("请先选择索引")
        file = self._folder(name) / "index.jsonl"
        if not file.is_file() or file.is_symlink() or file.with_suffix(".sqlite3").is_symlink():
            raise ValueError("所选索引已不可用，请刷新列表")
        return file

    def build_target(self, name, *, create_only=False):
        """建索引目标：indexes/<游戏名>/index.jsonl（目录不存在则创建）"""
        if not name:
            raise ValueError("请先选择索引来源（按游戏名命名）")
        path = self._folder(name)
        try:
            path.mkdir(parents=True, exist_ok=not create_only)
        except FileExistsError:
            raise ValueError("索引目录已存在，未覆盖原索引。请刷新后重新新建。") from None
        if not path.is_dir():
            raise ValueError("索引存放目录不可用")
        return path / "index.jsonl"

    def _info(self, name):
        path = self.target(name)
        info = dict(name=name, root="", rows=0, updated="", available=False)
        if not path.is_file():
            return info
        st = path.stat()
        info.update(updated=time.strftime("%Y-%m-%d %H:%M", time.localtime(st.st_mtime)))
        with closing(_query(path.with_suffix(".sqlite3"))) as db:
            row = db.execute("SELECT root,rows,size,mtime FROM source").fetchone()
        if not row or row[2:] != (st.st_size, st.st_mtime_ns):
            raise ValueError("索引文件与偏移表不匹配，请重建索引")
        info.update(root=row[0], rows=row[1], available=True)
        return info

    def listing(self):
        names = []
        if self.folder.is_dir() and not self.folder.is_symlink():
            names.extend(sorted(p.name for p in self.folder.iterdir()
                                if not p.name.startswith(".") and p.is_dir() and not p.is_symlink()))
        items = []
        for name in names:
            try:
                items.append(self._info(name))
            except (ValueError, OSError, sqlite3.Error) as exc:
                items.append(dict(name=name, root="", rows=0, updated="", available=False, error=str(exc)))
        return dict(ok=True, items=items, folder=str(self.folder))

    def change(self, data):
        if not self.build_lock.acquire(blocking=False):
            raise ValueError("请等待当前索引操作完成")
        try:
            name = data.get("name", "")
            if data["op"] == "delete":
                if not name:
                    raise ValueError("请先选择要删除的索引")
                source = self._folder(name)
                if not source.is_dir():
                    raise ValueError("所选索引不存在，请刷新列表")
                if any(p.name not in {"index.jsonl", "index.sqlite3", "pak"} for p in source.iterdir()):
                    raise ValueError("索引目录含其他文件，已取消删除")
                shutil.rmtree(source)
            else:
                dest = self._folder(data.get("newName"))
                if dest.exists():
                    raise ValueError("索引名已存在，请选择其他名称")
                if not self._info(name)["available"]:
                    raise ValueError("请先建立可用索引")
                src = self.target(name)
                self.folder.mkdir(parents=True, exist_ok=True)
                with tempfile.TemporaryDirectory(dir=self.folder, prefix=".saving-") as scratch:
                    temp = Path(scratch) / "snapshot"
                    temp.mkdir()
                    for ext in (".jsonl", ".sqlite3"):
                        shutil.copy2(src.with_suffix(ext), temp/("index"+ext))
                    stat = (temp/"index.jsonl").stat()
                    with closing(sqlite3.connect(temp/"index.sqlite3")) as db:
                        db.execute("UPDATE source SET mtime=?", (stat.st_mtime_ns,))
                        db.commit()
                    temp.rename(dest)
            return self.listing()
        finally:
            self.build_lock.release()

    def _keyed_texts(self, index):
        st = index.stat()
        sig = (str(index), st.st_size, st.st_mtime_ns)
        cache = getattr(self, "_keyed_cache", None)
        if cache is None:
            cache = self._keyed_cache = {}
        hit = cache.get(sig)
        if hit is not None:
            return hit
        keyed = set()
        marker = b'"key":"'
        with index.open("rb") as fp, mmap.mmap(fp.fileno(), 0, access=mmap.ACCESS_READ) as mm:
            pos = 0
            while True:
                k = mm.find(marker, pos)
                if k < 0:
                    break
                p = k + len(marker)
                if mm[p:p + 1] != b'"':
                    start = mm.rfind(b"\n", 0, k) + 1
                    end = mm.find(b"\n", k)
                    if end < 0:
                        end = len(mm)
                    try:
                        row = json.loads(bytes(mm[start:end]))
                        text = row.get("text")
                        if text:
                            keyed.add(text)
                    except ValueError:
                        pass
                    pos = end + 1
                else:
                    pos = p
        cache.clear()
        cache[sig] = keyed
        return keyed

    def browse(self, data):
        index = self.target(data.get("name", ""))
        if not index.is_file():
            return dict(ok=True, rows=[], more=False, total=0, pages=0, page=1)
        needle = str(data.get("q") or "").strip()
        kind = data.get("kind") or ""
        kind = kind if kind in ("A", "B") else ""
        raw_page = data.get("page")
        page = None
        if raw_page not in (None, ""):
            try:
                page = max(1, int(raw_page))
            except (TypeError, ValueError):
                page = 1
        query = "SELECT text,COUNT(*),MIN(pos) FROM offsets WHERE text > ?"
        values = ["" if page is not None else str(data.get("after") or "")]
        if needle:
            query += " AND text LIKE ? ESCAPE '\\'"
            values.append(_like(needle))
        query += " GROUP BY text HAVING readable(text) ORDER BY text"
        rows = []
        more = False
        total = 0
        keyed = self._keyed_texts(index)
        start = (page - 1) * _PAGE if page is not None else 0
        with index.open("rb") as fp, closing(_query(index.with_suffix(".sqlite3"))) as db:
            language = data.get("language") or "auto"
            db.create_function("readable", 1, lambda value: local_ok(value, language))
            st = os.fstat(fp.fileno())
            if db.execute("SELECT size,mtime FROM source").fetchone() != (st.st_size, st.st_mtime_ns):
                raise ValueError("索引正在更新或偏移表已失效，请重新加载")
            for text, count, pos in db.execute(query, values):
                if (kind == "A" and text not in keyed) or (kind == "B" and text in keyed):
                    continue
                if page is not None:
                    if total < start:
                        total += 1
                        continue
                    if len(rows) >= _PAGE:
                        total += 1
                        continue
                elif len(rows) >= _PAGE:
                    more = True
                    break
                fp.seek(pos)
                row = json.loads(fp.readline())
                if row.get("text") != text:
                    raise ValueError("文本偏移不匹配，请重建索引")
                if row.get("kind") == "locres":
                    if page is not None:
                        total += 1
                    continue
                rows.append(dict(row, count=count))
                if page is not None:
                    total += 1
        if page is None:
            return dict(ok=True, rows=rows, more=more)
        pages = max(1, (total + _PAGE - 1) // _PAGE) if total else 0
        return dict(ok=True, rows=rows, more=total > start + len(rows), total=total, pages=pages, page=page)

    def export_all(self, data):
        index = self.target(data.get("name", ""))
        if not index.is_file():
            raise ValueError("所选索引已不可用，请刷新列表")
        needle = str(data.get("q") or "").strip()
        kind = data.get("kind") or ""
        kind = kind if kind in ("A", "B") else ""
        language = data.get("language") or "auto"
        query = "SELECT text,COUNT(*),MIN(pos) FROM offsets WHERE text > ?"
        values = [""]
        if needle:
            query += " AND text LIKE ? ESCAPE '\\'"
            values.append(_like(needle))
        query += " GROUP BY text HAVING readable(text) ORDER BY text"
        filename = "local_text_locate_" + time.strftime("%Y%m%d_%H%M%S_") + uuid.uuid4().hex[:6] + ".csv"
        path = self.outdir() / filename
        temp = path.with_suffix(".tmp")
        count = 0
        keyed = self._keyed_texts(index)
        try:
            with index.open("rb") as fp, closing(_query(index.with_suffix(".sqlite3"))) as db:
                db.create_function("readable", 1, lambda value: local_ok(value, language))
                st = os.fstat(fp.fileno())
                if db.execute("SELECT size,mtime FROM source").fetchone() != (st.st_size, st.st_mtime_ns):
                    raise ValueError("索引正在更新或偏移表已失效，请重新加载")
                with temp.open("x", encoding="utf-8-sig", newline="") as out:
                    writer = csv.writer(out)
                    writer.writerow(["分类", "原文", "Key", "包路径", "文件", "类型"])
                    for text, total, pos in db.execute(query, values):
                        if (kind == "A" and text not in keyed) or (kind == "B" and text in keyed):
                            continue
                        fp.seek(pos)
                        row = json.loads(fp.readline())
                        if row.get("text") != text:
                            raise ValueError("文本偏移不匹配，请重建索引")
                        if row.get("kind") == "locres":
                            continue
                        has_key = text in keyed
                        writer.writerow(["带 Key" if has_key else "不带 Key", text,
                                         row.get("key", ""), row.get("pkg", ""),
                                         row.get("file", ""), row.get("kind", "")])
                        count += 1
                if not count:
                    raise ValueError("当前筛选没有可导出的文本")
            os.replace(temp, path)
        finally:
            temp.unlink(missing_ok=True)
        return dict(ok=True, path=str(path), rows=count)

    def positions(self, data, export):
        if not self.cache.is_file():
            if export:
                raise ValueError("请先扫描资产目录")
            return dict(ok=True, rows=[], more=False, a=0, b=0, root="", skipped=0)
        kind = data.get("kind", "")
        after = 0 if export else max(0, int(data.get("after") or 0))
        query = ("SELECT rowid AS id,kind,text,key,file,offset,key_offset,format FROM hits "
                 "WHERE (kind,rowid) > (COALESCE((SELECT kind FROM hits WHERE rowid=?),''),?)")
        args = [after, after]
        if kind in ("A", "B"):
            query += " AND kind=?"
            args.append(kind)
        text = str(data.get("q") or "").strip()
        if text:
            query += " AND (" + " OR ".join(c + " LIKE ? ESCAPE '\\'" for c in ("text","key","file")) + ")"
            args.extend([_like(text)]*3)
        # Old locations databases also need filtering, including CSV export.
        query += " AND readable(text) ORDER BY kind,rowid"
        with _CACHE_LOCK, closing(_query(self.cache)) as db:
            root, a, b, skipped = db.execute("SELECT * FROM info").fetchone()
            language = data.get("language") or "auto"
            db.create_function("readable", 1, lambda value: local_ok(value, language))
            counts = _position_counts(db, self.cache, language)
            a, b = counts.get("A", 0), counts.get("B", 0)
            if not export:
                db.row_factory = sqlite3.Row
                rows = [dict(row) for row in db.execute(query + " LIMIT ?", (*args, _PAGE+1))]
                return dict(ok=True, rows=rows[:_PAGE], more=len(rows)>_PAGE, a=a, b=b, root=root, skipped=skipped)
            cursor = db.execute(query, args)
            first = cursor.fetchone()
            if first is None:
                raise ValueError("当前筛选没有可导出的文本")
            filename = "文本定位_" + time.strftime("%Y%m%d_%H%M%S_") + uuid.uuid4().hex[:6] + ".csv"
            path = self.outdir() / filename
            temp = path.with_suffix(".tmp")
            try:
                with temp.open("x", encoding="utf-8-sig", newline="") as fp:
                    writer = csv.writer(fp)
                    writer.writerow(["分类", "原文", "Key", "文件路径", "文本偏移", "Key 偏移", "格式"])
                    writer.writerow(first[1:])
                    count = 1
                    for row in cursor:
                        writer.writerow(row[1:])
                        count += 1
                os.replace(temp, path)
            finally:
                temp.unlink(missing_ok=True)
            return dict(ok=True, path=str(path), rows=count)

    def handle(self, data):
        op = data.get("op")
        if op == "list":
            return self.listing()
        if op in ("save", "delete"):
            return self.change(data)
        if op == "browse":
            return self.browse(data)
        if op in ("positions", "export"):
            return self.positions(data, op == "export")
        if op == "export_all":
            return self.export_all(data)
        if op == "start":
            name = str(data.get("root") or "").strip().strip('"')
            root = Path(name)
            if (not name or not root.is_absolute() or str(root).startswith(("\\\\", "//"))
                    or not root.is_dir() or root.parent == root):
                raise ValueError("请选择有效的本地资产目录")
            with _SCAN_LOCK:
                if _SCAN["state"] == "running":
                    raise ValueError("已有定位扫描任务正在运行")
                _SCAN.update(state="running", done=0, total=0, a=0, b=0, skipped=0, error="", root=str(root))
            try:
                threading.Thread(target=_scan, args=(root, self.cache, data.get("language") or "auto"),
                                 name="text-locator", daemon=True).start()
            except RuntimeError as exc:
                _progress(state="error", error=str(exc))
                raise
            return dict(ok=True, started=True)
        if op == "status":
            with _SCAN_LOCK:
                return dict(_SCAN, ok=True, progress=dict(phase="locate", done=_SCAN["done"],
                                                         total=_SCAN["total"]))
        raise ValueError("未知的文本工作区操作")
