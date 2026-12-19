/* One progress snapshot per task. Only the visible panels own DOM nodes.
   No additional network polling. Render at most ten times a second. */
const TaskMeter = (() => {
  'use strict';
  const jobs = new Map();
  const phases = {
    prepare: ['准备中', 'Preparing'], scan: ['扫描文件', 'Scanning files'],
    single: ['单串翻译', 'Translating text'], translate: ['批量翻译', 'Translating entries'],
    extract: ['KissE · 抽取蓝图文本', 'KissE · Extracting text'],
    apply: ['KissE · 回写资产', 'KissE · Writing assets'],
    index: ['建立文本索引', 'Building text index'], locate: ['文本定位', 'Locating text']
  };
  const nativeKey = 'text:textmap';
  let hhKey = '', timer = 0, last = -Infinity;

  function label(zh, en) {
    if (typeof TT === 'function') return TT(zh, en);
    const home = document.getElementById('nav_home');
    return (home ? /Home/i.test(home.textContent) : /^en/i.test(document.documentElement.lang)) ? en : zh;
  }

  function start(key, phase = '') {
    const now = performance.now();
    jobs.set(key, { phase, operation: phase, start: now, since: now, done: 0, total: 0, state: 'running' });
    schedule();
  }

  function update(key, counts) {
    const j = jobs.get(key);
    if (!j || j.state !== 'running' || !counts) return;
    if (counts.phase && counts.phase !== j.phase) {
      j.phase = counts.phase;
      j.since = performance.now();
      j.done = j.total = 0;
    }
    const done = Number(counts.done), total = Number(counts.total);
    if (!Number.isFinite(total) || !Number.isFinite(done) || done < 0 || total <= 0 ||
        counts.done == null || typeof counts.done === 'boolean' || done > total) return;
    j.done = done;
    j.total = total;
    j.percentOnly = !!counts.percentOnly;
    schedule();
  }

  function parse(line) {
    // A child process may redraw one terminal line many times with CR.
    const frames = String(line).split(/[\r\n]/);
    for (let i = frames.length - 1; i >= 0; i--) {
      const frame = frames[i].trim();
      if (!frame || frame.startsWith('$')) continue;
      const pair = frame.match(/(?:^|[\s\[（(:：])(\d+)\s*\/\s*(\d+)(?=$|[\s\]）),，:：·]|文件|条|项|个|行|资产|files?|entries|rows?)/i);
      if (pair && +pair[2] > 0 && +pair[1] <= +pair[2]) {
        return {done: +pair[1], total: +pair[2]};
      }
      const pct = frame.match(/(?:^|[^\d.\-])(\d{1,3}(?:\.\d+)?)\s*[%％]/);
      if (pct && +pct[1] <= 100) return {done: +pct[1], total: 100, percentOnly: true};
    }
    return null;
  }

  function feedProgress(key, lines) {
    const j = jobs.get(key);
    if (!j || j.state !== 'running' || j.structured) return;
    for (let i = lines.length - 1; i >= 0; i--) {
      const result = parse(lines[i]);
      if (result) { update(key, result); break; }
    }
  }

  function snapshot(key, counts) {
    const j = jobs.get(key);
    if (j && counts) {
      j.structured = true;
      update(key, counts);
    }
  }

  function finish(key, state, error = '') {
    const j = jobs.get(key);
    if (!j || j.state !== 'running') return;
    if (state === 'stop') jobs.delete(key);
    else {
      j.state = state;
      j.end = performance.now();
      j.error = String(error || '').trim().split(/[\r\n]/)[0].slice(0, 150);
    }
    schedule();
  }

  function panel(id, before) {
    if (!before) return null;
    let el = document.getElementById(id);
    if (!el) {
      el = document.createElement('div');
      el.id = id;
      el.hidden = true;
      before.before(el);
    }
    if (!el.classList.contains('tp-progress')) {
      el.classList.add('tp-progress');
      if (id === 'tmProgress') el.classList.add('tw-local');
      el.innerHTML = '<div class="tp-progress-head"><span class="tp-progress-name"></span>' +
        '<span class="tp-progress-pct"></span></div>' +
        '<div class="tp-progress-track" role="progressbar" aria-valuemin="0" aria-valuemax="100">' +
        '<div class="tp-progress-fill"></div></div><div class="tp-progress-meta"></div>';
    }
    return el;
  }

  function duration(seconds) {
    const n = Math.round(seconds);
    if (seconds < 60) return seconds.toFixed(1) + 's';
    return Math.floor(n / 60) + 'm ' + (n % 60) + 's';
  }

  function render(el, j) {
    if (!el) return;
    el.hidden = !j;
    if (!j) return;
    const running = j.state === 'running', ok = j.state === 'done';
    const now = running ? performance.now() : j.end;
    const elapsed = duration((now - j.start) / 1000);
    const phase = !running && j.phase === 'prepare' ? j.operation : j.phase;
    const name = phases[phase] ? label(...phases[phase]) :
      document.getElementById('title')?.textContent.trim() || label('任务', 'Task');
    const pct = ok ? 100 : j.total ? Math.min(99, Math.floor(100 * j.done / j.total)) : null;
    const track = el.querySelector('.tp-progress-track');
    el.dataset.state = j.state;
    el.classList.toggle('tp-unknown', running && pct === null);
    el.querySelector('.tp-progress-name').textContent = name;
    el.querySelector('.tp-progress-pct').textContent = pct === null ? (running ? '…' : '—') : pct + '%';
    track.setAttribute('aria-label', name);
    if (pct === null) track.removeAttribute('aria-valuenow');
    else track.setAttribute('aria-valuenow', String(pct));
    el.querySelector('.tp-progress-fill').style.width = (pct || 0) + '%';
    const parts = [];
    if (running) {
      if (j.total && !j.percentOnly) parts.push(label('已处理 ', 'Processed ') + j.done + '/' + j.total);
      parts.push(label('用时 ', 'Elapsed ') + elapsed);
      if (j.done > 0 && j.done < j.total) {
        const eta = (now - j.since) / 1000 * ((j.total - j.done) / j.done);
        if (Number.isFinite(eta)) parts.push(label('预计剩余 ', 'Remaining ') + duration(eta));
      }
    } else {
      parts.push(ok ? label('完成', 'Completed') : label('失败', 'Failed'), elapsed);
      if (!ok && j.error) parts.push(window.RT ? RT(j.error) : j.error);
    }
    el.querySelector('.tp-progress-meta').textContent = parts.join(' · ');
  }

  function paint() {
    timer = 0;
    last = performance.now();
    const key = runKey();
    const hh = document.getElementById('tiHanhua');
    const showHH = hh && !hh.hidden;
    const actions = document.querySelector('.panel > .actions');
    const tm = document.getElementById('textmapbox');
    render(panel('taskProgress', actions), !showHH && key !== nativeKey && jobs.get(key));
    render(panel('tmProgress', tm?.querySelector('#tlActs')?.closest('.tw-local') || tm?.firstElementChild),
           key === nativeKey && jobs.get(nativeKey));
    if (hh) render(panel('hhTaskProgress', hh.querySelector('.hh-summary')), showHH && jobs.get(hhKey));
    if ([...jobs.values()].some(j => j.state === 'running')) timer = setTimeout(paint, 200);
  }

  function schedule() {
    if (timer) clearTimeout(timer);
    timer = setTimeout(paint, Math.max(0, 100 - (performance.now() - last)));
  }

  function showText(key) { hhKey = key; schedule(); }
  document.addEventListener('DOMContentLoaded', () => {
    const home = document.getElementById('nav_home');
    if (home) new MutationObserver(schedule).observe(home, {childList:true, subtree:true, characterData:true});
    schedule();
  });
  function workspace(result) {
    const counts = result?.progress;
    if (counts?.phase !== 'locate') return;
    const job = jobs.get(nativeKey);
    if (result.state === 'running' && (!job || job.state !== 'running')) start(nativeKey, 'locate');
    if (jobs.get(nativeKey)?.phase !== 'locate') return;
    snapshot(nativeKey, counts);
    if (result.state === 'done' || result.state === 'error') finish(nativeKey, result.state, result.error);
  }

  function running(key) { const j = jobs.get(key); return !!(j && j.state === 'running'); }
  return {start, snapshot, feedProgress, finish, schedule, showText, workspace, running};
})();
