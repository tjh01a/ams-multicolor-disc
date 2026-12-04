/*!
 * ui-extra.js — 界面增强（不碰 app.js 的任何逻辑）
 *   1. 深色 / 浅色切换，记住选择
 *   2. 参数卡标题点击折叠
 *   3. 顶部快捷入口的 tooltip
 * 加载顺序：必须在 app.js 之后，只做表现层。
 */
(function () {
  'use strict';

  const THEME_KEY = 'md-theme';
  const COLLAPSE_KEY = 'md-collapsed';

  function byId(id) { return document.getElementById(id); }

  // ---------------------------------------------------------------- 主题
  function applyTheme(t) {
    document.documentElement.setAttribute('data-theme', t === 'dark' ? 'dark' : 'light');
    const b = byId('btnTheme');
    if (b) {
      b.textContent = t === 'dark' ? '☀' : '◐';
      b.title = t === 'dark' ? '切换到浅色' : '切换到深色';
    }
  }

  function initTheme() {
    let saved = null;
    try { saved = localStorage.getItem(THEME_KEY); } catch (e) { saved = null; }
    if (!saved) {
      saved = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    }
    applyTheme(saved);
    const b = byId('btnTheme');
    if (b) {
      b.addEventListener('click', () => {
        const cur = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
        const next = cur === 'dark' ? 'light' : 'dark';
        applyTheme(next);
        try { localStorage.setItem(THEME_KEY, next); } catch (e) { /* 隐私模式忽略 */ }
      });
    }
  }

  // ---------------------------------------------------------------- 折叠
  function initCollapse() {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(COLLAPSE_KEY) || '{}'); } catch (e) { saved = {}; }

    const cards = Array.from(document.querySelectorAll('#panel .card'));
    cards.forEach((card, i) => {
      const h2 = card.querySelector('h2');
      if (!h2) return;
      const key = 'c' + i;
      card.dataset.ckey = key;
      if (saved[key]) card.classList.add('collapsed');
      h2.addEventListener('click', () => {
        card.classList.toggle('collapsed');
        saved[key] = card.classList.contains('collapsed');
        try { localStorage.setItem(COLLAPSE_KEY, JSON.stringify(saved)); } catch (e) { /* ignore */ }
      });
    });
  }

  // ---------------------------------------------------------------- 兄弟工具入口
  // 「魔法阵图鉴(index.html)」「唱片封面 DIY(cover.html)」在 ../../魔法阵绘画/magic-circles/。
  // 但相对路径只在「真实位置」成立：<根>/花样唱片/multicolor-disc/花样唱片.html。
  // 如果通过 Windows 符号链接/快捷方式打开（例如 C:/Users/<用户>/AMSRecords 指向真实目录），
  // URL 层数变浅，../../ 会解析到不存在的路径（ERR_FILE_NOT_FOUND）——这里按当前 URL 判断，
  // 真实位置用相对路径，其余情况回退到迁移后的绝对位置。
  const MAGIC_SIBLING = '../../魔法阵绘画/magic-circles/';
  const MAGIC_FALLBACK = 'file:///D:/3D打印相关/拓竹唱片样式工具/魔法阵绘画/magic-circles/';

  function magicUrl(page) {
    let pathname = '';
    try {
      pathname = decodeURIComponent(location.pathname).replace(/\\/g, '/');
    } catch (e) {
      pathname = '';
    }
    if (pathname.indexOf('/花样唱片/multicolor-disc/') >= 0) {
      try {
        return new URL(MAGIC_SIBLING + page, location.href).href;
      } catch (e) { /* 落到下面的绝对路径 */ }
    }
    return MAGIC_FALLBACK + page;
  }

  /** 把顶部图标链接改成「当前打开方式下一定能用」的地址 */
  function initSiblingLinks() {
    const links = document.querySelectorAll('[data-magic-page]');
    Array.prototype.forEach.call(links, (a) => {
      const page = a.getAttribute('data-magic-page');
      if (!page) return;
      const url = magicUrl(page);
      a.href = url;
      a.title = (a.title ? a.title + '\n' : '') + url;
    });
  }

  // ---------------------------------------------------------------- 启动
  function boot() {
    initTheme();
    initCollapse();
    initSiblingLinks();
    // 顶部入口的说明文字
    const tips = {
      lnkGallery: '打开魔法阵图鉴（240 式，可导出线稿 SVG）',
      lnkCover: '打开唱片封面 DIY（可导出白底 / 透明底线稿）',
      btnTheme: '切换深色 / 浅色',
    };
    Object.keys(tips).forEach((id) => {
      const el = byId(id);
      if (el && !el.title) el.title = tips[id];
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
