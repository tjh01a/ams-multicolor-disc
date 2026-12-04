/*!
 * textures.js — 内置参数化纹理库（生成 2D 区域，交由 engine 裁剪到圆片）
 * 每个纹理返回 regions: [{ group, solids }]，group 为「按颜色合并」时的归并键。
 */
(function (root, factory) {
  'use strict';
  const api = factory(root);
  root.MD = root.MD || {};
  root.MD.Textures = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis, function (root) {
  'use strict';

  const E = root.MD && root.MD.Engine ? root.MD.Engine
    : (typeof require === 'function' ? require('./engine.js') : null);

  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const MAX_REGIONS = 400;

  function circle(cx, cy, r) { return { outer: E.circleRing(r, cx, cy), holes: [] }; }
  function rect(x0, y0, x1, y1) { return E.rectSolid(x0, y0, x1, y1); }

  // ------------------------------------------------------------------ 棋盘格
  function chess(p, R) {
    const n = clamp(Math.round(p.n || 4), 2, 20);
    const size = (2 * R) / n;
    const regions = [];
    // 多铺一圈，保证圆边被完全覆盖；完全在圆外的格子跳过
    for (let i = -1; i <= n; i++) {
      for (let j = -1; j <= n; j++) {
        const x0 = -R + i * size, y0 = -R + j * size;
        const nx = Math.max(0, Math.abs(x0 + size / 2) - size / 2);
        const ny = Math.max(0, Math.abs(y0 + size / 2) - size / 2);
        if (Math.hypot(nx, ny) > R * 1.03) continue;
        regions.push({ group: (((i + j) % 2) + 2) % 2, solids: [rect(x0, y0, x0 + size, y0 + size)] });
      }
    }
    return regions;
  }

  // ------------------------------------------------------------------ 同心圆环
  function rings(p, R) {
    const k = clamp(Math.round(p.k || 3), 2, 12);
    const regions = [];
    for (let i = 0; i < k; i++) {
      const r0 = (R * i) / k;
      const r1 = i === k - 1 ? R * 1.02 : (R * (i + 1)) / k;
      if (i === 0) regions.push({ group: 0, solids: [{ outer: E.circleRing(r1), holes: [] }] });
      else regions.push({ group: i, solids: [{ outer: E.circleRing(r1), holes: [E.circleRing(r0)] }] });
    }
    return regions;
  }

  // ------------------------------------------------------------------ 放射条纹
  function stripes(p, R) {
    const m = clamp(Math.round(p.m || 8), 2, 48);
    const regions = [];
    R = R * 1.02;
    const step = 360 / m;
    for (let i = 0; i < m; i++) {
      const s = E.sectorSolid(R, 0, i * step, (i + 1) * step, 0);
      if (s) regions.push({ group: i % 2, solids: [s] });
    }
    return regions;
  }

  // ------------------------------------------------------------------ 蜂窝
  function honeycomb(p, R) {
    const size = clamp(p.cell || 8, 2, 40); // 六边形外接圆半径（尖顶朝上）
    const dx = Math.sqrt(3) * size;        // 水平格距
    const dy = 1.5 * size;                 // 行距
    const regions = [];
    const cols = Math.ceil((2 * R) / dx) + 3;
    const rows = Math.ceil((2 * R) / dy) + 3;
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const cx = -R - dx + i * dx + (j % 2 ? dx / 2 : 0);
        const cy = -R - dy + j * dy;
        if (Math.hypot(cx, cy) - size * 1.05 > R) continue;
        const pts = [];
        for (let t = 0; t < 6; t++) {
          const a = (Math.PI / 180) * (60 * t - 90);
          pts.push([cx + Math.cos(a) * size, cy + Math.sin(a) * size]);
        }
        regions.push({ group: (i + j) % 2, solids: [{ outer: pts, holes: [] }] });
        if (regions.length >= MAX_REGIONS) return regions;
      }
    }
    return regions;
  }

  // ------------------------------------------------------------------ 波浪
  function waves(p, R) {
    const k = clamp(Math.round(p.bands || 4), 1, 12);
    const amp = clamp(p.amp == null ? 3 : p.amp, 0, 20);
    const len = clamp(p.len || 20, 5, 120);
    const regions = [];
    // 上下各外扩 1.5 倍振幅，保证圆片边缘被完全覆盖
    const y0All = -R - amp * 1.5;
    const y1All = R + amp * 1.5;
    const step = (y1All - y0All) / k;
    const N = 180;
    const wave = (x, base) => base + amp * Math.sin((2 * Math.PI * x) / len);
    for (let i = 0; i < k; i++) {
      const y0 = y0All + i * step;
      const y1 = y0 + step;
      const top = [];
      const bot = [];
      for (let t = 0; t <= N; t++) {
        const x = -R + (2 * R * t) / N;
        top.push([x, wave(x, y1)]);
        bot.push([x, wave(x, y0)]);
      }
      const poly = top.concat(bot.reverse());
      regions.push({ group: i % 2, solids: [{ outer: poly, holes: [] }] });
    }
    return regions;
  }

  // ------------------------------------------------------------------ 网格
  function grid(p, R) {
    const spacing = clamp(p.spacing || 6, 2, 40);
    const lw = clamp(p.width || 1.2, 0.4, 8);
    const solids = [];
    for (let x = -R; x <= R + 1e-6; x += spacing) {
      solids.push(rect(x - lw / 2, -R, x + lw / 2, R));
    }
    for (let y = -R; y <= R + 1e-6; y += spacing) {
      solids.push(rect(-R, y - lw / 2, R, y + lw / 2));
    }
    const merged = E.union(solids);
    return [{ group: 0, solids: merged }];
  }

  // ------------------------------------------------------------------ 点阵
  function dots(p, R) {
    const spacing = clamp(p.spacing || 5, 2, 30);
    const d = clamp(p.diameter || 2.5, 0.6, 12);
    const regions = [];
    for (let y = -R; y <= R + 1e-6; y += spacing) {
      for (let x = -R; x <= R + 1e-6; x += spacing) {
        if (Math.hypot(x, y) + d / 2 > R) continue;
        regions.push({ group: 0, solids: [circle(x, y, d / 2)] });
        if (regions.length >= MAX_REGIONS) return regions;
      }
    }
    return regions;
  }

  // ------------------------------------------------------------------ 魔法阵
  function starPoly(tipR, valleyR, points, phaseDeg) {
    const pts = [];
    for (let i = 0; i < points * 2; i++) {
      const r = i % 2 === 0 ? tipR : valleyR;
      const a = ((phaseDeg + (180 / points) * i) * Math.PI) / 180;
      pts.push([Math.cos(a) * r, Math.sin(a) * r]);
    }
    return pts;
  }

  /** 星形描边带：外轮廓按线宽向内收一圈 */
  function starBand(tipR, valleyR, w, points, phaseDeg) {
    const s = Math.max(0.45, 1 - w / tipR);
    return {
      outer: starPoly(tipR, valleyR, points, phaseDeg),
      holes: [starPoly(tipR * s, valleyR * s, points, phaseDeg)],
    };
  }

  function annulusRegion(r0, r1, group, label) {
    if (r1 - r0 < 0.04) return null;
    const solid = r0 <= 0.05
      ? { outer: E.circleRing(r1), holes: [] }
      : { outer: E.circleRing(r1), holes: [E.circleRing(r0)] };
    return { group, label, solids: [solid] };
  }

  function tickSolid(r0, r1, angleDeg, w, group, label) {
    const a = (angleDeg * Math.PI) / 180;
    const dx = Math.cos(a), dy = Math.sin(a);
    const h = w / 2;
    return {
      group, label,
      solids: [{
        outer: [
          [dx * r0 - dy * h, dy * r0 + dx * h],
          [dx * r1 - dy * h, dy * r1 + dx * h],
          [dx * r1 + dy * h, dy * r1 - dx * h],
          [dx * r0 + dy * h, dy * r0 - dx * h],
        ],
        holes: [],
      }],
    };
  }

  function dotRegion(cx, cy, r, group, label) {
    return { group, label, solids: [circle(cx, cy, r)] };
  }

  const RING = 0, STAR = 1, MARK = 2; // 三类元素 → 三个可独立配色的部件

  /**
   * 魔法阵骨架：所有元素按半径分层布置，互不重叠。
   * spec: { star:{tip,valley,points,phase} | null, marks:'ticks'|'dots', marksN, spokes, inner:[r0,r1] }
   */
  function magicCircle(p, R, spec) {
    const w = clamp(p.width == null ? Math.max(0.8, R * 0.05) : p.width, 0.3, 10);
    const regions = [];
    const push = (r) => { if (r) regions.push(r); };

    push(annulusRegion(R * 0.90, R, RING, 'Texture_Ring'));           // 外环

    if (spec.marks === 'ticks') {
      for (let i = 0; i < spec.marksN; i++) {
        push(tickSolid(R * 0.83, R * 0.88, (360 / spec.marksN) * i + 7.5, w * 0.8, MARK, 'Texture_Marks'));
      }
    } else if (spec.marks === 'dots') {
      for (let i = 0; i < spec.marksN; i++) {
        const a = ((360 / spec.marksN) * i + 15) * Math.PI / 180;
        push(dotRegion(Math.cos(a) * R * 0.855, Math.sin(a) * R * 0.855, Math.min(w * 0.6, R * 0.035), MARK, 'Texture_Marks'));
      }
    }

    if (spec.star) {
      regions.push({
        group: STAR, label: 'Texture_Star',
        solids: [starBand(R * spec.star.tip, R * spec.star.valley, w, spec.star.points, spec.star.phase || 90)],
      });
    }

    if (spec.spokes) {
      for (let i = 0; i < spec.spokes; i++) {
        push(tickSolid(R * 0.12, R * 0.40, (360 / spec.spokes) * i, w, MARK, 'Texture_Marks'));
      }
    }

    if (spec.inner) push(annulusRegion(R * spec.inner[0], R * spec.inner[1], RING, 'Texture_Ring'));
    return regions;
  }

  function magic5(p, R) {
    return magicCircle(p, R, {
      marks: 'ticks', marksN: 24,
      star: { tip: 0.80, valley: 0.56, points: 5, phase: 90 },
      inner: [0.40, 0.44],
    });
  }

  function magic6(p, R) {
    return magicCircle(p, R, {
      marks: 'dots', marksN: 12,
      star: { tip: 0.80, valley: 0.52, points: 6, phase: 90 },
      inner: [0.34, 0.38],
    });
  }

  function magic8(p, R) {
    return magicCircle(p, R, {
      star: { tip: 0.82, valley: 0.58, points: 8, phase: 67.5 },
      spokes: 8,
      inner: [0.42, 0.46],
    });
  }

  function runes(p, R) {
    const regions = magicCircle(p, R, { marks: 'ticks', marksN: 48, inner: [0.40, 0.44] });
    regions.push(annulusRegion(R * 0.60, R * 0.64, RING, 'Texture_Ring'));
    for (let i = 0; i < 12; i++) {
      const a = ((360 / 12) * i + 15) * Math.PI / 180;
      regions.push(dotRegion(Math.cos(a) * R * 0.72, Math.sin(a) * R * 0.72,
        Math.min((p.width || 1.5) * 0.6, R * 0.035), MARK, 'Texture_Marks'));
    }
    const n2 = 24;
    for (let i = 0; i < n2; i++) {
      regions.push(tickSolid(R * 0.30, R * 0.35, (360 / n2) * i, (p.width || 1.5) * 0.8, MARK, 'Texture_Marks'));
    }
    return regions;
  }

  const LIST = [
    {
      id: 'chess', name: '棋盘格', build: chess,
      params: [{ key: 'n', label: '格子数(每边)', min: 2, max: 16, step: 1, def: 4 }],
    },
    {
      id: 'rings', name: '同心圆环', build: rings,
      params: [{ key: 'k', label: '环数', min: 2, max: 12, step: 1, def: 3 }],
    },
    {
      id: 'stripes', name: '放射条纹', build: stripes,
      params: [{ key: 'm', label: '条纹数', min: 2, max: 48, step: 1, def: 8 }],
    },
    {
      id: 'honeycomb', name: '蜂窝', build: honeycomb,
      params: [{ key: 'cell', label: '单格半径 mm', min: 2, max: 20, step: 0.5, def: 8 }],
    },
    {
      id: 'waves', name: '波浪', build: waves,
      params: [
        { key: 'bands', label: '波带数', min: 1, max: 12, step: 1, def: 4 },
        { key: 'amp', label: '振幅 mm', min: 0, max: 10, step: 0.5, def: 3 },
        { key: 'len', label: '波长 mm', min: 5, max: 60, step: 1, def: 20 },
      ],
    },
    {
      id: 'grid', name: '网格', build: grid,
      params: [
        { key: 'spacing', label: '格距 mm', min: 2, max: 20, step: 0.5, def: 6 },
        { key: 'width', label: '线宽 mm', min: 0.4, max: 5, step: 0.1, def: 1.2 },
      ],
    },
    {
      id: 'magic5', name: '魔法阵·五芒星', build: magic5,
      params: [{ key: 'width', label: '线宽 mm', min: 0.4, max: 4, step: 0.1, def: 1.5 }],
    },
    {
      id: 'magic6', name: '魔法阵·六芒星', build: magic6,
      params: [{ key: 'width', label: '线宽 mm', min: 0.4, max: 4, step: 0.1, def: 1.5 }],
    },
    {
      id: 'magic8', name: '魔法阵·八芒星', build: magic8,
      params: [{ key: 'width', label: '线宽 mm', min: 0.4, max: 4, step: 0.1, def: 1.5 }],
    },
    {
      id: 'runes', name: '魔法阵·符文刻线', build: runes,
      params: [{ key: 'width', label: '线宽 mm', min: 0.4, max: 4, step: 0.1, def: 1.5 }],
    },
    {
      id: 'dots', name: '点阵', build: dots,
      params: [
        { key: 'spacing', label: '点距 mm', min: 2, max: 16, step: 0.5, def: 5 },
        { key: 'diameter', label: '点径 mm', min: 0.6, max: 8, step: 0.2, def: 2.5 },
      ],
    },
  ];

  function build(id, vals, R) {
    const t = LIST.find((x) => x.id === id);
    if (!t) return [];
    const regions = t.build(vals || {}, R) || [];
    return regions.filter((r) => r.solids && r.solids.length);
  }

  function defaults(id) {
    const t = LIST.find((x) => x.id === id);
    const out = {};
    if (t) for (const p of t.params) out[p.key] = p.def;
    return out;
  }

  return { LIST, build, defaults };
});
