"""User-defined fixed translations, kept separate from the legacy project glossary."""
from collections import Counter
import csv
import hashlib
import io
from pathlib import Path
import re
import uuid

from hanhua_formats import TOKENS, invalid, read_text
from hanhua_kisse import atomic, csv_bytes


HEADER = ['word', 'translation', 'note']


def validate(rows):
    if not isinstance(rows, list) or len(rows) > 20000:
        raise ValueError('对照库最多支持 20000 条记录')
    result, seen = [], {}
    for n, row in enumerate(rows, 1):
        if not isinstance(row, list) or len(row) not in (2, 3) or not all(isinstance(v, str) for v in row):
            raise ValueError('第 %d 条需要原文、指定译名和可选备注' % n)
        word, dst, note = [v.strip() for v in row + ['']][:3]
        if not word or not dst or max(len(word), len(dst)) > 256 or len(note) > 1000:
            raise ValueError('第 %d 条需填写原文与译名（各限 256 字，备注限 1000 字）' % n)
        if any('\x00' in s or '\r' in s or '\n' in s for s in (word, dst)):
            raise ValueError('第 %d 条含换行或空字符' % n)
        if TOKENS.search(word) or TOKENS.search(dst):
            raise ValueError('第 %d 条含格式标签或占位符，请只填词语' % n)
        reason = invalid(word, dst)
        if reason:
            raise ValueError('第 %d 条：%s' % (n, reason))
        folded = word.casefold()
        if folded in seen:
            raise ValueError('第 %d 条与第 %d 条原文重复（忽略大小写）' % (n, seen[folded]))
        seen[folded] = n
        result.append([word, dst, note])
    return result


def read_csv(path):
    if path.stat().st_size > 16 * 1024 * 1024:
        raise ValueError('对照库 CSV 不能超过 16 MB')
    text, _, _ = read_text(path)
    reader = csv.reader(io.StringIO(text, newline=''), strict=True)
    fields = [s.strip().lower() for s in next(reader, [])]
    if fields not in (HEADER, HEADER[:2]):
        raise ValueError('CSV 首行应为 word,translation 或 word,translation,note')
    return validate([row for row in reader if row and any(s.strip() for s in row)])


def load(app):
    path = app.DATA / 'ai-glossary.csv'
    return read_csv(path) if path.is_file() else []


def manage(app, data):
    path = app.DATA / 'ai-glossary.csv'
    op = data.get('op', 'read')
    if op == 'import':
        src = Path(str(data.get('path', '')).strip().strip('"'))
        if not src.is_absolute() or src.suffix.lower() != '.csv' or not src.is_file():
            raise ValueError('请选择对照库 CSV 文件')
        return dict(ok=True, rows=read_csv(src))
    if op == 'export':
        rows = validate(data.get('rows'))
        folder = app.HERE / 'output' / 'ai_translate' / ('glossary-' + uuid.uuid4().hex[:10])
        atomic(folder / 'ai-glossary.csv', csv_bytes([HEADER] + rows))
        return dict(ok=True, out=str(folder))
    if op not in ('read', 'save'):
        raise ValueError('无效的对照库操作')
    revision = hashlib.sha256(path.read_bytes()).hexdigest() if path.is_file() else ''
    if op == 'save':
        if data.get('revision') != revision:
            raise ValueError('对照库已在其他窗口更改，请重新载入后再保存')
        rows = validate(data.get('rows'))
        raw = csv_bytes([HEADER] + rows)
        if len(raw) > 16 * 1024 * 1024:
            raise ValueError('对照库超过 16 MB，未保存')
        atomic(path, raw)
        revision = hashlib.sha256(raw).hexdigest()
    else:
        rows = load(app)
    return dict(ok=True, rows=rows, revision=revision)


class FixedTerms:
    def __init__(self, rows):
        self.entries = {src.casefold(): (src, dst) for src, dst, _ in rows}
        # Longer phrases take precedence. Latin names cannot match inside an identifier.
        choices = []
        for word, _ in sorted(self.entries.values(), key=lambda pair: -len(pair[0])):
            start = r'(?<![a-z0-9_])' if re.match('[A-Za-z0-9_]', word) else ''
            end = r'(?![a-z0-9_])' if re.search('[A-Za-z0-9_]$', word) else ''
            choices.append(start + re.escape(word) + end)
        self.pattern = re.compile('|'.join(choices), re.I) if choices else None

    def matches(self, text):
        if self.pattern:
            for m in self.pattern.finditer(TOKENS.sub('\0', text)):
                hit = self.entries.get(m[0].casefold())
                if hit:
                    yield hit

    def error(self, src, dst):
        if not self.pattern:
            return ''
        bare = TOKENS.sub('\0', dst)
        for term, count in Counter(v for _, v in self.matches(src)).items():
            if bare.count(term) < count:
                return '未按翻译对照库使用指定译名：' + term
        return ''
