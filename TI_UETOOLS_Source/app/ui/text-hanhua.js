/* V1.5.0 · Text-only localization. No messages, chat sessions or tool prompts. */
(() => {
  'use strict';
  const key = 'text:text_ai';
  const box = document.createElement('div');
  box.id = 'tiHanhua';
  box.hidden = true;
  box.innerHTML = `
    <div class="hh-nav">
      <button type="button" data-page="batch" aria-pressed="true">批量汉化</button>
      <button type="button" data-page="single">单串翻译</button>
      <button type="button" data-page="settings">模型与提示词</button>
    </div>
    <section data-view="batch">
      <div class="hh-label"><label for="hhInput">文件或目录</label><span>每行一个路径 · CSV / TSV / JSON / TXT</span></div>
      <textarea id="hhInput" rows="2" spellcheck="false" placeholder="粘贴文件列表，或选择文本定位导出目录"></textarea>
      <div class="hh-row">
        <button class="btn primary" data-start="translate">开始 / 续译</button>
        <button class="btn ghost" data-start="scan">扫描清单</button>
        <button class="mini" data-pick-hh="hhInput">添加文件</button>
        <button class="mini" data-pick-hh="hhInput" data-dir>添加目录</button>
        <button class="mini" id="hhClear">清空</button>
      </div>
      <small>扫描仅在本机进行。开始翻译后，模型将收到待译文本、相关上下文和术语。译文另存，源表保留。</small>
    </section>
    <section data-view="single" hidden>
      <div class="hh-grid">
        <label>原文<textarea id="hhSource" rows="4" maxlength="6000" spellcheck="false" placeholder="粘贴游戏台词或界面文字"></textarea></label>
        <label>简体中文<textarea id="hhResult" rows="4" readonly placeholder="译文显示在这里"></textarea></label>
      </div>
      <div class="hh-row">
        <button class="btn primary" data-start="single">翻译原文</button>
        <small id="hhSingleNote">仅翻译原文，保留占位符与格式标签。</small>
      </div>
    </section>
    <section data-view="asset" hidden>
      <div class="hh-row"><span id="hhUag">沿用资产浏览的 UE 版本与 mapping</span><button class="mini" id="hhMapping">更换版本 / mapping</button></div>
      <label for="hhAsset">原资产或目录</label>
      <div class="hh-row"><input class="hh-flex" id="hhAsset" autocomplete="off" spellcheck="false" placeholder=".uasset 或资产目录"><button class="mini" data-pick-hh="hhAsset">文件</button><button class="mini" data-pick-hh="hhAsset" data-dir>目录</button></div>
      <label for="hhJson">译文 JSON 或同结构目录</label>
      <div class="hh-row"><input class="hh-flex" id="hhJson" autocomplete="off" spellcheck="false" placeholder="仅回写时需要"><button class="mini" data-pick-hh="hhJson">文件</button><button class="mini" data-pick-hh="hhJson" data-dir>目录</button></div>
      <small>适用于蓝图中的显示文字，如 Undress 和 Tutorial。带本地化键的文本请用「文本 → 文本locres」。</small>
      <div class="hh-row"><button class="btn primary" data-start="apply">回写并校验</button>
        <button class="btn ghost" data-start="extract">抽取 JSON</button>
        <button class="btn ghost" id="hhTransfer" disabled>送往 AI文本翻译</button>
        <label class="hh-confirm"><input type="checkbox" id="hhConfirm">校验通过后备份并替换原资产</label>
      </div>
    </section>
    <section data-view="settings" hidden>
      <div class="hh-grid">
        <label>供应商<select id="hhVendor"></select></label>
        <label>模型<input id="hhModel" list="hhModels" spellcheck="false"><datalist id="hhModels"></datalist></label>
        <label>接口地址<input id="hhUrl" autocomplete="off" spellcheck="false"></label>
        <label>API Key<input id="hhKey" type="password" autocomplete="new-password" placeholder="留空保留已保存的密钥"></label>
      </div>
      <div class="hh-row"><button class="mini" id="hhSaveModel">保存模型</button><small id="hhProfile"></small></div>
      <label for="hhStyle">优化提示词</label>
      <textarea rows="3" id="hhStyle" maxlength="3000" placeholder="补充称谓、术语偏好、语气和本土化风格"></textarea>
      <div class="hh-row"><button class="btn primary" id="hhSaveStyle">保存提示词</button><button class="mini" id="hhReset">恢复默认</button><small id="hhTerms"></small></div>
      <div id="hhBook">
        <div class="hh-label"><strong>翻译对照库</strong><small id="hhBookStatus" role="status">载入中…</small></div>
        <small>固定译名优先于译风和普通术语。英文忽略大小写，优先匹配完整长词。导入后请核对并保存。</small>
        <div class="hh-row">
          <button class="btn primary" id="hhSaveBook">保存对照库</button>
          <button class="mini" id="hhAdd">添加词条</button>
          <button class="mini" id="hhImport">导入 CSV</button>
          <button class="mini" id="hhExport">导出 CSV</button>
          <button class="mini" id="hhReload">重新载入</button>
        </div>
        <div id="hhWords"><table><thead><tr><th>原文</th><th>指定译名</th><th>备注</th><th>操作</th></tr></thead><tbody></tbody></table></div>
      </div>
    </section>
    <div class="hh-row hh-summary">
      <button class="mini" id="hhStop" disabled>停止</button>
      <button class="mini" id="hhOpen" disabled>打开输出目录</button>
      <span id="hhState" role="status">就绪</span>
    </div>
    <!-- The shared progress view is mounted above .hh-summary. -->
    <div id="hhPreview" hidden><table><thead><tr><th>原文</th><th>译文</th><th>状态</th></tr></thead><tbody></tbody></table></div>
    <input id="hhPicker" hidden>`;
  enhanceAllSelects(box);
  const $h = id => box.querySelector('#hh' + id);
  const ask = (action, data = {}) => api('/api/text/hanhua/' + action, data);
  const viewKey = () => page === 'asset' ? 'uasset:kisse' : key;
  function showFeedback() {
    const current = taskData.get(viewKey()) || {};
    $h('State').textContent = current.s || '就绪';
    $h('State').classList.toggle('hh-error',!!current.bad);
    $h('Open').disabled=!current.out;
    $h('Open').title=current.out || '';
    TaskMeter.showText(viewKey());
    $h('Stop').disabled=!running || running==='starting' || owner !== viewKey();
  }
  const state = (s, bad=false, target=viewKey()) => {
    taskData.set(target, {s, bad, out:taskData.get(target)?.out});
    showFeedback();
    setStatus(s, bad ? 'bad' : '',target);
  };
  const safe = fn => async (...args) => {
    try { await fn(...args); } catch (err) { state(err.message || String(err),true); }
  };
  const must = r => { if (!r || !r.ok) throw new Error(r?.error || '操作失败'); return r; };
  let page = 'batch', running = '', action = '', output = '', cursor = 0;
  let owner = key, lastTextPage = 'batch', extracted = '', transferred = '';
  const taskData = new Map();
  let providers = [], profile = null, settingsLoaded = false, rows = [];
  function draw() {
    $h('Preview').hidden = page !== 'batch' || !rows.length;
    const body = $h('Preview').querySelector('tbody');
    body.replaceChildren();
    rows.forEach(r => {
      const tr = body.insertRow();
      for (const value of [r.src,r.target,r.state]) tr.insertCell().textContent = value;
    });
  }
  function selectProvider() {
    const p = providers.find(x=>x.id===$h('Vendor').value);
    if (!p) return;
    const cur = profile.provider===p.id ? profile : null;
    $h('Url').value = cur ? cur.baseUrl : p.base_url;
    $h('Models').replaceChildren(...p.models.map(m=>new Option(m,m)));
    $h('Model').value = cur?.model || p.models[0] || '';
    $h('Key').value = '';
    $h('Profile').textContent = cur?.hasKey ? '已加密保存 ' + cur.mask : (p.needs_key ? '留空保留此供应商原密钥' : '可使用本地模型');
  }
  async function editStyle(data) {
    const r = must(await ask('prompt',data));
    $h('Style').value = r.text;
    $h('Terms').textContent = 'data\\glossary.csv · '+r.terms+' 条术语';
  }
  let bookDirty=false, bookRevision='', bookLoaded=false;
  const termBody=$h('Words').querySelector('tbody');
  const bookMessage=(text,bad=false)=>{
    $h('BookStatus').textContent=text;
    $h('BookStatus').classList.toggle('hh-error',bad);
  };
  const edited=()=>{bookDirty=true;bookMessage(termBody.rows.length+' 条 · 尚未保存');};
  function addTerm(values=[]) {
    const tr=termBody.insertRow();
    ['原文','指定译名','备注'].forEach((name,i)=>{
      const input=document.createElement('input');
      input.setAttribute('aria-label',name);
      input.dataset.noclr='1';
      input.autocomplete='off';
      input.spellcheck=false;
      input.maxLength=i===2 ? 1000 : 256;
      input.value=values[i] || '';
      input.oninput=edited;
      tr.insertCell().append(input);
    });
    const del=document.createElement('button');
    del.type='button';
    del.textContent='删除';
    del.className='mini';
    del.onclick=()=>{tr.remove();edited();};
    tr.insertCell().append(del);
    return tr;
  }
  const bookRows=()=>Array.from(termBody.rows,tr=>
    Array.from(tr.querySelectorAll('input'),input=>input.value.trim())).filter(r=>r.some(Boolean));
  function fillBook(rows) {
    termBody.replaceChildren();
    for (const rec of rows) addTerm(rec);
    if (!rows.length) addTerm();
  }
  const bookAction=fn=>async()=>{
    const busy=$h('Book');
    busy.inert=true;
    try {await fn();}
    catch(e) {bookMessage(e.message||String(e),true);}
    finally {busy.inert=false;}
  };
  const loadBook=bookAction(async()=>{
    const result=must(await ask('glossary'));
    bookRevision=result.revision;
    fillBook(result.rows);
    bookDirty=false;
    bookLoaded=true;
    bookMessage(result.rows.length+' 条 · data\\ai-glossary.csv');
  });
  $h('Reload').onclick=loadBook;
  $h('Add').onclick=()=>{
    const first=termBody.rows[0];
    const row=first && termBody.rows.length===1 && !bookRows().length ? first : addTerm();
    row.querySelector('input').focus();
  };
  $h('SaveBook').onclick=bookAction(async()=>{
    if (!bookLoaded) throw new Error('请先重新载入对照库');
    const res=must(await ask('glossary',{op:'save',rows:bookRows(),revision:bookRevision}));
    bookRevision=res.revision;
    bookDirty=false;
    fillBook(res.rows);
    bookMessage('已保存 '+res.rows.length+' 条 · 下次翻译生效');
  });
  $h('Import').onclick=bookAction(async()=>{
    const pick=await api('/api/pickfile',{filter:'CSV (*.csv)|*.csv'});
    if(!pick?.path) {if (pick?.error) throw new Error(pick.error); return;}
    const res=must(await ask('glossary',{op:'import',path:pick.path}));
    const merged=new Map(bookRows().map(r=>[r[0].toLowerCase(),r]));
    for (const row of res.rows) merged.set(row[0].toLowerCase(),row);
    fillBook([...merged.values()]);
    edited();
    bookMessage('已合并 '+res.rows.length+' 条，同名词采用导入值 · 尚未保存');
  });
  $h('Export').onclick=bookAction(async()=>{
    const res=must(await ask('glossary',{op:'export',rows:bookRows()}));
    bookMessage('已导出 ai-glossary.csv'+(bookDirty?' · 本地修改尚未保存':''));
    must(await api('/api/open',{what:'path',path:res.out}));
  });
  async function loadSettings() {
    const r = must(await ask('config'));
    providers = r.providers;
    profile = r.current;
    $h('Vendor').replaceChildren(...providers.map(p=>new Option(p.name,p.id)));
    $h('Vendor').value = profile.provider;
    if ($h('Vendor').__tiSync) $h('Vendor').__tiSync();
    selectProvider();
    await editStyle({});
    await loadBook();
    settingsLoaded = true;
  }
  async function uag() {
    const r = await api('/api/uag',{});
    $h('Uag').textContent = r.ok ? 'UE '+(r.version||'未指定')+' · '+(r.mapping?.split(/[\\/]/).pop()||'未指定 mapping') : r.error;
  }
  function changePage(name) {
    page = name;
    if (page !== 'asset') lastTextPage = page;
    box.classList.toggle('hh-asset', page === 'asset');
    box.querySelector('.hh-nav').hidden = page === 'asset';
    box.querySelectorAll('[data-page]').forEach(b=>b.setAttribute('aria-pressed', String(b.dataset.page===page)));
    box.querySelectorAll('[data-view]').forEach(s=>s.hidden=s.dataset.view!==page);
    showFeedback();
    draw();
    if (page==='asset') safe(uag)();
    if (page==='settings' && !settingsLoaded) safe(loadSettings)();
  }
  $h('Mapping').onclick = () => {
    document.querySelector('#subnav [data-utab="browse"]')?.click();
    document.getElementById('tp_mapsel')?.closest('.tp-row')?.scrollIntoView({block:'center'});
  };
  $h('Vendor').onchange = selectProvider;
  $h('SaveModel').onclick = safe(async () => {
    const r = must(await ask('config',{provider:$h('Vendor').value,baseUrl:$h('Url').value.trim(),
      model:$h('Model').value.trim(),key:$h('Key').value}));
    profile = r.current;
    selectProvider();
    state(profile.configured ? '模型已保存' : '已保存，请补全模型或密钥',!profile.configured);
  });
  $h('SaveStyle').onclick = safe(async()=>{ await editStyle({text:$h('Style').value}); state('已保存优化提示词'); });
  $h('Reset').onclick = safe(async()=>{ await editStyle({reset:true}); state('已恢复默认提示词'); });
  $h('Open').onclick = safe(async()=>must(await api('/api/open',{what:'path',path:taskData.get(viewKey()).out})));
  $h('Transfer').onclick = () => {
    if (!extracted || running) return;
    transferred = extracted;
    $h('Input').value = transferred;
    rows = [];
    lastTextPage = 'batch';
    LAST_TASK.text = 'text_ai';
    selectModule('text');
  };
  $h('Clear').onclick = () => { $h('Input').value=''; rows=[]; draw(); };
  $h('Stop').onclick = safe(async()=>{ if (running) {await ask('stop',{id:running}); state('正在停止…');} });
  [$h('Asset'),$h('Json')].forEach(el=>el.oninput=()=>{
    $h('Confirm').checked=false;
    if (el===$h('Asset')) {
      $h('Transfer').disabled=true;
      extracted=transferred='';
    }
  });
  function lock(on) {
    box.querySelectorAll('[data-start], [data-pick-hh], #hhClear, #hhSaveModel').forEach(b=>b.disabled=on);
    $h('Stop').disabled=!on;
    TaskMeter.showText(viewKey());
    for (const field of ['Input','Asset','Json','Source']) $h(field).readOnly=on;
  }
  async function pollJob() {
    const r = await ask('status',{id:running,cursor});
    if (!r.stats) throw new Error(r.error || '无法读取任务状态');
    cursor = r.cursor;
    const s = r.stats;
    const counts = r.progress || (action==='translate'
      ? {phase:action, done:s.translated, total:s.eligible} : {phase:action});
    TaskMeter.snapshot(owner, counts);
    if (r.logs.length) appendLog(r.logs,owner);
    if (action==='scan' || action==='translate') {rows=r.preview; draw();}
    let report = '文件 '+s.files+' · 可译 '+s.eligible+' · 跳过 '+s.skipped+' · 已译 '+s.translated;
    if (action==='apply') report = '资产 '+s.files+' · 回写 '+s.applied+' 条';
    if (action==='single') report = r.result ? '译文已生成' : '翻译中';
    if (s.retries) report += ' · 重试 '+s.retries;
    if (s.errors || s.failed) report += ' · 异常 '+(s.errors+s.failed);
    if (!r.done) {state(report,false,owner); return false;}
    TaskMeter.finish(owner, r.stopped ? 'stop' : r.error ? 'error' : 'done', r.error);
    if (action==='single') $h('Result').value=r.result;
    output=r.out;
    taskData.set(owner, {out:output});
    if (action==='extract' && s.files) {
      extracted=output+'\\json';
      $h('Transfer').disabled=false;
      report+=' · 可送往 AI文本翻译';
    }
    if (action==='translate' && s.files && transferred && transferred===$h('Input').value && !r.stopped && !r.error) {
      $h('Json').value=output+'\\translated';
      $h('Confirm').checked=false;
      report+=' · 译文路径已填入「资产 → KissE」，请核对后回写';
    }
    state(r.stopped ? '已停止 · '+report : (r.error || '完成 · '+report), !!r.error,owner);
    if (r.error && output) appendLog(['未译清单 · '+output+'\\未译清单.csv'],owner);
    return true;
  }
  async function start(mode) {
    if (running) return;
    owner = viewKey();
    if (bookDirty && (mode==='translate'||mode==='single')) throw new Error('请先保存翻译对照库，或重新载入已保存的词条');
    const paths = $h('Input').value.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
    let data = {paths};
    if (mode==='single') { data={text:$h('Source').value}; $h('Result').value=''; }
    else if (mode==='apply'||mode==='extract') {
      const asset=$h('Asset').value.trim();
      if (!asset) throw new Error('请选择原资产或目录');
      data={paths:[asset]};
      if (mode==='apply') {
        if (!$h('Confirm').checked || !$h('Json').value.trim()) throw new Error('请核对译文路径并勾选回写确认');
        Object.assign(data,{json:$h('Json').value,confirm:true});
        $h('Confirm').checked=false;
      }
    } else if (!paths.length) throw new Error('请选择文件或目录');
    lock(true);
    running='starting';
    TaskMeter.start(owner, mode);
    if (mode==='extract') {
      extracted=transferred='';
      $h('Transfer').disabled=true;
    }
    state('正在准备…');
    try {
      const r=must(await ask(mode,data));
      running=r.id; cursor=0; action=mode;
      let misses=0;
      for (;;) {
        try { if (await pollJob()) break; misses=0; }
        catch(e) { if (++misses>=3) throw e; }
        await new Promise(resolve=>setTimeout(resolve,420));
      }
    } catch (err) {
      TaskMeter.finish(owner, 'error', err.message || String(err));
      state(err.message||String(err),true,owner);
    }
    finally {running=''; lock(false); showFeedback();}
  }
  function hhPagePop() {
    if (document.body.classList.contains('no-anim')) return;
    const sec = box.querySelector('section[data-view="' + page + '"]');
    if (!sec) return;
    const kids = Array.from(sec.children).filter(el => el && el.getClientRects().length);
    kids.forEach((el, i) => { el.style.setProperty('--bi', String(i)); el.classList.remove('hh-tab-pop'); });
    void sec.offsetWidth;
    kids.forEach(el => el.classList.add('hh-tab-pop'));
  }
  box.querySelectorAll('[data-page]').forEach(b=>b.onclick=()=>{ changePage(b.dataset.page); hhPagePop(); });
  box.querySelectorAll('[data-start]').forEach(b=>b.onclick=safe(()=>start(b.dataset.start)));
  box.querySelectorAll('[data-pick-hh]').forEach(b=>b.onclick=safe(async()=>{
    const el = box.querySelector('#'+b.dataset.pickHh);
    const picker=$h('Picker');
    picker.value='';
    picker.dataset.pick=b.hasAttribute('data-dir')?'dir':'file';
    await pickInto(picker.id);
    if (!picker.value) return;
    el.value=el===$h('Input') ? [...new Set(el.value.split(/\r?\n/).concat(picker.value).filter(Boolean))].join('\n') : picker.value;
    el.dispatchEvent(new Event('input',{bubbles:true}));
  }));
  const renderOriginal = renderPanel;
  function mount() {
    const params = document.getElementById('params');
    if (params.nextElementSibling !== box) params.after(box);
    box.hidden=false;
  }
  window.tiLocalization = {
    hide() {
      box.hidden=true;
      $h('Confirm').checked=false;
    },
    asset(active) {
      if (!active) { this.hide(); return; }
      mount();
      if (page!=='asset') changePage('asset');
      else { showFeedback(); safe(uag)(); }
    }
  };
  renderPanel = function () {
    renderOriginal();
    const active = runKey()===key;
    box.hidden=!active;
    if (!active) return;
    const params = document.getElementById('params');
    mount();
    params.style.display='none';
    const buttons = params.closest('.panel').querySelector('.actions');
    if (buttons) buttons.style.display='none';
    changePage(lastTextPage);
  };
  if (runKey()===key) renderPanel();
})();
