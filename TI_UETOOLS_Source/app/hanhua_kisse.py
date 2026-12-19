"""Run KissE against private copies. Only verified asset pairs may be committed."""
import csv
import hashlib
import io
import os
from pathlib import Path
import re
import shutil
import subprocess
import uuid

from hanhua_formats import dumps, invalid, loads, read_text, classify


def atomic(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name('.' + uuid.uuid4().hex + '.tmp')
    try:
        tmp.write_bytes(data)
        os.replace(tmp, path)
    finally:
        if tmp.exists():
            tmp.unlink()


def digest(path):
    h = hashlib.sha256()
    with path.open('rb') as f:
        for chunk in iter(lambda: f.read(1048576), b''):
            h.update(chunk)
    return h.hexdigest()


def csv_bytes(rows):
    buf = io.StringIO(newline='')
    csv.writer(buf).writerows(rows)
    return buf.getvalue().encode('utf-8-sig')


def unicode_strings(obj):
    stack = [obj]
    while stack:
        cur = stack.pop()
        if isinstance(cur, list):
            stack.extend(cur)
        elif isinstance(cur, dict):
            if 'EX_UnicodeStringConst' in str(cur.get('$type', cur.get('Token',''))):
                value = cur.get('Value')
                if isinstance(value, str):
                    yield value
            stack.extend(v for v in cur.values() if isinstance(v,(list,dict)))


def canon_text(s):
    """KissE Escape/Unescape 对应：<cf> 是 CRLF，"" 是引号。"""
    return (s.replace('<cf>', '\\r\\n')
             .replace('\\n\\n', '\n\n')
             .replace('\\n', '\n')
             .replace('\\r', '\r')
             .replace('\\t', '\t')
             .replace('""', '"'))


def values(data, asset):
    """KissE 1.0.7 handles an array of FileName/Values groups, not just a dict."""
    if isinstance(data, dict) and 'Values' not in data:
        if isinstance(data.get('rows'), list):
            return [(r['src'], r.get('target', r.get('dst',''))) for r in data['rows']]
        if not all(isinstance(x, str) for x in data.values()):
            raise ValueError('需要 KissE JSON 或原文译文字典')
        return list(data.items())
    groups = data if isinstance(data,list) else [data]
    matches = [f for f in groups if isinstance(f, dict) and
               Path(str(f.get('FileName', ''))).name.casefold() == asset.name.casefold()]
    if len(matches) != 1:
        raise ValueError('JSON 与资产文件名不符或同名冲突')
    return [(r['Original'],r.get('NewValue','')) for r in matches[0]['Values']]


class KissE:
    def __init__(self, app, job):
        cfg = app._vars()
        self.app, self.job = app, job
        self.exe = Path(str(cfg.get('kisse') or app.CODE / 'tools' / 'KissE' / 'KissE.exe').strip('"'))
        self.uag = Path(str(cfg.get('uasset') or cfg.get('uassetgui') or '').strip('"'))
        self.mapping = Path(str(cfg.get('uasset_mapping') or cfg.get('mapping') or '').strip('"'))
        for label, path in (('KissE',self.exe), ('UAssetGUI',self.uag), ('mapping',self.mapping)):
            if not path.is_file():
                raise ValueError('找不到 %s，请检查工具与文本定位设置：%s' % (label, path))
        if self.mapping.suffix.lower() != '.usmap':
            raise ValueError('请在本地文本定位中选择 .usmap')
        self.version = app._uag_get_version(str(self.uag))
        if not re.fullmatch(r'[45]\.\d{1,2}', self.version):
            raise ValueError('请先在本地文本定位中选择具体 UE 版本，如 5.4')
        self.tmp = job.out / '_work'
        self.tmp.mkdir(parents=True, exist_ok=True)
        self.flags = ['-v', self.version, '-map=' + str(self.mapping.resolve())]
        self.changes = [['文件','原文','译文','原大小','新大小','变化','备份路径']]
        self.back = app.HERE / '_backup' / 'kisse' / job.out.name
        job.log('UE %s · %s' % (self.version, self.mapping.name))

    def close(self):
        # Only remove copies under the unique batch directory created by this job.
        if self.tmp == self.job.out / '_work' and self.tmp.parent == self.job.out and not self.tmp.is_symlink():
            shutil.rmtree(self.tmp, ignore_errors=True)

    def run(self, exe, args, work):
        self.job.check()
        env = dict(os.environ, TEMP=str(work), TMP=str(work), TMPDIR=str(work),
                   DOTNET_CLI_HOME=str(work), DOTNET_NOLOGO='1')
        if exe == self.exe:
            roots = [self.exe.parent / 'dotnet8', Path(r'D:\deepseekAstrBot\dsh\lab\ti-134\kisse_build\dotnet8')]
            for runtime in roots:
                if (runtime / 'dotnet.exe').is_file():
                    env.setdefault('DOTNET_ROOT',str(runtime))
                    break
        log = work / ('run-' + uuid.uuid4().hex[:8] + '.log')
        with log.open('wb') as stream:
            proc = subprocess.Popen([str(exe), *map(str,args)], cwd=str(work), env=env,
                stdin=subprocess.DEVNULL, stdout=stream, stderr=subprocess.STDOUT,
                creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
            try:
                for _ in range(600):
                    self.job.check()
                    try:
                        rc = proc.wait(timeout=.25)
                        break
                    except subprocess.TimeoutExpired:
                        pass
                else:
                    raise ValueError(exe.name + ' 运行超时')
            finally:
                if proc.poll() is None:
                    proc.kill()
                    proc.wait()
        msg = log.read_bytes()[-1800:].decode('utf-8','replace').strip()
        if rc:
            raise ValueError('%s rc=%s，请核对 .NET 8、UE 版本及 mapping。%s' % (exe.name,rc,msg[-400:]))
        return msg

    def stage(self, asset):
        work = self.tmp / uuid.uuid4().hex[:12]
        work.mkdir()
        files = [asset] + [asset.with_suffix(x) for x in ('.uexp','.ubulk','.uptnl') if asset.with_suffix(x).is_file()]
        for path in files:
            if path.is_symlink():
                raise ValueError('请使用真实资产路径')
            shutil.copyfile(path, work / path.name)
        return work, files

    def extract(self, asset, rel):
        work, _ = self.stage(asset)
        target = work / 'extracted.json'
        msg = self.run(self.exe, [work / asset.name, target, *self.flags, '-sc', '-nf'], work)
        if not target.is_file():
            raise ValueError('抽取未生成 JSON，检查版本或 mapping。' + msg[-200:])
        doc = loads(read_text(target)[0])
        pairs = values(doc, asset)
        if not pairs:
            raise ValueError('未发现字符串，请检查 UE 版本、mapping 或 RawExport')
        out = self.job.out / 'json' / rel.with_suffix('.json')
        atomic(out, dumps(doc).encode('utf-8'))
        self.job.log('%s · 抽取 %d 条' % (rel,len(pairs)))
        return out

    def apply(self, asset, rel, jsonpath):
        pairs = values(loads(read_text(jsonpath)[0]), asset)
        replacements = {}
        for src, dst in pairs:
            if not dst or src == dst:
                continue
            why = classify(src) or invalid(src,dst)
            if why:
                raise ValueError('%s：%s' % (why,src[:80]))
            if src in replacements and replacements[src] != dst:
                raise ValueError('同一原文有冲突译文')
            replacements[src] = dst
        if not replacements:
            raise ValueError('没有可回写译文')
        work, files = self.stage(asset)
        target = work / asset.name
        original = {p:digest(work / p.name) for p in files}
        table = work / 'translated.json'
        rows = [{'Original':k, 'NewValue':v} for k,v in replacements.items()]
        atomic(table, dumps([{'FileName':asset.name,'Values':rows}]).encode('utf-8'))
        self.run(self.exe, [table,target,*self.flags,'-paf'], work)
        if not all((work / p.name).is_file() and (work / p.name).stat().st_size for p in files):
            raise ValueError('回写后资产文件缺失或为空')
        if any((target.with_suffix(ext).is_file() != asset.with_suffix(ext).is_file())
               for ext in ('.uexp','.ubulk','.uptnl')):
            raise ValueError('回写后伴随文件布局改变')
        changed = [p for p in files if digest(work / p.name) != original[p]]
        if not changed:
            raise ValueError('KissE 未改动资产，请检查原文、版本或 mapping')
        mname = self.app._uag_install_mapping(str(self.uag), str(self.mapping))
        if not mname:
            raise ValueError('UAssetGUI 未能登记 mapping')
        check = work / 'verified.json'
        self.run(self.uag, ['tojson',target,check,'VER_UE'+self.version.replace('.','_'),mname], work)
        if not check.is_file():
            raise ValueError('UAssetGUI 没有产生校验文件')
        found = {canon_text(v) for v in unicode_strings(loads(read_text(check)[0]))}
        for dst in replacements.values():
            if canon_text(dst) not in found:
                raise ValueError('缺少 EX_UnicodeStringConst 译文：' + dst[:80])
        self.job.check()
        backup = self.back / rel.parent
        backup.mkdir(parents=True,exist_ok=True)
        old = sum(p.stat().st_size for p in files)
        new = sum((work / p.name).stat().st_size for p in files)
        for p in files:
            if (backup / p.name).exists():
                raise ValueError('备份路径已存在')
            shutil.copy2(p, backup / p.name)
            if digest(backup / p.name) != original[p]:
                raise ValueError('源资产在处理期间发生变化')
        if any(digest(p) != original[p] for p in files):
            raise ValueError('源资产已被其他程序修改')
        self.job.check()
        committed = []
        try:
            for p in changed:
                atomic(p, (work / p.name).read_bytes())
                committed.append(p)
                if digest(p) != digest(work / p.name):
                    raise ValueError('落盘校验失败')
            delta = [[str(asset), k,v,old,new,new-old,str(backup)] for k,v in replacements.items()]
            atomic(self.job.out / '改动清单.csv', csv_bytes(self.changes + delta))
            self.changes.extend(delta)
        except Exception:
            for p in reversed(committed):
                atomic(p, (backup / p.name).read_bytes())
            raise
        self.job.log('%s · UAssetGUI rc=0 · EX_UnicodeStringConst × %d · 备份 %s' % (rel,len(replacements),backup))
        return len(replacements)
