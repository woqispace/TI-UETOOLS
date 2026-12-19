/* ==========================================================================
   快捷键（参考 Blender）
   Tab  双击 → 主页；长按 → 工具轮盘，松手/点击切到指向的工具
   ~    长按 → 当前工具的子功能轮盘，松手/点击切到指向的子功能
   Space 点一下 = 开始；长按 1s 出进度条，再 3s 满 = 停止（防误触）
   ========================================================================== */
(function () {
  if (window.__hkBound) return;
  window.__hkBound = true;

  let R = 168;                // 轮盘半径（按条目数自适应）
  const HOLD_SHOW = 1000;     // ROUND 73: 按住 1s 出进度条
  const HOLD_FULL = 2000;     // ROUND 73: 再用 2s 走满（合计 3s 停止）
  const isEn = () => (window.I18N && I18N.lang && I18N.lang() === 'en') || localStorage.getItem('ti-lang') === 'en';
  const TT = (zh, en) => (isEn() ? en : zh);

  /* ---------------- 轮盘 ---------------- */
  let ring = null;
  let ringItems = [];
  let ringIndex = -1;
  let ringCurIdx = -1;        // 当前页面不在轮盘中时，圆心没有选中项
  let ringKind = null;        // 'mod' | 'task'
  let ringCenter = { x: 0, y: 0 };
  let ringOpen = false;

  function buildRing() {
    if (ring) return ring;
    ring = document.createElement('div');
    ring.className = 'hk-ring';
    ring.id = 'hkRing';
    ring.hidden = true;
    ring.innerHTML = '<div class="hk-ring-bg"></div>' +
      '<div class="hk-ring-core"><b id="hkCore"></b></div>';
    document.body.appendChild(ring);
    ring.addEventListener('click', (e) => {
      const it = e.target.closest('.hk-item');
      if (it) {
        ringIndex = Number(it.dataset.i);
        closeRing(true);
      }
    });
    return ring;
  }


  /* 轮盘开着的时候把页面上的可聚焦元素暂时摘掉，WebView2 的 Tab 焦点遍历
     是宿主层做的，单靠 preventDefault 拦不住，会看到焦点框一格格滚过按钮 */
  let frozen = [];
  function freezeFocus() {
    restoreFocus();
    frozen = [];
    document.querySelectorAll('button, a[href], input, select, textarea, [tabindex]').forEach((el) => {
      frozen.push([el, el.getAttribute('tabindex')]);
      el.setAttribute('tabindex', '-1');
    });
  }
  function restoreFocus() {
    frozen.forEach(([el, old]) => {
      if (old === null) el.removeAttribute('tabindex');
      else el.setAttribute('tabindex', old);
    });
    frozen = [];
  }

  function ringSource(kind) {
    if (kind === 'mod') {
      return (CATALOG.modules || [])
        .filter((m) => m.status === 'ready' && m.id !== 'home' && m.id !== 'repo')
        .map((m) => {
          const name = document.querySelector('#nav_' + m.id + ' .ni-name');
          return { id: m.id, label: name ? name.textContent : m.name, cur: m.id === curMod };
        });
    }
    /* ROUND 388: 子功能优先按 #subnav 上真实存在的按钮来列
       —— 工具型模块没有 catalog.tasks，但也会有子页（资产浏览 / JSON ⇄ uasset） */
    const sn = document.querySelectorAll('#subnav button');
    if (sn && sn.length) {
      const list = [];
      [].forEach.call(sn, (b) => {
        const id = b.dataset.t || b.dataset.utab || '';
        if (!id) return;
        list.push({
          id: id,
          key: b.dataset.utab ? 'utab' : 't',
          label: (b.textContent || '').trim(),
          sub: '',
          cur: b.classList.contains('on'),
        });
      });
      if (list.length) return list;
    }
    const m = (CATALOG.modules || []).find((x) => x.id === curMod);
    return ((m && m.tasks) || [])
      .filter((t) => !t.soon)
      .map((t) => ({ id: t.id, label: t.nav || t.title, sub: '', cur: t.id === curTask }));
  }

  let ringOpenedAt = 0;
  let ringEnterMs = 800;      // 本轮到「全部弹完」需要的毫秒数

  function openRing(kind, x, y) {
    ringOpenedAt = performance.now();
    ringEnterMs = 800;
    const items = ringSource(kind);
    if (!items.length) return false;
    buildRing();
    ringKind = kind;
    ringItems = items;
    ringIndex = items.findIndex((t) => t.cur);
    if (kind === 'task' && ringIndex < 0) ringIndex = 0;
    ringCurIdx = ringIndex;

    R = items.length <= 6 ? 118 : 146;
    ring.style.setProperty('--hk-r', R + 'px');
    const pad = R + 76;
    ringCenter = {
      x: Math.max(pad, Math.min(window.innerWidth - pad, x)),
      y: Math.max(pad, Math.min(window.innerHeight - pad, y)),
    };

    [...ring.querySelectorAll('.hk-item')].forEach((n) => n.remove());
    /* ROUND 76: 上一次退场/早退会把内联样式留在中心盘和容器上，这里先清干净，
       否则「中间的球」第二次就不见了 */
    const _coreReset = ring.querySelector('.hk-ring-core');
    if (_coreReset) {
      ['opacity', 'transition', 'animation', 'scale', 'filter'].forEach((k) => _coreReset.style.removeProperty(k));
    }
    ['opacity', 'transition'].forEach((k) => ring.style.removeProperty(k));
    // ROUND 57: 从最上面那颗开始依次跳出（按各按钮 y 坐标排序）
    const _ys = items.map((it, i) => Math.sin((-90 + i * (360 / items.length)) * Math.PI / 180) * R);
    const _order = _ys.map((y, i) => ({ y, i })).sort((p, q) => p.y - q.y).map((o) => o.i);
    const _rank = new Array(items.length).fill(0);
    _order.forEach((idx, r) => { _rank[idx] = r; });
    var rankOf = (i) => _rank[i] || 0;
    const n = items.length;
    const step = 360 / n;
    items.forEach((it, i) => {
      const a = -90 + i * step;
      const el = document.createElement('div');
      el.className = 'hk-item' + (it.cur ? ' cur' : '');
      el.dataset.i = String(i);
      el.style.transform = 'rotate(' + a + 'deg) translate(' + R + 'px) rotate(' + (-a) + 'deg)';
      const _delay = (typeof rankOf === 'function' ? rankOf(i) * 46 : i * 24);
      el.style.setProperty('--hk-d', _delay + 'ms');
      if (i === 0) ringEnterMs = 0;
      ringEnterMs = Math.max(ringEnterMs, _delay + 440);   // 440 = hkItemPop 时长
      /* ROUND 99: 轮盘里不显示版本号/副标题，只留名字，压字上也清爽 */
      const name = document.createElement('span');
      name.className = 'hk-name';
      name.textContent = it.label;
      el.appendChild(name);
      ring.appendChild(el);
    });

    ring.style.left = ringCenter.x + 'px';
    ring.style.top = ringCenter.y + 'px';
    ring.hidden = false;
    ring.classList.remove('out');
    void ring.offsetWidth;
    ring.classList.add('in');
    ringOpen = true;
    document.addEventListener('mousemove', onRingMove, true);
    // 开轮盘时把焦点从按钮上摘掉，否则 Tab 还会继续在页面上滚焦点框
    document.documentElement.classList.add('hk-open');
    freezeFocus();
    const ae = document.activeElement;
    if (ae && ae !== document.body && typeof ae.blur === 'function') ae.blur();
    paintRing();
    return true;
  }

  function paintRing() {
    if (!ring) return;
    ring.querySelectorAll('.hk-item').forEach((el, i) => el.classList.toggle('on', i === ringIndex));
    const core = ring.querySelector('#hkCore');
    if (core) core.textContent = ringItems[ringIndex]?.label || TT('工具轮盘', 'Tool wheel');
  }

  function onRingMove(e) {
    if (!ringOpen || !ringItems.length) return;
    const dx = e.clientX - ringCenter.x;
    const dy = e.clientY - ringCenter.y;
    /* ROUND 97: 鼠标挪回中间圆附近 = 放弃这次选择，退回「当前页面」那一项，
       松手时 pick.cur 成立就不会跳转 */
    if (Math.hypot(dx, dy) < 58) {
      if (ringIndex !== ringCurIdx) { ringIndex = ringCurIdx; paintRing(); }
      return;
    }
    const deg = (Math.atan2(dy, dx) * 180) / Math.PI;
    const step = 360 / ringItems.length;
    let idx = Math.round((deg + 90) / step);
    idx = ((idx % ringItems.length) + ringItems.length) % ringItems.length;
    if (idx !== ringIndex) { ringIndex = idx; paintRing(); }
  }

  function closeRing(activate) {
    if (!ringOpen) return;
    ringOpen = false;
    document.removeEventListener('mousemove', onRingMove, true);
    document.documentElement.classList.remove('hk-open');
    restoreFocus();
    const kind = ringKind;
    const pick = ringItems[ringIndex];
    if (ring) {
      /* ROUND 78: 判定看「按钮是不是都已经显出来了」，而不是掐时间。
         只要全部弹出（每颗 opacity >= 0.92）就走收缩动画；还有没出来的才定格淡出。 */
      const _items = [...ring.querySelectorAll('.hk-item')];
      const _shownAll = _items.every((el) => (parseFloat(getComputedStyle(el).opacity) || 0) >= 0.92);
      const _early = !_shownAll;
      if (_early) {
        /* ROUND 75: 入场没放完就被打断 —— 定格当前位置/缩放/透明度，就地模糊淡出，
           不补弹、不位移、不往中间收。 */
        const _imp0 = (el, k, v) => el.style.setProperty(k, v, 'important');
        _items.forEach((el) => {
          const cs = getComputedStyle(el);
          const _op = Math.min(1, parseFloat(cs.opacity) || 0);
          const _sc = (cs.scale && cs.scale !== 'none') ? parseFloat(cs.scale) || 1 : 1;
          const _bl = parseFloat((cs.filter.match(/blur\(([\d.]+)px\)/) || [0, 0])[1]) || 0;
          const _tf = cs.transform;
          _imp0(el, 'animation', 'none');
          _imp0(el, 'transition', 'none');
          if (_tf && _tf !== 'none') _imp0(el, 'transform', _tf);
          _imp0(el, 'scale', String(_sc));
          _imp0(el, 'opacity', String(_op));
          _imp0(el, 'filter', 'blur(' + _bl + 'px)');
        });
        /* ROUND 96: 中心盘也要一起冻结再模糊淡出，否则它只是「消失」没有模糊 */
        const _core0 = ring.querySelector('.hk-ring-core');
        if (_core0) {
          const cs0 = getComputedStyle(_core0);
          const cOp = Math.min(1, parseFloat(cs0.opacity) || 0);
          const cSc = (cs0.scale && cs0.scale !== 'none') ? parseFloat(cs0.scale) || 1 : 1;
          const cBl = parseFloat((cs0.filter.match(/blur\(([\d.]+)px\)/) || [0, 0])[1]) || 0;
          _imp0(_core0, 'animation', 'none');
          _imp0(_core0, 'transition', 'none');
          _imp0(_core0, 'scale', String(cSc));
          _imp0(_core0, 'opacity', String(cOp));
          _imp0(_core0, 'filter', 'blur(' + cBl + 'px)');
        }
        void ring.offsetWidth;
        _items.forEach((el) => {
          const cs = getComputedStyle(el);
          const _bl = parseFloat((cs.filter.match(/blur\(([\d.]+)px\)/) || [0, 0])[1]) || 0;
          _imp0(el, 'transition', 'opacity .26s linear, filter .26s ease');
          _imp0(el, 'opacity', '0');
          _imp0(el, 'filter', 'blur(' + Math.max(12, _bl + 8) + 'px)');
        });
        if (_core0) {
          const cBl2 = parseFloat((getComputedStyle(_core0).filter.match(/blur\(([\d.]+)px\)/) || [0, 0])[1]) || 0;
          _imp0(_core0, 'transition', 'opacity .26s linear, filter .26s ease');
          _imp0(_core0, 'opacity', '0');
          _imp0(_core0, 'filter', 'blur(' + Math.max(12, cBl2 + 8) + 'px)');
        }
        setTimeout(() => { if (ring && !ringOpen) ring.hidden = true; }, 300);
      }
      const _n = _items.length || 1;
      const _accent = (getComputedStyle(document.documentElement).getPropertyValue('--fg') || '#c8c8d0').trim();
      const imp = (el, k, v) => el.style.setProperty(k, v, 'important');
      const _core = ring.querySelector('.hk-ring-core');
      if (!_early) _items.forEach((el, i) => {
        const a = -90 + i * (360 / _n);
        imp(el, 'animation', 'none');
        imp(el, 'transition', 'none');
        /* ROUND 77: 正常退场时按钮已经全弹完了，起点就是「满显、原位」；
           不要读 computed（animation 关掉后基础样式是 opacity:0，读出来就成瞬隐了） */
        imp(el, 'transform', 'rotate(' + a + 'deg) translate(' + R + 'px) rotate(' + (-a) + 'deg)');
        imp(el, 'scale', '1');
        imp(el, 'opacity', '1');
        imp(el, 'filter', 'blur(0px)');
        imp(el, 'text-shadow', 'none');
        el.dataset.hkBl = '0';
      });
      if (_core && !_early) {
        imp(_core, 'animation', 'none');
        imp(_core, 'transition', 'none');
        imp(_core, 'opacity', '1');
        imp(_core, 'scale', '1');
        imp(_core, 'filter', 'blur(0px)');
      }
      if (!_early) void ring.offsetWidth;
      void ring.getBoundingClientRect();
      const _go = () => {
        if (_core) {
          imp(_core, 'transition', '');
          imp(_core, 'opacity', '0');
          imp(_core, 'scale', '0.55');
          imp(_core, 'filter', 'blur(14px)');
        }
        _items.forEach((el, i) => {
          const a = -90 + i * (360 / _n);
          imp(el, 'transition', '');
          el.classList.add('hk-out');
          imp(el, 'transform', 'rotate(' + a + 'deg) translate(' + (R * 0.12) + 'px) rotate(' + (-a) + 'deg)');
          const _bl0 = parseFloat(el.dataset.hkBl || '0') || 0;
          imp(el, 'scale', String(Math.max(0.2, (parseFloat(getComputedStyle(el).scale) || 1) * 0.45)));
          imp(el, 'opacity', '0');
          imp(el, 'filter', 'blur(' + Math.max(18, _bl0 + 10) + 'px)');
          imp(el, 'text-shadow', '0 0 6px ' + _accent + ', 0 0 14px ' + _accent + ', 0 0 24px ' + _accent);
          imp(el, 'box-shadow', '0 0 16px 8px ' + _accent + '99, 0 0 38px 14px ' + _accent + '55');
        });
      };
      if (!_early) {
        setTimeout(_go, 32);
        ring.classList.remove('in');
        ring.classList.add('out');
        const node = ring;
        setTimeout(() => { if (node && !ringOpen) node.hidden = true; }, 700);
      }
    }
    if (!activate || !pick || pick.cur) return;
    if (kind === 'mod') {
      const btn = document.getElementById('nav_' + pick.id);
      if (btn) btn.click();                       // 走和鼠标一样的切换动画
    } else {
      const btn = document.querySelector('#subnav button[data-t="' + pick.id + '"]') ||
        document.querySelector('#subnav button[data-utab="' + pick.id + '"]');
      if (btn) btn.click();                       // 走和鼠标一样的 tabPop
    }
  }


  /* ROUND 61: 快捷键可自定义（存 localStorage，设置里可改） */
  var HK_DEF = { mod: 'Tab', home: 'Tab', task: 'Backquote', run: 'Space' };
  function hkCfg() {
    var o = {};
    try { o = JSON.parse(localStorage.getItem('ti-hk') || '{}') || {}; } catch (e) { o = {}; }
    const mod = o.mod || HK_DEF.mod;
    const run = o.run || HK_DEF.run;
    // 老配置可能已用 Tab 启动任务；此时让新手势与工具轮盘共用键。
    const home = o.home || (run === HK_DEF.home ? mod : HK_DEF.home);
    return { mod, home, task: o.task || HK_DEF.task, run };
  }
  function hkName(code) {
    if (code === 'Backquote') return '~';
    if (code === 'Space') return 'Space';
    if (/^Key[A-Z]$/.test(code)) return code.slice(3);
    if (/^Digit[0-9]$/.test(code)) return code.slice(5);
    if (/^F[0-9]{1,2}$/.test(code)) return code;
    return code;
  }

  /* ---------------- 空格：开始 / 长按停止 ---------------- */
  let hold = null;            // { t0, showT, fullT, raf }
  let progWrap = null;
  let progFill = null;

  function ensureProg() {
    if (progWrap && document.body.contains(progWrap)) return progWrap;
    const run = document.getElementById('run');
    if (!run || !run.parentNode) return null;
    progWrap = document.createElement('div');
    progWrap.className = 'hk-prog';
    progWrap.id = 'hkProg';
    progWrap.hidden = true;
    /* ROUND 361: 去掉文字提示（会溢出卡片），只留一条细进度条，并紧贴「停止」按钮底部 */
    progWrap.innerHTML = '<i></i>';
    /* ROUND 94: 放进按钮行内，用绝对定位对齐到「停止」按钮下面 */
    const row = run.closest('.tp-actions, .row, .btns') || run.parentNode;
    if (row) {
      if (getComputedStyle(row).position === 'static') row.style.position = 'relative';
      row.appendChild(progWrap);
    } else {
      run.parentNode.appendChild(progWrap);
    }
    progFill = progWrap.querySelector('i');
    return progWrap;
  }

  function clearHold() {
    if (!hold) return;
    cancelAnimationFrame(hold.raf);
    clearTimeout(hold.showT);
    hold = null;
    try { document.body.classList.remove('hk-holding'); } catch (e) {}
    if (progWrap) {
      if (progFill) progFill.style.width = '0%';
      progWrap.classList.remove('on');
      progWrap.hidden = true;
    }
  }

  function startHold() {
    const stop = document.getElementById('stop');
    if (!stop || stop.disabled) return;
    if (hold) return;
    const wrap = ensureProg();
    if (!wrap) return;
    hold = { raf: 0, showT: 0 };
    hold.showT = setTimeout(() => {
      if (!hold) return;
      /* ROUND 94: 对齐到「停止」按钮：左边距 + 同样宽度 */
      const stopBtn = document.getElementById('stop');
      const rowEl = wrap.parentNode;
      if (stopBtn && rowEl) {
        const rr = rowEl.getBoundingClientRect();
        const sr = stopBtn.getBoundingClientRect();
        wrap.style.left = Math.round(sr.left - rr.left) + 'px';
        wrap.style.width = Math.round(sr.width) + 'px';
        /* 贴在按钮底边里侧，不再落到卡片外 */
        wrap.style.top = Math.round(sr.top - rr.top + sr.height + 2) + 'px';
      }
      wrap.hidden = false;
      void wrap.offsetWidth;
      wrap.classList.add('on');
      document.body.classList.add('hk-holding');   /* ROUND 361d: 提示文字走状态行伪元素 */

      const t0 = performance.now();
      const tick = (now) => {
        if (!hold) return;
        const p = Math.min(1, (now - t0) / HOLD_FULL);
        if (progFill) progFill.style.width = (p * 100).toFixed(1) + '%';
        if (p >= 1) {
          clearHold();
          const sb = document.getElementById('stop');
          if (sb && !sb.disabled) sb.click();
          return;
        }
        hold.raf = requestAnimationFrame(tick);
      };
      hold.raf = requestAnimationFrame(tick);
    }, HOLD_SHOW);
  }

  function isTyping(el) {
    if (!el) return false;
    const tag = (el.tagName || '').toLowerCase();
    return tag === 'input' || tag === 'textarea' || tag === 'select' || el.isContentEditable;
  }

  function modalOpen() {
    const m = document.getElementById('updModal');
    const menu = document.getElementById('menu');
    return !!(m && !m.hidden) || !!(menu && menu.classList.contains('on'));
  }

  /* ---------------- 事件 ---------------- */
  const WHEEL_HOLD_MS = 150;
  const DOUBLE_TAP_MS = 350;
  let press = null;
  let lastTap = null;
  let lastX = null;
  let lastY = null;

  function releasePress() {
    if (press) clearTimeout(press.timer);
    press = null;
  }

  document.addEventListener('keydown', (e) => {
    if (e.altKey && e.code === 'Space') return;
    const cfg = hkCfg();
    const code = e.code;
    if (isTyping(e.target) || e.isComposing || modalOpen()) {
      lastTap = null;
      return;
    }
    if (code === 'Escape' && (ringOpen || press)) {
      e.preventDefault();
      closeRing(false);
      releasePress();
      lastTap = null;
      return;
    }
    if (code !== cfg.home) lastTap = null;
    const kind = code === cfg.mod ? 'mod' : code === cfg.task ? 'task' : null;
    if (kind || code === cfg.home) {
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat || ringOpen) return;
      releasePress();
      press = { code, home: code === cfg.home, start: performance.now(), held: false, timer: null };
      press.timer = setTimeout(() => {
        press.held = true;
        lastTap = null;
        if (kind) openRing(kind, lastX ?? window.innerWidth / 2, lastY ?? window.innerHeight / 2);
      }, WHEEL_HOLD_MS);
      return;
    }

    if (code === cfg.run && !ringOpen) {
      e.preventDefault();
      if (e.repeat) return;
      const run = document.getElementById('run');
      const stop = document.getElementById('stop');
      if (run && !run.disabled && run.style.display !== 'none') run.click();
      if (stop && !stop.disabled) startHold();
    }
  }, true);

  window.addEventListener('keyup', (e) => {
    if (e.code === hkCfg().run) clearHold();
    if (!press || e.code !== press.code) return;
    const { home, held, start } = press;
    releasePress();
    const allowed = !isTyping(e.target) && !e.isComposing && !modalOpen();
    if (allowed) e.preventDefault();
    if (ringOpen) closeRing(allowed);
    const now = performance.now();
    if (!allowed || !home || held || now - start >= WHEEL_HOLD_MS) {
      lastTap = null;
      return;
    }
    if (lastTap !== null && now - lastTap <= DOUBLE_TAP_MS) {
      lastTap = null;
      document.getElementById('nav_home')?.click();
    } else {
      lastTap = now;
    }
  }, true);

  document.addEventListener('mousemove', (e) => { lastX = e.clientX; lastY = e.clientY; }, { passive: true });
  function cancelPending() {
    lastTap = null;
    if (!ringOpen) releasePress();
  }
  document.addEventListener('focusin', (e) => { if (isTyping(e.target)) cancelPending(); });
  // WebView2 遍历焦点时可能短暂失焦，已打开的轮盘仍由松键关闭。
  window.addEventListener('blur', () => { clearHold(); cancelPending(); });
  document.addEventListener('mousedown', (e) => {
    cancelPending();
    if (ringOpen && !e.target.closest('.hk-ring')) closeRing(false);
  }, true);

  /* ROUND 61: 设置里的快捷键折叠块 */
  (function bindHkSettings() {
    var head = document.getElementById('hkFoldHead');
    var body = document.getElementById('hkFoldBody');
    var fold = document.getElementById('hkFold');
    if (!head || !body) return;
    function paint() {
      var c = hkCfg();
      document.querySelectorAll('.hk-in').forEach(function (inp) {
        var k = inp.dataset.act;
        inp.value = hkName(c[k]);
      });
    }
    /* ROUND 72: 折叠块带高度+透明度动画（WAAPI，不受 CSS 过渡被覆盖的影响） */
    var EASE = 'cubic-bezier(.4,0,.2,1)';
    function foldOpen(open) {
      body.style.overflow = 'hidden';
      if (open) {
        body.hidden = false;
        var h = body.scrollHeight;
        body.animate([{ height: '0px', opacity: 0 }, { height: h + 'px', opacity: 1 }],
          { duration: 240, easing: EASE });
      } else {
        var h2 = body.scrollHeight;
        var a = body.animate([{ height: h2 + 'px', opacity: 1 }, { height: '0px', opacity: 0 }],
          { duration: 200, easing: EASE });
        a.onfinish = function () { body.hidden = true; body.style.overflow = ''; };
      }
      head.setAttribute('aria-expanded', open ? 'true' : 'false');
      if (fold) fold.classList.toggle('open', open);
    }
    head.addEventListener('click', function () { foldOpen(body.hidden); });
    document.querySelectorAll('.hk-in').forEach(function (inp) {
      inp.addEventListener('focus', function () { inp.value = TT('按下按键…', 'Press a key…'); });
      inp.addEventListener('keydown', function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        if (ev.code === 'Escape') { paint(); inp.blur(); return; }
        var c = hkCfg();
        if (!ev.code || ev.repeat) return;
        const action = inp.dataset.act;
        // 两次短按可以和长按共用键；开始任务在按下时立即执行。
        const clash = Object.keys(c).some((other) =>
          other !== action && c[other] === ev.code &&
          (action === 'run' || other === 'run' || (action !== 'home' && other !== 'home')));
        if (clash) {
          inp.value = TT('该键已占用', 'Key in use');
          return;
        }
        c[action] = ev.code;
        try { localStorage.setItem('ti-hk', JSON.stringify(c)); } catch (e) {}
        paint();
        inp.blur();
      });
      inp.addEventListener('blur', paint);
    });
    var reset = document.getElementById('hkReset');
    if (reset) reset.addEventListener('click', function () {
      try { localStorage.removeItem('ti-hk'); } catch (e) {}
      paint();
    });
    paint();
  })();

})();
