/*!
 * engine.js — AMS 多色圆片几何内核（浏览器 / Node 通用，无 DOM 依赖）
 *
 * 坐标约定：圆片圆心在 (0,0)，单位 mm，XY 平面为打印平面，Z 向上。
 * 多边形表示：solid = { outer:[[x,y],...], holes:[[[x,y],...], ...] }
 * 环方向：outer 逆时针(CCW)，holes 顺时针(CW)。
 */
(function (root, factory) {
  'use strict';
  const api = factory(root);
  root.MD = root.MD || {};
  root.MD.Engine = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis, function (root) {
  'use strict';

  const ClipperLib = root.ClipperLib ||
    (typeof require === 'function' ? require('./vendor/clipper.js') : null);
  const earcut = root.earcut ||
    (typeof require === 'function' ? require('./vendor/earcut.min.js') : null);

  if (!ClipperLib) throw new Error('engine.js: 缺少 clipper.js');
  if (!earcut) throw new Error('engine.js: 缺少 earcut.min.js');

  const CT = ClipperLib.ClipType;
  const PT = ClipperLib.PolyType;
  const FT = ClipperLib.PolyFillType;

  const SCALE = 10000;          // 1/10000 mm = 0.1 μm 精度
  const EPS = 1e-7;
  const PALETTE = ['#cdd1d8', '#d5382f', '#efc122', '#2f6fd0', '#3a9e5f', '#8e5cc4', '#e07b1f', '#4a4a52'];

  // ---------------------------------------------------------------- 基础工具
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  function ringArea(ring) {
    let a = 0;
    for (let i = 0, n = ring.length; i < n; i++) {
      const p = ring[i], q = ring[(i + 1) % n];
      a += p[0] * q[1] - q[0] * p[1];
    }
    return a / 2;
  }

  function solidArea(s) {
    let a = Math.abs(ringArea(s.outer));
    for (const h of s.holes || []) a -= Math.abs(ringArea(h));
    return a;
  }

  function solidsArea(list) {
    let a = 0;
    for (const s of list) a += solidArea(s);
    return a;
  }

  function orient(ring, ccw) {
    const a = ringArea(ring);
    if ((a > 0) === ccw) return ring;
    const out = ring.slice();
    out.reverse();
    return out;
  }

  /** 去掉相邻重复点与闭合重复点 */
  function dedupe(ring, eps) {
    eps = eps || 1e-6;
    const out = [];
    for (const p of ring) {
      const last = out[out.length - 1];
      if (last && Math.abs(last[0] - p[0]) < eps && Math.abs(last[1] - p[1]) < eps) continue;
      out.push([p[0], p[1]]);
    }
    if (out.length > 2) {
      const a = out[0], b = out[out.length - 1];
      if (Math.abs(a[0] - b[0]) < eps && Math.abs(a[1] - b[1]) < eps) out.pop();
    }
    return out;
  }

  function cleanSolid(s) {
    const outer = dedupe(s.outer);
    if (outer.length < 3 || Math.abs(ringArea(outer)) < 1e-8) return null;
    const holes = [];
    for (const h of s.holes || []) {
      const hh = dedupe(h);
      if (hh.length >= 3 && Math.abs(ringArea(hh)) > 1e-8) holes.push(hh);
    }
    return { outer, holes };
  }

  function bboxOfSolids(list) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const s of list) {
      for (const p of s.outer) {
        if (p[0] < x0) x0 = p[0];
        if (p[1] < y0) y0 = p[1];
        if (p[0] > x1) x1 = p[0];
        if (p[1] > y1) y1 = p[1];
      }
    }
    if (!isFinite(x0)) return { x0: 0, y0: 0, x1: 0, y1: 0, w: 0, h: 0 };
    return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 };
  }

  /** 点是否在环内（射线法） */
  function pointInRing(pt, ring) {
    let inside = false;
    const x = pt[0], y = pt[1];
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const xi = ring[i][0], yi = ring[i][1];
      const xj = ring[j][0], yj = ring[j][1];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }

  /** 点是否落在实体集合里（自动排除孔洞） */
  function solidsContain(pt, solids) {
    for (const s of solids) {
      if (!pointInRing(pt, s.outer)) continue;
      let inHole = false;
      for (const h of s.holes || []) {
        if (pointInRing(pt, h)) { inHole = true; break; }
      }
      if (!inHole) return true;
    }
    return false;
  }

  // ---------------------------------------------------------------- Clipper 封装
  function toIntPath(ring) {
    const out = new Array(ring.length);
    for (let i = 0; i < ring.length; i++) {
      out[i] = { X: Math.round(ring[i][0] * SCALE), Y: Math.round(ring[i][1] * SCALE) };
    }
    return out;
  }

  function fromIntPath(path) {
    const out = new Array(path.length);
    for (let i = 0; i < path.length; i++) out[i] = [path[i].X / SCALE, path[i].Y / SCALE];
    return out;
  }

  function solidsToPaths(solids) {
    const paths = [];
    for (const s of solids) {
      const o = dedupe(orient(s.outer, true));
      if (o.length < 3) continue;
      paths.push(toIntPath(o));
      for (const h of s.holes || []) {
        const hh = dedupe(orient(h, false));
        if (hh.length >= 3) paths.push(toIntPath(hh));
      }
    }
    return paths;
  }

  const kidsOf = (n) => (typeof n.Childs === 'function' ? n.Childs() : (n.m_Childs || []));
  const contourOf = (n) => (typeof n.Contour === 'function' ? n.Contour() : (n.m_polygon || []));

  /** PolyTree → solids（PolyTree 结构天然按层交替：层 0 外环、层 1 孔、层 2 岛） */
  function treeToSolids(tree) {
    const out = [];
    function addOuter(node) {
      const outer = dedupe(fromIntPath(contourOf(node)));
      if (outer.length < 3) return;
      const holes = [];
      const islands = [];
      for (const ch of kidsOf(node)) {
        const h = dedupe(fromIntPath(contourOf(ch)));
        if (h.length >= 3) holes.push(h);
        for (const isl of kidsOf(ch)) islands.push(isl);
      }
      out.push({ outer, holes });
      for (const isl of islands) addOuter(isl);
    }
    for (const node of kidsOf(tree)) addOuter(node);
    return out;
  }

  function execute(op, subject, clip, fillSub, fillClip) {
    const c = new ClipperLib.Clipper();
    c.StrictlySimple = true;
    c.StrictlySimple = true;
    const subj = solidsToPaths(subject);
    if (!subj.length) return [];
    c.AddPaths(subj, PT.ptSubject, true);
    const clipped = clip && clip.length ? solidsToPaths(clip) : [];
    if (clip && clip.length) {
      if (!clipped.length) {
        // D03：只有 Intersection 在空 clip 时该返回空；差集/并集/异或应保留 subject
        return op === CT.ctIntersection ? [] : cleanSimple(subject, 0.004);
      }
      c.AddPaths(clipped, PT.ptClip, true);
    }
    const tree = new ClipperLib.PolyTree();
    // D11：pftEvenOdd === 0，用 || 会把 0 吞成 NonZero
    c.Execute(op, tree, fillSub == null ? FT.pftNonZero : fillSub,
      fillClip == null ? FT.pftNonZero : fillClip);
    return treeToSolids(tree);
  }

  const union = (a, b) => execute(CT.ctUnion, a, b || []);
  const intersection = (a, b) => execute(CT.ctIntersection, a, b);
  const difference = (a, b) => execute(CT.ctDifference, a, b);
  const xor = (a, b) => execute(CT.ctXor, a, b);

  /** 用 even-odd 规则把任意一堆环合并成 solids（SVG 元素自相交/孔洞用） */
  function unionRingsEvenOdd(rings) {
    const paths = [];
    for (const r of rings) {
      const rr = dedupe(r);
      if (rr.length >= 3) paths.push(toIntPath(rr));
    }
    if (!paths.length) return [];
    const c = new ClipperLib.Clipper();
    c.StrictlySimple = true;
    c.AddPaths(paths, PT.ptSubject, true);
    const tree = new ClipperLib.PolyTree();
    c.Execute(CT.ctUnion, tree, FT.pftEvenOdd, FT.pftEvenOdd);
    return treeToSolids(tree);
  }

  /** 清理近共线点，减少顶点数（tol 单位 mm） */
  function cleanSimple(solids, tol) {
    tol = tol == null ? 0.01 : tol;
    const t = Math.max(1, Math.round(tol * SCALE));
    const paths = solidsToPaths(solids);
    if (!paths.length) return [];
    const cleaned = ClipperLib.Clipper.CleanPolygons(paths, t);
    const c = new ClipperLib.Clipper();
    c.StrictlySimple = true;
    c.AddPaths(cleaned, PT.ptSubject, true);
    const tree = new ClipperLib.PolyTree();
    c.Execute(CT.ctUnion, tree, FT.pftNonZero, FT.pftNonZero);
    return treeToSolids(tree);
  }

  /** 环自接触（同一个点出现两次）会让挤出的网格变成非流形，这里拆成两个环 */
  function splitPinchRing(ring) {
    const seen = new Map();
    const pinchGrid = 100; // 1/100 mm = 10μm：比这更近的两个点视为同一接触点
    for (let i = 0; i < ring.length; i++) {
      const k = Math.round(ring[i][0] * pinchGrid) + ',' + Math.round(ring[i][1] * pinchGrid);
      if (seen.has(k)) {
        const j = seen.get(k);
        const a = ring.slice(j, i);
        const b = ring.slice(0, j).concat(ring.slice(i));
        if (a.length >= 4 && b.length >= 4) return [a, b];
        return null;
      }
      seen.set(k, i);
    }
    return null;
  }

  /** 把带自接触点的实体拆成多个实体 */
  function splitPinches(solids) {
    const out = [];
    const stack = solids.slice();
    let guard = 0;
    let guardHit = false;
    while (stack.length && guard++ < 20000) {
      const cur = stack.pop();
      let split = null;
      let holeIdx = -1;
      const sp = splitPinchRing(dedupe(cur.outer));
      if (sp) split = sp;
      if (!split) {
        for (let i = 0; i < (cur.holes || []).length; i++) {
          const sh = splitPinchRing(dedupe(cur.holes[i]));
          if (sh) { split = sh; holeIdx = i; break; }
        }
      }
      if (!split) { out.push(cur); continue; }
      if (holeIdx < 0) {
        stack.push({ outer: split[0], holes: [] });
        stack.push({ outer: split[1], holes: [] });
      } else {
        const holes = cur.holes.slice();
        holes.splice(holeIdx, 1, split[0], split[1]);
        stack.push({ outer: cur.outer, holes });
      }
    }
    // D33：触顶不能静默丢弃剩余实体
    if (stack.length) { out.push.apply(out, stack); guardHit = true; }
    if (guardHit) console.warn('splitPinches: 达到 20000 次上限，剩余实体已原样保留');
    return out;
  }

  /**
   * 描边带：把开放/闭合折线按半宽 halfW 膨胀成「有宽度的填充带」，
   * 用于把 SVG 描边线稿转成可打印的填充轮廓。
   * polylines 与返回环均为原始坐标单位；closed=true 时返回内外两圈（配合 even-odd 成环带）。
   */
  function strokeBands(polylines, halfW, closed) {
    if (!polylines.length || !isFinite(halfW) || halfW <= 0) return [];   // D56：拒绝负半宽
    // 与引擎其它布尔运算一致：先把 mm 放大成 0.1μm 整数坐标，偏移后再缩回。
    // 直接拿浮点 mm 坐标喂 ClipperOffset 会被取整吃掉线宽，闭合圆环会碎成十几个小块。
    const co = new ClipperLib.ClipperOffset(2, Math.max(0.05, Math.abs(halfW) * 0.1) * SCALE);
    co.AddPaths(
      polylines.map((p) => p.map((q) => ({ X: Math.round(q[0] * SCALE), Y: Math.round(q[1] * SCALE) }))),
      ClipperLib.JoinType.jtRound,
      closed ? ClipperLib.EndType.etClosedLine : ClipperLib.EndType.etOpenRound
    );
    const out = new ClipperLib.Paths();
    co.Execute(out, halfW * SCALE);
    return out.map((r) => r.map((q) => [q.X / SCALE, q.Y / SCALE])).filter((r) => r.length >= 3);
  }

  /** 删除环上近乎共线的冗余顶点（防止三角化切出零面积三角形） */
  function dropCollinear(ring, sinTol) {
    if (ring.length < 4) return ring;
    const out = [];
    const n = ring.length;
    for (let i = 0; i < n; i++) {
      const p0 = ring[(i - 1 + n) % n];
      const p1 = ring[i];
      const p2 = ring[(i + 1) % n];
      const l1 = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
      const l2 = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
      if (l1 < 1e-9 || l2 < 1e-9) continue;
      const cross = (p1[0] - p0[0]) * (p2[1] - p0[1]) - (p1[1] - p0[1]) * (p2[0] - p0[0]);
      if (Math.abs(cross) / (l1 * l2) < (sinTol || 1e-5)) continue;
      out.push(p1);
    }
    return out.length >= 3 ? out : ring;
  }

  /**
   * 兜底补洞：高密度图案挖空后，盖面三角化偶尔留下零星开放边（切片器会报非流形 / 漏液）。
   * 做法：把只出现一次的有向边按首尾串成环，用 earcut 补面，朝向沿用相邻三角形的法线。
   */
  function fillOpenEdges(mesh, maxLoops) {
    const pos = mesh.positions, idx = mesh.indices;
    const und = new Map(), dir = new Map();
    for (let t = 0; t < idx.length; t += 3) {
      for (let s = 0; s < 3; s++) {
        const a = idx[t + s], b = idx[t + ((s + 1) % 3)];
        if (a === b) continue;
        const uk = a < b ? a + '_' + b : b + '_' + a;
        und.set(uk, (und.get(uk) || 0) + 1);
        dir.set(a + '_' + b, 1);
      }
    }
    const open = [];
    for (const [k, n] of und) {
      if (n !== 1) continue;
      const p = k.split('_'), a = +p[0], b = +p[1];
      if (dir.has(a + '_' + b)) open.push([a, b]);
      else if (dir.has(b + '_' + a)) open.push([b, a]);
    }
    if (!open.length) return 0;

    const nextOf = new Map();
    for (const [a, b] of open) {
      if (!nextOf.has(a)) nextOf.set(a, []);
      nextOf.get(a).push(b);
    }
    const used = new Set();
    let added = 0, loops = 0;
    for (const [sa, sb] of open) {
      if (used.has(sa + '_' + sb)) continue;
      const loop = [sa];
      let cur = sb, guard = 0;
      used.add(sa + '_' + sb);
      while (guard++ < 100000) {
        loop.push(cur);
        if (cur === sa) break;
        const cand = nextOf.get(cur) || [];
        let nxt = -1;
        for (const c of cand) if (!used.has(cur + '_' + c)) { nxt = c; break; }
        if (nxt < 0) break;
        used.add(cur + '_' + nxt);
        cur = nxt;
      }
      if (loop.length < 4 || loop[loop.length - 1] !== sa) continue;
      loop.pop();
      if (loop.length < 3) continue;

      // 相邻三角形的法线方向，决定补面朝上还是朝下
      let wantUp = true, found = false;
      const e0 = loop[0], e1 = loop[1];
      for (let t = 0; t < idx.length && !found; t += 3) {
        const A = idx[t], B = idx[t + 1], C = idx[t + 2];
        const has = (u, v) => (A === u && B === v) || (B === u && C === v) || (C === u && A === v);
        if (has(e0, e1) || has(e1, e0)) {
          const nz = (pos[B * 3] - pos[A * 3]) * (pos[C * 3 + 1] - pos[A * 3 + 1]) -
                     (pos[C * 3] - pos[A * 3]) * (pos[B * 3 + 1] - pos[A * 3 + 1]);
          wantUp = nz >= 0;
          found = true;
        }
      }

      const flat = [];
      for (const v of loop) flat.push(pos[v * 3], pos[v * 3 + 1]);
      const tri = earcut(flat, null, 2);
      if (!tri || !tri.length) continue;
      let area2 = 0;
      for (let i = 0; i < loop.length; i++) {
        const p = loop[i], q = loop[(i + 1) % loop.length];
        area2 += pos[p * 3] * pos[q * 3 + 1] - pos[q * 3] * pos[p * 3 + 1];
      }
      const up = area2 >= 0;
      for (let i = 0; i < tri.length; i += 3) {
        const A = loop[tri[i]], B = loop[tri[i + 1]], C = loop[tri[i + 2]];
        if (A === B || B === C || A === C) continue;
        if (up === wantUp) idx.push(A, B, C); else idx.push(A, C, B);
        added++;
      }
      loops++;
      if (maxLoops && loops >= maxLoops) break;
    }
    return added;
  }

  /**
   * 按「点到前后连线」的距离去掉近共线点（tol 单位 mm）。
   * 比角度阈值稳定：几乎共线的三点会让 earcut 漏掉三角形，
   * 盖面缺面、侧壁照画，结果就是开放边。
   */
  function dropCollinearDist(ring, tol) {
    if (!ring || ring.length < 4) return ring;
    const out = [];
    const n = ring.length;
    for (let i = 0; i < n; i++) {
      const p0 = ring[(i - 1 + n) % n], p1 = ring[i], p2 = ring[(i + 1) % n];
      const dx = p2[0] - p0[0], dy = p2[1] - p0[1];
      const L = Math.hypot(dx, dy);
      if (L < 1e-9) continue;
      const cross = (p1[0] - p0[0]) * dy - (p1[1] - p0[1]) * dx;
      if (Math.abs(cross) / L < tol) continue;
      out.push(p1);
    }
    return out.length >= 3 ? out : ring;
  }

  /** 统计开放边（只被 1 个三角形引用的边）数量 */
  function countOpenEdges(mesh) {
    const idx = mesh.indices;
    const emap = new Map();
    for (let t = 0; t < idx.length; t += 3) {
      for (let s = 0; s < 3; s++) {
        const a = idx[t + s], b = idx[t + ((s + 1) % 3)];
        if (a === b) continue;
        const k = Math.min(a, b) + '_' + Math.max(a, b);
        emap.set(k, (emap.get(k) || 0) + 1);
      }
    }
    let open = 0;
    for (const v of emap.values()) if (v === 1) open++;
    return open;
  }

  /** 按容差焊接重合顶点，并丢弃焊接后退化（重复顶点）的三角形 */
  function weldVertices(mesh, tol) {
    tol = Math.max(1e-6, isFinite(tol) ? tol : 1e-6);   // D40：tol=0 会除零
    const pos = mesh.positions, idx = mesh.indices;
    const remap = new Array(pos.length / 3);
    const newPos = [];
    const grid = new Map();
    const key = (x, y, z) => Math.round(x / tol) + ',' + Math.round(y / tol) + ',' + Math.round(z / tol);
    for (let i = 0; i < pos.length / 3; i++) {
      const k = key(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
      let t = grid.get(k);
      if (t === undefined) {
        t = newPos.length / 3;
        newPos.push(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
        grid.set(k, t);
      }
      remap[i] = t;
    }
    const out = [];
    for (let t = 0; t < idx.length; t += 3) {
      const a = remap[idx[t]], b = remap[idx[t + 1]], c = remap[idx[t + 2]];
      if (a === b || b === c || a === c) continue;
      out.push(a, b, c);
    }
    mesh.positions = newPos;
    mesh.indices = out;
  }

  /** 多边形的等距偏移（正=外扩，负=收缩），用于剔除细到打不出来的碎条 */
  function offset(solids, delta) {
    const paths = solidsToPaths(solids);
    if (!paths.length) return [];
    const co = new ClipperLib.ClipperOffset(2, 0.25 * SCALE);
    co.AddPaths(paths, ClipperLib.JoinType.jtRound, ClipperLib.EndType.etClosedPolygon);
    const tree = new ClipperLib.PolyTree();
    co.Execute(tree, delta * SCALE);
    return treeToSolids(tree);
  }

  /** 细碎碎片过滤：面积很小的实体再做一次腐蚀，撑不住就丢掉（细过 0.25mm 的条打不出来） */
  function dropSpecks(solids, minArea, erodeR) {
    const r = erodeR == null ? 0.13 : erodeR;
    const out = [];
    for (const s of solids) {
      if (solidArea(s) >= Math.max(minArea * 3, 1.5)) { out.push(s); continue; }
      const e = offset([s], -r);
      if (e.length && solidsArea(e) > 1e-3) out.push(s);
    }
    return out;
  }

  function filterTiny(solids, minArea) {
    const out = [];
    for (const s of solids) {
      const c = cleanSolid(s);
      if (!c) continue;
      if (solidArea(c) >= minArea) out.push(c);
    }
    return out;
  }

  // ---------------------------------------------------------------- 基础图元
  function circleRing(r, cx, cy, segs) {
    cx = cx || 0; cy = cy || 0;
    const n = segs || Math.max(32, Math.min(256, Math.ceil(2 * Math.PI * r)));
    const pts = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
    }
    return pts;
  }

  function rectSolid(x0, y0, x1, y1) {
    return { outer: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], holes: [] };
  }

  /** 单扇形（或整圆环）实体 */
  function sectorSolid(R, rIn, a0deg, a1deg, gap) {
    const gA = gap > 0 && R > 1e-6 ? Math.asin(clamp((gap / 2) / R, 0, 0.95)) : 0;
    let a0 = (a0deg * Math.PI) / 180 + gA;
    let a1 = (a1deg * Math.PI) / 180 - gA;
    if (a1 - a0 < 1e-5) return null;
    const pts = [];
    const nOut = Math.max(2, Math.ceil(((a1 - a0) * 180 / Math.PI) * 0.8));
    for (let i = 0; i <= nOut; i++) {
      const a = a0 + ((a1 - a0) * i) / nOut;
      pts.push([Math.cos(a) * R, Math.sin(a) * R]);
    }
    if (rIn > 1e-6) {
      const gB = gap > 0 ? Math.asin(clamp((gap / 2) / rIn, 0, 0.95)) : 0;
      const b0 = (a0deg * Math.PI) / 180 + gB;
      const b1 = (a1deg * Math.PI) / 180 - gB;
      if (b1 - b0 < 1e-5) return null;
      const nIn = Math.max(2, Math.ceil(((b1 - b0) * 180 / Math.PI) * 0.8));
      for (let i = 0; i <= nIn; i++) {
        const a = b1 + ((b0 - b1) * i) / nIn;
        pts.push([Math.cos(a) * rIn, Math.sin(a) * rIn]);
      }
    } else {
      pts.push([0, 0]);
    }
    return { outer: dedupe(pts), holes: [] };
  }

  function discSolid(R, holeR) {
    return holeR > 1e-6
      ? { outer: circleRing(R), holes: [circleRing(holeR)] }
      : { outer: circleRing(R), holes: [] };
  }

  // ---------------------------------------------------------------- 挤出与网格
  /** 梯形分解三角化（任意多边形+孔，even-odd；earcut 失败时兜底） */
  function trapTriangulate(rings) {
    const ysSet = new Set();
    for (const r of rings) for (const p of r) ysSet.add(Math.round(p[1] * 1e5));
    const ys = Array.from(ysSet).map((v) => v / 1e5).sort((a, b) => a - b);
    const edges = [];
    for (const r of rings) {
      for (let i = 0; i < r.length; i++) {
        const a = r[i], b = r[(i + 1) % r.length];
        if (Math.abs(a[1] - b[1]) < 1e-9) continue;
        edges.push({
          x0: a[0], y0: a[1], x1: b[0], y1: b[1],
          ymin: Math.min(a[1], b[1]), ymax: Math.max(a[1], b[1]),
        });
      }
    }
    const xAt = (e, y) => e.x0 + ((e.x1 - e.x0) * (y - e.y0)) / (e.y1 - e.y0);
    const tri = [];
    for (let i = 0; i < ys.length - 1; i++) {
      const y0 = ys[i], y1 = ys[i + 1];
      const ym = (y0 + y1) / 2;
      const active = [];
      for (const e of edges) {
        if (e.ymin <= y0 + 1e-9 && e.ymax >= y1 - 1e-9) active.push({ e, x: xAt(e, ym) });
      }
      if (active.length < 2) continue;
      active.sort((p, q) => p.x - q.x);
      for (let k = 0; k + 1 < active.length; k += 2) {
        const ea = active[k].e, eb = active[k + 1].e;
        const a0 = xAt(ea, y0), a1 = xAt(ea, y1);
        const b0 = xAt(eb, y0), b1 = xAt(eb, y1);
        if (Math.abs(b0 - a0) < 1e-9 && Math.abs(b1 - a1) < 1e-9) continue;
        // 顺时针/逆时针统一由调用方修正
        tri.push([[a0, y0], [b0, y0], [b1, y1]]);
        tri.push([[a0, y0], [b1, y1], [a1, y1]]);
      }
    }
    return tri;
  }

  /** 生成实体上下盖的三角形（坐标三元组） */
  function capTriangles(solid) {
    const outer = orient(solid.outer, true);
    const holes = (solid.holes || []).map((h) => orient(h, false)).filter((h) => h.length >= 3);
    const flat = [];
    const holeStarts = [];
    for (const p of outer) flat.push(p[0], p[1]);
    for (const h of holes) {
      holeStarts.push(flat.length / 2);
      for (const p of h) flat.push(p[0], p[1]);
    }
    const idx = earcut(flat, holeStarts, 2);

    // 面积校验：earcut 在极复杂镂空上可能漏孔，漏了就走梯形分解
    let polyArea = Math.abs(ringArea(outer));
    for (const h of holes) polyArea -= Math.abs(ringArea(h));
    let triArea = 0;
    for (let i = 0; i < idx.length; i += 3) {
      const a = idx[i], b = idx[i + 1], c = idx[i + 2];
      triArea += Math.abs(
        (flat[b * 2] - flat[a * 2]) * (flat[c * 2 + 1] - flat[a * 2 + 1]) -
        (flat[c * 2] - flat[a * 2]) * (flat[b * 2 + 1] - flat[a * 2 + 1])
      ) / 2;
    }
    // 容差收紧到 1e-5：复杂镂空上 earcut 漏掉小孔时，1e-3 的相对误差可能仍然通过，
    // 于是漏孔被保留成开放边。收紧后小漏孔会触发下面的梯形分解兜底。
    const ok = idx.length > 0 && Math.abs(triArea - polyArea) <= 1e-5 * polyArea + 1e-4;
    if (ok) {
      const out = [];
      for (let i = 0; i < idx.length; i += 3) {
        out.push([
          [flat[idx[i] * 2], flat[idx[i] * 2 + 1]],
          [flat[idx[i + 1] * 2], flat[idx[i + 1] * 2 + 1]],
          [flat[idx[i + 2] * 2], flat[idx[i + 2] * 2 + 1]],
        ]);
      }
      return out;
    }
    return trapTriangulate([outer].concat(holes));
  }

  function meshFromSolids(solids, z0, z1) {
    const pos = [];
    const idx = [];
    const sections = [];

    for (const sRaw of solids) {
      const s = cleanSolid(sRaw);
      if (!s) continue;
      // dedupe 阈值必须 ≥ vid() 的取整精度（0.1μm），否则相邻点会被压成同一索引，
      // 盖面三角形判退化后跳过，留下开放边（切片器报非流形）。
      // 清理后的点集必须同时用于「盖面三角化」和「侧壁」，否则两边顶点不一致会留下开放边
      const outer = orient(dropCollinear(dedupe(s.outer, 1e-3), 2e-4), true);
      const holes = (s.holes || []).map((h) => orient(dropCollinear(dedupe(h, 1e-3), 2e-4), false))
        .filter((h) => h.length >= 3);
      const capSolid = { outer, holes };

      // 每个实体独立焊接：不共享顶点，避免点接触壳体被判成非流形
      const lpos = [];
      const lidx = [];
      const map = new Map();
      function vid(x, y, z) {
        const k = Math.round(x * 1e4) + ',' + Math.round(y * 1e4) + ',' + Math.round(z * 1e4);
        let i = map.get(k);
        if (i !== undefined) return i;
        i = lpos.length / 3;
        lpos.push(x, y, z);
        map.set(k, i);
        return i;
      }

      for (const t of capTriangles(capSolid)) {
        let [a, b, c] = t;
        // 先取顶点索引：完全重合的顶点（a==b 等）才跳过；
        // 零面积三角形保留——它拓扑封闭，跳过反而会留下开放边（破面）。
        const ta = vid(a[0], a[1], z1), tb = vid(b[0], b[1], z1), tc = vid(c[0], c[1], z1);
        if (ta === tb || tb === tc || ta === tc) continue;
        const ba = vid(a[0], a[1], z0), bb = vid(b[0], b[1], z0), bc = vid(c[0], c[1], z0);
        const cross = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
        if (cross < 0) {
          lidx.push(ta, tc, tb, ba, bb, bc);
        } else {
          lidx.push(ta, tb, tc, ba, bc, bb);
        }
      }

      // 侧壁（外环 CCW、孔环 CW，统一公式即得朝外法线）
      for (const ring of [outer].concat(holes)) {
        for (let i = 0; i < ring.length; i++) {
          const p = ring[i], q = ring[(i + 1) % ring.length];
          if (Math.abs(p[0] - q[0]) < 1e-9 && Math.abs(p[1] - q[1]) < 1e-9) continue;
          const a = vid(p[0], p[1], z0), b = vid(q[0], q[1], z0);
          const c = vid(q[0], q[1], z1), d = vid(p[0], p[1], z1);
          if (a === b || c === d) continue;
          lidx.push(a, b, c, a, c, d);
        }
      }

      let sec = { positions: lpos, indices: lidx };
      repairTJunctions(sec);
      if (countOpenEdges(sec) > 0) {
        weldVertices(sec, 1e-3);
        repairTJunctions(sec, 1);
        if (countOpenEdges(sec) > 0) weldVertices(sec, 5e-3);
      }
      sections.push(sec);
    }

    // 逐实体修边（T 型接点 + 开放边焊接），避免跨实体焊接产生 4 面非流形边
    for (const sec of sections) {
      repairTJunctions(sec);
      if (countOpenEdges(sec) > 0) {
        weldVertices(sec, 1e-3);
        repairTJunctions(sec, 1);
        if (countOpenEdges(sec) > 0) weldVertices(sec, 5e-3);
      }
      if (countOpenEdges(sec) > 0) {
        repairTJunctions(sec, 3);
        if (countOpenEdges(sec) > 0) fillOpenEdges(sec, 64);
      }
      const off = pos.length / 3;
      for (const v of sec.positions) pos.push(v);
      for (const i of sec.indices) idx.push(i + off);
    }
    const mesh = { positions: pos, indices: idx };
    return mesh;
  }

  /** 合并两个网格（顶点索引偏移后拼接）；浅槽模式下层 + 上层同属一个部件 */
  function mergeMeshes(a, b) {
    const off = a.positions.length / 3;
    return {
      positions: a.positions.concat(b.positions),
      indices: a.indices.concat(b.indices.map((i) => i + off)),
    };
  }

  /**
   * 修复 T 型接点：三角化（earcut / 梯形分解）可能在共线顶点处留下 T 接点，
   * 表现为同一条边出现 1 次或 3 次。这里把落在长边内部的顶点插进去，重新扇形三角化。
   */
  function repairTJunctions(mesh, maxRounds) {
    maxRounds = maxRounds == null ? 3 : maxRounds;
    const pos = mesh.positions;
    let idx = mesh.indices;

    for (let round = 0; round < maxRounds; round++) {
      const emap = new Map();
      for (let t = 0; t < idx.length; t += 3) {
        for (let s = 0; s < 3; s++) {
          const a = idx[t + s], b = idx[t + ((s + 1) % 3)];
          if (a === b) continue;
          const k = a < b ? a + '_' + b : b + '_' + a;
          let e = emap.get(k);
          if (!e) { e = { n: 0, t, s, a, b }; emap.set(k, e); }
          e.n++;
        }
      }
      const bad = [];
      for (const e of emap.values()) if (e.n !== 2) bad.push(e);
      if (!bad.length) break;

      // 顶点空间索引（按 z 分桶，二维网格）
      const CELL = 2;
      const grid = new Map();
      const nv = pos.length / 3;
      for (let v = 0; v < nv; v++) {
        const key = Math.round(pos[v * 3 + 2] * 1e3) + '|' + Math.floor(pos[v * 3] / CELL) + '|' + Math.floor(pos[v * 3 + 1] / CELL);
        let arr = grid.get(key);
        if (!arr) { arr = []; grid.set(key, arr); }
        arr.push(v);
      }

      const splits = new Map(); // triIndex -> {edgeSlot -> [ [t, vertex], ... ]}
      for (const e of bad) {
        const ax = pos[e.a * 3], ay = pos[e.a * 3 + 1], az = pos[e.a * 3 + 2];
        const bx = pos[e.b * 3], by = pos[e.b * 3 + 1], bz = pos[e.b * 3 + 2];
        if (Math.abs(az - bz) > 1e-6) continue; // 只修同高度（盖面）上的 T 接点
        const dx = bx - ax, dy = by - ay;
        const len2 = dx * dx + dy * dy;
        if (len2 < 1e-12) continue;
        const found = [];
        const x0 = Math.floor(Math.min(ax, bx) / CELL), x1 = Math.floor(Math.max(ax, bx) / CELL);
        const y0 = Math.floor(Math.min(ay, by) / CELL), y1 = Math.floor(Math.max(ay, by) / CELL);
        const zk = Math.round(az * 1e3);
        for (let gx = x0; gx <= x1; gx++) {
          for (let gy = y0; gy <= y1; gy++) {
            const arr = grid.get(zk + '|' + gx + '|' + gy);
            if (!arr) continue;
            for (const v of arr) {
              if (v === e.a || v === e.b) continue;
              const px = pos[v * 3], py = pos[v * 3 + 1];
              const tt = ((px - ax) * dx + (py - ay) * dy) / len2;
              if (tt <= 1e-5 || tt >= 1 - 1e-5) continue;
              const cx = ax + dx * tt, cy = ay + dy * tt;
              if (Math.hypot(px - cx, py - cy) > 1e-4) continue;
              found.push({ t: tt, v });
            }
          }
        }
        if (!found.length) continue;
        found.sort((p, q) => p.t - q.t);
        const uniq = [];
        for (const f of found) if (!uniq.length || uniq[uniq.length - 1].v !== f.v) uniq.push(f);
        if (e.n !== 1) continue; // 只有「单边孤立」的长边需要插点
        let rec = splits.get(e.t);
        if (!rec) { rec = {}; splits.set(e.t, rec); }
        rec[e.s] = { from: e.a, to: e.b, pts: uniq.map((f) => f.v) };
      }

      if (!splits.size) break;

      const out = [];
      for (let t = 0; t < idx.length; t += 3) {
        const tri = [idx[t], idx[t + 1], idx[t + 2]];
        const rec = splits.get(t);
        if (!rec) { out.push(tri[0], tri[1], tri[2]); continue; }
        let handled = false;
        for (let s = 0; s < 3; s++) {
          const r = rec[s];
          if (!r) continue;
          if (!(tri[s] === r.from && tri[(s + 1) % 3] === r.to)) continue;
          const c = tri[(s + 2) % 3];
          const chain = [r.from].concat(r.pts, [r.to]);
          for (let i = 0; i + 1 < chain.length; i++) {
            const p = chain[i], q = chain[i + 1];
            if (p !== q && p !== c && q !== c) out.push(p, q, c);
          }
          handled = true;
          break;
        }
        if (!handled) out.push(tri[0], tri[1], tri[2]);
      }
      // 去掉插入点造成的退化三角形（面积为 0，不影响配对）
      const clean = [];
      for (let t = 0; t < out.length; t += 3) {
        const a = out[t], b = out[t + 1], c = out[t + 2];
        if (a !== b && b !== c && a !== c) clean.push(a, b, c);
      }
      idx = clean;
    }
    mesh.indices = idx;
    return mesh;
  }

  /** 网格自检：体积、退化三角形、边流形性 */
  function analyzeMesh(mesh) {
    const pos = mesh.positions, idx = mesh.indices;
    let volume = 0, degenerate = 0;
    const edges = new Map();
    const triCount = idx.length / 3;

    const bump = (u, v) => {
      const k = u < v ? u * 1e7 + v : v * 1e7 + u;
      let e = edges.get(k);
      if (!e) { e = { f: 0, b: 0 }; edges.set(k, e); }
      if (u < v) e.f++; else e.b++;
    };

    for (let i = 0; i < idx.length; i += 3) {
      const a = idx[i], b = idx[i + 1], c = idx[i + 2];
      if (a === b || b === c || a === c) { degenerate++; continue; }
      const ax = pos[a * 3], ay = pos[a * 3 + 1], az = pos[a * 3 + 2];
      const bx = pos[b * 3], by = pos[b * 3 + 1], bz = pos[b * 3 + 2];
      const cx = pos[c * 3], cy = pos[c * 3 + 1], cz = pos[c * 3 + 2];
      volume += (ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx)) / 6;
      bump(a, b); bump(b, c); bump(c, a);
    }

    let nonManifold = 0, openEdges = 0;
    for (const e of edges.values()) {
      if (e.f !== 1 || e.b !== 1) {
        if (e.f === 0 || e.b === 0) openEdges++;
        else nonManifold++;
      }
    }
    return {
      triangles: triCount,
      degenerate,
      openEdges,
      nonManifold,
      volume,
      // D02：保留体积符号，整体翻转法线的网格必须判为不合格
      // 点接触（两个壳体共用一个顶点/边）不影响切片，只当作提示
      ok: degenerate === 0 && openEdges === 0 && volume > 1e-6,
    };
  }

  // ---------------------------------------------------------------- 拼装模型
  /**
   * spec = {
   *   D, N, startAngle, thickness, gap, hole,
   *   mode: 'flat' | 'relief', reliefHeight,
   *   minArea, maxParts, mergeByColor, cutPatternByGap,
   *   pattern: { kind:'pattern'|'texture', regions:[{group, color, solids}] }
   * }
   */
  function buildModel(spec) {
    const t0 = Date.now();
    const warnings = [];
    const R = Math.max(0.5, spec.D / 2);
    const T = clamp(spec.thickness || 1, 0.2, 20);
    let holeR = Math.max(0, (spec.hole || 0) / 2);
    let gap = Math.max(0, spec.gap || 0);
    const N = Math.max(1, Math.min(12, Math.round(spec.N || 4)));
    const startA = spec.startAngle || 0;
    const minArea = spec.minArea == null ? 0.5 : spec.minArea;
    const maxParts = spec.maxParts || 200;
    const mode = spec.mode === 'relief' ? 'relief'
      : spec.mode === 'engrave' ? 'engrave' : 'flat';
    const reliefH = clamp(spec.reliefHeight || 0.8, 0.2, 10);
    // 浮雕块与底板之间留 0.01mm：两者原本共面接触，切片软件会把贴合面判成内部面，
    // 表现为「图案穿到底下去」。10μm 在视觉与打印上都不可见，但足以让两个面分开。
    const GAPZ = clamp(spec.zGap === undefined ? 0.01 : spec.zGap, 0, 0.05);
    // 浅槽深度：只吃顶层，最多 80% 厚度，保证槽底仍有底板
    const engraveDepth = clamp(spec.engraveDepth || 0.6, 0.2, Math.max(0.2, T * 0.8));
    const merge = !!spec.mergeByColor;
    const cutByGap = !!spec.cutPatternByGap;

    // D04：告警必须真的修正几何，否则「已按无孔处理」是撒谎，且会生成孔环大于外环的非法实体
    if (gap > 0 && holeR > 0 && gap / 2 >= holeR * 0.9) {
      gap = Math.max(0, holeR * 0.9);
      warnings.push('扇形间隙相对中心孔过大，已自动收窄间隙。');
    }
    if (holeR >= R * 0.9) {
      holeR = 0;
      warnings.push('中心孔直径大于圆片直径，已按无孔处理。');
    }

    const disc = [discSolid(R, holeR)];

    // --- 扇形
    const sectors = [];
    if (N === 1) {
      sectors.push({ index: 0, solids: disc.map((s) => ({ outer: s.outer.slice(), holes: s.holes.map((h) => h.slice()) })) });
    } else {
      const step = 360 / N;
      for (let i = 0; i < N; i++) {
        const s = sectorSolid(R, holeR, startA + i * step, startA + (i + 1) * step, gap);
        if (s) sectors.push({ index: i, solids: [s] });
      }
    }
    if (!sectors.length) {
      return { ok: false, error: '扇形生成失败：请减小间隙或增大直径。', parts: [], warnings, stats: {} };
    }

    // --- 图案裁剪到圆片（或扇形并集）
    const regions = (spec.pattern && spec.pattern.regions) || [];
    const kind = (spec.pattern && spec.pattern.kind) || 'pattern';
    const isBead = kind === 'bead';
    const effMinArea = isBead ? 0.01 : minArea;
    const clipBase = cutByGap ? union(sectors.flatMap((s) => s.solids)) : disc;

    const clipped = [];
    for (const rg of regions) {
      const src = (rg.solids || []).filter(Boolean);
      if (!src.length) continue;
      let solids = intersection(src, clipBase);
      solids = filterTiny(solids, effMinArea);
      if (solids.length) clipped.push({ group: rg.group, color: rg.color, label: rg.label, solids });
    }

    // --- 组装部件
    const parts = [];
    const patternUnion = clipped.length ? union(clipped.flatMap((c) => c.solids)) : [];

    if (mode === 'flat' || mode === 'engrave') {
      for (const sec of sectors) {
        let solids = sec.solids;
        if (patternUnion.length) {
          // 差集后边界会有大量 1μm 级近共线点，earcut 容易漏面 → 先按距离清理一遍
          solids = cleanSimple(difference(solids, patternUnion), 0.005);
        }
        // 图案几乎铺满时会在圆边留下极细残片，按最小面积一并清掉
        solids = isBead ? splitPinches(solids) : dropSpecks(splitPinches(solids), minArea);
        solids = solids.filter((s) => solidArea(s) > Math.max(0.01, effMinArea * 0.5));
        const total = solidsArea(solids);
        if (total < effMinArea) continue;
        let mesh;
        if (mode === 'engrave' && patternUnion.length) {
          // 浅槽：下层保持完整，只有顶层被挖；图案块填在顶层槽里，表面齐平
          const zMid = T - engraveDepth;
          mesh = mergeMeshes(
            meshFromSolids(sec.solids, 0, zMid),
            meshFromSolids(solids, zMid, T)
          );
        } else {
          mesh = meshFromSolids(solids, 0, T);
        }
        parts.push({
          name: 'Sector_' + (sec.index + 1),
          role: 'sector',
          color: PALETTE[sec.index % 4],
          solids,
          z0: 0, z1: T,
          area: total,
          mesh,
        });
      }
    } else {
      for (const sec of sectors) {
        const total = solidsArea(sec.solids);
        const mesh = meshFromSolids(sec.solids, 0, T);
        parts.push({
          name: 'Sector_' + (sec.index + 1),
          role: 'sector',
          color: PALETTE[sec.index % 4],
          solids: sec.solids,
          z0: 0, z1: T,
          area: total,
          mesh,
        });
      }
    }

    // 图案部件
    let patIndex = 0;
    const prefix = kind === 'texture' ? 'Texture' : kind === 'bead' ? 'Bead' : kind === 'text' ? 'Text' : kind === 'color' ? 'ColorLayer' : 'Pattern';
    if (merge) {
      const groups = new Map();
      for (const c of clipped) {
        if (!groups.has(c.group)) groups.set(c.group, { solids: [], color: c.color, label: c.label });
        const g = groups.get(c.group);
        g.solids = g.solids.concat(c.solids);
        if (!g.color && c.color) g.color = c.color;
        if (!g.label && c.label) g.label = c.label;
      }
      let k = 0;
      for (const [, g] of groups) {
        let merged = g.solids.length > 1 ? union(g.solids) : g.solids;
        merged = splitPinches(filterTiny(merged, isBead ? 0.01 : minArea * 0.5));
        if (!isBead) merged = dropSpecks(merged, minArea);
        if (!merged.length) continue;
        let nm;
        if (g.label) nm = g.label;
        else { k++; nm = prefix + '_' + k; }
        const z = mode === 'relief' ? [T + GAPZ, T + GAPZ + reliefH]
          : mode === 'engrave' ? [T - engraveDepth, T] : [0, T];
        parts.push({
          name: nm,
          role: 'pattern',
          color: g.color || null,
          solids: merged,
          z0: z[0], z1: z[1],
          area: solidsArea(merged),
          mesh: meshFromSolids(merged, z[0], z[1]),
          merged: true,
        });
      }
    } else {
      for (const c of clipped) {
        for (const s of splitPinches(c.solids)) {
          const ar = solidArea(s);
          if (ar < minArea) continue;
          patIndex++;
          const z = mode === 'relief' ? [T + GAPZ, T + GAPZ + reliefH]
          : mode === 'engrave' ? [T - engraveDepth, T] : [0, T];
          parts.push({
            name: prefix + '_' + patIndex,
            role: 'pattern',
            color: c.color || null,
            solids: [s],
            z0: z[0], z1: z[1],
            area: ar,
            mesh: meshFromSolids([s], z[0], z[1]),
          });
        }
      }
    }

    // 反转 180°（绕 X 轴）：图案面翻到 Z=0，贴热床打印，翻回来图案仍正读
    if (spec.flipZ) {
      let zTop = 0;
      for (const p of parts) {
        const pos = p.mesh.positions;
        for (let i = 2; i < pos.length; i += 3) if (pos[i] > zTop) zTop = pos[i];
      }
      for (const p of parts) {
        const pos = p.mesh.positions;
        for (let i = 0; i < pos.length; i += 3) {
          pos[i + 1] = -pos[i + 1];
          pos[i + 2] = zTop - pos[i + 2];
        }
        const t = p.z0;
        p.z0 = zTop - p.z1;
        p.z1 = zTop - t;
        p.mesh.indices = p.mesh.indices; // 绕向不变（180° 旋转行列式为 +1）
      }
    }

    // 颜色 + 自检 + 统计
    let tri = 0, bad = 0, area = 0;
    parts.forEach((p, i) => {
      p.index = i;
      if (!p.color) p.color = PALETTE[(i + 1) % PALETTE.length];
      const m = analyzeMesh(p.mesh);
      p.stats = m;
      if (!m.ok) bad++;
      tri += m.triangles;
      area += p.area;
      if (!p.mesh.indices.length) p.empty = true;
    });

    const clean = parts.filter((p) => !p.empty);
    const totalArea = solidsArea(disc);
    const coverage = totalArea > 0 ? area / totalArea : 0;

    if (clean.length > maxParts) {
      warnings.push(`部件数 ${clean.length} 超过上限 ${maxParts}：请开启「按颜色合并」、减少格子数或提高最小面积过滤。`);
    }
    if (bad > 0) warnings.push(`${bad} 个部件网格自检未通过（可能存在破面），建议反馈。`);
    if (coverage < 0.985) warnings.push(`材料覆盖率 ${(coverage * 100).toFixed(1)}%：图案把底板挖空了较多区域，属正常现象。`);

    return {
      ok: clean.length > 0,
      parts: clean,
      warnings,
      stats: {
        partCount: clean.length,
        triangles: tri,
        area: area,
        discArea: totalArea,
        coverage,
        ms: Date.now() - t0,
        meshBad: bad,
      },
    };
  }

  /** 把已生成的部件整体平移到热床中心 */
  function translateParts(parts) {
    return parts;
  }

  return {
    PALETTE,
    SCALE,
    ringArea, solidArea, solidsArea, orient, dedupe, cleanSolid, bboxOfSolids,
    union, intersection, difference, xor, unionRingsEvenOdd, cleanSimple, filterTiny,
    pointInRing, solidsContain, strokeBands,
    circleRing, rectSolid, sectorSolid, discSolid, splitPinches, offset, dropSpecks,
    meshFromSolids, analyzeMesh, repairTJunctions, capTriangles, trapTriangulate,
    buildModel,
    ClipperLib,
  };
});
