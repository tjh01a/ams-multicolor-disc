/*!
 * motion.js — 界面动效（原生 JS/CSS，无依赖）
 *
 * 数字滚动移植自 affectui 项目的 motion/number-ticker（MIT License）
 * https://github.com/flohoeller/affectui —— 原实现为 React，此处为等价的 Vanilla 版本。
 * 依赖的 CSS（.ui-nt / .ui-shm / .gb-grid）见 style.css。
 */
(function (root, factory) {
  'use strict';
  root.MD = root.MD || {};
  root.MD.Motion = factory(root);
})(typeof window !== 'undefined' ? window : globalThis, function (root) {
  'use strict';

  const mod10 = (n) => ((n % 10) + 10) % 10;
  const ease = (t) => 1 - Math.pow(1 - t, 4);
  const states = new WeakMap();

  /** "$1,234" → 从右往左拆：数字列 key 稳定，符号原样保留 */
  function split(text) {
    const chars = Array.from(text);
    const parts = [];
    let d = 0, s = 0;
    for (let i = chars.length - 1; i >= 0; i--) {
      const c = chars[i];
      if (c >= '0' && c <= '9') parts.unshift({ key: 'd' + d++, digit: c.charCodeAt(0) - 48 });
      else parts.unshift({ key: 's' + s++, ch: c });
    }
    return parts;
  }

  /** 位置 → transform；栈里是 0–9 加一个 0，所以 9→0 也能无缝滚动 */
  const place = (el, pos) => {
    el.style.transform = `translateY(${(-mod10(pos) / 11) * 100}%)`;
  };

  /**
   * 让 el 以里程表方式滚动到 value（仅支持非负整数）
   */
  function ticker(el, value, duration) {
    if (!el) return;
    if (!isFinite(value) || value < 0) value = 0;
    duration = duration || 700;

    const st = states.get(el) || { rolls: new Map(), prev: null, up: true, raf: 0, gen: 0 };
    states.set(el, st);
    if (st.raf) cancelAnimationFrame(st.raf);   // D21：取消上一条 rAF 链
    const gen = ++st.gen;

    const text = String(Math.round(value));
    const parts = split(text);
    if (st.prev !== null && value !== st.prev) st.up = value > st.prev;
    st.prev = value;

    // 重建列（列很少，重建成本可忽略；滚动进度按 key 保留，保证连续）
    el.classList.add('ui-nt');
    el.innerHTML = '<span class="ui-nt__track">' + parts.map((p) =>
      'digit' in p
        ? `<span class="ui-nt__col" data-k="${p.key}"><span class="ui-nt__stack" data-k="${p.key}">` +
          [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0].map((n) => `<span class="ui-nt__cell">${n}</span>`).join('') +
          '</span></span>'
        : `<span class="ui-nt__static">${p.ch === ' ' ? '&nbsp;' : p.ch}</span>`
    ).join('') + '</span>';

    const cols = {};
    el.querySelectorAll('.ui-nt__stack').forEach((c) => { cols[c.dataset.k] = c; });

    const keys = new Set();
    for (const p of parts) {
      if (!('digit' in p)) continue;
      keys.add(p.key);
      const r = st.rolls.get(p.key) || { pos: 0, from: 0, to: 0 };
      const delta = st.up ? mod10(p.digit - mod10(r.pos)) : -mod10(mod10(r.pos) - p.digit);
      r.from = r.pos;
      r.to = r.pos + delta;
      st.rolls.set(p.key, r);
    }
    for (const k of Array.from(st.rolls.keys())) if (!keys.has(k)) st.rolls.delete(k);

    const apply = () => {
      for (const [k, r] of st.rolls) {
        const c = cols[k];
        if (c) place(c, r.pos);
      }
    };

    if (root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      st.rolls.forEach((r) => { r.pos = r.to; });
      apply();
      return;
    }

    const t0 = performance.now();
    const tick = (now) => {
      if (gen !== st.gen) return;          // D21：旧代次直接退出
      const t = Math.min(1, (now - t0) / duration);
      const e = ease(t);
      st.rolls.forEach((r) => { r.pos = r.from + (r.to - r.from) * e; });
      apply();
      if (t < 1) st.raf = requestAnimationFrame(tick);
      else st.raf = 0;
    };
    st.raf = requestAnimationFrame(tick);
  }

  return { ticker, stop(el) { const st = states.get(el); if (st && st.raf) { cancelAnimationFrame(st.raf); st.raf = 0; } } };
});
