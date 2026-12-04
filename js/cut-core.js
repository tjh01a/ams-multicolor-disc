/*!
 * cut-core.js — 线条切割内核（浏览器 / Node 通用）
 *
 * 语义与旧管线完全不同：
 *   旧：SVG 是「色块」→ 按颜色分组 → 从底板里挖掉 → 图案块塞回槽里
 *   新：SVG 是「刀路」→ 全部刀路一次性并成切割带 → 圆片减去切割带
 *       → 每个连通的封闭区域 = 一个分区 = 一个 3MF 部件 = 拓竹里可单独上色的一块
 *
 * 管线：fromSVG(浏览器) → mapPaths → simplifyPaths → buildBands
 *       → clipBands → partition → partsFromCells → ThreeMF
 *
 * 坐标约定：mm，圆心 (0,0)。solid = {outer:[[x,y]…], holes:[[[x,y]…]…]}
 * 本文件不依赖 DOM 的部分可直接在 Node 里跑几何回归（tools/cut-test.js）。
 */
(function (root, factory) {
  'use strict';
  const api = factory(root);
  root.MD = root.MD || {};
  root.MD.CutCore = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis, function (root) {
  'use strict';

  const E = (root.MD && root.MD.Engine) ||
    (typeof require === 'function' ? require('./engine.js') : null);
  if (!E) throw new Error('cut-core.js: 缺少 engine.js');
  const SVG = (root.MD && root.MD.SvgPattern) || null; // 仅浏览器解析层需要

  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const D2R = Math.PI / 180;
  const IDENT = [1, 0, 0, 1, 0, 0];

  // ---------------------------------------------------------------- 基础几何
  function ringCentroid(ring) {
    if (!ring || ring.length < 3) return [0, 0];
    let a = 0, cx = 0, cy = 0;
    for (let i = 0; i < ring.length; i++) {
      const p = ring[i], q = ring[(i + 1) % ring.length];
      const cr = p[0] * q[1] - q[0] * p[1];
      a += cr; cx += (p[0] + q[0]) * cr; cy += (p[1] + q[1]) * cr;
    }
    a *= 0.5;
    if (Math.abs(a) < 1e-12) {
      let sx = 0, sy = 0;
      for (const p of ring) { sx += p[0]; sy += p[1]; }
      return [sx / ring.length, sy / ring.length];
    }
    return [cx / (6 * a), cy / (6 * a)];
  }
  const solidCentroid = (s) => ringCentroid(s.outer);

  function pathLength(pts) {
    let n = 0;
    for (let i = 1; i < pts.length; i++) n += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    return n;
  }

  function bboxOfPaths(paths) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of paths) for (const q of p.pts) {
      if (q[0] < x0) x0 = q[0]; if (q[0] > x1) x1 = q[0];
      if (q[1] < y0) y0 = q[1]; if (q[1] > y1) y1 = q[1];
    }
    if (!isFinite(x0)) return { x: 0, y: 0, w: 0, h: 0, cx: 0, cy: 0 };
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
  }

  /** Ramer–Douglas–Peucker（开放折线） */
  function rdp(pts, eps) {
    if (pts.length < 4) return pts.slice();
    const keep = new Uint8Array(pts.length);
    keep[0] = 1; keep[pts.length - 1] = 1;
    const stack = [[0, pts.length - 1]];
    while (stack.length) {
      const [i0, i1] = stack.pop();
      const a = pts[i0], b = pts[i1];
      const dx = b[0] - a[0], dy = b[1] - a[1];
      const len = Math.hypot(dx, dy) || 1e-12;
      let maxD = -1, maxI = -1;
      for (let i = i0 + 1; i < i1; i++) {
        const q = pts[i];
        const d = Math.abs((q[0] - a[0]) * dy - (q[1] - a[1]) * dx) / len;
        if (d > maxD) { maxD = d; maxI = i; }
      }
      if (maxD > eps && maxI > 0) { keep[maxI] = 1; stack.push([i0, maxI], [maxI, i1]); }
    }
    const out = [];
    for (let i = 0; i < pts.length; i++) if (keep[i]) out.push(pts[i]);
    return out;
  }

  /** 闭合环的 RDP：从最远点切成两段开放线，避免首尾被强制保留造成畸变 */
  function rdpLoop(pts, eps) {
    if (pts.length < 8) return pts.slice();
    let far = 0, best = -1;
    for (let i = 1; i < pts.length; i++) {
      const d = Math.hypot(pts[i][0] - pts[0][0], pts[i][1] - pts[0][1]);
      if (d > best) { best = d; far = i; }
    }
    const a = rdp(pts.slice(0, far + 1), eps);
    const b = rdp(pts.slice(far).concat([pts[0]]), eps);
    return a.concat(b.slice(1, -1));
  }

  // ---------------------------------------------------------------- 拓扑降噪
  /**
   * 强降噪（默认）：把「装饰线稿」变成「能切字的刀路」。
   * 与旧管线的「抽稀点数」不同，这里先减拓扑噪声：
   *   1) 删孤立短枝（星屑、装饰点、抖动小段）
   *   2) 合并近重复线（AI 线稿常见的重描 / 双线）
   *   3) 保闭合（闭合环不因抽稀而开口）
   *   4) 最后才抽稀点数压三角面
   *
   * @param {Array} paths  [{pts, closed}]，单位 mm
   * @param {number} slotMM 切割槽宽 mm
   * @param {string} detail 'simple' | 'standard' | 'fine'
   */
  function simplifyPaths(paths, slotMM, detail) {
    const lv = detail === 'simple' ? 1.9 : detail === 'fine' ? 0.55 : 1.0;
    const minLen = 2 * slotMM * lv;
    const eps = slotMM * 0.12 * lv;
    const thin = slotMM * 0.12 * lv;
    const warnings = [];
    let shortDropped = 0, dupDropped = 0;

    // 1) 短枝。keep=true 的文字轮廓一律保留：汉字里的点、撇本来就短，删了字就缺笔
    let out = [];
    for (const p of paths) {
      if (!p.pts || p.pts.length < 2) continue;
      if (p.keep) { out.push(Object.assign({}, p, { closed: !!p.closed })); continue; }
      if (!p.closed && pathLength(p.pts) < minLen) { shortDropped++; continue; }
      out.push(Object.assign({}, p, { closed: !!p.closed }));
    }

    // 2) 近重复线：粗网格采样点重合率 > 60% 视为同一条刀路
    const cell = Math.max(1e-6, slotMM * 0.5 * lv);
    const sigOf = (pts) => {
      const set = new Set();
      const step = Math.max(1, Math.floor(pathLength(pts) / Math.max(4, cell * 24)));
      for (let i = 0; i < pts.length; i += step) {
        set.add(Math.round(pts[i][0] / cell) + ',' + Math.round(pts[i][1] / cell));
      }
      return set;
    };
    // 近重复检测是 O(n²)：用户上传的复杂插画动辄上千条路径，直接跳过以免界面卡死
    const skipDup = out.length > 200;
    const kept = [];
    for (const p of out) {
      if (p.keep || skipDup) { kept.push({ p, sig: null }); continue; }
      const s = sigOf(p.pts);
      let dup = false;
      for (const k of kept) {
        if (!k.sig) continue;
        let hit = 0;
        for (const v of s) if (k.sig.has(v)) hit++;
        if (s.size && hit / Math.min(s.size, k.sig.size) > 0.6) { dup = true; break; }
      }
      if (dup) { dupDropped++; continue; }
      kept.push({ p, sig: s });
    }
    out = kept.map((k) => k.p);

    // 3)+4) 保闭合的抽稀。文字轮廓用更细的 eps，留住笔画转折与字腔形状
    const final = [];
    for (const p of out) {
      const w = p.w > 0 ? p.w : slotMM;
      const epsP = p.keep ? w * 0.05 : eps;
      const thinP = p.keep ? w * 0.07 : thin;
      let pts = p.closed ? rdpLoop(p.pts, epsP) : rdp(p.pts, epsP);
      if (pts.length < (p.closed ? 3 : 2)) continue;
      // 闭合环重新首尾相接，避免偏移时端点圆头把环带切成开口
      if (p.closed) {
        const a = pts[0], b = pts[pts.length - 1];
        if (Math.hypot(a[0] - b[0], a[1] - b[1]) < w * 0.5) pts = pts.slice(0, -1);
      } else {
        // 等间距抽稀，去掉曲线上过密的采样点
        const t = [];
        let last = pts[0];
        t.push(last);
        for (let i = 1; i < pts.length - 1; i++) {
          if (Math.hypot(pts[i][0] - last[0], pts[i][1] - last[1]) >= thinP) { t.push(pts[i]); last = pts[i]; }
        }
        t.push(pts[pts.length - 1]);
        if (t.length >= 2) pts = t;
      }
      final.push(Object.assign({}, p, { pts, closed: p.closed }));
    }
    if (shortDropped) warnings.push('拓扑降噪：删除 ' + shortDropped + ' 条孤立短枝（细节强度 ' + (detail || 'standard') + '）');
    if (dupDropped) warnings.push('拓扑降噪：合并 ' + dupDropped + ' 条近重复/重描线');
    return { paths: final, warnings, shortDropped, dupDropped };
  }

  // ---------------------------------------------------------------- 刀路 → 切割带
  /**
   * 关键改动：所有刀路的偏移带**一次性 union**，而不是逐条生成再按颜色 difference。
   * 旧管线在交叉处互相裁 → 断口；这里交叉处自然融合成同一条切割带。
   */
  function buildBands(paths, widthMM, opts) {
    opts = opts || {};
    const pieces = [];
    let skipped = 0;
    for (const p of paths) {
      if (!p.pts || p.pts.length < (p.closed ? 3 : 2)) { skipped++; continue; }
      // 文字轮廓可以指定更细的槽宽（p.w），其余用全局槽宽
      const w = p.w > 0 ? p.w : widthMM;
      const half = Math.max(1e-4, w / 2);
      let rings;
      try { rings = E.strokeBands([p.pts], half, !!p.closed); }
      catch (e) { skipped++; continue; }
      if (!rings || !rings.length) { skipped++; continue; }
      const solids = E.unionRingsEvenOdd(rings);
      for (const s of solids) if (E.solidArea(s) > 1e-9) pieces.push(s);
    }
    if (!pieces.length) return { bands: [], warnings: ['没有可用的刀路（' + skipped + ' 条被跳过）'] };
    let bands = pieces.length > 1 ? E.union(pieces) : pieces;
    bands = E.cleanSimple(bands, Math.max(0.002, widthMM * 0.012));
    bands = E.splitPinches(bands);
    bands = E.filterTiny(bands, 1e-6);
    return { bands, warnings: skipped ? ['跳过 ' + skipped + ' 条无效刀路'] : [] };
  }

  /** discSolid() 返回单个 solid，布尔运算要数组，这里统一收口 */
  const normSolids = (x) => Array.isArray(x) ? x : (x ? [x] : []);

  function clipBands(bands, disc) {
    if (!bands.length) return [];
    const clipped = E.intersection(bands, normSolids(disc));
    return E.cleanSimple(clipped, 0.004);
  }

  // ---------------------------------------------------------------- 分区
  /**
   * 圆片 − 切割带 → 连通的封闭区域。每个 cell 就是一个可单独上色的部件。
   * 微小分区不丢弃（丢弃 = 破洞），也不并入邻居（会盖住线条），
   * 而是吸收进切割带：面积守恒、拓扑安全、对象树里不出现要点色的小碎块。
   */
  function partition(disc, bandsRaw, opts) {
    opts = opts || {};
    const discArr = normSolids(disc);
    const discArea = E.solidsArea(discArr);
    // 裁切后的带只用于「线条部件」与面积统计。
    // 差集必须用**未裁切**的带：带两端若恰好落在圆盘多边形边界上，
    // Clipper 会把本该分离的两个分区在边界处粘成一块（实测十字 4 块→2 块、斜线 2 块→1 块）。
    const bands = clipBands(bandsRaw, discArr);
    let cells = E.difference(discArr, bandsRaw);
    cells = E.cleanSimple(cells, 0.004);
    cells = E.splitPinches(cells);

    // 微区阈值按圆片面积比例取（而非固定 mm²）：同一档位在 60mm 与 170mm 圆片上
    // 得到的「要点色的块数」才可比。simple 档会明显减少分区数，符合「保可上色」。
    const k = opts.detail === 'simple' ? 0.006
      : opts.detail === 'fine' ? 0.00015 : 0.004;
    const minCell = opts.minCellMM2 == null
      ? Math.max(Math.pow(opts.slotMM || 0.4, 2) * 4, discArea * k)
      : opts.minCellMM2;
    // 字腔保护：落在「文字孔洞」里的小分区不吸收，否则 A/B/O/口 会全被线条吃掉，字变成实心块。
    // protect 是调用方传进来的 mm 坐标 solid 列表（文字 holes）。
    const protect = opts.protect || [];
    const isProtected = (s) => protect.length > 0 &&
      protect.some((p) => E.solidsContain(solidCentroid(s), [p]));
    // 保护不等于「什么都留」：小于两个槽宽见方的碎块打印不出来，仍吸收掉
    const floor = Math.pow(opts.slotMM || 0.4, 2) * 2;
    const big = [], tiny = [];
    let protectedCells = 0;
    for (const s of cells) {
      const a = E.solidArea(s);
      if (a >= minCell) { big.push(s); continue; }
      // D32：保护判断必须先于 floor，否则小字号的字腔会被直接吸收
      if (isProtected(s)) { big.push(s); protectedCells++; continue; }
      if (a < floor) { tiny.push(s); continue; }
      tiny.push(s);
    }

    // 微区与切割带必须一起 union：直接 concat 会让「线条带」变成几百个互不连通的
    // 小碎片（上色时满屏细碎的根因）。合并后线条带是少数几块连通实体，
    // 面积守恒不变；实测 266 个碎片 → 11 个，<1mm² 的碎片 150 → 0。
    const bandAll = bands.concat(tiny);
    let bandsOut = bandAll;
    if (bandAll.length > 1) {
      try { bandsOut = E.union(bandAll); } catch (e) { /* 布尔失败时退回原样 */ }
    }

    // 稳定编号：从上到下分箱、同箱内从左到右；改一个参数不会让全部编号乱跳
    const bin = Math.max(0.25, Math.sqrt(Math.max(1, discArea)) / 60);
    big.sort((a, b) => {
      const ca = solidCentroid(a), cb = solidCentroid(b);
      const ba = Math.round(ca[1] / bin), bb = Math.round(cb[1] / bin);
      if (ba !== bb) return bb - ba;
      return ca[0] - cb[0];
    });

    const cellArea = E.solidsArea(big);
    const bandArea = E.solidsArea(bandsOut);
    const coverage = discArea > 0 ? (cellArea + bandArea) / discArea : 0;
    return {
      cells: big,
      bands: bandsOut,
      stats: {
        discArea, cellArea, bandArea, coverage,
        cellCount: big.length,
        bandCount: bandsOut.length,
        tinyAbsorbed: tiny.length,
        protectedCells,
        minCellMM2: minCell,
      },
      warnings: tiny.length ? ['已把 ' + tiny.length + ' 个微小分区合并进线条带（避免碎块与破洞）'] : [],
    };
  }

  // ---------------------------------------------------------------- 部件
  /**
   * 一个 cell = 一个部件；切割带默认整体作为一个 `Lines` 部件（可上线条色），
   * lineSplit=true 时按连通分量拆成 Line_01… 供多色描边。
   */
  function partsFromCells(cells, bands, opts) {
    opts = opts || {};
    const z0 = opts.z0 || 0;
    const z1 = z0 + (opts.thickness == null ? 0.4 : opts.thickness);
    const pad = (n) => String(n).padStart(2, '0');
    const parts = [];
    let bad = 0, openEdges = 0, nonManifold = 0, tri = 0;

    function push(name, role, solids, color) {
      const mesh = E.meshFromSolids(solids, z0, z1);
      const st = E.analyzeMesh(mesh);
      if (!st.ok) bad++;
      openEdges += st.openEdges || 0;
      nonManifold += st.nonManifold || 0;
      tri += st.triangles || 0;
      parts.push({
        name, role, mesh, color,
        solids, z0, z1,
        area: E.solidsArea(solids),
        stats: st,
      });
    }

    cells.forEach((s, i) => push('Cell_' + pad(i + 1), 'cell', [s], E.PALETTE[(i + 1) % E.PALETTE.length]));
    if (bands.length) {
      if (opts.lineSplit) {
        E.splitPinches(bands).forEach((s, i) => push('Line_' + pad(i + 1), 'line', [s], '#2b2b33'));
      } else {
        push('Lines', 'line', bands, '#2b2b33');
      }
    }
    for (let i = 0; i < parts.length; i++) parts[i].index = i;
    return {
      parts,
      stats: { partCount: parts.length, triangles: tri, meshBad: bad, openEdges, nonManifold },
    };
  }

  // ---------------------------------------------------------------- 坐标映射
  /** SVG 单位 → mm；bbox 居中到 (0,0)，等比缩放到 targetSpan，再套用户变换 */
  function mapPaths(paths, bbox, opts) {
    opts = opts || {};
    const span = Math.max(bbox.w, bbox.h) || 1;
    const k = (opts.targetSpan || span) / span;
    const sx = (opts.scaleX == null ? 100 : opts.scaleX) / 100;
    const sy = (opts.scaleY == null ? 100 : opts.scaleY) / 100;
    const rot = (opts.rot || 0) * D2R;
    const cs = Math.cos(rot), sn = Math.sin(rot);
    const dx = opts.dx || 0, dy = opts.dy || 0;
    // 保留调用方附加的标记（keep / w / inner …），文字精细通道会用到
    return paths.map((p) => Object.assign({}, p, {
      closed: p.closed,
      pts: p.pts.map((q) => {
        let x = (q[0] - bbox.cx) * k * sx;
        let y = (q[1] - bbox.cy) * k * sy;
        const rx = x * cs - y * sn, ry = x * sn + y * cs;
        return [rx + dx, ry + dy];
      }),
    }));
  }

  // ---------------------------------------------------------------- 解析层（浏览器）
  /** SVG 文本 → 规范化刀路。所有可见几何一视同仁，不再按颜色分组、不再「后画压先画」。 */
  function fromSVG(text, opts) {
    opts = opts || {};
    const warnings = [];
    if (typeof DOMParser === 'undefined') return { ok: false, error: '当前环境不支持 SVG 解析', paths: [], warnings };
    if (!SVG) return { ok: false, error: '缺少 pattern-svg.js 的几何工具函数', paths: [], warnings };
    let doc;
    try { doc = new DOMParser().parseFromString(text, 'image/svg+xml'); }
    catch (e) { return { ok: false, error: 'SVG 解析异常：' + e.message, paths: [], warnings }; }
    if (doc.querySelector('parsererror')) {
      return { ok: false, error: 'SVG 文件解析失败，可能不是有效的 SVG', paths: [], warnings };
    }
    const svg = doc.documentElement;
    if (!svg || svg.tagName.toLowerCase() !== 'svg') {
      return { ok: false, error: '根节点不是 <svg>', paths: [], warnings };
    }

    let vbW = 0, vbH = 0;
    const vb = (svg.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(parseFloat);
    if (vb.length === 4 && isFinite(vb[2]) && isFinite(vb[3])) { vbW = vb[2]; vbH = vb[3]; }
    if (!(vbW > 0)) vbW = parseFloat(svg.getAttribute('width')) || 0;
    if (!(vbH > 0)) vbH = parseFloat(svg.getAttribute('height')) || 0;

    const paths = [];
    let bgSkipped = 0, textSkipped = 0, imageSkipped = 0, shapeCount = 0;
    const INHERIT = ['fill', 'stroke'];
    const pct = (s, base) => {
      const v = String(s == null ? '' : s).trim();
      if (!v) return 0;
      return v.indexOf('%') >= 0 ? (parseFloat(v) / 100) * base : parseFloat(v);
    };

    function walk(el, matrix, inherited) {
      const tag = el.tagName ? el.tagName.toLowerCase() : '';
      if (!tag) return;
      if (['defs', 'clippath', 'mask', 'symbol', 'marker', 'title', 'desc', 'metadata', 'style', 'filter', 'pattern', 'lineargradient', 'radialgradient'].indexOf(tag) >= 0) return;
      const st = SVG.styleMap(el);
      if ((el.getAttribute('display') || st.display) === 'none' ||
          (el.getAttribute('visibility') || st.visibility) === 'hidden') return;
      if (tag === 'text') { textSkipped++; return; }
      if (tag === 'image' || tag === 'use') { imageSkipped++; return; }

      if (tag === 'svg' || tag === 'g' || tag === 'a' || tag === 'switch') {
        const m = SVG._mul(matrix, SVG.parseTransform(el.getAttribute('transform')));
        const inh = Object.assign({}, inherited);
        for (const k of INHERIT) {
          const v = el.getAttribute(k) || st[k];
          if (v) inh[k] = v;
        }
        for (const child of Array.from(el.children)) walk(child, m, inh);
        return;
      }
      if (['path', 'rect', 'circle', 'ellipse', 'polygon', 'polyline'].indexOf(tag) < 0) return;

      // D12：SVG 规范中 fill 缺省是 black，不能把「属性缺省」当作 fill="none"
      const fillRaw = el.getAttribute('fill') || st.fill || inherited.fill || '#000000';
      const strokeRaw = el.getAttribute('stroke') || st.stroke || inherited.stroke || '';
      const fillNone = fillRaw === 'none' || fillRaw === 'transparent';
      const hasStroke = !!strokeRaw && strokeRaw !== 'none';
      if (fillNone && !hasStroke) return;

      // 铺满画布的背景大色块：是「纸」，不是「刀路」
      if (opts.ignoreBg !== false && tag === 'rect' && !fillNone && vbW > 0 && vbH > 0) {
        const bw = pct(el.getAttribute('width'), vbW), bh = pct(el.getAttribute('height'), vbH);
        const bx = pct(el.getAttribute('x'), vbW), by = pct(el.getAttribute('y'), vbH);
        if (isFinite(bw) && isFinite(bh) && bw >= vbW * 0.85 && bh >= vbH * 0.85 && bx <= vbW * 0.1 && by <= vbH * 0.1) {
          bgSkipped++;
          return;
        }
      }

      // 描边线稿 → 中心线；填充形状 → 外轮廓。两者都只是「刀路」。
      // D13：填充与描边都是可见几何，两者都取，而不是二选一
      const sub = [];
      if (!fillNone) for (const r of SVG.shapeRings(el)) sub.push({ pts: r, closed: true });
      if (hasStroke) for (const s of SVG.shapeStrokes(el)) sub.push(s);
      const m = SVG._mul(matrix, SVG.parseTransform(el.getAttribute('transform')));
      let n = 0;
      for (const s of sub) {
        if (!s.pts || s.pts.length < (s.closed ? 3 : 2)) continue;
        const pts = m === IDENT ? s.pts : s.pts.map((q) => SVG._applyM(m, q));
        paths.push({ pts, closed: !!s.closed });
        n++;
      }
      if (n) shapeCount++;
    }

    walk(svg, IDENT, {});
    if (bgSkipped) warnings.push('已忽略 ' + bgSkipped + ' 个铺满画布的背景色块');
    if (textSkipped) warnings.push('已忽略 ' + textSkipped + ' 处 <text>（P2 接「文字转曲」通道）');
    if (imageSkipped) warnings.push('已忽略 ' + imageSkipped + ' 个 <image>/<use> 位图元素（P6 处理）');
    if (!paths.length) {
      return { ok: false, error: 'SVG 里没有可切割的线条或轮廓', paths: [], warnings };
    }
    return { ok: true, paths, bbox: bboxOfPaths(paths), viewBox: [vbW, vbH], shapeCount, warnings };
  }

  // ---------------------------------------------------------------- 一站式
  /**
   * 纯几何入口：**已映射到 mm 的刀路** → 可导出 3MF 的部件数组。
   * P2 起主程序用这个：刀路由 app.js 组装（可叠加 xform、文字轮廓、图鉴 SVG），
   * 内核只负责「切」。Node / 浏览器都能跑，不依赖 DOM。
   */
  function cutPaths(paths, opts) {
    opts = opts || {};
    const warnings = [];
    const D = opts.D || 170;
    const hole = opts.hole || 0;
    const slotMM = clamp(opts.slotMM == null ? 0.6 : opts.slotMM, 0.15, 3);
    const detail = opts.detail || 'standard';
    const simp = simplifyPaths(paths, slotMM, detail);
    warnings.push.apply(warnings, simp.warnings);

    // 默认整圆；调用方可传「扇形并集」让等分数 N 也参与切割（小白模式的几等份）
    const disc = (opts.discSolids && opts.discSolids.length)
      ? opts.discSolids : [E.discSolid(D / 2, hole / 2)];
    const built = buildBands(simp.paths, slotMM);
    warnings.push.apply(warnings, built.warnings);
    if (!built.bands.length) {
      return { ok: false, error: '刀路没能生成切割带', warnings, parts: [], stats: {} };
    }

    const part = partition(disc, built.bands, {
      slotMM, minCellMM2: opts.minCellMM2, detail, protect: opts.protect || [],
    });
    warnings.push.apply(warnings, part.warnings);
    const made = partsFromCells(part.cells, part.bands, {
      thickness: opts.thickness == null ? 0.4 : opts.thickness,
      z0: opts.z0 || 0,
      lineSplit: !!opts.lineSplit,
    });
    return {
      ok: true,
      parts: made.parts,
      cells: part.cells,
      bands: part.bands,
      stats: Object.assign({}, made.stats, part.stats, {
        pathCount: simp.paths.length,
        rawPathCount: paths.length,
        slotMM, detail,
        coverage: part.stats.coverage,
      }),
      warnings,
    };
  }

  /**
   * 浏览器一站式：SVG 文本 → 部件数组。
   * opts.extraPathsSVG 可附加同坐标系（SVG 单位）的刀路，例如文字转曲后的字形轮廓。
   */
  function cut(text, opts) {
    opts = opts || {};
    const doc = fromSVG(text, opts);
    if (!doc.ok) return { ok: false, error: doc.error, warnings: doc.warnings, parts: [], stats: {} };
    const D = opts.D || 170;
    const tf = Object.assign({ targetSpan: opts.targetSpan || D * 0.8 }, opts);
    const mapped = mapPaths(doc.paths, doc.bbox, tf);
    const extra = (opts.extraPathsSVG || []).length
      ? mapPaths(opts.extraPathsSVG, doc.bbox, tf) : [];
    const r = cutPaths(mapped.concat(extra), opts);
    r.warnings = doc.warnings.concat(r.warnings);
    if (extra.length) r.warnings.push('已把 ' + extra.length + ' 组文字轮廓并入刀路');
    return r;
  }

  return {
    // 几何层（Node 可用）
    buildBands, clipBands, partition, partsFromCells, simplifyPaths, cutPaths,
    mapPaths, bboxOfPaths, ringCentroid, solidCentroid, pathLength, rdp, rdpLoop,
    // 解析层（浏览器）
    fromSVG, cut,
  };
});
