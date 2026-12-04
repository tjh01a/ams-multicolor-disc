/*!
 * magic-lib.js — 魔法阵 12 原型生成器（移植自「魔法阵绘画 / generate.py」）
 * 输出 fill="none" + stroke 的单色线稿 SVG，局部坐标 ±100，直接走线条切割链路。
 * 每个原型 20 个变体（确定性随机），可调密度 / 旋转 / 线宽。
 */
(function (root) {
  'use strict';

  const f = (v) => (typeof v !== 'number' ? v : (Math.round(v * 100) / 100).toString());
  const rad = (a) => (a * Math.PI) / 180;
  const P = (r, a) => f(r * Math.cos(rad(a))) + ',' + f(r * Math.sin(rad(a)));
  const XY = (r, a) => { const t = rad(a); return [r * Math.cos(t), r * Math.sin(t)]; };
  const circleD = (r, cx = 0, cy = 0) =>
    `M ${f(cx - r)},${f(cy)} a ${f(r)},${f(r)} 0 1,0 ${f(2 * r)},0 a ${f(r)},${f(r)} 0 1,0 ${f(-2 * r)},0`;
  const polyD = (p) => 'M ' + p.map((q) => f(q[0]) + ',' + f(q[1])).join(' L ') + ' Z';
  const starD = (r1, r2, n, rot = -90) => polyD(Array.from({ length: 2 * n }, (_, i) => XY(i % 2 ? r2 : r1, rot + (180 * i) / n)));
  const regD = (r, n, rot = -90) => polyD(Array.from({ length: n }, (_, i) => XY(r, rot + (360 * i) / n)));
  const arcD = (r, a0, a1) =>
    `M ${P(r, a0)} A ${f(r)},${f(r)} 0 ${Math.abs(a1 - a0) > 180 ? 1 : 0} 1 ${P(r, a1)}`;
  const H = (...d) => d.join(' ');

  /* ---------- 确定性随机 ---------- */
  function rng(seed) {
    let a = (seed * 2654435761) >>> 0;
    return () => {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const rr = (g, a, b) => a + (b - a) * g();
  const ri = (g, a, b) => Math.floor(rr(g, a, b + 1));
  const pick = (g, arr) => arr[Math.floor(g() * arr.length)];

  /* ---------- 图层 ---------- */
  function petalRing(r0, r1, n, rot = 0, spread = 0.92) {
    const out = [], da = (180 / n) * spread;
    for (let i = 0; i < n; i++) {
      const a = rot + (360 * i) / n;
      out.push(`M ${P(r0, a)} Q ${P((r0 + r1) / 2, a - da)} ${P(r1, a)} Q ${P((r0 + r1) / 2, a + da)} ${P(r0, a)} Z`);
    }
    return out.join(' ');
  }
  function gearD(ro, ri_, teeth, rot = 0) {
    const p = [], st = 360 / teeth;
    for (let i = 0; i < teeth; i++) {
      const a = rot + i * st;
      [[0, ri_], [0.16, ri_], [0.27, ro], [0.61, ro], [0.72, ri_]].forEach(([fr, r]) => p.push(XY(r, a + fr * st)));
    }
    return polyD(p);
  }
  function scallop(r, n, rot = 0, bulge = 8) {
    const st = 360 / n, out = ['M ' + P(r, rot)];
    for (let i = 0; i < n; i++) {
      const a0 = rot + i * st;
      out.push('Q ' + P(r + bulge, a0 + st / 2) + ' ' + P(r, a0 + st));
    }
    out.push('Z');
    return out.join(' ');
  }
  function thorn(r, n, rot = 0, len = 12) {
    const out = [];
    for (let i = 0; i < n; i++) {
      const a = rot + (360 * i) / n;
      out.push(`M ${P(r, a - 2.6)} L ${P(r + len, a)} L ${P(r, a + 2.6)} Z`);
    }
    return out.join(' ');
  }
  function tick(r, n, rot = 0, short = 5, long = 11, every = 4) {
    const out = [];
    for (let i = 0; i < n; i++) {
      const a = rot + (360 * i) / n, L = i % every === 0 ? long : short;
      out.push(`M ${P(r - L / 2, a)} L ${P(r + L / 2, a)}`);
    }
    return out.join(' ');
  }
  function arcRing(r, n, span = 18, rot = 0) {
    const st = 360 / n, out = [];
    for (let i = 0; i < n; i++) out.push(arcD(r, rot + i * st, rot + i * st + span));
    return out.join(' ');
  }
  function waveRing(r, k, amp = 5, phase = 0) {
    const p = [];
    for (let j = 0; j <= 120; j++) {
      const t = (2 * Math.PI * j) / 120;
      p.push(XY(r + amp * Math.sin(k * t + phase), (t * 180) / Math.PI));
    }
    return 'M ' + p.map((q) => f(q[0]) + ',' + f(q[1])).join(' L ') + ' Z';
  }
  function beadRing(r, n, rot = 0) {
    const out = [];
    for (let i = 0; i < n; i++) { const [x, y] = XY(r, rot + (360 * i) / n); out.push(`M ${f(x)},${f(y)} l 0.01,0`); }
    return out.join(' ');
  }
  function moons(r, n, rot = 0) {
    const out = [];
    for (let i = 0; i < n; i++) {
      const [x, y] = XY(r, rot + (360 * i) / n);
      out.push(`M ${f(x)},${f(y - 6)} A 6,6 0 1,0 ${f(x)},${f(y + 6)} A 3.2,6 0 0,1 ${f(x)},${f(y - 6)} Z`);
    }
    return out.join(' ');
  }

  /* ---------- 魔女文字 ---------- */
  function glyph(g) {
    const L = [];
    const x0 = pick(g, [-2, -1, 0, 1]), x1 = pick(g, [-2, 0, 1, 2]), ym = rr(g, -2, 2);
    L.push([[x0, -5], [rr(g, -1.2, 1.2), ym], [x1, 5]]);
    for (let i = 0; i < ri(g, 0, 1); i++) {
      const yy = rr(g, -4, 3.5);
      L.push([[-2.6, yy], [rr(g, 0, 2.4), yy - rr(g, -1.4, 1.4)]]);
    }
    if (g() < 0.6) L.push([[rr(g, -3, -1), rr(g, -4.5, -1.5)], [rr(g, 0, 1.2), rr(g, -1, 1)], [rr(g, 1.2, 3), rr(g, 1.5, 4.5)]]);
    return L;
  }
  function runeRing(g, r, n, rot = 0, size = 1) {
    const out = [];
    for (let i = 0; i < n; i++) {
      const a = rot + (360 * i) / n + rr(g, -1.2, 1.2);
      const [cx, cy] = XY(r, a);
      const ca = Math.cos(rad(a + 90)), sa = Math.sin(rad(a + 90));
      glyph(g).forEach((line) => {
        out.push('M ' + line.map(([x, y]) => {
          const X = x * size, Y = y * size;
          return f(cx + X * ca - Y * sa) + ',' + f(cy + X * sa + Y * ca);
        }).join(' L '));
      });
    }
    return out.join(' ');
  }

  /* ---------- 12 原型 ---------- */
  const PROTOS = {
    rune: { label: '魔女符文', draw(g, d) {
      const n = Math.round(30 * d);
      return H(circleD(96), circleD(92), runeRing(g, 84, Math.max(18, n), rr(g, 0, 20), 1.1),
        circleD(70), circleD(64), arcRing(58, Math.max(8, Math.round(12 * d)), rr(g, 10, 20)),
        petalRing(40, 54, Math.max(8, Math.round(12 * d)), rr(g, 0, 20)), circleD(36),
        starD(32, 14, pick(g, [6, 8, 12])), tick(30, Math.max(20, Math.round(36 * d)), 0, 3, 7, 4));
    } },
    gear: { label: '齿轮发条', draw(g, d) {
      return H(gearD(96, 88, Math.max(14, Math.round(24 * d)), rr(g, 0, 10)), circleD(82), circleD(76),
        tick(74, Math.max(30, Math.round(54 * d)), 0, 3, 8, 5), circleD(66),
        gearD(60, 50, Math.max(10, Math.round(16 * d)), 6), gearD(44, 36, Math.max(8, Math.round(12 * d)), 12),
        circleD(30), starD(26, 10, pick(g, [6, 8])), circleD(12), circleD(4));
    } },
    star: { label: '星芒几何', draw(g, d) {
      const n = pick(g, [7, 8, 9, 11, 12]), k = pick(g, [2, 3]);
      return H(circleD(96), circleD(92), beadRing(88, Math.round(36 * d)),
        weave(n, 84, k, rr(g, 0, 12)), regD(84, n, rr(g, 0, 10)),
        starD(76, 36, pick(g, [8, 12, 16])), starD(64, 50, pick(g, [6, 8])),
        weave(6, 52, 2, rr(g, 0, 15)), circleD(20));
    } },
    mandala: { label: '花卉曼陀罗', draw(g, d) {
      const n = Math.max(8, Math.round(14 * d));
      return H(circleD(96), petalRing(78, 94, n, 0, 0.95), petalRing(78, 90, n, 180 / n, 1),
        circleD(74), circleD(70), petalRing(44, 68, Math.max(6, Math.round(10 * d)), rr(g, 0, 15)),
        circleD(42), petalRing(20, 40, Math.max(6, Math.round(9 * d)), 12), circleD(18), beadRing(92, 48));
    } },
    lunar: { label: '月相星图', draw(g, d) {
      const pts = Array.from({ length: 9 }, () => XY(rr(g, 40, 66), rr(g, 0, 360)));
      return H(circleD(96), circleD(92), moons(82, 8, 0), circleD(74),
        arcRing(70, 20, 8), 'M ' + pts.map((q) => f(q[0]) + ',' + f(q[1])).join(' L '),
        pts.map((q) => `M ${f(q[0])},${f(q[1])} l 0.01,0`).join(' '),
        circleD(44), weave(6, 40, 2, 20), circleD(16));
    } },
    lace: { label: '蕾丝丝带', draw(g, d) {
      const n = Math.max(12, Math.round(20 * d));
      return H(circleD(96), scallop(90, n, 0, rr(g, 4, 7)), scallop(82, n, 8, -4),
        circleD(76), circleD(72), petalRing(60, 70, Math.max(8, Math.round(12 * d)), 0, 1.2),
        runeRing(g, 66, Math.max(20, Math.round(30 * d)), 0, 0.7),
        waveRing(58, pick(g, [8, 12]), 3), circleD(50), weave(6, 44, 2, 22), petalRing(26, 40, 10, 15), circleD(22));
    } },
    thorn: { label: '荆棘哥特', draw(g, d) {
      return H(circleD(96), thorn(88, Math.max(12, Math.round(20 * d)), 0, 7), thorn(78, Math.max(10, Math.round(18 * d)), 8, 5),
        circleD(72), weave(6, 68, 2, 10), circleD(56), circleD(52),
        petalRing(36, 50, Math.max(6, Math.round(10 * d)), 15), circleD(34), starD(30, 14, pick(g, [5, 6, 8])));
    } },
    clock: { label: '时之刻度', draw(g, d) {
      return H(circleD(96), circleD(92), tick(86, Math.max(36, Math.round(60 * d)), 0, 4, 10, 5),
        tick(78, 12, 0, 1, 14, 1), circleD(72), circleD(68),
        gearD(64, 56, Math.max(12, Math.round(20 * d)), 5), circleD(50),
        circleD(40), circleD(36), 'M 0,0 L 0,-34 M 0,0 L 20,14', circleD(5));
    } },
    eye: { label: '瞳之结界', draw(g, d) {
      return H(circleD(96), circleD(92),
        Array.from({ length: Math.round(48 * d) }, (_, i) => {
          const a = i * (360 / Math.round(48 * d)), L = i % 6 === 0 ? 9 : 4;
          return `M ${P(88, a)} L ${P(88 + L, a)}`;
        }).join(' '),
        circleD(84), circleD(80), runeRing(g, 74, Math.max(20, Math.round(32 * d)), 0, 0.8),
        regD(66, 12, 7), weave(6, 60, 2, 0), weave(5, 52, 2, 18),
        circleD(44), circleD(40), petalRing(24, 38, 10), circleD(22), circleD(10));
    } },
    wave: { label: '苍蓝涟漪', draw(g, d) {
      const rings = [];
      for (let i = 0; i < Math.max(4, Math.round(5 * d)); i++) {
        rings.push(waveRing(90 - i * 13, pick(g, [6, 8, 10]), rr(g, 2, 5), i * 0.7));
      }
      const bubbles = Array.from({ length: Math.round(18 * d) }, () => {
        const [x, y] = XY(rr(g, 30, 88), rr(g, 0, 360));
        return `M ${f(x)},${f(y)} l 0.01,0`;
      });
      return H(circleD(96), circleD(92), rings.join(' '), arcRing(80, 16, 12),
        circleD(46), circleD(42), bubbles.join(' '), circleD(18));
    } },
    gem: { label: '灵魂宝石', draw(g, d) {
      const grid = [];
      for (let i = 0; i < Math.round(16 * d); i++) {
        const a = (360 * i) / Math.round(16 * d);
        grid.push(`M ${P(40, a)} L ${P(88, a + 45)}`);
        grid.push(`M ${P(40, a)} L ${P(88, a - 45)}`);
      }
      return H(circleD(96), regD(92, 8, 22.5), regD(92, 8, 67.5), circleD(86),
        grid.join(' '), regD(74, 8, 22.5), regD(62, 8, 0), starD(56, 26, 8),
        circleD(38), circleD(34), petalRing(20, 32, 8, 22.5), beadRing(88, 32));
    } },
    witch: { label: '魔女结界', draw(g, d) {
      const scraps = [];
      for (let i = 0; i < Math.round(8 * d); i++) {
        const [x, y] = XY(rr(g, 40, 80), rr(g, 0, 360));
        const w = rr(g, 3, 8), h = rr(g, 5, 13), an = rr(g, 0, 180);
        const ca = Math.cos(rad(an)), sa = Math.sin(rad(an));
        const q = [[-w, -h], [w, -h], [w, h], [-w, h]].map(([px, py]) =>
          f(x + px * ca - py * sa) + ',' + f(y + px * sa + py * ca));
        scraps.push('M ' + q.join(' L ') + ' Z');
      }
      return H(circleD(96), arcRing(90, Math.max(8, Math.round(13 * d)), rr(g, 10, 22), rr(g, 0, 30)),
        arcRing(82, 18, 6, 12), runeRing(g, 72, Math.max(22, Math.round(34 * d)), rr(g, 0, 15), 1),
        scraps.join(' '), circleD(52), weave(6, 48, 2, rr(g, 0, 25)),
        starD(32, 14, pick(g, [5, 6, 8])), tick(36, 28, 0, 2, 6, 3));
    } },
  };

  function weave(count, r, k, rot) {
    const n = Math.max(5, Math.round(count));
    let out = [];
    const g2 = gcd(n, k), len = n / g2;
    for (let s = 0; s < g2; s++) {
      let i = s; const q = [];
      for (let j = 0; j <= len; j++) { q.push(XY(r, rot + (360 * i) / n)); i = (i + k) % n; }
      out.push('M ' + q.map((z) => f(z[0]) + ',' + f(z[1])).join(' L '));
    }
    return out.join(' ');
  }
  const gcd = (a, b) => (b ? gcd(b, a % b) : a);

  const KEYS = Object.keys(PROTOS);

  function list() {
    return KEYS.map((k) => ({ key: k, label: PROTOS[k].label }));
  }

  /**
   * 生成单色线稿 SVG。
   * opts: { variant: 1-20, density: 0.6-1.6, rot: 0-360, lineWidth: SVG 单位 }
   */
  function toSVG(key, opts) {
    opts = opts || {};
    const p = PROTOS[key] || PROTOS.rune;
    const variant = Math.max(1, Math.min(20, Math.round(opts.variant || 1)));
    const dens = Math.max(0.6, Math.min(1.6, opts.density || 1));
    const rot = isFinite(opts.rot) ? opts.rot : 0;
    const lw = isFinite(opts.lineWidth) && opts.lineWidth > 0 ? opts.lineWidth : 1.2;
    const g = rng(variant * 7919 + key.charCodeAt(0) * 131);
    const d = p.draw(g, dens);
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" width="200" height="200">' +
      `<g transform="translate(100,100) rotate(${f(rot)})" fill="none" stroke="#111111" ` +
      `stroke-width="${f(lw)}" stroke-linecap="round" stroke-linejoin="round">` +
      `<path d="${d}"/></g></svg>`;
  }

  root.MD = root.MD || {};
  root.MD.MagicLib = { list, toSVG, PROTOS };
  if (typeof module === 'object' && module.exports) module.exports = root.MD.MagicLib;
})(typeof window !== 'undefined' ? window : globalThis);
