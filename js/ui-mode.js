/*!
 * ui-mode.js — 界面重构的模式引擎（只做 DOM 增强，不碰 app.js 的任何逻辑）
 *
 *   1. 注入顶栏（logo / 小白一键 ↔ 高级 / 状态摘要）
 *   2. 注入小白三步向导 + 一键 build→export 流程
 *   3. 按模式给 <html> 加 class，由 ui-v2.css 决定露出多少
 *   4. 高级模式：次要参数一键收起（默认全展开，不藏功能）
 *
 * 硬约束：不删、不改名、不移动任何已有节点；新增节点一律不带 id，
 *         因此 ui-id-check.js 的 113 个 id 基线保持不变。
 * 回退：删掉 <script src="js/ui-mode.js"> 或打开 ?ui=legacy，界面完全回到重构前。
 */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const KEY = 'md-ui-mode';
  const html = document.documentElement;

  // 免改文件的对照开关
  const q = new URLSearchParams(location.search);
  if (q.get('ui') === 'legacy' || q.has('legacy')) {
    window.__UI_LEGACY = true;   // D29：让 ui-extra / bridge 一起早退
    return;
  }

  let topbar, modes, summary, wizard, goBtn, extraToggle;

  function readMode() {
    try {
      const v = localStorage.getItem(KEY);
      if (v === 'simple' || v === 'pro') return v;
    } catch (e) { /* 隐私模式忽略 */ }
    return 'simple';
  }
  function saveMode(m) {
    try { localStorage.setItem(KEY, m); } catch (e) { /* ignore */ }
  }

  // ---------------------------------------------------------------- 顶栏
  function buildTopbar() {
    const el = document.createElement('header');
    el.className = 'v2-topbar';
    el.innerHTML =
      '<div class="v2-logo"><span class="v2-dot">◎</span>' +
      '<b>花样唱片</b><small>AMS 多色圆片 · 3MF</small></div>' +
      '<div class="v2-modes">' +
      '<button type="button" data-m="simple">小白一键</button>' +
      '<button type="button" data-m="pro">高级模式</button>' +
      '</div>' +
      '<div class="v2-summary"><i></i><span>准备中…</span></div>';
    document.body.insertBefore(el, document.body.firstChild);
    topbar = el;
    modes = el.querySelectorAll('.v2-modes button');
    summary = el.querySelector('.v2-summary');
    modes.forEach((b) => b.addEventListener('click', () => setMode(b.getAttribute('data-m'))));
  }

  // ---------------------------------------------------------------- 小白向导
  function buildWizard() {
    const el = document.createElement('div');
    el.className = 'v2-wizard';
    el.innerHTML =
      '<div class="v2-step">' +
      '  <div class="v2-step-h"><span>1</span>选个图案</div>' +
      '  <div class="v2-choices">' +
      '    <button type="button" class="v2-choice on" data-pick="none"><i>◔</i><b>纯色扇形</b><small>最省事 · 几等分上色</small></button>' +
      '    <button type="button" class="v2-choice" data-pick="lib"><i>✧</i><b>挑个花纹</b><small>魔法阵 / 封面纹样</small></button>' +
      '    <button type="button" class="v2-choice" data-pick="file"><i>⇧</i><b>传我的图</b><small>SVG 沿线切开</small></button>' +
      '  </div>' +
      '</div>' +
      '<div class="v2-step">' +
      '  <div class="v2-step-h"><span>2</span>圆片多大</div>' +
      '  <div class="v2-pills">' +
      '    <button type="button" class="v2-pill" data-d="305">唱片 305mm</button>' +
      '    <button type="button" class="v2-pill" data-d="250">250mm</button>' +
      '    <button type="button" class="v2-pill" data-d="200">200mm</button>' +
      '    <button type="button" class="v2-pill on" data-d="170">170mm</button>' +
      '    <button type="button" class="v2-pill" data-d="60">小样 60mm</button>' +
      '  </div>' +
      '</div>' +
      '<div class="v2-step">' +
      '  <div class="v2-step-h"><span>3</span>分几等份颜色</div>' +
      '  <div class="v2-pills">' +
      '    <button type="button" class="v2-pill" data-n="0">整圆不分</button>' +
      '    <button type="button" class="v2-pill" data-n="2">2 等份</button>' +
      '    <button type="button" class="v2-pill" data-n="3">3 等份</button>' +
      '    <button type="button" class="v2-pill on" data-n="4">4 等份</button>' +
      '    <button type="button" class="v2-pill" data-n="6">6 等份</button>' +
      '    <button type="button" class="v2-pill" data-n="8">8 等份</button>' +
      '  </div>' +
      '</div>' +
      '<div class="v2-step">' +
      '  <div class="v2-step-h"><span>4</span>厚度与做法</div>' +
      '  <div class="v2-pills">' +
      '    <button type="button" class="v2-pill" data-t="0.6">薄 0.6mm</button>' +
      '    <button type="button" class="v2-pill on" data-t="1">标准 1mm</button>' +
      '    <button type="button" class="v2-pill" data-t="2">厚 2mm</button>' +
      '  </div>' +
      '  <div class="v2-pills" style="margin-top:8px">' +
      '    <button type="button" class="v2-pill on" data-stack="add">累加 · 整片做厚</button>' +
      '    <button type="button" class="v2-pill" data-stack="over">叠加 · 每层各自图案</button>' +
      '  </div>' +
      '  <div class="v2-pills v2-layers hide" style="margin-top:8px">' +
      '    <button type="button" class="v2-pill" data-l="1">1 层</button>' +
      '    <button type="button" class="v2-pill" data-l="2">2 层</button>' +
      '    <button type="button" class="v2-pill on" data-l="3">3 层</button>' +
      '    <button type="button" class="v2-pill" data-l="4">4 层</button>' +
      '    <button type="button" class="v2-pill" data-l="5">5 层</button>' +
      '  </div>' +
      '</div>' +
      '<button type="button" class="v2-go"><span>▶</span> 一键生成并下载 3MF</button>' +
      '<div class="v2-state"><i></i><span>选好后点上面的按钮，会自动建模并导出</span></div>' +
      '<div class="v2-note">叠加时其它层的图案可在高级模式里逐层设置 · <a data-go-pro>切到高级模式 →</a></div>';
    const scroll = $('scrollArea');
    scroll.insertBefore(el, scroll.firstChild);
    wizard = el;
    goBtn = el.querySelector('.v2-go');

    const mark = (sel, b) => {
      el.querySelectorAll(sel).forEach((x) => x.classList.remove('on'));
      b.classList.add('on');
    };
    el.querySelectorAll('[data-pick]').forEach((b) => b.addEventListener('click', () => {
      mark('[data-pick]', b); pick(b.dataset.pick);
    }));
    el.querySelectorAll('[data-d]').forEach((b) => b.addEventListener('click', () => {
      mark('[data-d]', b); setSize(b.dataset.d);
    }));
    el.querySelectorAll('[data-n]').forEach((b) => b.addEventListener('click', () => {
      mark('[data-n]', b); setN(b.dataset.n);
    }));
    el.querySelectorAll('[data-t]').forEach((b) => b.addEventListener('click', () => {
      mark('[data-t]', b); setThickness(b.dataset.t);
    }));
    el.querySelectorAll('[data-stack]').forEach((b) => b.addEventListener('click', () => {
      mark('[data-stack]', b); setStack(b.dataset.stack);
    }));
    el.querySelectorAll('[data-l]').forEach((b) => b.addEventListener('click', () => {
      mark('[data-l]', b); setLayers(b.dataset.l);
    }));
    el.querySelector('[data-go-pro]').addEventListener('click', () => setMode('pro'));
    goBtn.addEventListener('click', oneClick);
  }

  // ---------------------------------------------------------------- 交互：全部通过原有控件触发
  let wizardN = 4;          // 小白向导当前等分数（切图案会被 setSrc 重置，需要恢复）
  let wizardStack = 'add';  // 累加 / 叠加

  function fire(el) {
    if (!el) return;
    ['input', 'change'].forEach((t) => el.dispatchEvent(new Event(t, { bubbles: true })));
  }
  function clickTab(src) {
    const b = document.querySelector('#srcTabs button[data-src="' + src + '"]');
    if (b) b.click();
  }
  function pick(src) {
    html.classList.remove('show-pattern', 'show-lib', 'show-file', 'show-disc');
    if (src === 'lib') {
      clickTab('lib');
      const cell = document.querySelector('#libGrid .libCell') ||
        document.querySelector('#magicGrid .libCell') ||
        document.querySelector('#coverGrid .libCell');
      if (cell) cell.click();               // 自动套用一个花纹，避免空图案
      html.classList.add('show-pattern', 'show-lib');
    } else if (src === 'file') {
      clickTab('file');
      html.classList.add('show-pattern', 'show-file');
    } else {
      clickTab('none');
    }
    // setSrc() 会按图案源重置等分数（如 file/lib → 0），把向导的选择补回来
    setN(wizardN);
    updateSummary();
  }
  function setSize(d) {
    const b = document.querySelector('#segDisc button[data-d="' + d + '"]');
    if (b) b.click();
    else { const el = $('D'); if (el) { el.value = d; fire(el); } }
    updateSummary();
  }
  function setThickness(t) {
    const el = $('T');
    if (el) { el.value = t; fire(el); }
    updateSummary();
  }
  function setN(n) {
    wizardN = parseInt(n, 10);
    if (!isFinite(wizardN)) wizardN = 0;
    const b = wizardN > 0 ? document.querySelector('#segN button[data-n="' + wizardN + '"]') : null;
    if (b) b.click();
    else { const el = $('N'); if (el) { el.value = wizardN; fire(el); } }
    updateSummary();
  }
  function setStack(s) {
    wizardStack = s;
    const b = document.querySelector('#segStack button[data-stack="' + s + '"]');
    if (b) b.click();
    const lp = wizard && wizard.querySelector('.v2-layers');
    if (lp) lp.classList.toggle('hide', s !== 'over');
    if (s === 'over') {
      const on = lp && lp.querySelector('.on');
      setLayers(on ? on.dataset.l : '3');
    }
    updateSummary();
  }
  function setLayers(l) {
    const b = document.querySelector('#segLayers button[data-l="' + l + '"]');
    if (b) b.click();
    updateSummary();
  }

  // ---------------------------------------------------------------- 一键：建模 → 等就绪 → 导出
  async function oneClick() {
    const old = goBtn.innerHTML;
    goBtn.disabled = true;
    goBtn.textContent = '正在生成…';
    summary.classList.add('busy');
    try {
      // D06：记录触发前的 build 代次，必须等到「本次 build」完成，
      // 否则会立刻看到上一次的成功模型并把它导出（旧参数）。
      const A0 = window.MD && MD.app;
      const seq0 = A0 ? (A0.buildSeq || 0) : 0;
      fire($('D'));                        // 触发 app.js 的 schedule → build
      const t0 = Date.now();
      let m = null;
      while (Date.now() - t0 < 9000) {
        const A = window.MD && MD.app;
        m = A && A.model;
        if (m && m.ok && m.parts && m.parts.length && !A.building && (A.buildSeq || 0) > seq0) break;
        await sleep(120);
      }
      if (!m || !m.ok || !m.parts || !m.parts.length) {
        throw new Error('模型没生成好，请切到高级模式看看提示');
      }
      updateSummary();
      const ex = $('btnExport');
      if (!ex || ex.disabled) throw new Error('导出按钮不可用，请检查参数');
      ex.click();
      // D23(oneClick)：导出是 async，必须等状态栏确认，不能再无条件报成功
      const t1 = Date.now();
      let exportOk = false;
      while (Date.now() - t1 < 15000) {
        const s = ($('status') && $('status').textContent) || '';
        if (s.indexOf('导出失败') >= 0) throw new Error(s);
        if (s.indexOf('已导出') >= 0) { exportOk = true; break; }
        await sleep(120);
      }
      if (!exportOk) throw new Error('导出超时，请检查模型');
      const st = wizard.querySelector('.v2-state span');
      if (st) st.textContent = '已导出 3MF · ' + m.parts.length + ' 个部件，可直接拖进 Bambu Studio';
    } catch (e) {
      const st = wizard.querySelector('.v2-state span');
      if (st) st.textContent = e.message || String(e);
      summary.classList.add('err');
    } finally {
      summary.classList.remove('busy');
      goBtn.disabled = false;
      goBtn.innerHTML = old;
    }
  }

  // ---------------------------------------------------------------- 摘要
  function updateSummary() {
    if (!summary) return;
    const st = window.MD && MD.app;
    const names = {
      none: '纯色扇形', file: '上传图案', lib: '图案库',
      texture: '内置纹理', bead: '拼豆网格', text: '文字',
    };
    const src = st ? (names[st.src] || st.src) : '—';
    const D = $('D') ? $('D').value : '—';
    const m = st && st.model;
    const n = m && m.parts ? m.parts.length : 0;
    const bad = m && m.stats ? (m.stats.meshBad || 0) : 0;
    const span = summary.querySelector('span');
    if (span) span.textContent = src + ' · ' + D + 'mm · ' + n + ' 个可上色部件' + (bad ? ' · ' + bad + ' 异常' : '');
    summary.classList.toggle('err', bad > 0);
  }

  // ---------------------------------------------------------------- 卡片分组 & 次要参数
  function tagCards() {
    const cards = document.querySelectorAll('#scrollArea > .card');
    cards.forEach((c) => {
      const h = c.querySelector('h2');
      const t = h ? h.textContent : '';
      c.dataset.v2Group = /圆片/.test(t) ? 'disc' : /图案|纹理/.test(t) ? 'pattern' : 'fit';
    });
  }
  const EXTRA_IDS = [
    'startAngle', 'gap', 'hole', 'pScaleY', 'pdx', 'pdy', 'prot',
    'cx', 'cy', 'minArea', 'maxParts', 'preEx', 'engraveD', 'reliefH',
    'kColors', 'res', 'merge', 'cutGap', 'flip',
  ];
  function tagExtras() {
    EXTRA_IDS.forEach((id) => {
      const el = $(id);
      if (!el) return;
      (el.closest('label') || el.closest('.fld') || el).classList.add('v2-extra');
    });
    const scroll = $('scrollArea');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'v2-extra-toggle';
    btn.textContent = '精简次要参数';
    btn.addEventListener('click', () => {
      const on = html.classList.toggle('ui-pro-extra');
      btn.textContent = on ? '精简次要参数' : '显示全部参数';
      try { localStorage.setItem('md-ui-extra', on ? '1' : '0'); } catch (e) { /* ignore */ }
    });
    scroll.appendChild(btn);
    extraToggle = btn;
    let saved = '1';
    try { saved = localStorage.getItem('md-ui-extra') || '1'; } catch (e) { /* ignore */ }
    if (saved === '1') html.classList.add('ui-pro-extra');
    else { html.classList.remove('ui-pro-extra'); btn.textContent = '显示全部参数'; }
  }

  // ---------------------------------------------------------------- 模式
  function setMode(m) {
    if (m !== 'pro') m = 'simple';
    html.classList.toggle('ui-simple', m === 'simple');
    html.classList.toggle('ui-pro', m === 'pro');
    modes.forEach((b) => b.classList.toggle('on', b.getAttribute('data-m') === m));
    saveMode(m);
    updateSummary();
    // 3D 尺寸不变，但需要让 Three.js 重算一次 canvas
    window.dispatchEvent(new Event('resize'));
  }

  // ---------------------------------------------------------------- 启动
  let booted = false;
  function boot() {
    if (booted) return;   // D48：避免重复注入顶栏/向导/定时器
    booted = true;
    html.classList.add('ui-v2');
    buildTopbar();
    buildWizard();
    tagCards();
    tagExtras();

    // 状态栏变了 = 一次 build 结束
    const status = $('status');
    if (status && window.MutationObserver) {
      new MutationObserver(updateSummary).observe(status, { childList: true, characterData: true, subtree: true });
    }
    window.setInterval(updateSummary, 1200);

    // D29：向导是独立 DOM，初值不能硬编码，必须从主程序当前状态读回
    (function syncWizardFromApp() {
      const dEl = $('D'), nEl = $('N');
      if (dEl) wizard.querySelectorAll('[data-d]').forEach((x) =>
        x.classList.toggle('on', x.getAttribute('data-d') === dEl.value));
      if (nEl) wizard.querySelectorAll('[data-n]').forEach((x) =>
        x.classList.toggle('on', x.getAttribute('data-n') === nEl.value));
      const L = (window.MD && MD.app && MD.app.layers && MD.app.layers.count) || 5;
      wizard.querySelectorAll('[data-l]').forEach((x) =>
        x.classList.toggle('on', x.getAttribute('data-l') === String(L)));
    })();
    setMode(readMode());
    window.addEventListener('resize', updateSummary);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
