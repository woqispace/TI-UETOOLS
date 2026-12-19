"""Lossless, reference-based adapters for localization tables and lookup exports."""
import csv
import io
import json
import re
from pathlib import Path

TOKENS = re.compile(
    r'\{[^{}\r\n]*\}|</?[^<>\r\n]*>|\\(?:[nrt"\\]|u[\da-fA-F]{4})|'
    r'%(?:\d+\$)?[+-]?\d*(?:\.\d+)?[sdifuxXc%]|\[[^\]\r\n]{1,64}\]|'
    r'\r\n|\n|\r|<<+|>>+|[ \t]{2,}|"{2}|¢'
)
REFUSAL = re.compile(
    r"(?:抱歉|对不起)[，, ]*(?:我|该|这|此|无法|不能)|(?:无法|不能|不便|不予)(?:为你|为您|提供|协助|帮助|进行|直接)?(?:翻译|处理该|完成该|协助|提供此)|"
    r"作为(?:一个)?AI|content policy|I (?:can.t|cannot|am unable to) (?:translate|assist|help|provide)|"
    r"^sorry[, ]+I |^I.m sorry[, ]|^\s*(?:无法|抱歉|无法协助|拒绝|N/A|null|翻译失败|略)[。.!！ ]*$", re.I)
ZH = re.compile(r'[\u3400-\u9fff]')
IDENT = re.compile(r'^(?:[A-Za-z0-9.$:]+(?:_[\w.]+)+|[a-z][a-z\d]*[A-Z][A-Za-z\d]*|'
                   r'(?:ExecuteUbergraph|BP_|SK_|Default__|K2_|OnClicked|ReceiveBeginPlay)\S*|'
                   r'[A-Za-z][\w.]*::[\w.]+|(?:\w+\.){2,}\w+)$')
SOURCE = ('source', 'src', 'sourcestring', 'original', '原文', '源文本', '原始文本',
          'cultureinvariantstring', 'ftext', 'text', 'localizedstring', 'string')
TARGET = ('target', 'dst', 'tgt', 'translation', 'translated', '译文', '翻译', '新文本', 'newvalue', 'localizedstring')
KEYS = ('key', 'id', 'namespace', '键', '标识')
META = {'$type','classname','class','objectname','propertyname','function','export','assetpath',
        'filename','path','namespace','id','key','guid','version','type','name','parameter','parametername'}


def classify(src):
    s = src.strip()
    if not s:
        return '空白'
    if re.fullmatch(r'(?:0x)?[a-fA-F0-9]{8,}|[\dA-Fa-f]{8}(?:-[\da-fA-F]+){4}', s):
        return 'hex / GUID'
    if re.search(r'(?:https?://|www\.|[/\\](?:Game|Engine|Script)/|^[A-Za-z]:[\\/]|^[/\\]|\S+[/\\]\S+|\.(?:uasset|uexp|umap|pak|locres|png|jpg|json|wav|txt)$)', s, re.I):
        return '路径或 URL'
    if (IDENT.fullmatch(s) or re.fullmatch(r'[A-Z][a-z0-9]+(?:[A-Z][a-z0-9]+)+', s)
            or re.fullmatch(r'\([A-Z](?:,\s*[A-Z])+\)',s)
            or s in {'None','NULL','True','False','true','false','null','undefined'}):
        return '标识符'
    if re.fullmatch(r'[\w.$]+(?:\([^()]*\)|\[[0-9]+\])', s) or re.match(r'^(?:Name|Key|Param|Export|Function)\s*[:=]', s):
        return '代码参数'
    bare = TOKENS.sub('', s)
    if not any(c.isalpha() for c in bare):
        return '数字、符号或占位符'
    if ZH.search(bare) and not re.search(r'[\u3040-\u30ff\uac00-\ud7af]', bare) and not re.search('[A-Za-z]{4}', bare):
        return '已有中文'
    if len(src) > 6000:
        return '超长文本，请分段'
    return ''


def clean_translation(src, dst, style):
    """Normalize punctuation outside protected spans and restore boundary spacing."""
    if not isinstance(dst,str) or not dst.strip():
        return ''
    if '英文标点' in style and '中文标点' not in style:
        punct = str.maketrans('，。？！：；（）“”‘’', ',.?!:;()""' + "''")
        parts, pos = [], 0
        for token in TOKENS.finditer(dst):
            parts.extend([dst[pos:token.start()].translate(punct),token.group()])
            pos = token.end()
        dst = ''.join(parts) + dst[pos:].translate(punct)
    return src[:len(src)-len(src.lstrip())] + dst.strip() + src[len(src.rstrip()):]


def invalid(src, dst):
    if not isinstance(dst, str) or not dst.strip():
        return '空译文'
    if REFUSAL.search(dst) and not REFUSAL.search(src):
        return '疑似拒译'
    if dst.strip().casefold() == src.strip().casefold():
        return '译文等于原文'
    if '\0' in dst or '�' in dst or any(0xd800 <= ord(c) <= 0xdfff for c in dst):
        return '非法字符'
    if not ZH.search(TOKENS.sub('', dst)):
        return '未得到中文译文'
    if TOKENS.findall(src) != TOKENS.findall(dst):
        return '占位符、标签、换行或连续空格变化'
    if (src.strip().endswith('"') != dst.strip().endswith('"')) or src.count('"') != dst.count('"'):
        return '引号变化'
    if re.search(r'(?:\*{3,}|█{2,}|[已被]屏蔽|已省略)', dst) and not re.search(r'\*{3,}|█{2,}|屏蔽|省略', src):
        return '疑似省略或打码'
    if len(dst) > max(len(src)*5, len(src)+60):
        return '译文长度异常'
    return ''


def read_text(path):
    raw = path.read_bytes()
    if raw.startswith((b'\xff\xfe', b'\xfe\xff')):
        enc = 'utf-16-le' if raw[0] == 255 else 'utf-16-be'
        return raw[2:].decode(enc), enc, raw[:2]
    if raw.startswith(b'\xef\xbb\xbf'):
        return raw[3:].decode('utf-8'), 'utf-8', raw[:3]
    if b'\x00' in raw[:512]:
        enc = 'utf-16-le' if raw[1::2].count(0) >= raw[0::2].count(0) else 'utf-16-be'
        return raw.decode(enc), enc, b''
    return raw.decode('utf-8'), 'utf-8', b''


def unique(pairs):
    obj = {}
    for k, v in pairs:
        if k in obj:
            raise ValueError('JSON 重复键，无法无损处理')
        obj[k] = v
    return obj


def loads(text):
    return json.loads(text, object_pairs_hook=unique)


def dumps(obj):
    return json.dumps(obj, ensure_ascii=False, indent=2, allow_nan=False)


def delimiter(text):
    try:
        return csv.Sniffer().sniff(text[:8192], delimiters=',;\t|').delimiter
    except csv.Error:
        return max(',;\t|', key=text.partition('\n')[0].count)


def column(names, keys, default=None):
    return next((names[k] for k in keys if k in names), default)


class Row:
    def __init__(self, container, key, src, context, existing='', reason=''):
        self.container, self.key = container, key
        self.src, self.context = src, context
        self.dst = existing if isinstance(existing, str) else ''
        self.tries = 0
        self.error = ''
        self.skip = reason or classify(src)
        if not self.skip and self.dst.strip() and self.dst != src and not invalid(src, self.dst):
            self.skip = '已有译文'
        elif not self.skip and self.dst.strip() and self.dst != src:
            self.error = invalid(src, self.dst)
        self.done = False

    def put(self, dst):
        self.container[self.key] = self.dst = dst
        self.error, self.done = '', True


class Table:
    def __init__(self, path):
        self.path = Path(path)
        self.rows = []
        text, self.enc, self.bom = read_text(self.path)
        self.ext = self.path.suffix.lower()
        if self.ext == '.json':
            self.data = loads(text)
            self._json(self.data, '', True)
        elif self.ext in ('.csv', '.tsv'):
            self.sep = '\t' if self.ext == '.tsv' else delimiter(text)
            self.nl = '\r\n' if '\r\n' in text else '\n'
            self.data = list(csv.reader(io.StringIO(text, newline=''), delimiter=self.sep, strict=True))
            self._csv()
        else:
            self._txt(text)
        if not self.rows:
            raise ValueError('未识别到文本字段或表格为空')

    def _csv(self):
        if not self.data:
            return
        head = self.data[0]
        names = {v.strip().lower(): i for i, v in enumerate(head)}
        src = column(names, SOURCE)
        if src is None:
            raise ValueError('CSV 缺少 source、src、SourceString 或原文列')
        dst = column({k:v for k,v in names.items() if v != src}, TARGET)
        key = column(names, KEYS)
        if dst is None:
            dst = len(head)
            head.append('target')
        for i, rec in enumerate(self.data[1:], 2):
            if not rec:
                continue
            if len(rec) > len(head) or src >= len(rec):
                raise ValueError('第 %s 行列数错误' % i)
            rec.extend([''] * (len(head)-len(rec)))
            ctx = str(i) if key is None else rec[key]
            self.rows.append(Row(rec, dst, rec[src], ctx, rec[dst]))

    def _txt(self, text):
        self.ext, self.data = '.json', {'rows': []}
        matches = list(re.finditer(r'(?m)^原文[：:][ \t]?', text))
        if matches:
            for i, m in enumerate(matches):
                section = text[m.end():matches[i+1].start() if i+1 < len(matches) else None]
                parts = re.split(r'\r?\n(?:[ \t]*\r?\n)*(?=={4,}|[一二三]、|数据记录|来源路径|精确位置)', section, 1)
                src = parts[0].rstrip('\r\n')
                context = parts[1] if len(parts)>1 else ''
                self._line(i+1, src, context)
        elif re.search(r'(?m)^(?:文本溯源导出|导出时间：|来源路径：|精确位置：)', text):
            raise ValueError('文本定位记录缺少原文')
        else:
            for i, src in enumerate(text.splitlines(), 1):
                self._line(i, src, '')

    def _line(self, ident, src, ctx):
        obj = {'id':ident, 'src':src, 'target':'', 'context':ctx}
        self.data['rows'].append(obj)
        self.rows.append(Row(obj, 'target', src, ctx or str(ident)))

    def _json(self, obj, ctx, root=False):
        if isinstance(obj, list):
            for i, val in enumerate(obj):
                if isinstance(val, str) and (root or ctx == 'rows'):
                    self.rows.append(Row(obj, i, val, str(i)))
                elif isinstance(val, (dict,list)):
                    self._json(val, ctx)
            return
        if not isinstance(obj, dict):
            return
        if isinstance(obj.get('Values'), list) and 'FileName' in obj:
            for val in obj['Values']:
                if not isinstance(val, dict) or not isinstance(val.get('Original'), str):
                    raise ValueError('KissE Values 条目格式错误')
                self.rows.append(Row(val, 'NewValue', val['Original'], str(obj['FileName']), val.get('NewValue')))
            return
        names = {k.lower(): k for k in obj}
        src = column({k:v for k,v in names.items() if isinstance(obj[v],str) and obj[v]}, SOURCE)
        is_record = (not root or len(obj) == 1 or set(names) & (set(KEYS+TARGET) |
                     {'$type','context','cultureinvariantstring','sourcestring'}))
        if src is not None and is_record:
            dst = column({k:v for k,v in names.items() if v!=src and (obj[v] is None or isinstance(obj[v],str))}, TARGET)
            if not dst:
                dst = src if src.lower() in ('sourcestring','localizedstring','cultureinvariantstring','ftext') else 'target'
            label = str(obj.get(column(names, KEYS), ctx))
            self.rows.append(Row(obj, dst, obj[src], label, obj.get(dst,'')))
        elif root and all(isinstance(v,str) or v is None for v in obj.values()):
            if set(names) & {'$type','filename','baseurl','protectedkey','apikey','password','token'}:
                raise ValueError('配置或元数据文件，已跳过')
            for k, val in obj.items():
                self.rows.append(Row(obj, k, k, '', val, '元数据字段' if k.lower() in META and val else ''))
        for key, val in obj.items():
            if isinstance(val,(dict,list)) and key.lower() not in META:
                self._json(val, key)

    def encode(self):
        if self.ext == '.json':
            out = dumps(self.data)
            if loads(out) != self.data:
                raise ValueError('JSON 复读校验失败')
        else:
            buf = io.StringIO(newline='')
            csv.writer(buf, delimiter=self.sep, lineterminator=self.nl).writerows(self.data)
            out = buf.getvalue()
            if list(csv.reader(io.StringIO(out, newline=''), delimiter=self.sep)) != self.data:
                raise ValueError('CSV 复读校验失败')
        return self.bom + out.encode(self.enc)
