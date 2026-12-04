/*!
 * pattern-raster.js — PNG/JPG 图案矢量化：颜色量化 → 掩膜 → 等值线追踪 → 简化
 * 输出与 SVG 图案一致的结构（regions[{group,color,solids}]），后续统一走 engine 裁剪。
 */
(function (root, factory) {
  'use strict';
  const api = factory(root);
  root.MD = root.MD || {};
  root.MD.RasterPattern = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis, function (root) {
  'use strict';

  const E = root.MD && root.MD.Engine ? root.MD.Engine
    : (typeof require === 'function' ? require('./engine.js') : null);

  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  // ------------------------------------------------------------ 调色板（直方图聚类）
  /**
   * 先按 5bit 精度统计颜色直方图，再「贪心合并相近色 + k-means 精修」。
   * 比纯中位切分稳：不会把红色切成好几份而把蓝色吃掉。
   */
  function quantize(pixels, kMax) {
    const bins = new Map();
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i + 3] < 128) continue;
      const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
      const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
      let e = bins.get(key);
      if (!e) { e = { r: 0, g: 0, b: 0, n: 0 }; bins.set(key, e); }
      e.r += r; e.g += g; e.b += b; e.n++;
    }
    const list = [];
    for (const e of bins.values()) list.push({ r: e.r / e.n, g: e.g / e.n, b: e.b / e.n, n: e.n });
    if (!list.length) return { palette: [] };
    list.sort((a, b) => b.n - a.n);

    // kMax<=0：先粗聚类估一下「真实颜色数」，避免把抗锯齿过渡色也当成独立颜色
    if (!kMax || kMax <= 0) {
      const coarse = [];
      const total = list.reduce((a, c) => a + c.n, 0);
      for (const c of list) {
        if (c.n / total < 0.004) continue;
        let hit = -1;
        for (let i = 0; i < coarse.length; i++) {
          const k = coarse[i];
          const d = (c.r - k.r) ** 2 + (c.g - k.g) ** 2 + (c.b - k.b) ** 2;
          if (d < 28 * 28) { hit = i; break; }
        }
        if (hit < 0) coarse.push({ r: c.r, g: c.g, b: c.b });
      }
      kMax = Math.max(2, Math.min(8, coarse.length || 2));
    }

    const TOL2 = 15 * 15;
    const clusters = [];
    for (const c of list) {
      let best = -1, bd = TOL2;
      for (let i = 0; i < clusters.length; i++) {
        const k = clusters[i];
        const d = (c.r - k.r) ** 2 + (c.g - k.g) ** 2 + (c.b - k.b) ** 2;
        if (d < bd) { bd = d; best = i; }
      }
      if (best >= 0) {
        const k = clusters[best];
        const n = k.n + c.n;
        k.r = (k.r * k.n + c.r * c.n) / n;
        k.g = (k.g * k.n + c.g * c.n) / n;
        k.b = (k.b * k.n + c.b * c.n) / n;
        k.n = n;
      } else if (clusters.length < kMax) {
        clusters.push({ r: c.r, g: c.g, b: c.b, n: c.n });
      } else {
        let nb = 0, nd = Infinity;
        for (let i = 0; i < clusters.length; i++) {
          const k = clusters[i];
          const d = (c.r - k.r) ** 2 + (c.g - k.g) ** 2 + (c.b - k.b) ** 2;
          if (d < nd) { nd = d; nb = i; }
        }
        const k = clusters[nb];
        const n = k.n + c.n;
        k.r = (k.r * k.n + c.r * c.n) / n;
        k.g = (k.g * k.n + c.g * c.n) / n;
        k.b = (k.b * k.n + c.b * c.n) / n;
        k.n = n;
      }
    }

    // k-means 精修（在直方图桶上迭代，代价很低）
    for (let iter = 0; iter < 5; iter++) {
      const acc = clusters.map(() => ({ r: 0, g: 0, b: 0, n: 0 }));
      for (const c of list) {
        let bi = 0, bd = Infinity;
        for (let i = 0; i < clusters.length; i++) {
          const k = clusters[i];
          const d = (c.r - k.r) ** 2 + (c.g - k.g) ** 2 + (c.b - k.b) ** 2;
          if (d < bd) { bd = d; bi = i; }
        }
        const a = acc[bi];
        a.r += c.r * c.n; a.g += c.g * c.n; a.b += c.b * c.n; a.n += c.n;
      }
      let changed = false;
      for (let i = 0; i < clusters.length; i++) {
        const a = acc[i];
        if (!a.n) continue;
        const nr = a.r / a.n, ng = a.g / a.n, nb = a.b / a.n;
        if (Math.abs(nr - clusters[i].r) > 0.5 || Math.abs(ng - clusters[i].g) > 0.5) changed = true;
        clusters[i].r = nr; clusters[i].g = ng; clusters[i].b = nb; clusters[i].n = a.n;
      }
      if (!changed) break;
    }

    const palette = clusters
      .filter((c) => c.n > 0)
      .sort((a, b) => b.n - a.n)
      .map((c) => [Math.round(c.r), Math.round(c.g), Math.round(c.b)]);
    return { palette, k: palette.length };
  }

  function hex(c) {
    return '#' + c.map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('');
  }

  // ------------------------------------------------------------ 轮廓追踪
  /**
   * 沿像素边界追踪（整数格点），得到精确的直角多边形轮廓。
   * 每条有向边保持「填充在右侧」，因此外环与孔环方向自动相反。
   */
  function traceMask(mask, w, h) {
    const at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : mask[y * w + x]);
    const out = new Map(); // "x,y" -> [[x,y], ...]
    const add = (x0, y0, x1, y1) => {
      const k = x0 + ',' + y0;
      let arr = out.get(k);
      if (!arr) { arr = []; out.set(k, arr); }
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
    for (const [k0, arr0] of out) {
      while (arr0.length) {
        const loop = [];
        let key = k0;
        let guard = 0, closed = false;
        while (guard++ < 4000000) {
          const arr = out.get(key);
          if (!arr || !arr.length) break;
          const [x, y] = key.split(',').map(Number);
          loop.push([x, y]);
          const nxt = arr.shift();
          key = nxt[0] + ',' + nxt[1];
          if (key === k0) { closed = true; break; }
        }
        if (closed && loop.length >= 3) loops.push(loop);
      }
    }
    return loops;
  }

  // ------------------------------------------------------------ RDP 简化
  function rdp(points, eps) {
    if (points.length < 4) return points;
    const keep = new Uint8Array(points.length);
    keep[0] = 1; keep[points.length - 1] = 1;
    const stack = [[0, points.length - 1]];
    while (stack.length) {
      const [i0, i1] = stack.pop();
      const a = points[i0], b = points[i1];
      const dx = b[0] - a[0], dy = b[1] - a[1];
      const len = Math.hypot(dx, dy) || 1e-12;
      let maxD = -1, maxI = -1;
      for (let i = i0 + 1; i < i1; i++) {
        const p = points[i];
        const d = Math.abs((p[0] - a[0]) * dy - (p[1] - a[1]) * dx) / len;
        if (d > maxD) { maxD = d; maxI = i; }
      }
      if (maxD > eps && maxI > 0) {
        keep[maxI] = 1;
        stack.push([i0, maxI], [maxI, i1]);
      }
    }
    const out = [];
    for (let i = 0; i < points.length; i++) if (keep[i]) out.push(points[i]);
    return out;
  }

  function simplifyLoop(loop, eps) {
    // 闭合环：先找离起点最远的点切成两段分别简化
    let far = 0, farD = -1;
    for (let i = 1; i < loop.length; i++) {
      const d = Math.hypot(loop[i][0] - loop[0][0], loop[i][1] - loop[0][1]);
      if (d > farD) { farD = d; far = i; }
    }
    const a = rdp(loop.slice(0, far + 1), eps);
    const b = rdp(loop.slice(far).concat([loop[0]]), eps);
    return a.concat(b.slice(1, -1));
  }

  // ------------------------------------------------------------ 主流程
  /**
   * opts: {resolution, colors, simplify}
   */
  function vectorize(imageData, opts) {
    opts = opts || {};
    const w = imageData.width, h = imageData.height;
    const data = imageData.data;
    const kMax = opts.colors ? clamp(opts.colors, 2, 8) : 0;
    const { palette } = quantize(data, kMax);
    if (!palette.length) return { ok: false, error: '图片没有可用像素（可能全透明）', regions: [] };

    const labels = new Int16Array(w * h).fill(-1);
    for (let i = 0, p = 0; i < data.length; i += 4, p++) {
      if (data[i + 3] < 128) continue;
      const r = data[i], g = data[i + 1], b = data[i + 2];
      let best = 0, bd = Infinity;
      for (let c = 0; c < palette.length; c++) {
        const pc = palette[c];
        const d = (r - pc[0]) ** 2 * 0.3 + (g - pc[1]) ** 2 * 0.59 + (b - pc[2]) ** 2 * 0.11;
        if (d < bd) { bd = d; best = c; }
      }
      labels[p] = best;
    }

    const eps = opts.simplify == null ? 0.85 : opts.simplify;
    const regions = [];
    const totalPix = w * h;
    for (let c = 0; c < palette.length; c++) {
      const mask = new Uint8Array(totalPix);
      let count = 0;
      for (let p = 0; p < totalPix; p++) if (labels[p] === c) { mask[p] = 1; count++; }
      if (count < 8) continue;

      const loops = traceMask(mask, w, h);
      if (!loops.length) continue;
      const rings = [];
      for (const loop of loops) {
        const simp = simplifyLoop(loop, eps);
        if (simp.length < 3) continue;
        // 转成居中、Y 轴向上的坐标（单位：像素）
        rings.push(simp.map((p) => [p[0] - w / 2, h / 2 - p[1]]));
      }
      if (!rings.length) continue;
      let solids = E.unionRingsEvenOdd(rings);
      solids = E.cleanSimple(solids, 0.05);
      solids = solids.filter((s) => E.solidArea(s) >= 2.0); // 小于 2 px² 的碎片
      if (!solids.length) continue;
      regions.push({ group: regions.length, color: hex(palette[c]), solids });
    }

    if (!regions.length) {
      return { ok: false, error: '矢量化失败：图片可能是纯色或对比度太低', regions: [] };
    }
    const bbox = E.bboxOfSolids(regions.flatMap((r) => r.solids));
    return { ok: true, regions, bbox, palette: palette.map(hex) };
  }

  /** 从 File/Blob 读图并矢量化 */
  async function fromFile(file, opts) {
    opts = opts || {};
    const url = await new Promise((res, rej) => {
      const fr = new FileReader();
      fr.onload = () => res(fr.result);
      fr.onerror = () => rej(new Error('读取文件失败'));
      fr.readAsDataURL(file);
    });
    const img = await new Promise((res, rej) => {
      const im = new Image();
      im.onload = () => res(im);
      im.onerror = () => rej(new Error('图片解码失败'));
      im.src = url;
    });
    const maxSide = clamp(opts.resolution || 240, 64, 512);
    const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
    const w = Math.max(4, Math.round(img.width * scale));
    const h = Math.max(4, Math.round(img.height * scale));
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h);
    const out = vectorize(data, opts);
    out.size = { w, h };
    return out;
  }

  return { vectorize, fromFile, quantize, traceMask, _rdp: rdp, simplifyLoop };
});
