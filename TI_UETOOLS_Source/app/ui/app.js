window.onerror = function(m, src, l, c, e) { document.title = 'ERR: ' + m + ' @' + l; };
'use strict';

/* 全部模块与任务都来自 catalog.json，新增工具只改那个文件 */
let CATALOG = { modules: [], vars: {} };
let VARS = {};
let state = { target: {}, aeskeys: [] };
let curMod = null;
let curTask = null;
let jobId = null;
let since = 0;
let timer = null;
/* ROUND 94: 每个模块各自记住自己的任务与输出，切走再切回来还能看到进度 */
const RUNS = Object.create(null);
const LAST_TASK = Object.create(null);   /* ROUND 95: 每个工具最后用的子功能（仅本次运行内有效） */
function runKey() { return (curMod || 'home') + ':' + (curTask || '-'); }
function runOf(k) {
  const key = k || runKey();
  if (!RUNS[key]) RUNS[key] = { id: null, since: 0, t0: 0, timer: null, lines: [], status: '就绪', cls: '', running: false };
  return RUNS[key];
}

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

async function api(path, body) {
  const opt = body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {};
  const r = await fetch(path, opt);
  const result = await r.json();
  if (body?.op === 'status' && result?.progress?.phase === 'locate') TaskMeter.workspace(result);
  return result;
}

/* ---------------- 侧边栏：一个按钮内分左右两段 ---------------- */
function syncRail() {
  const side = document.querySelector('.side');
  const nav = document.querySelector('#nav');
  if (!side || !nav) return;
  const items = nav.querySelectorAll('.nav-item');
  if (!items.length) return;
  const first = items[0];
  const last = items[items.length - 1];
  const navTop = nav.offsetTop;
  const top = navTop + first.offsetTop + 4;
  const bottom = navTop + last.offsetTop + last.offsetHeight - 4;
  side.style.setProperty('--rail-top', top + 'px');
  side.style.setProperty('--rail-h', Math.max(40, bottom - top) + 'px');
}

function syncRailSoon() {
  [0, 120, 260, 420, 900, 1500, 2100].forEach((d) => setTimeout(syncRail, d));
}

window.addEventListener('resize', syncRail);
document.addEventListener('transitionend', (e) => {
  if (e.target && e.target.classList && e.target.classList.contains('nav-item')) syncRail();
}, true);
window.addEventListener('load', syncRailSoon);


function staggerPanel() {
  const main = document.querySelector('.main');
  if (!main) return;
  if (document.body.classList.contains('no-anim')) return;
  let n = 0;
  const groups = ['#subnav > *', '.panel-head', '#params > *', '.actions > *', '.console-wrap', '.keybar'];
  groups.forEach((sel) => {
    main.querySelectorAll(sel).forEach((el) => {
      el.style.setProperty('--i', String(n++));
    });
  });
}


function pageIn() {
  const main = document.querySelector('.main');
  if (!main) return;
  if (document.body.classList.contains('no-anim')) { main.classList.remove('page-in', 'page-out'); return; }
  staggerPanel();
  main.classList.remove('page-out');
  main.classList.remove('page-in', 'page-in-soft');
  void main.offsetWidth;
  /* ROUND 318: 工具面板（资产查看/FMODEL/DUMP）内容高、重绘量大，
     带位移的入场会在长面板上被看成「抽搐」——这三个只做纯淡入 */
  const _toolMod = (window.CATALOG && (CATALOG.modules || []).find(function (mm) { return mm.id === curMod; }));
  if (_toolMod && _toolMod.kind === 'tool') {
    main.classList.add('page-in-soft');
  } else {
    main.classList.add('page-in');
  }
  clearTimeout(pageIn._t);
  pageIn._t = setTimeout(() => main.classList.remove('page-in', 'page-in-soft'), 900);
}

function pageOut(cb) {
  const main = document.querySelector('.main');
  if (!main || !window.CATALOG || document.body.classList.contains('no-anim')) { cb(); return; }
  main.classList.remove('page-in');
  main.classList.add('page-out');
  clearTimeout(pageOut._t);
  pageOut._t = setTimeout(() => {
    main.classList.remove('page-out');
    cb();
  }, 130);
}

function renderNav() {
  // ROUND 80: 「工具」小标题挂在「主页」下面（主页不是工具）
  $('.side > .side-cap') && $('.side > .side-cap').remove();
  const nav = $('#nav');
  // 已经渲染过就别整块重建（重建会让侧栏闪一下 = 抽搐）
  // ROUND 86: #nav 里还有「工具」小标题，按 .nav-item 数量判断，否则每次切页都重建 → 缩放动画丢失
  if (nav.querySelectorAll('.nav-item').length === (CATALOG.modules || []).length) {
    nav.querySelectorAll('.nav-item').forEach((n) => n.classList.toggle('active', n.dataset.mod === curMod));
    syncRailSoon();
    return;
  }
  nav.innerHTML = CATALOG.modules.map((m) => {
    const soon = m.status !== 'ready';
    return '<div class="nav-item' + (soon ? ' soon' : '') + (m.id === curMod ? ' active' : '') + '" data-mod="' + esc(m.id) + '">' +
        '<button class="ni-main" id="nav_' + esc(m.id) + '"' + (soon ? ' disabled' : '') + '>' +
          '<span class="ni-name">' + esc(m.name) + '</span>' +
          (soon ? '<span class="ni-ver">开发中</span>' : '') +
        '</button>' +
        '<button class="ni-intro" title="看简介"><span class="ni-ico">\u203a</span><span class="ni-txt">\u7b80\u4ecb</span></button>' +
      '</div>';
  }).join('');
  // ROUND 80: 「工具」标题插在「主页」之后（主页不算工具）
  const _cap = document.createElement('div');
  _cap.className = 'side-cap';
  _cap.textContent = (window.I18N && I18N.lang && I18N.lang() === 'en') ? 'TOOLS' : '工具';
  const _home = nav.querySelector('.nav-item[data-mod="home"]');
  if (_home && _home.nextSibling) nav.insertBefore(_cap, _home.nextSibling);
  else if (_home) nav.appendChild(_cap);
  else nav.insertBefore(_cap, nav.firstChild);

  nav.querySelectorAll('.nav-item').forEach((box) => {
    const id = box.dataset.mod;
    box.querySelector('.ni-main').onclick = () => {
      if (box.classList.contains('soon')) return;
      // 已经选中同一个工具就别再播一次切换动画（m18098）
      if (id === curMod) return;
      selectModule(id);
    };
    box.querySelector('.ni-intro').onclick = (e) => { e.stopPropagation(); openIntro(id); };
  });
  syncRailSoon();
}

function moduleById(id) {
  return CATALOG.modules.find((m) => m.id === id);
}


/* ---------- 主页 ---------- */
let homeTyped = false;
let homeAnimated = false;   // 主页入场动画只播一次（m18133）

/* 署名渐显：加动画类，同时兜底把最终态写死（动画因任何原因没跑也不会消失） */
function signFinal(sign) {
  if (!sign) return;
  sign.classList.remove('show');
  sign.style.opacity = '1';
  sign.style.filter = 'none';
  sign.style.transform = 'none';
  sign.style.clipPath = 'none';
  sign.dataset.done = '1';
}

function revealSign(sign, instant) {
  if (!sign) return;
  if (instant || sign.dataset.done === '1') { signFinal(sign); return; }   // 已经播过就别再播
  sign.classList.add('show');
  setTimeout(() => signFinal(sign), 1350);
}

let homeTimer = null;
let homePlayed = false;

function typeHome() {
  const box = $('#homeType');
  const sign = document.querySelector('.home-sign');
  if (!box) return;
  const text = '欢迎使用TI工具箱';
  box.textContent = '';
  if (sign) { sign.classList.remove('show'); delete sign.dataset.done; }
  let i = 0;
  // 兜底：动画/定时器万一被节流，4 秒后强制定格（不会出现"文字没了"
  const guard = setTimeout(() => {
    const b2 = $('#homeType');
    if (b2) b2.textContent = text;
    signFinal(document.querySelector('.home-sign'));   // 直接定格，绝不重播
  }, 4000);
  const tick = () => {
    if (i <= text.length) {
      box.textContent = text.slice(0, i);
      i += 1;
      homeTimer = setTimeout(tick, 150);
      } else if (sign) {
      // 大字打完，署名从左往右缓缓浮出
      revealSign(sign, false);
    }
  };
  tick();
}

let changelogRequest = 0;
async function loadChangelog() {
  const request = ++changelogRequest;
  const box = $('#homeLog');
  if (!box || document.querySelector('#homeLogBox .log-tab.on')?.dataset.view === 'road') return;
  /* ROUND 44: 更新日志也跟随语言（英文读 changelog.en.md） */
  const _en = (window.I18N?.lang?.() || localStorage.getItem('ti-lang')) === 'en';
  box.textContent = _en ? 'Loading…' : '加载中…';
  try {
    const r = await api('/api/changelog', { lang: _en ? 'en' : 'zh' });
    if (request !== changelogRequest) return;
    box.textContent = (r && r.text) ? r.text
      : (_en ? '(no changelog yet — put changelog.md next to the exe)' : '（还没有更新日志，写 changelog.md 放在 exe 旁边即可）');
  } catch (e) {
    if (request !== changelogRequest) return;
    box.textContent = (_en ? 'Read failed: ' : '读取失败：') + e.message;
  }
}

function showHome(on) {
  const home = $('#homePane');
  if (!home) return;
  home.hidden = !on;                       // 覆盖层显隐，下面的面板不动 → 无重排
  if (on) {
    // 入场动画只在第一次进主页时播；之后来回切都不再重播（m18133）
    if (!homeAnimated) {
      homeAnimated = true;
      home.classList.remove('home-in');
      void home.offsetWidth;
      home.classList.add('home-in');
      clearTimeout(showHome._t);
      showHome._t = setTimeout(() => home.classList.remove('home-in'), 900);
    }
  }
  const main = document.querySelector('.main');
  if (main) main.classList.toggle('home-mode', !!on);
  document.body.classList.toggle('on-home', !!on);
  syncRailSoon();
  if (on) {
    clearTimeout(homeTimer);
    if (!homePlayed) {
      homePlayed = true;
      typeHome();
    } else {
      const box = $('#homeType');
      if (box) box.textContent = '欢迎使用TI工具箱';
      const sign = document.querySelector('.home-sign');
      if (sign) {
        sign.classList.remove('show');        // 去掉动画类，避免 display 切换时重播
        sign.style.opacity = '1';
        sign.style.filter = 'none';
        sign.style.transform = 'none';
        sign.style.clipPath = 'none';
      }
    }
    const _hb = document.getElementById('homeLogBox');
    if (_hb) setLogCollapsed(_hb, true);
    loadChangelog();
  }
}


/* 每个工具的目录标签 / key 面板策略 */
function applyModuleChrome(mod) {
  const kmode = (mod && mod.keysPanel) || 'none';
  document.body.classList.toggle('key-module', kmode !== 'none');
  const keys = document.querySelector('.keys');
  const mode = (mod && mod.keysPanel) || 'none';
  if (keys) {
    keys.hidden = (mode === 'none');
    keys.classList.toggle('collapsed', mode === 'collapsible');
      document.body.classList.toggle('key-collapsed', mode === 'collapsible');
      const kb = keys.parentElement;
      if (kb && kb.classList.contains('keybar')) kb.classList.toggle('open', mode === 'always');   // 其它工具默认折叠
    keys.classList.remove('drawer', 'open');
  }
  if (!mod) return;
  const LABELS = { keys: '游戏目录', utoc: '游戏文件夹（拖入后自动识别）', text: '资产目录（解包后的 CONTENT）', sig: '游戏 Shipping 路径（.exe）', pak: '游戏目录' };
  const lab = document.querySelector('#dirbar .topbar label');
  if (lab) lab.textContent = mod.dirLabel || LABELS[mod.id] || '游戏目录';
  /* ROUND 331: 要「一个文件」的模块（绕签名 = Shipping exe）按钮文案改成「选择文件」 */
  const _bf = document.getElementById('browse');
  if (_bf) {
    const _d = String(mod.dir || '').toLowerCase();
    const _isF = /^(exe|dll|pak|usmap|locres|csv|uasset|umap)$/.test(_d);
    _bf.textContent = _isF ? '选择文件' : '查找目录';
    const _gi = document.getElementById('game');
    if (_gi) _gi.placeholder = _isF
      ? '这个工具要一个 .exe：可直接粘贴完整路径，或点「选择文件」'
      : (mod.id === 'workflow'
        ? '把游戏文件夹拖进来；拖入无反应就点「查找目录」，会自动识别并缓存 Shipping.exe 与 Paks'
        : '可直接 Ctrl+V 粘贴路径，或点「查找目录」手动选择');
  }
  const _pathSpans = document.querySelectorAll('#dirbar .paths .path span');
  if (_pathSpans[0]) _pathSpans[0].textContent = mod.id === 'workflow' ? 'shipping.exe' : 'exe';
  if (_pathSpans[1]) _pathSpans[1].textContent = mod.id === 'workflow' ? 'paks' : 'pak';
  const paths = document.querySelector('#dirbar .paths');
  if (paths) paths.hidden = !(mod.id === 'keys' || mod.id === 'pak' || mod.id === 'workflow');
  /* ROUND 774: 文本模块顶部多一行「PAK 路径」（文本locres / 本地文本定位都要用） */
  const _pkbar = document.getElementById('pakbar');
  if (_pkbar) _pkbar.hidden = mod.id !== 'text';
  const ab = document.getElementById('assetbox');
  if (ab) ab.hidden = (mod.id !== 'uasset');
  const lb = document.getElementById('locresbox');
  if (lb) lb.hidden = (mod.id !== 'uasset');
  const tb = document.getElementById('textmapbox');
  /* ROUND 708: 文本溯源是小工具，只有选中它才出现 */
  if (tb) tb.hidden = !(mod.id === 'text' && curTask === 'textmap');
  /* ROUND 791: 工作流首页会把 .keybar 藏起来，切到别的模块必须恢复，否则 AES KEY 抽屉一直不回 */
  if (mod.id !== 'workflow') document.querySelectorAll('.keybar').forEach(function (k) { k.hidden = false; });
  /* ROUND 803: 工作流首页会把 consolebox 藏起来（paintHome），切到别的模块必须恢复，否则「输出」面板消失 */
  var _cbox = document.getElementById('consolebox');
  if (_cbox) _cbox.hidden = false;
}


/* 自定义历史下拉：点输入框就列出用过的路径（WebView2 不给 datalist 画箭头）*/
let _histPop = null;
let _histCloseT = 0;
let _histOpenedAt = 0;
function popOut(el, done) {
  if (!el) { if (done) done(); return; }
  el.classList.add('pop-out');
  setTimeout(function () { try { el.remove(); } catch (e) {} if (done) done(); }, 130);
}
function closeHistPop() { if (_histCloseT) { clearTimeout(_histCloseT); _histCloseT = 0; } var p = _histPop; _histPop = null; popOut(p); }
/* ROUND 196: 原生滚动条平时透明，滚动/悬停时才显色 */
function sbAutoInit() {
  if (window.__sbAuto) return;
  window.__sbAuto = true;
  const SEL = '.main, #nav, .log, .asset-list, .pane, .keylist, .intro-body, .sel-list, .sel-pop';
  /* ROUND 208: 滚动条三档渐变淡入（.16 → .26 → .36），松手 900ms 后三档淡出 */
  const LV = ['sb-l1', 'sb-l2', 'sb-l3'];
  const mark = function (el) {
    if (!el || !el.classList) return;
    el.classList.add('sb-auto');
    if (el.__sbT) { clearTimeout(el.__sbT); el.__sbT = 0; }
    if (el.__sbS) { clearTimeout(el.__sbS); el.__sbS = 0; }
    if (!el.classList.contains('sb-l3')) {
      el.classList.add('sb-l1');
      el.__sbS = setTimeout(function () { el.classList.add('sb-l2'); }, 70);
    }
    el.__sbT = setTimeout(function () {
      el.classList.remove('sb-l3', 'sb-l2');
      el.classList.add('sb-l1');
      el.__sbS = setTimeout(function () { el.classList.remove('sb-l1'); }, 180);
    }, 900);
  };
  // 先把现有容器都打上 sb-auto（滑块默认透明），新节点由 MutationObserver 补
  document.querySelectorAll(SEL).forEach(function (el) { el.classList.add('sb-auto'); });
  try {
    new MutationObserver(function (ms) {
      ms.forEach(function (m) {
        Array.prototype.forEach.call(m.addedNodes, function (n) {
          if (!n || n.nodeType !== 1) return;
          if (n.matches && n.matches(SEL)) n.classList.add('sb-auto');
          if (n.querySelectorAll) n.querySelectorAll(SEL).forEach(function (x) { x.classList.add('sb-auto'); });
        });
      });
    }).observe(document.body, { childList: true, subtree: true });
  } catch (e) {}
  document.addEventListener('scroll', function (ev) {
    const t = ev.target;
    if (t && t.nodeType === 1 && t.matches && t.matches(SEL)) mark(t);
  }, true);
  document.addEventListener('wheel', function (ev) {
    let n = ev.target;
    while (n && n !== document.body) {
      if (n.matches && n.matches(SEL) && n.scrollHeight > n.clientHeight + 2) { mark(n); break; }
      n = n.parentElement;
    }
  }, { capture: true, passive: true });
  document.addEventListener('mouseover', function (ev) {
    const n = ev.target;
    if (n && n.matches && n.matches(SEL) && n.scrollHeight > n.clientHeight + 2) {
      if (!n.__sbHover) {
        n.__sbHover = 1;
        n.addEventListener('mouseleave', function () { n.classList.remove('sb-on'); }, { once: true });
      }
      mark(n);
    }
  }, { capture: true, passive: true });
}

function attachHist(inp, getList, onDel) {
  if (!inp || inp.dataset.histPopBound) return;
  inp.dataset.histPopBound = '1';
  const open = () => {
    if (_histCloseT) { clearTimeout(_histCloseT); _histCloseT = 0; }
    if (_histPop && Date.now() - _histOpenedAt < 220) return;   // ROUND 151: focus/click 双触发只开一次
    if (_histPop && _histPop.__anchor === inp) { return; }
    const vals = (getList() || []).filter((v) => !!v);
    closeHistPop();
    if (!vals.length) return;
    const pop = document.createElement('div');
    pop.className = 'hist-pop';
    const cur = (inp.value || '').trim();
    // ROUND 31: 第一条 = 最后一次用过的路径，加 last 高亮
    // ROUND 169: 每行末尾一个 ×，只删这一条历史
    pop.innerHTML = vals.map((v, i) => '<div class="hist-item' + (i === 0 ? ' last' : '') + (v === cur ? ' cur' : '') + '" data-v="' + esc(v).replace(/"/g, '&quot;') + '"><span class="hv">' + esc(v) + '</span>' + (onDel ? '<button class="hx" type="button" title="从记录里删掉这一条" data-hx="1">×</button>' : '') + '</div>').join('');
    if (onDel) {
      pop.querySelectorAll('.hist-item').forEach((it) => {
        const hx = it.querySelector('.hx');
        if (!hx) return;
        hx.addEventListener('mousedown', (ev) => { ev.preventDefault(); ev.stopPropagation(); });
        hx.addEventListener('click', (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          const v = it.dataset.v || '';
          try { onDel(v); } catch (e) {}
          it.remove();
          const first = pop.querySelector('.hist-item');
          if (!first) closeHistPop();
          else if (inp.id === 'tmIdxDir') first.classList.add('last');
        });
      });
    }
    document.body.appendChild(pop);
    _histPop = pop;
    pop.__anchor = inp;
    _histOpenedAt = Date.now();
    /* ROUND 301: 阴影提示要绑在真正会滚的那个列表上（弹层是两卡布局时 = .sel-list） */
    if (typeof bindScrollHint === 'function') {
      /* ROUND 371: attachHist 里没有 list 变量（那是 openSelPop 的），
         旧代码 `if (list && list !== pop)` 会抛 ReferenceError，
         导致定位代码永远跑不到 → 历史下拉看不见 */
      bindScrollHint(pop); paintScrollHint(pop);
      requestAnimationFrame(function () { try { paintBands(pop); } catch (e) {} });
      setTimeout(function () { try { paintBands(pop); } catch (e) {} }, 80);
    }
    const r = inp.getBoundingClientRect();
    // absolute 相对文档，避免 .main 的 transform 把 fixed 拉去当包含块（会与输入框重叠）
    pop.style.left = Math.max(8, Math.min(r.left, window.innerWidth - 260)) + 'px';
    pop.style.width = Math.max(240, r.width) + 'px';
    // ROUND 28: 限高 + 自动翻转。先量出内容高度，再按"下方/上方/贴边"三种情况定位，
    // 保证整块浮层始终落在窗口内；内容高于可用空间时压缩高度并启用滚轮。
    pop.style.visibility = 'hidden';
    pop.style.top = '0px';
    const vh = window.innerHeight;
    const vw = window.innerWidth;
    const below = vh - r.bottom - 12;
    const above = r.top - 12;
    let h = pop.offsetHeight;
    const maxAllowed = Math.max(120, vh - 24);
    let finalH = Math.min(h, maxAllowed, 280);
    let placeAbove = false;
    if (below < Math.min(h, 160) && above > below) placeAbove = true;
    const space = placeAbove ? above : below;
    if (finalH > space) finalH = Math.max(96, Math.min(space, maxAllowed));
    pop.style.maxHeight = finalH + 'px';
    pop.style.overflowY = 'auto';
    let top;
    if (placeAbove) {
      top = r.top + window.scrollY - finalH - 6;
      if (r.top - finalH - 6 < 8) top = Math.max(window.scrollY + 8, window.scrollY + r.bottom + 6);
    } else {
      top = r.bottom + window.scrollY + 6;
    }
    // 兜底：绝对坐标 + 高度不能超出文档可视范围
    const maxTop = window.scrollY + vh - finalH - 8;
    if (top > maxTop) top = Math.max(window.scrollY + 8, maxTop);
    pop.style.top = top + 'px';
    pop.style.visibility = '';
    pop.onmousedown = (e) => e.preventDefault();   // 别抢走输入框焦点
    pop.addEventListener('click', (e) => {
      const it = e.target.closest('.hist-item'); if (!it) return;
      inp.value = it.dataset.v;
      inp.dispatchEvent(new Event('change'));
      closeHistPop();
    });
    pop.__anchor = inp;
    _histPop = pop;
    _histOpenedAt = Date.now();
  };
  inp.addEventListener('focus', open);
  inp.addEventListener('click', open);
  inp.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeHistPop(); });
  inp.addEventListener('blur', () => { if (_histCloseT) clearTimeout(_histCloseT); _histCloseT = setTimeout(closeHistPop, 150); });
  window.addEventListener('resize', closeHistPop);
}

function dirStoreKey(modId, field) { return 'dir:' + modId + (field === 'pak' ? ':pak' : ''); }

/* 每个工具各自记住自己的目录（不再全局固定） */
function dirHistKey(id) { return 'dirhist:' + id; }

function dirHistRead(id) {
  try {
    const clean = (arr) => (arr || []).filter(function (v) {
      /* ROUND 375: 拖入产生的临时路径（cache\\drop\\…）不进历史 */
      return v && !/[\\/]cache[\\/]drop[\\/]/i.test(String(v));
    });
    const own = clean(JSON.parse(localStorage.getItem(dirHistKey(id)) || '[]') || []);
    if (own.length) return own;
    /* ROUND 204: 本模块还没记录时，合并其它模块用过的路径，切工具也不会「记录框是空的」 */
    const out = [];
    Object.keys(localStorage).forEach(function (k) {
      if (k.indexOf('dirhist:') !== 0) return;
      let v = [];
      try { v = JSON.parse(localStorage.getItem(k) || '[]') || []; } catch (e) { v = []; }
      v.forEach(function (x) { if (x && out.indexOf(x) < 0) out.push(x); });
    });
    return clean(out).slice(0, 20);
  } catch (e) { return []; }
}

function pushDirHist(id, val) {
  val = (val || '').trim();
  if (!id || !val) return;
  const arr = dirHistRead(id).filter((x) => x !== val);
  arr.unshift(val);
  try { localStorage.setItem(dirHistKey(id), JSON.stringify(arr.slice(0, 10))); } catch (e) {}
}

/* 调试钩子：?seedhist=<路径> 往当前模块的历史里塞一条，便于自测下拉 */
function _seedHistOnce() {
  const m = location.search.match(/[?&]seedhist=([^&]+)/);
  if (!m) return;
  try {
    const v = decodeURIComponent(m[1]);
    pushDirHist(curMod, v);
    fillDirHist(curMod);
    if (location.search.includes('seedhist=')) document.title = 'SEEDED ' + curMod + ' ' + dirHistRead(curMod).length;
  } catch (e) {}
}

function _histDrop(lsKey, val) {
  try {
    const arr = JSON.parse(localStorage.getItem(lsKey) || '[]') || [];
    const next = arr.filter((x) => x !== val);
    localStorage.setItem(lsKey, JSON.stringify(next));
    return next;
  } catch (e) { return []; }
}

function dirHistDel(id, val) { const a = _histDrop(dirHistKey(id), val); if (typeof fillDirHist === 'function') fillDirHist(id); return a; }
function toolHistDel(key, val) { const a = _histDrop(toolHistKey(key), val); return a; }

function toolHistKey(key) { return 'toolhist:' + key; }

function toolHistRead(key) {
  try { return JSON.parse(localStorage.getItem(toolHistKey(key)) || '[]') || []; } catch (e) { return []; }
}

function pushToolHist(key, val) {
  const v = (val || '').trim();
  if (!key || !v) return;
  const arr = toolHistRead(key).filter((x) => x !== v);
  arr.unshift(v);
  try { localStorage.setItem(toolHistKey(key), JSON.stringify(arr.slice(0, 12))); } catch (e) {}
}

function fillDirHist(id) {
  const dl = document.getElementById('dirhist');
  if (!dl) return;
  const arr = dirHistRead(id).slice();
  const cur2 = (($('#game') && $('#game').value) || '').trim();
  if (cur2 && arr.indexOf(cur2) < 0) arr.unshift(cur2);
  dl.innerHTML = arr.map((v) => '<option value="' + esc(v) + '"></option>').join('');
}

/* ROUND 154: 顶部「游戏目录 / 资产目录」也要记住，切模块不会丢 */
function bindGamePersist() {
  const g = document.getElementById('game');
  if (!g || g.__pvBound) return;
  g.__pvBound = 1;
  const key = 'ti-pv:global:game';
  if (!g.value) {
    const v = localStorage.getItem(key);
    if (v) g.value = v;
  }
  const save = () => { try { localStorage.setItem(key, g.value); } catch (e) {} };
  g.addEventListener('input', save);
  g.addEventListener('change', save);
}
function restoreGamePersist() {
  const g = document.getElementById('game');
  if (!g) return;
  if (!g.value) {
    const v = localStorage.getItem('ti-pv:global:game');
    if (v) g.value = v;
  }
}

/* ROUND 205: 资产查看的路径与列表在切模块后保留 */
const ASSET_CACHE = { dir: '', all: null, summary: null, html: '' };
window.__assetCache = ASSET_CACHE;

function saveAssetView() {
  const g = document.getElementById('game');
  const host = document.getElementById('assetList');
  if (g && (g.value || '').trim() && !/\.exe$/i.test(g.value.trim())) ASSET_CACHE.dir = g.value.trim();
  if (ASSET_CACHE.dir && /\.exe$/i.test(ASSET_CACHE.dir)) ASSET_CACHE.dir = '';
  if (window.__assetAll) ASSET_CACHE.all = window.__assetAll;
  if (window.__assetSummary) ASSET_CACHE.summary = window.__assetSummary;
  if (host && host.innerHTML.trim()) ASSET_CACHE.html = host.innerHTML;
}

/* ROUND 317: 引入动画期间不干重活（资产树 4 万行重建会把帧卡住，看起来就是「抽搐」） */
function deferHeavy(fn, ms) {
  const wait = (typeof ms === 'number' && ms >= 0) ? ms : 320;
  const run = function () { try { fn(); } catch (e) {} };
  requestAnimationFrame(function () { setTimeout(run, wait); });
}

function restoreAssetView() {
  const host = document.getElementById('assetList');
  if (!host) return false;
  const g = document.getElementById('game');
  if (ASSET_CACHE.dir && /\.exe$/i.test(ASSET_CACHE.dir)) ASSET_CACHE.dir = '';
  if (g && !(g.value || '').trim() && ASSET_CACHE.dir) g.value = ASSET_CACHE.dir;
  if (!host.innerHTML.trim() && ASSET_CACHE.html) host.innerHTML = ASSET_CACHE.html;
  if (ASSET_CACHE.all && !window.__assetAll) {
    window.__assetAll = ASSET_CACHE.all;
    window.__assetSummary = ASSET_CACHE.summary;
  }
  const cnt = document.getElementById('assetCount');
  if (cnt && ASSET_CACHE.summary) cnt.textContent = ASSET_CACHE.summary;
  return !!host.innerHTML.trim();
}

function applyDir(mod) {
  const bar = document.getElementById('dirbar');
  const need = !!(mod && mod.dir);
  if (bar) bar.hidden = !need;
  if (!need) {
    /* 不需要目录的模块：顺手清掉隐藏输入框，避免把上一个工具的路径带过来 */
    const gHide = document.getElementById('game');
    if (gHide) gHide.value = '';
    const pkHide = document.getElementById('pakbar');
    if (pkHide) pkHide.hidden = true;
    return;
  }
  /* ROUND 29: 不回填上次目录 —— 框里留空，用户直接用记录栏选用过的路径（m22365） */
  const gEl = $('#game');
  /* ROUND 343: 路径只在本次运行内按模块各自记住，不共享、不落盘；退出软件就归零 */
  if (!window.__tiDirMem) window.__tiDirMem = {};
  if (gEl) {
    /* ROUND 378: 彻底一次性——不再用 target.json 的 exe 自动回填（用户只要求历史留在下拉里）。
       本次运行内按模块记住的值也只在「切走再回来」时生效，重启必空。 */
    let _mem = window.__tiDirMem[mod.id] || '';
    if (/^(exe|dll|pak|usmap|locres|csv|uasset|umap)$/i.test(String((mod || {}).dir || ''))) {
      /* 文件型模块：若记忆里的值来自 target.json 的推断，视为没记忆 */
      const _t = (typeof state !== 'undefined' && state && state.target) || {};
      if (_mem && String(_t.exe || '').trim() === _mem && !window.__tiDirUserPicked) _mem = '';
    }
    gEl.value = _mem;
  }
  fillDirHist(mod.id);
  _seedHistOnce();
  if (mod.id === 'uasset') { deferHeavy(function () { restoreAssetView(); }, 60); }
  const gi = $('#game');
  if (gi) attachHist(gi, () => { const a = dirHistRead(curMod).slice(); const v = (gi.value || '').trim(); if (v && a.indexOf(v) < 0) a.unshift(v); return a; }, (v) => dirHistDel(curMod, v));
  if (gi && !gi.dataset.histBound) {
    gi.dataset.histBound = '1';
    const commit = () => {
      if (!curMod) return;
      window.__tiDirMem[curMod] = gi.value.trim();
      pushDirHist(curMod, gi.value);
      fillDirHist(curMod);
    };
    gi.addEventListener('change', commit);
    gi.addEventListener('blur', commit);
  }
  const savedPak = localStorage.getItem(dirStoreKey(mod.id, 'pak')) || '';
  const pkEl = $('#pak'); if (pkEl) pkEl.textContent = savedPak || '—';
  const exEl = $('#exe'); if (exEl) exEl.textContent = localStorage.getItem(dirStoreKey(mod.id, 'exe')) || '—';
  if (mod.id === 'utoc') {
    let _cg = localStorage.getItem('utoc:game') || '';
    if (!_cg) {
      const _se = localStorage.getItem('utoc:shipping') || '';
      if (_se) _cg = _utocRootOf(_utocDirOf(_se));
    }
    if (gEl && !gEl.value.trim() && _cg) {
      gEl.value = _cg;
      if (window.__tiDirMem) window.__tiDirMem['utoc'] = _cg;
      fillDirHist(mod.id);
    }
    if (exEl) exEl.textContent = localStorage.getItem('utoc:shipping') || '—';
    if (pkEl) pkEl.textContent = localStorage.getItem('utoc:paks') || '—';
  }
  fillDirParams(mod);
  if (mod.id === 'utoc') {
    const _gv = (($('#game') || {}).value || '').trim();
    const _hasPaks = !!localStorage.getItem('utoc:paks');
    const _savedGame = localStorage.getItem('utoc:game') || '';
    /* 没有 Paks 缓存，或换了游戏目录，都要重新识别 */
    if (_gv && (!_hasPaks || _gv !== _savedGame)) deferHeavy(function () { utocDetect(_gv); }, 120);
  }
  if (mod.id === 'uasset') {
    const ab = $('#assetbox');
    if (ab) ab.hidden = false;
    /* ROUND 109: 打开面板不再用上次记住的目录自动列一遍；框里没东西就只显示提示，
       要列清单请自己填路径或点「刷新列表」 */
    deferHeavy(function () { if (curMod === 'uasset') loadAssets((($('#game') || {}).value || '').trim()); }, 340);
    const _lp = document.getElementById('locresPath');
    deferHeavy(function () { if (curMod === 'uasset') loadLocres(_lp ? _lp.value.trim() : ''); }, 380);
  }
}

/* ---------- 资产查看：列出“资产路径”内的 UE 资产 ---------- */
async function loadAssets(dir) {
  const box = $('#assetbox');
  const list = $('#assetList');
  const cnt = $('#assetCount');
  if (!box || !list) return;
  box.hidden = false;
  if (!dir) {
    if (cnt) cnt.textContent = '—';
    list.innerHTML = '<div class="asset-empty">在上方填写或选择「资产路径」（解包后的 Content 目录）。</div>';
    return;
  }
  list.innerHTML = '<div class="asset-empty">正在读取…</div>';
  /* ROUND 109: limit 0 = 全量，前端自己搭树（FModel 那种按文件夹展开） */
  const r = await api('/api/listassets', { dir: dir, limit: 0 }).catch(() => null);
  if (!r || !r.ok) {
    if (cnt) cnt.textContent = '—';
    list.innerHTML = '<div class="asset-empty">' + esc(locErr((r && r.error) || '读取失败')) + '</div>';
    return;
  }
  const c = r.counts || {};
  if (cnt) cnt.textContent = (c.total || 0) + ' 项（uasset ' + (c.uasset || 0) + ' · umap ' + (c.umap || 0) + ' · uexp ' + (c.uexp || 0) + '）';
  const items = r.items || [];
  if (!items.length) {
    const pk = r.paks || 0;
    const msg = pk
      ? ('这个目录里是 ' + pk + ' 个 .pak / .utoc / .ucas 容器，不是解包后的资产；'
         + '请先到「PAK」模块解包，或把资产路径指向解包后的 Exports\\...\\Content。')
      : '该路径下没有 .uasset / .umap / .uexp。';
    list.innerHTML = '<div class="asset-empty">' + esc(msg) + '</div>';
    return;
  }
  window.__assetAll = items;
  window.__assetSummary = cnt ? cnt.textContent : '';
  const kw0 = (($('#assetSearch') || {}).value || '').trim();
  paintAssetTree(kw0);
}

/* ROUND 119: 资产搜索 —— 按路径/文件名过滤后重新搭树 */
function paintAssetTree(kw) {
  setTimeout(function () { bindScrollHint(document.getElementById('assetList')); paintScrollHint(document.getElementById('assetList')); }, 0);
  const list = $('#assetList');
  const cnt = $('#assetCount');
  const all = window.__assetAll || [];
  if (!list) return;
  const q = (kw || '').toLowerCase();
  if (!q) {
    if (cnt && window.__assetSummary) cnt.textContent = window.__assetSummary;
    buildAssetTree(list, all, false);
    return;
  }
  const hit = all.filter((rel) => rel.toLowerCase().indexOf(q) >= 0);
  if (cnt) cnt.textContent = '匹配 ' + hit.length + ' / 共 ' + all.length + ' 项';
  if (!hit.length) {
    list.innerHTML = '<div class="asset-empty">没有匹配「' + esc(kw) + '」的资产。</div>';
    return;
  }
  buildAssetTree(list, hit, true);
}


/* ROUND 119: 资产搜索框 */
document.addEventListener('input', (ev) => {
  if (ev.target && ev.target.id === 'assetSearch') {
    clearTimeout(window.__assetT);
    window.__assetT = setTimeout(() => paintAssetTree(ev.target.value), 140);
  }
  if (ev.target && ev.target.id === 'locresSearch') {
    clearTimeout(window.__locresT);
    window.__locresT = setTimeout(() => paintLocresRows(), 140);
  }
});

/* ROUND 111 / 777: 双击资产用 UAssetGUI 打开（路径 = 资产目录 + 相对路径）
   ROUND 777: 先洗掉目录框里可能带的引号/空白，再把 file + dir 交给后端解析成真实存在的绝对路径
   （.uexp 会换成同名 .uasset/.umap），不再把拼出来但不存在路径直接传给 UAssetGUI。 */
async function openAssetWithGUI(rel) {
  let dir = (($('#game') || {}).value || '').trim() || (localStorage.getItem(dirStoreKey(curMod)) || '').trim();
  dir = dir.replace(/^[\s"']+|[\s"']+$/g, '');
  if (!dir) { setStatus('先在上面填「资产路径」', 'bad'); return; }
  const full = dir.replace(/[\\/]+$/, '') + '\\' + rel.replace(/\//g, '\\');
  const r = await api('/api/openasset', { file: full, dir: dir }).catch(() => null);
  if (r && r.ok) setStatus('已用 UAssetGUI 打开 ' + String(r.file || rel).split(/[\\/]/).pop(), 'ok');
  else setStatus('打开失败：' + locErr((r && r.error) || '未知错误'), 'bad');
}

/* ---------- 资产树：目录可折叠，文件显示类型徽标（像 FModel 那样能看清在哪一层） ---------- */
function buildAssetTree(list, items, autoOpen) {
  const root = { name: '', dirs: Object.create(null), files: [], count: 0 };
  items.forEach((rel) => {
    const parts = rel.split('/');
    let node = root;
    node.count++;
    for (let i = 0; i < parts.length - 1; i++) {
      const k = parts[i];
      if (!node.dirs[k]) node.dirs[k] = { name: k, dirs: Object.create(null), files: [], count: 0 };
      node = node.dirs[k];
      node.count++;
    }
    node.files.push(rel);
  });
  list.innerHTML = '';
  const wrap = document.createElement('div');
  wrap.className = 'asset-tree';
  list.appendChild(wrap);

  const CHUNK = 300;
  const row = (depth) => {
    const el = document.createElement('div');
    el.className = 'asset-node';
    el.style.paddingLeft = (8 + depth * 14) + 'px';
    return el;
  };

  function renderInto(container, node, depth) {
    const dirNames = Object.keys(node.dirs).sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
    dirNames.forEach((name) => {
      const child = node.dirs[name];
      const el = row(depth);
      el.innerHTML = '<span class="tw">▸</span><span class="ic">📁</span><span class="nm">' + esc(name) + '</span><span class="ct">' + child.count + '</span>';
      el.classList.add('dir');
      container.appendChild(el);
      const kids = document.createElement('div');
      kids.className = 'asset-kids';
      kids.hidden = true;
      container.appendChild(kids);
      let filled = false;
      el.addEventListener('click', () => {
        if (!filled) { renderInto(kids, child, depth + 1); filled = true; }
        const open = kids.hidden;
        kids.hidden = !open;
        el.querySelector('.tw').textContent = open ? '▾' : '▸';
        el.classList.toggle('open', open);
      });
      /* ROUND 120: 搜索时把命中的层级全部展开，否则结果藏在折叠目录里看不见 */
      if (autoOpen) {
        renderInto(kids, child, depth + 1);
        filled = true;
        kids.hidden = false;
        el.querySelector('.tw').textContent = '▾';
        el.classList.add('open');
      }
    });

    const files = node.files.slice().sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
    let shown = 0;
    const more = document.createElement('div');
    more.className = 'asset-more';
    more.style.paddingLeft = (8 + depth * 14) + 'px';
    more.hidden = true;
    function paintFiles() {
      const end = Math.min(files.length, shown + CHUNK);
      for (let i = shown; i < end; i++) {
        const f = files[i];
        const base = f.split('/').pop();
        const dot = base.lastIndexOf('.');
        const ext = dot >= 0 ? base.slice(dot + 1).toLowerCase() : '';
        const el = row(depth);
        el.className = 'asset-node file';
        el.dataset.rel = f;
        el.title = f + (ext === 'uasset' || ext === 'umap' ? '（双击用 UAssetGUI 打开）' : '');
        el.innerHTML = '<span class="ext">' + esc(ext) + '</span><span class="nm">' + esc(base) + '</span>';
        if (ext === 'uasset' || ext === 'umap') {
          el.classList.add('openable');
          el.addEventListener('dblclick', () => openAssetWithGUI(f));
        }
        container.insertBefore(el, more);
      }
      shown = end;
      const left = files.length - shown;
      more.hidden = left <= 0;
      if (left > 0) more.textContent = '还有 ' + left + ' 项，点击继续显示';
    }
    files.forEach(() => {});
    container.appendChild(more);
    more.addEventListener('click', paintFiles);
    paintFiles();
  }

  renderInto(wrap, root, 0);
  /* ROUND 115: 一个都不自动展开，想看哪层自己点 */

}

/* 把该工具记住的目录填进任务参数里的 dir / pak 输入框 */
/* ROUND 333: DUMP 输出目录的「固定」开关 */
const DUMP_PIN_KEY = 'ti-dumpout-pin';
function dumpOutPinned() { try { return localStorage.getItem(DUMP_PIN_KEY) === '1'; } catch (e) { return false; } }
function paintOutPin() {
  const b = $('#outbarPin'); if (!b) return;
  const on = dumpOutPinned();
  b.textContent = on ? '已固定' : '固定';
  b.classList.toggle('primary', on);
  b.title = on ? '已固定：切换模块也不会变，点一下取消' : '固定这个输出目录：切换模块也不会变';
}
function bindOutPin() {
  const b = $('#outbarPin'); if (!b || b.dataset.pinbound) return;
  b.dataset.pinbound = '1';
  b.addEventListener('click', () => {
    const on = !dumpOutPinned();
    try { localStorage.setItem(DUMP_PIN_KEY, on ? '1' : '0'); } catch (e) {}
    if (on) {
      const v = ($('#textOut') && $('#textOut').value || '').trim();
      if (v) api('/api/settings', { dump_outdir: v }).catch(() => {});
      if (window.__tiCfg) window.__tiCfg.dump_outdir = v;
    }
    paintOutPin();
    setStatus(on ? '已固定输出目录' : '已取消固定', on ? 'ok' : '');
  });
}

function fillDirParams(mod) {
  const d = localStorage.getItem(dirStoreKey(mod.id)) || '';
  const pk = localStorage.getItem(dirStoreKey(mod.id, 'pak')) || '';
  const pd = $('#p_dir'); if (pd) pd.value = d;      /* 切模块无条件覆盖（m17888） */
  const pp = $('#p_pak'); if (pp && pk) pp.value = pk;
  /* ROUND 146: 文本模块顶部的「输出目录」——自定义输出路径的总入口 */
  const ob = $('#outbar'); const to = $('#textOut');
  const showOut = (mod.id === 'text' || mod.id === 'pak' || mod.id === 'fmodel' || mod.id === 'dump');
  if (ob) ob.hidden = !showOut;
  /* ROUND 333: 只有 DUMP 的输出目录可「固定」；其它模块不固定（回到全局默认） */
  const _pinBtn = $('#outbarPin');
  if (_pinBtn) _pinBtn.hidden = true;
  try {
    const _lb = document.querySelector('#outbar .field label');
    const _en = !!(window.I18N && I18N.lang && I18N.lang() === 'en');
    if (_lb) _lb.textContent = (mod.id === 'dump') ? (_en ? 'Mapping folder' : '映射路径') : (_en ? 'Output path' : '输出路径');
    const _defOut = (window.__tiCfg && window.__tiCfg.outdir) || _savedCfg.outdir || '';
    if (to) to.placeholder = (mod.id === 'dump')
      ? (window.__tiCfg && window.__tiCfg.mapping_dir) || _savedCfg.mapping_dir || (_en ? 'Follow “Settings → Mappings folder”' : '跟随「设置 → Mappings 文件夹」')
      : (_en ? 'Empty = the default output folder in Settings' : '留空 = 设置中的默认输出目录');
  } catch (e) {}
  if (to) {
    if (mod.id === 'dump') {
      to.value = (window.__tiCfg && window.__tiCfg.mapping_dir) || _savedCfg.mapping_dir || _savedCfg.dump_outdir || '';
    } else if (showOut) {
      /* ROUND 336 (m44993): 其它模块不展示设置里的路径，每次都是空；留空 = 走设置默认 */
      to.value = '';
    }
    try { to.dispatchEvent(new Event('input', { bubbles: true })); } catch (e) {}
  }
  paintOutPin();
  /* ROUND 150: 输出目录不再自动回填上次的值，历史只放在「记录栏」里 */
  bindTextOut();
  try { enhanceClear(document); } catch (e) {}
}

let _textOutBound = false;
function bindTextOut() {
  if (_textOutBound) return;
  const to = $('#textOut'); const pick = $('#textOutPick');
  if (!to || !pick) return;
  _textOutBound = true;
  /* ROUND 150: 输出目录也要有「记录栏」——与工具路径同样走 toolhist:，可下拉选历史、可被「清理缓存设置」清掉 */
  const OUTKEY = 'textout';
  const fillOutHist = () => {
    const dl = document.getElementById('outdirhist');
    if (!dl) return;
    dl.innerHTML = '';
    toolHistRead(OUTKEY).forEach((v) => { const o = document.createElement('option'); o.value = v; dl.appendChild(o); });
  };
  const remember = (v) => {
    const val = (v || '').trim();
    if (!val) return;
    pushToolHist(OUTKEY, val);
    fillOutHist();
  };
  const _legacy = '';
  try {
    const _old = (localStorage.getItem('ti-textout') || '').trim();
    if (_old) { pushToolHist(OUTKEY, _old); localStorage.removeItem('ti-textout'); }
  } catch (e) {}
  fillOutHist();
  attachHist(to, () => {
    const a = toolHistRead(OUTKEY).slice();
    const v = (to.value || '').trim();
    if (v && a.indexOf(v) < 0) a.unshift(v);
    return a;
  }, (v) => { toolHistDel(OUTKEY, v); fillOutHist(); });
  to.addEventListener('change', () => { remember(to.value); });
  pick.onclick = async () => {
    const r = await api('/api/pick', {});
    if (r && r.ok && r.path) {
      to.value = r.path;
      remember(r.path);
    }
  };
  window.__rememberOut = remember;
}

function saveDir(modId, field, val) {
  if (!modId) return;
  try { localStorage.setItem(dirStoreKey(modId, field), val || ''); } catch (e) {}
}



/* ---------- 参数历史（每个工具/任务/参数各自独立） ---------- */
function histKey(modId, taskId, pid) {
  return 'hist:' + modId + ':' + taskId + ':' + pid;
}

function histRead(modId, taskId, pid) {
  try {
    const raw = localStorage.getItem(histKey(modId, taskId, pid));
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch (e) { return []; }
}

function histPush(modId, taskId, pid, val) {
  const v = String(val || '').trim();
  if (!v) return;
  const arr = histRead(modId, taskId, pid).filter((x) => x !== v);
  arr.unshift(v);
  try { localStorage.setItem(histKey(modId, taskId, pid), JSON.stringify(arr.slice(0, 12))); } catch (e) {}
}

function attachHistory(modId, taskId, pid, input, { includeCurrent = true } = {}) {
  if (!input) return;
  const dlId = 'dl_' + pid;
  let dl = document.getElementById(dlId);
  if (!dl) {
    dl = document.createElement('datalist');
    dl.id = dlId;
    document.body.appendChild(dl);
  }
  const fill = () => {
    dl.innerHTML = histRead(modId, taskId, pid)
      .map((v) => '<option value="' + v.replace(/"/g, '&quot;') + '"></option>')
      .join('');
  };
  fill();
  // ROUND 27: 任务参数也只用自绘下拉（.hist-pop），并关掉浏览器自动填充——
  // 否则 Chromium 会把别处输入过的值（比如 AES key）当成"记住的输入"再弹一层白框。
  input.removeAttribute('list');
  input.setAttribute('autocomplete', 'off');
  input.setAttribute('autocorrect', 'off');
  input.setAttribute('spellcheck', 'false');
  attachHist(input, () => {
    const list = histRead(modId, taskId, pid).slice();
    const v = (input.value || '').trim();
    if (includeCurrent && v && list.indexOf(v) < 0) list.unshift(v);
    return list;
  }, (v) => _histDrop(histKey(modId, taskId, pid), v));
  input.addEventListener('change', () => { histPush(modId, taskId, pid, input.value); fill(); });
}

function renderCacheInfo() {
  const el = document.getElementById('s_cacheinfo');
  if (!el) return;
  let n = 0;
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.indexOf('hist:') === 0) n++;
    }
  } catch (e) {}
  el.textContent = n ? ('已记录 ' + n + ' 条参数历史') : '暂无参数历史';
}

/* ROUND 135: 拆成「清理缓存文件」和「清理缓存设置」两件事 */
function cacheSay(msg, bad) {
  const st = $R('#status');
  if (st) { st.textContent = msg; st.className = 'status ' + (bad ? 'bad' : 'ok'); }
  const ci = document.getElementById('s_cacheinfo');
  if (ci) ci.textContent = msg;
  try { renderCacheInfo(); } catch (e) {}
}

async function clearCacheFiles() {
  let removed = 0;
  let bad = '';
  let dir = '';
  try {
    const r = await api('/api/clearcache', { what: 'files' });
    removed = (r && r.removed) || 0;
    dir = (r && r.cachedir) || '';
  } catch (e) {
    bad = e && e.message ? e.message : '请求失败';
  }
  cacheSay(bad
    ? ('缓存文件清理失败：' + bad)
    : ('已清理缓存文件 ' + removed + ' 个' + (dir ? '（' + dir + '）' : '')), !!bad);
}

async function clearCacheSettings() {
  let paths = 0;
  let switches = 0;
  try {
    const ks = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k) continue;
      if (k.indexOf('dirhist:') === 0 || k.indexOf('toolhist:') === 0 ||
          k.indexOf('hist:') === 0 || k.indexOf('dir:') === 0 || k.indexOf('ti-chk:') === 0) ks.push(k);
    }
    ks.forEach((k) => {
      if (k.indexOf('ti-chk:') === 0) switches++; else paths++;
      localStorage.removeItem(k);
    });
  } catch (e) {}
  try {
    const g = document.getElementById('game');
    if (g) g.value = '';
    document.querySelectorAll('input[data-pick]').forEach((i) => { i.value = ''; });
  } catch (e) {}
  try { renderPanel(); } catch (e) {}
  cacheSay('已清理缓存设置 · 路径记录 ' + paths + ' 条 · 开关状态 ' + switches + ' 项', false);
}

/* ---------- 资产查看：查看 .locres 内容（key / source / target） ---------- */
async function loadLocres(path) {
  const box = $('#locresbox');
  const list = $('#locresList');
  const cnt = $('#locresCount');
  if (!box || !list) return;
  box.hidden = false;
  const p0 = (path || '').trim();
  if (!p0) {
    if (cnt) cnt.textContent = '—';
    list.innerHTML = '<div class="asset-empty">选择一个 .locres 文件，选中或拖进来就会自动解析。</div>';
    return;
  }
  list.innerHTML = '<div class="asset-empty">正在解析…</div>';
  const r = await api('/api/locres', { path: p0, limit: 0 }).catch(() => null);  /* ROUND 118: 全量 */
  if (!r || !r.ok) {
    if (cnt) cnt.textContent = '—';
    list.innerHTML = '<div class="asset-empty">' + esc(locErr((r && r.error) || '解析失败')) + '</div>';
    return;
  }
  const shown = (r.entries || []).length;
  if (cnt) {
    cnt.textContent = r.truncated
      ? ('共 ' + r.count + ' 条 · 显示前 ' + shown + ' 条')
      : ('共 ' + r.count + ' 条');
    cnt.title = '文件：' + p0;
  }
  window.__locresAll = r.entries || [];
  window.__locresPath = p0;
  window.__locresTotal = r.count || window.__locresAll.length;
  paintLocresRows(true);
}

/* ROUND 119: locres 搜索 + 渲染（序号沿用原始行号，改动标记保留） */
function paintLocresRows(resetEdits) {
  setTimeout(function () { bindScrollHint(document.getElementById('locresList')); paintScrollHint(document.getElementById('locresList')); }, 0);
  const list = $('#locresList');
  const cnt = $('#locresCount');
  if (!list) return;
  const all = window.__locresAll || [];
  const path = window.__locresPath || '';
  const total = window.__locresTotal || all.length;
  const kw = (($('#locresSearch') || {}).value || '').trim().toLowerCase();
  const idx = all.map((e, i) => ({ e, n: i + 1 }));
  const hit = kw ? idx.filter(({ e }) => (
    String(e.key || '').toLowerCase().indexOf(kw) >= 0 ||
    String(e.source || '').toLowerCase().indexOf(kw) >= 0 ||
    String(e.target || '').toLowerCase().indexOf(kw) >= 0
  )) : idx;
  if (cnt) {
    cnt.textContent = kw ? ('匹配 ' + hit.length + ' / 共 ' + total + ' 条') : ('共 ' + total + ' 条');
    cnt.title = '文件：' + path;
  }
  if (!hit.length) {
    list.innerHTML = '<div class="asset-empty">' + (kw ? ('没有匹配「' + esc(kw) + '」的条目。') : '该文件没有条目。') + '</div>';
    return;
  }
  const head =
    '<div class="locres-row locres-head">' +
    '<span class="li">#</span>' +
    '<span class="lk">KEY</span>' +
    '<span class="ls">源文</span>' +
    '<span class="lt">译文</span>' +
    '</div>';
  const body = hit.map(({ e, n }) => {
    const edited = LOC_EDITS.has(e.key);   /* e.key 保持原样，仅显示大写 */
    const tgt = edited ? LOC_EDITS.get(e.key) : (e.target || '');
    return '<div class="locres-row' + (edited ? ' edited' : '') + '" data-key="' + esc(e.key) + '">' +
      '<span class="li">' + n + '</span>' +
      '<span class="lk" title="' + esc(e.key) + '">' + esc(String(e.key || '').toUpperCase()) + '</span>' +
      '<span class="ls" title="' + esc(e.source || '') + '">' + esc(e.source || '') + '</span>' +
      '<span class="lt" title="双击修改">' + esc(tgt) + '</span>' +
      '</div>';
  }).join('');
  list.innerHTML = head + body;
  bindLocresEdit(path, all, !resetEdits);
}

/* ROUND 113: locres 译文双击即改；改动只存在内存，点「保存修改」写成 CSV */
const LOC_EDITS = new Map();
function bindLocresEdit(filePath, entries, keepEdits) {
  const list = $('#locresList');
  const save = $('#locresSave');
  if (!list) return;
  if (!keepEdits) LOC_EDITS.clear();
  const markSave = () => {
    if (save) {
      save.disabled = LOC_EDITS.size === 0;
      save.textContent = LOC_EDITS.size ? ('写回文件（' + LOC_EDITS.size + '）') : '写回文件';
    }
  };
  markSave();
  list.querySelectorAll('.locres-row').forEach((row) => {
    const cell = row.querySelector('.lt');
    if (!cell || !row.dataset.key) return;
    cell.addEventListener('dblclick', () => {
      if (cell.querySelector('input')) return;
      const key = row.dataset.key;
      const old = cell.textContent;
      const inp = document.createElement('input');
      inp.className = 'locres-edit';
      inp.value = old;
      cell.textContent = '';
      cell.appendChild(inp);
      inp.focus();
      inp.select();
      const commit = (keep) => {
        const v = keep ? inp.value : old;
        cell.textContent = v;
        if (keep && v !== old) {
          LOC_EDITS.set(key, v);
          row.classList.add('edited');
        }
        markSave();
      };
      inp.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') { ev.preventDefault(); commit(true); }
        else if (ev.key === 'Escape') { ev.preventDefault(); commit(false); }
      });
      inp.addEventListener('blur', () => { if (cell.querySelector('input')) commit(true); });
    });
  });
  if (save && !save.dataset.bound) {
    save.dataset.bound = '1';
    save.addEventListener('click', async () => {
      const path = ($('#locresPath') || {}).value || '';
      if (!path) return;
      /* ROUND 117: 直接把改过的译文写回原 .locres（先备份 .bak） */
      const edits = Array.from(LOC_EDITS.entries());
      save.disabled = true;
      const r = await api('/api/locres_save', { path, edits, out: (document.getElementById('locresOut') || {}).value || '' }).catch(() => null);
      if (r && r.ok) {
        setStatus((r.savedAs ? '已另存到 ' : '已写回 ') + r.path + '（改动 ' + r.count + ' 条，备份 ' + (r.backup || '') + '）', 'ok');
        LOC_EDITS.clear();
        save.disabled = true;
        save.textContent = '写回文件';
        /* locres 只有一份字符串：写回后再读一次，界面跟文件保持一致 */
        await loadLocres(path);
        return;
      } else setStatus(locErr((r && r.error) || '写回失败'), 'bad');
      markSave();
    });
  }
}


/* ROUND 30: 版本显示统一带后缀（catalog.app.verSuffix），但比较/更新检查只用数字部分 */
/* ROUND 42: 版本页/更新流程的动态文案要走这里，才能跟着界面语言变 */
function TT(zh, en) {
  const isEn = (window.I18N && I18N.lang && I18N.lang() === 'en')
    || (localStorage.getItem('ti-lang') === 'en');
  return isEn ? en : zh;
}

/* ROUND 41: 服务器返回的错误前缀是中文，英文模式下就地替换 */
function locErr(msg) {
  let s = String(msg || '');
  const en = (window.I18N && I18N.lang && I18N.lang() === 'en')
    || (localStorage.getItem('ti-lang') === 'en');  /* ROUND 41b: 资产列表可能早于 i18n 应用 */
  if (!en) return s;
  s = s.replace(/^\u76ee\u5f55\u4e0d\u5b58\u5728[\uff1a:]\s*/, 'Folder not found: ');
  s = s.replace(/^\u76ee\u5f55\u4e0d\u5b58\u5728$/, 'Folder not found');
  /* ROUND 43: 更新链路里由 Python 拼好的报错，也要翻 */
  const pairs = [
    [/^\u8bf7\u6c42 GitHub \u5931\u8d25[\uff1a:]\s*/, 'GitHub request failed: '],
    [/^\u4e0b\u8f7d\u5931\u8d25[\uff08(]\u7f51\u7edc\u6216\u4ee3\u7406[\uff09)]\s*[\uff1a:]\s*/, 'Download failed (network or proxy): '],
    [/^\u5df2\u662f\u6700\u65b0\u7248\u672c[\uff08(]([^\uff09)]*)[\uff09)]?$/, 'Already up to date ($1)'],
    [/^\u8be5 Release \u6ca1\u6709 \.exe \u6216 \.zip \u9644\u4ef6$/, 'This release has no .exe or .zip asset'],
    [/^\u9644\u4ef6\u6ca1\u6709\u4e0b\u8f7d\u5730\u5740$/, 'The asset has no download URL'],
    [/^\u89e3\u5305\u5931\u8d25[\uff1a:]\s*/, 'Unpack failed: '],
    [/^\u4e0b\u8f7d\u5230\u7684\u6587\u4ef6\u4e0d\u50cf\u4e3b\u7a0b\u5e8f[\uff08(]/, 'The downloaded file does not look like the app ('],
    [/^\u66ff\u6362\u4e3b\u7a0b\u5e8f\u5931\u8d25[\uff1a:]\s*/, 'Replacing the app failed: '],
    [/^\u542f\u52a8\u65b0\u7248\u672c\u5931\u8d25[\uff1a:]\s*/, 'Starting the new build failed: '],
    [/^\u4ed3\u5e93\u5730\u5740\u65e0\u6cd5\u8bc6\u522b$/, 'Cannot recognize the repository URL'],
    [/^\u5199\u5165\u5931\u8d25$/, 'Write failed'],
  ];
  for (const [re, rep] of pairs) {
    if (re.test(s)) { return s.replace(re, rep); }
  }
  return s;
}

function verLabel() {
  const app = (CATALOG && CATALOG.app) || {};
  const v = app.version || '1.0.0';
  const suf = app.verSuffix ? String(app.verSuffix) : '';   /* ROUND 373: V1.3.1fix 不加空格 */
  return 'V' + v + suf;
}

/* ROUND 41: 大字里的后缀（fix）用更小的字号，主版本号保持原大小 */
function verLabelHTML() {
  const app = (CATALOG && CATALOG.app) || {};
  const v = app.version || '1.0.0';
  const suf = app.verSuffix ? String(app.verSuffix) : '';
  return 'V' + v + (suf ? '<span class="vsuf">' + suf.replace(/[<>&]/g, '') + '</span>' : '');
}

function verNum(v) {
  const m = String(v || '').match(/\d+(?:\.\d+)*/);
  return (m ? m[0] : '').split('.').map((n) => parseInt(n, 10) || 0);
}

function verGt(a, b) {
  const A = verNum(a);
  const B = verNum(b);
  const n = Math.max(A.length, B.length);
  for (let i = 0; i < n; i++) {
    const x = A[i] || 0;
    const y = B[i] || 0;
    if (x !== y) return x > y;
  }
  return false;
}

/* ROUND 20: SELF UPDATE —— 徽标即更新按钮 */
function markUpdate(tag) {
  const btn = $('#newVer');
  if (!btn) return;
  const cur = (CATALOG.app && CATALOG.app.version) || '1.0.0';
  // ROUND 36: 允许 V1.1.4fix / 1.1.4-beta2 这类带后缀的 tag；以前只认纯数字，
  // 于是带 fix 的 Release 被当成非法 tag，直接显示「已是最新」。
  const ok = /^\s*v?\d+(?:\.\d+){0,3}(?:[\s._-]*[a-z][a-z0-9]*)*\s*$/i.test(String(tag || ''));
  const yes = ok && verGt(tag, cur);
  btn.hidden = !yes;
  window.__updTag = yes ? tag : '';
  if (yes) {
    /* ROUND 45: 徽标只是提示，真正的「更新」在 设置 -> 版本 里 */
    btn.textContent = TT('新版本可用', 'New version');
    btn.dataset.tag = tag;
    btn.title = TT('有新版本 ' + tag + '，去「设置 → 版本」点更新', 'A newer build ' + tag + ' is available — open Settings → Version');
    localStorage.setItem('ti-upd-tag', tag);
  } else {
    btn.textContent = TT('新版本可用', 'New version');
    delete btn.dataset.tag;
    btn.removeAttribute('title');
    localStorage.removeItem('ti-upd-tag');
  }
}

/* ROUND 45: 版本面板主按钮在「检查更新 / 更新」之间切换 */
function setCheckBtn(hasNew, tag) {
  const chk = $('#s_ghcheck');
  if (!chk) return;
  if (hasNew) {
    chk.dataset.mode = 'update';
    chk.dataset.tag = tag || '';
    chk.textContent = TT('更新', 'Update');
    chk.title = TT('下载并安装 ' + (tag || ''), 'Download and install ' + (tag || ''));
  } else {
    chk.dataset.mode = 'check';
    delete chk.dataset.tag;
    chk.textContent = TT('检查更新', 'Check for updates');
    chk.removeAttribute('title');
  }
}

function updateError(r) {
  const en = {
    repo: 'Check and save the GitHub repository in Settings first.',
    github: 'Cannot reach GitHub. Check your network and proxy.',
    release: 'No valid release was found.',
    asset: 'This release has no Windows installer.',
    download: 'Download interrupted. Check the network and available disk space.',
    checksum: 'SHA-256 verification failed. Download the installer again.',
    invalid: 'The downloaded file is not a valid Windows installer.',
    version: 'The installer version could not be verified.',
    changed: 'The release changed. Check for updates again.',
    pending: 'The staged installer changed or is missing. Download it again.',
    storage: 'Cannot verify or save the installer. Check folder permissions.',
    launch: 'The installer could not start. Check folder permissions.',
    busy: 'Another update is already running.',
    current: 'You already have the latest version.'
  };
  return TT((r && r.error) || '无法连接工具箱，请重试',
            (r && en[r.code]) || 'Could not reach TI UETOOLS. Please retry.');
}

function showUpdModal(title, message, action, confirm, dismiss) {
  const mask = $('#updModal'), now = $('#updNow'), later = $('#updLater');
  $('#updTitle').textContent = title;
  $('#updText').textContent = message;
  now.textContent = action;
  now.disabled = !confirm;
  later.textContent = TT('稍后', 'Later');
  later.disabled = !confirm;
  later.onclick = () => {
    mask.hidden = true;
    if (dismiss) dismiss();
  };
  now.onclick = confirm;
  mask.hidden = false;
  if (confirm) now.focus();
}

let tiDownloading = false;
async function runUpdate() {
  if (tiDownloading) return;
  const btn = $('#s_ghcheck') || $('#newVer');
  const st = $('#ghStatus');
  const status = msg => { if (st) st.textContent = msg; };
  const tag = window.__updTag || (btn && btn.dataset.tag) || '';
  const repo = ($('#s_ghrepo') && $('#s_ghrepo').value.trim()) || '';
  const mb = n => (n / 1048576).toFixed(1) + ' MB';
  const busy = flag => {
    tiDownloading = flag;
    if (btn) btn.disabled = flag;
    if (!flag) setCheckBtn(!!window.__updTag, window.__updTag);
  };
  function failed(r) {
    busy(false);
    const msg = updateError(r);
    status(msg);
    if (r && (r.code === 'current' || r.code === 'changed')) {
      markUpdate('');
      setCheckBtn(false);
      $('#updModal').hidden = true;
      return;
    }
    showUpdModal(TT('更新失败', 'Update failed'), msg, TT('重试', 'Retry'),
                 r && r.code === 'launch' ? apply : download);
  }
  async function apply() {
    if (tiDownloading) return;
    busy(true);
    const wait = TT('正在重启…', 'Restarting…');
    status(wait);
    showUpdModal(wait, TT('正在验证并启动安装包', 'Verifying and launching the installer'), wait, null);
    const r = await api('/api/apply-update', {}).catch(() => null);
    if (!r || !r.ok) failed(r);
  }
  async function download() {
    if (tiDownloading) return;
    busy(true);
    const wait = TT('正在下载…', 'Downloading…');
    showUpdModal(TT('正在更新', 'Updating') + ' ' + tag, TT('正在连接 GitHub…', 'Connecting to GitHub…'), wait, null);
    const text = $('#updText');
    const meter = document.createElement('progress');
    meter.style.cssText = 'display:block;width:100%;height:8px;margin-top:14px;accent-color:currentColor';
    meter.setAttribute('aria-label', TT('下载进度', 'Download progress'));
    text.appendChild(meter);
    let active = true, timer;
    async function poll() {
      const p = await api('/api/update-progress', {}).catch(() => null);
      if (!active) return;
      if (p && p.ok) {
        let msg;
        if (p.stage === 'verifying') msg = TT('正在校验安装包…', 'Verifying installer…');
        if (p.stage === 'retrying') msg = TT('连接中断，正在重试…', 'Reconnecting…');
        if (p.stage === 'downloading') {
          msg = wait + ' ' + mb(p.got);
          if (p.total) msg += ' / ' + mb(p.total) + ' (' + Math.floor(p.got * 100 / p.total) + '%)';
        }
        if (msg) {
          status(msg);
          text.textContent = msg;
          if (p.total) { meter.max = p.total; meter.value = p.got; }
          else meter.removeAttribute('value');
          text.appendChild(meter);
        }
      }
      timer = setTimeout(poll, 500);
    }
    timer = setTimeout(poll, 250);
    let r;
    try { r = await api('/api/update', { repo, tag }); }
    catch (_) { r = null; }
    finally { active = false; clearTimeout(timer); }
    if (!r || !r.ok) return failed(r);
    busy(false);
    const ready = TT('新版本已就绪，下次打开软件时自动安装', 'Ready to install the next time you open the app.');
    status(ready);
    showUpdModal(TT('新版本已下载', 'Update downloaded') + ' ' + r.tag,
      mb(r.size) + ' · ' + TT('重启后将原位安装。选择“稍后”将在下次打开时安装。', 'Restart to install in the current folder, or choose Later to install on the next launch.'),
      TT('立即重启', 'Restart now'), apply, () => status(ready));
  }
  showUpdModal(TT('发现新版本', 'New version available') + ' ' + tag,
    TT('下载并安装到当前目录，保留设置、文件索引和产出文件。', 'Install in the current folder and keep your settings, indexes and output files.'),
    TT('立即更新', 'Update now'), download);
}

async function autoCheckUpdate() {
  /* ROUND 45: 每次打开软件都检查一遍 */
  if (window.__autoCheckedOnce) return;
  window.__autoCheckedOnce = true;
  const cached = localStorage.getItem('ti-upd-tag');
  if (cached) markUpdate(cached);
  const st = await api('/api/settings').catch(() => null);
  const repo = (st && st.settings && st.settings.github_repo) || '';
  if (!repo) return;
  const r = await api('/api/ghcheck', { repo }).catch(() => null);
  if (!r || !r.ok) { setCheckBtn(!!window.__updTag, window.__updTag); return; }
  localStorage.setItem('ti-upd-check', String(Date.now()));
  markUpdate(r.tag || '');
  const _cur = (CATALOG.app && CATALOG.app.version) || '1.0.0';
  const _hasNew = /^\s*v?\d+(?:\.\d+){0,3}(?:[\s._-]*[a-z][a-z0-9]*)*\s*$/i.test(r.tag || '') && verGt(r.tag, _cur);
  setCheckBtn(_hasNew, r.tag);
}

function bindVersionExtra() {
  const nv = $('#newVer');
  if (nv) nv.onclick = () => {
    /* ROUND 45: 徽标只负责把人带到 设置 -> 版本 */
    openMenu('version');
    setTimeout(() => setCheckBtn(!!window.__updTag, window.__updTag), 120);
  };
  setTimeout(autoCheckUpdate, 3500);
  const save = $('#s_ghsave');
  if (save) save.onclick = async () => {
    const v = ($('#s_ghrepo') && $('#s_ghrepo').value.trim()) || '';
    const tk = ($('#s_ghtoken') && $('#s_ghtoken').value.trim()) || '';
    const r = await api('/api/settings', { github_repo: v, github_token: tk }).catch(() => null);
    const st = $('#ghStatus');
    if (st) st.textContent = (r && r.ok)
      ? TT('仓库已保存：' + (v || '（已清空）') + (tk ? '（含 token）' : ''), 'Repository saved: ' + (v || '(cleared)') + (tk ? ' (with token)' : ''))
      : TT('保存失败', 'Save failed');
  };
  const chk = $('#s_ghcheck');
  if (chk) chk.onclick = async () => {
    /* ROUND 45: 已查到新版本时，这个按钮就是「更新」 */
    if (chk.dataset.mode === 'update') {
      await runUpdate();
      return;
    }
    const v = ($('#s_ghrepo') && $('#s_ghrepo').value.trim()) || '';
    const st = $('#ghStatus');
    if (!v) { if (st) st.textContent = TT('先填写 GitHub 仓库地址', 'Fill in the GitHub repository first'); return; }
    if (st) st.textContent = TT('正在检查…', 'Checking…');
    const tk2 = ($('#s_ghtoken') && $('#s_ghtoken').value.trim()) || '';
    if (tk2) await api('/api/settings', { github_token: tk2 }).catch(() => null);
    const r = await api('/api/ghcheck', { repo: v }).catch(() => null);
    if (!r) { if (st) st.textContent = TT('检查失败：网络不可用', 'Check failed: network unavailable'); return; }
    if (!r.ok) { if (st) st.textContent = TT('检查失败：' + (r.error || ''), 'Check failed: ' + locErr(r.error || '')); return; }
    const curVer = (CATALOG.app && CATALOG.app.version) || '1.0.0';
    const cur = 'V' + curVer;
    const latest = r.tag || '';
    markUpdate(latest);
    const hasNew = /^\s*v?\d+(?:\.\d+){0,3}(?:[\s._-]*[a-z][a-z0-9]*)*\s*$/i.test(latest) && verGt(latest, curVer);
    setCheckBtn(hasNew, latest);
    if (st) st.textContent = TT(
      '最新 Release：' + latest + (r.name ? '（' + r.name + '）' : '') + (hasNew ? ' \u00b7 \u6709\u66f4\u65b0' : ' \u00b7 \u5df2\u662f\u6700\u65b0'),
      'Latest release: ' + latest + (r.name ? ' (' + r.name + ')' : '') + (hasNew ? ' \u00b7 update available' : ' \u00b7 up to date'));
  };
}

function bindLocresExtra() {
  const pick = document.getElementById('locresPick');
  const inp = document.getElementById('locresPath');
  if (inp && !inp.dataset.bound) {
    inp.dataset.bound = '1';
    inp.addEventListener('change', () => {
      const v = inp.value.trim();
      try { localStorage.setItem('locres:last', v); } catch (e) {}
      loadLocres(v);
    });
  }
  if (pick && !pick.dataset.bound) {
    pick.dataset.bound = '1';
    pick.addEventListener('click', async () => {
      const r = await api('/api/pickfile', { filter: 'locres 文件 (*.locres)|*.locres|所有文件 (*.*)|*.*' }).catch(() => null);
      if (r && r.path) {
        if (inp) inp.value = r.path;
        try { localStorage.setItem('locres:last', r.path); } catch (e) {}
        loadLocres(r.path);
      }
    });
  }
}

/* ---------- 资产列表放大/还原（框太小看不清树） ---------- */
/* ROUND 123: 资产列表 / LOCRES 表格共用一个「放大」实现 */
/* ROUND 166: 放大/还原用 FLIP 做一次缩放动画（原来瞬间跳，没有过渡） */
function zoomFlip(box, apply, onDone) {
  /* ROUND 238: 原面板一点不动；放大窗口自己淡入放大（不依赖原面板位置），关闭时反向淡出 */
  if (!box || !box.animate) { apply(); if (typeof onDone === 'function') onDone(); return; }
  const opening = !box.classList.contains('zoom');
  apply();
  const EASE = 'cubic-bezier(.16,1,.3,1)';
  try {
    const prevAnim = box.style.animation;
    box.style.animation = 'none';
    box.style.willChange = 'transform, opacity, filter';
    const frames = opening
      ? [
        { transform: 'scale(.965)', opacity: 0.0, filter: 'blur(8px)' },
        { transform: 'scale(1.004)', opacity: 1, filter: 'blur(0px)', offset: 0.72 },
        { transform: 'scale(1)', opacity: 1, filter: 'blur(0px)' }
      ]
      : [
        { transform: 'scale(1)', opacity: 1, filter: 'blur(0px)' },
        { transform: 'scale(.972)', opacity: 0, filter: 'blur(6px)' }
      ];
    const a = box.animate(frames, { duration: opening ? 300 : 200, easing: EASE, fill: 'none' });
    const done = function () {
      box.style.animation = prevAnim || '';
      box.style.removeProperty('will-change');
      box.style.removeProperty('transform');
      box.style.removeProperty('opacity');
      box.style.removeProperty('filter');
      if (!opening) { box.style.removeProperty('left'); box.style.removeProperty('top'); box.style.removeProperty('width'); box.style.removeProperty('height'); box.style.removeProperty('position'); }
    };
    const finish = function () { done(); if (typeof onDone === 'function') onDone(); };
    a.onfinish = finish;
    a.oncancel = finish;
  } catch (e) { if (typeof onDone === 'function') onDone(); }
}

function stripIds(root) {
  if (!root || !root.querySelectorAll) return root;
  root.removeAttribute('id');
  root.querySelectorAll('[id]').forEach(function (n) { n.removeAttribute('id'); });
  root.querySelectorAll('[data-bound]').forEach(function (n) { n.removeAttribute('data-bound'); });
  return root;
}

/* ROUND 243: 放大 = 独立的放大窗口；原面板一动不动，内容用克隆放进去 */
function bindPanelZoom(btnId, boxId, listId, bodyCls) {
  const btn = document.getElementById(btnId);
  const box = document.getElementById(boxId);
  if (!btn || !box || btn.dataset.bound) return;
  btn.dataset.bound = '1';
  let win = null;

  const closeWin = () => {
    if (!win) return;
    const mask = win;
    const node = mask.querySelector('.zoom-win') || mask;
    win = null;
    document.body.classList.remove(bodyCls, 'zoom-open');
    document.documentElement.classList.remove('zoom-open');
    try { window.scrollTo(_scrolled[0], _scrolled[1]); } catch (e) {}
    try { if (_prevFocus && _prevFocus.focus) _prevFocus.focus({ preventScroll: true }); } catch (e) {}
    const _home = box.__home;
    const _restore = function () {
      try {
        box.classList.remove('zoom-copy');
        box.__home = null;
        btn.textContent = '放大';
        if (_home && _home.parent) {
          var nx = (_home.next && _home.next.parentNode === _home.parent) ? _home.next : null;
          _home.parent.insertBefore(box, nx);
        }
      } catch (e) {}
    };
    const drop = function () { _restore(); if (mask.parentNode) mask.parentNode.removeChild(mask); };
    /* ROUND 263: 关闭 = 缩回原面板的位置（FLIP 反向） */
    let back = 'scale(.9)';
    try {
      if (mask.__flip) back = mask.__flip;
    } catch (e) {}
    if (document.body.classList.contains('no-anim')) { drop(); return; }
    try {
      const a = node.animate(
        [{ transform: 'translateZ(0)', opacity: 1, filter: 'blur(0px)' },
         { transform: back, opacity: 0, filter: 'blur(16px)' }],
        { duration: 300, easing: 'cubic-bezier(.4,0,.7,.2)', fill: 'forwards' });
      a.onfinish = a.oncancel = drop;
    } catch (e) { drop(); }
  };

  const openWin = () => {
    if (win) return;
    /* ROUND 266: 起点取「资产路径」那张头卡（用户说的就是那儿），没有头卡才退回整块 */
    const _head = box.querySelector('.asset-head, .console-head') || box;
    const srcRect = _head.getBoundingClientRect();
    const mask = document.createElement('div');
    mask.className = 'zoom-mask';
    const node = document.createElement('div');
    node.className = 'zoom-win';
    const body = document.createElement('div');
    body.className = 'zoom-win-body';

    /* ROUND 388: 搬真实节点（cloneNode 会丢监听，窗内点不动） */
    if (!box.__home) box.__home = { parent: box.parentNode, next: box.nextSibling };
    const copy = box;
    const toggle = null;
    copy.classList.add('zoom-copy');
    if (toggle) {
      toggle.classList.add('zoom-toggle');
      toggle.textContent = '还原';
      toggle.addEventListener('click', function (ev) { ev.stopPropagation(); closeWin(); });
    }
    body.appendChild(copy);
    node.appendChild(body);
    mask.appendChild(node);
    document.body.appendChild(mask);
    win = mask;
    document.body.classList.add(bodyCls, 'zoom-open');
    document.documentElement.classList.add('zoom-open');
    /* ROUND 400: 放大窗里滚动时把 backdrop-filter 摘掉再挂回去。
       WebView2 在滚动重绘的那一瞬间会丢掉模糊层，原来遮罩只剩 0.42 的淡色，
       亮色主题下看着就是「背景整块变透明、能看见桌面」。 */
    var _zoomScrollTimer = 0;
    mask.addEventListener('scroll', function (ev) {
      var t = ev && ev.target;
      if (!t || t === mask) return;
      if (!mask.classList.contains('zoom-scrolling')) mask.classList.add('zoom-scrolling');
      clearTimeout(_zoomScrollTimer);
      _zoomScrollTimer = setTimeout(function () { mask.classList.remove('zoom-scrolling'); }, 220);
    }, true);
    try { btn.textContent = '还原'; } catch (e) {}
    /* ROUND 255: 开窗前先把「抬起」摘掉，原面板在模糊背景里保持静止 */
    document.querySelectorAll('.lifted').forEach(function (el) { el.classList.remove('lifted'); });
    /* ROUND 253: 点窗口内部不让焦点跑进克隆体——焦点一进克隆，宿主会把整页滚到它那儿，
       看起来就是「点一下抖一下」。只拦默认动作，click 事件照常派发。 */
    mask.addEventListener('mousedown', function (e) {
      if (e.target === mask) { closeWin(); return; }
    }, true);
    var _prevFocus = document.activeElement;
    var _scrolled = [window.scrollX, window.scrollY];

    const l = copy.querySelector('.asset-list, .log, .locres-list');
    if (l) l.scrollTop = 0;

    /* ROUND 263: 以「资产路径那张原卡」为起点 FLIP 放大，关闭时原路缩回 */
    const EASE = 'cubic-bezier(.16,1,.3,1)';
    try {
      const R = node.getBoundingClientRect();
      const S = srcRect;
      let from = 'scale(.92)';
      if (R.width > 4 && R.height > 4 && S && S.width > 4 && S.height > 4) {
        /* ROUND 268: 起始尺寸 = 原来那张卡的实际大小（宽高各自对齐，等于从那块区域「长开」） */
        const sx = Math.max(0.06, Math.min(1, S.width / R.width));
        const sy = Math.max(0.06, Math.min(1, S.height / R.height));
        const tx = Math.round((S.left + S.width / 2) - (R.left + R.width / 2));
        const ty = Math.round((S.top + S.height / 2) - (R.top + R.height / 2));
        from = 'translate(' + tx + 'px,' + ty + 'px) scale(' + sx.toFixed(4) + ',' + sy.toFixed(4) + ')';
        mask.__flip = from;
        mask.__flipOrigin = 'center center';
      }
      if (document.body.classList.contains('no-anim')) {
        /* ROUND 291: 关闭动画时不播入场，直接落终态 */
        node.style.opacity = '1';
        node.style.transform = 'translateZ(0)';
        node.style.filter = 'none';
        mask.__flip = from;
        return;
      }
      const a = node.animate(
        /* ROUND 265: 起点就能看见（只是糊），不要从全透明淡入 —— 否则像「凭空冒出来」 */
        [{ transform: from, opacity: 0.55, filter: 'blur(10px)' },
         { transform: 'translateZ(0)', opacity: 1, filter: 'blur(0px)' }],
        { duration: 520, easing: EASE, fill: 'both' });
      a.onfinish = a.oncancel = function () {
        try { a.cancel(); } catch (e) {}
        node.style.opacity = '1';
        /* ROUND 252: 留在独立合成层上，点击时不会重栅格化（= 不抖） */
        node.style.transform = 'translateZ(0)';
        node.style.filter = 'none';
      };
    } catch (e) {}
  };

  btn.addEventListener('click', function () { if (win) closeWin(); else openWin(); });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && win) { closeWin(); e.stopPropagation(); }
  });
}

function bindAssetZoom() {
  bindPanelZoom('assetZoom', 'assetbox', 'assetList', 'asset-zoomed');
  bindPanelZoom('locresZoom', 'locresbox', 'locresList', 'locres-zoomed');
}

/* ROUND 124: 面板里每个文件框旁边的「选择」按钮 */
async function pickInto(inputId) {
  const el = document.getElementById(inputId);
  if (!el) return;
  const kind = el.dataset.pick || 'file';
  if (el.dataset.out === '1') {
    const cur = (el.value || '').trim();
    const name = cur ? cur.split(/[\\/]/).pop() : '';
    const rs = await api('/api/picksave', { filter: FILTERS[kind] || FILTERS.file, name }).catch(() => null);
    if (rs && rs.ok && rs.path) {
      el.value = rs.path;
      el.dispatchEvent(new Event('change', { bubbles: true }));
      el.title = rs.path;
    }
    return;
  }
  if (kind === 'dir') {
    const rd = await api('/api/pick', {}).catch(() => null);
    if (rd && rd.ok && rd.path) {
      el.value = rd.path;
      el.dispatchEvent(new Event('change', { bubbles: true }));
      el.title = rd.path;
    }
    return;
  }
  const FILTERS = {
    locres: 'locres 文件 (*.locres)|*.locres|所有文件 (*.*)|*.*',
    usmap: 'Mapping (*.usmap)|*.usmap|所有文件 (*.*)|*.*',
    dll: 'DLL (*.dll)|*.dll|所有文件 (*.*)|*.*',
    exe: '可执行文件 (*.exe)|*.exe|所有文件 (*.*)|*.*',
    csv: 'CSV (*.csv)|*.csv|所有文件 (*.*)|*.*',
    pak: 'PAK (*.pak)|*.pak|所有文件 (*.*)|*.*',
    file: '所有文件 (*.*)|*.*'
  };
  const r = await api('/api/pickfile', { filter: FILTERS[kind] || FILTERS.file }).catch(() => null);
  if (r && r.ok && r.path) {
    el.value = r.path;
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.title = r.path;
    return;
  }
  if (r && r.error) setStatus(locErr(r.error), 'bad');
}

document.addEventListener('click', (ev) => {
  const b = ev.target && ev.target.closest ? ev.target.closest('[data-browse]') : null;
  if (!b) return;
  ev.preventDefault();
  pickInto(b.dataset.browse);
});

function bindAssetExtra() {
  bindAssetZoom();
  /* ROUND 269: 输出面板与「资产查看 / LOCRES」用同一套放大窗口（独立模态 + FLIP 从它的头卡长出来） */
  bindPanelZoom('logZoom', 'consolebox', 'log', 'log-zoomed');
  const btn = document.getElementById('assetRefresh');
  if (btn && !btn.dataset.bound) {
    btn.dataset.bound = '1';
    btn.addEventListener('click', () => {
      const g = document.getElementById('game');
      loadAssets(g ? g.value.trim() : '');
    });
  }
}

/* ROUND 304: 设置界面改动检测 —— 有未保存改动时在“关闭”左边出现“保存” */
let __setDirty = false;
function setDirtyMark(on) {
  __setDirty = !!on;
  const b = document.getElementById('msave');
  if (b) b.style.display = on ? '' : 'none';
}
function settingsSnapshot() {
  const g = (id) => { const el = document.getElementById(id); return el ? String(el.value || '') : ''; };
  return JSON.stringify({
    outdir: g('s_outdir'), mapdir: g('s_mapdir'), aesdir: g('s_aesdir'),
    noAnim: PERF.noAnim, gpu: PERF.gpu, vsync: PERF.vsync, fps: PERF.fps
  });
}
let __setBase = '';
async function persistSettings() {
  const g = (id) => { const el = document.getElementById(id); return el ? String(el.value || '') : ''; };
  const body = {
    outdir: g('s_outdir'),
    mapping_dir: g('s_mapdir'),
    aeskey_dir: g('s_aesdir'),
    perf: { noAnim: !!PERF.noAnim, gpu: !!PERF.gpu, vsync: !!PERF.vsync, fps: PERF.fps }
  };
  /* 主题 / 语言也一并写一遍（不管它们之前自动存过没） */
  try {
    body.theme = document.documentElement.getAttribute('data-theme') || 'light';
    body.lang = (document.documentElement.getAttribute('data-lang') || 'zh');
  } catch (e) {}
  let ok = false, err = '';
  try { await api('/api/settings', body); ok = true; } catch (e) { ok = false; err = (e && e.message) || 'error'; }
  __setBase = settingsSnapshot();
  const sv = document.getElementById('msave');
  if (sv) {
    sv.textContent = ok ? '已保存 ✓' : '保存失败';
    setTimeout(function () { try { sv.textContent = '保存'; setDirtyMark(false); } catch (e) {} }, 1100);
  } else {
    setDirtyMark(false);
  }
  try { setStatus(ok ? '已保存' : ('保存失败: ' + err)); } catch (e) {}
  return ok;
}
function bindSettingsExtra() {
  /* ROUND 167: AES KEY 抽屉的存放目录（留空 = 工具箱目录） */
  const aesInp = document.getElementById('s_aesdir');
  const aesPick = document.getElementById('s_aesdir_pick');
  if (aesInp) {
    aesInp.addEventListener('change', async () => {
      await api('/api/settings', { aeskey_dir: aesInp.value.trim() }).catch(() => {});
      if (window.refreshKeysNow) window.refreshKeysNow();
    });
  }
  if (aesPick) {
    aesPick.addEventListener('click', async () => {
      const r = await api('/api/pick', {}).catch(() => null);
      if (r && r.ok && r.path) {
        aesInp.value = r.path;
        await api('/api/settings', { aeskey_dir: r.path }).catch(() => {});
        if (window.refreshKeysNow) window.refreshKeysNow();
      }
    });
  }
  const mapInp = $('#s_mapdir');
  const mapPick = $('#s_mapdir_pick');
  if (mapInp) {
    mapInp.addEventListener('change', () => api('/api/settings', { mapping_dir: mapInp.value.trim() }).catch(() => {}));
  }
  if (mapPick) {
    mapPick.onclick = async () => {
      const r = await api('/api/pick', {}).catch(() => null);
      if (r && r.path) {
        if (mapInp) mapInp.value = r.path;
        await api('/api/settings', { mapping_dir: r.path }).catch(() => {});
      }
    };
  }
  const od = $('#s_outdir');
  if (od) {
    od.addEventListener('change', async () => {
      const val = od.value.trim();
      try {
        await api('/api/settings', 'POST', { outdir: val });
        setStatus(val ? ('默认输出目录已保存：' + val) : '默认输出目录已恢复', 'ok');
      } catch (e) { setStatus('保存失败', 'bad'); }
    });
  }
  const cf = $('#s_clearFiles');
  if (cf) cf.onclick = clearCacheFiles;
  const cs = $('#s_clearSettings');
  if (cs) cs.onclick = clearCacheSettings;
}

let booted = false;


try {
  if (localStorage.getItem('ti-noanim') === '1') document.body.classList.add('no-anim');
} catch (e) {}


function applyNoAnim(on) {
  document.body.classList.toggle('no-anim', !!on);
  try { localStorage.setItem('ti-noanim', on ? '1' : '0'); } catch (e) {}
}

/* ---------- 设置 · 性能 ---------- */
let PERF = { noAnim: false, gpu: true, vsync: true, fps: 60 };

/* ROUND 278: 帧率治理。WebView2 无法从 pywebview 传 Chromium 参数，所以在页面侧做：
   1) 层层量化所有动画的 currentTime，让画面更新频率不超过上限；
   2) 上限 <= 45 时加 .fps-low 直接砍掉模糊与渐隐带。 */
const FRAME = { target: 0, refresh: 60, observed: 60, driven: new Set(), raf: 0, wall0: 0 };

function measureRefresh() {
  return new Promise(function (resolve) {
    const samples = [];
    let last = 0;
    function step(now) {
      if (last) samples.push(now - last);
      last = now;
      if (samples.length < 48) requestAnimationFrame(step);
      else {
        const arr = samples.slice(8).sort(function (a, b) { return a - b; });
        const good = arr.slice(0, Math.max(4, Math.round(arr.length * 0.6)));
        const med = good[Math.floor(good.length / 2)] || 16.7;
        const obs = Math.max(30, Math.min(400, Math.round(1000 / med)));
        resolve({ observed: obs, display: Math.max(60, Math.min(240, obs)) });
      }
    }
    requestAnimationFrame(step);
  });
}

function governorTick(now) {
  // 系统拖动期间让浏览器自行推进动画，跳过整页动画枚举。
  const tgt = document.documentElement.classList.contains('win-dragging') ? 0 : FRAME.target;
  if (tgt > 0 && tgt < FRAME.observed - 2) {
    const step = 1000 / tgt;
    const el = now - FRAME.wall0;
    const q = Math.floor(el / step) * step;
    let list = [];
    try { list = document.getAnimations(); } catch (e) { list = []; }
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      try {
        if (a.playState === 'running') {
          a.__tiT0 = (typeof a.currentTime === 'number' ? a.currentTime : 0);
          a.__tiS = el;
          a.pause();
          FRAME.driven.add(a);
        }
        if (FRAME.driven.has(a) && typeof a.__tiT0 === 'number') {
          const dur = (typeof a.effect.getTiming === 'function' ? a.effect.getTiming().duration : 0) || 0;
          let t = a.__tiT0 + Math.max(0, q - (a.__tiS || 0));
          if (dur && t > dur) t = dur;
          a.currentTime = t;
        }
      } catch (e) {}
    }
  } else if (FRAME.driven.size) {
    FRAME.driven.forEach(function (a) { try { a.play(); } catch (e) {} });
    FRAME.driven.clear();
  }
  FRAME.raf = requestAnimationFrame(governorTick);
}

function applyFrameLimit() {
  const cap = Math.max(30, Math.min(200, parseInt(PERF.fps, 10) || 60));
  const vsync = PERF.vsync !== false;
  /* ROUND 283: 垂直同步优先——开着就按显示器刷新，帧率上限失效 */
  let tgt = vsync ? FRAME.refresh : cap;
  if (tgt > 200) tgt = 200;
  if (PERF.noAnim) tgt = 0;
  FRAME.target = tgt;
  document.documentElement.classList.toggle('fps-low', !!tgt && tgt <= 45);
  if (!FRAME.raf) FRAME.raf = requestAnimationFrame(governorTick);
}

FRAME.start = function () {
  FRAME.wall0 = performance.now();
  function once(res) { FRAME.observed = res.observed; FRAME.refresh = res.display; applyFrameLimit(); }
  measureRefresh().then(once);
  setTimeout(function () { measureRefresh().then(once); }, 2500);
};

/* ROUND 290: 用 WAAPI 播小球滑动，避开 CSS 过渡被重排重播（看起来像「先关后开」） */
function swAnim(btn, on) {
  if (!btn || typeof btn.animate !== 'function') return;
  const knob = btn.querySelector('i');
  if (!knob) return;
  const TRACK = 20;
  const to = on ? TRACK : 0;
  const from = on ? 0 : TRACK;
  try { knob.style.transform = 'translateX(' + to + 'px)'; } catch (e) {}
  try { knob.getAnimations().forEach(function (an) { an.cancel(); }); } catch (e) {}
  /* ROUND 291: 「关闭动画」时只落终点，不播滑动 */
  if (document.body.classList.contains('no-anim')) return;
  try {
    knob.animate(
      [{ transform: 'translateX(' + from + 'px)' }, { transform: 'translateX(' + to + 'px)' }],
      { duration: 240, easing: 'cubic-bezier(.22,.61,.36,1)' }
    );
  } catch (e) {}
}

function swSet(btn, on, animateIt) {
  if (!btn) return;
  const v = on ? 'true' : 'false';
  const changed = btn.getAttribute('aria-checked') !== v;
  /* ROUND 286/290: 同值不重写；真正变化时才播一次滑动 */
  if (changed) btn.setAttribute('aria-checked', v);
  if (changed && animateIt) swAnim(btn, !!on);
}

function swOn(btn) {
  return !!btn && btn.getAttribute('aria-checked') === 'true';
}

function renderPerf() {
  swSet($('#perf_noanim'), !!PERF.noAnim, true);
  swSet($('#perf_gpu'), PERF.gpu !== false, true);
  swSet($('#perf_vsync'), PERF.vsync !== false, true);
  const fi = $('#perf_fps');
  const fl = $('#perf_fps_val');
  const n = Math.max(30, Math.min(200, parseInt(PERF.fps, 10) || 60));
  const vs = PERF.vsync !== false;
  if (fi) { fi.value = String(n); fi.disabled = vs; }
  if (fl) fl.textContent = vs ? '跟随显示器' : (n + ' 帧');
  const row = fi && fi.closest ? fi.closest('.perf-row') : null;
  if (row) row.classList.toggle('is-disabled', vs);
}

async function loadPerf() {
  try {
    const d = await api('/api/settings');
    const saved = (d && d.saved) || {};
    const perf = saved.perf || {};
    PERF = { noAnim: !!perf.noAnim, gpu: perf.gpu !== false, vsync: perf.vsync !== false, fps: (perf.fps == null ? 60 : perf.fps) };
    applyNoAnim(PERF.noAnim);
    if (FRAME.start) FRAME.start();
    applyFrameLimit();
  } catch (e) {}
  renderPerf();
}

async function savePerf(patch) {
  PERF = Object.assign({}, PERF, patch);
  applyNoAnim(PERF.noAnim);
  renderPerf();
  applyFrameLimit();
  try {
    await api('/api/settings', 'POST', { perf: { noAnim: !!PERF.noAnim, gpu: PERF.gpu !== false, vsync: PERF.vsync !== false, fps: PERF.fps } });
  } catch (e) {}
}

function bindPerf() {
  const a = $('#perf_noanim');
  if (a) a.onclick = () => savePerf({ noAnim: !swOn(a) });
  const g = $('#perf_gpu');
  if (g) g.onclick = () => savePerf({ gpu: !swOn(g) });
  const v = $('#perf_vsync');
  if (v) {
    let busy = 0;
    v.onclick = function () {
      const now = Date.now();
      if (now - busy < 350) return;
      busy = now;
      savePerf({ vsync: !swOn(v) });
    };
  }
  const fi = $('#perf_fps');
  if (fi) {
    const fl = $('#perf_fps_val');
    fi.oninput = function () {
      const n = Math.max(30, Math.min(200, parseInt(fi.value, 10) || 60));
      const vs2 = PERF.vsync !== false;
      if (fl) fl.textContent = vs2 ? '跟随显示器' : (n + ' 帧');
      PERF.fps = n;
      applyFrameLimit();
    };
    fi.onchange = function () {
      const n = Math.max(30, Math.min(200, parseInt(fi.value, 10) || 60));
      savePerf({ fps: n });
    };
  }
}

function playEntrance() {
  const body = document.body;
  if (!body || window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const items = [...document.querySelectorAll('#nav .nav-item')].filter((n) => n.dataset.mod !== 'home');
  items.forEach((n, i) => n.style.setProperty('--i', String(i)));
  body.classList.remove('entrance');
  void body.offsetWidth;
  body.classList.add('entrance');
  clearTimeout(playEntrance._t);
  playEntrance._t = setTimeout(() => body.classList.remove('entrance'), 1500);
}

/* ROUND 299: 切工具时，开着的下拉/记录栏先"定格"当前状态（冻结动画）再模糊淡出，
   效果和 Tab 轮盘被打断时一致，不会与页面切换动画抢时长 */
function freezeFadePopups() {
  var nodes = document.querySelectorAll('.sel-pop, .hist-pop, ._drop-pop');
  if (!nodes.length) return;
  nodes.forEach(function (el) {
    try {
      var r = el.getBoundingClientRect();
      var cs = getComputedStyle(el);
      /* ROUND 315: 先把弹层钉在它当前屏幕位置，再跟着页面一起往上漂淡。
         以前是“冻结 -> 等一帧 -> 慢慢淡”，看起来像卡在窗口上 */
      el.style.position = 'fixed';
      el.style.left = Math.round(r.left) + 'px';
      el.style.top = Math.round(r.top) + 'px';
      el.style.width = Math.round(r.width) + 'px';
      el.style.margin = '0';
      el.style.animation = 'none';
      el.style.transition = 'none';
      el.style.opacity = cs.opacity;
      el.style.transform = 'none';
      el.style.transformOrigin = 'top center';
      el.style.filter = cs.filter === 'none' ? 'none' : cs.filter;
      el.style.pointerEvents = 'none';
      el.style.zIndex = '60';
      el.classList.add('pop-freeze');
      /* 强制一次回流，保证下面的 transition 能生效 */
      void el.offsetWidth;
      el.style.transition = 'opacity .17s cubic-bezier(.22,.61,.36,1), transform .17s cubic-bezier(.22,.61,.36,1), filter .17s linear';
      el.style.opacity = '0';
      el.style.transform = 'translateY(-16px) scale(.985)';
      el.style.filter = 'blur(4px)';
      setTimeout(function () { try { el.remove(); } catch (e) {} }, 190);
    } catch (e) {}
  });
}

function selectModule(id) {
  /* ROUND 305d: 切到 DUMP 后统一把主按钮改成「启动 Dumper」（模板渲染会把它改回「开始」） */
  setTimeout(function () { try { fixDumpRun(); } catch (e) {} }, 0);
  try { hideAllBands(); } catch (e) {}
  try { freezeFadePopups(); } catch (e) {}
  /* ROUND 313: 已经被 freezeFadePopups 接管的弹层就不再重复关一次（否则定格动画被覆盖） */
  try { if (!document.querySelector('.pop-freeze')) closeSelPop(); } catch (e) {}
  try { saveAssetView(); } catch (e) {}
  const mod = (CATALOG.modules || []).find((m) => m.id === id);
  if (!mod) return;
  // 切走之前，把当前工具的目录存进它自己那份（互不影响）
  const gIn = $('#game');
  if (gIn && curMod && curMod !== id) saveDir(curMod, 'game', gIn.value.trim());
  curMod = id;            // 先定当前模块，再渲染，否则高亮会落后一拍
  renderNav();
  /* ROUND 317b: #outbar（输出目录条）62px 在入场动画里上下跳，就是 DUMP 咳咳的真因。
     提前到 pageOut（已经在淡出）里定好，入场时就不再变高度了 */
  try {
    const _obEarly = document.getElementById('outbar');
    if (_obEarly) _obEarly.hidden = (id !== 'dump');
  } catch (e) {}
  // 先快速模糊掉右边，再渲染新内容，最后整块 + 子项自上而下弹入
  pageOut(() => {
    /* ROUND 311: 换内容前先把 .main 的合成层扔掉。
       WebView2 在动画中直接换 DOM 会复用旧帖片，
       旧面板的下拉按钮会以半透明残影留在新面板下面 */
    try {
      const _m = document.querySelector('.main');
      if (_m) { _m.style.transform = 'none'; void _m.offsetWidth; _m.style.transform = ''; }
    } catch (e) {}
    applyModuleView(mod);
    /* ROUND 317c: 进场之前就把上次的进程列表/字段恢复好（同一帧），
       不再靠 500ms 心跳到演出中途去重建 select —— 那正是 DUMP 「抽搐」的真因 */
    try { tpCacheRestore(); } catch (e) {}
    pageIn();
    /* ROUND 312: WebView2 有时把旧面板的下拉按钮留成半透明残影（合成层没重绘）。
       这里让客户端把整个窗口失效一次，强制重绘 */
    /* ROUND 313: 必须等入场动画跑完再重绘，否则中途强制重绘会让工具面板“抽搐” */
    try { setTimeout(function () { api('/api/invalidate', {}).catch(function () {}); }, 620); } catch (e) {}
  });
}

function applyModuleView(mod) {
  const main = document.querySelector('.main');
  const tabs = document.getElementById('subnav');
  if (main.firstElementChild !== tabs) main.prepend(tabs);
  main.scrollTop = 0;
  // Tool modules bypass renderPanel. Clear the previous task before rebuilding them.
  window.tiLocalization?.hide();
  if (mod.kind === 'home' || mod.id === 'home') {
    $('#subnav').innerHTML = '';
    applyDir(mod);
    applyModuleChrome(mod);
    showHome(true);
    return;
  }
  showHome(false);
  applyDir(mod);
  applyModuleChrome(mod);
  const m = moduleById(mod.id);
  if (m && m.kind === 'tool') {   /* ROUND 95: 工具面板没有子功能，靠 LAST_TASK 记录仍是空 */
    $('#subnav').innerHTML = '';
    /* ROUND 734: 文本溯源任务会把 #params / .actions 设成 display:none（ROUND 708 的包装器只对文本模块生效）。
       切到工具面板类模块（AES 提取 / 资产查看 / FMODEL / DUMP）时不会走 renderPanel，没人把 display 还原，
       结果工具路径的设置行全部隐身。这里统一复位，并确保文本溯源面板收起。 */
    (function () {
      var _p0 = document.getElementById('params'); if (_p0) _p0.style.display = '';
      var _a0 = document.querySelector('.main .panel .actions'); if (_a0) _a0.style.display = '';
      var _tm0 = document.getElementById('textmapbox'); if (_tm0) _tm0.hidden = true;
    })();
    if ($R('#run')) $R('#run').style.display = 'none';
    if ($R('#stop')) $R('#stop').style.display = 'none';
    /* ROUND 536: 首次进 DUMP 会先闪出匿名「启动 Dumper」（模板自带）+ 原按钮两颗。
       进面板前先把下面那排 .actions 收起来，由 fixDumpRun 把真正绑定的按钮搬进 .tp-acts 再显示，
       并在渲染完成/下一帧各补一次去重，保证任何一帧都只有一颗。 */
    if (m.id === 'dump') {
      const _acts0 = document.querySelector('.actions');
      if (_acts0) _acts0.style.display = 'none';
    }
    /* ROUND 536: 资产查看的两个小框等面板渲染完再显形，避免先在半高位置出现、再被挤下去（“第二时间弹出来”） */
    if (m.id === 'uasset') {
      const _ab0 = document.getElementById('assetbox');
      const _lb0 = document.getElementById('locresbox');
      if (_ab0) _ab0.hidden = true;
      if (_lb0) _lb0.hidden = true;
    }
    const _tpRender = renderToolPanel(m);
    if (m.id === 'dump') {
      try { fixDumpRun(); } catch (e) {}
      Promise.resolve(_tpRender).then(function () {
        try { fixDumpRun(); } catch (e) {}
        requestAnimationFrame(function () { try { fixDumpRun(); } catch (e) {} });
      });
    }
    if (m.id === 'uasset') {
      /* 面板行是分批插进去的（还有异步设置回来再补），等 .tp-wrap 高度连续两帧不变再显形，
         这样两个小框只出现一次、且直接落在最终位置，不会先出来再被挤下去 */
      Promise.resolve(_tpRender).then(function () {
        const _host = document.getElementById('params') || document.body;
        let _done = false;
        const _reveal = function () {
          if (_done) return;
          _done = true;
          try { _mo.disconnect(); } catch (e) {}
          /* ROUND 798: 切走以后（在 500ms 兜底前点了别的工具）不要再把资产/locres 框亮出来 */
          if (curMod !== 'uasset') return;
          const _ab1 = document.getElementById('assetbox');
          const _lb1 = document.getElementById('locresbox');
          /* ROUND 791: 首次进入时先把框里默认提示填好再显形，避免先只有表头、几百毫秒后文字才冒出来“弹一下” */
          const _al1 = document.getElementById('assetList');
          if (_al1 && !_al1.children.length) _al1.innerHTML = '<div class="asset-empty">在上方填写或选择「资产路径」（解包后的 Content 目录）。</div>';
          const _ll1 = document.getElementById('locresList');
          if (_ll1 && !_ll1.children.length) _ll1.innerHTML = '<div class="asset-empty">选择一个 .locres 文件，选中或拖进来就会自动解析。</div>';
          if (_ab1) _ab1.hidden = false;
          if (_lb1) _lb1.hidden = false;
        };
        /* 面板行是分批插的（含异步接口回来再补），等 #params 连续两帧没有新节点再显形，
           这样两个框只出现一次、直接落在最终位置，不会先出来再被挤下去 */
        let _idle = 0;
        const _mo = new MutationObserver(function () { _idle = 0; });
        _mo.observe(_host, { childList: true, subtree: true });
        const _tick = function () {
          _idle++;
          if (_idle >= 2) { _reveal(); return; }
          requestAnimationFrame(_tick);
        };
        requestAnimationFrame(_tick);
        setTimeout(_reveal, 500);   /* 兜底：半秒还没稳定就直接显示 */
      });
    }
    paintRunState();   /* ROUND 94b: 正在跑就别把状态打回「就绪」 */
    return;
  }
  if ($R('#run')) $R('#run').style.display = '';
  if ($R('#stop')) $R('#stop').style.display = ''
  const tasks = (m && m.tasks) || [];
  const _last = LAST_TASK[mod.id];
  curTask = (_last && tasks.some((t) => t.id === _last)) ? _last : (tasks.length ? tasks[0].id : null);
  renderSubnav();
  renderPanel();
  fillDirParams(m);
  paintRunState();   /* ROUND 94b: 切回来要恢复该工具的进度与输出 */
}

function renderSubnav() {
  const m = moduleById(curMod);
  /* ROUND 701: 工作流 = 三条流水线折叠在一个页面里 */
  if (m && m.id === 'workflow' && (m.groups || []).length) { renderWorkflowNav(m); return; }
  const tasks = ((m && m.tasks) || []).filter((t) => !t.hidden);
  const box = $('#subnav');
  box.innerHTML = tasks.map((t) => {
    const cls = (t.id === curTask ? 'on ' : '') + (t.soon ? 'soon' : '');
    const tt = t.soon ? ' title="开发中"' : '';
    return '<button data-t="' + esc(t.id) + '"' + (cls ? ' class="' + cls.trim() + '"' : '') + tt + '>' + esc(t.nav || t.title) + '</button>';
  }).join('');
  box.querySelectorAll('button').forEach((b) => {
    b.onclick = () => {
      // 同一个子功能不重复播弹出动画（m18098）
      if (b.dataset.t === curTask) return;
      const mm = document.querySelector('.main');
      if (mm) { mm.classList.remove('page-in'); clearTimeout(pageIn._t); }
      curTask = b.dataset.t;
      LAST_TASK[curMod] = curTask;      /* ROUND 95: 记住这个工具最后停在哪个功能 */
      renderSubnav(); renderPanel(); paintRunLabel(); tabPop();
  /* ROUND 94: 不清状态，保持该模块自己的进度 */
    };
  });
}

function tabPop() {
  if (document.body.classList.contains('no-anim')) return;
  /* ROUND 790: 功能切换：检测当前页面有多少个可见的框，从上往下依次弹出（错峰） */
  const main = document.querySelector('.main');
  if (!main) return;
  const boxes = Array.from(main.children).filter((el) => {
    if (!el || el.hidden) return false;
    if (!el.matches('.panel, .assetbox, .console-wrap, .keybar, #tiHanhua')) return false;
    const r = el.getBoundingClientRect();
    /* ROUND 792: .keybar 的胶囊是绝对定位的，keybar 自身宽度为 0；别把它漏掉 */
    return r.height > 0 && (r.width > 0 || el.classList.contains('keybar'));
  });
  if (!boxes.length) return;
  boxes.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
  boxes.forEach((el, i) => {
    el.style.setProperty('--bi', String(i));
    el.classList.remove('tab-pop');
  });
  void main.offsetWidth;
  boxes.forEach((el) => el.classList.add('tab-pop'));
  // 保留 tab-pop：动画填充 both，结束后停在 translateZ(0) 合成层，
  // 与下一次切换前的基线完全一致，避免摘类瞬间重栅格化导致文字/阴影偏移 1-2px（m17849）
  clearTimeout(tabPop._t);
}

function renderWorkflowNav(m) {
  const box = $('#subnav');
  if (!box) return;
  const groups = m.groups || [];
  const tasks = (m.tasks || []).filter((t) => !t.hidden);
  let open = [];
  try { open = JSON.parse(localStorage.getItem('ti-wf-open') || '["utoc"]'); } catch (e) { open = ['utoc']; }
  if (!Array.isArray(open) || !open.length) open = ['utoc'];
  box.innerHTML = groups.map((g) => {
    const isOpen = open.indexOf(g.id) >= 0;
    const items = tasks.filter((t) => t.group === g.id);
    const rows = items.map((t) => '<button class="wf-task' + (t.id === curTask ? ' on' : '') + (t.soon ? ' soon' : '') +
      '" data-t="' + esc(t.id) + '">' + esc(t.nav || t.title) + '</button>').join('');
    return '<div class="wf-group' + (isOpen ? ' open' : '') + '" data-g="' + esc(g.id) + '">' +
      '<button class="wf-ghead" type="button">' +
        '<span class="wf-gname">' + esc(g.name) + '</span>' +
        '<span class="wf-gsub">' + esc(g.sub || '') + '</span>' +
        '<span class="wf-arrow">\u203a</span>' +
      '</button>' +
      '<div class="wf-gbody">' + (rows || '<span class="wf-empty">这一组还没功能</span>') + '</div>' +
    '</div>';
  }).join('');
  box.querySelectorAll('.wf-ghead').forEach((h) => {
    h.onclick = function () {
      const gid = h.parentNode.dataset.g;
      let arr = [];
      try { arr = JSON.parse(localStorage.getItem('ti-wf-open') || '["utoc"]'); } catch (e) { arr = []; }
      if (!Array.isArray(arr)) arr = [];
      const i = arr.indexOf(gid);
      if (i >= 0) arr.splice(i, 1); else arr.push(gid);
      try { localStorage.setItem('ti-wf-open', JSON.stringify(arr)); } catch (e) {}
      renderSubnav();
    };
  });
  box.querySelectorAll('.wf-task').forEach((b) => {
    b.onclick = function () {
      if (b.dataset.t === curTask) return;
      const mm = document.querySelector('.main');
      if (mm) { mm.classList.remove('page-in'); clearTimeout(pageIn._t); }
      curTask = b.dataset.t;
      LAST_TASK[curMod] = curTask;
      renderSubnav(); renderPanel(); paintRunLabel(); tabPop();
    };
  });
}

function taskDef() {
  const m = moduleById(curMod);
  return ((m && m.tasks) || []).find((t) => t.id === curTask) || null;
}

/* ---------------- 工具面板：uasset / fmodel / dump ----------------
   每个工具面板顶上是「工具设置路径」：可检测、可手选、缺失显示「未安装」 */
const TP_FIELDS = {
  uasset: [
    { k: 'uasset', label: 'UAssetGUI 路径', pick: 'exe', ph: '例如 D:\\Tools\\UAssetGUI\\UAssetGUI.exe' },
    { k: 'uasset_mapping', label: 'Mapping（.usmap）', pick: 'usmap', ph: '选填；UAssetGUI 打开映射时要用' },
  ],
  fmodel: [
    { k: 'fmodel', label: 'FModel 路径', pick: 'exe', ph: '例如 D:\\Tools\\FModel\\FModel.exe' },
    { k: 'fmodel_mapping', label: 'Mapping（.usmap）', pick: 'usmap', ph: '手动指定 FModel 用的 .usmap' },
    { k: 'fmodel_aes', label: 'AES KEY（可选）', pick: 'none', ph: '32 位 hex；启动前写入 FModel 的 AesKeys' },
    /* ROUND 377: UE 版本——与 FModel 里 PerDirectory[dir].UeVersion 同一份表 */
    { k: 'fmodel_ue', label: 'UE 版本', pick: 'none', ue: true },
  ],
  dump: [
    /* ROUND 307: 注入固定用工具箱内置的 Dumper-7.dll，这一行不再存在 */
    { k: 'dumper', label: 'jmap_dumper 路径（备用）', pick: 'exe', ph: '例如 …\\jmap_dumper.exe' },
  ],
};
const HAS_LIST = ['exe', 'dll', 'usmap', 'dir'];
const TP_FILTER = {
  exe: '可执行文件 (*.exe)|*.exe|所有文件 (*.*)|*.*',
  dll: '动态库 (*.dll)|*.dll|所有文件 (*.*)|*.*',
  usmap: '映射文件 (*.usmap)|*.usmap|所有文件 (*.*)|*.*',
};

async function tpSave(key, val) {
  try { window.__tiCfg = window.__tiCfg || {}; window.__tiCfg[key] = val; } catch (e0) {}
  try { await api('/api/settings', { [key]: val }); } catch (e) {}
}

/* ROUND 116: .actions 行的归属管理
   - 普通任务面板：留在 panel 里（开始 / 停止 / 状态）
   - 工具面板：整行搬进工具自己的按钮区，开始/停止隐藏，只留状态 */
function enhanceSoon() { setTimeout(() => enhanceAllSelects(document), 30); }

function placeActions(toolActs) {
  /* ROUND 130: 不再搬 .actions 节点（搬来搬去会被 #params 重渲染顺手清掉，
     结果某些面板连「开始」都不见了）。工具面板直接隐藏整行，另塞一个同步的状态字。 */
  /* ROUND 520: 只认「当前渲染那一块」里的 .actions —— 用全局 querySelector 会命中
     上一个（隐藏的）面板残留的 .actions，run/stop/status 被搬进看不见的容器，
     表现就是「执行按钮整行消失」（AES / PAK 等普通面板）。 */
  let acts = null;
  const _host = document.getElementById('params');
  const _panel = _host ? _host.closest('.panel') : null;
  if (_panel) acts = _panel.querySelector('.actions');
  if (!acts) {
    const vis = [...document.querySelectorAll('.actions')].filter(function (a) { return a.offsetParent !== null; });
    acts = vis.length ? vis[vis.length - 1] : document.querySelector('.actions');
  }
  if (!acts) return;
  if (toolActs) {
    /* ROUND 307: DUMP 靠这一行提供「启动 Dumper / 停止」，不能隐藏 */
    acts.style.display = (typeof curMod !== 'undefined' && curMod === 'dump') ? 'flex' : 'none';
    let sp = toolActs.querySelector('.tp-status');
    if (!sp) {
      sp = document.createElement('span');
      sp.className = 'status tp-status';
      sp.textContent = ($R('#status') || {}).textContent || '就绪';
      toolActs.appendChild(sp);
    }
  } else {
    /* ROUND 372：DUMP 会把 run/stop/status 物理搬进 .tp-acts，
       切回普通面板时必须搬回 .actions，否则整行空了——“开始/导出”全都没了 */
    ["run", "stop", "status"].forEach(function (id) {
      const el = document.getElementById(id);
      if (el && el.parentNode !== acts) acts.appendChild(el);
    });
    [...document.querySelectorAll('.tp-acts .tp-status')].forEach(function (n) { n.remove(); });
    acts.style.display = '';
  }
  enhanceSoon();
}

/* ROUND 340: 导出完整输出为 txt —— 日志框可选中复制，这个按钮负责落盘便于发社区 */
function bindLogExport() {
  const be = document.getElementById('logExport');
  if (!be || be.__bound) return;
  be.__bound = true;
  be.addEventListener('click', async function () {
    const text = (document.getElementById('log') || {}).textContent || '';
    if (!String(text).trim()) { setStatus('输出还是空的', 'warn'); return; }
    be.disabled = true;
    try {
      const r = await api('/api/writelog', { text: text });
      if (r && r.ok) {
        setStatus('已导出：' + r.path, 'ok');
        try { await api('/api/open', { what: 'path', path: r.path }); } catch (e) {}
      } else {
        setStatus('导出失败：' + ((r && r.error) || '未知错误'), 'bad');
      }
    } catch (e) {
      setStatus('导出失败：' + (e && e.message ? e.message : e), 'bad');
    } finally { be.disabled = false; }
  });
}

/* ROUND 400: 工具路径徽标统一口径。
   以前三处各写各的（初始渲染 / 行内 onchange / toolstate 异步刷新），
   映射行的「未设置」会被 toolstate 刷新覆盖成「未安装」，于是每次切工具都闪一下。
   现在一个函数管全套：
   - dump_out：已设置 / 默认（看填没填）
   - 映射类（uasset_mapping / fmodel_mapping）：已选择 / 未设置（看选没选 .usmap）
   - 其它可执行/目录：已安装 / 未安装（看文件在不在） */
const TP_SEL_KEYS = { uasset_mapping: 1, fmodel_mapping: 1 };
function tpBadge(k, cur, exists) {
  const val = String(cur == null ? '' : cur).trim();
  if (k === 'dump_out') return val ? { t: '已设置', ok: true } : { t: '默认', ok: false };
  if (TP_SEL_KEYS[k]) return val ? { t: '已选择', ok: true } : { t: '未设置', ok: false };
  return exists ? { t: '已安装', ok: true } : { t: '未安装', ok: false };
}
function tpPaintBadge(b, k, cur, exists) {
  if (!b) return;
  const s = tpBadge(k, cur, exists);
  if (b.textContent !== s.t) b.textContent = s.t;
  const cls = 'tp-badge ' + (s.ok ? 'ok' : 'bad');
  if (b.className !== cls) b.className = cls;
}

/* ROUND 403: 徽标统一重绘 —— 面板值可能是后到的（设置/历史异步回填），徽标必须跟着值走 */
function tpRefreshBadges() {
  const box = document.getElementById('params');
  if (!box) return;
  const stt = window.__tiToolState || {};
  box.querySelectorAll('[id^="tp_badge_"]').forEach(function (b) {
    const k = b.id.slice(9);
    const inp = document.getElementById('tp_' + k);
    const cur = inp ? String(inp.value || '') : '';
    tpPaintBadge(b, k, cur, !!(stt[k] && stt[k].exists));
  });
}
window.tpRefreshBadges = tpRefreshBadges;
/* 900ms 心跳：只在「工具路径」面板存在时干活，离开即空转 */
if (!window.__tpBadgeTick) {
  window.__tpBadgeTick = setInterval(function () {
    if (document.getElementById('params')) { try { tpRefreshBadges(); } catch (e) {} }
  }, 900);
}

async function renderToolPanel(m) {
  const fields = TP_FIELDS[m.id] || [];
  $('#title').textContent = '工具路径';
  $('#desc').textContent = m.desc || '';
  const box = $('#params');
  /* ROUND 767: DUMP 把静态 #run/#stop/#status 搬进了 #params 内的 .tp-acts；
     切到别的工具面板时 box.innerHTML='' 会把三颗按钮一起销毁——先搬回 .actions */
  try { placeActions(null); } catch (e0) {}
  box.innerHTML = '';
  const rb = $R('#run');
  if (rb) rb.disabled = true;
  const sb0 = $R('#stop');
  if (sb0) sb0.disabled = true;

  /* ROUND 316: 全部走内存缓存；异步部分在渲染完之后静默刷新徽标（不动布局） */
  const st = window.__tiToolState || {};
  const _savedCfg = window.__tiCfg || {};
  setTimeout(function () {
    api('/api/toolstate', {}).then(function (r0) {
      window.__tiToolState = (r0 && r0.state) || {};
      document.querySelectorAll('[id^="tp_badge_"]').forEach(function (b) {
        const k = b.id.slice(9);
        const cur = (document.getElementById('tp_' + k) || {}).value || '';
        const ok = !!(window.__tiToolState[k] && window.__tiToolState[k].exists);
        tpPaintBadge(b, k, cur, ok);
      });
      try { tpRefreshBadges(); } catch (e) {}
    }).catch(function () {});
  }, 120);
  const wrap = document.createElement('div');
  wrap.className = 'tp-wrap';
  box.appendChild(wrap);

  /* ROUND 188: DUMP 用顶部那一个「输出目录」，面板内不再重复 */
  /* ROUND 317b: #outbar 已在 selectModule 的 pageOut 里定好，这里不再动 */
  if (m.id === 'dump') {
    bindTextOut();
    /* ROUND 189: DUMP 的 mapping 产出目录是「固定工作目录」，跨重启保留 */
    const _to = $('#textOut');
    if (_to) {
      /* ROUND 190: 留空时默认用设置里的「Mappings 文件夹」——dump 产物与 mapping 放一起 */
      const _mapDir = (_savedCfg.mapping_dir || '').trim();
      const _en = (window.I18N && I18N.lang && I18N.lang() === 'en');
      _to.placeholder = _en ? 'Empty = the default output folder in Settings' : '留空 = 设置中的默认输出目录';
      _to.value = (window.__tiCfg && window.__tiCfg.mapping_dir) || _savedCfg.mapping_dir || '';
      _to.dispatchEvent(new Event('input', { bubbles: true }));
      if (!_to.dataset.dumpbound) {
        _to.dataset.dumpbound = '1';
        const _saveDumpOut = () => api('/api/settings', { dump_outdir: ($('#textOut').value || '').trim() }).catch(() => {});
        bindOutPin();
        _to.addEventListener('change', () => { /* ROUND 334: dump 跟随 mapping_dir，不再写 dump_outdir */ });
        const _pick = $('#textOutPick');
        if (_pick) _pick.addEventListener('click', () => setTimeout(_saveDumpOut, 900));
      }
    }
  }

  function rowFor(f) {
    const cur = (st[f.k] && st[f.k].path) || (_savedCfg[f.k] || '');
    try { window.__tpSaved = window.__tpSaved || {}; window.__tpSaved[f.k] = cur; } catch (e) {}
    const exists = !!(st[f.k] && st[f.k].exists);
    const row = document.createElement('label');
    row.className = 'tp-row';
    if (f.ue) {
      /* ROUND 377: UE 版本下拉（含「自动识别」）+ 一个「识别」按钮 */
      const ueCur = String((_savedCfg && _savedCfg.fmodel_ue) || '');
      /* ROUND 378: 与 FModel 的 GAME_UE* 枚举对齐（UE5.0–5.7 + UE4.0–4.27） */
      const opts = [''];
      for (let m = 7; m >= 0; m--) opts.push('5.' + m);
      for (let m = 27; m >= 0; m--) opts.push('4.' + m);
      row.innerHTML =
        '<span class="tp-label">' + esc(f.label) + '</span>' +
        '<select class="tp-in" id="tp_' + f.k + '">' +
        opts.map((v) => '<option value="' + v + '"' + (v === ueCur ? ' selected' : '') + '>' +
          (v ? v : '自动识别') + '</option>').join('') +
        '</select>' +
        '<button class="btn ghost tp-ue-detect" type="button" title="从 FModel 已记录的配置里读回版本">读取 FModel</button>';
      wrap.appendChild(row);
      const sel = row.querySelector('select');
      try { enhanceSelect(sel); } catch (e) {}
      sel.addEventListener('change', () => {
        const v = sel.value;
        try { if (window.__tiCfg) window.__tiCfg.fmodel_ue = v; } catch (e) {}
        api('/api/settings', { fmodel_ue: v }).catch(() => {});
        setStatus(v ? ('UE ' + v) : '自动识别', 'ok');
      });
      const db = row.querySelector('.tp-ue-detect');
      if (db) db.onclick = async () => {
        const game = (($('#game') || {}).value || '').trim();
        if (!game) { setStatus('先填游戏目录', 'bad'); return; }
        db.disabled = true; const oldTxt = db.textContent; db.textContent = '识别中…';
        const r = await api('/api/fmodel_detect', { dir: game }).catch((e) => ({ ok: false, error: String(e) }));
        db.disabled = false; db.textContent = oldTxt;
        if (r && r.ok && r.ue) {
          sel.value = r.ue;
          try { enhanceSelect(sel); } catch (e) {}
          try { if (window.__tiCfg) window.__tiCfg.fmodel_ue = r.ue; } catch (e) {}
          api('/api/settings', { fmodel_ue: r.ue }).catch(() => {});
          setStatus('已读取：UE ' + r.ue, 'ok');
        } else {
          setStatus((r && r.error) || '请先手动选一次', 'bad');
        }
      };
      return;
    }
    row.innerHTML =
      '<span class="tp-label">' + esc(f.label) + '</span>' +
      '<input class="tp-in" id="tp_' + f.k + '" data-pick="' + esc(f.pick || 'file') + '" spellcheck="false" title="可直接 Ctrl+V 粘贴路径，也可以把文件拖进来" placeholder="' + esc(f.ph || '') + '" value="' + esc(cur) + '">' +
      (f.pick === 'none' ? '' :
        (function () {
          const b0 = tpBadge(f.k, cur, exists);
          return '<span class="tp-badge ' + (b0.ok ? 'ok' : 'bad') + '" id="tp_badge_' + f.k + '">' + b0.t + '</span>';
        })() +
        '<button class="btn ghost tp-pick" type="button">选择</button>');
    wrap.appendChild(row);
    const inp = row.querySelector('.tp-in');
    const bad = row.querySelector('.tp-badge');
    inp.onchange = async () => {
      await tpSave(f.k, inp.value.trim());
      const r = await api('/api/toolstate', {}).catch(() => null);
      const s2 = (r && r.state) || {};
      if (s2[f.k]) {
        tpPaintBadge(bad, f.k, inp.value, !!s2[f.k].exists);
      }
    };
    const mkHist = () => {
      const dls = 'dl_' + f.k;
      let dl = document.getElementById(dls);
      if (!dl) { dl = document.createElement('datalist'); dl.id = dls; row.appendChild(dl); }
      const cur2 = (inp.value || '').trim();
      const vals = toolHistRead(f.k).slice();
      if (cur2 && vals.indexOf(cur2) < 0) vals.unshift(cur2);
      dl.innerHTML = vals.map((v) => '<option value="' + esc(v) + '"></option>').join('');
      // ROUND 27: 工具路径也不再挂原生 datalist / 自动填充 —— 只留自绘下拉
      inp.removeAttribute('list');
      inp.setAttribute('autocomplete', 'off');
      inp.setAttribute('spellcheck', 'false');
    };
    mkHist();
    attachHist(inp, () => { const a = toolHistRead(f.k).slice(); const v = (inp.value || '').trim(); if (v && a.indexOf(v) < 0) a.unshift(v); return a; }, (v) => toolHistDel(f.k, v));
    inp.addEventListener('change', () => { pushToolHist(f.k, inp.value); mkHist(); });
    const _pickBtn = row.querySelector('.tp-pick');
    if (_pickBtn) _pickBtn.onclick = async () => {
      const r = f.pick === 'dir'
        ? await api('/api/pick', { dry: false }).catch(() => null)
        : await api('/api/pickfile', { filter: TP_FILTER[f.pick] }).catch(() => null);
      const got = r && r.path;
      if (!got) return;
      inp.value = got;
      pushToolHist(f.k, got);
      mkHist();
      await tpSave(f.k, got);
      tpPaintBadge(bad, f.k, got, true);
    };
    return row;
  }

  fields.forEach(rowFor);
  setTimeout(() => paintSelectEmptiness(box), 0);

  // ---- 快速切换 .usmap（仅 uasset / fmodel；dump 不做 mapping 选择，用户 m17340）----
  if (m.id === 'uasset' || m.id === 'fmodel') {
    const mapKey = m.id === 'uasset' ? 'uasset_mapping' : (m.id === 'fmodel' ? 'fmodel_mapping' : 'dump_mapping');
    const dirKey = m.id === 'uasset' ? 'uasset_mapping_dir' : (m.id === 'fmodel' ? 'fmodel_mapping_dir' : 'mapping_dir');
    const cfg = (await api('/api/settings').catch(() => null)) || {};
    const curDir = (cfg && cfg.settings && (cfg.settings[dirKey] || cfg.settings.mapping_dir)) || '';
    const row = document.createElement('div');
    row.className = 'tp-row';
    row.innerHTML = '<span class="tp-label">快速换 mapping</span>' +
      '<select class="tp-in" id="tp_mapsel" style="flex:1 1 auto;min-width:0;max-width:100%"><option value="">（未选 .usmap）</option></select>' +
      '<button class="btn ghost" id="tp_mapreload" type="button" title="重新扫描映射目录">刷新</button>';
    wrap.appendChild(row);

    /* ROUND 769: FModel 的 UE 版本 与 快速换 mapping 同一排 */
    if (m.id === 'fmodel') {
      const ueRow = Array.from(wrap.querySelectorAll('.tp-row')).find(function (rr) { return rr.querySelector('#tp_fmodel_ue'); });
      if (ueRow) {
        row.dataset.multiSel = '1';
        const reloadB = row.querySelector('#tp_mapreload');
        const lab2 = document.createElement('span');
        lab2.className = 'tp-label';
        lab2.textContent = 'UE 版本';
        lab2.style.flex = '0 0 auto';
        lab2.style.width = 'auto';
        row.insertBefore(lab2, reloadB);
        Array.from(ueRow.children).forEach(function (k) {
          if (k.tagName === 'SPAN' && k.classList.contains('tp-label')) return;
          row.insertBefore(k, reloadB);
        });
        ueRow.remove();
      }
    }

    const dirInp = row.querySelector('#tp_mapdir');
    const pickBtn = row.querySelector('#tp_mapdir_pick');
    const sel = row.querySelector('#tp_mapsel');
    /* ROUND 314: 先用上次的目录列表把 option 填好，避免面板先空后满的一把抽搐 */
    try {
      const _mk = 'ti-maplist:' + (dirKey || 'mapping_dir');
      const _cached = JSON.parse(localStorage.getItem(_mk) || 'null');
      if (_cached && _cached.length) {
        const _curMap0 = (st[mapKey] && st[mapKey].path) || ((cfg.settings || {})[mapKey] || '');
        sel.innerHTML = '<option value="">（未选 .usmap）</option>' + _cached.map(function (f) {
          const full = curDir.replace(/[\\/]+$/, '') + '\\' + f.replace(/\//g, '\\');
          return '<option value="' + esc(full) + '">' + esc(f) + '</option>';
        }).join('');
        if (_curMap0) {
          const hit0 = Array.from(sel.options).find(function (o) { return o.value.toLowerCase() === _curMap0.toLowerCase(); });
          if (hit0) sel.value = hit0.value;
        }
      }
    } catch (e0) {}
    /* ROUND 310: 行刚插进去就变成自绘下拉，不能等后面的心跳/遍历 */
    if (sel && typeof enhanceSelect === 'function') { try { enhanceSelect(sel); } catch (e) {} }

    /* ROUND 112: 拖进来的 .usmap 直接加进「快速换 mapping」并选中 */
    window.__addMapOption = (full) => {
      if (!full) return;
      const hit = Array.from(sel.options).find((o) => o.value.toLowerCase() === full.toLowerCase());
      if (!hit) {
        const o = document.createElement('option');
        o.value = full;
        o.textContent = full.split(/[\\/]/).pop() + '（拖入）';
        sel.appendChild(o);
      }
      sel.value = full;
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    };

    async function loadMaps(dir) {
      if (!dir) { sel.innerHTML = '<option value="">（未选 .usmap）</option>'; return; }
      const r = await api('/api/listdir', { dir: dir, ext: 'usmap' }).catch(() => null);
      const files = (r && r.files) || [];
      try { localStorage.setItem('ti-maplist:' + (dirKey || 'mapping_dir'), JSON.stringify(files)); } catch (e9) {}
      const curMap = (st[mapKey] && st[mapKey].path) || ((cfg.settings || {})[mapKey] || '');
      sel.innerHTML = '<option value="">（未选 .usmap）</option>' +
        files.map((f) => {
          const full = dir.replace(/[\\/]+$/, '') + '\\' + f.replace(/\//g, '\\');
          return '<option value="' + esc(full) + '">' + esc(f) + '</option>';
        }).join('');
      if (curMap) {
        const hit = Array.from(sel.options).find((o) => o.value.toLowerCase() === curMap.toLowerCase());
        if (hit) sel.value = hit.value;
      }
      if (r && r.ok === false) setStatus(locErr(r.error) || '目录读取失败');
      /* ROUND 155: 下拉选中后把值同步到上面的 Mapping 行（含刚打开面板时的回填） */
      const mi2 = document.getElementById('tp_' + mapKey);
      const mb2 = document.getElementById('tp_badge_' + mapKey);
      if (mi2 && sel.value && mi2.value !== sel.value) mi2.value = sel.value;
      if (mb2) tpPaintBadge(mb2, mapKey, sel.value, true);
      /* ROUND 310: 重建 option 后把自绘按钮的文案同步回去 */
      if (typeof sel.__tiSync === 'function') { try { sel.__tiSync(); } catch (e) {} }
    }
    deferHeavy(function () { loadMaps(curDir); }, 340);
    const _reloadBtn = row.querySelector('#tp_mapreload');
    if (_reloadBtn) _reloadBtn.onclick = async () => {
      const cfg2 = (await api('/api/settings').catch(() => null)) || {};
      const d2 = (cfg2.settings && (cfg2.settings[dirKey] || cfg2.settings.mapping_dir)) || '';
      await loadMaps(d2 || curDir);
      setStatus('已刷新 mapping 列表', 'ok');
    };

    if (dirInp) dirInp.onchange = async () => {
      const d = dirInp.value.trim();
      await api('/api/settings', { [dirKey]: d, mapping_dir: d }).catch(() => {});
      loadMaps(d);
    };
    if (pickBtn) pickBtn.onclick = async () => {
      const r = await api('/api/pick', {}).catch(() => null);
      if (!r || !r.path) return;
      if (dirInp) dirInp.value = r.path;
      await api('/api/settings', { [dirKey]: r.path, mapping_dir: r.path }).catch(() => {});
      loadMaps(r.path);
    };
    sel.onchange = async () => {
      /* ROUND 153: 换 mapping 立刻回填上面的 Mapping 行并刷新徽标 */
      const mapKey = (m.id === 'uasset') ? 'uasset_mapping' : 'fmodel_mapping';
      const mi = document.getElementById('tp_' + mapKey);
      const mb = document.getElementById('tp_badge_' + mapKey);
      if (mi) {
        mi.value = sel.value || '';
        try { await tpSave(mapKey, mi.value.trim()); } catch (e) {}
        if (mb) tpPaintBadge(mb, mapKey, sel.value, true);
        setStatus(sel.value ? ('已切换 mapping：' + sel.value.split(/[\\/]/).pop()) : 'mapping 已清空', 'ok');
      }
      pushToolHist(mapKey, sel.value || '');
    };
    async () => {
      const v = sel.value;
      if (!v) return;
      await tpSave(mapKey, v);
      setStatus('已选映射：' + v.split('\\').pop());
    };
  }

  // ---- ROUND 769: UE 版本 与 快速换 mapping 同一排（资产查看） ----
  if (m.id === 'uasset') {
    const mapRow = Array.from(wrap.querySelectorAll('.tp-row')).find(function (rr) { return rr.querySelector('#tp_mapsel'); });
    if (mapRow) {
      const reloadB = mapRow.querySelector('#tp_mapreload');
      const lab2 = document.createElement('span');
      lab2.className = 'tp-label';
      lab2.textContent = 'UE 版本';
      lab2.style.flex = '0 0 auto';
      lab2.style.width = 'auto';
      const vsel = document.createElement('select');
      vsel.className = 'tp-in';
      vsel.id = 'tp_uagver';
      vsel.style.flex = '0 0 96px';
      vsel.style.width = '96px';
      vsel.innerHTML = '<option value="">（读取中…）</option>';
      mapRow.insertBefore(lab2, reloadB);
      mapRow.insertBefore(vsel, reloadB);
      mapRow.dataset.multiSel = '1';
      const loadUagVer = async () => {
        const r = await api('/api/uag', {}).catch(() => null);
        if (!r || !r.ok) { setStatus((r && r.error) || '读取 UAssetGUI 版本失败', 'bad'); return; }
        const vs = (r.versions || []).filter(v => v && v !== 'Unknown');
        vsel.innerHTML = vs.map(v => '<option value="' + esc(v) + '">' + esc(v) + '</option>').join('');
        const cur = r.version || '';
        if (cur && !vs.includes(cur)) { const o = document.createElement('option'); o.value = o.textContent = cur; vsel.appendChild(o); }
        if (cur) vsel.value = cur;
        if (typeof enhanceSelect === 'function' && vsel.dataset.enh !== '1') { try { enhanceSelect(vsel); } catch (e) {} }
        if (vsel.__tiSync) { try { vsel.__tiSync(); } catch (e) {} }
        if (vsel.__tiBtn) { try { vsel.__tiBtn.style.flex = '0 0 auto'; } catch (e) {} }
      };
      loadUagVer();
      vsel.onchange = async () => {
        const r = await api('/api/uag', { version: vsel.value }).catch(() => null);
        if (r && r.ok) setStatus('已切换 UAssetGUI 版本：' + r.version, 'ok');
        else setStatus('切换失败，' + ((r && r.error) || '未知错误'), 'bad');
      };
    }
  }

  // ---- ROUND 382: JSON <-> uasset 快速转换（走 tools/uassetconv 里的 UAssetAPI） ----
  if (m.id === 'uasset') {
    const preRows = Array.from(wrap.children);   /* ROUND 384: 工具路径那几行，切到转换页要整片藏起来 */
    /* ROUND 385: 输出行只留一个、放最上面（单文件和批量共用） */
    const r2 = document.createElement('div');
    r2.className = 'tp-row';
    r2.innerHTML = '<span class="tp-label">输出到</span>' +
      '<input class="tp-in" id="j2u_dst" type="text" placeholder="留空 = 与源文件同目录；批量时 = 源目录下的 _uasset">' +
      '<button class="btn ghost" id="j2u_dstPick" type="button">另存为</button>';
    wrap.appendChild(r2);
    const r1 = document.createElement('div');
    r1.className = 'tp-row';
    r1.innerHTML = '<span class="tp-label">JSON ⇄ uasset</span>' +
      '<input class="tp-in" id="j2u_src" data-pick="file" spellcheck="false" type="text" placeholder="源文件：.json 或 .uasset（也可直接把文件拖进窗口）">' +
      '<button class="btn ghost" id="j2u_srcPick" type="button">选择</button>';
    wrap.appendChild(r1);
    const r3 = document.createElement('div');
    r3.className = 'tp-row';
    r3.innerHTML = '<span class="tp-label">转换</span>' +
      '<button class="btn" id="j2u_tojson" type="button">导出 JSON</button>' +
      '<button class="btn" id="j2u_fromjson" type="button">生成 uasset</button>' +
      '<span class="tp-status" id="j2u_st">就绪</span>';
    wrap.appendChild(r3);

    const S = r1.querySelector('#j2u_src');
    const D = r2.querySelector('#j2u_dst');
    const ST = r3.querySelector('#j2u_st');
    const guessDst = () => {
      const s = (S.value || '').trim();
      if (!s) return '';
      const base = s.replace(/\.(uasset|json)$/i, '');
      return base + (/\.json$/i.test(s) ? '.uasset' : '.json');
    };
    const mapVal = () => {
      const el = document.getElementById('tp_uasset_mapping');
      const q = document.getElementById('tp_mapsel');
      return ((el && el.value) || (q && q.value) || '').trim();
    };
    const setSt = (t, c) => { ST.textContent = window.RT ? RT(t) : t; ST.className = 'tp-status' + (c ? ' ' + c : ''); };

    r1.querySelector('#j2u_srcPick').onclick = async () => {
      const r = await api('/api/pickfile', { filter: 'JSON / uasset (*.json;*.uasset)|*.json;*.uasset|所有文件 (*.*)|*.*' }).catch(() => null);
      if (r && r.path) {
        S.value = r.path;
        if (!(D.value || '').trim()) D.value = guessDst();
        setSt('已选择：' + r.path.split(/[\\/]/).pop());
      }
    };
    r2.querySelector('#j2u_dstPick').onclick = async () => {
      const isJson = /\.json$/i.test((S.value || '').trim());
      const name = (S.value || '').trim() ? guessDst().split(/[\\/]/).pop() : (isJson ? 'out.uasset' : 'out.json');
      const r = await api('/api/picksave', { filter: isJson ? 'uasset (*.uasset)|*.uasset|所有文件 (*.*)|*.*' : 'JSON (*.json)|*.json|所有文件 (*.*)|*.*', name: name }).catch(() => null);
      if (r && r.path) { D.value = r.path; setSt('输出：' + r.path.split(/[\\/]/).pop()); }
    };

    const runConv = async (mode) => {
      const src = (S.value || '').trim();
      if (!src) { setSt('先选一个源文件', 'bad'); return; }
      setSt(mode === 'tojson' ? '正在导出 JSON…' : '正在生成 uasset…');
      appendLog(['$ uassetconv ' + mode + ' ' + src]);
      const r = await api('/api/uasset_conv', {
        mode: mode,
        src: src,
        dst: (D.value || '').trim(),
        mapping: mapVal(),
        ue: (window.__tiCfg && window.__tiCfg.fmodel_ue) || ''
      }).catch((e) => ({ ok: false, error: String(e) }));
      if (r && r.log) appendLog(String(r.log).split(/\r?\n/));
      if (r && r.ok) {
        appendLog(['完成：' + r.dst + '  ' + (r.size || 0) + ' B' + (r.uexp ? '（+ ' + r.uexp + ' B .uexp）' : '')]);
        D.value = r.dst;
        setSt(mode === 'tojson' ? '已导出 JSON' : '已生成 uasset', 'ok');
        if (mode === 'fromjson') {
          const rb = document.getElementById('assetRefresh');
          if (rb) { try { rb.click(); } catch (e0) {} }
        }
      } else {
        appendLog(['失败：' + ((r && (r.error || r.log)) || '未知错误')]);
        setSt('转换失败', 'bad');
      }
    };
    r3.querySelector('#j2u_tojson').onclick = () => runConv('tojson');
    r3.querySelector('#j2u_fromjson').onclick = () => runConv('fromjson');

    /* ---- ROUND 383: 批量 JSON -> uasset（保持子目录结构） ---- */
    const r4 = document.createElement('div');
    r4.className = 'tp-row';
    r4.innerHTML = '<span class="tp-label">批量</span>' +
      '<input class="tp-in" id="j2u_bsrc" data-pick="dir" spellcheck="false" type="text" placeholder="源目录：里面所有 .json 都会转（保留子目录层级）">' +
      '<button class="btn ghost" id="j2u_bsrcPick" type="button">选择</button>';
    wrap.appendChild(r4);
    const r6 = document.createElement('div');
    r6.className = 'tp-row';
    r6.innerHTML = '<span class="tp-label">批量</span>' +
      '<button class="btn" id="j2u_batch" type="button">批量转换</button>' +
      '<span class="tp-status" id="j2u_bst">就绪</span>';
    wrap.appendChild(r6);

    const BS = r4.querySelector('#j2u_bsrc');
    const BD = D;                                  /* ROUND 385: 批量与单文件共用上面那一个「输出到」 */
    const BST = r6.querySelector('#j2u_bst');
    const setBst = (t, c) => { BST.textContent = window.RT ? RT(t) : t; BST.className = 'tp-status' + (c ? ' ' + c : ''); };
    r4.querySelector('#j2u_bsrcPick').onclick = async () => {
      const r = await api('/api/pick', {}).catch(() => null);
      if (r && r.path) { BS.value = r.path; setBst('源目录：' + r.path.split(/[\\/]/).filter(Boolean).pop()); }
    };
    r6.querySelector('#j2u_batch').onclick = async () => {
      const src = (BS.value || '').trim();
      if (!src) { setBst('先选一个源目录', 'bad'); return; }
      setBst('正在批量转换…');
      appendLog(['$ uassetconv batch ' + src]);
      const r = await api('/api/uasset_batch', {
        src: src,
        /* 共用同一个「输出到」：填的是文件路径就取它的目录 */
        dst: (() => {
          const v = (BD.value || '').trim();
          if (!v) return '';
          return /\.(uasset|json)$/i.test(v) ? v.replace(/[\\/][^\\/]*$/, '') : v;
        })(),
        mapping: mapVal(),
        ue: (window.__tiCfg && window.__tiCfg.fmodel_ue) || ''
      }).catch((e) => ({ ok: false, error: String(e) }));
      if (!r || !r.ok) { setBst((r && r.error) || '批量失败', 'bad'); appendLog(['失败：' + ((r && r.error) || '未知错误')]); return; }
      appendLog(['共 ' + (r.count || 0) + ' 个 .json，开始转换…']);
      setBst('转换中 0/' + (r.count || 0));
      let since = 0, done = false;
      for (let i = 0; i < 3600 && !done; i++) {
        const j = await api('/api/log?id=' + encodeURIComponent(r.id) + '&since=' + since).catch(() => null);
        if (j && j.lines && j.lines.length) {
          appendLog(j.lines);
          since += j.lines.length;
          const last = j.lines[j.lines.length - 1] || '';
          const mm = /^\[(\d+)\/(\d+)\]/.exec(last);
          if (mm) setBst('转换中 ' + mm[1] + '/' + mm[2]);
        }
        done = !!(j && j.done);
        if (!done) await new Promise((z) => setTimeout(z, 400));
      }
      setBst('批量完成', 'ok');
      const rb = document.getElementById('assetRefresh');
      if (rb) { try { rb.click(); } catch (e0) {} }
    };
    /* 蓝图字节码交给 KissE，普通 JSON 转换仍由原面板负责。 */
    const j2uRows = [r1, r2, r3, r4, r6];
    /* ROUND 384b: 这一排（启动 / 打开程序目录）在 renderToolPanel 尾部才插进 DOM，
       所以每次切换都现查，别在初始化时抓一次 */
    const actsNow = () => {
      const list = document.querySelectorAll('.tp-acts, .actions');
      for (let i = 0; i < list.length; i++) {
        if ((list[i].textContent || '').indexOf('打开程序目录') >= 0) return list[i];
      }
      return null;
    };
    let curUTab = 'browse';
    const applyUTab = (key, silent) => {
      if (curMod !== 'uasset' || !wrap.isConnected) return;
      curUTab = key;
      const conv = key === 'conv';
      const kisse = key === 'kisse';
      curTask = kisse ? 'kisse' : conv ? 'conv' : 'launch_uasset';
      window.tiLocalization?.asset(kisse);
      paintRunState();
      const actsEl = actsNow();
      /* ROUND 386c: 面板标题/说明也跟着页切换，别让浏览页的说明留在转换页 */
      const tEl = document.getElementById('title');
      const dEl = document.getElementById('desc');
      if (!applyUTab._ori) {
        applyUTab._ori = { t: tEl ? tEl.textContent : '工具路径', d: dEl ? dEl.textContent : '' };
      }
      if (tEl) tEl.textContent = kisse ? 'KissE' : conv ? 'JSON ⇄ uasset 转换' : applyUTab._ori.t;
      if (dEl) {
        dEl.textContent = kisse ? '抽取蓝图显示文本，回写前用 UAssetGUI 校验 Unicode 字节码并备份原资产。' : conv
          ? '把 .json 转成 .uasset，也可以反向导出；整目录批量时按原样保留子目录层级。只支持 UAssetGUI 导出的 .json（FModel 导出的数组格式转不了）。'
          : applyUTab._ori.d;
      }
      preRows.forEach((el) => { if (el) el.style.display = conv || kisse ? 'none' : ''; });
      j2uRows.forEach((el) => { if (el) el.style.display = conv ? '' : 'none'; });
      ['assetbox', 'locresbox'].forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.style.display = conv || kisse ? 'none' : '';
      });
      if (actsEl) actsEl.style.display = conv || kisse ? 'none' : '';
      const sub = document.getElementById('subnav');
      if (sub) {
        sub.querySelectorAll('button[data-utab]').forEach((b) => {
          b.classList.toggle('on', b.getAttribute('data-utab') === key);
        });
      }
      try { localStorage.setItem('ti-uasset-tab', key); } catch (e) {}
      try { if (typeof repaintAllBands === 'function') repaintAllBands(); } catch (e) {}
      /* ROUND 387: 和 PAK 子标签一样弹一下功能框（首次渲染与静默重放不播） */
      if (!silent && !applyUTab._first) {
        try { tabPop(); } catch (e) {}
      }
      applyUTab._first = false;
    };
    const subEl = document.getElementById('subnav');
    if (subEl) {
      subEl.innerHTML =
        '<button type="button" data-utab="browse">资产浏览</button>' +
        '<button type="button" data-utab="kisse">KissE</button>' +
        '<button type="button" data-utab="conv">JSON ⇄ uasset</button>';
      subEl.querySelectorAll('button[data-utab]').forEach((b) => {
        b.onclick = () => applyUTab(b.getAttribute('data-utab'));
      });
    }
    let savedTab = 'browse';
    try { savedTab = localStorage.getItem('ti-uasset-tab') || 'browse'; } catch (e) {}
    applyUTab(['conv','kisse'].includes(savedTab) ? savedTab : 'browse', true);
    /* 尾部那一排是 renderToolPanel 最后才插进 DOM 的，等它出现后再按当前页重放一次 */
    setTimeout(() => { try { applyUTab(curUTab, true); } catch (e) {} }, 0);
    setTimeout(() => { try { applyUTab(curUTab, true); } catch (e) {} }, 260);

    /* 拖进来的文件：源框填好后自动补一个输出名 */
    S.addEventListener('change', () => {
      if (!(D.value || '').trim()) D.value = guessDst();
    });
  }

  // ---- DUMP：注入前等待秒数 ----
  if (m.id === 'dump') {
    const cfg2 = (await api('/api/settings').catch(() => null)) || {};
    const w = (cfg2 && cfg2.settings && cfg2.settings.dump_wait) || '';
    const row = document.createElement('div');
    row.className = 'tp-row';
    row.innerHTML = '<span class="tp-label">注入前等待（秒）</span>' +
      '<input class="tp-in" id="tp_wait" type="number" min="0" max="60" step="1" placeholder="0 = 选完立刻注入" value="' + esc(w) + '">';
    wrap.appendChild(row);
    row.querySelector('#tp_wait').onchange = () => {
      const v = String(Math.max(0, Math.min(60, parseInt(row.querySelector('#tp_wait').value || '0', 10) || 0)));
      row.querySelector('#tp_wait').value = v;
      api('/api/settings', { dump_wait: v }).catch(() => {});
    };
  }


  const acts = document.createElement('div');
  acts.className = 'tp-acts';
  wrap.appendChild(acts);

  /* ROUND 519: 记住 DUMP 选中的目标进程 —— 面板重渲染或「刷新」重建下拉后还能接着跑，
     不然第二次点「启动 Dumper」会报「先选目标进程」 */
  function rememberPid(sel) {
    if (!sel || sel.__pidBound) return;
    sel.__pidBound = true;
    sel.addEventListener('change', function () {
      const v = String(sel.value || '');
      if (v) { try { localStorage.setItem('ti-dump-pid', v); } catch (e) {} }
    });
  }

  if (m.id === 'dump') {
    // DUMP：进程列表 + 注入（和「快速换 mapping」完全同一套 sel-btn，刷新时整只控件重建，
    // 不在原位改写 options —— 原位改写时 WebView2 会把旧选项文字残影画在行里，就是那颗"透明文字"）
    const row = document.createElement('div');
    row.className = 'tp-row';
    row.innerHTML = '<span class="tp-label">目标进程</span>' +
      '<select class="tp-in" id="tp_pid"><option value="">点「刷新」列出进程</option></select>' +
      '<button class="btn ghost" type="button" id="tp_refresh">刷新</button>';
    wrap.insertBefore(row, acts);
    /* ROUND 309: 行一插进去就把 select 变成自绘下拉，
       不能等 500ms 心跳——否则刚切过来那一下会看到“只有刷新没有下拉” */
    try {
      const _ps = row.querySelector('#tp_pid');
      if (_ps) { enhanceSelect(_ps); rememberPid(_ps); }
    } catch (e) {}
    row.querySelector('#tp_refresh').onclick = async () => {
      const r = await api('/api/procs', {}).catch(() => null);
      if (!r || !r.procs) return;
      /* ROUND 519: 重建下拉前先记住当前 pid，重建后回填，避免「刷新一次就不能再跑」 */
      const _keep = Number(($('#tp_pid') || {}).value || 0) || Number(localStorage.getItem('ti-dump-pid') || 0);
      const list = r.procs.filter((x) => !/^(conhost|dllhost|svchost|csrss|wininit|services|lsass|smss|fontdrvhost|WmiPrvSE|tasklist)\.exe$/i.test(x.name));
      const fresh = document.createElement('select');
      fresh.className = 'tp-in';
      fresh.id = 'tp_pid';
      fresh.innerHTML = '<option value="">' + ((window.I18N && I18N.lang && I18N.lang() === 'en') ? ('Pick a process (' + list.length + ')') : ('选一个进程（' + list.length + ' 个）')) + '</option>' +
        list.map((x) => '<option value="' + x.pid + '">' + esc(x.name) + '  ·  ' + x.pid + '</option>').join('');
      /* ROUND 298: 旧控件可能已被挪进 #selpool（按 id 全局找），行里也绝不能残留第二个 .sel-btn */
      const oldSel = document.getElementById('tp_pid');
      if (oldSel) {
        const ob = oldSel.nextElementSibling;
        if (ob && ob.classList && ob.classList.contains('sel-btn')) ob.remove();
        oldSel.remove();
      }
      row.querySelectorAll('.sel-btn').forEach(function (b) { b.remove(); });
      row.insertBefore(fresh, row.querySelector('#tp_refresh'));
      enhanceSelect(fresh);
      rememberPid(fresh);
      if (_keep && fresh.querySelector('option[value="' + _keep + '"]')) {
        fresh.value = String(_keep);
        fresh.dispatchEvent(new Event('change', { bubbles: true }));
      }
      setStatus('已列出 ' + list.length + ' 个进程');
    };

    /* ROUND 305: DUMP 面板不再提供「注入 DLL」—— 直接注入 Dumper-7.dll 会让 UE5.7 崩溃，
       统一走 Launcher 等价流程（注入并跟踪） */
    const inj = null;
    if (inj) {
    acts.appendChild(inj);
    inj.onclick = async () => {
      const pid = Number(($('#tp_pid') || {}).value || 0);
      const dll = ($('#tp_dumper_dll') || {}).value || '';
  const out = (($('#textOut') || {}).value || '').trim();
      if (!pid) { setStatus('先选目标进程', 'bad'); return; }
      if (!dll) { setStatus('先填 Dumper-7.dll 路径', 'bad'); return; }
      setStatus('注入中…');
      const r = await api('/api/inject', { pid, dll }).catch((e) => ({ ok: false, error: String(e) }));
      appendLog(['$ inject ' + dll + ' -> pid ' + pid, JSON.stringify(r)]);
      setStatus(r && r.ok ? '注入完成' : ('注入失败：' + ((r && r.error) || '未知')), r && r.ok ? 'ok' : 'bad');
    };
    }
  }

  const run = document.createElement('button');
  run.className = 'btn primary';
  run.type = 'button';
  run.textContent = m.id === 'dump' ? ((typeof TT === 'function') ? TT('启动 Dumper', 'Launch Dumper') : '启动 Dumper') : '启动';
  if (m.id === 'dump') {
    /* ROUND 305: 唯一入口 —— Launcher 等价流程（写 ini + 预建 IPC + 注入内嵌 DLL + 跟踪进度） */
    run.title = (typeof TT === 'function')
      ? TT('按 Dumper-7-Launcher 的方式：写 ini、预建 IPC、注入工具箱内置的 Dumper-7.dll 并跟踪进度（直接注入会崩游戏，所以统一走这套）', 'Launcher-equivalent flow: write ini, prepare IPC, inject the bundled Dumper-7.dll and stream progress')
      : '';
    run.onclick = null;
  }

  /* ROUND 140: UE5.7 上 DLL 注入会让游戏 EXCEPTION_ACCESS_VIOLATION 0x0，
     官方 launcher 是 GUI 且有自己的 IPC，这里直接给个打开入口 */
  const _SEP_DUMP_DISABLED = 0;
  if (false) {
    const _lz = document.createElement('button');
    _lz.className = 'btn ghost';
    _lz.type = 'button';
    _lz.textContent = (typeof TT === 'function') ? TT('打开 Dumper-7 Launcher', 'Open Dumper-7 Launcher') : '打开 Dumper-7 Launcher';
    _lz.title = (typeof TT === 'function') ? TT('Dumper-7.dll 直接注入会让部分 UE5.7 游戏崩溃，用官方 Launcher 更稳', 'Injecting Dumper-7.dll crashes some UE5.7 builds; the official launcher is safer') : '';
    _lz.onclick = () => {
      const exe = (CATALOG.vars && CATALOG.vars.dumper_launcher) || 'F:/模型/Dumper-7-Launcher.exe';
      api('/api/open', { what: 'path', path: exe }).then((r) => {
        if (r && r.ok) setStatus((typeof TT === 'function') ? TT('已打开 Dumper-7 Launcher', 'Dumper-7 Launcher opened') : '已打开', 'ok');
        else setStatus(((typeof TT === 'function') ? TT('打开失败：', 'Open failed: ') : '打开失败：') + ((r && r.error) || ''), 'err');
      }).catch((e) => setStatus('打开失败：' + e.message, 'err'));
    };
    run.__lz = _lz;  /* 等 run 先挂到 acts 再插，否则 parentNode 还是 null */
    const _d7 = document.createElement('button');
    _d7.className = 'btn primary';
    _d7.type = 'button';
    _d7.textContent = (typeof TT === 'function') ? TT('注入并跟踪', 'Inject & track') : '注入并跟踪';
    _d7.title = (typeof TT === 'function')
      ? TT('复刻 Launcher 流程：预建 IPC、写 ini、注入内嵌 DLL，进度直接打到输出框', 'Launcher-equivalent: prepare IPC, write ini, inject the embedded DLL, stream progress')
      : '';
    _d7.onclick = () => startDump7();
    run.__d7 = _d7;
  }
  /* ROUND 537: DUMP 不再另造一颗匿名「启动 Dumper」——直接复用页面里那颗静态 #run，
     fixDumpRun 会把它搬进 .tp-acts 并绑好 startDump7。之前首帧 tp-acts + .actions 各一颗，看着像两颗按钮。 */
  if (m.id === 'dump') {
    const _staticRun = document.getElementById('run');
    if (_staticRun && _staticRun !== run) acts.appendChild(_staticRun);
  } else {
    acts.appendChild(run);
  }
  if (m.id === 'dump') {
    run.onclick = () => startDump7();
    const _sr = document.getElementById('run');
    if (_sr) _sr.onclick = () => startDump7();
  }
  if (run.__lz) acts.appendChild(run.__lz);
  if (run.__d7) acts.appendChild(run.__d7);
  run.onclick = async () => {
    const key = (fields[0] || {}).k;
    let exe = ($('#tp_' + key) || {}).value || (window.__tpSaved || {})[key] || '';
    if (m.id === 'dump') exe = ($('#tp_dumper') || {}).value || (window.__tpSaved || {}).dumper || '';
    if (!exe) { setStatus('先设置程序路径', 'bad'); return; }
    if (m.id === 'fmodel') {
      /* ROUND 153: 先把游戏目录 / mapping / AES 写进 FModel 设置，否则它不会生效 */
      const game = ($('#game') || {}).value ? $('#game').value.trim() : '';
      const map = (($('#tp_fmodel_mapping') || {}).value || '').trim();
      const aes = (($('#tp_fmodel_aes') || {}).value || '').trim();
      const _out = (($('#textOut') || {}).value || '').trim();
      const ue = (($('#tp_fmodel_ue') || {}).value || '').trim();
      const pr = await api('/api/fmodel_prep', { game, mapping: map, aes, out: _out, ue }).catch((e) => ({ ok: false, error: String(e) }));
      if (pr && pr.ok) {
        appendLog(['$ fmodel prep -> ' + ((pr.changed && pr.changed.length) ? pr.changed.join(', ') : '无变化')]);
        if (pr.closed) appendLog(['   已关闭正在运行的 FModel（否则它退出时会覆盖这些设置）']);
        if (pr.game) appendLog(['   game: ' + pr.game]);
        if (pr.note) appendLog(['   ' + pr.note]);
        if (pr.ue) appendLog(['   UE 版本: ' + pr.ue + (pr.ueSource ? '（' + pr.ueSource + '）' : '')]);
      } else {
        setStatus('FModel 设置写入失败：' + ((pr && pr.error) || '未知'), 'bad');
        return;
      }
    }
    const r = await api('/api/launch', { exe }).catch((e) => ({ ok: false, error: String(e) }));
    if (r && r.ok) { setStatus('已启动'); appendLog(['$ ' + exe]); }
    else setStatus('启动失败：' + ((r && r.error) || '未知'), 'bad');
  };

  /* ROUND 305b: 通用 run.onclick（启动程序）会把 DUMP 的绑定覆盖掉，
     这里在它之后重新固定：按钮文案 + Launcher 等价流程 */
  if (m.id === 'dump') {
    run.textContent = (typeof TT === 'function') ? TT('启动 Dumper', 'Launch Dumper') : '启动 Dumper';
    run.onclick = () => startDump7();
  }

  const open = document.createElement('button');
  open.className = 'btn ghost';
  open.type = 'button';
  open.textContent = '打开程序目录';
  acts.appendChild(open);
  open.onclick = async () => {
    const key = m.id === 'dump' ? 'dumper' : (fields[0] || {}).k;
    const exe = ($('#tp_' + key) || {}).value || (window.__tpSaved || {})[key] || '';
    if (!exe) { setStatus('先设置程序路径', 'bad'); return; }
    await api('/api/launch', { exe: 'explorer.exe', params: {} }).catch(() => null);
    const dir = exe.replace(/[\\\/][^\\\/]+$/, '');
    await fetch('/api/launch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ exe: dir }) }).catch(() => null);
  };

  /* ROUND 116: 把整行 .actions 搬进按钮区（只搬 #status 会在重渲染时丢失） */
  placeActions(acts);
  try { enhanceClear(document); } catch (e) {}
}


/* ROUND 28: 空值 select 的占位文字要跟主题走（否则粉/白主题下是死黑的系统色） */
function paintSelectEmptiness(root) {
  try {
    (root || document).querySelectorAll('select').forEach((s) => {
      const empty = !s.value;
      if (empty) s.setAttribute('data-empty', '1'); else s.removeAttribute('data-empty');
    });
  } catch (e) {}
}

/* ROUND 134: 「开始」按钮按功能命名（解包/打包/导出/扫描…） */
const RUN_LABELS = {
  /* ROUND 305: DUMP 只留一个动作（Launcher 等价流程）。
     runLabelNow() 用 (curMod+':'+curTask||'') → 'dump:'；runKey() 用 (curTask||'-') → 'dump:-' */
  'dump': ['启动 Dumper', 'Launch Dumper'],
  'dump:': ['启动 Dumper', 'Launch Dumper'],
  'dump:-': ['启动 Dumper', 'Launch Dumper'],
  'dump:dump': ['启动 Dumper', 'Launch Dumper'],
  'keys:file': ['扫描', 'Scan'],
  'keys:code': ['扫描', 'Scan'],
  'keys:mem': ['扫描', 'Scan'],
  'keys:text': ['扫描', 'Scan'],
  'keys:dpapi': ['解密', 'Decrypt'],
  'keys:verify': ['校验', 'Verify'],
  'text:pak_locres': ['检查', 'Check'],
  'text:loc_export': ['导出', 'Export'],
  'text:loc_import': ['导入', 'Import'],
  'text:loc_build': ['生成', 'Build'],
  'text:text_scan': ['定位', 'Locate'],
  'text:text_font': ['转换', 'Convert'],
  'sig:sig_list': ['列出', 'List'],
  'sig:sig_auto': ['部署', 'Deploy'],
  'sig:sig_build': ['生成', 'Build'],
  'sig:sig_uninstall': ['卸载', 'Remove'],
  'sig:sig_clean': ['清理', 'Clean'],
  'pak:pak_ue4_unpack': ['解包', 'Unpack'],
  'pak:pak_ue4_pack': ['打包', 'Pack'],
  'pak:pak_io_unpack': ['解包', 'Unpack'],
  'pak:pak_io_pack': ['打包', 'Pack']
};

function runLabelNow() {
  const pair = RUN_LABELS[(curMod || '') + ':' + (curTask || '')];
  const en = !!(window.I18N && I18N.lang && I18N.lang() === 'en');
  if (pair) return en ? pair[1] : pair[0];
  return en ? 'Start' : '开始';
}

/* ROUND 305c: DUMP 只有一个动作（Launcher 等价流程）。
   模板层的通用渲染会把按钮叫回「开始」并绑到 runTask，
   这里在每次重绘后统一改回来。 */
/* ROUND 306: 切工具不丢当前面板的选择（TP_FIELDS 的输入值 + 目标进程）。
   返回时按缓存恢复，并重拉一次进程列表把 pid 选回去。 */
function tpCacheKey() { return 'ti-tpstate:' + (curMod || '') + '@' + ((CATALOG.vars || {}).app || ''); }

function tpCacheSave() {
  try {
    const o = { fields: {}, pid: '', dll: '' };
    document.querySelectorAll('[id^="tp_"]').forEach(function (el) {
      if (!el.id || el.id === 'tp_pid' || el.id === 'tp_refresh') return;
      if (el.tagName === 'SELECT') return;
      if (el.type === 'checkbox') { o.fields[el.id] = el.checked ? 1 : 0; return; }
      o.fields[el.id] = el.value;
    });
    const sel = document.getElementById('tp_pid');
    if (sel && sel.value) o.pid = sel.value;
    /* ROUND 310: 把下拉里已有的进程快照也存下，回来时直接用快照重建（不再发请求） */
    if (sel && sel.options.length > 1) {
      o.opts = Array.prototype.slice.call(sel.options, 0, 600).map(function (op) { return [op.value, op.textContent]; });
    }
    localStorage.setItem(tpCacheKey(), JSON.stringify(o));
  } catch (e) {}
}

async function tpCacheRestore() {
  let o = null;
  try { o = JSON.parse(localStorage.getItem(tpCacheKey()) || 'null'); } catch (e) { o = null; }
  if (!o) return;
  Object.keys(o.fields || {}).forEach(function (id) {
    const el = document.getElementById(id);
    if (!el) return;
    if (el.type === 'checkbox') el.checked = !!o.fields[id];
    else if (el.tagName !== 'SELECT') el.value = o.fields[id];
  });
  const sel = document.getElementById('tp_pid');
  /* ROUND 310: 不再自动刷新进程列表（用户明确不要）——用上次的快照重建 */
  if (sel && o.pid && sel.options.length <= 1 && o.opts && o.opts.length > 1) {
    try {
      sel.innerHTML = o.opts.map(function (pair) {
        return '<option value="' + esc(pair[0]) + '">' + esc(pair[1]) + '</option>';
      }).join('');
      if ([...sel.options].some(function (op) { return op.value === String(o.pid); })) sel.value = String(o.pid);
      if (typeof sel.__tiSync === 'function') { try { sel.__tiSync(); } catch (e) {} }
      try { sel.dispatchEvent(new Event('change')); } catch (e6) {}
    } catch (e7) {}
    return;
  }
  if (sel && o.pid && sel.options.length <= 1) {
    try {
      /* ROUND 308b: /api/procs 是 POST，返回的是 r.procs（不是 list） */
      const r = await api('/api/procs', {});
      const list = ((r && r.procs) || []).filter(function (x) {
        return !/^(conhost|dllhost|svchost|csrss|wininit|services|lsass|smss|fontdrvhost|WmiPrvSE|tasklist)\.exe$/i.test(x.name);
      });
      if (list.length) {
        sel.innerHTML = '<option value="">' + ((window.I18N && I18N.lang && I18N.lang() === 'en') ? ('Pick a process (' + list.length + ')') : ('选一个进程（' + list.length + ' 个）')) + '</option>' +
          list.map(function (x) { return '<option value="' + x.pid + '">' + esc(x.name) + '  ·  ' + x.pid + '</option>'; }).join('');
        if ([...sel.options].some(function (op) { return op.value === String(o.pid); })) sel.value = String(o.pid);
        const b = sel.__tiBtn;
        if (b && b.isConnected) {
          const op = sel.options[sel.selectedIndex];
          b.textContent = op ? op.textContent : '';
          b.classList.toggle('empty', !sel.value);
          b.setAttribute('aria-label', op ? op.textContent : '');
        }
        const sync = sel.__tiSync;
        if (typeof sync === 'function') sync();
        try { sel.dispatchEvent(new Event('change')); } catch (e4) {}
        /* 最后一道保险：直接把可见那个 .sel-btn 的文案同步成当前选项 */
        try {
          const vis = document.querySelector('.sel-btn');
          const op2 = sel.options[sel.selectedIndex];
          if (vis && op2) {
            vis.textContent = op2.textContent;
            vis.classList.toggle('empty', !sel.value);
          }
        } catch (e5) {}
        try { paintSelectEmptiness(document); } catch (e3) {}
      }
    } catch (e) {}
  }
}

function fixDumpRun() {
  if (typeof curMod === 'undefined' || curMod !== 'dump') return;
  const el = $R('#run');
  if (!el) return;
  const label = (typeof TT === 'function') ? TT('启动 Dumper', 'Launch Dumper') : '启动 Dumper';
  if (el.textContent !== label) el.textContent = label;
  if (el.__dumpBound !== 1) {
    el.__dumpBound = 1;
    el.onclick = function () { if (typeof startDump7 === 'function') startDump7(); };
  }
  /* ROUND 305g: 工具面板会把共用 .actions 里的按钮隐掉（它们原本给任务面板用），
     DUMP 走的是工具面板，这里把它们重新显示出来 */
  /* ROUND 334: 工具面板里已有 .tp-acts 行，把真正绑定的 run/stop/status 搬进去，
     并删掉重复的匿名「启动 Dumper」按钮（之前会同时出现两个） */
  const _acts = document.querySelector('.actions');
  const _tpActs = document.querySelector('.tp-acts');
  if (_tpActs) {
    [..._tpActs.querySelectorAll('button')].forEach(function (b) {
      if (!b.id && /启动\s*Dumper|Launch Dumper/i.test(b.textContent || '')) b.remove();
    });
    /* 顺序固定为：启动 Dumper / 停止 / 状态 / 打开程序目录 */
    const _stopEl = $R('#stop');
    const _stEl = $R('#status');
    [..._tpActs.querySelectorAll('.tp-status')].forEach(function (n) { n.remove(); });
    _tpActs.insertBefore(el, _tpActs.firstChild);
    if (_stopEl) _tpActs.insertBefore(_stopEl, el.nextSibling);
    const _afterStop = _stopEl ? _stopEl.nextSibling : el.nextSibling;
    if (_stEl) _tpActs.insertBefore(_stEl, _afterStop);
    _tpActs.style.display = 'flex';
    if (_acts) _acts.style.display = 'none';
  } else if (_acts && _acts.style.display === 'none') {
    _acts.style.display = 'flex';
  }
  [el, $R('#stop'), $R('#status')].forEach(function (b) {
    if (b && b.style.display === 'none') b.style.display = '';
  });

  /* ROUND 335: 工具面板路径不会调 fillDirParams，这里直接把输出栏变成「映射路径」并跟随 mapping_dir */
  try {
    const _to = document.getElementById('textOut');
    const _lb = document.querySelector('#outbar .field label');
    if (_lb) _lb.textContent = '映射路径';
    if (_to) {
      _to.placeholder = '跟随「设置 → Mappings 文件夹」；也可直接 Ctrl+V 改本次';
      const _md = (window.__tiCfg && window.__tiCfg.mapping_dir) || '';
      if (_md && document.activeElement !== _to && !_to.dataset.touched) _to.value = _md;
    }
  } catch (e) {}

  /* ROUND 305i: 目标进程行的 select 是面板直接生成的，没走 enhanceSelect，
     这里补一次，否则只剩一个隐藏的原生 select、没有自绘下拉 */
  const pidSel = document.getElementById('tp_pid');
  if (pidSel && pidSel.dataset.enh !== '1' && typeof enhanceSelect === 'function') {
    try { enhanceSelect(pidSel); } catch (e) {}
  }

}

/* ROUND 305e: 低频守护 —— DUMP 面板重绘后总能回到 Launcher 等价流程 */
setInterval(function () {
  try {
    if (typeof fixDumpRun === 'function') fixDumpRun();
    if (window.__tiMod !== curMod) {
      window.__tiMod = curMod;
      window.__tiRestoreUntil = Date.now() + 2200;   /* 切过来后 2.2s 内反复恢复，盖过后续重绘 */
    }
    /* ROUND 317c: 不再在心跳里重建列表（会在入场动画中途引起整页重绘） */
  } catch (e) {}
}, 500);

document.addEventListener('input', function (e) { if (e.target && e.target.id && e.target.id.indexOf('tp_') === 0) tpCacheSave(); }, true);
document.addEventListener('change', function (e) { if (e.target && e.target.id && e.target.id.indexOf('tp_') === 0) tpCacheSave(); }, true);

function paintRunLabel() {
  const el = $R('#run');
  if (el) el.textContent = runLabelNow();
  try { fixDumpRun(); } catch (e) {}
}

/* ROUND 534: 面板级元素取值。每个 panel 都有自己的 #run/#stop/#status，
   document.getElementById 只命中文档里第一个 —— 这就是「文本的导出」跑成 DUMP 启动的原因。 */
function paneRoot() {
  const p = document.getElementById('params');
  const panel = p ? p.closest('.panel') : null;
  return panel || document.body;
}
function $R(sel) { try { return paneRoot().querySelector(sel); } catch (e) { return null; } }
function bindPaneRun() {
  const root = paneRoot();
  const isDump = /^dump/i.test(curMod || '');
  const rb = root.querySelector('#run');
  if (rb) rb.onclick = isDump ? startDump7 : runTask;
  const sb = root.querySelector('#stop');
  if (sb) sb.onclick = stopTask;
}

function renderPanel() {
  /* ROUND 116: 从工具面板切回来时，把 .actions 整行放回原处 */
  placeActions(null);
  /* ROUND 700: 跳转卡里藏过这两个按钮，回来时要还原 */
  { const _r = $R('#run'); if (_r) _r.style.display = ''; const _s2 = $R('#stop'); if (_s2) _s2.style.display = ''; }
  bindPaneRun();
  paintRunLabel();

  const t = taskDef();
  if (!t) {
    $('#title').textContent = '—';
    $('#desc').textContent = '这个模块还在路上，先用 01 吧。';
    $('#params').innerHTML = '';
    setTimeout(() => paintRunState(), 0);
    return;
  }
  $('#title').textContent = t.title;
  $('#desc').textContent = t.desc || '';
  /* ROUND 700: 工作流枢纽的跳转卡（点进去才是具体流水线） */
  if (t.jump) {
    const box0 = $('#params');
    box0.innerHTML = '';
    const card = document.createElement('div');
    card.className = 'p wide jump-card';
    card.innerHTML = '<div class="jc-title">' + esc(t.title) + '</div>' +
      '<div class="jc-desc">' + esc(t.desc || '') + '</div>' +
      '<button class="btn primary jc-go" type="button">进入 ' + esc(t.nav || t.title) + ' \u2192</button>';
    box0.appendChild(card);
    const rb0 = $R('#run'); if (rb0) { rb0.disabled = true; rb0.style.display = 'none'; }
    const sb0 = $R('#stop'); if (sb0) { sb0.disabled = true; sb0.style.display = 'none'; }
    const go = card.querySelector('.jc-go');
    if (go) go.onclick = function () { selectModule(t.jump); };
    setStatus('就绪');
    return;
  }
  { const rb2 = $R('#run'); if (rb2) rb2.disabled = true; const sb2 = $R('#stop'); if (sb2) sb2.disabled = true; }
  const box = $('#params');
  box.innerHTML = '';
  if (t.soon) {
    const note = document.createElement('div');
    note.className = 'p wide';
    note.innerHTML = '<label>状态</label><div class="soon-note">开发中 · 先走 UE4 通道</div>';
    box.appendChild(note);
    const rb = $R('#run');
    if (rb) rb.disabled = true;
    setStatus('开发中');
    return;
  }
  { const rb = $R('#run'); if (rb) rb.disabled = false; }
  const modDef = moduleById(curMod) || {};
  (t.params || []).forEach((p) => {
    if (p.id === 'dir' && modDef.dir && !(curMod === 'keys' && curTask === 'mem')) return;   // 顶部已有「资产目录」，面板不再重复（扫内存除外：要能改 dump 目录）
    if (p.type === 'proc') {
      /* ROUND 800: 进程选择（转储内存等）——复用 /api/procs 的游戏进程列表 */
      const d = document.createElement('div');
      d.className = 'p';
      d.innerHTML = '<label>' + esc(p.label || '进程') + '</label>' +
        '<div class="p-row">' +
        '<select id="p_' + p.id + '" class="mini-inp"><option value="">选择游戏进程</option></select>' +
        '<button class="mini" type="button" data-proc-refresh="1">刷新</button>' +
        '</div>';
      box.appendChild(d);
      const sel = d.querySelector('select');
      try { enhanceAllSelects(document); } catch (e) {}
      fillProcSelect(sel);
      return;
    }
    if (p.type === 'check') {
      const l = document.createElement('label');
      l.className = 'chk sw-row';
      /* ROUND 126: 开关状态按「工具+子功能+参数」记住，切走再回来不会自己关掉 */
      const _ck = 'ti-chk:' + curMod + ':' + t.id + ':' + p.id;
      const _on = (localStorage.getItem(_ck) === '1');
      l.innerHTML = '<span>' + esc(p.label) + '</span>' +
        '<button class="sw" type="button" role="switch" aria-checked="' + (_on ? 'true' : 'false') + '" id="p_' + p.id + '"><i></i></button>';
      box.appendChild(l);
      const sw = l.querySelector('.sw');
      sw.onclick = () => {
        const nv = sw.getAttribute('aria-checked') !== 'true';
        sw.setAttribute('aria-checked', nv ? 'true' : 'false');
        swAnim(sw, nv);
        try { localStorage.setItem(_ck, nv ? '1' : '0'); } catch (e) {}
      };
      return;
    }
    const d = document.createElement('div');
    d.className = 'p' + (p.wide ? ' wide' : '');
    /* ROUND 105: 目录类参数不接文件拖入（像 outdir 这种 id 以 dir 结尾的自动判成目录） */
    /* ROUND 124b: 文件类再按占位符里的扩展名细分，好让「选择」对话框带上正确过滤器 */
    const _ext = (((p.ph || '') + ' ' + (p.label || '')).match(/\.(locres|csv|usmap|dll|pak|ttf|otf|ttc|uasset|umap)\b/i) || [])[1];
    /* ROUND 129: aes 是 32 位 hex 数据，不是文件，别给它「选择」 */
    const _isFileId = /^(pak|exe|dll|usmap|csv|locres|locs|new)$/i.test(p.id);
    const _isArea = p.type === 'textarea';
    /* ROUND 126: 只有真·文件/目录参数才算 pick 目标；偏移、数量这类纯文本参数不该出现「选择」 */
    const _pick = _isArea ? 'none' : (p.pick || (/dir$/i.test(p.id) ? 'dir'
      : (_ext ? _ext.toLowerCase() : (_isFileId ? 'file' : 'none'))));
    /* ROUND 124: 除拖入外，再给一个「选择」按钮（有人更习惯点着选） */
    /* ROUND 127: 目录参数也给「选择」（弹选目录）；「输出 xxx」这种输出文件路径不给，留空即可 */
    /* ROUND 129: 目录 -> 选文件夹；输出 xxx -> 另存为；其它文件 -> 选文件 */
    const _isOut = /^输出/.test((p.label || '').trim());
    /* ROUND 145: 输出 CSV 不给按钮 —— 留空时后端自动落到同目录同名 .csv */
    const _canBrowse = !_isArea && _pick !== 'none' && !(p.id === 'csv' && _isOut);
    const _field = _isArea
      ? '<textarea id="p_' + p.id + '" class="tp-in" rows="' + (p.rows || 4) + '" spellcheck="false" style="width:100%;min-height:92px;resize:vertical" placeholder="' + esc(p.ph || '') + '"></textarea>'
      : '<input id="p_' + p.id + '" data-pick="' + esc(_pick) + '" spellcheck="false" placeholder="' + esc(p.ph || '') + '">';
    d.innerHTML = '<label>' + esc(p.label) + '</label>' +
      '<div class="p-row">' +
      _field +
      (_canBrowse ? '<button class="mini" type="button" data-browse="p_' + p.id + '"' + (_isOut ? ' data-out="1"' : '') + '>' + (_isOut ? '另存为' : '选择') + '</button>' : '') +
      '</div>';
    box.appendChild(d);
  });
  (t.params || []).forEach((p) => {
    const el = document.getElementById('p_' + p.id);
    if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) {
      if (el.tagName === 'INPUT') attachHistory(curMod, t.id, p.id, el);
      /* ROUND 153: 参数值按「工具+子功能+参数」记住，切走再回来不会丢 */
      const _pk = 'ti-pv:' + curMod + ':' + t.id + ':' + p.id;
      if (!el.value) {
        const _v = localStorage.getItem(_pk);
        if (_v) el.value = _v;
      }
      el.addEventListener('input', () => { try { localStorage.setItem(_pk, el.value); } catch (e) {} });
      el.addEventListener('change', () => { try { localStorage.setItem(_pk, el.value); } catch (e) {} });
    }
  });
  (t.params || []).forEach((p) => {
    if (p.id !== 'out' && p.id !== 'csv') return;
    const el = document.getElementById('p_' + p.id);
    if (el && !el.getAttribute('placeholder')) el.setAttribute('placeholder', '留空 = 设置中的默认输出目录');
  });
  if (curMod === 'utoc' && t.id === 'utoc_aes') {
    const _pd = document.getElementById('p_paksdir');
    if (_pd && !_pd.value.trim()) {
      const _pv = localStorage.getItem('utoc:paks') || '';
      if (_pv) _pd.value = _pv;
    }
  }
  if (curMod === 'utoc' && t.id === 'utoc_assets') {
    const _box = document.getElementById('params');
    if (_box && !document.getElementById('utocAssetsInfo')) {
      const _info = document.createElement('div');
      _info.id = 'utocAssetsInfo';
      _info.className = 'p wide';
      _info.style.cssText = 'background:rgba(0,0,0,.03);border:1px solid rgba(0,0,0,.08);border-radius:10px;padding:10px 12px;margin-bottom:10px;line-height:1.8';
      _info.textContent = '正在检查 usmap / AES…';
      _box.insertBefore(_info, _box.firstChild);
    }
    deferHeavy(function () { utocAssetsInfo(); }, 100);
  }
  if (curMod === 'utoc' && t.id === 'utoc_usmap') {
    const _ex = document.getElementById('p_exe');
    if (_ex && !_ex.value.trim()) {
      const _ev = localStorage.getItem('utoc:shipping') || '';
      if (_ev) _ex.value = _ev;
    }
  }
  if (curMod === 'utoc' && t.id === 'utoc_unpack') {
    const _sd = document.getElementById('p_srcdir');
    if (_sd && !_sd.value.trim()) {
      const _pv = localStorage.getItem('utoc:paks') || '';
      if (_pv) _sd.value = _pv;
    }
    const _o = document.getElementById('p_out');
    if (_o && utocOutIsAuto(_o.value)) {
      const _d = utocDefaultOut();
      if (_d) _o.value = _d;
    }
    const _ae = document.getElementById('p_aes');
    if (_ae) {
      const _av = localStorage.getItem('utoc:aes') || '';
      if (/^[0-9a-f]{64}$/i.test(_av)) {
        if (!_ae.value.trim()) _ae.value = _av.toUpperCase();
      } else if (_av === 'none') {
        _ae.value = '';
        _ae.placeholder = '没有 AES 加密，无需填写';
      }
    }
  }
  if (curMod === 'utoc' && t.id === 'utoc_font') {
    const _sd = document.getElementById('p_srcdir');
    if (_sd && !_sd.value.trim()) _sd.value = utocSavedWork();
    const _ft = document.getElementById('p_font');
    if (_ft && !_ft.value.trim()) {
      const _app = String(VARS.app || '').replace(/[\\/]+$/, '');
      if (_app) _ft.value = _app + '\\tools\\FONT\\xiawuxiheixinban.ttf';
    }
  }
  if (curMod === 'utoc' && t.id === 'utoc_loc_export') {
    const _sd = document.getElementById('p_srcdir');
    if (_sd && !_sd.value.trim()) _sd.value = utocOriginalUnpack();
  }
  if (curMod === 'utoc' && t.id === 'utoc_text_scan') {
    const _d = document.getElementById('p_dir');
    if (_d && !_d.value.trim()) _d.value = utocDefaultOut();
    const _wk = document.getElementById('p_work');
    if (_wk && !_wk.value.trim()) _wk.value = utocSavedWork();
  }
  if (curMod === 'utoc' && (t.id === 'utoc_loc_import' || t.id === 'utoc_loc_pack')) {
    const _d = document.getElementById('p_dir');
    if (_d && !_d.value.trim()) _d.value = utocDefaultOut();
    const _wk = document.getElementById('p_work');
    if (_wk && !_wk.value.trim()) _wk.value = utocSavedWork();
  }
  if (curMod === 'utoc' && t.id === 'utoc_pak_fontloc') {
    const _sd = document.getElementById('p_srcdir');
    if (_sd && !_sd.value.trim()) _sd.value = utocSavedWork();
    const _pk = document.getElementById('p_paks');
    if (_pk && !_pk.value.trim()) {
      let _pv = '';
      try { _pv = localStorage.getItem('utoc:paks') || ''; } catch (e) {}
      if (_pv) _pk.value = _pv;
    }
  }
  if (curMod === 'utoc' && t.id === 'utoc_repack') {
    const _sd = document.getElementById('p_srcdir');
    if (_sd && !_sd.value.trim()) _sd.value = utocSavedWork();
    const _pk = document.getElementById('p_paks');
    if (_pk && !_pk.value.trim()) {
      let _pv = '';
      try { _pv = localStorage.getItem('utoc:paks') || ''; } catch (e) {}
      if (_pv) _pk.value = _pv;
    }
    const _ae = document.getElementById('p_aes');
    if (_ae) {
      const _av = localStorage.getItem('utoc:aes') || '';
      if (/^[0-9a-f]{64}$/i.test(_av)) {
        if (!_ae.value.trim()) _ae.value = _av.toUpperCase();
      } else if (_av === 'none') {
        _ae.value = '';
        _ae.placeholder = '没有 AES 加密，无需填写';
      }
    }
  }
  if (curMod === 'utoc' && t.id === 'utoc_unpack') {
    const _wk = document.getElementById('p_work');
    if (_wk && !_wk.value.trim()) _wk.value = utocSavedWork();
  }
  if (t.id === 'verify' && state.aeskeys && state.aeskeys[0] && $('#p_key')) {
    $('#p_key').value = state.aeskeys[0].key;
  }
  const pk = $('#p_pak');
  if (pk) {
    pk.addEventListener('change', () => { if (pk.value.trim()) previewPak(pk.value.trim()); });
  }
  const pa = $('#p_aes');
  if (pa) pa.addEventListener('change', () => { if (pk && pk.value.trim()) previewPak(pk.value.trim()); });
  /* ROUND 94: 切回这个工具时，把它自己的输出/状态/按钮还原 */
  setTimeout(() => paintRunState(), 0);
  restoreGamePersist();
  try { enhanceClear(document); } catch (e) {}
}

/* ROUND 800: 「进程」参数（type=prod→proc）填充：/api/procs 里的游戏进程 */
function fillProcSelect(sel) {
  if (!sel) return Promise.resolve();
  const btn = sel.parentNode && sel.parentNode.querySelector('[data-proc-refresh]');
  const run = async () => {
    const old = sel.value;
    if (btn) btn.disabled = true;
    try {
      const r = await api('/api/procs', {});
      const games = (r.procs || []).filter(x => x.game || /shipping|deluded|^unrealeditor|^ue4editor/i.test(x.name));
      sel.replaceChildren(new Option('选择游戏进程', ''));
      for (const g of games) {
        const text = g.name + '  ·  PID ' + g.pid + (g.title ? '  ·  ' + g.title : '');
        sel.add(new Option(text, String(g.pid)));
      }
      const pick = (old && games.find(x => String(x.pid) === old))
        || games.find(x => /shipping/i.test(x.name + ' ' + (x.title || '')))
        || games.find(x => /deluded/i.test(x.name + ' ' + (x.title || '')))
        || games[0];
      sel.value = pick ? String(pick.pid) : '';
      if (sel.__tiSync) sel.__tiSync();
      if (btn && !games.length) btn.textContent = '没找到游戏';
    } catch (e) {
      if (btn) btn.textContent = '刷新';
    } finally { if (btn) btn.disabled = false; }
  };
  if (btn) btn.onclick = run;
  return run();
}

function collect() {
  if (window.__rememberOut) { const _t = document.getElementById('textOut'); if (_t && _t.value.trim()) window.__rememberOut(_t.value); }
  const t = taskDef();
  const out = {};
  if (!t) return out;
  const modDef = moduleById(curMod) || {};
  (t.params || []).forEach((p) => {
    const el = $('#p_' + p.id);
    if (!el) {
      if (p.id === 'dir' && modDef.dir) {         // 用顶部那条目录
        const g = $('#game'); const v = g ? g.value.trim() : '';
        if (v) out.dir = v;
      }
      return;
    }
    if (p.type === 'check') out[p.id] = el.getAttribute('aria-checked') === 'true';
    else if (el.value.trim()) {
      /* 多行输入（如 FModel 字体路径）用换行分隔，提交前统一成 ; 传给脚本 */
      out[p.id] = (p.type === 'textarea' ? el.value.replace(/\r?\n+/g, ';') : el.value).trim();
    }
  });
  /* ROUND 146: 文本模块顶部「输出目录」优先于任务内的输出目录 */
  if (curMod === 'text' || curMod === 'pak' || curMod === 'fmodel') {
    const to2 = $('#textOut');
    const tv = to2 ? to2.value.trim() : '';
    if (tv) out.outdir = tv;
  }
  /* ROUND 774: PAK locres 检查的 path 参数改从顶部「PAK 路径」取 */
  if (curTask === 'pak_locres') {
    const _pk = document.getElementById('pakPath');
    const _pv = _pk ? _pk.value.trim() : '';
    if (_pv) out.path = _pv;
  }
  return out;
}

/* ---------------- 简介抽屉（右侧滑出） ---------------- */
function openIntro(id) {
  const m = moduleById(id);
  if (!m) return;
  const tasks = m.tasks || [];
  $('#introTitle').textContent = m.name + '  ' + (m.ver || '');
  $('#introSub').textContent = m.sub || '';
  $('#introBody').innerHTML =
    '<p class="idesc">' + esc(m.desc || m.note || '这个工具还在路上。') + '</p>' +
    (m.id === 'workflow' ? '' : (tasks.filter((t) => !t.hidden).length ? '<div class="ilist">' + tasks.filter((t) => !t.hidden).map((t) => '<span>' + esc(t.nav || t.title) + '</span>').join('') + '</div>' : '')) +
    '<div class="istate">' + (m.status === 'ready' ? '可用' : '开发中') + '</div>';
  $('#intro').classList.add('on');
  $('#iscrim').classList.add('on');
}

function closeIntro() {
  $('#intro').classList.remove('on');
  $('#iscrim').classList.remove('on');
}

/* ---------------- 运行 ---------------- */
function paintStatus(k) {
  const st = runOf(k);
  const txt = window.RT ? RT(st.status || '就绪') : (st.status || '就绪');
  const s = $R('#status');
  if (s) {
    s.textContent = txt;   /* ROUND 76: 状态行同样过一遍运行时翻译 */
    s.className = 'status' + (st.cls ? ' ' + st.cls : '');
  }
  /* ROUND 320: 工具面板的状态是 .tp-status（#status 在那里是隐藏的），
     以前只写 #status，所以面板里的「运行中…」永远不走秒数、也不会变「完成」 */
  if (k === runKey()) {
    document.querySelectorAll('.tp-status').forEach(function (sp) { sp.textContent = txt; });
  }
}

/* ROUND 168: 输出框重新设计——增量追加、只在贴底时自动跟随，
   用户往上翻就不会被拽走；有新消息时右下角出现「回到底部」。 */
function logNearBottom(log) {
  return log.scrollTop + log.clientHeight >= log.scrollHeight - 24;
}

function logUpdateJump(log) {
  const btn = document.getElementById('logJump');
  if (!btn) return;
  const far = !!log.textContent && !logNearBottom(log);
  btn.hidden = !far;
}

function logLineSpan(ln) {
  let cls = '';
  if (/\[HIT\]|\[OK\]/i.test(ln)) cls = 'hit';
  else if (/成功|命中|match|✔/i.test(ln)) cls = 'ok';
  else if (/失败|error|错误|exception/i.test(ln)) cls = 'err';
  else if (/^\s*\$|node |powershell /i.test(ln)) cls = 'cmd';
  const sp = document.createElement('span');
  if (cls) sp.className = cls;
  sp.textContent = ln + '\n';
  return sp;
}

/* ROUND 175: 滚动区上下「还有内容」阴影提示 */
const HINT_SEL = ['#log', '#assetList', '#locresList', '.sel-list'].join(', ');

function ensureBands(el) {
  if (el.__bands && el.__bands.top && el.__bands.top.isConnected && el.__bands.bot && el.__bands.bot.isConnected) return el.__bands;
  el.__bands = null;
  const top = document.createElement('div');
  const bot = document.createElement('div');
  top.className = 'hint-band b-top';
  bot.className = 'hint-band b-bottom';
  top.__owner = el; bot.__owner = el;
  document.body.appendChild(top);
  document.body.appendChild(bot);
  el.__bands = { top: top, bot: bot };
  return el.__bands;
}

function paintBands(el) {
  /* ROUND 303: 不再画任何 position:fixed 浮层 —— 阴影直接做进框内（inset box-shadow），
     只存在于元素自己的 padding box 里，天然不可能"跑出来"，元素没了也就跟着没了 */
  if (!el) return;
  if (!el.isConnected) {
    try { el.classList.remove('more-top', 'more-bottom'); } catch (e) {}
    if (el.__bands) {
      try { el.__bands.top.remove(); el.__bands.bot.remove(); } catch (e) {}
      el.__bands = null;
    }
    return;
  }
  const _head = el.id === 'locresList' ? el.querySelector('.locres-head') : null;
  const _clearHint = function () {
    el.classList.remove('more-top', 'more-bottom');
    if (_head) _head.classList.remove('hint-under');
    try { el.style.removeProperty('box-shadow'); } catch (e) { el.style.boxShadow = ''; }
  };
  const r0 = el.getBoundingClientRect();
  if (r0.width < 8 || r0.height < 8 || el.clientHeight < 24) { _clearHint(); return; }
  const sh = el.scrollHeight - el.clientHeight;
  /* 没有可滚内容（含「清空」之后）必须把上一次写进去的 inset 阴影撤掉，
     否则会留下一道贴在空框上的阴影条 */
  if (sh <= 2) { _clearHint(); return; }
  const top = el.scrollTop > 2;
  const bot = (el.scrollTop + el.clientHeight) < (el.scrollHeight - 2);
  el.classList.toggle('more-top', top);
  el.classList.toggle('more-bottom', bot);
  /* ROUND 303b: 直接写 inline box-shadow（内阴影）—— 不参与任何 CSS 权重战，也永远画在框内 */
  const C = 'var(--hint, rgba(16,18,22,.55))';
  const TOP_S = 'inset 0 16px 14px -14px ' + C;
  const BOT_S = 'inset 0 -16px 14px -14px ' + C;
  let shadow = '';
  if (top && bot) shadow = TOP_S + ', ' + BOT_S;
  else if (top) shadow = TOP_S;
  else if (bot) shadow = BOT_S;
  /* ROUND 379: locres 的表头不透明，会盖住列表自身的 inset 顶影 —— 顶影改挂表头底边 */
  if (_head) {
    if (top) _head.classList.add('hint-under');
    else _head.classList.remove('hint-under');
    /* ROUND 379d: locres 表格一列一行都很满，任何渐变/内影都会读成「整表变暗」，
       所以这个列表只用表头下沿那条 2px 细线做提示，列表自身不留任何阴影 */
    shadow = '';
  }
  try {
    if (shadow) el.style.setProperty('box-shadow', shadow, 'important');
    else el.style.removeProperty('box-shadow');
  } catch (e) { el.style.boxShadow = shadow; }
}
function paintScrollHint(el) {
  if (!el) return;
  try { paintBands(el); } catch (e) {}
}

/* ROUND 257: 页面/窗口一滚，hint band 的 fixed 坐标就过期了 —— 统一重算 */
let _bandRAF = 0;
function repaintAllBands() {
  if (_bandRAF) return;
  _bandRAF = requestAnimationFrame(function () {
    _bandRAF = 0;
    /* ROUND 302: 先清扫孤儿浮层 —— 弹层/记录栏关掉后它们的 owner 已不在文档里 */
    document.querySelectorAll('.hint-band').forEach(function (b) {
      var o = b.__owner;
      if (o && !o.isConnected) { try { b.remove(); } catch (e) {} }
    });
    document.querySelectorAll(HINT_SEL).forEach(function (el) {
      if (!el || !el.isConnected) return;
      try { paintBands(el); } catch (e) {}
    });
  });
}
window.addEventListener('scroll', repaintAllBands, { passive: true, capture: true });
window.addEventListener('resize', repaintAllBands, { passive: true });
document.addEventListener('scroll', repaintAllBands, { passive: true, capture: true });

function bindScrollHint(el) {
  if (!el || el.__hintBound) return;
  el.__hintBound = true;
  el.addEventListener('scroll', function () { paintScrollHint(el); }, { passive: true });
  if (window.ResizeObserver) {
    try { new ResizeObserver(function () { paintScrollHint(el); }).observe(el); } catch (e) {}
  }
  setTimeout(function () { paintScrollHint(el); }, 0);
}

/* ROUND 176: 未选中的面板不抢滚轮 —— 鼠标不在「已选中」的框里时，滚轮滚整页 */
const BOX_SEL = '#assetbox, #locresbox, .console-wrap';
function markActiveBox(ev) {
  const box = ev.target && ev.target.closest ? ev.target.closest(BOX_SEL) : null;
  if (!box) return;                     /* ROUND 181: 点框外不取消选中，避免滚一下页面就不能滚框内了 */
  document.querySelectorAll(BOX_SEL + '.sel-active').forEach(function (b) { if (b !== box) b.classList.remove('sel-active'); });
  box.classList.add('sel-active');
}
document.addEventListener('mousedown', markActiveBox, true);
/* ROUND 178: 转发给整页时走平滑滚动，别一格一格硬跳 */
let _smoothTarget = null, _smoothRAF = 0, _smoothMain = null;
function smoothMainScroll(dy) {
  const main = document.querySelector('.main');
  if (!main) return false;
  const max = Math.max(0, main.scrollHeight - main.clientHeight);
  if (_smoothMain !== main) { _smoothMain = main; _smoothTarget = main.scrollTop; }
  /* ROUND 258: 拖过滚动条 / 面板重排后目标值会过期，先对齐再累加，免得第一格「吞掉」 */
  if (!_smoothRAF && (_smoothTarget === null || Math.abs(_smoothTarget - main.scrollTop) > 2)) _smoothTarget = main.scrollTop;
  const want = Math.max(0, Math.min(max, _smoothTarget + dy));
  if (want === _smoothTarget && Math.abs(want - main.scrollTop) < 1) return false;
  _smoothTarget = want;
  if (_smoothRAF) return true;
  const step = function () {
    /* ROUND 805: 拖滚动条期间停掉平滑滚轮，免得残留 RAF 把 scrollTop 拉回原位 */
    if (document.body.classList.contains('sb-dragging')) { _smoothRAF = 0; _smoothTarget = main.scrollTop; return; }
    const diff = _smoothTarget - main.scrollTop;
    if (Math.abs(diff) < 0.7) { main.scrollTop = _smoothTarget; _smoothRAF = 0; return; }
    main.scrollTop += diff * 0.24;
    _smoothRAF = requestAnimationFrame(step);
  };
  _smoothRAF = requestAnimationFrame(step);
  return true;
}

/* ROUND 805: 鼠标按在自绘滚动条上时取消平滑滚动（拖拽期间滚动事件不再受 _smoothTarget 影响） */
function cancelSmoothMainScroll() {
  if (_smoothRAF) { cancelAnimationFrame(_smoothRAF); _smoothRAF = 0; }
  _smoothTarget = null;
}
document.addEventListener('mousedown', function (ev) {
  if (ev.target && ev.target.closest && ev.target.closest('.sb')) cancelSmoothMainScroll();
}, true);
/* ROUND 258: 滚轮「滑不动」的根因是旧逻辑只看 .sel-active —— 一旦框被点过一次就一直算选中，
   框里已经滚到底（或根本没内容可滚）时滚轮被它吃掉又不动，整页也上不去。
   改成按光标底下「这一格还能不能滚」判断：有容器能动就让浏览器滚它，没有就转发给整页。 */
function wheelCanScroll(el, dy) {
  if (!el || el.nodeType !== 1) return false;
  var st;
  try { st = getComputedStyle(el); } catch (e) { return false; }
  var oy = st.overflowY;
  if (oy !== 'auto' && oy !== 'scroll' && oy !== 'overlay') return false;
  if (el.scrollHeight - el.clientHeight <= 2) return false;
  return dy > 0 ? (el.scrollTop + el.clientHeight < el.scrollHeight - 2) : (el.scrollTop > 2);
}
document.addEventListener('wheel', function (ev) {
  if (Math.abs(ev.deltaY) < 1) return;
  var n = ev.target;
  while (n && n !== document.body && n !== document.documentElement) {
    /* ROUND 264: .main 自己由我们平滑驱动（浏览器的「到头再传给父级」在 WebView2 里不可靠，
       内框滚到底后那一下会整格丢掉，表现就是「滑不动」） */
    if (!(n.classList && n.classList.contains('main')) && wheelCanScroll(n, ev.deltaY)) return;
    n = n.parentElement;
  }
  ev.preventDefault(); ev.stopPropagation();
  var step = Math.max(28, Math.abs(ev.deltaY));
  smoothMainScroll(ev.deltaY > 0 ? step : -step);
}, { passive: false, capture: true });
document.addEventListener('scroll', function (ev) {
  if (ev.target && ev.target.classList && ev.target.classList.contains('main') && !_smoothRAF) _smoothTarget = ev.target.scrollTop;
}, true);

function clearStaleHints() {
  var sel = (typeof HINT_SEL === 'string') ? HINT_SEL : '';
  if (!sel) return;
  Array.prototype.forEach.call(document.querySelectorAll('.more-top, .more-bottom'), function (el) {
    if (!el.matches || !el.matches(sel)) el.classList.remove('more-top', 'more-bottom');
  });
}
function hintAllScroll() {
  clearStaleHints();
  document.querySelectorAll(HINT_SEL).forEach(function (el) { bindScrollHint(el); paintScrollHint(el); });
}

/* ROUND 172: 点到哪张卡片，哪张就整体轻轻上浮（视觉聚焦，不拦滚轮） */
const LIFT_SEL = '.console-wrap, #assetbox, #locresbox';

function liftInit() {
  if (window.__liftBound) return;
  window.__liftBound = true;
  document.addEventListener('mousedown', function (e) {
    if (!e.target.closest) return;
    /* ROUND 255: 放大窗口开着时不参与「点击抬起」，否则原面板在模糊背景后面前后位移 */
    if (document.body.classList.contains('zoom-open')) return;
    const hit = e.target.closest(LIFT_SEL);
    document.querySelectorAll('.lifted').forEach(function (el) {
      if (el !== hit) el.classList.remove('lifted');
    });
    if (hit) hit.classList.add('lifted');
  }, true);
}

function watchLog(log) {
  if (!log || log.__watched) return;
  log.__watched = true;
  if (log.__stick === undefined) log.__stick = true;
  log.addEventListener('scroll', function () {
    log.__stick = logNearBottom(log);
    logUpdateJump(log);
  }, { passive: true });
}

function paintLog(k) {
  const log = document.getElementById('log');
  if (!log) return;
  const st = runOf(k);

  watchLog(log);
  if (!log.__init) {
    log.__init = true;
    log.__stick = true;
    log.__n = 0;
    log.__key = k;
  }

  const reset = log.__key !== k || (log.__n || 0) > st.lines.length;
  if (reset) {
    log.textContent = '';
    log.__n = 0;
    log.__key = k;
    log.__stick = true;
  }

  const from = log.__n || 0;
  if (st.lines.length > from) {
    const frag = document.createDocumentFragment();
    for (let i = from; i < st.lines.length; i++) frag.appendChild(logLineSpan(st.lines[i]));
    log.appendChild(frag);
    log.__n = st.lines.length;
    if (log.__stick) log.scrollTop = log.scrollHeight;
  }
  logUpdateJump(log);
  paintScrollHint(log);
}

function logClear() {
  const log = document.getElementById('log');
  if (!log) return;
  log.textContent = '';
  log.__n = 0;
  log.__stick = true;
  logUpdateJump(log);
}

function paintButtons(k) {
  const st = runOf(k);
  const run = $R('#run');
  const stop = $R('#stop');
  if (run) run.disabled = !!st.running;
  if (stop) stop.disabled = !st.running;
}

/* 切模块/重渲染后把当前「工具+子功能」的运行状态重新贴回界面（ROUND 94b: 不能传模块 id） */
function paintRunState(k) {
  TaskMeter.schedule();
  const key = k || runKey();
  paintStatus(key);
  paintLog(key);
  paintButtons(key);
}

function setStatus(text, cls, k) {
  document.querySelectorAll('.tp-status').forEach(function (sp) { sp.textContent = window.RT ? RT(text) : text; });

  const key = k || runKey();
  const st = runOf(key);
  st.status = text;
  st.cls = cls || '';
  if (cls === 'err' || cls === 'bad') TaskMeter.finish(key, 'error', text);
  else if (cls === 'ok') TaskMeter.finish(key, 'done');
  if (key === runKey()) paintStatus(key);
}

function appendLog(lines, k) {
  /* ROUND 74/94: 先过运行时翻译，再存进该模块的缓冲区；正在看这个模块才画到界面 */
  const key = k || runKey();
  TaskMeter.feedProgress(key, lines);
  if (window.RT) lines = lines.map((ln) => RT(ln));
  const st = runOf(key);
  st.lines = st.lines.concat(lines);
  if (st.lines.length > 5000) st.lines = st.lines.slice(-5000);
  if (key === runKey()) paintLog(key);
}

async function poll(key) {
  const st = runOf(key);
  if (!st.id) return;
  /* ROUND 319: 后台不能完全不轮询——否则切去看游戏再回来，进度永远停在「运行中…」。降到 1.5s 一次。 */
  if (window.__tiIdle) {
    const _now = Date.now();
    if (st.__lastPoll && _now - st.__lastPoll < 1500) return;
    st.__lastPoll = _now;
  }
  let r = null;
  const requestedJob = st.id;
  try { r = await api('/api/log?id=' + st.id + '&since=' + st.since); } catch (e) { return; }
  if (st.id !== requestedJob) return;
  if (!r || r.error) {
    st.id = null;
    if (st.running) setStatus('与后台作业失联（已结束）', 'err', key);
    st.running = false;
    if (st.timer) { clearInterval(st.timer); st.timer = null; }
    if (key === runKey()) paintButtons(key);
    return;
  }
  if (r.lines && r.lines.length) {
    st.since += r.lines.length;
    appendLog(r.lines, key);
    try {
      if (String(key || '').indexOf('utoc:') === 0) {
        const _txt = r.lines.join('\n');
        const _km = _txt.match(/AESKEY:\s*([0-9a-fA-F]{64})/);
        if (_km) {
          const _K = _km[1].toUpperCase();
          localStorage.setItem('utoc:aes', _K);
          localStorage.setItem('utoc:aesstate', 'found');
          const _ae = document.getElementById('p_aes');
          if (_ae && !_ae.value.trim()) _ae.value = _K;
        } else if (/没有AES加密|AESENC:\s*none/i.test(_txt)) {
          localStorage.setItem('utoc:aes', 'none');
          localStorage.setItem('utoc:aesstate', 'none');
          const _ae = document.getElementById('p_aes');
          if (_ae) { _ae.value = ''; _ae.placeholder = '没有 AES 加密，无需填写'; }
        } else if (/AESENC:\s*encrypted/i.test(_txt) && /AESKEY:\s*none/i.test(_txt)) {
          localStorage.setItem('utoc:aesstate', 'missing');
          localStorage.removeItem('utoc:aes');
        } else if (/AESENC:\s*unknown/i.test(_txt)) {
          localStorage.setItem('utoc:aesstate', 'unknown');
        }
        if (curTask === 'utoc_assets') { try { utocAssetsInfo(); } catch (e) {} }
      }
    } catch (e) {}
    if (r.lines.some((l) => /\[HIT\]/i.test(l))) refreshState();
  }
  /* ROUND 332: 静默期心跳——长任务不吐字时，输出里也要看得到过程 */
  if (!r.done && st.running) {
    const _now2 = Date.now();
    if (!st.__beat0) st.__beat0 = st.t0 || _now2;
    if (!st.__lastBeat) st.__lastBeat = _now2;
    if (_now2 - st.__lastBeat >= 2000) {
      st.__lastBeat = _now2;
      let _hasMeter = false; try { _hasMeter = (typeof TaskMeter !== 'undefined') && TaskMeter.running(key); } catch (e) {}
      if (!_hasMeter) appendLog(['· 运行中…'], key);
      if (key === runKey()) paintLog(key);
    }
  }
  if (r.done) {
    if (st.timer) { clearInterval(st.timer); st.timer = null; }
    st.running = false;
    st.id = null;
    if (r.rc !== 0) {
      const detail = st.lines.slice(-12).reverse().find(line => /error|failed|失败|异常|错误/i.test(line));
      if (detail) TaskMeter.finish(key, 'error', detail);
    }
    setStatus(r.rc === 0 ? '完成（exit 0）' : '结束，退出码 ' + r.rc, r.rc === 0 ? 'ok' : 'err', key);
    if (key === runKey()) paintButtons(key);
    refreshState();
    /* ROUND 143: refreshState 会重渲染面板、把 #log 换成新的空节点，收尾后补画一次 */
    if (key === runKey()) paintLog(key);
  }
}

async function previewPak(pakPath) {
  const p = (pakPath || ($('#p_pak') && $('#p_pak').value) || '').trim();
  if (!p) return;
  const aes = ($('#p_aes') && $('#p_aes').value.trim()) || '';
  setStatus('读取 pak 信息…', 'run');
  const r = await api('/api/pakpreview', { pak: p, aes });
  if (!r.ok) {
    $('#log').textContent = '[pak] ' + (r.error || '读取失败');
    const _lg0 = $('#log'); if (_lg0) { _lg0.__n = 1; }
    setStatus('pak 读取失败', 'err');
    return;
  }
  const rows = (r.list || '').split('\n').filter((x) => x.trim());
  const bad = /^Error/i.test((r.info || '').trim());
  const head = ['$ repak info ' + p, '', '== pak 头信息 ==', r.info || '(空)', '',
                '== 文件清单 · ' + r.count + ' 条 =='];
  const body = rows.slice(0, 400);
  if (rows.length > 400) body.push('', '… 只显示前 400 行；解包后在目录里看全量');
  $('#log').textContent = '';
  appendLog(head.concat(body));
  const lg = $('#log'); if (lg) lg.scrollTop = 0;
  setStatus(bad ? 'repak 打不开这个 pak（版本/密钥）' : ('pak 已读取 · ' + r.count + ' 个文件'), bad ? 'err' : 'ok');
}

async function runTask() {
  if (!curTask) { setStatus('这个模块还没做', 'err'); return; }
  const key = runKey();
  const st = runOf(key);
  if (st.running) return;
  st.lines = [];
  st.since = 0;
  st.running = true;
  st.status = '运行中…';
  st.cls = 'run';
  TaskMeter.start(key);  /* ROUND 802: keys/sig/workflow 也纳入任务进度条 */
  paintRunState(key);
  const _tparams = collect();
  /* ROUND 800: 带「进程」参数的任务（转储内存）必须先选进程；转储默认输出目录依赖游戏目录 */
  {
    const _td0 = taskDef();
    if (_td0 && (_td0.params || []).some(p => p.type === 'proc' && !_tparams[p.id])) {
      st.running = false;
      setStatus('请先选择进程（点「刷新」列出游戏进程）', 'err', key);
      paintButtons(key);
      return;
    }
    if (curTask === 'dump' && !(_tparams.outdir || '').trim()) {
      const gv = (document.getElementById('game') || {}).value || '';
      if (!gv.trim()) {
        st.running = false;
        setStatus('请先在上方填写游戏目录（或手动填输出目录）', 'err', key);
        paintButtons(key);
        return;
      }
    }
  }
  if (curTask === 'pak_locres' && !_tparams.path) {
    st.running = false;
    setStatus('请先在顶部填写 PAK 路径', 'err', key);
    paintButtons(key);
    return;
  }
  const r = await api('/api/run', { task: curTask, params: _tparams });
  if (!r.ok) {
    st.running = false;
    setStatus('起不来：' + (r.error || '未知错误'), 'err', key);
    paintButtons(key);
    return;
  }
  /* ROUND 145: 命令行由服务端 job.lines[0] 回显，这里不再重复 */
  st.id = r.id;
  st.t0 = Date.now();   /* ROUND 144: since 是「已读行数」偏移，计时改用 t0 */
  if (st.timer) clearInterval(st.timer);
  /* ROUND 101: 轮询的同时刷新「运行中… Ns」，长任务也能看出还活着 */
  st.timer = setInterval(() => {
    const _st = RUNS[key];
    if (_st && _st.running) {
      if ((_st.status || '').indexOf('运行中') === 0) {
        _st.status = '运行中…';
        if (key === runKey()) paintStatus(key);
      }
    }
    poll(key);
  }, 700);
}

/* ROUND 143: 复刻 Dumper-7 Launcher —— 后端 /api/dump7 负责预建 IPC/ini/注入，这里只管把日志接进现有轮询 */
async function startDump7() {
  const key = runKey();
  const st = runOf(key);
  if (st.running) return;
  /* ROUND 519: 面板重渲染 / 进程列表刷新后 #tp_pid 可能被换成只有占位项的控件，
     第二次点「启动 Dumper」就报「先选目标进程」。这里按 选择值 → 上次记住的 pid → 本次 job 的 pid 依次兜底。 */
  let pid = Number(($('#tp_pid') || {}).value || 0);
  if (!pid) pid = Number(localStorage.getItem('ti-dump-pid') || 0);
  if (!pid && st && st.pid) pid = Number(st.pid);
  /* ROUND 305: 不再送外置 dll，后端固定用工具箱内置的 Dumper-7.dll */
  const dll = '';
  if (!pid) { setStatus('先选目标进程', 'bad'); return; }
  if (st) st.pid = pid;
  st.lines = [];
  st.since = 0;
  st.running = true;
  st.status = '运行中…';
  st.cls = 'run';
  TaskMeter.start(key);  /* ROUND 802: DUMP 任务进度条 */
  paintRunState(key);
  /* ROUND 321: 这里原来写了一个不存在的变量 out —— async 函数里直接抛
     ReferenceError，报错被吞掉，UI 就永远卡在「运行中…」、既没秒数也没输出。 */
  const _fallbackOut = (($('#textOut') || {}).value || '').trim()
    || ((window.__cfgNow && (window.__cfgNow.mapping_dir || window.__cfgNow.dump_outdir || window.__cfgNow.outdir)) || '');
  let r = null;
  try {
    r = await api('/api/dump7', { pid, dll, outdir: _fallbackOut });
  } catch (e) {
    r = { ok: false, error: String(e) };
  }
  if (!r || !r.ok) {
    st.running = false;
    setStatus('起不来：' + ((r && r.error) || '未知'), 'err', key);
    paintButtons(key);
    return;
  }
  st.id = r.id;
  st.t0 = Date.now();
  if (st.timer) clearInterval(st.timer);
  st.timer = setInterval(() => {
    const _st = RUNS[key];
    if (_st && _st.running) {
      if ((_st.status || '').indexOf('运行中') === 0) {
        _st.status = '运行中…';
        if (key === runKey()) paintStatus(key);
      }
    }
    poll(key);
  }, 700);
}

async function stopTask() {
  const key = runKey();
  const st = runOf(key);
  if (!st.id) return;
  TaskMeter.finish(key, 'stop');
  await api('/api/stop', { id: st.id });
  setStatus('已发送停止', 'err', key);
}

/* ---------------- 目标 / keys ---------------- */
async function refreshState() {
  state = await api('/api/state');
  if (curMod === 'utoc') {
    /* 汉化流只显示自己的缓存，不能被全局 target 覆盖 */
    let _ug = '';
    let _ue = '';
    let _up = '';
    try {
      _ug = localStorage.getItem('utoc:game') || '';
      _ue = localStorage.getItem('utoc:shipping') || '';
      _up = localStorage.getItem('utoc:paks') || '';
    } catch (e) {}
    if ($('#game')) $('#game').value = _ug;
    if ($('#exe')) $('#exe').textContent = _ue || '—';
    if ($('#pak')) $('#pak').textContent = _up || '—';
  } else {
    $('#game').value = '';   /* ROUND 29: 启动不回填，历史里仍保留（m22365） */
    $('#exe').textContent = state.target.exe || '—';
    $('#pak').textContent = state.target.pak || '—';
  }
  const keys = state.aeskeys || [];
  $('#keycount').textContent = keys.length;
  const _pill = document.getElementById('keyPill');
  if (_pill) _pill.textContent = keys.length ? `AES KEY · ${keys.length}` : 'AES KEY';
  const list = $('#keylist');
  list.innerHTML = keys.map((k, i) => {
    const K = String(k.key || '').toUpperCase();   /* ROUND 377: 展示与复制一律大写 */
    return '<div class="krow"><code title="' + esc(K) + '">' + esc(K) + '</code>' +
      '<span class="kgame">' + esc(k.game || '未标注') + '</span><span>' + esc(k.how || '') + '</span><button data-copy="' + i + '">复制</button></div>';
  }).join('') || '<div class="dim" style="font-size:11.5px">还没有收录，跑一次扫描试试</div>';
  list.querySelectorAll('button[data-copy]').forEach((b) => {
    b.onclick = () => {
      navigator.clipboard.writeText(String(keys[Number(b.dataset.copy)].key || '').toUpperCase());
      b.textContent = '已复制';
      setTimeout(() => (b.textContent = '复制'), 1200);
    };
  });
}

/* ---------- UTOC 汉化流：拖入 exe / 目录后自动找 Shipping.exe 与 Paks ---------- */
function _utocDirOf(p) {
  return String(p || '').replace(/[\\/]+$/, '').replace(/[\\/][^\\/]+$/, '');
}
function _utocRootOf(p) {
  const s = String(p || '').replace(/[\\/]+$/, '');
  let m = /^(.*?)[\\/]Binaries[\\/][^\\/]+$/i.exec(s);
  if (m) return m[1];
  m = /^(.*?)[\\/]Content[\\/][^\\/]+$/i.exec(s);
  if (m) return m[1];
  return s;
}
async function _utocHasFiles(dir, ext) {
  if (!dir) return false;
  const r = await api('/api/listdir', { dir: dir, ext: ext }).catch(() => null);
  return !!(r && r.ok && (r.files || []).length);
}
function utocWorkspaceDir() {
  const app = String((VARS && VARS.app) || '').replace(/[\\/]+$/, '');
  return app ? app + '\\workspace' : '';
}
function utocDefaultOut() {
  let game = '';
  try { game = localStorage.getItem('utoc:game') || ''; } catch (e) {}
  const name = String(game || '').replace(/[\\/]+$/, '').split(/[\\/]/).pop() || '';
  const ws = utocWorkspaceDir();
  if (!ws || !name) return '';
  return ws + '\\' + name;
}
function utocOriginalUnpack() {
  const out = utocDefaultOut();
  if (!out) return '';
  const name = out.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || '';
  return name ? out + '\\' + name : out;
}
function utocDefaultWork() {
  const out = utocDefaultOut();
  return out ? out + '_P' : '';
}
function utocSavedWork() {
  try {
    const pv = localStorage.getItem('ti-pv:utoc:utoc_unpack:work') || '';
    if (pv.trim()) return pv.trim();
    const w = localStorage.getItem('utoc:work') || '';
    if (w.trim()) return w.trim();
  } catch (e) {}
  return utocDefaultWork();
}
let _utocAssetsSeq = 0;
async function utocAssetsInfo() {
  if (curMod !== 'utoc') return;
  const t = taskDef();
  if (!t || t.id !== 'utoc_assets') return;
  const game = (((($('#p_game') || {}).value) || '').trim()) || localStorage.getItem('utoc:game') || '';
  const box = document.getElementById('utocAssetsInfo');
  if (!game) {
    if (box) box.textContent = '还没识别到游戏目录，请先拖入游戏文件夹。';
    return;
  }
  const aesRaw = (((($('#p_aes') || {}).value) || '').trim()) || localStorage.getItem('utoc:aes') || '';
  const seq = ++_utocAssetsSeq;
  if (box) box.textContent = '正在检查 usmap / AES…';
  try {
    const r = await api('/api/run', { task: 'utoc_assets_info', params: { game: game, aes: aesRaw } });
    if (!r || !r.ok || !r.id) {
      if (box) box.textContent = '检查失败：' + ((r && r.error) || '未知错误');
      return;
    }
    let since = 0, lines = [];
    for (let i = 0; i < 80; i++) {
      await new Promise(function (res) { setTimeout(res, 250); });
      const l = await api('/api/log?id=' + encodeURIComponent(r.id) + '&since=' + since).catch(function () { return null; });
      if (!l) continue;
      if (l.lines && l.lines.length) { lines = lines.concat(l.lines); since += l.lines.length; }
      if (l.done) break;
    }
    if (seq !== _utocAssetsSeq) return;
    const txt = lines.join('\n');
    const um = ((txt.match(/^USMAP\s*:\s*(.+)$/m) || [])[1] || '').trim();
    const exp = ((txt.match(/^期望路径\s*:\s*(.+)$/m) || [])[1] || '').trim();
    let aesState = ((txt.match(/^AES_STATE\s*:\s*(\S+)/m) || [])[1] || '').trim();
    let aesKey = ((txt.match(/^AESKEY\s*:\s*([0-9a-fA-F]{64})/m) || [])[1] || '').trim();
    let _ca = '', _cs = '';
    try { _ca = localStorage.getItem('utoc:aes') || ''; _cs = localStorage.getItem('utoc:aesstate') || ''; } catch (e) {}
    if (/^[0-9a-f]{64}$/i.test(_ca)) { aesState = 'found'; aesKey = _ca.toUpperCase(); }
    else if (_ca === 'none') { aesState = 'none'; aesKey = ''; }
    else if (_cs === 'missing') { aesState = 'missing'; aesKey = ''; }
    const gameName = ((txt.match(/^游戏名\s*:\s*(.+)$/m) || [])[1] || '').trim();
    const ver = ((txt.match(/^版本号\s*:\s*(.+)$/m) || [])[1] || '').trim();
    if (!box) return;
    box.innerHTML = '';
    const add = function (k, v, bad) {
      const d = document.createElement('div');
      d.innerHTML = '<b>' + esc(k) + '</b> ' +
        (bad ? '<span style="color:#c0392b">' + esc(v) + '</span>' : esc(v));
      box.appendChild(d);
    };
    const addCopy = function (k, v) {
      const d = document.createElement('div');
      const b = document.createElement('b');
      b.textContent = k;
      const s = document.createElement('span');
      s.textContent = String(v);
      s.style.cssText = 'user-select:text;word-break:break-all';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'mini';
      btn.textContent = '复制';
      btn.style.marginLeft = '6px';
      btn.onclick = function () {
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(String(v));
          } else {
            const ta = document.createElement('textarea');
            ta.value = String(v);
            document.body.appendChild(ta);
            ta.select();
            document.execCommand('copy');
            ta.remove();
          }
          btn.textContent = '已复制';
          setTimeout(function () { btn.textContent = '复制'; }, 1200);
        } catch (e) {}
      };
      d.appendChild(b);
      d.appendChild(document.createTextNode(' '));
      d.appendChild(s);
      d.appendChild(btn);
      box.appendChild(d);
    };
    add('游戏', (gameName || '—') + (ver && ver !== '(未知)' ? '  v' + ver : ''));
    if (um && !/^\(未找到\)$/.test(um)) {
      addCopy('Usmap', um);
    } else {
      add('Usmap', '未找到，请先执行「② usmap 导出」。' + (exp ? '期望：' + exp : ''), true);
    }
    if (aesState === 'found' && aesKey) {
      addCopy('AES', aesKey);
    } else if (aesState === 'none') {
      add('AES', '无AES加密');
    } else if (aesState === 'missing') {
      add('AES', '当前未成功找到AES，请注意', true);
    } else {
      add('AES', '未知');
    }
  } catch (e) {
    if (box && seq === _utocAssetsSeq) box.textContent = '检查失败：' + e.message;
  }
}

async function utocLocateByName(name, hint) {
  const nm = String(name || '').trim();
  if (!nm) return '';
  try {
    const r = await api('/api/run', { task: 'utoc_find', params: { name: nm, hint: String(hint || '') } });
    if (!r || !r.ok || !r.id) return '';
    let since = 0, lines = [];
    for (let i = 0; i < 50; i++) {
      await new Promise(function (res) { setTimeout(res, 300); });
      const l = await api('/api/log?id=' + encodeURIComponent(r.id) + '&since=' + since).catch(function () { return null; });
      if (!l) continue;
      if (l.lines && l.lines.length) { lines = lines.concat(l.lines); since += l.lines.length; }
      if (l.done) break;
    }
    const m = lines.join('\n').match(/GAMEDIR:\s*(.+)/);
    if (m) {
      const v = m[1].trim();
      if (v && !/^none$/i.test(v)) return v;
    }
  } catch (e) {}
  return '';
}
function utocOutIsAuto(v) {
  const ws = utocWorkspaceDir();
  const s = String(v || '').trim().toLowerCase();
  if (!s) return true;
  if (ws && s.indexOf((ws + '\\').toLowerCase()) === 0) return true;
  const out = String((VARS && VARS.out) || '').replace(/[\\/]+$/, '');
  return !!(out && s === (out + '\\utoc_unpack').toLowerCase());
}
let _utocDetectSeq = 0;
function utocClearGameCache() {
  try {
    const del = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.indexOf('ti-pv:utoc:') === 0) del.push(k);
    }
    for (const k of del) localStorage.removeItem(k);
    localStorage.removeItem('utoc:aes');
    localStorage.removeItem('utoc:aesstate');
    localStorage.removeItem('utoc:work');
  } catch (e) {}
  const ae = document.getElementById('p_aes');
  if (ae) { ae.value = ''; ae.placeholder = '32 位 hex，加密包才需要'; }
  const wk = document.getElementById('p_work');
  if (wk) wk.value = '';
  const sd = document.getElementById('p_srcdir');
  if (sd) sd.value = '';
  const pd = document.getElementById('p_paksdir');
  if (pd) pd.value = '';
}
async function utocDetect(input) {
  if (curMod !== 'utoc') return;
  const raw = String(input || '').trim().replace(/^"|"$/g, '');
  if (!raw) return;
  const seq = ++_utocDetectSeq;
  const isExe = /\.exe$/i.test(raw);
  const isPakFile = /\.(utoc|ucas|pak)$/i.test(raw);
  let exe = isExe ? raw : '';
  let dir = (isExe || isPakFile) ? _utocDirOf(raw) : raw.replace(/[\\/]+$/, '');
  let paks = '';
  if (/[\\/]Paks$/i.test(dir)) paks = dir;
  let game = _utocRootOf(paks || dir);
  setStatus('正在识别 Shipping.exe 与 Paks…', 'run');
  if (!exe || !paks) {
    const r = await api('/api/detect', { game: game }).catch(() => null);
    if (r && r.ok && r.found) {
      if (!exe && r.found.exe) exe = r.found.exe;
      if (!paks && r.found.pak) paks = /\.(pak|utoc|ucas)$/i.test(r.found.pak) ? _utocDirOf(r.found.pak) : r.found.pak;
      if (r.found.game) game = r.found.game;
    }
  }
  if (seq !== _utocDetectSeq) return;
  if (!paks) {
    const cands = [];
    const add = (v) => { if (v && cands.indexOf(v) < 0) cands.push(v); };
    add(game ? game + '\\Content\\Paks' : '');
    add(game ? game + '\\Paks' : '');
    add(dir);
    for (const c of cands) { if (await _utocHasFiles(c, 'utoc')) { paks = c; break; } }
    if (!paks) for (const c of cands) { if (await _utocHasFiles(c, 'pak')) { paks = c; break; } }
  }
  if (seq !== _utocDetectSeq) return;
  let _oldGame = '';
  try { _oldGame = localStorage.getItem('utoc:game') || ''; } catch (e) {}
  if (game && _oldGame && _oldGame.toLowerCase() !== game.toLowerCase()) {
    /* 换了新游戏：清掉上一个游戏的 AES、工作目录和所有表单缓存 */
    utocClearGameCache();
  }
  const exEl = $('#exe'); if (exEl) exEl.textContent = exe || '（没找到 Shipping.exe）';
  const pkEl = $('#pak'); if (pkEl) pkEl.textContent = paks || '（没找到 Paks）';
  try {
    localStorage.setItem('utoc:game', game || '');
    localStorage.setItem('utoc:shipping', exe || '');
    localStorage.setItem('utoc:paks', paks || '');
  } catch (e) {}
  const g = $('#game');
  if (g && game) {
    g.value = game;
    if (window.__tiDirMem) window.__tiDirMem['utoc'] = game;
    pushDirHist('utoc', game);
    fillDirHist('utoc');
  }
  /* 汉化流只用自己的 utoc:* 缓存，不写全局 target，避免和 AES 提取等工具互相污染 */
  if (curTask === 'utoc_unpack') {
    const sd = document.getElementById('p_srcdir');
    if (sd && !sd.value.trim() && paks) {
      sd.value = paks;
      try { sd.dispatchEvent(new Event('input', { bubbles: true })); } catch (e) {}
    }
    const od = document.getElementById('p_out');
    if (od && utocOutIsAuto(od.value)) {
      const _d = utocDefaultOut();
      if (_d) {
        od.value = _d;
        try { od.dispatchEvent(new Event('input', { bubbles: true })); } catch (e) {}
      }
    }
  }
  try {
    const _work = utocDefaultWork();
    if (_work) localStorage.setItem('utoc:work', _work);
  } catch (e) {}
  const pd = document.getElementById('p_paksdir');
  if (pd && !pd.value.trim() && paks) {
    pd.value = paks;
    try { pd.dispatchEvent(new Event('input', { bubbles: true })); } catch (e) {}
  }
  if (curTask === 'utoc_aes' && game && window.__utocAesFor !== game) {
    window.__utocAesFor = game;
    setTimeout(function () {
      try { if (!runOf(runKey()).running) runTask(); } catch (e) {}
    }, 500);
  }
  if (curTask === 'utoc_assets') {
    try { utocAssetsInfo(); } catch (e) {}
  }
  const _aesHint = (curTask === 'utoc_aes') ? '' : '；AES 状态请点「① AES 检测」';
  setStatus(exe && paks ? ('已定位 Shipping.exe 与 Paks' + _aesHint) : (exe || paks ? '只识别到一部分，可手动补齐' : '没有识别到 exe / Paks，请手动填写'), (exe && paks) ? 'ok' : 'bad');
}

async function detect() {
  const game = $('#game').value.trim();
  if (!game) { setStatus('先填游戏目录', 'err'); return; }
  setStatus('探测中…', 'run');
  const r = await api('/api/detect', { game });
  if (r.ok) {
    const f = r.found;
    $('#game').value = f.game || game;
    $('#exe').textContent = f.exe || '（没找到 exe）';
    $('#pak').textContent = f.pak || '（没找到 pak）';
    await api('/api/target', f);
    setStatus('探测完成，记得点保存目标', 'ok');
    await refreshState();
    $('#game').value = f.game || game;   /* ROUND 801: refreshState 会清空 #game（ROUND 29），这里补回 */
  } else {
    setStatus('探测失败：' + (r.error || ''), 'err');
  }
}

async function saveTarget() {
  await api('/api/target', { game: $('#game').value.trim() });
  setStatus('目标已保存', 'ok');
  refreshState();
}

/* ---------------- 齿轮菜单：左侧栏目 + 右侧面板 ---------------- */
const MENU_PANES = ['theme', 'settings', 'version', 'about'];

function fillRoot() {
  const el = $('#s_root');
  if (!el) return;
  const root = (VARS && VARS.app) || '';
  el.value = root;
}

function openMenu(pane) {
  setTimeout(function () { __setBase = settingsSnapshot(); setDirtyMark(false); }, 60);
  fillRoot();
  showPane(pane || 'theme', true);
  clearTimeout(closeMenu.timer);
  clearTimeout(openMenu.settle);
  $('#menu').classList.remove('closing');
  $('#menu').classList.add('on');
  document.body.classList.add('menu-open');
  openMenu.settle = setTimeout(() => document.body.classList.add('menu-settled'), 190);
  api('/api/settings').then((r) => {
    const s = r.settings || {};
    const saved = r.saved || {};
    const stEl = $('#s_tool'); if (stEl) stEl.value = s.tool || '';
    const snEl = $('#s_node'); if (snEl) snEl.value = saved.node || '';
    const od = $('#s_outdir');
    if (od) od.value = saved.outdir || (s.outdir && s.outdir !== s.app ? s.outdir : '') || '';
    /* ROUND 191: 默认输出目录也要能自己选 */
    const odp = $('#s_outdir_pick');
    if (od && odp && !odp.dataset.bound) {
      odp.dataset.bound = '1';
      const saveOd = () => api('/api/settings', { outdir: (od.value || '').trim() }).catch(() => {});
      odp.onclick = async () => {
        const r = await api('/api/pick', {}).catch(() => null);
        if (r && r.ok && r.path) { od.value = r.path; saveOd(); }
      };
      if (!od.dataset.bound) { od.dataset.bound = '1'; od.addEventListener('change', saveOd); }
    }
    const md = $('#s_mapdir');
    if (md) md.value = saved.mapping_dir || '';
    const ad = $('#s_aesdir');
    if (ad) ad.value = saved.aeskey_dir || '';
    const gt = $('#s_ghtoken');
    if (gt) gt.value = saved.github_token || '';
    const gh = $('#s_ghrepo');
    if (gh) gh.value = saved.github_repo || s.github_repo || '';  /* ROUND 21: DEFAULT REPO */
    const vb = $('#verBig');
    if (vb) vb.innerHTML = verLabelHTML();
    try { renderCacheInfo(); } catch (e) {}
  }).catch(() => {});
}

function closeMenu() {
  const m = $('#menu');
  if (!m.classList.contains('on') || m.classList.contains('closing')) return;
  m.classList.add('closing');
  clearTimeout(openMenu.settle);
  closeMenu.timer = setTimeout(() => {
    m.classList.remove('closing', 'on');
    curPane = null;
    document.body.classList.remove('menu-open', 'menu-settled');
  }, document.body.classList.contains('no-anim') ? 0 : 180);
}

const PANE_TITLE = { theme: '个性化', settings: '设置', version: '版本', about: '关于' };
let curPane = null;

function showPane(name, force) {
  const same = (name === curPane);
  document.querySelectorAll('#menuNav button').forEach((b) => {
    b.classList.toggle('on', b.dataset.pane === name);
  });
  const t = document.getElementById('menuTitle');
  if (t) t.textContent = PANE_TITLE[name] || '菜单';
  const noAnim = document.body.classList.contains('no-anim');
  MENU_PANES.forEach((p) => {
    const el = document.getElementById('pane_' + p);
    if (!el) return;
    const show = p === name;
    el.style.display = show ? '' : 'none';
    if (show && !noAnim && (!same || force)) {
      // 菜单内部栏目切换动画（m18186）
      el.classList.remove('pane-in');
      void el.offsetWidth;
      el.classList.add('pane-in');
    }
  });
  curPane = name;
  requestAnimationFrame(kickCardFrost);
}

async function saveSettings() {
  const r = await api('/api/settings', {});
  setStatus(r.ok ? '设置已保存' : '保存失败', r.ok ? 'ok' : 'err');
}

/* ---------------- 绑定 ---------------- */
function bind() {
  /* ROUND 534: 运行/停止改为面板级绑定（bindPaneRun） */
  
  $('#browse').onclick = async () => {
  const btn = $('#browse');
  /* ROUND 331: 有的模块要的是「一个 exe 文件」（绕签名 = 游戏 Shipping 路径），
     以前这里固定弹目录选择器，选完还是没法用 */
  const _mod = moduleById(curMod) || {};
  const _want = String(_mod.dir || '').toLowerCase();
  const _isFile = /^(exe|dll|pak|usmap|locres|csv|uasset|umap)$/.test(_want);
  btn.disabled = true;
  setStatus(_isFile ? '正在打开文件选择…' : '正在打开目录选择…');
  try {
    /* FILTERS 是别处函数内的局部变量，这里必须自带一份，否则 ReferenceError */
    const _FLT = {
      exe: '可执行文件 (*.exe)|*.exe|所有文件 (*.*)|*.*',
      dll: 'DLL (*.dll)|*.dll|所有文件 (*.*)|*.*',
      pak: 'PAK (*.pak)|*.pak|所有文件 (*.*)|*.*',
      usmap: 'Mapping (*.usmap)|*.usmap|所有文件 (*.*)|*.*',
      locres: 'locres 文件 (*.locres)|*.locres|所有文件 (*.*)|*.*',
      csv: 'CSV (*.csv)|*.csv|所有文件 (*.*)|*.*',
      uasset: '资产 (*.uasset;*.umap)|*.uasset;*.umap|所有文件 (*.*)|*.*',
      umap: '资产 (*.uasset;*.umap)|*.uasset;*.umap|所有文件 (*.*)|*.*'
    };
    const r = _isFile
      ? await api('/api/pickfile', { filter: _FLT[_want] || _FLT.exe })
      : await api('/api/pick', {});
    if (r && r.path) {
      saveDir(curMod, 'game', r.path);
      if (_isFile) {
        /* refreshState() 内部会把 #game 清空（ROUND 29 的「启动不回填」），
           所以文件型必须最后再写回输入框，否则用户以为没选上 */
        await api('/api/target', { exe: r.path });
        await refreshState();
        $('#game').value = r.path;
        fillDirParams(moduleById(curMod));
        $('#game').value = r.path;
        setStatus('已选择文件：' + r.path.split(/[\\/]/).pop(), 'ok');
      } else if (curMod === 'utoc') {
        $('#game').value = r.path;
        fillDirParams(moduleById(curMod));
        await utocDetect(r.path);
      } else {
        $('#game').value = r.path;
        fillDirParams(moduleById(curMod));
        await detect();
        setStatus('已选择目录', 'ok');
      }
    }
    else setStatus('已取消', '');
  } catch (e) { setStatus('打开失败: ' + e.message, 'err'); }
  btn.disabled = false;
};
  const gameInput = $('#game');
  /* ROUND 801: 粘贴/回车/失焦都自动探测 exe -> pak（以前只有点「查找目录」才探测） */
  const _GAME_DIR_MODS = ['keys', 'fmodel', 'workflow'];
  let _gDetTimer = null, _gDetBusy = false, _gDetAt = 0;
  const _autoGameDetect = async () => {
    const v = (gameInput.value || '').trim();
    if (!v || curMod === 'utoc') return;
    if (_GAME_DIR_MODS.indexOf(curMod) < 0) return;
    if (/\.(exe|dll|pak|utoc|ucas)$/i.test(v)) return;
    if (_gDetBusy || Date.now() - _gDetAt < 1200) return;
    _gDetBusy = true;
    try { await detect(); } finally { _gDetBusy = false; _gDetAt = Date.now(); }
  };
  if (gameInput) {
    gameInput.addEventListener('input', () => { clearTimeout(_gDetTimer); _gDetTimer = setTimeout(_autoGameDetect, 550); });
    gameInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); clearTimeout(_gDetTimer); _autoGameDetect(); } });
    gameInput.addEventListener('change', async () => {
      const v = gameInput.value.trim();
      saveDir(curMod, 'game', v);
      if (curMod === 'utoc' && v) { await utocDetect(v); return; }
      if (/\.exe$/i.test(v)) { await api('/api/target', { exe: v }); await refreshState(); return; }
      _autoGameDetect();
    });
  }
  $('#clear').onclick = () => logClear();
  try { bindLogExport(); } catch (e) {}
  watchLog(document.getElementById('log'));
  liftInit();
  hintAllScroll();
  setTimeout(hintAllScroll, 600);
  const lj = $('#logJump');
  if (lj) {
    lj.onclick = () => {
      const lg = document.getElementById('log');
      if (!lg) return;
      lg.__stick = true;
      lg.scrollTop = lg.scrollHeight;
      logUpdateJump(lg);
    };
  }
  $('#gear').onclick = () => openMenu('theme');
  /* ROUND 192: 关菜单时把设置页里改过的值统统落盘（不需要先点别处失焦） */
async function flushSettings() {
  const g = (id) => { const e = document.getElementById(id); return e ? (e.value || '').trim() : undefined; };
  const out = {};
  const map = { s_outdir: 'outdir', s_mapdir: 'mapping_dir', s_aesdir: 'aeskey_dir',
                s_ghrepo: 'github_repo', s_ghtoken: 'github_token',
                s_fmodel: 'fmodel', s_uasset: 'uasset', s_dumper: 'dumper', s_dumpout: 'dump_outdir' };
  Object.keys(map).forEach((id) => { const v = g(id); if (v !== undefined) out[map[id]] = v; });
  try { await api('/api/settings', out); } catch (e) {}
}
$('#mclose').onclick = async () => { await flushSettings(); closeMenu(); };
$('#menu').addEventListener('click', (ev) => { if (ev.target && ev.target.id === 'menu') flushSettings(); }, true);
  const sroot = $('#s_root');
  if (sroot) sroot.value = '';
  $('#s_open').onclick = () => api('/api/open', { what: 'app' });
  document.querySelectorAll('#menuNav button').forEach((b) => {
    b.onclick = () => showPane(b.dataset.pane);
  });
  $('#menu').addEventListener('click', (e) => { if (e.target.id === 'menu') closeMenu(); });
  $('#iclose').onclick = closeIntro;
  $('#iscrim').onclick = closeIntro;
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeMenu(); closeIntro(); } });

  /* ROUND 162: 统一的「把路径填到合适的位置」，原生拖放和网页拖放共用 */
  function _kindOfPath(p) {
    const m = /\.([A-Za-z0-9]+)$/.exec(p || '');
    const ext = m ? m[1].toLowerCase() : '';
    /* ROUND 362: 字体保留自己的扩展名（与输入框的 data-pick 一致），不再统一成 'font' */
    /* ROUND 363: 不再把 utoc/ucas 归成 pak（它们有自己的输入框） */
    const map = { locres: 'locres', usmap: 'usmap', pak: 'pak', utoc: 'utoc', ucas: 'ucas',
                  ttf: 'ttf', otf: 'otf', ttc: 'ttc', csv: 'csv', dll: 'dll', exe: 'exe',
                  uasset: 'file', umap: 'file' };
    return map[ext] || (ext ? 'file' : 'dir');
  }

  async function applyDroppedPath(p) {
    if (!p) return false;
    const kind = _kindOfPath(p);
    if (curMod === 'utoc' && (/\.exe$/i.test(p) || kind === 'dir')) {
      const g = $('#game');
      if (g) g.value = p;
      if (window.__tiDirMem) window.__tiDirMem['utoc'] = p;
      saveDir('utoc', 'game', p);
      pushDirHist('utoc', p);
      fillDirHist('utoc');
      await utocDetect(p);
      return true;
    }
    /* ROUND 362: 只在当前可见的面板里找目标框，避免填到别的工具 */
    /* ROUND 375: 不能只在 .params/.tool panel 里找——资产查看的 LOCRES 输入框 (#locresPath) 在 #locresbox 里 */
    const all = Array.from(document.querySelectorAll('input[data-pick]'));
    const vis = all.filter((i) => i.offsetParent !== null);
    const inputs = vis.length ? vis : all;
    /* 字体类互通：ttf / otf / ttc 都能进同一个框 */
    const FONT_ALIAS = ['ttf', 'otf', 'ttc', 'font'];
    const _extOf = (q) => { const m = /\.([A-Za-z0-9]+)$/.exec(q || ''); return m ? m[1].toLowerCase() : ''; };
    const ext = _extOf(p);
    let tgt = inputs.find((i) => (i.dataset.pick || '') === kind);
    /* pak / utoc / ucas 同属一家，但优先精确匹配自己那个框 */
    const PAKISH = ['pak', 'utoc', 'ucas'];
    if (!tgt && PAKISH.indexOf(ext) >= 0) {
      tgt = inputs.find((i) => (i.dataset.pick || '').toLowerCase() === ext);
      if (!tgt) tgt = inputs.find((i) => PAKISH.indexOf((i.dataset.pick || '').toLowerCase()) >= 0);
    }
    if (!tgt && PAKISH.indexOf(ext) >= 0) {
      tgt = inputs.find((i) => /\b(pak|utoc|ucas)\b/i.test((i.id || '') + ' ' + (i.placeholder || '')));
    }
    if (!tgt && FONT_ALIAS.indexOf(ext) >= 0) {
      tgt = inputs.find((i) => FONT_ALIAS.indexOf((i.dataset.pick || '').toLowerCase()) >= 0);
    }
    if (!tgt) tgt = inputs.find((i) => (i.dataset.pick || '').toLowerCase() === ext);
    if (!tgt && (ext === 'ttf' || ext === 'otf' || ext === 'ttc')) {
      tgt = inputs.find((i) => /\.(ttf|otf|ttc)\b/i.test(i.placeholder || ''));
    }
    if (!tgt && kind === 'dir') tgt = inputs.find((i) => (i.dataset.pick || '') === 'dir');
    if (tgt && kind !== 'none') {
      tgt.value = p;
      if (kind === 'usmap' && window.__addMapOption) window.__addMapOption(p);
      tgt.dispatchEvent(new Event('input', { bubbles: true }));
      tgt.dispatchEvent(new Event('change', { bubbles: true }));
      setStatus('已填入 ' + p.split(/[\\/]/).filter(Boolean).pop(), 'ok');
      return true;
    }
    if (/\.pak$/i.test(p)) { await api('/api/target', { pak: p }); setStatus('已填入 pak', 'ok'); }
    else if (/\.exe$/i.test(p)) { await api('/api/target', { exe: p }); setStatus('已填入 exe', 'ok'); }
    else {
      /* ROUND 164: 目录拖入要同时写进 target，否则 refreshState 会把它清回空 */
      const g = $('#game');
      if (g) { g.value = p; g.dispatchEvent(new Event('change', { bubbles: true })); }
      try { await api('/api/target', { dir: p }); } catch (e) {}
      setStatus('已填入目录，点自动探测', 'ok');
    }
    refreshState();
    return true;
  }

  /* 宿主的原生拖放（文件夹也能拿到真实路径） */
  window.__onNativeDrop = function (paths) {
    if (!paths || !paths.length) return;
    const first = paths[0];
    applyDroppedPath(first);
    if (paths.length > 1) setStatus('收到 ' + paths.length + ' 项，已填入第一项', 'ok');
  };

  document.addEventListener('dragover', (e) => e.preventDefault());
  /* ROUND 105: 拖到哪个输入框就填哪个（目录类除外，目录还是走原来的自动探测） */
  document.addEventListener('drop', async (e) => {
    e.preventDefault();
    let f = e.dataTransfer.files[0];
    /* ROUND 364: 文件夹（或读不到内容的 0 字节条目）不走上传，交给宿主的 WM_DROPFILES 给真实路径 */
    let _entry = null;
    try { _entry = e.dataTransfer.items && e.dataTransfer.items[0] && e.dataTransfer.items[0].webkitGetAsEntry ? e.dataTransfer.items[0].webkitGetAsEntry() : null; } catch (err) { _entry = null; }
    /* 有的 WebView2 拖文件夹时 files 是空的，只剩 items 里的 Directory 条目；先试试 getAsFile 能不能拿到带 path 的对象 */
    if (!f && e.dataTransfer.items && e.dataTransfer.items[0] && e.dataTransfer.items[0].getAsFile) {
      try { f = e.dataTransfer.items[0].getAsFile(); } catch (err) { f = null; }
    }
    if (!f && !(_entry && _entry.isDirectory)) return;
    let p = (f && f.path) || '';
    const _dirName = String((_entry && _entry.name) || (f && f.name) || '').trim();
    /* 有些 WebView2 会在 text/uri-list 里给出 file:/// 路径，能拿就直接用 */
    if (!p) {
      let _uri = '';
      try { _uri = e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain') || ''; } catch (err) {}
      const _first = String(_uri || '').split(/\r?\n/).map(function (s) { return s.trim().replace(/^"|"$/g, ''); }).find(Boolean) || '';
      if (/^file:\/\//i.test(_first)) {
        try {
          const w = decodeURIComponent(_first).replace(/^file:\/\/\//i, '').replace(/\//g, '\\');
          if (/^[A-Za-z]:\\/.test(w)) p = w;
        } catch (err) {}
      } else if (/^[A-Za-z]:[\\/]/.test(_first)) {
        p = _first;
      }
    }
    /* 只要拿到了真实路径就直接用，不再等宿主的 WM_DROPFILES */
    if (!p && ((_entry && _entry.isDirectory) || (f && f.size === 0))) {
      try {
        Array.from(document.querySelectorAll('input[data-pick="dir"]')).forEach(function (i) {
          if (i.offsetParent !== null) { i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); }
        });
      } catch (e) {}
      setStatus('已收到文件夹，正在读取真实路径…', '');
      window.__nativeDropPending = Date.now();
      /* 宿主的 WM_DROPFILES 会在几十毫秒内回填；没回填就提示改用选择按钮 */
      setTimeout(async function () {
        try {
          const boxes = Array.from(document.querySelectorAll('input[data-pick="dir"]')).filter(function (i) { return i.offsetParent !== null; });
          const filledBox = boxes.find(function (i) { return (i.value || '').trim(); });
          if (filledBox) {
            /* 宿主已回填真实路径：直接用它识别，别再按名字猜（同名游戏在别的盘会被猜错） */
            const v = filledBox.value.trim();
            setStatus('已收到路径：' + v, 'ok');
            if (curMod === 'utoc') { await utocDetect(v); }
            else { await applyDroppedPath(v); }
            return;
          }
          /* 宿主没送来真实路径：先按文件夹名在本机找，找到就直接用，不再弹选择框 */
          if (_dirName) {
            setStatus('未拿到路径，正在按文件夹名定位「' + _dirName + '」…', '');
            const _hint = (function () { try { return localStorage.getItem('utoc:game') || ''; } catch (e) { return ''; } })();
            const found = await utocLocateByName(_dirName, _hint);
            if (found) {
              setStatus('已按文件夹名定位：' + found, 'ok');
              await applyDroppedPath(found);
              return;
            }
          }
          /* 找不到才退回到目录选择框 */
          const now = Date.now();
          if (window.__dirPickAt && now - window.__dirPickAt < 3000) return;
          window.__dirPickAt = now;
          const _mod = moduleById(curMod) || {};
          const btn = document.getElementById('browse');
          if (btn && _mod.dir) {
            setStatus('没定位到，已打开目录选择…', 'ok');
            btn.click();
          } else {
            setStatus('请先在左侧打开「工作流」再拖入游戏文件夹', 'bad');
          }
        } catch (e) {}
      }, 1500);
      return;
    }
    if (!p) {
      /* ROUND 108: WebView2 的 File 没有 .path。把内容上传到后台临时目录，拿回一个可用路径。 */
      try {
        setStatus('正在接收文件 ' + f.name + '…', '');
        const r = await fetch('/api/droptmp', {
          method: 'POST',
          headers: { 'Content-Type': 'application/octet-stream', 'X-File-Name': encodeURIComponent(f.name || 'drop.bin') },
          body: f,
        }).then((x) => x.json());
        if (r && r.ok && r.path) p = r.path;
        else { setStatus('拖入失败：' + ((r && r.error) || '无法读取文件'), 'bad'); return; }
      } catch (err) {
        setStatus('拖入失败：请改用「选择」按钮，或直接粘路径', 'bad');
        return;
      }
    }
    if (p) { await applyDroppedPath(p); return; }
    const hit = document.elementFromPoint(e.clientX, e.clientY);
    const box = hit && hit.closest ? hit.closest('.p, .asset-head, .row') : null;
    const tgt = (hit && hit.tagName === 'INPUT') ? hit : (box ? box.querySelector('input[data-pick]') : null);
    const kind = tgt ? (tgt.dataset.pick || '') : '';
    if (tgt && kind && kind !== 'dir' && kind !== 'none') {
      tgt.value = p;
      if (kind === 'usmap' && window.__addMapOption) window.__addMapOption(p);
      tgt.dispatchEvent(new Event('input', { bubbles: true }));
      tgt.dispatchEvent(new Event('change', { bubbles: true }));
      setStatus('已填入 ' + p.split(/[\\/]/).pop(), 'ok');
      return;
    }
    if (/\.pak$/i.test(p)) { await api('/api/target', { pak: p }); setStatus('已填入 pak', 'ok'); }
    else if (/\.exe$/i.test(p)) { await api('/api/target', { exe: p }); setStatus('已填入 exe', 'ok'); }
    else { $('#game').value = p; setStatus('已填入目录，点自动探测', 'ok'); }
    refreshState();
  });
}

function hideSplash() {
  const sp = document.getElementById('splash');
  if (!sp || sp.dataset.done) return;
  sp.dataset.done = '1';
  sp.classList.add('hide');
  // 闪屏退场与主界面进场同时开始（交叉过渡），闪屏只负责淡出+模糊
  booted = true;
  setTimeout(playEntrance, 20);
  setTimeout(() => sp.remove(), 400);
}

try {
  const _lt = localStorage.getItem('ti-theme');
  if (_lt) document.documentElement.setAttribute('data-theme', _lt === 'dark' || _lt === 'pink' ? _lt : 'light');
} catch (e) {}

/* ROUND 601: 菜单打开时整屏模糊交给 .app 的 filter 做（遮罩不再用 backdrop-filter，
   WebView2 多滚动层下会采样裂开，表现为「一块糊一块清晰」）。
   切语言/主题时内容大面积重写会掉一次合成帧，这里强制卡片重绘一次补上。 */
function kickCardFrost() {
  const box = document.querySelector('#menu.on .menu-box');
  if (!box) return;
  box.style.backdropFilter = 'none';
  void box.offsetWidth;
  requestAnimationFrame(() => box.style.removeProperty('backdrop-filter'));
}

function applyTheme(t) {
  const name = (t === 'dark' || t === 'pink') ? t : 'light';
  document.documentElement.setAttribute('data-theme', name);
  try { localStorage.setItem('ti-theme', name); } catch (e) {}
  /* ROUND 25: 只切主题按钮；以前连语言按钮一起 toggle，切主题后语言选中态就没了 */
  document.querySelectorAll('.theme-opt[data-theme]').forEach((b) => {
    b.classList.toggle('on', b.dataset.theme === name);
  });
  requestAnimationFrame(kickCardFrost);
  return name;
}

async function setTheme(t) {
  applyTheme(t);
  try {
    await fetch('/api/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ theme: t }),
    });
  } catch (e) { /* 离线也要能切 */ }
}

/* ROUND 35: 切语言时整个窗口先缓慢模糊 -> 在模糊最深时替换文字 -> 再清晰回来（比 34 更轻更慢），
   这样感觉不到文字是怎么换的。no-anim 时直接换。 */
function langSwapFx(doSwap) {
  let skip = false;
  try { skip = document.body && document.body.classList.contains('no-anim'); } catch (e) {}
  if (skip || typeof doSwap !== 'function') { try { doSwap && doSwap(); } catch (e) {} return; }
  const root = document.documentElement;
  clearTimeout(langSwapFx._t1);
  clearTimeout(langSwapFx._t2);
  root.classList.remove('lang-swap-in');
  root.classList.add('lang-swap-out');   // 140ms 内模糊到 7px / 透明度 .2
  langSwapFx._t1 = setTimeout(() => {
    try { doSwap(); } catch (e) {}
    root.classList.remove('lang-swap-out');
    root.classList.add('lang-swap-in');  // 240ms 内回到清晰
    langSwapFx._t2 = setTimeout(() => root.classList.remove('lang-swap-in'), 350);
  }, 215);
}

function paintLang(l, instant) {
  const name = l === 'en' ? 'en' : 'zh';
  const swap = () => {
    document.querySelectorAll('.theme-opt').forEach((b) => {
      if (b.dataset.lang === 'zh' || b.dataset.lang === 'en') {
        b.classList.toggle('on', b.dataset.lang === name);
      }
    });
    try { localStorage.setItem('ti-lang', name); } catch (e) {}
    if (window.I18N) window.I18N.apply(name);
    requestAnimationFrame(kickCardFrost);
  };
  if (instant) swap(); else langSwapFx(swap);
  return name;
}

async function setLang(l) {
  const name = paintLang(l);
  try {
    await fetch('/api/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lang: name }),
    });
  } catch (e) { /* 离线也要能切 */ }
}

// 单次请求在窗口 UI 线程执行系统拖动。仅旧宿主使用有序、单飞的 tick 兜底。
function bindWindowMotion() {
  let active = null, serial = 0;
  const root = document.documentElement;
  const send = (g, action) => api('/api/win', {
    action, edge:g.edge, gesture:g.id, anchor:action === 'drag_native' ? g.anchor : undefined
  });
  function finish(g) {
    if (!g || active !== g) return;
    active = null;
    root.classList.remove('win-dragging');
    if (g.frame) cancelAnimationFrame(g.frame);
    try {
      if (g.el.hasPointerCapture(g.pointer)) g.el.releasePointerCapture(g.pointer);
    } catch (_) {}
    if (g.fallback) send(g, g.kind + '_end').catch(() => {});
  }
  function tick(g) {
    if (g.frame || g.pending || active !== g) return;
    g.frame = requestAnimationFrame(async () => {
      g.frame = 0;
      if (active !== g) return;
      g.pending = true;
      g.moved = false;
      try {
        if (!(await send(g, g.kind + '_tick')).ok) finish(g);
      } catch (_) { finish(g); }
      finally {
        g.pending = false;
        if (g.moved) tick(g);
      }
    });
  }
  async function begin(g) {
    g.started = true;
    root.classList.add('win-dragging');
    try {
      const native = await send(g, 'drag_native');
      if (active !== g) return;
      if (native.ok || g.captureLost) { finish(g); return; }
      const result = await send(g, g.kind + '_begin');
      if (active !== g || g.captureLost) {
        finish(g);
        if (result.ok) await send(g, g.kind + '_end');
        return;
      }
      if (!result.ok) { finish(g); return; }
      g.fallback = true;
      if (g.moved) tick(g);
    } catch (_) { finish(g); }
  }
  for (const el of document.querySelectorAll('#dragzone,.rz')) {
    el.addEventListener('pointerdown', e => {
      if (!e.isPrimary || e.button !== 0) return;
      finish(active);
      e.preventDefault();
      const edge = el.dataset.edge || '';
      const g = active = {el, edge, pointer:e.pointerId, kind:edge ? 'resize' : 'drag',
        id:Date.now() + '-' + (++serial), x:e.screenX, y:e.screenY,
        anchor:[e.clientX / innerWidth, e.clientY / innerHeight]};
      try { el.setPointerCapture(e.pointerId); } catch (_) {}
      // 双击标题栏仍交给原来的最大化动画。移动超过 2 像素才启动系统移动循环。
      if (edge) begin(g);
    });
    el.addEventListener('lostpointercapture', e => {
      const g = active;
      if (!g || g.pointer !== e.pointerId || g.el !== el) return;
      // 原生循环接管指针时会主动 ReleaseCapture；其返回即为本次操作的终点。
      g.captureLost = true;
      if (!g.started || g.fallback || !(e.buttons & 1)) finish(g);
    });
  }
  window.addEventListener('pointermove', e => {
    const g = active;
    if (!g || e.pointerId !== g.pointer) return;
    if (!(e.buttons & 1)) { finish(g); return; }
    g.moved = true;
    if (!g.started && Math.max(Math.abs(e.screenX-g.x),Math.abs(e.screenY-g.y)) >= 2) begin(g);
    else if (g.fallback) tick(g);
  }, true);
  const stop = e => { if (active && e.pointerId === active.pointer) finish(active); };
  window.addEventListener('pointerup', stop, true);
  window.addEventListener('pointercancel', stop, true);
  window.addEventListener('blur', () => finish(active));
  document.addEventListener('visibilitychange', () => { if (document.hidden) finish(active); });
}


function bindWindow() {
  const win = (action) => api('/api/win', { action });

  const wmin = document.getElementById('wmin');
  const wmax = document.getElementById('wmax');
  const wclose = document.getElementById('wclose');
  if (wmin) wmin.onclick = () => win('minimize');
  if (wmax) wmax.onclick = () => {
    /* ROUND 173: 去掉静态模糊（CSS 没有真正的动态模糊），只保留窗口补间动画 */
    win('toggle_max');
  };
  if (wclose) wclose.onclick = () => win('close');

  const dz = document.getElementById('dragzone');
  if (!dz) return;
  dz.addEventListener('dblclick', () => win('toggle_max'));
}

document.addEventListener('change', (e) => {
  if (e.target && e.target.tagName === 'SELECT') paintSelectEmptiness();
}, true);

/* ROUND 79/81: 首次启动的使用说明
   判定方式：exe 旁边还没有 settings.json = 新用户（关掉说明时会把当前设置写盘，所以只弹一次） */
async function initGuide() {
  const mask = $('#guideMask');
  if (!mask) return;
  const close = async () => {
    // ROUND 83: 先播退场（往下沉 + 模糊），播完再真正隐藏
    try {
      if (!mask.hidden) {
        mask.classList.remove('guide-in');
        mask.classList.add('guide-out');
        await new Promise((r) => setTimeout(r, 380));
        mask.classList.remove('guide-out');
      }
    } catch (e) {}
    mask.hidden = true;
    /* ROUND 798: 首启说明改为「本机只弹一次」，不依赖 settings.json 是否存在（升级/重装后也会弹一次） */
    try { localStorage.setItem('ti-guide-seen', '1'); } catch (_) {}
    window.__tiGuideClosed = true;
    try {
      const _after = window.__tiAfterGuide; window.__tiAfterGuide = null;
      if (typeof _after === 'function') setTimeout(_after, 350);
    } catch (_) {}
    // 落盘当前设置：下次启动就有 settings.json，不再当作第一次使用
    try {
      const theme = document.documentElement.getAttribute('data-theme') || 'light';
      const lang = (window.I18N && I18N.lang && I18N.lang()) || 'zh';
      await api('/api/settings', { theme, lang });
    } catch (e) {}
  };
  const again = $('#guideAgain');
  if (again) again.onclick = close;
  mask.addEventListener('click', (e) => { if (e.target === mask) close(); });

  // 首次使用先选语言，点哪个立刻生效、说明文字跟着变
  const langBox = $('#guideLang');
  // ROUND 84: 高亮以 localStorage 的 ti-lang 为准（I18N.lang() 在换字动画期间还是旧值）
  const paintGuideLang = (force) => {
    window.__paintGuideLang = () => paintGuideLang();
    if (!langBox) return;
    let cur = force;
    if (!cur) cur = savedLang;                       // 服务端存的语言最可靠
    if (!cur) { try { cur = localStorage.getItem('ti-lang') || ''; } catch (e) {} }
    if (!cur) cur = (window.I18N && I18N.lang && I18N.lang()) || 'zh';
    langBox.querySelectorAll('.gl-btn').forEach((b) => b.classList.toggle('on', b.dataset.glang === cur));
  };
  if (langBox) {
    langBox.onclick = (e) => {
      const b = e.target.closest('.gl-btn');
      if (!b) return;
      const lang = b.dataset.glang;
      // ROUND 82/84: 走和设置里一样的整窗模糊换字动画；高亮立刻跟上点击
      paintGuideLang(lang);
      try { paintLang(lang); } catch (err) { try { window.I18N.apply(lang); } catch (e2) {} }
      try { api('/api/settings', { lang }); } catch (err) {}
      setTimeout(() => paintGuideLang(lang), 420);
    };
  }

  let first = false;
  let savedLang = '';
  try {
    const st = await api('/api/settings');
    // 用服务端「启动那一刻有没有 settings.json」的判断，避免本次启动自己写盘后误判
    first = !!(st && (st.firstRun === true || st.exists === false));
    try { if (localStorage.getItem('ti-guide-seen') !== '1') first = true; } catch (_) {}
    savedLang = String((st && st.saved && st.saved.lang) || '').toLowerCase();
  } catch (e) {
    first = false;
  }
  const showGuide = () => {
    mask.classList.remove('guide-out');
    mask.hidden = false;
    void mask.offsetWidth;
    mask.classList.add('guide-in');
    paintGuideLang();
  };
  window.__tiGuideWillShow = !!first;
  if (first) setTimeout(showGuide, 620);
}


/* ROUND 159b: 每个输入框「内部」右侧一个小 ×（把 input 包进 .inp-wrap 里定位） */
document.addEventListener('click', function (ev) {
  var b = ev.target.closest && ev.target.closest('.inp-clr');
  if (!b) return;
  var wrap = b.parentNode;
  var box = wrap && wrap.querySelector('input, textarea');
  if (!box) return;
  box.value = '';
  box.dispatchEvent(new Event('input', { bubbles: true }));
  box.dispatchEvent(new Event('change', { bubbles: true }));
  b.style.display = 'none';
  box.focus();
  ev.preventDefault();
});
document.addEventListener('input', function (ev) {
  var t = ev.target;
  if (!t || !t.parentNode || !t.parentNode.classList) return;
  if (!t.parentNode.classList.contains('inp-wrap')) return;
  var b = t.parentNode.querySelector('.inp-clr');
  if (b) b.style.display = t.value ? 'flex' : 'none';
});
function enhanceClear(root) {
  (root || document).querySelectorAll('input[type="text"], input:not([type]), textarea').forEach(function (el) {
    if (el.dataset.noclr === '1') return;
    if (el.closest('.sel-pop') || el.closest('.hist-pop')) return;
    var p = el.parentNode;
    if (!p || p.classList.contains('inp-wrap')) return;
    var wrap = document.createElement('span');
    wrap.className = 'inp-wrap';
    p.insertBefore(wrap, el);
    wrap.appendChild(el);
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'inp-clr';
    b.title = '清空';
    b.textContent = '×';
    b.style.display = el.value ? 'flex' : 'none';
    wrap.appendChild(b);
  });
}
window.__enhanceClear = enhanceClear;

/* ROUND 160: × 的显隐不能只靠 input 事件 —— 程序化赋值（历史回填、选完目录、切模块还原）
   不会触发 input，于是「框里有字但没 ×」。这里统一做一次同步，并用 400ms 心跳兜底。 */
function _syncClear(el) {
  if (!el || !el.parentNode || !el.parentNode.classList) return;
  if (!el.parentNode.classList.contains('inp-wrap')) return;
  var b = el.parentNode.querySelector('.inp-clr');
  if (!b) return;
  var want = el.value ? 'flex' : 'none';
  if (b.style.display !== want) b.style.display = want;
}
function _syncAllClears(root) {
  (root || document).querySelectorAll('.inp-wrap').forEach(function (w) {
    var el = w.querySelector('input, textarea');
    if (el) _syncClear(el);
  });
}
window.__syncClears = _syncAllClears;
document.addEventListener('input', function (ev) { _syncClear(ev.target); }, true);
document.addEventListener('change', function (ev) { _syncClear(ev.target); }, true);
setInterval(function () { if (window.__tiIdle) return; try { _syncAllClears(document); } catch (e) {} }, 400);


/* ROUND 159c: 任何新渲染出来的输入框都自动补 ×（面板、设置、对话框都覆盖） */
try {
  var _clrT = 0;
  var _mo = new MutationObserver(function () {
    clearTimeout(_clrT);
    _clrT = setTimeout(function () { try { enhanceClear(document); } catch (e) {} }, 120);
  });
  _mo.observe(document.body, { childList: true, subtree: true });
} catch (e) {}
setTimeout(function () { try { enhanceClear(document); } catch (e) {} }, 400);


async function init() {
  /* ROUND 157: 每次启动软件清空「任务参数」（游戏目录/输出目录/各功能输入框），
     但同一次运行里切换模块仍要保留 —— 所以只在这一个入口清一次 localStorage 的 ti-pv:*。
     工具路径（FModel/UAssetGUI/mapping/AES 等）属于配置，不在此列，照旧持久化。 */
  try {
    Object.keys(localStorage).filter(function (k) { return k.indexOf('ti-pv:') === 0; })
      .forEach(function (k) { localStorage.removeItem(k); });
  } catch (e) {}

  const _t0 = performance.now();
  // ROUND 27: 统一关掉浏览器自动填充，历史只走工具箱自绘的 .hist-pop
  try {
    document.querySelectorAll('input').forEach((el) => {
      el.setAttribute('autocomplete', 'off');
      el.setAttribute('autocorrect', 'off');
      el.setAttribute('spellcheck', 'false');
      el.removeAttribute('list');
    });
  } catch (e) {}
  const r = await api('/api/catalog');
  CATALOG = r.catalog || { modules: [] };
  VARS = r.vars || {};
  /* ROUND 316: 配置与工具状态预加载到内存，工具面板一次性画完 */
  try {
    const _s0 = await api('/api/settings').catch(() => null);
    window.__tiCfg = (_s0 && _s0.settings) || {};
    const _t0s = await api('/api/toolstate', {}).catch(() => null);
    window.__tiToolState = (_t0s && _t0s.state) || {};
  } catch (e) { window.__tiCfg = window.__tiCfg || {}; window.__tiToolState = window.__tiToolState || {}; }
  const ready = CATALOG.modules[0];
  curMod = ready ? ready.id : null;
  bind();
  paintSelectEmptiness();
  // ROUND 28C: 动态插入的 select（如 DUMP 的目标进程）也要吃到 主题占位色
  try {
    if (!window.__selMO) {
      window.__selMO = new MutationObserver(function () { paintSelectEmptiness(); });
      window.__selMO.observe(document.body, { childList: true, subtree: true });
    }
  } catch (e) {}
  if ($('#logRefresh')) $('#logRefresh').onclick = loadChangelog;
  bindKeyDrawer();
  bindGamePersist();
  if (typeof sbAutoInit === 'function') sbAutoInit();
  bindHomeLog();
  autoOpenChangelogOnNewVersion();
  bindWindow();
  bindPerf();
  loadPerf();
  bindSettingsExtra();
bindVersionExtra();
bindLocresExtra();
  bindAssetExtra();
  // 调试钩子：?menu=theme|settings|about 直接打开菜单（截图/自测用）
  (function () {
    const q = new URLSearchParams(location.search);
    const m = q.get('menu');
    if (m) setTimeout(() => openMenu(m), 40);
  })();
  bindWindowMotion();
  // 自测钩子：?clickself=wmin 自动点一次（用于验证 JS 接线）
  if (new URLSearchParams(location.search).get('dbg') === 'log') {
    setTimeout(() => {
      const b = document.getElementById('homeLogBox');
      const cs = getComputedStyle(b);
      const r = b.getBoundingClientRect();
      document.title = `style=[${b.getAttribute('style')}] cls=${b.className} pos=${cs.position} rect=${Math.round(r.left)},${Math.round(r.width)}`;
    }, 1500);
  }
  const _lo = new URLSearchParams(location.search).get('logopen');
  if (_lo) setTimeout(() => { const b = document.getElementById('homeLogBox'); if (b) setLogCollapsed(b, _lo === '0'); }, 900);
  const _cs = new URLSearchParams(location.search).get('clickself');
  if (_cs) _cs.split(',').forEach((id, i) => setTimeout(() => {
    const el = document.getElementById(id.trim()); if (el) el.click();
  }, 1200 + i * 700));
  await refreshState();
  selectModule(curMod);
  // 深链接：?mod=pack 直接打开某个工具
  if (new URLSearchParams(location.search).get('keys') === 'open') {
    setTimeout(() => {
      const ks = document.querySelector('.keys');
      if (ks) {
        ks.classList.remove('collapsed');
        /* ROUND 793: 深链展开要同步 body/keybar 状态，否则 .key-pill 仍以 opacity:1 盖在抽屉左上角 */
        document.body.classList.remove('key-collapsed');
        const kb = ks.parentElement; if (kb) kb.classList.add('open');
      }
    }, 400);   // 等 selectModule 渲染完再展开
  }
  const _hv = new URLSearchParams(location.search).get('hover');
  if (_hv !== null && _hv !== '') {
    const items = document.querySelectorAll('#nav .nav-item');
    const it = items[Number(_hv) || 0];
    if (it) it.classList.add('force-hover');
  }
  const _mp = new URLSearchParams(location.search).get('menu');
  if (_mp) setTimeout(() => openMenu(_mp), 700);
  { const _nh = new URLSearchParams(location.search).get('navhover');
    if (_nh) setTimeout(() => {
      const it = document.querySelector('.nav-item[data-mod="' + _nh + '"]');
      if (it) it.classList.add('force-hover');
    }, 900); }
  if (new URLSearchParams(location.search).get('menuscroll') === 'bottom') {
    setTimeout(() => {
      const pane = [...document.querySelectorAll('.pane')].find(x => x.offsetParent);
      if (pane) pane.scrollTop = pane.scrollHeight;
    }, 1400);
  }
  const _m = new URLSearchParams(location.search).get('mod');
  if (_m) { try { selectModule(_m); } catch (e) {} }
  const _t = new URLSearchParams(location.search).get('task');
  if (_t) { try { curTask = _t; renderSubnav(); renderPanel(); } catch (e) {} }
  document.querySelectorAll('.theme-opt').forEach((b) => {
    if (b.dataset.lang) { b.onclick = () => setLang(b.dataset.lang); return; }
    b.onclick = () => setTheme(b.dataset.theme);
  });
  try {
    const st = await (await fetch('/api/settings')).json();
    applyTheme((st.settings && st.settings.theme) || 'light');  /* ROUND 19: DEFAULT THEME LIGHT */
    paintLang((st.settings && st.settings.lang) || localStorage.getItem('ti-lang') || 'zh');
  } catch (e) { applyTheme('light'); paintLang('zh'); }
  const ml = /[?&]lang=([a-z]+)/.exec(location.search);
  if (ml) paintLang(ml[1]);
  const mt = /[?&]theme=([a-z]+)/.exec(location.search);
  if (mt) setTheme(mt[1]);

  $('#ver').textContent = verLabel();
  const mo = /[?&]open=([a-z]+)/.exec(location.search);
  if (mo) openMenu(mo[1]);
  const mi = /[?&]intro=([A-Za-z0-9_-]+)/.exec(location.search);
  if (mi) openIntro(mi[1]);

  // 闪屏：至少显示 620ms，让呼吸动画看得见；?splash=hold 可卡住不消失（自测用）
  if (new URLSearchParams(location.search).get('splash') === 'hold') return;
  setTimeout(hideSplash, Math.max(0, 620 - (performance.now() - _t0)));
}

initGuide();
init().catch((e) => { try { document.title = 'ERR: ' + (e && e.message); } catch (_) {} hideSplash(); });

function keyPillWidth() {
  const pill = document.getElementById('keyPill');
  if (!pill) return 132;
  const was = pill.style.display;
  pill.style.display = 'inline-flex';
  const w = Math.ceil(pill.offsetWidth) || 132;
  pill.style.display = was;
  return w;
}

function keybarOf(keys) { return keys.parentElement; }

function setKeysOpen(keys, open) {
  if (!keys) return;
  const collapsed = keys.classList.contains('collapsed');
  if (open === !collapsed) return;
  const pw = keyPillWidth();
  const kb = keys.parentElement;
  const D = document.body.classList.contains('no-anim') ? 0 : 340;                              // 展开/收起共用同一时长
  const EASE = 'cubic-bezier(.22,.61,.36,1)';
  const kids = keys.querySelectorAll('.keys-side, .keys-body');
  keys.getAnimations().forEach(a => a.cancel());
  kids.forEach(k => k.getAnimations().forEach(a => a.cancel()));

  if (open) {
    document.body.classList.remove('key-collapsed');
    if (kb) kb.classList.add('open');
    keys.classList.remove('collapsed', 'collapsing');
    keys.style.height = ''; keys.style.width = ''; keys.style.overflow = 'hidden';
    void keys.offsetHeight;
    const th = keys.offsetHeight, tw = Math.ceil(keys.offsetWidth);
    const a = keys.animate(
      [{ width: pw + 'px', height: '32px' }, { width: tw + 'px', height: th + 'px' }],
      { duration: D, easing: EASE, fill: 'both' }
    );
    kids.forEach(k => k.animate([{ opacity: 0 }, { opacity: 1 }],
      { duration: D, easing: 'ease', fill: 'both', delay: D * 0.25 }));
    a.onfinish = () => {
      keys.getAnimations().forEach(x => x.cancel());
      kids.forEach(k => k.getAnimations().forEach(x => x.cancel()));
      keys.style.height = ''; keys.style.width = ''; keys.style.overflow = '';
    };
  } else {
    const th = keys.offsetHeight, tw = Math.ceil(keys.offsetWidth);
    keys.style.overflow = 'hidden';
    keys.classList.add('collapsing');
    const a = keys.animate(
      [{ width: tw + 'px', height: th + 'px' }, { width: pw + 'px', height: '32px' }],
      { duration: D, easing: EASE, fill: 'both' }
    );
    kids.forEach(k => k.animate([{ opacity: 1 }, { opacity: 0 }],
      { duration: D * 0.72, easing: 'ease', fill: 'both' }));
    setTimeout(() => {
      document.body.classList.add('key-collapsed');
      if (kb) kb.classList.remove('open');
    }, Math.round(D * 0.7));
    a.onfinish = () => {
      keys.getAnimations().forEach(x => x.cancel());
      kids.forEach(k => k.getAnimations().forEach(x => x.cancel()));
      keys.classList.remove('collapsing');
      keys.classList.add('collapsed');
      keys.style.height = ''; keys.style.width = ''; keys.style.overflow = '';
      document.body.classList.add('key-collapsed');
    };
  }
}

function bindKeyDrawer() {
  const keys = document.querySelector('.keys');
  const pill = document.getElementById('keyPill');
  const tog = document.getElementById('keyToggle');
  const rf = document.getElementById('keyRefresh');
  if (pill && keys) pill.onclick = (e) => { e.preventDefault(); setKeysOpen(keys, true); };
  if (tog && keys) tog.onclick = (e) => { e.preventDefault(); setKeysOpen(keys, false); };
  if (rf) rf.onclick = async (e) => {
    e.preventDefault();
    if (rf.disabled) return;
    rf.disabled = true;
    try { await refreshState(); rf.textContent = '已刷新'; }
    catch (err) { rf.textContent = '刷新失败'; }
    setTimeout(() => { rf.textContent = '刷新'; rf.disabled = false; }, 900);
  };
}

function setLogCollapsed(box, on) {
  if (!box) return;
  const pill = document.getElementById('logPill');
  const collapsed = box.classList.contains('collapsed') || document.body.classList.contains('log-collapsed');
  if (on === collapsed) return;
  const D = document.body.classList.contains('no-anim') ? 0 : 340;
  const EASE = 'cubic-bezier(.22,.61,.36,1)';
  const kids = box.querySelectorAll('.home-log-head, .home-log-body');
  box.getAnimations().forEach(a => a.cancel());
  kids.forEach(k => k.getAnimations().forEach(a => a.cancel()));
  const pw = (() => {
    if (!pill) return 108;
    const wasVis = pill.style.visibility, wasDisp = pill.style.display;
    pill.style.visibility = 'hidden'; pill.style.display = 'inline-flex';
    const w = Math.ceil(pill.offsetWidth) || 108;
    pill.style.display = wasDisp; pill.style.visibility = wasVis;
    return w;
  })();

  if (!on) {
    document.body.classList.remove('log-collapsed');
    box.classList.remove('collapsed', 'log-collapsing');
    Object.assign(box.style, { display: 'block', overflow: 'hidden' });
    box.style.width = ''; box.style.height = '';
    void box.offsetHeight;
    const tw = Math.ceil(box.offsetWidth), th = box.offsetHeight;
    const ph0 = pill ? Math.ceil(pill.offsetHeight) || 34 : 34;
    const a = box.animate(
      [{ width: pw + 'px', height: ph0 + 'px' }, { width: tw + 'px', height: th + 'px' }],
      { duration: D, easing: EASE, fill: 'both' }
    );
    kids.forEach(k => k.animate([{ opacity: 0 }, { opacity: 1 }],
      { duration: D, easing: 'ease', fill: 'both', delay: D * 0.25 }));
    a.onfinish = () => {
      box.getAnimations().forEach(x => x.cancel());
      kids.forEach(k => k.getAnimations().forEach(x => x.cancel()));
      box.style.width = ''; box.style.height = ''; box.style.overflow = '';
    };
  } else {
    const tw = Math.ceil(box.offsetWidth), th = box.offsetHeight;
    box.style.overflow = 'hidden';
    box.classList.add('log-collapsing');
    const ph = pill ? Math.ceil(pill.offsetHeight) || 34 : 34;
    const a = box.animate(
      [{ width: tw + 'px', height: th + 'px' }, { width: pw + 'px', height: ph + 'px' }],
      { duration: D, easing: EASE, fill: 'both' }
    );
    kids.forEach(k => k.animate([{ opacity: 1 }, { opacity: 0 }],
      { duration: D * 0.72, easing: 'ease', fill: 'both' }));
    setTimeout(() => {
      document.body.classList.add('log-collapsed');
    }, Math.round(D * 0.7));
    a.onfinish = () => {
      box.getAnimations().forEach(x => x.cancel());
      kids.forEach(k => k.getAnimations().forEach(x => x.cancel()));
      box.classList.remove('log-collapsing');
      box.classList.add('collapsed');
      box.style.width = ''; box.style.height = ''; box.style.overflow = '';
      document.body.classList.add('log-collapsed');
    };
  }
}

function bindHomeLog() {
  const pill = document.getElementById('logPill');
  const box0 = document.getElementById('homeLogBox');
  if (pill && box0) pill.onclick = () => { setLogCollapsed(box0, false); };
  const box = document.getElementById('homeLogBox');
  if (box0 && box0.classList.contains('collapsed')) document.body.classList.add('log-collapsed');
  const tab = document.getElementById('homeLogToggle');
  const close = document.getElementById('homeLogClose');
  if (box && tab) tab.onclick = () => setLogCollapsed(box, false);
  if (box && close) close.onclick = () => setLogCollapsed(box, true);
}

/* ROUND 93: 新版本第一次打开时，把更新日志直接展开给用户看；其它时候保持原样 */
async function autoOpenChangelogOnNewVersion() {
  const cur = String((CATALOG && CATALOG.app && CATALOG.app.version) || '').trim();
  if (!cur || window.__tiLogChecked) return;
  window.__tiLogChecked = true;
  let seen = '';
  try { seen = localStorage.getItem('ti-seen-ver') || ''; } catch (_) {}
  const res = await api('/api/update-result', {}).catch(() => null);
  const report = (res && res.result) || {};
  const pending = report.current === cur && report.changelog;
  /* ROUND 798: 每次（首次使用 / 升级后）第一次打开这个版本都弹一次更新日志 */
  if (!pending && seen === cur) return;
  const _show = () => {
    const box = document.getElementById('homeLogBox');
    if (!box) return;
    const logTab = box.querySelector('.log-tab[data-view="log"]');
    if (logTab) logTab.click();
    else setLogCollapsed(box, false);
    try { localStorage.setItem('ti-seen-ver', cur); } catch (_) {}
    if (pending) api('/api/update-result', { seen: cur }).catch(() => {});
  };
  setTimeout(() => {
    const gm = document.getElementById('guideMask');
    const guideShowing = gm && (!gm.hidden || (window.__tiGuideWillShow && !window.__tiGuideClosed));
    if (guideShowing) { window.__tiAfterGuide = _show; return; }
    _show();
  }, 1100);
}

/* ==== ROUND 17: CHANGELOG CARD WITH PLAN TAB ==== */
(function () {
  var ROAD_EN = [
    'Update plan (in priority order)',
    '',
    '1. Built-in AI localization channel',
    '   Batch-translate and write back locres / uasset strings inside TI UETOOLS,',
    '   with glossary and context injection and no external plugins.',
    '',
    '2. Custom themes',
    '   User-level control over accent colour, background, corner radius and font size;',
    '   save as presets and import/export them for sharing.'
  ].join('\n');
  var ROAD = [
    '更新计划（按优先级推进）',
    '',
    '1. 内置 AI 本地化通道',
    '   在工具箱内完成 locres / uasset 文本的批量翻译与回写；',
    '   支持术语表与上下文注入，不依赖外部插件。',
    '',
    '2. 自定义主题',
    '   支持主色、背景、圆角与字号的用户级配置；',
    '   可存为预设并导入导出，便于分发与复用。'
  ].join('\n');

  function init() {
    var box = document.getElementById('homeLogBox');
    var body = document.getElementById('homeLog');
    if (!box || !body) return;
    var tabs = Array.prototype.slice.call(box.querySelectorAll('.log-tab'));
    var refresh = document.getElementById('logRefresh');
    var pill = document.getElementById('logPill');
    var current = 'log';

    function isEn() {
      return !!(window.I18N && I18N.lang && I18N.lang() === 'en');
    }
    function paintTabs() {
      tabs.forEach(function (t) { t.classList.toggle('on', t.dataset.view === current); });
    }
    function renderPlan() {
      body.textContent = isEn() ? ROAD_EN : ROAD;
    }
    /* ROUND 18: LOG CARD ANIMATION
       ① 首次打开前先把日志正文取回来，否则按“加载中…”的高度做展开动画，正文到达后卡片会猛地长高；
       ② 切 tab 时给卡片做高度过渡 + 内容淡入上移，不再硬切。 */
    var EASE = 'cubic-bezier(.22,.61,.36,1)';
    function isAnimated() {
      return !document.body.classList.contains('no-anim');
    }
    function swapTo(which) {
      if (which === 'road') {
        ++changelogRequest;
        renderPlan();
        return Promise.resolve();
      }
      return loadChangelog();
    }
    function playSwap(prev, oldH) {
      if (!isAnimated() || prev === current) return;
      var newH = box.offsetHeight;
      if (Math.abs(newH - oldH) > 1) {
        box.style.overflow = 'hidden';
        var a = box.animate(
          [{ height: oldH + 'px' }, { height: newH + 'px' }],
          { duration: 220, easing: EASE, fill: 'both' }
        );
        a.onfinish = function () {
          try { a.cancel(); } catch (e) {}
          box.style.overflow = '';
        };
        a.oncancel = function () { box.style.overflow = ''; };
      }
      var b = body.animate(
        [{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'translateY(0)' }],
        { duration: 220, easing: 'ease-out' }
      );
      b.onfinish = function () { try { b.cancel(); } catch (e) {} };
    }
    function show(which) {
      if (which !== 'log' && which !== 'road') which = 'log';
      var prev = current;
      var oldH = box.offsetHeight;
      current = which;
      paintTabs();
      if (refresh) refresh.style.display = (which === 'road') ? 'none' : '';
      return swapTo(which).then(function () {
        if (current !== which) return;
        setLogCollapsed(box, false);
        playSwap(prev, oldH);
      });
    }

    tabs.forEach(function (t) {
      t.onclick = function (e) { e.preventDefault(); show(t.dataset.view); };
    });
    if (pill) pill.onclick = function (e) { e.preventDefault(); show(current); };
    var toggle = document.getElementById('homeLogToggle');
    if (toggle) toggle.onclick = function (e) { e.preventDefault(); show(current); };
    paintTabs();

    // 语言切换：若正停在更新计划，正文按新语言重出一次
    if (window.I18N && I18N.apply) {
      var _apply = I18N.apply;
      I18N.apply = function (l) {
        _apply.call(I18N, l);
        /* ROUND 86: 语言一变，使用说明里的高亮也跟着走 */
        try { if (window.__paintGuideLang) window.__paintGuideLang(); } catch (e) {}
        if (current === 'road') renderPlan();
        /* ROUND 44: 日志卡开着时切语言，正文也跟着换 */
        if (current === 'log' && typeof loadChangelog === 'function') {
          try { loadChangelog(); } catch (e) {}
        }
      };
    }
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { setTimeout(init, 260); });
  } else {
    setTimeout(init, 260);
  }
})();


/* 支持我：用系统浏览器打开爱发电，避免 WebView2 内嵌打开 */
(function () {
  var a = document.getElementById('supportMe');
  if (!a) return;
  a.addEventListener('click', function (e) {
    e.preventDefault();
    fetch('/api/link', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: a.getAttribute('href') }),
    }).catch(function () { window.open(a.getAttribute('href'), '_blank'); });
  });
})();

/* ==== ROUND 131: 自绘下拉（原生 select 长得和输入框不一致） ==== */
let __selPop = null;
function closeSelPop() {
  if (__selPop && __selPop.__onScroll) {
    window.removeEventListener('scroll', __selPop.__onScroll, true);
    __selPop.__onScroll = null;
  }
  var p = __selPop;
  __selPop = null;
  if (p && p.querySelectorAll) {
    p.querySelectorAll('.hint-band').forEach(function (b) { b.remove(); });
    try { hideAllBands(); } catch (e) {}
    p.querySelectorAll(HINT_SEL).forEach(function (el) { el.classList.remove('more-top', 'more-bottom'); });
  }
  popOut(p);
}

/* ROUND 279: 切模块 / 关弹层 / 开放大窗时清掉所有渐隐带 */
function hideAllBands() {
  document.querySelectorAll('.hint-band').forEach(function (b) { b.remove(); });
  document.querySelectorAll('.more-top, .more-bottom').forEach(function (el) { el.classList.remove('more-top', 'more-bottom'); });
  document.querySelectorAll(HINT_SEL).forEach(function (el) { el.__bands = null; });
}
function openSelPop(sel, btn, sync) {
  if (__selPop && __selPop.__anchor === btn) { return; }
  closeSelPop();
  const pop = document.createElement('div');
  pop.className = 'sel-pop';
  const cur = sel.value;
  const opts = Array.from(sel.options);
  let list = pop;
  if (opts.length > 7) {
    // ROUND 184: 选项多（进程列表 / mapping 列表）时给个搜索框
    const sb = document.createElement('div');
    sb.className = 'sel-search';
    const si = document.createElement('input');
    si.type = 'text';
    si.placeholder = '搜索';
    si.spellcheck = false;
    si.autocomplete = 'off';
    sb.appendChild(si);
    pop.appendChild(sb);
    pop.classList.add('sel-pop-split');
    list = document.createElement('div');
    list.className = 'sel-list';
    pop.appendChild(list);
    si.oninput = function () {
      const q = si.value.trim().toLowerCase();
      Array.from(list.children).forEach(function (n) {
        n.hidden = q ? n.textContent.toLowerCase().indexOf(q) < 0 : false;
      });
      list.scrollTop = 0;
      if (pop.__place) pop.__place();
    };
    si.onkeydown = function (ev) {
      if (ev.key === 'Escape') { ev.stopPropagation(); closeSelPop(); }
    };
    setTimeout(function () { try { si.focus(); } catch (e) {} }, 30);
  }
  opts.forEach(function (o) {
    const it = document.createElement('div');
    it.className = 'sel-item' + (o.value === cur ? ' on' : '');
    it.textContent = o.textContent;
    it.onclick = function (ev) {
      ev.stopPropagation();
      sel.value = o.value;
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      sync();
      closeSelPop();
    };
    list.appendChild(it);
  });
  document.body.appendChild(pop);

  // ROUND 184/186: 视口坐标 + fixed，弹层永远贴着触发按钮（过滤后就地重算）
  pop.style.position = 'fixed';
  const place = function () {
    const r = btn.getBoundingClientRect();
    pop.style.minWidth = Math.round(r.width) + 'px';
    const pw = pop.offsetWidth || r.width;
    pop.style.left = Math.round(Math.max(6, Math.min(r.left, window.innerWidth - pw - 8))) + 'px';
    const ph = pop.offsetHeight;
    let top = r.bottom + 6;
    if (top + ph > window.innerHeight - 8) top = r.top - ph - 6;
    top = Math.max(8, Math.min(top, window.innerHeight - ph - 8));
    pop.style.top = Math.round(top) + 'px';
  };
  place();
  pop.__place = place;

  setTimeout(function () {
    if (typeof bindScrollHint === 'function') { bindScrollHint(pop); paintScrollHint(pop); }
  }, 0);
  pop.__paint = function () {
    if (typeof paintScrollHint === 'function') { paintScrollHint(pop); if (list && list !== pop) paintScrollHint(list); }
  };
  pop.__anchor = btn;
  __selPop = pop;
  setTimeout(function () { if (pop.__paint) pop.__paint(); }, 0);
  // ROUND 185: 只在「弹层之外的容器」滚动时收起；在弹层里滚列表不算
  const bye = function (ev) {
    if (pop.contains(ev.target)) return;
    const rb = btn.getBoundingClientRect();
    if (rb.bottom < 0 || rb.top > window.innerHeight) { closeSelPop(); return; }
    if (pop.__place) pop.__place();
  };
  pop.__onScroll = bye;
  window.addEventListener('scroll', bye, { capture: true });
}

function enhanceSelect(sel) {
  if (!sel || sel.dataset.enh === '1' || sel.classList.contains('sel-native')) return;
  sel.dataset.enh = '1';
  sel.classList.add('sel-native');
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'sel-btn';
  const sync = () => {
    const o = sel.options[sel.selectedIndex];
    btn.textContent = o ? o.textContent : '';
    btn.classList.toggle('empty', !sel.value);
    /* ROUND 296: 不要 title —— 悬停时系统会弹一个同样的文字气泡，看起来像"第二个控件" */
    btn.removeAttribute('title');
    btn.setAttribute('aria-label', o ? o.textContent : '');
  };
  sel.parentNode.insertBefore(btn, sel.nextSibling);
  /* ROUND 308: 不再挪走 select（挪走会让下拉按钮在重绘时丢失）。
     原生 select 只靠 CSS 隐藏，不占位、不画文字。 */
  btn.onclick = (ev) => {
    ev.stopPropagation();
    /* ROUND 312: 还没点过「刷新」（列表还是占位）就不弹搜索面板，
       也不自动去拉；只提示一句 */
    if (!sel.value && sel.options.length <= 1 && sel.getAttribute('data-allow-empty') !== '1') {
      try { setStatus(TT('先点「刷新」列出进程', 'Click Refresh to list processes')); } catch (e) {}
      return;
    }
    openSelPop(sel, btn, sync); };
  sel.__tiSync = sync;
  sel.__tiBtn = btn;
  sel.addEventListener('change', sync);
  if (sel.id === 'tmProc' || sel.id === 'tmLanguage') {
    btn.setAttribute('aria-describedby', sel.getAttribute('aria-describedby') || '');
    const syncOptions = () => {
      btn.disabled = sel.disabled;
      sync();
    };
    new MutationObserver(syncOptions).observe(sel, {
      childList: true, attributes: true, attributeFilter: ['disabled']
    });
    syncOptions();
  }
  sync();
}
function enhanceAllSelects(root) {
  (root || document).querySelectorAll('select:not(.sel-native)').forEach(enhanceSelect);
  /* ROUND 299: 兜底去重 —— 同一行只允许一个自绘下拉按钮 */
  /* ROUND 769b: 标记了 data-multi-sel 的行允许两个自绘下拉（快速换 mapping + UE 版本同排） */
  document.querySelectorAll('.tp-row, .tp-acts, .row-inline').forEach(function (r) {
    if (r.dataset.multiSel === '1') return;
    var bs = r.querySelectorAll('.sel-btn');
    for (var i = 1; i < bs.length; i++) bs[i].remove();
  });
}
document.addEventListener('click', (e) => {
  /* ROUND 313: 点导航换工具时不在这里关，交给 selectModule 做“定格淡出” */
  try { if (e.target && e.target.closest && e.target.closest('.nav-item')) return; } catch (e2) {}
  closeSelPop();
}, true);
window.addEventListener('resize', () => closeSelPop());
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSelPop(); }, true);

/* ROUND 274: 后台降负载 + 动画结束后收回合成层 */
(function () {
  function resumeRuns() {
  try {
    Object.keys(RUNS).forEach(function (k) {
      const st = RUNS[k];
      if (!st || !st.running) return;
      st.__lastPoll = 0;
      try { poll(k); } catch (e) {}
      if (k === runKey()) { try { paintRunState(k); } catch (e) {} }
    });
  } catch (e) {}
}
function setBg(on) {
    document.body.classList.toggle('win-bg', !!on);
    window.__tiIdle = !!on;              /* ROUND 276: 后台就停掉自己所有的轮询/心跳 */
    try { document.documentElement.classList.toggle('ti-idle', !!on); } catch (e) {}
  }
  window.addEventListener('blur', function () { setBg(true); });
  window.addEventListener('focus', function () { setBg(false); });
  document.addEventListener('visibilitychange', function () { setBg(document.hidden); });
  /* ROUND 284: 启动时不要把自己当成后台，否则主页工具栏的入场动画会被冻结 */
})();

/* ROUND 275: 预热放大窗口的合成层，避免第一次打开掉帧 */
(function () {
  function prewarm() {
    try {
      if (document.querySelector('.zoom-mask')) return;
      var box = document.getElementById('assetbox');
      if (!box) return;
      var mask = document.createElement('div');
      mask.className = 'zoom-mask zoom-prewarm';
      mask.style.opacity = '0';
      mask.style.pointerEvents = 'none';
      var win = document.createElement('div');
      win.className = 'zoom-win';
      var body = document.createElement('div');
      body.className = 'zoom-win-body';
      var copy = box.cloneNode(true);
      copy.querySelectorAll('[id]').forEach(function (n) { n.removeAttribute('id'); });
      copy.removeAttribute('id');
      body.appendChild(copy);
      win.appendChild(body);
      mask.appendChild(win);
      document.body.appendChild(mask);
      var an = win.animate(
        [{ transform: 'scale(.96)', filter: 'blur(10px)' }, { transform: 'none', filter: 'blur(0px)' }],
        { duration: 520, easing: 'cubic-bezier(.16,1,.3,1)' }
      );
      an.onfinish = function () {
        try { document.body.removeChild(mask); } catch (e) {}
      };
      setTimeout(function () { try { if (mask.parentNode) mask.parentNode.removeChild(mask); } catch (e) {} }, 1400);
    } catch (e) {}
  }
  if (document.readyState === 'complete') setTimeout(prewarm, 1600);
  else window.addEventListener('load', function () { setTimeout(prewarm, 1600); });
})();

/* ROUND 304b: 一改就亮“保存” */
document.addEventListener('input', function (e) {
  var el = e.target;
  if (!el || !el.closest) return;
  if (el.closest('#pane_settings') || el.id === 'perf_fps') {
    if (settingsSnapshot() !== __setBase) setDirtyMark(true);
  }
}, true);
document.addEventListener('change', function (e) {
  var el = e.target;
  if (!el || !el.closest) return;
  if (el.closest('#pane_settings') || el.id === 'perf_fps') {
    if (settingsSnapshot() !== __setBase) setDirtyMark(true);
  }
}, true);

window.addEventListener('DOMContentLoaded', function () {
  var sv = document.getElementById('msave');
  if (sv && !sv.__bound) {
    sv.__bound = 1;
    sv.onclick = function (ev) { ev.stopPropagation(); persistSettings(); };
  }
  var cl = document.getElementById('mclose');
  if (cl && !cl.__savedBound) {
    cl.__savedBound = 1;
    cl.addEventListener('click', function () { if (__setDirty) { try { persistSettings(); } catch (e) {} } }, true);
  }
});


/* ===================== ROUND 700: 文本溯源面板 ===================== */
(function () {
  const q = s => document.querySelector(s);
  const ST = { items: [], groups: new Map(), filtered: [], sel: new Set(), selectedVisible: 0,
    current: null, rowHeight: 32, from: 0, to: 0, frame: 0, detail: 0, busy: false,
    detailText: '', detailHits: [], detailPins: [], detailGroup: null };
  const box = q('#textmapbox'), list = q('#tmList'), detail = q('#tmDetail');
  const search = q('#tmSearch'), root = q('#tmIdxDir'), proc = q('#tmProc');
  const status = msg => { q('#tmStatus').textContent = msg; };
  const escape = s => esc(s == null ? '' : s).replace(/"/g, '&quot;');
  const chosen = () => ST.sel.size ? ST.items.filter(group => ST.sel.has(group)) : ST.filtered;

  const language = q('#tmLanguage');
  /* ROUND 730: 游戏语言锁。ocr = 对应的 Windows OCR 语言包 tag（可多个候选）。 */
  const GAME_LANGS = {
    auto: { name: '自动', ocr: [] },
    en: { name: '英语', ocr: ['en-US', 'en-GB'] },
    'zh-Hans': { name: '简体中文', ocr: ['zh-Hans-CN', 'zh-CN'] },
    'zh-Hant': { name: '繁体中文', ocr: ['zh-Hant-TW', 'zh-Hant-HK', 'zh-TW'] },
    ja: { name: '日本語', ocr: ['ja', 'ja-JP'] },
    ko: { name: '한국어', ocr: ['ko', 'ko-KR'] },
    ru: { name: 'Русский', ocr: ['ru', 'ru-RU'] },
    de: { name: 'Deutsch', ocr: ['de-DE', 'de'] },
    fr: { name: 'Français', ocr: ['fr-FR', 'fr'] },
    es: { name: 'Español', ocr: ['es-ES', 'es-MX'] },
    pt: { name: 'Português', ocr: ['pt-BR', 'pt-PT', 'pt'] },
    it: { name: 'Italiano', ocr: ['it-IT', 'it'] },
  };
  let installedOcr = [];
  const position = row => row.rect ? '窗口位置 (' + row.rect[0] + ', ' + row.rect[1] +
    ') · ' + row.rect[2] + ' × ' + row.rect[3] + ' px' : '当前画面';
  const kindTag = r => r.kind === 'screen' ? '画面' : (r.kind === 'u16' ? 'UTF-16' : 'UTF-8');
  const where = r => r.pkg || (r.rect ? position(r) : (r.module || '进程内存'));
  const detailInfo = r => r.rect ? position(r) : [r.addr, r.module,
    r.kind === 'screen' ? '' : (r.kind === 'u16' ? 'UTF-16LE' : 'UTF-8')].filter(Boolean).join(' · ');

  function clearFrame(message = '选择左侧文字，查看来源和位置。') {
    ST.detail++;
    ST.current = null;
    ST.frame++;
    ST.items = [];
    ST.groups.clear();
    ST.sel.clear();
    detail.innerHTML = '<div class="tm-empty">' + String(message).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') + '</div>';
    render();
  }

  const ocrTag = () => {
    const info = GAME_LANGS[language.value];
    if (!info || language.value === 'auto') return 'auto';
    for (const tag of info.ocr) {
      const hit = installedOcr.find(x => x.tag.toLowerCase() === tag.toLowerCase());
      if (hit) return hit.tag;
    }
    return '';
  };

  function syncLanguageHint() {
    language.__tiSync?.();
    const hint = q('#tmOcrHint');
    const code = language.value, info = GAME_LANGS[code];
    if (!info) { hint.textContent = '锁定抓取文本的语种。'; return; }
    if (code === 'auto') {
      hint.textContent = installedOcr.length
        ? '自动：内存不限语言；画面用本机 OCR（' + installedOcr.map(x => x.tag).join(' / ') + '），可能混语种。'
        : '自动：内存不限语言；本机未发现 Windows OCR 语言包，画面识别不可用。';
      return;
    }
    const tag = ocrTag();
    hint.textContent = tag
      ? '已锁定 ' + info.name + '：内存只留 ' + info.name + ' 文本；画面用 ' + tag + ' 识别。'
      : '已锁定 ' + info.name + '：内存只留 ' + info.name + ' 文本；本机未装 ' + info.name + ' OCR 包（画面不可用）。';
  }

  async function loadLanguages() {
    try {
      const r = await api('/api/textmap/languages');
      installedOcr = r.ok && Array.isArray(r.languages)
        ? r.languages.map(l => ({ tag: l.tag, name: l.name })) : [];
    } catch (_) {
      installedOcr = [];
    }
    try {
      const saved = localStorage.getItem('ti-tm-game-language');
      if (saved && GAME_LANGS[saved]) language.value = saved;
    } catch (_) {}
    syncLanguageHint();
  }

  function describeProcess() {
    proc.__tiSync?.();
    const selected = proc.selectedOptions[0];
    proc.title = proc.value ? selected.textContent : '';
    q('#tmProcHint').textContent = proc.value
      ? 'PID ' + proc.value + (selected.dataset.window ? ' · ' + selected.dataset.window : '')
      : '选游戏进程（Shipping.exe）';
  }

  async function loadProcs() {
    const refresh = q('#tmProcRefresh'), hint = q('#tmProcHint');
    if (refresh.disabled) return;
    const oldPid = proc.value;
    refresh.disabled = proc.disabled = q('#tmGrab').disabled = q('#tmGrabMem').disabled = true;
    hint.textContent = '正在刷新…';
    try {
      const r = await api('/api/procs', {});
      const games = (r.procs || []).filter(x => x.game || /shipping|deluded|^unrealeditor|^ue4editor/i.test(x.name));
      const previous = proc.value;
      proc.replaceChildren(new Option('选择游戏进程', ''));
      for (const game of games) {
        const text = game.name + '  ·  PID ' + game.pid + (game.title ? '  ·  ' + game.title : '');
        const option = new Option(text, String(game.pid));
        option.dataset.window = game.title || '';
        proc.add(option);
      }
      const preferred = games.find(x => String(x.pid) === previous)
        || games.find(x => /shipping/i.test(x.name + ' ' + (x.title || '')))
        || games.find(x => /deluded/i.test(x.name + ' ' + (x.title || '')));
      proc.value = preferred ? String(preferred.pid) : '';
      describeProcess();
      if (!games.length) hint.textContent = r.procs?.length ? '未找到游戏，请启动后刷新' : '没枚举到进程（提权后再试）';
    } catch (e) {
      proc.replaceChildren(new Option('选择游戏进程', ''));
      hint.textContent = '刷新失败，请重试';
    } finally {
      refresh.disabled = proc.disabled = q('#tmGrab').disabled = q('#tmGrabMem').disabled = false;
      if (oldPid !== proc.value) { clearFrame(); status('就绪'); }
    }
  }

  function updateSelection() {
    q('#tmSel').textContent = '选中 ' + ST.sel.size;
    const all = q('#tmAll');
    const n = ST.selectedVisible;
    all.checked = !!n && n === ST.filtered.length;
    all.indeterminate = !!n && !all.checked;
    all.disabled = !ST.filtered.length;
  }

  function selectVisible(checked) {
    for (const row of ST.filtered) {
      if (checked) ST.sel.add(row);
      else ST.sel.delete(row);
    }
    ST.selectedVisible = checked ? ST.filtered.length : 0;
    // 只更新已加载行，保留列表滚动、详情和当前行。后续分页仍从 sel 取状态。
    for (const cb of list.querySelectorAll('.tm-cb')) {
      cb.checked = checked;
      cb.closest('.tm-row').classList.toggle('on', checked);
    }
    updateSelection();
  }

  // 仅在接收一批新结果时建组。空串和纯符号不共享键，原文不做 trim 或大小写转换。
  const BUFFER = 40;
  let filterTimer = 0, scrollFrame = 0;
  const pause = () => new Promise(resolve => setTimeout(resolve, 0));
  async function acceptRows(rows, frame) {
    const groups = new Map(), items = [];
    status('正在整理 ' + rows.length + ' 条记录…');
    await pause();
    let until = performance.now() + 6;
    for (let i = 0; i < rows.length; i++) {
      if (!(i % 64) && performance.now() >= until) {
        await pause();
        until = performance.now() + 6;
      }
      if (frame !== ST.frame) return false;
      const row = rows[i], text = row.text || '';
      const key = /[\p{L}\p{N}]/u.test(text) ? text : row;
      let group = groups.get(key);
      if (!group) {
        group = {text, rows:[], label:text.toLowerCase()};
        groups.set(key, group);
        items.push(group);
      }
      group.rows.push(row);
    }
    ST.groups = groups;
    ST.items = items;
    render();
    return true;
  }

  function rowHTML(group, index) {
    const r = group.rows[0], n = group.rows.length, source = where(r);
    const sel = ST.sel.has(group), active = ST.current === group;
    const meta = n > 1 ? '×' + n : (r.pkg || r.key ? '已匹配' : kindTag(r));
    return '<div class="tm-row' + (sel ? ' on' : '') + (active ? ' current' : '') + '" data-index="' + index + '">' +
      '<input type="checkbox" class="tm-cb" aria-label="选中此行"' + (sel ? ' checked' : '') + '>' +
      '<button type="button" class="tm-text" title="' + escape(group.text) + '">' +
      escape(group.text.replace(/[\r\n]+/g,' ')) + '</button>' +
      '<span class="tm-pkg" title="' + escape(source) + '">' + escape(source.replace('/Game/', '')) + '</span>' +
      '<span class="tm-meta" title="' + meta + '">' + meta + '</span></div>';
  }

  function drawWindow(force = false) {
    const rows = ST.filtered, n = rows.length;
    if (!n || !list.clientHeight) return;
    const top = list.scrollTop, h = ST.rowHeight;
    const first = Math.max(0, Math.floor((top - 6) / h));
    const last = Math.min(n, Math.ceil((top + list.clientHeight) / h));
    // 在缓冲区中滚动不触碰 DOM。越过阈值才回收视口外节点。
    if (!force && (ST.from === 0 || first >= ST.from + BUFFER/2)
        && (ST.to === n || last <= ST.to - BUFFER/2)) return;
    const from = Math.max(0, first - BUFFER), to = Math.min(n, last + BUFFER);
    const spacer = count => '<div aria-hidden="true" style="height:' + (count * h) + 'px"></div>';
    const focused = document.activeElement;
    const focusIndex = list.contains(focused) ? focused.closest('.tm-row')?.dataset.index : null;
    list.innerHTML = spacer(from) + rows.slice(from,to).map((g,i) => rowHTML(g,from+i)).join('') + spacer(n-to);
    ST.from = from; ST.to = to;
    const sample = list.querySelector('.tm-row');
    if (sample && force) {
      const actual = parseFloat(getComputedStyle(sample).height);
      if (actual > 0 && Math.abs(actual-h) > 0.01) {
        ST.rowHeight = actual;
        drawWindow(true);
        return;
      }
    }
    if (focusIndex != null) {
      const target = focused.classList.contains('tm-cb') ? '.tm-cb' : '.tm-text';
      list.querySelector('[data-index="' + focusIndex + '"] ' + target)?.focus({preventScroll:true});
    }
  }

  function scheduleDraw() {
    if (scrollFrame) return;
    scrollFrame = requestAnimationFrame(() => { scrollFrame = 0; drawWindow(); });
  }

  function render() {
    clearTimeout(filterTimer);
    filterTimer = 0;
    const f = search.value.toLowerCase();
    ST.filtered = f ? ST.items.filter(g => g.label.includes(f) || g.rows.some(
      r => r.pkg?.toLowerCase().includes(f) || r.key?.toLowerCase().includes(f))) : ST.items;
    ST.selectedVisible = f && ST.sel.size
      ? ST.filtered.reduce((n, g) => n + Number(ST.sel.has(g)), 0) : ST.sel.size;
    q('#tmCount').textContent = ST.items.length + ' 条' +
      (ST.filtered.length === ST.items.length ? '' : '（筛出 ' + ST.filtered.length + '）');
    ST.from = ST.to = 0;
    list.scrollTop = 0;
    if (ST.filtered.length) drawWindow(true);
    else list.innerHTML = '<div class="tm-empty">' + (ST.items.length
      ? '没有符合筛选条件的文本。' : '选择游戏后点「查代码文本」或「抓当前画面」。') + '</div>';
    updateSelection();
  }

  async function copy(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (_) {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      try { return document.execCommand('copy'); } finally { ta.remove(); }
    }
  }

  function showRecords(group, container) {
    if (!group) return;
    let pos = 0;
    const records = group.rows;
    const append = () => {
      const block = records.slice(pos, pos+200);
      pos += block.length;
      container.insertAdjacentHTML('beforeend', block.map(r =>
        '<div class="tm-hfile">' + escape(detailInfo(r)) + '</div>').join(''));
      if (pos < records.length) {
        const next = document.createElement('button');
        next.type = 'button'; next.className = 'mini';
        next.textContent = '更多记录（' + pos + '/' + records.length + '）';
        next.onclick = () => { next.remove(); append(); };
        container.append(next);
      }
    };
    append();
  }

  function showHit(h, container, text, opt) {
    const ST = (opt && opt.state) || pages.local.state;
    const status = (opt && opt.status) || pages.local.status;
    const block = document.createElement('div');
    block.className = 'tm-hit';
    block.innerHTML = '<div class="tm-hpkg">' + escape(h.pkg) + '</div>' +
      (h.key ? '<span class="tm-key">locres key · ' + escape(h.key) + '</span>' : '') +
      '<div class="tm-hfile">' + (h.pak ? 'PAK · ' + escape(h.pak.split(/[\\/]/).pop()) + '<br>' : '') +
      escape(h.entry || h.file) + '</div>';
    if (h.file) {
      const button = document.createElement('button');
      button.type = 'button'; button.className = 'mini tm-reveal';
      button.textContent = '在资源管理器里定位';
      button.onclick = async () => {
        try {
          const r = await api('/api/textmap/open', {path:h.pak || h.file});
          if (!r.ok) status(r.error || '无法定位文件');
        } catch (e) { status('定位失败，' + e.message); }
      };
      block.append(button);
      if (text && /\.(uasset|umap|uexp)$/i.test(h.file)) {
        const pin = document.createElement('button');
        pin.type = 'button'; pin.className = 'mini tm-pin-btn'; pin.textContent = '精准定位';
        pin.style.marginLeft = '6px';
        pin.onclick = async () => {
          const old = block.querySelector('.tm-pin');
          if (old) old.remove();
          pin.disabled = true; pin.textContent = '定位中…';
          status('正在用 UAssetGUI 解析 ' + h.file.split(/[\\/]/).pop() + ' …');
          try {
            const r = await api('/api/textmap/pin', h.pak
              ? {pak:h.pak, entry:h.entry || h.file, path:h.file, text, aes:pakKey()}
              : {path:h.file, text});
            if (!r.ok) throw new Error(r.error || '解析失败');
            {
              const pe = { file: h.file, entry: h.entry || '', pak: h.pak || '', pkg: h.pkg || '', result: r };
              const pi = ST.detailPins.findIndex(x => x.file === pe.file && x.entry === pe.entry);
              if (pi >= 0) ST.detailPins[pi] = pe; else ST.detailPins.push(pe);
            }
            const box = document.createElement('div'); box.className = 'tm-pin';
            if (!r.hits || !r.hits.length) {
              box.innerHTML = '<div class="tm-hfile">UAssetGUI 解析成功，但属性里没找到这句原文。</div>';
            } else {
              const html = ['<div class="tm-hfile">共 ' + r.total + ' 处' +
                (r.total > r.hits.length ? '（显示前 ' + r.hits.length + ' 处）' : '') + '</div>'];
              for (const x of r.hits.slice(0, 30)) {
                html.push('<div class="tm-pin-row"><b>Export ' + x.export + '</b> · ' + escape(x.object) +
                  (x.class ? ' · ' + escape(x.class) : '') +
                  '<br><span class="tm-pin-path">' + escape(x.path) + '</span>' +
                  '<br><span class="tm-hfile">' + escape((x.value || '').slice(0, 240)) + '</span></div>');
              }
              if (r.offsets && r.offsets.length) {
                html.push('<div class="tm-hfile">字节位置：' + r.offsets.map(o =>
                  escape(o.file) + '@0x' + Number(o.offset).toString(16).toUpperCase()).join('、') + '</div>');
              }
              box.innerHTML = html.join('');
              if (!h.pak && r.file) {
                const rows = box.querySelectorAll('.tm-pin-row');
                for (let i = 0; i < rows.length && i < r.hits.length; i++) {
                  const x = r.hits[i];
                  const jb = document.createElement('button');
                  jb.type = 'button'; jb.className = 'mini tm-jump-btn'; jb.textContent = '在 UAssetGUI 跳转';
                  jb.style.marginLeft = '6px';
                  jb.onclick = async () => {
                    jb.disabled = true; jb.textContent = '跳转中…';
                    status('正在打开 UAssetGUI 并跳转 Export ' + x.export + ' …');
                    try {
                      const jr = await api('/api/textmap/jump', {file: r.file, export: x.export, path: x.path, text: x.value || text});
                      if (!jr.ok) throw new Error(jr.error || '跳转失败');
                      status(jr.msg || ('已打开 UAssetGUI 并跳转至 Export ' + x.export));
                    } catch (e) { status('跳转失败，' + e.message); }
                    finally { jb.disabled = false; jb.textContent = '在 UAssetGUI 跳转'; }
                  };
                  rows[i].appendChild(jb);
                }
              }
            }
            block.append(box);
            status('精准定位完成：' + (r.hits ? r.hits.length : 0) + ' 处 · ' + r.seconds + 's');
          } catch (e) {
            status('精准定位失败，' + e.message);
          } finally {
            pin.disabled = false; pin.textContent = '精准定位';
          }
        };
        block.append(pin);
      }
    }
    container.append(block);
  }


  /* ROUND 743: 导出 原文/数据/路径/精确位置 到 <outdir>/TEXT/文本.txt */
  async function exportTxt(event, state=pages.local.state, panel=pages.local.detail, report=pages.local.status) {
    const ST = state, detail = panel, status = report;
    const text = ST.detailText;
    if (!text) { status('请先查询或选择一条原文'); return; }
    const btn = detail.querySelector('.tm-export1');
    if (btn) { btn.disabled = true; btn.textContent = '导出中…'; }
    try {
      if (!ST.detailPins.length) {
        const target = (ST.detailHits || []).find(h => h.file && /\.(uasset|umap|uexp)$/i.test(h.file));
        if (target) {
          status('正在精准定位 ' + target.file.split(/[\\/]/).pop() + ' …');
          try {
            const r = await api('/api/textmap/pin', target.pak
              ? {pak:target.pak, entry:target.entry || target.file, path:target.file, text, aes:pakKey()}
              : {path:target.file, text});
            if (r.ok) ST.detailPins.push({file: target.file, entry: target.entry || '', pak: target.pak || '', pkg: target.pkg || '', result: r});
          } catch (_) { /* 精准定位失败也继续导出其余内容 */ }
        }
      }
      const rows = (ST.detailGroup && ST.detailGroup.rows) || [];
      const r = await api('/api/textmap/export_txt', {text, rows, source: ((rows || []).some(r => r.addr || r.rect) ? 'proc' : 'local'), hits: ST.detailHits || [], pins: ST.detailPins || []});
      if (!r.ok) throw new Error(r.error || '导出失败');
      status('已导出 ' + r.path);
    } catch (e) {
      status('导出失败，' + e.message);
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = '导出'; }
    }
  }

  function processDetail(text, group) {
    ST.detail++;
    ST.detailText = text;
    ST.detailGroup = group;
    ST.detailHits = [];
    ST.detailPins = [];
    const header = document.createElement('div'), records = document.createElement('div');
    header.className = 'tm-dhead';
    records.className = 'tm-records';
    const original = document.createElement('span');
    original.className = 'tm-src';
    original.textContent = text;
    const copyButton = document.createElement('button'), save = document.createElement('button');
    copyButton.className = save.className = 'mini';
    copyButton.type = save.type = 'button';
    copyButton.textContent = '复制';
    copyButton.onclick = () => copy(text);
    save.textContent = '导出 TXT';
    save.onclick = e => exportTxt(e,ST,detail,status);
    header.append(original,save,copyButton);
    const srcHost = document.createElement('div');
    srcHost.className = 'tm-hfile tm-procsrc';
    srcHost.textContent = '正在本地索引里查出处、拆分片段…';
    detail.replaceChildren(header,records,srcHost);
    detail.scrollTop = 0;
    showRecords(group,records);
    status('当前文本共 '+group.rows.length+' 个抓取位置');
    loadProcSource(text, group, srcHost);
  }

  /* ROUND 778: 进程文本出处 + 片段拆分（运行时拼成一整串的，把每段拆开显示地址/信息） */
  function fragAddr(rec, start, text) {
    if (!rec || !rec.addr) return '';
    const base = Number(rec.addr);
    if (!isFinite(base)) return '';
    let off = start * 2;
    if (rec.kind === 'utf8') off = new TextEncoder().encode(text.slice(0, start)).length;
    return '0x' + (base + off).toString(16).toUpperCase();
  }

  async function loadProcSource(text, group, host) {
    const seq = ST.detail;
    const lang = (document.getElementById('tmLanguage') || {}).value || 'auto';
    const name = (pages.local && pages.local.name) || '';
    const rows = (group && group.rows) || [];
    const seen = new Set();
    const addHit = h => {
      const k = [h.pak || '', h.file || '', h.pkg || '', h.obj || '', h.key || ''].join('|').toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      ST.detailHits.push(h);
      return true;
    };
    try {
      const [whole, frag] = await Promise.all([
        api('/api/textmap/lookup', { text, offset: 0, name: name || undefined, language: lang }),
        api('/api/textmap/fragments', { text, language: lang, name: name || undefined })
      ]);
      if (seq !== ST.detail) return;
      const box = document.createElement('div');
      box.className = 'tm-procsrc';
      const sec = document.createElement('div');
      sec.className = 'tm-hfile tm-procsec';
      sec.textContent = '出处（本地索引）' + (whole && whole.msg ? ' · ' + whole.msg : (whole && whole.ok ? '' : ' · ' + ((whole && whole.error) || '不可用')));
      box.append(sec);
      if (whole && whole.ok && whole.hits && whole.hits.length) {
        for (const h of whole.hits) if (addHit(h)) showHit(h, box, text, { state: ST, status });
      }
      if (frag && frag.ok && frag.fragments && frag.fragments.length > 1) {
        const fs = document.createElement('div');
        fs.className = 'tm-frags';
        const head = document.createElement('div');
        head.className = 'tm-hfile tm-procsec';
        head.textContent = '片段拆分（' + frag.fragments.length + ' 段）';
        fs.append(head);
        frag.fragments.forEach((f, i) => {
          const item = document.createElement('div');
          item.className = 'tm-frag';
          const ttl = document.createElement('div');
          ttl.className = 'tm-frag-head';
          ttl.innerHTML = '<b>片段 ' + (i + 1) + '</b> <span class="tm-src tm-frag-text">' + escape(f.text) + '</span>' +
            (f.matched ? ' <span class="tm-key">索引命中 ' + (f.total || 0) + ' 处</span>' : ' <span class="tm-key">未命中</span>');
          item.append(ttl);
          const addrs = [];
          for (const r of rows) {
            const a = fragAddr(r, f.start, text);
            if (a && !addrs.includes(a)) addrs.push(a);
          }
          if (addrs.length) {
            const ad = document.createElement('div');
            ad.className = 'tm-hfile';
            ad.textContent = '地址：' + addrs.slice(0, 6).join('、') + (addrs.length > 6 ? ' 等 ' + addrs.length + ' 处' : '');
            item.append(ad);
          }
          if (f.matched) {
            for (const h of (f.hits || [])) if (addHit(h)) showHit(h, item, f.text, { state: ST, status });
          }
          fs.append(item);
        });
        box.append(fs);
      }
      host.replaceWith(box);
      if (seq === ST.detail && !(whole && whole.ok)) status('本地索引查询失败：' + ((whole && whole.error) || '不可用'));
    } catch (e) {
      if (seq !== ST.detail) return;
      host.textContent = '本地出处查询失败，' + e.message;
    }
  }

  async function lookup(text, group) {
    if (group) return processDetail(text, group);
    const {state:ST, detail, search, status, name} = pages.local;
    if (!group && !text.trim()) { status('请先输入要反查的原文'); search.focus(); return; }
    const request = ++ST.detail;
    detail.innerHTML = '<div class="tm-dhead"><b>原文</b><span class="tm-src">' + escape(text) +
      '</span><button class="mini tm-export1" type="button">导出</button>' +
      '<button class="mini tm-copy1" type="button">复制</button></div>' +
      '<div class="tm-records"></div><div class="tm-hits"></div><div class="tm-hfile tm-summary"></div>';
    detail.scrollTop = 0;
    ST.detailText = text; ST.detailHits = []; ST.detailPins = [];
    ST.detailGroup = group || ST.groups.get(text) || null;
    detail.querySelector('.tm-copy1').onclick = () => copy(text);
    detail.querySelector('.tm-export1').onclick = exportTxt;
    showRecords(group || ST.groups.get(text), detail.querySelector('.tm-records'));
    const hits = detail.querySelector('.tm-hits'), footer = detail.querySelector('.tm-summary');
    const seen = new Set();
    const page = async offset => {
      footer.textContent = '查索引中…';
      try {
        const r = await api('/api/textmap/lookup', {text, offset, name, language: (document.getElementById('tmLanguage')?.value || 'auto')});
        if (request !== ST.detail) return;
        if (!r.ok) throw new Error(r.error || '索引不可用');
        const fragment = document.createDocumentFragment();
        for (const h of r.hits) {
          const key = h.file ? JSON.stringify([h.pak || '', h.file.replace(/\\/g,'/')]).toLowerCase()
            : JSON.stringify([h.pkg,h.obj,h.key]);
          if (seen.has(key)) continue;
          seen.add(key);
          ST.detailHits.push(h);
          showHit(h, fragment, text);
        }
        hits.append(fragment);
        footer.textContent = r.msg;
        if (r.next != null && r.next > offset) {
          const next = document.createElement('button');
          next.className = 'mini tm-more'; next.type = 'button'; next.textContent = '加载更多';
          next.onclick = () => page(r.next);
          footer.append(' ', next);
        }
        status(r.msg);
      } catch (e) {
        if (request !== ST.detail) return;
        footer.textContent = '查询失败，' + e.message;
        status(footer.textContent);
      }
    };
    await page(0);
  }

  async function grab() {
    if (ST.busy) return;
    const pid = Number(proc.value);
    if (!pid) { clearFrame(); status('先选一个进程'); proc.focus(); return; }
    const tag = ocrTag();
    if (!tag) {
      const info = GAME_LANGS[language.value];
      status('本机未安装「' + (info ? info.name : '') + '」的 Windows OCR 语言包：' +
        '可在 Windows 设置 → 时间和语言 → 语言和区域 → 该语言 → 语言选项 里安装「光学字符识别」，' +
        '或改用「查代码文本」。');
      return;
    }
    ST.busy = true;
    const button = q('#tmGrab');
    button.disabled = proc.disabled = language.disabled = q('#tmProcRefresh').disabled = q('#tmGrabMem').disabled = true;
    button.textContent = '识别中…';
    search.value = '';
    clearFrame('正在识别游戏窗口当前画面…');
    const request = ST.detail, frame = ST.frame;
    list.textContent = '正在识别…';
    status('正在本机识别当前画面并反查来源…');
    try {
      const r = await api('/api/textmap/screen', {pid, language:tag});
      if (frame !== ST.frame) return;
      if (!r.ok || !r.rows?.length) {
        const msg = r.msg || r.error || '没有识别到清晰文字';
        list.textContent = msg;
        detail.innerHTML = '<div class="tm-empty">' + String('可以切换游戏语言后重试。').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') + '</div>';
        status(msg);
        return;
      }
      if (!await acceptRows(r.rows, frame) || request !== ST.detail) return;
      detail.innerHTML = '<div class="tm-empty">' + String('点击左侧文字，查看画面位置和资产来源。').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') + '</div>';
      status(r.msg);
    } catch (e) {
      if (request === ST.detail) {
        clearFrame('画面识别失败，请重试。');
        status('识别失败，' + e.message);
      }
    } finally {
      ST.busy = false;
      button.textContent = '抓当前画面';
      button.disabled = proc.disabled = language.disabled = q('#tmProcRefresh').disabled = q('#tmGrabMem').disabled = false;
    }
  }

  async function grabMem() {
    if (ST.busy) return;
    const pid = Number(proc.value);
    if (!pid) { clearFrame(); status('先选一个进程'); proc.focus(); return; }
    ST.busy = true;
    const button = q('#tmGrabMem');
    button.disabled = proc.disabled = language.disabled = q('#tmProcRefresh').disabled = q('#tmGrab').disabled = true;
    button.textContent = '读取中…';
    search.value = '';
    clearFrame('正在读取游戏进程内存里的文本…');
    const request = ST.detail, frame = ST.frame;
    list.textContent = '正在读取…';
    status('正在扫描进程内存并反查来源…');
    try {
      const jid = 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
      const started = await api('/api/textmap/mem_start', {id:jid, pid, max_mb:2048, language:language.value});
      if (!started.ok) throw new Error(started.msg || started.error || '无法开始读取');
      let r = null;
      for (let tries = 0; ; tries++) {
        await new Promise(res => setTimeout(res, 800));
        if (frame !== ST.frame) return;
        r = await api('/api/textmap/mem_poll', {id:jid});
        if (r.state === 'running') {
          if (tries >= 1000) { status('读取超时，可以重试'); return; }
          continue;
        }
        if (r.state === 'unknown') throw new Error('读取任务丢失，请重试');
        break;
      }
      if (frame !== ST.frame) return;
      if (!r.ok || !r.rows?.length) {
        const msg = r.msg || r.error || '没有找到文本';
        list.textContent = msg;
        detail.innerHTML = '<div class="tm-empty">' + String('可以切换游戏语言后重试。').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') + '</div>';
        status(msg);
        return;
      }
      if (!await acceptRows(r.rows, frame) || request !== ST.detail) return;
      detail.innerHTML = '<div class="tm-empty">' + String('点击左侧文字，查看地址、模块偏移和资产来源。').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') + '</div>';
      status(r.msg);
    } catch (e) {
      if (request === ST.detail) {
        clearFrame('读取失败，请重试。');
        status('读取失败，' + e.message);
      }
    } finally {
      ST.busy = false;
      button.textContent = '查代码文本';
      button.disabled = proc.disabled = language.disabled = q('#tmProcRefresh').disabled = q('#tmGrab').disabled = false;
    }
  }

  // The process capture state stays in ST. Local lookups and asset scans own
  // independent lists, requests, detail panels and status bars.
  function guessGameName(p) {
    p = String(p || '').trim().replace(/^"|"$/g, '').replace(/[\\/]+$/, '');
    if (!p) return '';
    const parts = p.split(/[\\/]/).filter(Boolean);
    let base = parts[parts.length - 1] || '';
    if (/\.pak$/i.test(base)) base = base.replace(/\.pak$/i, '').replace(/[-_](windows|win64|windowsnoeditor)$/i, '');
    else if (/^(content|exports|paks|binaries|win64)$/i.test(base) && parts.length >= 2) base = parts[parts.length - 2];
    return base.replace(/[^\w ()（）.\-]/g, '_').replace(/^[ .]+|[ .]+$/g, '').slice(0, 64);
  }
  let pages;
  function makeTextPages() {
    const el = id => document.getElementById(id);
    const local = {
      name: '', state: {detail:0, groups:new Map(), detailHits:[], detailPins:[]},
      search:el('tlSearch'), detail:el('tlDetail'), status:s => { el('tlStatus').textContent = s; }
    };
    const request = async (op, payload={}) => {
      const result = await api('/api/textmap/workspace', {op, language: ((el('tlLanguage') || el('tmLanguage')).value || 'auto'), ...payload});
      if (!result || !result.ok) throw Error(result?.error || '当前 EXE 不支持文本工作区，请安装新版后端');
      return result;
    };
    const setRoot = (input, value) => {
      input.value = value || '';
      input.dispatchEvent(new Event('change', {bubbles:true}));
      if (typeof _syncClear === 'function') _syncClear(input);
    };
    const mk = (tag, text, cls) => {
      const n = document.createElement(tag);
      if (cls) n.className = cls;
      if (text != null) n.textContent = text;
      if (tag === 'button') n.type = 'button';
      return n;
    };
    const label = k => k === 'A' ? '带 Key' : '不带 Key';
    const addr = n => n == null ? '—' : n + '  (0x' + n.toString(16).toUpperCase() + ')';
    const selection = new Set();
    let kind = '', scanning = false, indexing = false, saving = false;
    let listReady = false, versions = [], defaultRoot = '';
    function page(prefix) {
      const isLocal = prefix === 'tl';
      const get = id => el(prefix+id);
      const listNode = get('List'), input = get('Search');
      const state = {rows:[], stack:[''], more:false, revision:0, page:1, pages:1, total:0};
      let timer = 0;
      const updateSelection = () => {
        if (!isLocal) return;
        const total = state.rows.length, n = selection.size;
        get('All').checked = total > 0 && total === n;
        get('All').indeterminate = n > 0 && total !== n;
        get('Sel').textContent = n ? '选中 ' + n : '本页 ' + total + ' 条';
        for (const id of ['All','Copy','Tsv','Csv']) get(id).disabled = !total;
      };
      const clearDetail = () => {
        if (isLocal) {
          local.state.detail++;
          local.state.detailText = '';
          local.state.detailHits = [];
          local.state.detailPins = [];
        }
        get('Detail').innerHTML = '<div class="tm-empty">' + (isLocal ? '选择左侧文本查看本地来源。' : '选择左侧文本查看 Key、资产和偏移。') + '</div>';
      };
      function paint() {
        const frag = document.createDocumentFragment();
        let section = '';
        for (const row of state.rows) {
          if (!isLocal && !kind && section !== row.kind) {
            section = row.kind;
            frag.append(mk('div',label(section) + (section === 'A' ? ' · FText' : ' · 原文'),'tw-section'));
          }
          const wrap = mk('div',null,'tw-row');
          if (isLocal) {
            const cb = mk('input');
            cb.type = 'checkbox'; cb.checked = selection.has(row);
            cb.setAttribute('aria-label','选择 ' + row.text);
            cb.onchange = () => { if (cb.checked) selection.add(row); else selection.delete(row); updateSelection(); };
            wrap.append(cb);
          }
          const button = mk('button');
          button.title = row.text;
          const badge = mk('span', isLocal ? '×' + row.count : label(row.kind), 'tw-tag');
          if (!isLocal) badge.dataset.kind = row.kind;
          if (isLocal) {
            const keyTag = mk('span', row.key ? '带 Key' : '不带 Key', 'tw-tag');
            keyTag.dataset.kind = row.key ? 'A' : 'B';
            button.append(mk('span',row.text,'tw-caption'), keyTag, badge);
          } else {
            button.append(mk('span',row.text,'tw-caption'), badge);
          }
          button.onclick = () => {
            listNode.querySelector('[aria-current]')?.removeAttribute('aria-current');
            wrap.setAttribute('aria-current','true');
            if (isLocal) lookup(row.text);
          };
          wrap.append(button);
          frag.append(wrap);
        }
        if (!state.rows.length) frag.append(mk('div',input.value.trim() ? '没有匹配的文本' :
          isLocal ? '当前没有可浏览的记录。请选择其他索引或新建索引。' : '当前分类没有记录，请选择其他分类或扫描资产。','tw-empty'));
        listNode.replaceChildren(frag);
        listNode.scrollTop = 0;
        if (isLocal) {
          get('Page').textContent = '第 ' + state.page + ' / ' + Math.max(1, state.pages) + ' 页';
          get('Prev').disabled = state.page <= 1;
          get('Next').disabled = state.page >= state.pages || !state.rows.length;
        } else {
          get('Page').textContent = '第 ' + state.stack.length + ' 页';
          get('Prev').disabled = state.stack.length < 2;
          get('Next').disabled = !state.more;
        }
        if (!isLocal) get('Csv').disabled = scanning || !state.rows.length;
        updateSelection();
      }
      async function load(reset=true) {
        clearTimeout(timer);
        const rev = ++state.revision;
        if (reset) { state.stack = ['']; if (isLocal) { state.page = 1; state.pages = 1; state.total = 0; } }
        get('Prev').disabled = get('Next').disabled = true;
        if (isLocal) selection.clear();
        else get('Csv').disabled = true;
        clearDetail();
        state.rows = [];
        state.more = false;
        updateSelection();
        if (isLocal) {
          const current = versions.find(item => item.name === local.name);
          const ready = !!(local.name && current && !current.error && current.available !== false);
          el('tlExportAll').disabled = !ready;
          if (!ready) {
            get('Page').textContent = '第 1 / 1 页';
            listNode.innerHTML = '<div class="tm-empty">' + (current ? '该索引不可用，请删除后重新建立。' : (versions.length ? '从上方点选一个索引' : '选择索引来源后点击「新建索引」')) + '</div>';
            return;
          }
        }
        listNode.innerHTML = '<div class="tm-empty">正在读取…</div>';
        try {
          const payload = {
            q:input.value.trim(), name:isLocal ? local.name : '', kind,
            after:state.stack[state.stack.length-1]
          };
          if (isLocal) payload.page = state.page;
          const r = await request(isLocal ? 'browse' : 'positions', payload);
          if (rev !== state.revision) return;
          state.rows = r.rows; state.more = r.more;
          if (isLocal) {
            state.pages = Math.max(1, Number(r.pages) || 1);
            state.total = Number(r.total) || 0;
            state.page = Math.max(1, Math.min(state.pages, Number(r.page) || state.page));
          }
          if (!isLocal) {
            get('Count').textContent = (r.a+r.b).toLocaleString()+' 条';
            get('Meta').textContent = get('Meta').title = r.root ? r.root + (r.skipped ? ' · 跳过 '+r.skipped+' 个文件' : '') : '扫描只更新列表，点击导出后才写入 CSV。';
            if (!get('Root').value && r.root) setRoot(get('Root'),r.root);
            const buttons = get('Kinds').querySelectorAll('button');
            buttons[0].textContent = '全部 ' + (r.a+r.b);
            buttons[1].textContent = '带 Key ' + r.a;
            buttons[2].textContent = '不带 Key ' + r.b;
          }
          paint();
        } catch (e) {
          if (rev !== state.revision) return;
          listNode.innerHTML = '<div class="tm-empty">加载失败，' + (typeof escape === 'function' ? escape(e.message) : e.message) + '</div>';
          get('Prev').disabled = state.stack.length < 2;
        }
      }
      get('Next').onclick = () => {
        if (isLocal) {
          if (state.page >= state.pages || !state.rows.length) return;
          state.page++; load(false); return;
        }
        if (!state.more || !state.rows.length) return;
        const last = state.rows[state.rows.length-1];
        state.stack.push(last.id);
        load(false);
      };
      get('Prev').onclick = () => {
        if (isLocal) { if (state.page <= 1) return; state.page--; load(false); return; }
        if (state.stack.length>1) {state.stack.pop();load(false);}
      };
      if (isLocal) {
        const jump = get('Jump'), go = get('JumpGo');
        const doJump = () => {
          const raw = String(jump.value || '').trim();
          const n = /^\d+$/.test(raw) ? parseInt(raw, 10) : NaN;
          if (!isFinite(n) || n < 1 || n > state.pages) { local.status('请输入 1 - ' + state.pages + ' 之间的页码'); return; }
          jump.value = ''; state.page = n; load(false);
        };
        if (go) go.onclick = doJump;
        if (jump) jump.onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); e.stopPropagation(); doJump(); } };
      }
      input.oninput = () => {
        state.revision++;
        clearTimeout(timer); timer = setTimeout(load,300);
        if (!isLocal) get('Csv').disabled = true;
      };
      const find = () => {
        clearTimeout(timer); load();
        if (isLocal && input.value.trim()) lookup(input.value.trim());
      };
      input.onkeydown = e => {
        if (e.key === 'Enter' && !e.isComposing) {e.preventDefault();e.stopPropagation();find();}
      };
      get('Find').onclick = find;
      if (isLocal) get('All').onchange = () => {
        selection.clear();
        if (get('All').checked) state.rows.forEach(r=>selection.add(r));
        for (const cb of listNode.querySelectorAll('input')) cb.checked = !!selection.size;
        updateSelection();
      };
      return {load, state, find};
    }
    const browser = page('tl');
    async function exportLocal(mode) {
      const groups = selection.size ? Array.from(selection) : browser.state.rows.slice();
      if (!groups.length) return local.status('当前页没有可导出的文本');
      try {
        if (mode === 'text') return local.status(await copy(groups.map(r=>r.text).join('\n')) ? '已复制 ' + groups.length + ' 条原文' : '复制失败');
        const chosen = local.name, rows = [];
        for (const group of groups) {
          let offset = 0;
          do {
            const r = await api('/api/textmap/lookup',{name:chosen,text:group.text,offset,language:(el('tlLanguage').value||'auto')});
            if (!r.ok) throw Error(r.error || '查询失败');
            rows.push(...r.hits.map(hit=>({...hit,text:group.text,file:hit.pak ? hit.pak+' / '+hit.file : hit.file})));
            if (!(r.next>offset)) break;
            offset = r.next;
          } while (true);
        }
        if (mode==='csv') {
          const r = await api('/api/textmap/export',{rows, source:'local'});
          if (!r.ok) throw Error(r.error || '导出失败');
          local.status('已导出 '+r.path);
        } else {
          const cols = ['text','pkg','key','file','kind'];
          const value = [cols.join('\t'), ...rows.map(r=>cols.map(k=>r[k]||'').join('\t'))].join('\n');
          local.status(await copy(value) ? '已复制 '+rows.length+' 个来源' : '复制失败');
        }
      } catch(e) { local.status('导出失败，'+e.message); }
    }
    el('tlCopy').onclick = ()=>exportLocal('text');
    el('tlTsv').onclick = ()=>exportLocal('tsv');
    el('tlCsv').onclick = ()=>exportLocal('csv');
    function lockButtons() {
      const busy = saving || indexing;
      for (const button of [el('tlRefresh'),root,el('tmPickRoot'),el('tmIndex')]) button.disabled = busy;
      try { paintPool(); } catch (_) {}
    }
    function select(name, resetRoot=true) {
      const item = name && versions.find(x=>x.name===name);
      if (!item || item.error || item.available === false) {
        if (local.name) setRoot(local.search,'');
        local.name = item ? item.name : '';
        try { localStorage.removeItem('ti-textmap-index'); } catch {}
        el('tlMeta').textContent = el('tlMeta').title = item ? (item.error || '索引不可用，请删除后重新建立') :
          (versions.length ? '尚未选择索引' : '还没有索引，请点击「新建索引」');
        el('tlCount').textContent = '0 条';
        browser.load();
        lockButtons();
        paintPool();
        return;
      }
      const changed = item.name !== local.name;
      local.name = item.name;
      try { localStorage.setItem('ti-textmap-index',local.name); } catch {}
      if (changed) {
        setRoot(local.search,'');
        el('tmPakAes').value = '';
      }
      if (resetRoot) setRoot(root,item.root || (item.name ? '' : defaultRoot));
      el('tlMeta').textContent = el('tlMeta').title = item.error || [item.updated,item.root].filter(Boolean).join(' · ') || '尚未选择索引';
      el('tlCount').textContent = item.rows.toLocaleString()+' 条';
      lockButtons();
      browser.load();
      paintPool();
    }
    async function refresh(name, op='list', payload={}, resetRoot=true) {
      if (saving || indexing) return;
      saving = true; lockButtons();
      try {
        const r = await request(op,payload);
        versions = r.items || [];
        poolFolder = r.folder || '';
        if (!listReady) defaultRoot = root.value;
        listReady = true;
        select(name,resetRoot);
        if (!name && op === 'list') local.status(versions.length ? '点选上方索引查看文本' : '请先新建索引');
        if (op==='delete') local.status('已删除索引 ' + (payload.name || ''));
      } catch (e) {
        local.status('索引管理不可用，'+e.message);
        if (!listReady) el('tlList').textContent = '仍可使用搜索框离线查找默认索引。';
      } finally {saving=false;lockButtons();}
    }
    el('tlRefresh').onclick = () => refresh(local.name);
    let poolFolder = '';
    function paintPool() {
      const host = el('tlPoolList'), caption = el('tlPoolPath');
      if (!host) return;
      if (caption) {
        caption.textContent = '索引存放：' + (poolFolder || '—');
        caption.title = poolFolder || '';
      }
      const frag = document.createDocumentFragment();
      for (const item of versions) {
        const wrap = mk('div', null, 'tw-index-item');
        wrap.setAttribute('role', 'button');
        wrap.tabIndex = 0;
        wrap.setAttribute('aria-current', String(item.name === local.name));
        wrap.title = [item.name, (item.rows || 0).toLocaleString() + ' 条', item.updated, item.root].filter(Boolean).join(' · ') + (item.error ? ' · ' + item.error : '');
        wrap.append(mk('span', item.name || '未命名', 'tw-index-name'));
        wrap.append(mk('span', (item.rows || 0).toLocaleString() + ' 条' + (item.updated ? ' · ' + item.updated : ''), 'tw-index-meta'));
        if (item.error) wrap.append(mk('span', '不可用', 'tm-hint'));
        const upd = mk('button', '更新', 'mini');
        const broken = !!(item.error || item.available === false);
        upd.title = broken ? '该索引不可用，请删除后重新建立' : '按当前来源与语言更新索引“' + item.name + '”';
        upd.disabled = saving || indexing || broken;
        upd.onclick = ev => {
          ev.stopPropagation();
          select(item.name);
          (async () => { try { await rebuildSelected(item.name); } finally { pages.endBuild(); } })();
        };
        if (item.name === local.name) wrap.append(upd);
        const del = mk('button', '删除', 'mini');
        del.title = '彻底删除索引“' + item.name + '”的存放目录';
        del.disabled = saving || indexing;
        del.onclick = ev => {
          ev.stopPropagation();
          if (window.confirm('删除索引“' + item.name + '”？索引文件会被删除，需要时可重新建索引。')) refresh('', 'delete', {name: item.name});
        };
        if (item.name === local.name) wrap.append(del);
        const useIt = () => {
          select(item.name);
          local.status(item.error || item.available === false ? ('索引不可用：' + (item.error || item.name)) : ('已切换到 ' + item.name));
        };
        wrap.onclick = useIt;
        wrap.onkeydown = ev => {
          if (ev.target === wrap && (ev.key === 'Enter' || ev.key === ' ')) {
            ev.preventDefault();
            useIt();
          }
        };
        frag.append(wrap);
      }
      if (!versions.length) frag.append(mk('span', '还没有索引。在顶部填写资产目录或 PAK 路径后点「新建索引」，会用游戏名自动建一个索引。', 'tm-hint'));
      host.replaceChildren(frag);
    }
    el('tlPoolOpen').onclick = () => {
      if (!poolFolder) return;
      api('/api/textmap/open', {path: poolFolder}).then(r => {
        if (!r.ok) throw Error(r.error || '打开失败');
      }).catch(e => local.status('打开目录失败，' + e.message));
    };
    el('tlKinds').onclick = e => {
      const button = e.target.closest('button[data-kind]');
      if (!button) return;
      kind = button.dataset.kind;
      for (const child of el('tlKinds').querySelectorAll('button[data-kind]'))
        child.setAttribute('aria-pressed', String(button === child));
      browser.load();
    };
    el('tlExportAll').onclick = async () => {
      const button = el('tlExportAll');
      if (button.disabled) return;
      button.disabled = true;
      local.status('正在导出整表…');
      try {
        const r = await request('export_all', {name: local.name, q: el('tlSearch').value.trim(), kind});
        local.status('已导出整表 ' + r.rows + ' 条：' + r.path);
      } catch (e) { local.status('导出失败，' + e.message); }
      finally { button.disabled = false; }
    };
    el('tlFields').append(el('tmPakAes').closest('.tm-field'));
    el('tlActs').prepend(el('tmSearchGo'),el('tmIndex'),el('tmManual'));
    el('tmSearch').placeholder = '筛选本次抓取的文本';
    el('tmDetail').innerHTML = '<div class="tm-empty">选择抓取结果查看进程地址或画面位置。</div>';
    const title = el('tmCount').parentElement.querySelector('span');
    if (title) title.textContent = '进程文本定位';
    return {
      local, find:browser.find,
      async freshName(path) {
        const {items} = await request('list');
        if (!Array.isArray(items)) throw Error('无法确认现有索引，请先刷新列表');
        return nextIndexName(path, items);
      },
      enter(view) {
        if (view==='textmap' && !listReady) {
          refresh('');
        }
      },
      startBuild(){ indexing=true;lockButtons(); },
      endBuild(){ indexing=false;lockButtons();refresh(local.name,'list',{},false); }
    };
  }

  function pakKey() {
    const input = q('#tmPakAes');
    if (!input) throw new Error('请更新页面并重启工具箱后再读取 PAK');
    const key = input.value.trim();
    if (key && !/^(?:0x)?[0-9a-f]{64}$/i.test(key)) {
      input.focus();
      throw new Error('AES Key 应为 64 位十六进制，可带 0x 前缀');
    }
    return key;
  }

  async function buildIndex() {
    if (q('#tmIndex').disabled) return;
    try { await rebuildSelected(); }
    finally { pages.endBuild(); }
  }
  function nextIndexName(source, items) {
    const base = (guessGameName(source) || 'Index').trim().replace(/[. ]+$/, '') || 'Index';
    const taken = new Set(items.map(item => String(item.name).toLowerCase()));
    for (let n = 1; ; ++n) {
      const suffix = n === 1 ? '' : '_' + n;
      const stem = Array.from(base).slice(0, 64 - suffix.length).join('').trimEnd().replace(/[. ]+$/, '') || 'Index';
      const name = stem + suffix;
      if (!taken.has(name.toLowerCase())) return name;
    }
  }
  async function rebuildSelected(explicitName) {
    const {status, name} = pages.local;
    /* ROUND 774: 来源不用面板里的「索引来源」了 —— PAK 路径优先，其次顶部资产目录 */
    const _pakEl = q('#pakPath'), _gameEl = q('#game');
    const _pakv = _pakEl ? _pakEl.value.trim() : '';
    const _gamev = _gameEl ? _gameEl.value.trim() : '';
    const path = _pakv || _gamev;
    if (!path) { status('请先在顶部填写 PAK 路径或资产目录'); (_pakEl || _gameEl || root).focus(); return; }
    const target = String(explicitName || '').trim();
    let storeName = target || guessGameName(path);
    if (!storeName) { status('无法从来源路径推断索引名，请检查来源路径'); return; }
    const button = q('#tmIndex');
    if (button.disabled) return;
    const source = path.replace(/^"|"$/g, '').replace(/[\\/]+$/, '');
    const fromPak = /(?:\.pak|(?:^|[\\/])Paks)$/i.test(source);
    if (!fromPak) histPush(...rootHistory, path);
    button.disabled = true;
    const key = 'text:textmap';
    let seq = 0;
    let lastPct = -1;
    TaskMeter.start(key, 'index');
    status('正在建立多语言索引，大型目录可能需要几分钟…');
    appendLog(['$ ' + (target ? '更新索引' : '新建索引') + ' ' + path], key);
    try {
      if (fromPak) {
        const support = await api('/api/textmap/index_status', {since: Number.MAX_SAFE_INTEGER});
        if (!support.pak_enabled) throw new Error('当前运行的 EXE 不支持 PAK 索引，请更新并重启工具箱');
      }
      pages.startBuild();
      if (!target) storeName = await pages.freshName(path);
      const r = await api('/api/textmap/index', {
        ...(fromPak ? {pak:source, aes:pakKey()} : {root:path}),
        name:storeName, language:q('#tlLanguage').value || 'auto', createOnly:!target
      });
      if (!r.ok) {
        TaskMeter.finish(key, 'error', r.error || r.tail);
        status('索引失败，' + (r.error || r.tail));
        appendLog(['[索引] 失败：' + (r.error || r.tail || '未知错误')], key);
        return;
      }
      appendLog(['[索引] 已启动，等待 Python 扫描资产…'], key);
      for (;;) {
        await new Promise(res => setTimeout(res, 800));
        let s;
        try { s = await api('/api/textmap/index_status', {since:seq}); }
        catch (e) { continue; }
        if (!s || !s.ok) continue;
        if (typeof s.seq === 'number' && s.seq < seq) seq = 0;
        if (s.progress?.total) TaskMeter.snapshot(key, s.progress);
        else if (s.result?.total && s.result.entries != null) {
          TaskMeter.snapshot(key, {done:s.result.entries, total:s.result.total});
        }
        if (s.lines && s.lines.length) {
          seq = (typeof s.seq === 'number') ? s.seq : seq + s.lines.length;
          appendLog(s.lines.map(ln => '[索引] ' + ln), key);
          let prog = null;
          for (let i = s.lines.length - 1; i >= 0; i--) {
            if (/^\s*\[i\]\s+\d+\/\d+/.test(s.lines[i])) { prog = s.lines[i]; break; }
          }
          if (prog) {
            const m = prog.match(/\[i\]\s+(\d+)\/(\d+)/);
            const pct = Math.min(100, Math.floor(Number(m[1]) / Math.max(1, Number(m[2])) * 100));
            if (pct !== lastPct) {
              lastPct = pct;
              status('正在建立索引 ' + m[1] + '/' + m[2] + '（' + pct + '%）…');
            }
          } else {
            const last = String(s.lines[s.lines.length - 1] || '').trim();
            if (last) status('正在建立索引：' + last.slice(0, 60));
          }
        }
        if (s.state === 'done' || s.state === 'error') {
          const res = s.result || {};
          if (s.state === 'done' && res.ok) {
            const finalName = String(res.name || '').trim() || storeName;
            if (pages.local.name !== finalName) {
              pages.local.search.value = '';
              pages.local.search.dispatchEvent(new Event('change', {bubbles:true}));
            }
            pages.local.name = finalName;
            try { localStorage.setItem('ti-textmap-index', finalName); } catch (_) {}
            if (!fromPak && !res.pak) await api('/api/settings', {textmap_root:path});
            TaskMeter.finish(key, 'done');
            status('索引完成，共 ' + res.entries + ' 条。可直接离线查或点击已抓取的原文。');
            appendLog(['[索引] 完成，共 ' + res.entries + ' 条。'], key);
          } else {
            const why = res.error || res.tail || '未知错误';
            TaskMeter.finish(key, 'error', why);
            status('索引失败，' + why);
            appendLog(['[索引] 失败：' + why], key);
          }
          return;
        }
        if (s.state === 'idle') {
          TaskMeter.finish(key, 'error', '索引任务状态丢失，请重试');
          status('索引任务状态丢失，请重试');
          appendLog(['[索引] 任务状态丢失'], key);
          return;
        }
      }
    } catch (e) {
      TaskMeter.finish(key, 'error', e.message);
      status('建索引失败，' + e.message);
      appendLog(['[索引] 失败：' + e.message], key);
    }
    finally { button.disabled = false; }
  }


  async function output(mode) {
    if (filterTimer) render();
    const groups = chosen();
    if (!groups.length) { status('还没有可导出的文本'); return; }
    try {
      if (mode === 'text') {
        const plain = groups.map(g => g.text).join('\n');
        status(await copy(plain) ? '已复制 ' + groups.length + ' 行' : '复制失败');
        return;
      }
      // 结构化导出按组展开，保留每一条来源，不把地址与路径压成一条。
      const rows = groups.flatMap(g => g.rows);
      if (mode === 'csv') {
        const r = await api('/api/textmap/export', {rows, source:'proc'});
        if (!r.ok) throw new Error(r.error);
        status('已导出 ' + r.path);
        await api('/api/textmap/open', {path:r.path});
        return;
      }
      const columns = ['text','pkg','key','file','rect','kind','addr','module'];
      const text = [columns.join('\t'), ...rows.map(
        r => columns.map(c => r[c] || '').join('\t'))].join('\n');
      status(await copy(text) ? '已复制 ' + rows.length + ' 行' : '复制失败');
    } catch (e) { status('操作失败，' + e.message); }
  }

  const rootHistory = ['text', 'textmap', 'tmIdxDir'];
  function bindIndexDirectory() {
    const status = pages.local.status;
    // 当前索引仍可用，但从“最近”移除后，不再因输入框非空而自动补回。
    attachHistory(...rootHistory, root, { includeCurrent: false });
    let edited = false;
    const markEdited = () => { edited = true; };
    root.addEventListener('input', markEdited);
    root.addEventListener('change', markEdited);
    api('/api/settings').then(r => {
      const saved = r.saved?.textmap_root;
      if (edited || root.value || !saved) return;
      root.value = saved;
      _syncClear(root);
      // 旧版只保存了生效目录。空数组表示用户已清空历史，不能再次导入。
      if (localStorage.getItem(histKey(...rootHistory)) === null) histPush(...rootHistory, saved);
    }).catch(() => {});
    q('#tmPickRoot').onclick = async () => {
      try {
        const r = await api('/api/pick', {});
        if (r.path) {
          root.value = r.path;
          root.dispatchEvent(new Event('change', {bubbles:true}));
          status('已选目录，点「新建索引」后生效');
        }
      } catch (e) { status('选目录失败，' + e.message); }
    };
  }

  function mount() {
    if (!box || box.__bound) return;
    box.__bound = true;
    pages = makeTextPages();
    bindIndexDirectory();
    const tlLang = q('#tlLanguage');
    if (tlLang) {
      const src = q('#tmLanguage');
      tlLang.innerHTML = src ? src.innerHTML : '';
      try { const sv = localStorage.getItem('ti-tm-local-language'); if (sv && GAME_LANGS[sv]) tlLang.value = sv; } catch (_) {}
      tlLang.onchange = () => {
        try { localStorage.setItem('ti-tm-local-language', tlLang.value); } catch (_) {}
        const info = GAME_LANGS[tlLang.value];
        pages.local.status('已切换语言：' + (info ? info.name : tlLang.value));
        try { pages.endBuild(); } catch (_) {}
      };
    }
    /* ROUND 768: 文本定位走 UAssetGUI 解析 —— mapping 文件 / 游戏版本 两个替换入口 */
    (function () {
      const mEl = q('#tlUagMap'), vEl = q('#tlUagVer'), pBtn = q('#tlUagMapPick');
      const st = s => pages.local.status(s);
      const fillVer = info => {
        if (!vEl) return;
        const vs = ((info && info.versions) || []).filter(v => v && v !== 'Unknown');
        vEl.innerHTML = vs.map(v => '<option value="' + esc(v) + '">' + esc(v) + '</option>').join('');
        const cur = (info && info.version) || '';
        if (cur && !Array.from(vEl.options).some(o => o.value === cur)) {
          const o = document.createElement('option'); o.value = o.textContent = cur; vEl.appendChild(o);
        }
        if (cur) vEl.value = cur;
      };
      /* ROUND 771: 文本定位加「快速换 mapping」下拉（与 游戏语言 / UE 版本 同一排）；Mapping 框作为单独一排的手动入口 */
      const qSel = q('#tlQuickMap');
      const mapName = p => String(p || '').split(/[\\/]/).pop();
      const setQuick = (full) => {
        if (!qSel) return;
        const f = String(full || '');
        const hit0 = f ? Array.from(qSel.options).find(o => o.value.toLowerCase() === f.toLowerCase()) : null;
        if (hit0) qSel.value = hit0.value;
        else if (f) {
          const o = document.createElement('option'); o.value = f; o.textContent = mapName(f) || f;
          qSel.appendChild(o); qSel.value = f;
        } else qSel.value = '';
        if (typeof qSel.__tiSync === 'function') { try { qSel.__tiSync(); } catch (e) {} }
      };
      const loadQuickMaps = async (curMap) => {
        if (!qSel) return;
        const cfg = (await api('/api/settings').catch(() => null)) || {};
        const dir = (cfg.settings && (cfg.settings.uasset_mapping_dir || cfg.settings.mapping_dir)) || '';
        let files = [];
        if (dir) {
          const r = await api('/api/listdir', { dir: dir, ext: 'usmap' }).catch(() => null);
          files = (r && r.files) || [];
        }
        const base = String(dir || '').replace(/[\\/]+$/, '');
        qSel.innerHTML = '<option value="">' + (dir ? '（未选 .usmap）' : '（未设置 mapping 目录）') + '</option>' +
          files.map(f => '<option value="' + esc(base + '\\' + f) + '">' + esc(f) + '</option>').join('');
        if (typeof enhanceSelect === 'function' && qSel.dataset.enh !== '1') { try { enhanceSelect(qSel); } catch (e) {} }
        setQuick(curMap);
      };
      const refreshUag = async () => {
        const info = await api('/api/uag', {}).catch(() => null);
        if (!info || !info.ok) { if (info && info.error) st(info.error); return; }
        if (mEl) { mEl.value = info.mapping || ''; mEl.title = mEl.value || ''; }
        fillVer(info);
        await loadQuickMaps(info.mapping || '');
      };
      refreshUag();
      if (pBtn) pBtn.onclick = async () => {
        const r = await api('/api/pickfile', { filter: 'Mapping (*.usmap)|*.usmap|所有文件 (*.*)|*.*' }).catch(() => null);
        if (!r || !r.path) return;
        const s = await api('/api/uag', { mapping: r.path }).catch(() => null);
        if (s && s.ok) { if (mEl) { mEl.value = s.mapping || r.path; mEl.title = mEl.value; } setQuick(s.mapping || r.path); st('已替换 UAG mapping：' + (s.mapping || r.path)); }
        else st('替换 mapping 失败，' + ((s && s.error) || '未知错误'));
      };
      if (vEl) vEl.onchange = async () => {
        const s = await api('/api/uag', { version: vEl.value }).catch(() => null);
        if (s && s.ok) st('已替换 UAG 版本：' + s.version);
        else st('替换版本失败，' + ((s && s.error) || '未知错误'));
      };
      if (qSel) qSel.onchange = async () => {
        const val = qSel.value;
        if (!val) return;
        const s = await api('/api/uag', { mapping: val }).catch(() => null);
        if (s && s.ok) {
          if (mEl) { mEl.value = s.mapping || val; mEl.title = mEl.value; }
          st('已切换 UAG mapping：' + mapName(val));
        } else st('替换 mapping 失败，' + ((s && s.error) || '未知错误'));
      };
    })();
    q('#tmProcRefresh').onclick = loadProcs;
    proc.onchange = () => { describeProcess(); clearFrame(); status('就绪'); };
    language.onchange = () => {
      syncLanguageHint();
      const info = GAME_LANGS[language.value];
      clearFrame(); status('已切换游戏语言：' + (info ? info.name : language.value));
      try { localStorage.setItem('ti-tm-game-language', language.value); } catch (_) {}
    };
    q('#tmSearchGo').onclick = pages.find;
    const tmSearchBtn = q('#tmSearchBtn');
    if (tmSearchBtn) tmSearchBtn.onclick = () => render();
    q('#tmManual').onclick = () => {
      const text = window.prompt('粘贴要溯源的原文', pages.local.search.value);
      if (text) lookup(text);
    };
    q('#tmIndex').onclick = buildIndex;
    const aesInput = q('#tmPakAes');
    if (aesInput) {
      const status = pages.local.status;
      const clearKey = () => { aesInput.value = ''; };
      q('#tmPakForget').onclick = () => { clearKey(); status('已清空 AES Key'); };
      window.addEventListener('pagehide', clearKey);
    }
    q('#tmGrab').onclick = grab;
    q('#tmGrabMem').onclick = grabMem;
    q('#tmExport').onclick = () => output('csv');
    q('#tmCopyText').onclick = () => output('text');
    q('#tmCopyTsv').onclick = () => output('tsv');
    search.oninput = () => {
      clearTimeout(filterTimer);
      filterTimer = setTimeout(render, 150);
    };
    search.onkeydown = e => {
      if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); e.stopPropagation(); render(); }
    };
    q('#tmAll').onchange = e => {
      const checked = e.target.checked;
      if (filterTimer) render();
      selectVisible(checked);
    };
    list.addEventListener('scroll', scheduleDraw, {passive:true});
    new ResizeObserver(scheduleDraw).observe(list);
    list.onclick = e => {
      const el = e.target.closest('.tm-row');
      if (!el) return;
      const row = ST.filtered[Number(el.dataset.index)];
      if (!row) return;
      if (e.target.classList.contains('tm-cb')) {
        if (e.target.checked) {
          if (!ST.sel.has(row)) ST.selectedVisible++;
          ST.sel.add(row);
        } else if (ST.sel.delete(row)) ST.selectedVisible--;
        el.classList.toggle('on', e.target.checked);
        updateSelection();
      } else {
        ST.current = row;
        list.querySelector('.current')?.classList.remove('current');
        el.classList.add('current');
        lookup(row.text, row);
      }
    };
    render();
    let visible = false, loaded = false;
    const entered = () => {
      const view = box.dataset.tmView;
      if (!box.hidden) pages.enter(view);
      const capturing = !box.hidden && view === 'textmap_proc';
      if (capturing && !loaded) { loaded = true; loadLanguages(); }
      if (capturing && !visible && !ST.busy && !proc.value) loadProcs();
      visible = capturing;
    };
    new MutationObserver(entered).observe(box, {attributes:true, attributeFilter:['hidden','data-tm-view']});
    entered();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount);
  else mount();
})();


/* ===== ROUND 703: 工作流首页（流程按钮 → 流程内功能） ===== */
(function () {
  var q = function (sel) { return document.querySelector(sel); };
  var curGroup = '';

  function wfMod() { var m = moduleById(curMod); return (m && m.id === 'workflow' && (m.groups || []).length) ? m : null; }
  function groups() { var m = moduleById('workflow'); return (m && m.groups) || []; }
  function tasksOf(gid) { var m = moduleById('workflow'); return ((m && m.tasks) || []).filter(function (t) { return !t.hidden && t.group === gid; }); }

  var _subnav = renderSubnav;
  renderSubnav = function () {
    /* ROUND 707: 从工作流首页切到别的工具时，把 #subnav 的 display 还回来 */
    if (!wfMod()) {
      var b0 = q('#subnav'); if (b0 && b0.style.display === 'none') b0.style.display = '';
      return _subnav();
    }
    var box = q('#subnav');
    if (!box) return;
    if (!curGroup) { box.style.display = 'none'; box.innerHTML = ''; return; }
    var g = groups().filter(function (x) { return x.id === curGroup; })[0] || { name: '流程' };
    var list = tasksOf(curGroup);
    box.style.display = '';
    box.innerHTML = '<button class="wf-back" type="button">\u2039 全部流程</button>' +
      '<span class="wf-cur">' + esc(g.name) + '</span>' +
      list.map(function (t) {
        var cls = (t.id === curTask ? 'on ' : '') + (t.soon ? 'soon' : '');
        return '<button data-t="' + esc(t.id) + '"' + (cls ? ' class="' + cls.trim() + '"' : '') + '>' + esc(t.nav || t.title) + '</button>';
      }).join('');
    var back = box.querySelector('.wf-back');
    if (back) back.onclick = function () { curGroup = ''; renderSubnav(); renderPanel(); };
    box.querySelectorAll('button[data-t]').forEach(function (b) {
      b.onclick = function () {
        if (b.dataset.t === curTask) return;
        var mm = document.querySelector('.main');
        if (mm) { mm.classList.remove('page-in'); clearTimeout(pageIn._t); }
        curTask = b.dataset.t;
        LAST_TASK[curMod] = curTask;
        renderSubnav(); renderPanel(); paintRunLabel(); tabPop();
      };
    });
  };

  var _panel = renderPanel;
  renderPanel = function () {
    _panel();
    if (!wfMod()) return;
    var acts = document.querySelector('.main .panel .actions');
    document.querySelectorAll('.keybar').forEach(function (k) { k.hidden = false; });
    var _p1 = document.querySelector('.main .panel'); if (_p1) _p1.classList.remove('wf-home-mode');
    if (!curGroup) { paintHome(); return; }
    var _cboxw = document.getElementById('consolebox'); if (_cboxw) _cboxw.hidden = false;
    if (acts) acts.style.display = '';
  };

  var _sel = selectModule;
  selectModule = function (id) { if (id === 'workflow') curGroup = ''; return _sel(id); };

  function paintHome() {
    ['assetbox', 'locresbox', 'textmapbox', 'consolebox'].forEach(function (id) {
      var el = document.getElementById(id); if (el) el.hidden = true;
    });
    /* ROUND 705: 首页不显示 KEY 收录条（.keybar 无 id） */
    document.querySelectorAll('.keybar').forEach(function (k) { k.hidden = true; });
    var _p0 = document.querySelector('.main .panel'); if (_p0) _p0.classList.add('wf-home-mode');
    var acts = document.querySelector('.main .panel .actions'); if (acts) acts.style.display = 'none';
    var t = document.getElementById('title'); if (t) t.textContent = '工作流';
    /* ROUND 706: 描述跟 catalog 走 */
    var d = document.getElementById('desc'); if (d) d.textContent = (moduleById('workflow') || {}).desc || '';
    var p = document.getElementById('params'); if (!p) return;
    p.innerHTML = '<div class="wf-home">' + groups().map(function (g) {
      var n = tasksOf(g.id).length;
      return '<button class="wf-card" type="button" data-g="' + esc(g.id) + '">' +
        '<span class="wf-card-n">' + esc(g.name) + '</span>' +
        '<span class="wf-card-s">' + esc(g.sub || '') + '</span>' +
        '<span class="wf-card-m">' + n + ' 个功能 <b>\u203a</b></span>' +
      '</button>';
    }).join('') + '</div>';
    p.querySelectorAll('.wf-card').forEach(function (c) {
      c.onclick = function () {
        curGroup = c.dataset.g;
        var first = tasksOf(curGroup)[0];
        if (first) { curTask = first.id; LAST_TASK[curMod] = curTask; }
        renderSubnav(); renderPanel(); paintRunLabel(); tabPop();
      };
    });
  }

  window.__wfState = function () { return { group: curGroup }; };
})();


/* ===== ROUND 708: 文本溯源作为「文本」的子工具 ===== */
(function () {
  var q = function (sel) { return document.querySelector(sel); };
  var _panel = renderPanel;
  renderPanel = function () {
    _panel();
    var isTM = (curMod === 'text' && ['textmap','textmap_proc'].includes(curTask));
    var box = document.getElementById('textmapbox');
    if (box && isTM) box.dataset.tmView = curTask;
    var lb = document.getElementById('locresbox');
    var ab = document.getElementById('assetbox');
    var p = document.getElementById('params');
    var acts = document.querySelector('.main .panel .actions');
    if (isTM) {
      if (box) box.hidden = false;
      if (lb) lb.hidden = true;
      if (ab) ab.hidden = true;
      if (p) p.style.display = 'none';
      if (acts) acts.style.display = 'none';
    } else {
      if (box) box.hidden = true;
      if (p) p.style.display = '';
      /* ROUND 793: 工作流的按钮由它自己的包装器管，这里别再把工作流首页的 .actions 恢复出来 */
      if (acts && curMod !== 'workflow') acts.style.display = '';
    }
  };
})();

/* ===== ROUND 766: 文本模块的 locres 四个工具（导出/导入/生成/检查）合并成一个子导航「文本locres」 ===== */
(function () {
  var LOC_IDS = ['loc_export', 'loc_import', 'loc_build', 'pak_locres'];
  var LOC_NAV = {
    loc_export: 'locres 导出',
    loc_import: 'locres 导入',
    loc_build: '资产生成 locres',
    pak_locres: 'PAK locres 检查'
  };
  function locLast() {
    try {
      var v = localStorage.getItem('ti-text-locres-last');
      if (v && LOC_IDS.indexOf(v) >= 0) return v;
    } catch (e) {}
    return LOC_IDS[0];
  }
  function locGo(id) {
    if (!id || LOC_IDS.indexOf(id) < 0) return;
    var mm = document.querySelector('.main');
    if (mm) { mm.classList.remove('page-in'); clearTimeout(pageIn._t); }
    curTask = id;
    LAST_TASK[curMod] = id;
    try { localStorage.setItem('ti-text-locres-last', id); } catch (e) {}
    renderSubnav(); renderPanel(); paintRunLabel(); locItemPop();
  }
  /* ROUND 825: 文本locres 子功能切换 → 面板内元素从上往下逐个弹出（与 AI 文本翻译一致） */
  function locItemPop() {
    if (document.body.classList.contains('no-anim')) return;
    var pb = document.getElementById('params');
    if (!pb) return;
    var panel = pb.closest('.panel');
    var items = [];
    if (panel) {
      var head = panel.querySelector('.panel-head');
      if (head) items = items.concat(Array.prototype.slice.call(head.children));
    }
    items = items.concat(Array.prototype.slice.call(pb.children));
    if (panel) {
      var acts = panel.querySelector('.actions');
      if (acts && acts.getClientRects().length) items.push(acts);
    }
    items = items.filter(function (el) { return el && el.getClientRects().length > 0; });
    if (!items.length) return;
    items.forEach(function (el, i) { el.style.setProperty('--bi', String(i)); el.classList.remove('loc-tab-pop'); });
    void pb.offsetWidth;
    items.forEach(function (el) { el.classList.add('loc-tab-pop'); });
  }
  var _sub = renderSubnav;
  renderSubnav = function () {
    _sub();
    if (curMod !== 'text') return;
    var box = document.getElementById('subnav');
    if (!box) return;
    if (box.querySelector('button[data-t="text_locres"]')) return;
    var b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('data-t', 'text_locres');
    b.textContent = '文本locres';
    if (LOC_IDS.indexOf(curTask) >= 0) b.className = 'on';
    b.onclick = function () {
      if (LOC_IDS.indexOf(curTask) >= 0) return;
      locGo(locLast());
    };
    box.insertBefore(b, box.firstChild);
  };
  var _panel = renderPanel;
  renderPanel = function () {
    _panel();
    if (curMod !== 'text' || LOC_IDS.indexOf(curTask) < 0) return;
    var pb = document.getElementById('params');
    if (!pb || pb.querySelector('.loc-tabs')) return;
    var bar = document.createElement('div');
    bar.className = 'subnav loc-tabs';
    LOC_IDS.forEach(function (id) {
      var t = document.createElement('button');
      t.type = 'button';
      t.setAttribute('data-lt', id);
      t.textContent = LOC_NAV[id];
      if (id === curTask) t.className = 'on';
      t.onclick = function () { if (id !== curTask) locGo(id); };
      bar.appendChild(t);
    });
    pb.insertBefore(bar, pb.firstChild);
  };
  /* 简介抽屉里的功能列表也补上合并后的名字 */
  var _intro = openIntro;
  openIntro = function (id) {
    _intro(id);
    if (id !== 'text') return;
    var body = document.getElementById('introBody');
    var list = body && body.querySelector('.ilist');
    if (!list) return;
    for (var i = 0; i < list.children.length; i++) {
      if (list.children[i].textContent === '文本locres') return;
    }
    var sp = document.createElement('span');
    sp.textContent = '文本locres';
    list.insertBefore(sp, list.firstChild);
  };
})();

/* ===== ROUND 774: 顶部 PAK 路径输入（文本模块：文本locres 检查 / 本地文本定位） ===== */
(function () {
  function bindPak() {
    var inp = document.getElementById('pakPath');
    var btn = document.getElementById('pakBrowse');
    if (!inp || !btn || btn.__pakBound) return;
    btn.__pakBound = true;
    btn.onclick = async function () {
      btn.disabled = true;
      try {
        var r = await api('/api/pickfile', { filter: 'PAK (*.pak)|*.pak|所有文件 (*.*)|*.*' });
        if (r && r.path) {
          inp.value = r.path;
          inp.title = r.path;
          inp.dispatchEvent(new Event('input', { bubbles: true }));
          inp.dispatchEvent(new Event('change', { bubbles: true }));
        }
      } catch (e) { setStatus('打开失败: ' + e.message, 'err'); }
      btn.disabled = false;
    };
    inp.addEventListener('input', function () { inp.title = inp.value; });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bindPak);
  else bindPak();
})();
