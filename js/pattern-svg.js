/*!
 * pattern-svg.js — SVG 图案解析：把 <path>/<circle>/<rect>/<polygon> 等转成 2D 多边形区域
 * 同一填充色的所有图形归为一组（group），供「按颜色合并」使用。
 */
(function (root, factory) {
  'use strict';
  const api = factory(root);
  root.MD = root.MD || {};
  root.MD.SvgPattern = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis, function (root) {
  'use strict';

  const E = root.MD && root.MD.Engine ? root.MD.Engine
    : (typeof require === 'function' ? require('./engine.js') : null);

  const NAMED = {
    black: '#000000', white: '#ffffff', red: '#ff0000', green: '#008000', blue: '#0000ff',
    yellow: '#ffff00', orange: '#ffa500', purple: '#800080', gray: '#808080', grey: '#808080',
    silver: '#c0c0c0', maroon: '#800000', navy: '#000080', teal: '#008080', lime: '#00ff00',
    aqua: '#00ffff', cyan: '#00ffff', magenta: '#ff00ff', fuchsia: '#ff00ff', brown: '#a52a2a',
    pink: '#ffc0cb', gold: '#ffd700', darkgray: '#a9a9a9', darkgrey: '#a9a9a9', lightgray: '#d3d3d3',
    lightgrey: '#d3d3d3', beige: '#f5f5dc', ivory: '#fffff0', khaki: '#f0e68c',
  };

  function normColor(c) {
    if (!c) return '#000000';
    c = String(c).trim().toLowerCase();
    if (!c || c === 'none' || c === 'transparent' || c === 'inherit' || c === 'currentcolor') return null;
    if (c.indexOf('url(') === 0) return '#888888';
    if (c.charAt(0) === '#') {
      let h = c.slice(1);
      if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
      if (/^[0-9a-f]{6}$/.test(h)) return '#' + h;
      return '#000000';
    }
    if (c.indexOf('rgb') === 0) {
      const m = c.match(/([\d.]+%?)[,\s]+([\d.]+%?)[,\s]+([\d.]+%?)/);
      if (m) {
        const to = (v) => Math.round(v.indexOf('%') >= 0 ? (parseFloat(v) * 255) / 100 : parseFloat(v));
        const hex = (v) => Math.max(0, Math.min(255, to(v))).toString(16).padStart(2, '0');
        return '#' + hex(m[1]) + hex(m[2]) + hex(m[3]);
      }
      return '#000000';
    }
    if (NAMED[c]) return NAMED[c];
    return c;
  }

  // ---------------------------------------------------------------- 变换矩阵
  const IDENT = [1, 0, 0, 1, 0, 0];

  function mul(m, n) {
    return [
      m[0] * n[0] + m[2] * n[1],
      m[1] * n[0] + m[3] * n[1],
      m[0] * n[2] + m[2] * n[3],
      m[1] * n[2] + m[3] * n[3],
      m[0] * n[4] + m[2] * n[5] + m[4],
      m[1] * n[4] + m[3] * n[5] + m[5],
    ];
  }

  function applyM(m, p) {
    return [m[0] * p[0] + m[2] * p[1] + m[4], m[1] * p[0] + m[3] * p[1] + m[5]];
  }

  function parseTransform(str) {
    if (!str) return IDENT;
    let m = IDENT;
    const re = /(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)/g;
    let g;
    while ((g = re.exec(str))) {
      const args = (g[2].match(/[-+]?[\d.]+(?:e[-+]?\d+)?/gi) || []).map(Number);
      let t = IDENT;
      switch (g[1]) {
        case 'matrix':
          if (args.length >= 6) t = args.slice(0, 6);
          break;
        case 'translate':
          t = [1, 0, 0, 1, args[0] || 0, args[1] || 0];
          break;
        case 'scale': {
          const sx = args[0] == null ? 1 : args[0];
          t = [sx, 0, 0, args[1] == null ? sx : args[1], 0, 0];
          break;
        }
        case 'rotate': {
          const a = ((args[0] || 0) * Math.PI) / 180;
          const cs = Math.cos(a), sn = Math.sin(a);
          t = [cs, sn, -sn, cs, 0, 0];
          if (args.length >= 3) {
            t = mul(mul([1, 0, 0, 1, args[1], args[2]], t), [1, 0, 0, 1, -args[1], -args[2]]);
          }
          break;
        }
        case 'skewX':
          t = [1, 0, Math.tan(((args[0] || 0) * Math.PI) / 180), 1, 0, 0];
          break;
        case 'skewY':
          t = [1, Math.tan(((args[0] || 0) * Math.PI) / 180), 0, 1, 0, 0];
          break;
        default:
          break;
      }
      m = mul(m, t);
    }
    return m;
  }

  // ---------------------------------------------------------------- path 解析
  function cubic(p0, p1, p2, p3, n) {
    const out = [];
    for (let i = 1; i <= n; i++) {
      const t = i / n, u = 1 - t;
      out.push([
        u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
        u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1],
      ]);
    }
    return out;
  }

  function quad(p0, p1, p2, n) {
    const out = [];
    for (let i = 1; i <= n; i++) {
      const t = i / n, u = 1 - t;
      out.push([
        u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0],
        u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1],
      ]);
    }
    return out;
  }

  function arcTo(p0, rx, ry, rotDeg, largeArc, sweep, p1) {
    if (rx === 0 || ry === 0) return [p1];
    rx = Math.abs(rx); ry = Math.abs(ry);
    const phi = (rotDeg * Math.PI) / 180;
    const cosP = Math.cos(phi), sinP = Math.sin(phi);
    const dx = (p0[0] - p1[0]) / 2, dy = (p0[1] - p1[1]) / 2;
    const x1p = cosP * dx + sinP * dy;
    const y1p = -sinP * dx + cosP * dy;
    const lambda = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
    if (lambda > 1) { const s = Math.sqrt(lambda); rx *= s; ry *= s; }
    const sign = largeArc === sweep ? -1 : 1;
    const num = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p;
    const den = rx * rx * y1p * y1p + ry * ry * x1p * x1p;
    const coef = sign * Math.sqrt(Math.max(0, num / den));
    const cxp = (coef * rx * y1p) / ry;
    const cyp = (-coef * ry * x1p) / rx;
    const cx = cosP * cxp - sinP * cyp + (p0[0] + p1[0]) / 2;
    const cy = sinP * cxp + cosP * cyp + (p0[1] + p1[1]) / 2;
    const ang = (ux, uy, vx, vy) => {
      const dot = ux * vx + uy * vy;
      const len = Math.hypot(ux, uy) * Math.hypot(vx, vy) || 1;
      let a = Math.acos(Math.max(-1, Math.min(1, dot / len)));
      if (ux * vy - uy * vx < 0) a = -a;
      return a;
    };
    const theta1 = ang(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
    let dTheta = ang((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
    if (!sweep && dTheta > 0) dTheta -= Math.PI * 2;
    if (sweep && dTheta < 0) dTheta += Math.PI * 2;
    const n = Math.max(2, Math.ceil((Math.abs(dTheta) * 180) / Math.PI / 6));
    const out = [];
    for (let i = 1; i <= n; i++) {
      const t = theta1 + (dTheta * i) / n;
      out.push([
        cx + rx * Math.cos(t) * cosP - ry * Math.sin(t) * sinP,
        cy + rx * Math.cos(t) * sinP + ry * Math.sin(t) * cosP,
      ]);
    }
    return out;
  }

  /** 把 path 的 d 解析成若干子路径（pts + 是否闭合） */
  function pathToSubpaths(d) {
    const tokens = String(d).match(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g);
    if (!tokens) return [];
    let i = 0;
    let cmd = '';
    let x = 0, y = 0, sx = 0, sy = 0;
    let pcx = null, pcy = null, pqx = null, pqy = null; // 上一段控制点
    const rings = [];
    const closedFlags = [];
    let cur = null;

    const num = () => parseFloat(tokens[i++]);
    const ensure = () => { if (!cur) { cur = [[x, y]]; rings.push(cur); closedFlags.push(false); } };

    while (i < tokens.length) {
      const i0 = i;                       // D01：防止 Z 等不消费 token 的命令造成死循环
      const tk = tokens[i];
      if (/^[a-zA-Z]$/.test(tk)) { cmd = tk; i++; }
      else if (!cmd) { i++; continue; }

      const rel = cmd === cmd.toLowerCase();
      const C = cmd.toUpperCase();
      let consumed = true;

      switch (C) {
        case 'M': {
          const nx = num(), ny = num();
          x = rel ? x + nx : nx; y = rel ? y + ny : ny;
          cur = [[x, y]]; rings.push(cur); closedFlags.push(false);
          sx = x; sy = y;
          cmd = rel ? 'l' : 'L';
          pcx = pcy = pqx = pqy = null;
          break;
        }
        case 'L': {
          const nx = num(), ny = num();
          x = rel ? x + nx : nx; y = rel ? y + ny : ny;
          ensure(); cur.push([x, y]);
          pcx = pcy = pqx = pqy = null;
          break;
        }
        case 'H': {
          const nx = num();
          x = rel ? x + nx : nx;
          ensure(); cur.push([x, y]);
          pcx = pcy = pqx = pqy = null;
          break;
        }
        case 'V': {
          const ny = num();
          y = rel ? y + ny : ny;
          ensure(); cur.push([x, y]);
          pcx = pcy = pqx = pqy = null;
          break;
        }
        case 'C': {
          const c1x = rel ? x + num() : num();
          const c1y = rel ? y + num() : num();
          const c2x = rel ? x + num() : num();
          const c2y = rel ? y + num() : num();
          const ex = rel ? x + num() : num();
          const ey = rel ? y + num() : num();
          ensure();
          const pts = cubic([x, y], [c1x, c1y], [c2x, c2y], [ex, ey], 20);
          for (const p of pts) cur.push(p);
          pcx = c2x; pcy = c2y; x = ex; y = ey; pqx = pqy = null;
          break;
        }
        case 'S': {
          const c2x = rel ? x + num() : num();
          const c2y = rel ? y + num() : num();
          const ex = rel ? x + num() : num();
          const ey = rel ? y + num() : num();
          const c1x = pcx == null ? x : 2 * x - pcx;
          const c1y = pcy == null ? y : 2 * y - pcy;
          ensure();
          const pts = cubic([x, y], [c1x, c1y], [c2x, c2y], [ex, ey], 20);
          for (const p of pts) cur.push(p);
          pcx = c2x; pcy = c2y; x = ex; y = ey; pqx = pqy = null;
          break;
        }
        case 'Q': {
          const c1x = rel ? x + num() : num();
          const c1y = rel ? y + num() : num();
          const ex = rel ? x + num() : num();
          const ey = rel ? y + num() : num();
          ensure();
          const pts = quad([x, y], [c1x, c1y], [ex, ey], 16);
          for (const p of pts) cur.push(p);
          pqx = c1x; pqy = c1y; x = ex; y = ey; pcx = pcy = null;
          break;
        }
        case 'T': {
          const ex = rel ? x + num() : num();
          const ey = rel ? y + num() : num();
          const c1x = pqx == null ? x : 2 * x - pqx;
          const c1y = pqy == null ? y : 2 * y - pqy;
          ensure();
          const pts = quad([x, y], [c1x, c1y], [ex, ey], 16);
          for (const p of pts) cur.push(p);
          pqx = c1x; pqy = c1y; x = ex; y = ey; pcx = pcy = null;
          break;
        }
        case 'A': {
          const rx = num(), ry = num(), rot = num();
          const laf = num() ? 1 : 0, sw = num() ? 1 : 0;
          const ex = rel ? x + num() : num();
          const ey = rel ? y + num() : num();
          ensure();
          const pts = arcTo([x, y], rx, ry, rot, laf, sw, [ex, ey]);
          for (const p of pts) cur.push(p);
          x = ex; y = ey; pcx = pcy = pqx = pqy = null;
          break;
        }
        case 'Z': {
          if (cur && cur.length) cur.push([sx, sy]);
          if (closedFlags.length) closedFlags[closedFlags.length - 1] = true;
          cur = null; x = sx; y = sy;
          pcx = pcy = pqx = pqy = null;
          break;
        }
        default:
          consumed = false;
      }
      if (!consumed) i++;
      if (i === i0) i++;                  // D01：Z 后紧跟数字也能继续推进
    }

    const subs = rings.map((r, i) => ({
      pts: r.filter((p, k) => k === 0 || Math.hypot(p[0] - r[k - 1][0], p[1] - r[k - 1][1]) > 1e-9),
      closed: !!closedFlags[i],
    }));
    return subs;
  }

  /** path d → 闭合环（兼容旧接口，开放子路径隐式闭合） */
  function pathToRings(d) {
    return pathToSubpaths(d).map((sp) => sp.pts).filter((r) => r.length >= 3);
  }

  /** 按最小间距抽稀折线（描边偏移前用，能显著减少三角面） */
  function thinPolyline(pts, minDist) {
    if (!pts || pts.length < 3 || !(minDist > 0)) return pts;
    const out = [pts[0]];
    for (let i = 1; i < pts.length - 1; i++) {
      const p = pts[i], q = out[out.length - 1];
      if (Math.hypot(p[0] - q[0], p[1] - q[1]) >= minDist) out.push(p);
    }
    out.push(pts[pts.length - 1]);
    return out;
  }

  /** 图元的描边中心线：{ pts, closed } 数组 */
  function shapeStrokes(el) {
    const tag = el.tagName.toLowerCase();
    const g = (n, d) => {
      const v = parseFloat(el.getAttribute(n));
      return isFinite(v) ? v : d;
    };
    switch (tag) {
      case 'path':
        return pathToSubpaths(el.getAttribute('d') || '');
      case 'rect': {
        const rx = g('rx', 0), ry = g('ry', rx);
        return roundedRect(g('x', 0), g('y', 0), g('width', 0), g('height', 0), rx || ry, ry || rx)
          .map((r) => ({ pts: r, closed: true }));
      }
      case 'circle': {
        const r = g('r', 0);
        return r > 0 ? [{ pts: circlePts(g('cx', 0), g('cy', 0), r, r), closed: true }] : [];
      }
      case 'ellipse':
        return [{ pts: circlePts(g('cx', 0), g('cy', 0), g('rx', 0), g('ry', 0)), closed: true }];
      case 'polygon': {
        const nums = (el.getAttribute('points') || '').match(/[-+]?[\d.]+(?:e[-+]?\d+)?/gi) || [];
        const pts = [];
        for (let i = 0; i + 1 < nums.length; i += 2) pts.push([parseFloat(nums[i]), parseFloat(nums[i + 1])]);
        return pts.length >= 3 ? [{ pts, closed: true }] : [];
      }
      case 'polyline': {
        const nums = (el.getAttribute('points') || '').match(/[-+]?[\d.]+(?:e[-+]?\d+)?/gi) || [];
        const pts = [];
        for (let i = 0; i + 1 < nums.length; i += 2) pts.push([parseFloat(nums[i]), parseFloat(nums[i + 1])]);
        return pts.length >= 2 ? [{ pts, closed: false }] : [];
      }
      default:
        return [];
    }
  }

  // ---------------------------------------------------------------- 图元 → 环
  function circlePts(cx, cy, rx, ry) {
    const n = 96;
    const out = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      out.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]);
    }
    return out;
  }

  function roundedRect(x, y, w, h, rx, ry) {
    rx = Math.min(rx, Math.abs(w) / 2);
    ry = Math.min(ry, Math.abs(h) / 2);
    if (!rx && !ry) return [[[x, y], [x + w, y], [x + w, y + h], [x, y + h]]];
    const k = 8;
    const corners = [
      [x + w - rx, y + ry, -Math.PI / 2, 0],
      [x + w - rx, y + h - ry, 0, Math.PI / 2],
      [x + rx, y + h - ry, Math.PI / 2, Math.PI],
      [x + rx, y + ry, Math.PI, Math.PI * 1.5],
    ];
    const pts = [];
    for (const [ccx, ccy, a0, a1] of corners) {
      for (let i = 0; i <= k; i++) {
        const a = a0 + ((a1 - a0) * i) / k;
        pts.push([ccx + Math.cos(a) * rx, ccy + Math.sin(a) * ry]);
      }
    }
    return [pts];
  }

  function shapeRings(el) {
    const tag = el.tagName.toLowerCase();
    const g = (n, d) => {
      const v = parseFloat(el.getAttribute(n));
      return isFinite(v) ? v : d;
    };
    switch (tag) {
      case 'path':
        return pathToRings(el.getAttribute('d') || '');
      case 'rect': {
        const rx = g('rx', 0), ry = g('ry', rx);
        return roundedRect(g('x', 0), g('y', 0), g('width', 0), g('height', 0), rx || ry, ry || rx);
      }
      case 'circle': {
        const r = g('r', 0);
        return r > 0 ? [circlePts(g('cx', 0), g('cy', 0), r, r)] : [];
      }
      case 'ellipse':
        return [circlePts(g('cx', 0), g('cy', 0), g('rx', 0), g('ry', 0))];
      case 'polygon':
      case 'polyline': {
        const nums = (el.getAttribute('points') || '').match(/[-+]?[\d.]+(?:e[-+]?\d+)?/gi) || [];
        const pts = [];
        for (let i = 0; i + 1 < nums.length; i += 2) pts.push([parseFloat(nums[i]), parseFloat(nums[i + 1])]);
        return pts.length >= 3 ? [pts] : [];
      }
      default:
        return [];
    }
  }

  function styleMap(el) {
    const out = {};
    const s = el.getAttribute && el.getAttribute('style');
    if (s) {
      for (const part of s.split(';')) {
        const i = part.indexOf(':');
        if (i > 0) out[part.slice(0, i).trim().toLowerCase()] = part.slice(i + 1).trim();
      }
    }
    return out;
  }

  // 【P2 已删除】旧的「按颜色分组 + 后画压先画」parse() 入口。
  // 新语义见 js/cut-core.js：所有可见几何一律转成「刀路」，不按颜色分组。

  // ------------------------------------------------------------ 文字 → 切割区域（B5）
  /**
   * 把 <text> 渲染成像素掩膜再矢量化。
   * 浏览器无法把字体轮廓导出成路径（没有字体表解析），所以走栅格：
   * 封面标题丢掉等于封面作废，宁可边界略糙也要保住。
   */
  function svgDataUrl(t) {
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(t);
  }

  function rasterizeSVG(t, w, h) {
    return new Promise((resolve) => {
      if (typeof document === 'undefined' || typeof Image === 'undefined') { resolve(null); return; }
      const img = new Image();
      img.onload = () => {
        try {
          const cv = document.createElement('canvas');
          cv.width = w; cv.height = h;
          const ctx = cv.getContext('2d', { willReadFrequently: true });
          ctx.clearRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          resolve(ctx.getImageData(0, 0, w, h));
        } catch (e) { resolve(null); }
      };
      img.onerror = () => resolve(null);
      img.src = svgDataUrl(t);
    });
  }

  /** 只保留 text 及其祖先分组的副本（defs/style 原样保留，否则渐变与样式会失效） */
  function textOnlyDoc(svg) {
    const clone = svg.cloneNode(true);
    const keep = (el) => {
      const t = el.tagName ? el.tagName.toLowerCase() : '';
      if (t === 'text') return true;
      if (t === 'defs' || t === 'style' || t === 'title' || t === 'desc') return true;
      return Array.from(el.children || []).some(keep);
    };
    const prune = (el) => {
      const t = el.tagName ? el.tagName.toLowerCase() : '';
      if (t === 'defs' || t === 'style') return;
      for (const c of Array.from(el.children || [])) {
        if (keep(c)) prune(c); else c.remove();
      }
    };
    prune(clone);
    return clone;
  }

  /** 二值掩膜的边界追踪：把每个像素块的外轮廓串成闭环（像素坐标） */
  function traceBinary(mask, w, h) {
    const at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : mask[y * w + x]);
    const edges = new Map();
    const add = (x0, y0, x1, y1) => {
      const k = x0 + ',' + y0;
      let arr = edges.get(k);
      if (!arr) { arr = []; edges.set(k, arr); }
      arr.push([x1, y1]);
    };
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (!at(x, y)) continue;
        if (!at(x, y - 1)) add(x, y, x + 1, y);
        if (!at(x + 1, y)) add(x + 1, y, x + 1, y + 1);
        if (!at(x, y + 1)) add(x + 1, y + 1, x, y + 1);
        if (!at(x - 1, y)) add(x, y + 1, x, y);
      }
    }
    const loops = [];
    for (const [k0, arr0] of edges) {
      while (arr0.length) {
        const loop = [];
        let key = k0, guard = 0, closed = false;
        while (guard++ < 2000000) {
          const arr = edges.get(key);
          if (!arr || !arr.length) break;
          const parts = key.split(',');
          loop.push([Number(parts[0]), Number(parts[1])]);
          const nxt = arr.shift();
          key = nxt[0] + ',' + nxt[1];
          if (key === k0) { closed = true; break; }
        }
        if (closed && loop.length >= 3) loops.push(loop);
      }
    }
    return loops;
  }

  function rdpOpen(pts, eps) {
    if (pts.length < 4) return pts;
    const keep = new Uint8Array(pts.length);
    keep[0] = 1; keep[pts.length - 1] = 1;
    const stack = [[0, pts.length - 1]];
    while (stack.length) {
      const seg = stack.pop();
      const i0 = seg[0], i1 = seg[1];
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

  function rdpClosed(loop, eps) {
    let far = 0, farD = -1;
    for (let i = 1; i < loop.length; i++) {
      const d = Math.hypot(loop[i][0] - loop[0][0], loop[i][1] - loop[0][1]);
      if (d > farD) { farD = d; far = i; }
    }
    const a = rdpOpen(loop.slice(0, far + 1), eps);
    const b = rdpOpen(loop.slice(far).concat([loop[0]]), eps);
    return a.concat(b.slice(1, -1));
  }

  /** 把整份 SVG 里的文字转成实心区域；返回 { solids, count } 或 null */
  async function textToSolids(text, opts) {
    if (typeof DOMParser === 'undefined' || typeof document === 'undefined') return null;
    let doc;
    try { doc = new DOMParser().parseFromString(text, 'image/svg+xml'); } catch (e) { return null; }
    if (!doc || doc.querySelector('parsererror')) return null;
    const svg = doc.documentElement;
    const texts = svg.querySelectorAll ? svg.querySelectorAll('text') : [];
    if (!texts.length) return null;

    let vbX = 0, vbY = 0, vbW = 0, vbH = 0;
    const vb = (svg.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(parseFloat);
    if (vb.length === 4 && vb.every((v) => isFinite(v))) {
      vbX = vb[0]; vbY = vb[1]; vbW = vb[2]; vbH = vb[3];
    }
    if (!(vbW > 0 && vbH > 0)) {
      vbW = parseFloat(svg.getAttribute('width')) || 0;
      vbH = parseFloat(svg.getAttribute('height')) || 0;
    }
    if (!(vbW > 0 && vbH > 0)) return null;

    const RES = Math.max(600, Math.min(1800, opts.textRes || 1400));
    const k = RES / Math.max(vbW, vbH);
    const w = Math.max(2, Math.round(vbW * k));
    const h = Math.max(2, Math.round(vbH * k));

    const tdoc = textOnlyDoc(svg);
    tdoc.setAttribute('width', String(vbW));
    tdoc.setAttribute('height', String(vbH));
    if (!tdoc.getAttribute('xmlns')) tdoc.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    let xml;
    try { xml = new XMLSerializer().serializeToString(tdoc); } catch (e) { return null; }

    const img = await rasterizeSVG(xml, w, h);
    if (!img) return null;

    const mask = new Uint8Array(w * h);
    let count = 0;
    for (let i = 0, p = 0; i < mask.length; i++, p += 4) {
      if (img.data[p + 3] >= 96) { mask[i] = 1; count++; }
    }
    if (count < 8) return null;

    const loops = traceBinary(mask, w, h);
    if (!loops.length) return null;
    const eps = 0.9;
    const rings = [];
    for (const lp of loops) {
      const sm = rdpClosed(lp, eps);
      if (sm.length < 3) continue;
      rings.push(sm.map((q) => [vbX + q[0] / k, vbY + q[1] / k]));
    }
    if (!rings.length) return null;
    const solids = E.unionRingsEvenOdd(rings);
    if (!solids.length) return null;
    return { solids, count: texts.length };
  }

  // 【P2 已删除】parseWithText()。文字改由 cut-core.js 的 extraPathsSVG 走刀路。

  // pathToSubpaths / shapeStrokes / shapeRings / thinPolyline / styleMap 是纯几何工具，
  // 新切割内核 cut-core.js 复用它们提取「刀路」与文字轮廓。
  return {
    textToSolids, pathToRings, pathToSubpaths, parseTransform,
    shapeStrokes, shapeRings, thinPolyline, styleMap, normColor,
    _mul: mul, _applyM: applyM,
  };
});
