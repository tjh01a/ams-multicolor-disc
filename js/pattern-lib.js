/*!
 * pattern-lib.js — 封面图案库（30 种矢量图案）→ 可直接切割的单色线稿 SVG
 * 与「魔法阵绘画 / cover.html」的图案库同源；输出 fill="none" + stroke，走线条切割链路。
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
  const starD = (r1, r2, n, rot = -90) => polyD(Array.from({ length: 2 * n }, (_, i) => XY(i % 2 ? r2 : r1, rot + (180 * i) / n)));
  const regD = (r, n, rot = -90) => polyD(Array.from({ length: n }, (_, i) => XY(r, rot + (360 * i) / n)));
  const rectD = (x, y, w, h) => `M ${f(x)},${f(y)} h ${f(w)} v ${f(h)} h ${f(-w)} Z`;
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
  const roseD = (R, k, amp = 0.4, base = 0.6, steps = 360) => {
    const p = [];
    for (let j = 0; j <= steps; j++) {
      const t = (2 * Math.PI * j) / steps;
      p.push(XY(R * (base + amp * Math.cos(k * t)), (t * 180) / Math.PI));
    }
    return 'M ' + p.map((z) => f(z[0]) + ',' + f(z[1])).join(' L ') + ' Z';
  };
  const H = (...d) => d.join(' ');

  const PATTERNS = {
    magic: { label: '魔法阵', d: () => H(circleD(98), circleD(90), circleD(70), regD(84, 12), starD(84, 38, 8), weaveD(62, 8, 3, 22.5), circleD(22),
      Array.from({ length: 36 }, (_, i) => `M ${P(76, i * 10)} L ${P(88, i * 10)}`).join(' ')) },
    starburst: { label: '星芒', d: () => H(starD(98, 30, 12), starD(70, 24, 8), circleD(16),
      Array.from({ length: 24 }, (_, i) => `M ${P(30, i * 15)} L ${P(100, i * 15)}`).join(' ')) },
    moon: { label: '月相', d: () => H(circleD(96), 'M 30,-80 A 80,80 0 1,0 30,80 A 62,62 0 1,1 30,-80 Z', starD(20, 8, 4),
      Array.from({ length: 8 }, (_, i) => { const [x, y] = XY(78, i * 45); return circleD(7, x, y); }).join(' ')) },
    rose: { label: '蔷薇', d: () => H(roseD(96, 5, 0.36, 0.62), roseD(78, 8, 0.22, 0.72), regD(96, 10),
      Array.from({ length: 8 }, (_, i) => `M 0,0 Q ${P(60, i * 45 - 20)} ${P(90, i * 45)} Q ${P(60, i * 45 + 20)} 0,0 Z`).join(' ')) },
    butterfly: { label: '蝶翼', d: () => H('M 0,-14 C -22,-96 -100,-92 -84,-32 C -72,4 -26,8 0,-4 C -18,22 -62,58 -36,72 C -14,84 -4,40 0,18 C 4,40 14,84 36,72 C 62,58 18,22 0,-4 C 26,8 72,4 84,-32 C 100,-92 22,-96 0,-14 Z',
      'M 0,-30 L 0,38 M -6,-34 Q -22,-58 -32,-54 M 6,-34 Q 22,-58 32,-54', circleD(6, 0, -30)) },
    gear: { label: '齿轮', d: () => {
      const p = [], t = 18, st = 360 / t;
      for (let i = 0; i < t; i++) {
        const a = i * st;
        [[0, 80], [0.16, 80], [0.27, 98], [0.61, 98], [0.72, 80]].forEach(([fr, r]) => p.push(XY(r, a + fr * st)));
      }
      return H(polyD(p), circleD(64), circleD(26), Array.from({ length: 12 }, (_, i) => `M ${P(30, i * 30)} L ${P(62, i * 30)}`).join(' '));
    } },
    eye: { label: '瞳', d: () => H('M -98,0 Q 0,-72 98,0 Q 0,72 -98,0 Z', circleD(34), circleD(14),
      Array.from({ length: 15 }, (_, i) => `M ${P(100, 180 + i * 12)} L ${P(118, 180 + i * 12)}`).join(' ')) },
    vinyl: { label: '唱片', d: () => H(circleD(98), circleD(90), ...Array.from({ length: 7 }, (_, i) => circleD(80 - i * 10)), circleD(20), circleD(5)) },
    cassette: { label: '磁带', d: () => H(rectD(-96, -62, 192, 124), rectD(-70, -30, 140, 60), circleD(22, -40, 0), circleD(22, 40, 0),
      rectD(-30, 38, 60, 16), 'M -96,42 L 96,42 M -60,30 L 60,30') },
    note: { label: '音符', d: () => H('M 20,68 L 20,-52 L 82,-66 L 82,42', 'M 20,-52 Q 52,-40 82,-66',
      'M -12,68 A 24,16 0 1,0 20,68 A 24,16 0 1,0 -12,68 Z M 50,42 A 24,16 0 1,0 82,42 A 24,16 0 1,0 50,42 Z',
      'M -80,-24 Q 0,-50 80,-24 M -80,-8 Q 0,-34 80,-8') },
    wave: { label: '声波', d: () => H(Array.from({ length: 9 }, (_, i) => {
      const y = -80 + i * 20, amp = 8 + (i % 3) * 10;
      return 'M -96,' + y + ' ' + Array.from({ length: 33 }, (_, j) => 'L ' + f(-96 + j * 6) + ',' + f(y + amp * Math.sin(j * 0.8 + i))).join(' ');
    }).join(' '), circleD(98)) },
    sakura: { label: '樱花', d: () => H(Array.from({ length: 5 }, (_, i) => {
      const a = i * 72;
      return `M 0,0 Q ${P(56, a - 30)} ${P(92, a)} Q ${P(56, a + 30)} 0,0 Z`;
    }).join(' '), circleD(16), Array.from({ length: 5 }, (_, i) => `M 0,0 L ${P(70, i * 72)}`).join(' ')) },
    catears: { label: '猫耳', d: () => H('M -92,-18 L -74,-92 L -22,-52 L 22,-52 L 74,-92 L 92,-18 Q 0,96 -92,-18 Z',
      'M -66,-50 L -62,-78 L -38,-58 M 66,-50 L 62,-78 L 38,-58', circleD(8, -30, 6), circleD(8, 30, 6)) },
    wings: { label: '羽翼', d: () => H('M 0,60 C -14,10 -52,-42 -96,-62 C -88,-10 -54,40 0,60 Z M 0,60 C 14,10 52,-42 96,-62 C 88,-10 54,40 0,60 Z',
      'M 0,60 L 0,-72 M -20,20 L -66,-30 M 20,20 L 66,-30') },
    crown: { label: '王冠', d: () => H('M -92,44 L -98,-48 L -44,0 L 0,-78 L 44,0 L 98,-48 L 92,44 Z', 'M -92,62 L 92,62', starD(14, 6, 4, -90), circleD(96)) },
    heart: { label: '心', d: () => H('M 0,76 C -42,34 -92,-4 -92,-40 A 46,46 0 0,1 0,-40 A 46,46 0 0,1 92,-40 C 92,-4 42,34 0,76 Z',
      starD(96, 52, 8), circleD(18)) },
    bolt: { label: '闪电', d: () => H(polyD([[20, -98], [-58, 10], [-6, 10], [-30, 98], [62, -18], [8, -18]]), circleD(98)) },
    sun: { label: '太阳', d: () => H(circleD(44), Array.from({ length: 16 }, (_, i) => {
      const a = i * 22.5;
      return `M ${P(58, a - 3)} L ${P(96, a)} L ${P(58, a + 3)} Z`;
    }).join(' '), circleD(96)) },
    spiral: { label: '螺旋', d: () => {
      const p = [];
      for (let j = 0; j <= 300; j++) { const t = (j / 300) * Math.PI * 8, r = 4 + t * 3.7; p.push(XY(r, (t * 180) / Math.PI)); }
      return 'M ' + p.map((q) => f(q[0]) + ',' + f(q[1])).join(' L ');
    } },
    polyhedron: { label: '多面体', d: () => H(regD(96, 6), regD(96, 6, 30), regD(56, 6), starD(96, 44, 6), weaveD(96, 6, 2)) },
    city: { label: '天际线', d: () => H('M -96,80 L -96,10 L -64,10 L -64,-34 L -34,-34 L -34,32 L -4,32 L -4,-70 L 22,-70 L 22,4 L 52,4 L 52,-30 L 78,-30 L 78,44 L 96,44 L 96,80 Z',
      'M -96,80 L 96,80', circleD(96)) },
    speed: { label: '速度线', d: () => H(Array.from({ length: 26 }, (_, i) => {
      const a = (i * 360) / 26;
      return `M ${P(34, a)} L ${P(98, a + (i % 3) * 6)}`;
    }).join(' '), circleD(28), circleD(96)) },
    halo: { label: '光环', d: () => H(circleD(96), circleD(84), circleD(60), starD(88, 70, 16),
      Array.from({ length: 8 }, (_, i) => `M ${P(60, i * 45)} L ${P(84, i * 45)}`).join(' ')) },
    key: { label: '钥匙', d: () => H(circleD(38, 0, -52), circleD(22, 0, -52), 'M 0,-14 L 0,92 M 0,58 L 34,58 M 0,76 L 26,76', starD(18, 7, 4)) },
    ribbon: { label: '丝带', d: () => H('M 0,-14 C -30,-80 -96,-70 -70,-26 C -54,2 -20,2 0,-2 C -20,8 -56,42 -30,54 C -8,64 -2,26 0,8 C 2,26 8,64 30,54 C 56,42 20,8 0,-2 C 20,2 54,2 70,-26 C 96,-70 30,-80 0,-14 Z',
      'M 0,-88 Q -30,-98 -44,-78') },
    gem: { label: '宝石', d: () => H(polyD([[0, -96], [66, -28], [42, 76], [-42, 76], [-66, -28]]),
      'M -66,-28 L 66,-28 M 0,-96 L -28,-28 L -42,76 M 0,-96 L 28,-28 L 42,76 M -28,-28 L 0,-4 L 28,-28 M 0,-4 L 0,76', circleD(96)) },
    clock: { label: '时钟', d: () => H(circleD(96), circleD(82), 'M 0,0 L 0,-54 M 0,0 L 38,24',
      Array.from({ length: 12 }, (_, i) => `M ${P(64, i * 30 - 90)} L ${P(78, i * 30 - 90)}`).join(' ')) },
    bird: { label: '飞鸟', d: () => H('M -96,-10 Q -50,-70 0,4 Q 50,-70 96,-10 Q 50,-34 0,34 Q -50,-34 -96,-10 Z', circleD(96)) },
    flower: { label: '曼陀罗', d: () => H(roseD(96, 8, 0.3, 0.68), roseD(80, 12, 0.2, 0.7), regD(96, 16), circleD(24), starD(24, 10, 8)) },
    grid: { label: '网格', d: () => H(Array.from({ length: 11 }, (_, i) => `M -100,${-100 + i * 20} L 100,${-100 + i * 20}`).join(' '),
      Array.from({ length: 11 }, (_, i) => `M ${-100 + i * 20},-100 L ${-100 + i * 20},100`).join(' '), circleD(96)) },
    target: { label: '靶心', d: () => H(...[96, 72, 48, 24].map((r) => circleD(r)), 'M 0,-100 L 0,100 M -100,0 L 100,0', starD(96, 80, 8)) },
    obi: { label: '腰封', d: () => H(rectD(-96, -96, 192, 192), rectD(-60, -96, 120, 192),
      Array.from({ length: 12 }, (_, i) => `M -60,${-84 + i * 16} L 60,${-84 + i * 16}`).join(' ')) },
  };

  const KEYS = Object.keys(PATTERNS);

  /** 供 UI 用的图案清单 */
  function list() {
    return KEYS.map((k) => ({ key: k, label: PATTERNS[k].label }));
  }

  /**
   * 生成可直接切割的单色线稿 SVG（viewBox 200×200，图案居中，纯 stroke）。
   * opts: { lineWidth: 线宽(SVG 单位), rot: 旋转角度, scale: 图案占画布比例(0-1) }
   */
  function toSVG(key, opts) {
    opts = opts || {};
    const p = PATTERNS[key] || PATTERNS.magic;
    const lw = isFinite(opts.lineWidth) && opts.lineWidth > 0 ? opts.lineWidth : 1.2;
    const rot = isFinite(opts.rot) ? opts.rot : 0;
    const sc = isFinite(opts.scale) && opts.scale > 0 ? opts.scale : 0.9;
    const d = p.d();
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" width="200" height="200">' +
      `<g transform="translate(100,100) rotate(${f(rot)}) scale(${f(sc)})" ` +
      'fill="none" stroke="#111111" stroke-width="' + f(lw) + '" stroke-linecap="round" stroke-linejoin="round">' +
      `<path d="${d}"/></g></svg>`;
  }

  root.MD = root.MD || {};
  root.MD.PatternLib = { list, toSVG, PATTERNS };
  if (typeof module === 'object' && module.exports) module.exports = root.MD.PatternLib;
})(typeof window !== 'undefined' ? window : globalThis);
