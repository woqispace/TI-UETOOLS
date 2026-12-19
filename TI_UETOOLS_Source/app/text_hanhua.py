"""Structured text localization endpoints. No chat, tool calls or conversation state."""
import csv
import hashlib
import io
import json
from pathlib import Path
import re
import threading
import time
import uuid

from hanhua_formats import Table, Row, dumps, loads, invalid, read_text, delimiter, clean_translation
from hanhua_kisse import KissE, atomic, csv_bytes
import hanhua_terms

_LOCK = threading.RLock()
_ACTIVE = None
DEFAULT = '保留英文标点。统一物品、技能和人物称谓。菜单简短，台词符合角色语气。'
EXTS = {'.txt','.csv','.tsv','.json','.uasset'}


class Cancelled(Exception):
    pass


def prompt_file(app):
    return app.DATA / 'ai-prompts' / 'text_hanhua.md'


def prompt(app):
    path = prompt_file(app)
    return path.read_text(encoding='utf-8-sig') if path.is_file() else DEFAULT


def glossary(app):
    path = app.DATA / 'glossary.csv'
    if not path.is_file():
        return {}
    text = read_text(path)[0]
    terms = {}
    for rec in csv.reader(io.StringIO(text, newline=''),delimiter=delimiter(text)):
        if len(rec)<2 or rec[0].strip().lower() in ('source','src','原文','术语','term'):
            continue
        if rec[0].strip() and rec[1].strip() and not invalid(rec[0],rec[1]):
            terms[rec[0]] = rec[1]
    return terms


def json_response(reply, entries):
    raw = re.sub(r'^' + chr(96)*3 + r'(?:json)?\s*|\s*' + chr(96)*3 + '$', '', reply.strip(), flags=re.I)
    data = loads(raw)
    if not isinstance(data,dict) or set(data) != {'rows'} or not isinstance(data['rows'],list):
        raise ValueError('返回结构错误')
    result = {}
    for item in data['rows']:
        if not isinstance(item,dict) or set(item) != {'id','target'} or type(item['id']) is not int:
            raise ValueError('返回字段错误')
        key = item['id']
        if key not in entries or key in result or not isinstance(item['target'],str):
            raise ValueError('返回 id 或译文无效')
        result[key] = item['target']
    return result


def inputs(body):
    paths = body.get('paths')
    if not isinstance(paths,list) or not 1 <= len(paths) <= 256:
        raise ValueError('请选择文件或目录')
    seen = set()
    for i, s in enumerate(paths,1):
        if not isinstance(s,str) or not s.strip():
            raise ValueError('无效路径')
        p = Path(s.strip().strip('"'))
        if not p.is_absolute() or not p.exists():
            raise ValueError('路径不存在：' + str(p))
        p = p.resolve()
        base = p if p.is_dir() else p.parent
        prefix = Path(str(i).zfill(3)) if len(paths)>1 else Path()
        for f in (sorted(p.rglob('*')) if p.is_dir() else [p]):
            if not f.is_file() or f.is_symlink() or f.resolve() in seen:
                continue
            if base not in f.resolve().parents:
                continue
            seen.add(f.resolve())
            yield f, prefix / f.relative_to(base)


class Job:
    def __init__(self, app, ai, action, body):
        self.app, self.ai, self.action, self.body = app, ai, action, body
        self.ident = uuid.uuid4().hex
        self.stop = threading.Event()
        self.turn = None
        self.ended = False
        # Replace the whole tuple so a poll never mixes counters from two phases.
        self._progress = ('prepare', 0, 0)
        self.logs, self.preview, self.issues = [], [], []
        self.stats = dict(files=0, eligible=0, skipped=0, translated=0, failed=0,
                          errors=0, applied=0, retries=0)
        self.error = self.result = ''
        self.out = None
        self.kisse = None
        self.memo = {}
        self.style = prompt(app)
        self.terms = glossary(app) if action in ('translate','single') else {}
        self.fixed = hanhua_terms.FixedTerms(hanhua_terms.load(app) if action in ('translate','single') else [])
        self.cfg = None

    def log(self, message):
        self.logs.append(str(message)[:650])

    def check(self):
        if self.stop.is_set():
            raise Cancelled()

    def _tracked_files(self, files, phase):
        def counted(path):
            return phase != 'extract' or path.suffix.lower() == '.uasset'

        total = sum(1 for path, _ in files if counted(path))
        done = 0
        self._progress = (phase, done, total)
        for path, rel in files:
            yield path, rel
            if counted(path):
                done += 1
                self._progress = (phase, done, total)

    def snapshot(self, cursor=0):
        phase, completed, total = self._progress
        stats = dict(self.stats)
        if phase in ('translate', 'single'):
            completed, total = stats['translated'], stats['eligible']
        progress = dict(phase=phase, done=completed, total=total)
        logs = self.logs[cursor:cursor+300]
        return dict(ok=not self.error, id=self.ident, done=self.ended and cursor+len(logs)>=len(self.logs),
                    stats=stats, progress=progress, logs=logs, cursor=cursor+len(logs), preview=self.preview[:80],
                    out=str(self.out or ''), error=self.error, result=self.result, stopped=self.stop.is_set())

    def issue(self, file, reason, src='', ctx='', tries=0, kind='未译'):
        self.issues.append([kind,str(file),src,reason,tries,ctx])

    def engine(self):
        if self.kisse is None:
            self.kisse = KissE(self.app,self)
        return self.kisse

    def complete(self, group, retry):
        ai = self.ai
        if ai is None:
            raise RuntimeError('模型组件未加载')
        if not self.cfg:
            self.cfg = ai._resolve()
            # Legacy profiles may have used the model generation as an API path.
            # Normalize only the exact official HTTPS origin, after key binding.
            if (self.cfg['base'] == 'https://api.deepseek.com/v4'
                    and self.cfg['protocol'] == 'openai'):
                self.cfg = dict(self.cfg, base='https://api.deepseek.com')
                self.log('DeepSeek · 已兼容旧 /v4 配置，使用官方同域接口')
        skill = (self.app.CODE/'skills'/'text-hanhua'/'SKILL.md').read_text(encoding='utf-8-sig')
        system = ai.SYSTEM + '\n' + skill
        if retry:
            system += '\n重新逐条核对漏项、语气和原文格式。每个 id 仅填写对应的完整译文。'
        records = []
        for i,row in group.items():
            ctx = re.sub(r'(?:[A-Za-z]:[\\/]|/)[^\r\n]*[\\/]', '', row.context)
            ctx = re.sub(r'\b[\da-fA-F]{32,}\b','',ctx)
            records.append({'id':i,'src':row.src,'context':ctx[:200]})
        fixed = dict(hit for row in group.values() for hit in self.fixed.matches(row.src))
        if fixed:
            system += '\n翻译对照库是强制规则，优先于译风和一般术语。以下词必须按指定译名翻译（忽略英文大小写，不改标签或占位符）：' + dumps(fixed)
        subset = {k:v for k,v in self.terms.items() if k.casefold() not in self.fixed.entries
                  and any(k in r.src for r in group.values())}
        content = dumps({'style':self.style[:3000], 'terms':dict(list(subset.items())[:150]), 'rows':records})
        self.turn = ai.Turn()
        try:
            self.check()
            reply = ai._completion(self.cfg, [{'role':'user','content':content}],
                                   system, self.turn, lambda _:None, stream=False)
        finally:
            self.turn = None
        return json_response(reply,group)

    def translate_group(self, group):
        pending = dict(enumerate(group,1))
        for retry in range(3):
            if not pending:
                return
            self.check()
            if retry:
                self.stats['retries'] += len(pending)
                self.log('重试 %d/2 · %d 条' % (retry,len(pending)))
            for row in pending.values():
                row.tries += 1
            try:
                replies = self.complete(pending,retry)
            except Cancelled:
                raise
            except Exception as exc:
                self.check()
                err = '模型输出不是有效 JSON' if isinstance(exc,json.JSONDecodeError) else str(exc)[:180]
                if self.ai and not isinstance(exc,(ValueError,RuntimeError)):
                    err = self.ai._error_info(exc)['error']
                for row in pending.values():
                    row.error = err
                if not self.cfg or getattr(exc,'code',None) in (401,403):
                    raise ValueError(err)
                continue
            for i,row in list(pending.items()):
                dst = clean_translation(row.src,replies.get(i,''),self.style)
                row.error = invalid(row.src,dst) or self.fixed.error(row.src,dst)
                if not row.error:
                    self.memo[row.src] = dst
                    row.put(dst)
                    del pending[i]
            if pending:
                self.log('待复核 · ' + next(iter(pending.values())).error)

    def remember_fixed(self, row):
        if row.skip and row.skip != '已有译文':
            return
        src = row.src
        if row.skip == '已有译文' and self.fixed.error(src, row.dst):
            row.skip = ''
        match = self.fixed.entries.get(src.strip().casefold())
        if match:
            dst = src[:len(src)-len(src.lstrip())] + match[1] + src[len(src.rstrip()):]
            if not invalid(src,dst):
                self.memo[src] = dst
        if src in self.memo and self.fixed.error(src,self.memo[src]):
            del self.memo[src]

    def translate_rows(self, rows, checkpoint=None):
        waiting = {}
        for row in rows:
            self.remember_fixed(row)
            if row.skip:
                continue
            if row.src in self.memo:
                row.put(self.memo[row.src])
            else:
                waiting.setdefault(row.src,[]).append(row)
        unique = list(waiting.values())
        at = 0
        while at < len(unique):
            self.check()
            group, size = [], 0
            while at < len(unique) and len(group)<24 and size<3200:
                first = unique[at][0]
                group.append(first)
                size += len(first.src)
                at += 1
            try:
                self.translate_group(group)
            finally:
                for first in group:
                    for dup in waiting[first.src][1:]:
                        dup.tries,dup.error = first.tries,first.error
                        if first.done:
                            dup.put(first.dst)
                if checkpoint:
                    with checkpoint.open('a',encoding='utf-8') as f:
                        for row in group:
                            if row.done:
                                f.write(json.dumps([row.src,row.dst],ensure_ascii=False)+'\n')
                self.stats['translated'] += sum(len(waiting[r.src]) for r in group if r.done)
            self.log('已处理 %d/%d 条去重原文' % (at,len(unique)))

    def single(self):
        target = {}
        row = Row(target,'target',self.body['text'],'单串文本')
        if row.skip:
            raise ValueError(row.skip)
        self.stats['eligible'] = 1
        self._progress = ('single', 0, 1)
        self.translate_rows([row])
        if not row.done:
            raise ValueError(row.error or '未取得译文')
        self.stats['translated'] = 1
        self.result = row.dst
        self.log('单串翻译完成')

    def checkpoint(self):
        profile = self.ai.config()['current'] if self.ai else {}
        signature = [self.body['paths'],self.style,self.terms,self.fixed.entries, profile.get('provider'),
                     profile.get('model'),profile.get('baseUrl')]
        key = hashlib.sha256(dumps(signature).encode()).hexdigest()
        file = self.app.HERE/'cache'/'text-hanhua'/(key+'.jsonl')
        file.parent.mkdir(parents=True,exist_ok=True)
        if file.is_file():
            with file.open(encoding='utf-8') as f:
                for line in f:
                    try:
                        src,dst = json.loads(line)
                        if isinstance(src,str) and not invalid(src,dst) and not self.fixed.error(src,dst):
                            self.memo.setdefault(src,dst)
                    except (TypeError,ValueError):
                        continue
            self.log('可复用 %d 条历史译文' % len(self.memo))
        return file

    def preview_rows(self, rows):
        self.preview = [{'src':r.src[:160],'target':r.dst[:160] if r.done or r.skip=='已有译文' else '',
                         'state':r.skip or ('已译' if r.done else r.error or '待译')} for r in rows[:80]]

    def tables(self, files):
        docs, rows = [], []
        targets = set()
        phase = 'extract' if self.action == 'extract' else 'scan'
        for file,rel in self._tracked_files(files, phase):
            self.check()
            if file.suffix.lower() not in EXTS:
                if file.suffix.lower() not in ('.uexp','.ubulk','.uptnl'):
                    self.issue(rel,'不支持的文件格式',kind='跳过')
                    self.stats['skipped'] += 1
                continue
            try:
                if file.suffix.lower()=='.uasset':
                    if self.action != 'extract':
                        if len(self.body['paths']) == 1 and Path(self.body['paths'][0].strip().strip('"')).is_file():
                            raise ValueError('蓝图请先在「资产 → KissE」抽取 JSON，再翻译表格')
                        self.issue(rel,'蓝图请先在「资产 → KissE」抽取 JSON',kind='跳过')
                        self.stats['skipped'] += 1
                        continue
                    file = self.engine().extract(file,rel)
                    rel = rel.with_suffix('.json')
                elif self.action=='extract':
                    continue
                if file.name.lower() in {'ai-settings.json','settings.json','catalog.json','aeskey.txt','glossary.csv','ai-glossary.csv'}:
                    raise ValueError('配置或密钥文件已排除')
                doc = Table(file)
                name = rel if doc.ext==rel.suffix.lower() else rel.with_name(rel.name+doc.ext)
                if name in targets:
                    raise ValueError('同名输出冲突，请将资产和表格分批处理')
                targets.add(name)
                docs.append((rel,doc))
                self.stats['files'] += 1
                n = 0
                for row in doc.rows:
                    if self.action == 'translate':
                        self.remember_fixed(row)
                    if row.skip:
                        self.issue(rel,row.skip,row.src,row.context,kind='跳过')
                        self.stats['skipped'] += 1
                        if row.skip=='已有译文':
                            self.memo.setdefault(row.src,row.dst)
                    else:
                        n += 1
                        row.context = str(rel.name)+' · '+row.context
                rows.extend(doc.rows)
                self.stats['eligible'] += n
                self.log('%s · 可译 %d，跳过 %d' % (rel,n,len(doc.rows)-n))
                if len(self.preview)<80:
                    self.preview_rows(rows)
            except Cancelled:
                raise
            except Exception as exc:
                self.file_error(rel,exc)
        if not docs:
            raise ValueError('没有可处理的文件，请查看输出')
        if self.action!='translate':
            return
        checkpoint = self.checkpoint()
        self.stats['translated'] = sum(1 for r in rows if not r.skip and r.src in self.memo)
        self._progress = ('translate', 0, self.stats['eligible'])
        try:
            self.translate_rows(rows,checkpoint)
        finally:
            self.preview_rows(rows)
            for rel,doc in docs:
                for row in doc.rows:
                    if not row.skip and not row.done:
                        self.stats['failed'] += 1
                        self.issue(rel,row.error or ('已停止' if self.stop.is_set() else '未执行'),row.src,row.context,row.tries)
                try:
                    name = rel if doc.ext==rel.suffix.lower() else rel.with_name(rel.name+doc.ext)
                    atomic(self.out/'translated'/name,doc.encode())
                except Exception as exc:
                    self.file_error(rel,exc)
        if self.stats['failed']:
            self.error = '有 %d 条未译，请检查未译清单' % self.stats['failed']

    def file_error(self, rel, exc):
        self.stats['errors'] += 1
        self.issue(rel,str(exc)[:500],kind='文件错误')
        self.log('%s · 失败 · %s' % (rel,exc))

    def apply(self, files):
        root = Path(self.body['json'].strip().strip('"'))
        if not root.is_absolute() or not root.exists():
            raise ValueError('请选择译文 JSON 或与资产目录对应的 JSON 目录')
        assets = [(p,r) for p,r in files if p.suffix.lower()=='.uasset']
        if not assets or (root.is_file() and len(assets)!=1):
            raise ValueError('请选择单个资产与对应 JSON，或两个相同结构的目录')
        for asset,rel in self._tracked_files(assets, 'apply'):
            self.check()
            try:
                if asset.drive.upper()=='C:':
                    raise ValueError('请将资产复制到非系统盘后再回写')
                jp = root / rel.with_suffix('.json') if root.is_dir() else root
                if not jp.is_file() or jp.suffix.lower()!='.json':
                    raise ValueError('找不到对应 JSON：'+str(jp))
                count = self.engine().apply(asset,rel,jp)
                self.stats['applied'] += count
                self.stats['files'] += 1
            except Cancelled:
                raise
            except Exception as exc:
                self.file_error(rel,exc)

    def run(self):
        try:
            self.memo.update(self.terms)
            if self.action=='single':
                self.single()
                return
            folder = 'KissE' if self.action in ('extract','apply') else 'ai_translate'
            base = Path(self.app._vars()['outdir']).resolve() / folder
            if base.drive.upper()=='C:':
                base = self.app.HERE/'output'/folder
            files = list(inputs(self.body))
            self.out = base / (time.strftime('%Y%m%d-%H%M%S')+'-'+self.ident[:6])
            self.out.mkdir(parents=True)
            self.log('输出 · '+str(self.out))
            if self.action=='apply':
                self.apply(files)
            else:
                self.tables(files)
            if not self.error and self.stats['errors']:
                self.error = '%s 个文件处理失败，请查看输出' % self.stats['errors']
        except Cancelled:
            self.log('已停止，已保存完成的批次')
        except Exception as exc:
            self.error = str(exc)[:450]
            if self.action=='single':
                self.stats['failed'] = 1
                self.issue('单串',self.error,self.body['text'],tries=1+self.stats['retries'])
                self.out = self.app.HERE/'output'/'ai_translate'/('single-'+self.ident[:10])
        finally:
            try:
                if self.out:
                    header = ['类型','文件','原文','原因','尝试次数','来源记录']
                    for title,skip in [('未译清单',False),('跳过清单',True)]:
                        items = [r for r in self.issues if (r[0]=='跳过') == skip]
                        atomic(self.out/(title+'.csv'),csv_bytes([header]+items))
                    atomic(self.out/'统计.json',dumps(self.stats).encode('utf-8'))
            except Exception as exc:
                self.error = '清单保存失败：'+str(exc)
            if self.error:
                self.log(self.error)
            if self.kisse:
                self.kisse.close()
            self.cfg = self.turn = None
            self.memo.clear()
            self.issues.clear()
            self.ended = True


def dispatch(route, data, app, ai):
    global _ACTIVE
    if not isinstance(data,dict):
        raise ValueError('只接受结构化 JSON 对象')
    fields = {'config':{'provider','baseUrl','model','key','clearKey'}, 'prompt':{'text','reset'},
              'glossary':{'op','rows','revision','path'},
              'single':{'text'}, 'scan':{'paths'}, 'extract':{'paths'}, 'translate':{'paths'},
              'apply':{'paths','json','confirm'}, 'status':{'id','cursor'}, 'stop':{'id'}}
    if route not in fields or set(data)-fields[route]:
        raise ValueError('仅支持文本汉化，请检查请求字段')
    with _LOCK:
        if route=='glossary':
            return hanhua_terms.manage(app, data)
        if route=='config':
            if not ai:
                raise ValueError('AI 配置模块未加载')
            if data and _ACTIVE and not _ACTIVE.ended:
                raise ValueError('请等待任务结束再修改模型配置')
            allowed = ('gemini', 'openai', 'anthropic', 'zhipu', 'deepseek')
            if data and data.get('provider') and data.get('provider') not in allowed:
                raise ValueError('AI 文本翻译暂只支持 Gemini、GPT、Claude、GLM、DeepSeek')
            cfg = ai.config(data or None)
            providers = [p for p in cfg['providers'] if p.get('id') in allowed]
            return dict(ok=True,current=cfg['current'],providers=providers)
        if route=='prompt':
            if data:
                value = DEFAULT if data.get('reset') is True else data.get('text')
                if not isinstance(value,str) or len(value)>3000:
                    raise ValueError('译风说明不超过 3000 字')
                atomic(prompt_file(app),value.encode('utf-8'))
            return dict(ok=True,text=prompt(app),terms=len(glossary(app)))
        if route in ('status','stop'):
            if not _ACTIVE or _ACTIVE.ident != data.get('id'):
                raise ValueError('任务已结束或不存在')
            if route=='stop' and not _ACTIVE.ended:
                _ACTIVE.stop.set()
                if _ACTIVE.turn:
                    _ACTIVE.turn.stop()
            return _ACTIVE.snapshot(max(0,int(data.get('cursor',0))))
        if _ACTIVE and not _ACTIVE.ended:
            raise ValueError('已有汉化任务运行中')
        if route=='single' and (not isinstance(data.get('text'),str) or not 0<len(data['text'].strip())<=6000):
            raise ValueError('请填入 1 至 6000 字的原文')
        if route=='apply' and (data.get('confirm') is not True or not isinstance(data.get('json'),str)):
            raise ValueError('回写前请核对资产与译文文件')
        _ACTIVE = Job(app,ai,route,data)
        threading.Thread(target=_ACTIVE.run,daemon=True).start()
        return dict(ok=True,id=_ACTIVE.ident)
