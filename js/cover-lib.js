/*!
 * cover-lib.js — 唱片封面版式库（12 种）→ 可直接切割的圆形线稿 SVG
 * 把「黑胶封套 / CD jewel case / 日版动画 DVD / 腰封 / 磁带 / MD」等版式
 * 翻译成适合圆片的圆形构图：所有图形都落在 r=98 的圆内，纯 stroke，无文字元素。
 * 与 pattern-lib.js / magic-lib.js 同一套调用约定：list() / toSVG(key, opts)。
 */
(function (root) {
  'use strict';

  const f = (v) => (typeof v !== 'number' ? v : (Math.round(v * 100) / 100).toString());
  const rad = (a) => (a * Math.PI) / 180;
  const P = (r, a, cx = 0, cy = 0) => f(cx + r * Math.cos(rad(a))) + ',' + f(cy + r * Math.sin(rad(a)));
  const XY = (r, a) => { const t = rad(a); return [r * Math.cos(t), r * Math.sin(t)]; };
  const circleD = (r, cx = 0, cy = 0) =>
    `M ${f(cx - r)},${f(cy)} a ${f(r)},${f(r)} 0 1,0 ${f(2 * r)},0 a ${f(r)},${f(r)} 0 1,0 ${f(-2 * r)},0`;
  const polyD = (p) => 'M ' + p.map((q) => f(q[0]) + ',' + f(q[1])).join(' L ') + ' Z';
  const starD = (r1, r2, n, rot = -90) =>
    polyD(Array.from({ length: 2 * n }, (_, i) => XY(i % 2 ? r2 : r1, rot + (180 * i) / n)));
  const regD = (r, n, rot = -90) => polyD(Array.from({ length: n }, (_, i) => XY(r, rot + (360 * i) / n)));
  const rectD = (x, y, w, h) => `M ${f(x)},${f(y)} h ${f(w)} v ${f(h)} h ${f(-w)} Z`;
  const rrectD = (x, y, w, h, r) =>
    `M ${f(x + r)},${f(y)} h ${f(w - 2 * r)} a ${f(r)},${f(r)} 0 0,1 ${f(r)},${f(r)} ` +
    `v ${f(h - 2 * r)} a ${f(r)},${f(r)} 0 0,1 ${f(-r)},${f(r)} ` +
    `h ${f(-(w - 2 * r))} a ${f(r)},${f(r)} 0 0,1 ${f(-r)},${f(-r)} ` +
    `v ${f(-(h - 2 * r))} a ${f(r)},${f(r)} 0 0,1 ${f(r)},${f(-r)} Z`;
  const arcD = (r, a0, a1) => {
    const large = Math.abs(a1 - a0) > 180 ? 1 : 0;
    return `M ${P(r, a0)} A ${f(r)},${f(r)} 0 ${large} 1 ${P(r, a1)}`;
  };
  const gcd = (a, b) => (b ? gcd(b, a % b) : a);
  const weaveD = (r, n, k, rot = 0) => {
    const g = gcd(n, k), len = n / g, out = [];
    for (let s = 0; s < g; s++) {
      let i = s; const q = [];
      for (let j = 0; j <= len; j++) { q.push(XY(r, rot + (360 * i) / n)); i = (i + k) % n; }
      out.push('M ' + q.map((z) => f(z[0]) + ',' + f(z[1])).join(' L '));
    }
    return out.join(' ');
  };
  const roseD = (R, k, amp = 0.4, base = 0.6, steps = 300) => {
    const p = [];
    for (let j = 0; j <= steps; j++) {
      const t = (2 * Math.PI * j) / steps;
      p.push(XY(R * (base + amp * Math.cos(k * t)), (t * 180) / Math.PI));
    }
    return 'M ' + p.map((z) => f(z[0]) + ',' + f(z[1])).join(' L ') + ' Z';
  };
  const ticks = (r0, r1, n, rot = 0, cx = 0, cy = 0) =>
    Array.from({ length: n }, (_, i) => `M ${P(r0, rot + (360 * i) / n, cx, cy)} L ${P(r1, rot + (360 * i) / n, cx, cy)}`).join(' ');
  const dots = (x0, y0, cols, rows, step, rr = 1.1) => {
    const out = [];
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++)
      out.push(circleD(rr, x0 + i * step, y0 + j * step));
    return out.join(' ');
  };
  /** 网点渐变：行方向半径从 r0 递减到 r1，模拟印刷网点 */
  const halftone = (x0, y0, cols, rows, step, r0, r1) => {
    const out = [];
    for (let j = 0; j < rows; j++) {
      const t = rows > 1 ? j / (rows - 1) : 0;
      const rr = r0 + (r1 - r0) * t;
      if (rr <= 0.05) continue;
      for (let i = 0; i < cols; i++) out.push(circleD(rr, x0 + i * step, y0 + j * step));
    }
    return out.join(' ');
  };
  /** 一段「模拟文字」的横线组：count 行，从 x 到 x+w，行距 gap */
  const lines = (x, y, w, count, gap, shrink = 0.55) => {
    const out = [];
    for (let i = 0; i < count; i++) {
      const ww = w * (i === count - 1 && count > 1 ? shrink : 1);
      out.push(`M ${f(x)},${f(y + i * gap)} L ${f(x + ww)},${f(y + i * gap)}`);
    }
    return out.join(' ');
  };
  const H = (...d) => d.join(' ');

  /* ---------------- 12 种版式 ---------------- */

  const COVERS = {
    // 1. 黑胶经典封套：双外环 + 沟槽 + 中心标签 + 曲目刻度
    vinyl: {
      label: '黑胶经典',
      desc: '双外环 · 四道沟槽 · 中心标签 · 曲目刻度',
      d: () => H(
        circleD(97), circleD(93),
        circleD(88), circleD(84), circleD(80), circleD(76),
        ticks(74, 70, 48),
        circleD(46), circleD(42),
        lines(-26, -18, 52, 3, 7),
        circleD(24),
        ticks(18, 14, 12),
        circleD(3.4),
        ticks(92, 97, 12)
      ),
    },

    // 2. 对开跨页：中缝 + 左右对称弧 + 小圆
    gatefold: {
      label: '对开跨页',
      desc: '中缝分割 · 双侧对称弧 · 中心小圆',
      d: () => H(
        circleD(97), circleD(90),
        'M 0,-97 L 0,97',
        arcD(78, -150, -30), arcD(78, 30, 150),
        arcD(60, 210, 330), arcD(60, 150, 30),
        circleD(30), circleD(22),
        ticks(30, 22, 8, 22.5),
        ticks(97, 88, 4, -45),
        circleD(4)
      ),
    },

    // 3. 图画碟：玫瑰线主视觉 + 沟槽 + 中心孔
    picture: {
      label: '图画碟',
      desc: '玫瑰线主视觉 · 沟槽环 · 中心孔',
      d: () => H(
        circleD(97), circleD(91),
        roseD(62, 7, 0.36, 0.62),
        circleD(68), circleD(64),
        circleD(30), circleD(26),
        starD(22, 9, 6),
        circleD(3.4),
        ticks(91, 97, 24)
      ),
    },

    // 4. 7 寸单曲：大标签 + 短沟槽
    single7: {
      label: '7 寸单曲',
      desc: '大中心标签 · 三道短沟槽 · 大孔',
      d: () => H(
        circleD(97), circleD(94),
        circleD(92), circleD(88), circleD(84),
        circleD(62), circleD(58),
        'M -58,-24 L 58,-24 M -58,0 L 58,0 M -58,24 L 58,24',
        ticks(58, 54, 4, -45),
        circleD(9), circleD(5),
        ticks(94, 97, 36)
      ),
    },

    // 5. CD jewel case：方盒 + 书脊 + 圆盘（方盒内切于 r98 圆，避免四角被裁）
    jewel: {
      label: 'CD 光盘盒',
      desc: '方形盒体 · 左侧书脊 · 圆盘轮廓',
      d: () => H(
        rrectD(-68, -68, 136, 136, 3),
        'M -46,-68 L -46,68',
        lines(-41, -56, 30, 5, 8),
        circleD(40, 8, 0), circleD(36, 8, 0),
        circleD(17, 8, 0), circleD(13, 8, 0),
        circleD(3, 8, 0),
        ticks(36, 30, 12, 0, 8),
        rectD(-68, -14, 6, 28),
        'M 52,-60 L 62,-60 M 52,-53 L 62,-53'
      ),
    },

    // 6. 日版动画 DVD：竖版主视觉框 + 卷数带 + 网点
    anime: {
      label: '日版动画 DVD',
      desc: '竖版主视觉框 · 卷数带 · 网点底纹',
      d: () => H(
        circleD(97), circleD(93),
        rrectD(-58, -70, 116, 132, 2),
        'M -58,-46 L 58,-46',
        'M -58,40 L 58,40',
        halftone(-44, -36, 9, 8, 10.5, 1.6, 0.4),
        'M -50,-56 L -10,-56 M -50,-52 L -26,-52',
        'M -50,50 L -10,50 M 6,50 L 30,50 M 38,50 L 50,50',
        'M -58,64 L 58,64',
        ticks(93, 97, 20),
        rectD(64, -86, 18, 26),
        'M 67,-79 L 79,-79 M 67,-72 L 79,-72'
      ),
    },

    // 7. 蓝光限定：双层框 + 网点带 + 角标（框内切于圆）
    bd: {
      label: '蓝光限定版',
      desc: '双层边框 · 网点带 · 右上角标',
      d: () => H(
        circleD(97), circleD(94),
        rrectD(-66, -66, 132, 132, 3),
        rrectD(-59, -59, 118, 118, 2),
        dots(-52, 26, 11, 4, 9, 1),
        circleD(38), circleD(34), circleD(11), circleD(7),
        'M -52,-52 L -16,-52 M -52,-47 L -30,-47',
        rectD(34, -54, 22, 17),
        'M 38,-48 L 52,-48 M 38,-42 L 47,-42',
        ticks(94, 97, 32)
      ),
    },

    // 8. 日本腰封：侧边弧形腰封带（跟随圆边，不越界）+ 竖排模拟文字
    obi: {
      label: '日本腰封',
      desc: '弧形腰封带 · 竖排模拟文字 · 主圆',
      d: () => H(
        circleD(97), circleD(93),
        arcD(90, -42, 42), arcD(56, -42, 42),
        `M ${P(90, -42)} L ${P(56, -42)}`,
        `M ${P(90, 42)} L ${P(56, 42)}`,
        Array.from({ length: 9 }, (_, i) => `M ${P(66, -34 + i * 8.5)} L ${P(80, -34 + i * 8.5)}`).join(' '),
        circleD(48), circleD(44),
        starD(30, 12, 5),
        circleD(5),
        arcD(93, 110, 250),
        ticks(93, 97, 14, 200)
      ),
    },

    // 9. 磁带：圆角盒体 + 双卷盘 + 窗口（盒体对角线控制在 r98 内）
    cassette: {
      label: '磁带',
      desc: '圆角盒体 · 双卷盘 · 磁带窗口',
      d: () => H(
        rrectD(-80, -54, 160, 108, 6),
        rrectD(-69, -43, 138, 86, 4),
        circleD(22, -38, 0), circleD(16, -38, 0), circleD(5.5, -38, 0),
        circleD(22, 38, 0), circleD(16, 38, 0), circleD(5.5, 38, 0),
        'M -38,0 L 38,0 M -38,6 L 38,6',
        rectD(-48, 22, 96, 16),
        Array.from({ length: 9 }, (_, i) => `M ${f(-60 + i * 15)},44 L ${f(-60 + i * 15)},50`).join(' '),
        'M -69,-34 L -63,-34 M 63,-34 L 69,-34',
        'M -18,-43 L -18,-36 M 18,-43 L 18,-36'
      ),
    },

    // 10. MD 迷你碟：圆角方 + 小盘（方盒内切于圆）
    minidisc: {
      label: 'MD 迷你碟',
      desc: '圆角方盒 · 小盘 · 底部信息条',
      d: () => H(
        rrectD(-68, -68, 136, 136, 9),
        circleD(46), circleD(42), circleD(13), circleD(9),
        circleD(3),
        ticks(42, 36, 12),
        'M -56,54 L 56,54',
        lines(-52, 60, 44, 2, 5.5, 0.5),
        rectD(46, -58, 16, 11),
        ticks(-68, -62, 4, 0)
      ),
    },

    // 11. 极简现代：大留白 + 细线圆 + 单条标题 + 少量点缀
    minimal: {
      label: '极简现代',
      desc: '大留白 · 细线圆 · 单条标题',
      d: () => H(
        circleD(96), circleD(91),
        circleD(62), circleD(58),
        'M -30,26 L 30,26',
        'M -18,36 L 18,36',
        rectD(-3, -74, 6, 6),
        ticks(91, 96, 8, -67.5),
        circleD(4)
      ),
    },

    // 12. 曲目环：环形分段 + 曲目刻度
    tracklist: {
      label: '曲目环',
      desc: '环形分段 · 曲目刻度 · 中心圆',
      d: () => H(
        circleD(97), circleD(92),
        arcD(84, -88, -2), arcD(84, 2, 88), arcD(84, 92, 178), arcD(84, 182, 268),
        ticks(84, 74, 36),
        ticks(84, 78, 12, 15),
        circleD(62), circleD(58),
        lines(-30, -18, 60, 4, 9),
        circleD(26), circleD(22),
        circleD(3.4)
      ),
    },
  };

  const ORDER = ['vinyl', 'gatefold', 'picture', 'single7', 'jewel', 'anime',
    'bd', 'obi', 'cassette', 'minidisc', 'minimal', 'tracklist'];

  function list() {
    return ORDER.map((k) => ({ key: k, label: COVERS[k].label, desc: COVERS[k].desc }));
  }

  /**
   * 生成可直接切割的单色线稿 SVG（viewBox 200×200，图案居中，纯 stroke）。
   * opts: { lineWidth: 线宽(SVG 单位), rot: 旋转角度, scale: 图案占画布比例(0-1) }
   */
  function toSVG(key, opts) {
    opts = opts || {};
    const c = COVERS[key] || COVERS.vinyl;
    const lw = isFinite(opts.lineWidth) && opts.lineWidth > 0 ? opts.lineWidth : 1.2;
    const rot = isFinite(opts.rot) ? opts.rot : 0;
    const sc = isFinite(opts.scale) && opts.scale > 0 ? opts.scale : 0.94;
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" width="200" height="200">' +
      `<g transform="translate(100,100) rotate(${f(rot)}) scale(${f(sc)})" ` +
      'fill="none" stroke="#111111" stroke-width="' + f(lw) + '" stroke-linecap="round" stroke-linejoin="round">' +
      `<path d="${c.d()}"/></g></svg>`;
  }

  root.MD = root.MD || {};
  root.MD.CoverLib = { list, toSVG, COVERS, ORDER };
  if (typeof module === 'object' && module.exports) module.exports = root.MD.CoverLib;
})(typeof window !== 'undefined' ? window : globalThis);
