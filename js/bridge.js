/*!
 * bridge.js — 三模块数据总线（A 主程序 / B1 图鉴 / B2 工坊 / C 封面 DIY 共用）
 *
 * 目标：不是「快捷方式跳转」，而是**带着成品数据**落到 A 的「我的素材」里继续编辑。
 *
 * 通道（按可靠性排序，全部有回退）：
 *   1. URL hash  #amsdoc=<base64>   —— 发送端 window.open(A#...)，接收端启动即读，file:// 100% 可靠
 *   2. localStorage[amsdoc.inbox]  —— A 已打开时 storage 事件即时更新
 *   3. postMessage                 —— 同名窗口已打开时直接推送，不新开标签
 *   4. .amsdoc 工程文件            —— 手动下载 / 拖入，完全不依赖浏览器存储
 *
 * 加载方式：
 *   A : <script src="js/bridge.js">
 *   B/C: 页面底部的内联 loader（先试相对路径，失败回退绝对 file:/// 路径）
 */
(function (root) {
  'use strict';

  const KEY = 'amsdoc.inbox';
  const ALIVE_KEY = 'amsdoc.alive';   // 主程序心跳：用来判断 A 是否已经开着
  const ALIVE_TTL = 15000;           // 15 秒内有心跳就算还开着
  const MAX = 24;
  const A_REL = '../../花样唱片/multicolor-disc/花样唱片.html'; // 从 magic-circles/ 算
  const A_ABS = 'file:///D:/3D打印相关/拓竹唱片样式工具/花样唱片/multicolor-disc/花样唱片.html';
  const WIN = 'ams-disc-main';

  function aUrl() {
    let p = '';
    try { p = decodeURIComponent(location.pathname).replace(/\\/g, '/'); } catch (e) { /* ignore */ }
    if (p.indexOf('/魔法阵绘画/magic-circles/') >= 0) {
      try { return new URL(A_REL, location.href).href; } catch (e) { /* 落到绝对路径 */ }
    }
    return A_ABS;
  }

  // 支持中文的 base64
  function encode(payload) {
    return btoa(unescape(encodeURIComponent(JSON.stringify(payload))));
  }
  function decode(b64) {
    return JSON.parse(decodeURIComponent(escape(atob(b64))));
  }

  function readInbox() {
    try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch (e) { return []; }
  }
  function writeInbox(p) {
    try {
      const arr = readInbox().filter((x) => x && x.id !== p.id);
      arr.unshift(p);
      localStorage.setItem(KEY, JSON.stringify(arr.slice(0, MAX)));
    } catch (e) { /* 隐私模式忽略，URL hash 仍可用 */ }
  }

  /** 把一份素材写进 inbox，并返回标准化后的 payload */
  function normalize(payload) {
    const p = Object.assign({
      v: 1, kind: 'svg', name: '未命名素材',
      createdAt: new Date().toISOString(),
    }, payload || {});
    p.id = p.id || ('ams' + Date.now() + Math.floor(Math.random() * 1000));
    p.svg = sanitize(p.svg || '');
    // D25：消费端优先用 rawSvg，它同样必须清洗，否则整条 sanitize 被绕过
    if (p.rawSvg) p.rawSvg = sanitize(p.rawSvg);
    return p;
  }

  function sanitize(s) {
    return String(s || '')
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/\son\w+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
      .replace(/javascript:/gi, '');
  }

  /** 主程序是否还开着（file:// 下 localStorage 共享，已实测） */
  function isMainAlive() {
    try {
      const t = parseInt(localStorage.getItem(ALIVE_KEY) || '0', 10);
      return isFinite(t) && t > 0 && (Date.now() - t) < ALIVE_TTL;
    } catch (e) { return false; }
  }

  /**
   * 发送一份素材到 A。
   *  · A 已打开 → **完全不调用 window.open**：只写共享 inbox，
   *    A 通过 storage 事件即时收到并弹提示，用户自己切过去即可。
   *    （浏览器不允许 JS 自动激活任意已打开标签；实测 window.open('', name) 会新建 about:blank）
   *  · A 未打开 → 带 #amsdoc 数据打开主程序；被拦截时退化为本页跳转。
   * opts.noWindow=true 时只写 inbox（测试用）。
   */
  function send(payload, opts) {
    opts = opts || {};
    const p = normalize(payload);
    writeInbox(p);
    const alive = isMainAlive();
    p.deliveredToOpenWindow = !!alive;
    const url = aUrl() + '#amsdoc=' + encode(p);
    if (!opts.noWindow && !alive) {
      let w = null;
      try { w = window.open(url, WIN); } catch (e) { /* 弹窗被拦截 */ }
      if (!w) {
        try { location.href = url; } catch (e) { /* 最后兜底：数据已写进 inbox */ }
      }
    }
    return p;
  }

  /** 下载 .amsdoc 工程文件（离线通道） */
  function toFile(payload) {
    const p = normalize(payload);
    const blob = new Blob([JSON.stringify(p, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    const url = URL.createObjectURL(blob);
    a.href = url;
    a.download = (p.name || '素材').replace(/[\\/:*?"<>|]/g, '_') + '.amsdoc';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);   // D26：不再泄漏 Blob URL
    return p;
  }

  function fromHash() {
    const m = (location.hash || '').match(/[#&]amsdoc=([^&]+)/);
    if (!m) return null;
    try { return normalize(decode(m[1])); } catch (e) { return null; }
  }
  function consumeHash() {
    const p = fromHash();
    if (!p) return null;
    writeInbox(p);
    try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* ignore */ }
    return p;
  }

  // ---------------------------------------------------------------- A 侧接收端
  function isMainPage() {
    return !!document.getElementById('paneLib') && !!(root.MD && root.MD.applyBridgeSVG);
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function initReceiver() {
    if (root.__UI_LEGACY) return;   // D29：legacy 下不注入「我的素材」面板
    if (!isMainPage()) return;
    const pane = document.getElementById('paneLib');
    const box = document.createElement('div');
    box.className = 'v2-inbox';
    box.innerHTML =
      '<div class="subhead">我的素材 · 从图鉴 / 工坊 / 封面 DIY 发送</div>' +
      '<div class="lib-grid" data-inbox-grid></div>' +
      '<div class="hint" data-inbox-hint>还没有素材。去魔法阵工坊或封面 DIY 点「发送到 AMS 圆片」，' +
      '成品会直接出现在这里；也可以把 .amsdoc 文件拖到「上传图案」区。</div>';
    pane.insertBefore(box, pane.firstChild);
    const grid = box.querySelector('[data-inbox-grid]');
    const hint = box.querySelector('[data-inbox-hint]');

    function render() {
      const items = readInbox();
      if (!items.length) {
        grid.innerHTML = '';
        hint.style.display = '';
        return;
      }
      hint.style.display = 'none';
      grid.innerHTML = items.map((p, i) =>
        '<button type="button" class="libCell" data-i="' + i + '" title="' + esc(p.name) +
        ' · ' + esc(p.from || '') + '">' +
        (p.svg || '') + '<span>' + esc(p.name) + '</span></button>').join('');
    }
    grid.addEventListener('click', (e) => {
      const b = e.target.closest('.libCell');
      if (!b) return;
      const item = readInbox()[parseInt(b.getAttribute('data-i'), 10)];
      if (!item) return;
      // 小白模式下 paneLib 是收起的，先切到高级模式让素材面板可见
      const pro = document.querySelector('.v2-modes button[data-m="pro"]');
      if (pro && document.documentElement.classList.contains('ui-simple')) pro.click();
      root.MD.applyBridgeSVG(item);
    });

    // 收到新素材时给一个显眼提示：用户从别的标签切回来能立刻看到
    let lastSeenId = (readInbox()[0] || {}).id || '';
    const origTitle = document.title;
    let notifyTimer = 0;
    function notify(msg) {
      const t = document.getElementById('toast');
      if (t) { t.textContent = msg; t.className = 'toast show'; }
      document.title = '● 收到新素材 · ' + origTitle;
      clearTimeout(notifyTimer);
      notifyTimer = setTimeout(() => {
        if (t) t.className = 'toast';
        document.title = origTitle;
      }, 5000);
    }

    const fresh = consumeHash();
    render();
    if (fresh) {
      lastSeenId = fresh.id || lastSeenId;
      const s = document.getElementById('status');
      if (s) s.textContent = '收到来自「' + (fresh.from || '外部') + '」的素材：' + fresh.name + ' · 点「我的素材」即可套用';
      notify('收到「' + fresh.name + '」· 来自' + (fresh.from || '外部'));
    }

    // 心跳：让其它模块知道主程序已经开着，从而「只发数据、不新开标签」
    function beat() {
      try { localStorage.setItem(ALIVE_KEY, String(Date.now())); } catch (e) { /* ignore */ }
    }
    beat();
    window.setInterval(beat, 4000);
    window.addEventListener('pagehide', () => {
      try { localStorage.removeItem(ALIVE_KEY); } catch (e) { /* ignore */ }
    });

    window.addEventListener('storage', (e) => {
      if (e.key !== KEY) return;
      render();
      const top = readInbox()[0];
      if (top && top.id && top.id !== lastSeenId) {
        lastSeenId = top.id;
        notify('收到「' + top.name + '」· 来自' + (top.from || '外部') + '，点「我的素材」即可套用');
      }
    });
    window.addEventListener('message', (e) => {
      const d = e.data;
      if (d && d.type === 'amsdoc' && d.payload) { writeInbox(normalize(d.payload)); render(); }
    });
    window.addEventListener('amsdoc-received', render);

    // .amsdoc 文件拖入「上传图案」区
    const drop = document.getElementById('drop');
    if (drop) {
      drop.addEventListener('drop', (e) => {
        e.preventDefault();   // D46：非 .amsdoc 文件也不能让浏览器导航离开
        const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
        if (!f || !/\.amsdoc$/i.test(f.name)) return;
        e.preventDefault();
        f.text().then((t) => {
          try { writeInbox(normalize(JSON.parse(t))); render(); }
          catch (err) { /* 忽略坏文件 */ }
        });
      });
    }
  }

  root.Bridge = {
    KEY, ALIVE_KEY, isMainAlive, send, toFile, inbox: readInbox, writeInbox, normalize,
    encode, decode, aUrl, fromHash, consumeHash,
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initReceiver);
  } else {
    initReceiver();
  }
})(typeof window !== 'undefined' ? window : globalThis);
