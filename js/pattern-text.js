/*!
 * pattern-text.js — 文字转纹路：把文字渲染成位图，再矢量化成 2D 区域
 *
 * 支持中英文（走系统字体，不需要字体文件），布局：
 *   arc        环绕（沿圆弧排一行，字随弧转）
 *   doubleArc  双环环绕（外圈朝外 + 内圈朝内）
 *   line       横排（支持 \n 换行）
 *   repeat     环形重复（同一句绕一圈重复 N 次）
 */
(function (root, factory) {
  'use strict';
  const api = factory(root);
  root.MD = root.MD || {};
  root.MD.TextPattern = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis, function (root) {
  'use strict';

  const E = root.MD && root.MD.Engine ? root.MD.Engine
    : (typeof require === 'function' ? require('./engine.js') : null);
  const R = root.MD && root.MD.RasterPattern ? root.MD.RasterPattern
    : (typeof require === 'function' ? require('./pattern-raster.js') : null);

  const PX = 200;          // 字形栅格化尺寸（px），越大越精细
  const cache = new Map();

  const FONTS = {
    hei: '"Microsoft YaHei","MSYH","PingFang SC","Noto Sans CJK SC","Source Han Sans SC","SimHei",sans-serif',
    song: '"SimSun","Songti SC","Noto Serif CJK SC","Source Han Serif SC",serif',
    kai: '"KaiTi","STKaiti","Kaiti SC","SimKai",serif',
    yuan: '"YouYuan","Yuanti SC","Microsoft YaHei",sans-serif',
    mono: 'Consolas,"Cascadia Mono","Courier New",monospace',
    en: 'Georgia,"Palatino Linotype","Times New Roman",serif',
  };

  /** 单个字形 → 以「基线中点」为原点的环（px，y 向上） */
  function glyphRings(ch, fontKey, bold) {
    const key = ch + '|' + fontKey + '|' + (bold ? 1 : 0);
    const hit = cache.get(key);
    if (hit) return hit;
    if (typeof document === 'undefined') return null;

    const family = FONTS[fontKey] || FONTS.hei;
    const cv = document.createElement('canvas');
    let ctx = cv.getContext('2d', { willReadFrequently: true });
    const fontStr = (bold ? '700 ' : '400 ') + PX + 'px ' + family;
    ctx.font = fontStr;
    const m = ctx.measureText(ch);
    const adv = Math.max(2, m.width);
    const asc = m.actualBoundingBoxAscent || PX * 0.82;
    const desc = m.actualBoundingBoxDescent || PX * 0.18;
    const overL = Math.max(0, m.actualBoundingBoxLeft || 0);
    const overR = Math.max(0, m.actualBoundingBoxRight || 0);
    const pad = 6;
    const w = Math.max(4, Math.ceil(Math.max(adv, overL + overR) + pad * 2));
    const h = Math.max(4, Math.ceil(asc + desc + pad * 2));

    cv.width = w;
    cv.height = h;
    ctx = cv.getContext('2d', { willReadFrequently: true });
    ctx.font = fontStr;
    ctx.fillStyle = '#fff';
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    const penX = pad + Math.max(0, overL - 0);
    const baseline = pad + asc;
    ctx.fillText(ch, penX, baseline);

    const data = ctx.getImageData(0, 0, w, h).data;
    const mask = new Uint8Array(w * h);
    let ink = 0;
    for (let i = 0; i < w * h; i++) {
      if (data[i * 4 + 3] > 128) { mask[i] = 1; ink++; }
    }
    if (!ink) {
      const empty = { adv, rings: [] };
      cache.set(key, empty);
      return empty;
    }

    const loops = R.traceMask(mask, w, h);
    const rings = [];
    for (const loop of loops) {
      const simp = R.simplifyLoop(loop, 0.75);
      if (simp.length < 3) continue;
      // 像素 → 以基线中点为原点（y 向上）
      rings.push(simp.map((p) => [p[0] - (penX + adv / 2), baseline - p[1]]));
    }
    const out = { adv, rings };
    cache.set(key, out);
    return out;
  }

  function fontMmScale(sizeMm) {
    return sizeMm / PX; // 1px 对应多少 mm
  }

  /**
   * opts: {
   *   text, layout, font, size, bold, spacing(%), radius(%), start(deg),
   *   facing:'out'|'in', repeat, divide:'glyph'|'block', dx, dy, rot
   * }
   */
  function build(opts, D) {
    const text = String(opts.text || opts.content || '').replace(/\r/g, '');
    if (!text.trim()) return { ok: false, error: '请先输入文字', regions: [] };

    const R0 = D / 2;
    const size = Math.max(0.6, Math.min(D * 0.5, opts.size || 8));
    const k = fontMmScale(size);
    const spacing = 1 + (opts.spacing == null ? 10 : opts.spacing) / 100;
    const bold = !!opts.bold;
    const font = opts.font || 'hei';
    const divide = opts.divide === 'block' ? 'block' : 'glyph';
    const rot = ((opts.rot || 0) * Math.PI) / 180;
    const dx = opts.dx || 0;
    const dy = opts.dy || 0;

    // 文本 → 行 → 字形
    const lines = text.split('\n').map((l) => Array.from(l));
    const glyphs = [];       // {ch, adv, rings(px)}
    for (const line of lines) {
      const row = [];
      for (const ch of line) {
        if (ch === ' ' || ch === '\t' || ch === '\u3000') {
          row.push({ ch, adv: PX * 0.34, rings: [] });
          continue;
        }
        const g = glyphRings(ch, font, bold);
        if (!g) continue;
        row.push({ ch, adv: g.adv, rings: g.rings });
      }
      glyphs.push(row);
    }
    if (!glyphs.some((r) => r.some((g) => g.rings.length))) {
      return { ok: false, error: '文字没渲染出轮廓（字体可能不可用）', regions: [] };
    }

    // 每个字形 → 一组 mm 环（以基线中点为原点，未旋转）
    const toMm = (g) => g.rings.map((r) => r.map((p) => [p[0] * k, p[1] * k]));

    const placements = []; // {rings, angle, cx, cy}
    const layout = opts.layout || 'arc';

    const lineOfMm = (row) => {
      let wpx = 0;
      for (const g of row) wpx += g.adv * spacing;
      return { width: wpx * k, widthPx: wpx };
    };

    if (layout === 'line') {
      const lh = size * 1.35;
      const n = glyphs.length;
      glyphs.forEach((row, li) => {
        const { width } = lineOfMm(row);
        let x = -width / 2;
        const y = ((n - 1) / 2 - li) * lh;
        for (const g of row) {
          const adv = g.adv * spacing * k;
          if (g.rings.length) placements.push({ rings: toMm(g), cx: x + adv / 2, cy: y, angle: 0 });
          x += adv;
        }
      });
    } else if (layout === 'arc' || layout === 'repeat') {
      const rMm = Math.max(1, R0 * (Math.min(100, Math.max(20, opts.radius || 78)) / 100));
      const facing = opts.facing === 'in' ? 'in' : 'out';
      const dir = facing === 'in' ? 1 : -1;   // 朝外→顺时针读（角度递减），朝内→逆时针
      const start = ((opts.start || 0) * Math.PI) / 180;

      // 单圈的行（多行时取第一行）
      const row = glyphs[0] || [];
      const seq = [];
      for (const g of row) if (g.rings.length || g.ch === ' ') seq.push(g);

      const totalAdvPx = seq.reduce((a, g) => a + g.adv * spacing, 0) || 1;
      const totalAng = (totalAdvPx * k) / rMm;
      let copies = 1;
      let gapAng = 0;
      if (layout === 'repeat') {
        const want = Math.max(1, Math.min(12, Math.round(opts.repeat || 3)));
        // 每份占 2π/copies，放不下就自动减少份数，避免文字叠在一起
        copies = Math.max(1, Math.min(want, Math.floor((Math.PI * 2 - 1e-6) / Math.max(1e-6, totalAng))));
        gapAng = (Math.PI * 2) / copies - totalAng;
      }

      let base = start - dir * totalAng / 2;
      for (let c = 0; c < copies; c++) {
        let acc = 0;
        for (const g of seq) {
          const advMm = g.adv * spacing * k;
          const aMid = base + dir * (acc + advMm / 2) / rMm;
          if (g.rings.length) {
            placements.push({
              rings: toMm(g),
              cx: Math.cos(aMid) * rMm,
              cy: Math.sin(aMid) * rMm,
              angle: aMid + (facing === 'in' ? Math.PI / 2 : -Math.PI / 2),
            });
          }
          acc += advMm;
        }
        base += dir * (totalAng + gapAng);
      }
    } else if (layout === 'doubleArc') {
      // 第一行外圈朝外，第二行内圈朝内；只有一行时自动对半分
      let rows = glyphs.filter((r) => r.some((g) => g.rings.length));
      if (rows.length === 1) {
        const all = rows[0];
        const half = Math.ceil(all.length / 2);
        rows = [all.slice(0, half), all.slice(half)];
      }
      const rOut = R0 * (Math.min(100, Math.max(20, opts.radius || 82)) / 100);
      const rIn = rOut * 0.72;
      const start = ((opts.start || 0) * Math.PI) / 180;

      [{ row: rows[0], r: rOut, facing: 'out' }, { row: rows[1], r: rIn, facing: 'in' }]
        .forEach((cfg) => {
          if (!cfg.row || !cfg.row.length) return;
          const dir = cfg.facing === 'in' ? 1 : -1;
          const totalAdvPx = cfg.row.reduce((a, g) => a + g.adv * spacing, 0) || 1;
          const totalAng = (totalAdvPx * k) / cfg.r;
          let acc = 0;
          const base = start + (cfg.facing === 'in' ? Math.PI : 0) - dir * totalAng / 2;
          for (const g of cfg.row) {
            const advMm = g.adv * spacing * k;
            const aMid = base + dir * (acc + advMm / 2) / cfg.r;
            if (g.rings.length) {
              placements.push({
                rings: toMm(g),
                cx: Math.cos(aMid) * cfg.r,
                cy: Math.sin(aMid) * cfg.r,
                angle: aMid + (cfg.facing === 'in' ? Math.PI / 2 : -Math.PI / 2),
              });
            }
            acc += advMm;
          }
        });
    }

    // 旋转 + 平移 + 合并
    const cosR = Math.cos(rot), sinR = Math.sin(rot);
    const regions = [];
    let idx = 0;
    for (const pl of placements) {
      const ca = Math.cos(pl.angle), sa = Math.sin(pl.angle);
      const mapped = pl.rings.map((ring) => ring.map((p) => {
        // 先绕自身原点按 angle 旋转，再平移到 (cx,cy)
        const x1 = p[0] * ca - p[1] * sa + pl.cx;
        const y1 = p[0] * sa + p[1] * ca + pl.cy;
        const x2 = x1 * cosR - y1 * sinR + dx;
        const y2 = x1 * sinR + y1 * cosR + dy;
        return [x2, y2];
      }));
      const solids = E.unionRingsEvenOdd(mapped).filter((s) => E.solidArea(s) > 0.02);
      if (!solids.length) continue;
      regions.push({
        group: divide === 'block' ? 0 : idx++,
        color: null,
        label: divide === 'block' ? 'Text' : null,
        solids,
      });
    }

    if (!regions.length) return { ok: false, error: '文字轮廓为空，请加大字号', regions: [] };
    const bbox = E.bboxOfSolids(regions.flatMap((r) => r.solids));
    return { ok: true, regions, bbox, glyphCount: placements.length };
  }

  return { build, FONTS };
});
