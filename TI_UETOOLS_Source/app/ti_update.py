"""TI UETOOLS updater for staged GitHub release installers."""
import hashlib
import html
import json
import os
import re
import subprocess
import threading
import time
import urllib.error
from pathlib import Path
from urllib.parse import quote, unquote, urlsplit

DEFAULT_REPO = "woqispace/TI-ToolBox"
VERSION = re.compile(r"v?(\d+(?:\.\d+){0,3})(?:[-_. ]?[a-z][a-z0-9]*)*", re.I)
MIN_BYTES = 500 * 1024
MAX_BYTES = 4 * 1024 ** 3
PROTECTED = ("settings.json", "ai-settings.json", "target.json", "data/indexes",
             "data/mapping", "data/AESKEY.txt", "data/ai-prompts", "output")


class Problem(Exception):
    def __init__(self, code, message):
        self.code = code
        super().__init__(message)


def repo_name(repo):
    match = re.fullmatch(r"(?:(?:https?://|git@)?github\.com[/:])?"
                         r"([a-z0-9_-]+)/([a-z0-9_.-]+?)(?:\.git)?/?",
                         str(repo or "").strip(), re.I)
    if not match or match[2] in (".", ".."):
        raise Problem("repo", "仓库地址无法识别，请填写 GitHub 仓库主页或 owner/repo")
    return "/".join(match.groups())


def version(tag):
    m = VERSION.fullmatch(str(tag).strip())
    if not m:
        raise Problem("version", "无法识别发布版本号")
    parts = list(map(int, m[1].split(".")))
    return tuple(parts + [0] * (4 - len(parts)))


def read_json(path):
    try:
        obj = json.loads(path.read_text(encoding="utf-8-sig"))
        return obj if isinstance(obj, dict) else {}
    except (OSError, ValueError):
        return {}


def save_json(path, obj):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(obj, ensure_ascii=False), encoding="utf-8")
    tmp.replace(path)


def digest(path):
    h = hashlib.sha256()
    with path.open("rb") as f:
        for block in iter(lambda: f.read(1024 * 1024), b""):
            h.update(block)
    return h.hexdigest()


def verify_file(path, expected=""):
    size = path.stat().st_size
    if size <= MIN_BYTES or size > MAX_BYTES:
        raise Problem("invalid", "安装包大小异常")
    with path.open("rb") as f:
        if f.read(2) != b"MZ":
            raise Problem("invalid", "缺少 Windows 可执行文件标识")
        f.seek(60)
        offset = int.from_bytes(f.read(4), "little")
        if offset < 64 or offset > size - 24:
            raise Problem("invalid", "安装包 PE 文件头位置无效")
        f.seek(offset)
        if f.read(4) != b"PE\0\0":
            raise Problem("invalid", "安装包 PE 文件头无效")
    actual = digest(path)
    if expected and actual != expected.lower():
        raise Problem("checksum", "安装包 SHA-256 校验失败，请重新下载")
    return actual


def tag_in_name(name, tag):
    ver = re.sub("^v", "", tag, flags=re.I)
    return bool(re.search(r"(?<![a-z0-9.])v?" + re.escape(ver) +
                          r"(?![a-z0-9]|\.\d)", name, re.I))


def asset_names(page, repo, tag):
    prefix = "/" + repo + "/releases/download/" + tag + "/"
    names = []
    for href in re.findall(r'''href=["']([^"']+)["']''', page, re.I):
        url = urlsplit(html.unescape(href))
        if url.netloc and (url.scheme != "https" or url.netloc.lower() != "github.com"):
            continue
        path = unquote(url.path)
        if not path.lower().startswith(prefix.lower()):
            continue
        name = path[len(prefix):]
        if re.fullmatch(r"[\w. ()+-]{1,180}", name) and name not in names:
            names.append(name)
    return names


def select_asset(names, tag):
    exes = [n for n in names if n.lower().endswith(".exe")
            and not re.search(r"uninst|卸载|portable|便携", n, re.I)]
    if not exes:
        raise Problem("asset", "该 Release 没有可下载的安装包")
    def rank(n):
        return (bool(re.search("setup|install|安装", n, re.I)),
                tag_in_name(n, tag), "ti" in n.lower())
    return max(exes, key=rank)


def parse_sha(text, name, single):
    for line in text.lstrip("\ufeff").splitlines():
        line = line.strip()
        if single and re.fullmatch(r"[0-9a-fA-F]{64}", line):
            return line.lower()
        m = re.fullmatch(r"([0-9a-fA-F]{64})\s+\*?(?:\./)?(.+)", line)
        if m and m[2].casefold() == name.casefold():
            return m[1].lower()
        m = re.fullmatch(r"SHA256\s*\((.+)\)\s*=\s*([a-f0-9]{64})", line, re.I)
        if m and m[1].casefold() == name.casefold():
            return m[2].lower()
    raise Problem("checksum", "发布页校验文件中没有对应安装包的有效 SHA-256")


class Updater:
    def __init__(self, root, get, current, configured):
        self.root = Path(root).resolve()
        self.data = self.root / "data"
        self.stage = self.data / "updates"
        self.pending = self.data / "pending_update.json"
        self.report = self.data / "update-result.json"
        self.get, self.current, self.configured = get, current, configured
        self.lock = threading.Lock()
        self.progress = dict(stage="idle", got=0, total=0)

    def _progress(self, stage, got=0, total=0):
        self.progress = dict(stage=stage, got=got, total=total)

    def _text(self, url, max_size=4 * 1024 ** 2):
        with self.get(url, timeout=25) as r:
            blob = r.read(max_size + 1)
        if len(blob) > max_size:
            raise Problem("github", "GitHub 响应超出大小限制")
        return blob.decode("utf-8-sig", "replace")

    def latest(self, repo):
        base = "https://github.com/" + repo + "/releases"
        feed = self._text(base + ".atom")
        for entry in re.findall(r"<entry\b[^>]*>(.*?)</entry>", feed, re.S):
            match = re.search(r'<link\b[^>]*href="([^"]+/releases/tag/[^"]+)"', entry)
            if not match:
                continue
            link = html.unescape(match[1])
            if not link.lower().startswith(base.lower() + "/tag/"):
                continue
            tag = unquote(link.rstrip("/").split("/")[-1])
            if not VERSION.fullmatch(tag):
                continue
            def field(key):
                m = re.search("<" + key + r"\b[^>]*>(.*?)</" + key + ">", entry, re.S)
                return html.unescape(m[1]).strip() if m else ""
            return dict(ok=True, repo=repo, tag=tag, name=field("title"),
                        url=base + "/tag/" + quote(tag), published=field("updated"))
        raise Problem("release", "该仓库没有可识别的 Release")

    def _package(self, repo, tag):
        base = "https://github.com/" + repo + "/releases/"
        page = self._text(base + "expanded_assets/" + quote(tag))
        names = asset_names(page, repo, tag)
        name = select_asset(names, tag)
        prefix = base + "download/" + quote(tag) + "/"
        by_name = {n.casefold(): n for n in names}
        checks = (name + ".sha256", name[:-4] + ".sha256", "SHA256SUMS", "SHA256SUMS.txt")
        expected = ""
        for candidate in checks:
            fn = by_name.get(candidate.casefold())
            if fn:
                text = self._text(prefix + quote(fn), 1024 * 1024)
                expected = parse_sha(text, name, fn.lower().endswith(".sha256"))
                break
        if not expected and not tag_in_name(name, tag):
            raise Problem("version", "发布页没有校验值且安装包名称与版本不符")
        return prefix + quote(name), name, expected

    def _stream(self, url, part, expected):
        meta = self.stage / "partial.json"
        old = read_json(meta)
        offset = part.stat().st_size if part.is_file() else 0
        etag = old.get("etag", "")
        if (old.get("url") != url or old.get("sha") != expected or
                not (etag or expected) or offset >= MAX_BYTES):
            offset = 0
        headers = {"Accept-Encoding": "identity"}
        if offset:
            headers["Range"] = "bytes=%d-" % offset
            if etag:
                headers["If-Range"] = etag
        try:
            response = self.get(url, headers=headers, timeout=180)
        except urllib.error.HTTPError as e:
            if e.code == 416 and offset:
                part.unlink(missing_ok=True)
            raise
        with response as r:
            length = int(r.headers.get("Content-Length") or 0)
            validator = r.headers.get("ETag", "")
            if validator.startswith("W/"):
                validator = ""
            if r.status == 206:
                m = re.fullmatch(r"bytes (\d+)-(\d+)/(\d+)", r.headers.get("Content-Range", ""))
                if (not m or int(m[1]) != offset or int(m[2]) + 1 != int(m[3])
                        or (length and length + offset != int(m[3]))
                        or (offset and etag and validator != etag)):
                    part.unlink(missing_ok=True)
                    raise OSError("invalid Content-Range or ETag")
                total = int(m[3])
            elif r.status == 200:
                offset, total = 0, length
            else:
                raise OSError("HTTP %s" % r.status)
            if total > MAX_BYTES:
                raise Problem("invalid", "安装包超过大小限制")
            got = offset
            self._progress("downloading", got, total)
            with part.open("ab" if offset else "wb") as f:
                save_json(meta, dict(url=url, etag=validator, sha=expected))
                while True:
                    block = r.read(256 * 1024)
                    if not block:
                        break
                    got += len(block)
                    if got > (total or MAX_BYTES):
                        raise Problem("invalid", "实际下载大小超过预期")
                    f.write(block)
                    self._progress("downloading", got, total)
            if total and got != total:
                raise OSError("incomplete download")

    def download(self, repo, requested):
        self._progress("checking")
        if repo.casefold() != repo_name(self.configured()).casefold():
            raise Problem("repo", "请先保存并确认更新仓库")
        tag = self.latest(repo)["tag"]
        if version(tag) <= version(self.current()):
            self._progress("idle")
            return dict(ok=False, code="current", error="已是最新版本",
                        tag=tag, current=self.current())
        if requested and tag != requested:
            raise Problem("changed", "发布版本已变化，请重新检查更新")
        url, name, sha = self._package(repo, tag)
        self.stage.mkdir(parents=True, exist_ok=True)
        part = self.stage / "installer.part"
        for attempt in range(3):
            try:
                self._stream(url, part, sha)
                break
            except Problem:
                part.unlink(missing_ok=True)
                raise
            except Exception as exc:
                if attempt == 2:
                    raise Problem("download", "下载失败，请检查网络和可用空间后重试") from exc
                self._progress("retrying", self.progress["got"], self.progress["total"])
                time.sleep(1 + attempt)
        size = part.stat().st_size
        self._progress("verifying", size, size)
        try:
            actual = verify_file(part, sha)
        except Problem:
            part.unlink(missing_ok=True)
            raise
        target = self.stage / "TI-Setup.exe"
        part.replace(target)
        save_json(self.pending, dict(path=str(target), tag=tag, repo=repo, size=size,
                                    sha256=actual, name=name, verified=bool(sha)))
        self._progress("ready", size, size)
        return dict(ok=True, staged=str(target), size=size, tag=tag, restarting=False)

    def _protected(self):
        paths = [self.root / p for p in PROTECTED]
        paths.extend(self.data.glob("*glossary*.csv"))
        return {str(p.relative_to(self.root)): "dir" if p.is_dir() else "file"
                for p in paths if p.exists()}

    def apply(self):
        pending = read_json(self.pending)
        target = self.stage / "TI-Setup.exe"
        if not pending or not target.is_file():
            raise Problem("pending", "没有有效的待安装更新，请重新下载")
        if (pending.get("path") != str(target) or target.resolve() != target
                or pending.get("size") != target.stat().st_size
                or not re.fullmatch("[0-9a-f]{64}", str(pending.get("sha256", "")))
                or pending.get("repo", "").casefold() != repo_name(self.configured()).casefold()
                or version(pending.get("tag")) <= version(self.current())):
            raise Problem("pending", "安装包路径、来源或版本已变化，请重新下载")
        verify_file(target, pending["sha256"])
        before = dict(previous=self.current(), tag=pending["tag"], state="installing",
                      protected=self._protected(), sha256=pending["sha256"])
        args = [str(target), "/VERYSILENT", "/SUPPRESSMSGBOXES", "/NORESTART",
                "/NOCANCEL", "/SP-", "/CLOSEAPPLICATIONS", "/TIPID=" + str(os.getpid()),
                "/DIR=" + str(self.root)]
        flags = getattr(subprocess, "DETACHED_PROCESS", 0) | getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)
        # Consume once, before handing control to Setup. Restore on launch failure.
        save_json(self.report, before)
        self.pending.unlink()
        try:
            # Setup will relaunch the one-file PyInstaller app after this process exits.
            # Never let the new process reuse the old, already cleaned extraction tree.
            env = {k: v for k, v in os.environ.items()
                   if not k.startswith("_PYI_") and k != "_MEIPASS2"}
            env.update(TEMP=str(self.stage), TMP=str(self.stage), PYINSTALLER_RESET_ENVIRONMENT="1")
            subprocess.Popen(args, cwd=str(self.root), env=env, close_fds=True, creationflags=flags)
        except OSError as exc:
            save_json(self.pending, pending)
            before["state"] = "launch_failed"
            save_json(self.report, before)
            raise Problem("launch", "无法启动安装包，请确认安装目录可写") from exc
        self._progress("restarting")
        return dict(ok=True, restarting=True)

    def outcome(self):
        report = read_json(self.report)
        if report.get("state") == "installing" and self.progress["stage"] != "restarting":
            present = self._protected()
            missing = [p for p, kind in report["protected"].items() if present.get(p) != kind]
            updated = version(self.current()) == version(report["tag"])
            report.update(state="installed" if updated else "incomplete", missing=missing,
                          current=self.current(), changelog=updated)
            save_json(self.report, report)
        return report

    def startup(self):
        try:
            report = self.outcome()
            if report.get("state") == "installed" and not self.pending.exists():
                target = self.stage / "TI-Setup.exe"
                if target.is_file() and target.resolve() == target and digest(target) == report.get("sha256"):
                    target.unlink(missing_ok=True)
            if self.pending.is_file():
                return self.request("apply-update", {}).get("ok", False)
        except Exception:
            # An interrupted update must never prevent normal startup.
            return False
        return False

    def request(self, action, data):
        if action == "update-progress":
            return dict(ok=True, **self.progress)
        acquired = False
        try:
            if action == "ghcheck":
                return self.latest(repo_name(data.get("repo") or self.configured()))
            acquired = self.lock.acquire(blocking=False)
            if not acquired or self.progress["stage"] == "restarting":
                return dict(ok=False, code="busy", error="已有更新正在进行")
            if action == "update-result":
                report = self.outcome()
                if data.get("seen") == self.current() and report.get("changelog"):
                    report["changelog"] = False
                    save_json(self.report, report)
                return dict(ok=True, result=report)
            if action == "apply-update":
                return self.apply()
            if action == "update":
                return self.download(repo_name(data.get("repo") or self.configured()), data.get("tag"))
            raise Problem("request", "无效的更新请求")
        except Problem as exc:
            code, msg = exc.code, str(exc)
        except urllib.error.HTTPError as exc:
            code, msg = "github", "GitHub 返回 HTTP %d" % exc.code
        except Exception:
            if action in ("apply-update", "update-result") or (acquired and self.progress["stage"] == "verifying"):
                code, msg = "storage", "无法校验或保存安装包，请检查文件及目录权限"
            else:
                code, msg = "github", "请求 GitHub 失败，请检查网络或代理"
        finally:
            if acquired:
                self.lock.release()
        if acquired:
            self._progress("failed")
        return dict(ok=False, code=code, error=msg)
