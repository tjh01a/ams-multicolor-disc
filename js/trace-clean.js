/*!
 * trace-clean.js — 位图矢量化 SVG 输入净化
 *
 * Vector Magic / potrace / Illustrator 描摹输出不是「一张线稿」：
 *   · 一层白纸（覆盖整个画布）
 *   · 每一级抗锯齿灰度各一个填充层
 *   · 一条 <path> 里塞几十个子路径
 * 原样喂给切割内核，会把**每一条色阶边界**都当成切线，切成满屏 <1mm² 的碎片。
 *
 * 借鉴 vinyl-engine 的 out/clean_trace.py 与 app/lib/logo.ts（只读参考，代码自行实现）：
 *   ① 丢覆盖 ≥90% 画布的纸/边框
 *   ② 丢亮度 ≥ LIGHT_LUMA 的浅色抗锯齿层
 *   ③ 按 M 拆复合子路径（避免跨形状直线弦；仅绝对命令可拆）
 *   ④ 丢小于喷嘴能表达的斑点
 *   ⑤ 合并几乎重合的相邻轮廓（抗锯齿边缘的双线）
 *
 * 只对「看起来像描摹输出」的文件生效；手绘线稿原样放行。
 */
(function (root) {
  'use strict';
  const TRACE_MIN_PATHS = 16;     // 少于这个数当作手绘
  const LIGHT_LUMA = 200;         // ≥ 视为纸/高光，不是墨
  const COVER = 0.9;              // bbox 占画布 ≥90% 视为边框

  const PRESET = {
    loose: { luma: 225, minFeatureMM: 0.35, mergeNear: false },
    standard: { luma: LIGHT_LUMA, minFeatureMM: 0.6, mergeNear: true },
    strict: { luma: 170, minFeatureMM: 1.0, mergeNear: true },
  };

  function luma(hex) {
    let c = String(hex || '').trim().replace(/^#/, '');
    if (c.length === 3) c = c[0] + c[0] + c[1] + c[1] + c[2] + c[2];
    // D15：兼容 rgb()/rgba() 与常见命名色，避免浅色纸层被当黑墨保留
    const rgb = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(String(hex || ''));
    if (rgb) return 0.299 * +rgb[1] + 0.587 * +rgb[2] + 0.114 * +rgb[3];
    const named = { white: 255, black: 0, transparent: 255, none: 255,
      silver: 192, gray: 128, grey: 128, lightgray: 211, lightgrey: 211 };
    const nm = named[String(hex).trim().toLowerCase()];
    if (nm != null) return nm;
    if (!/^[0-9a-f]{6}$/i.test(c)) return 128;
    return 0.299 * parseInt(c.slice(0, 2), 16) +
      0.587 * parseInt(c.slice(2, 4), 16) + 0.114 * parseInt(c.slice(4, 6), 16);
  }
  function stripDecl(text) {
    // D15：DOCTYPE 可能含内部子集 [ ... ]，非贪婪正则会只删到第一个 >
    return String(text || '')
      .replace(/<\?xml[\s\S]*?\?>/gi, '')
      .replace(/<!DOCTYPE(?:[^>"]|"[^"]*")*>/gi, '');
  }
  function hasRelative(d) { return /[mlhvcsqta]/.test(String(d || '')); }
  function nums(d) {
    return (String(d).match(/[+-]?(?:\d*\.\d+|\d+\.?)(?:[eE][+-]?\d+)?/g) || []).map(Number);
  }
  function bboxOfD(d) {
    const a = nums(d);
    if (a.length < 4) return null;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i + 1 < a.length; i += 2) {
      if (a[i] < x0) x0 = a[i]; if (a[i] > x1) x1 = a[i];
      if (a[i + 1] < y0) y0 = a[i + 1]; if (a[i + 1] > y1) y1 = a[i + 1];
    }
    if (!isFinite(x0)) return null;
    return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
  }
  function splitM(d) {
    // D14：紧凑写法 M10,20 后面没有空白，旧的 lookahead 匹配不到
    return String(d).split(/(?=[Mm]\s*[+-]?[\d.])/).map((s) => s.trim())
      .filter((s) => /^[Mm]/.test(s));
  }

  /** @returns {ok, svg, isTrace, report} */
  function clean(text, opts) {
    opts = opts || {};
    const report = {
      isTrace: false, total: 0, droppedLight: 0, droppedFrame: 0,
      droppedTiny: 0, split: 0, merged: 0, kept: 0,
    };
    const passthrough = () => ({ ok: true, svg: String(text || ''), isTrace: false, report });
    if (opts.enabled === false) return passthrough();
    if (typeof DOMParser === 'undefined') return passthrough();

    const src = stripDecl(text);
    let doc;
    try {
      doc = new DOMParser().parseFromString(src, 'image/svg+xml');
      if (!doc || doc.querySelector('parsererror') || !doc.documentElement) return passthrough();
    } catch (e) { return passthrough(); }

    const svgEl = doc.documentElement;
    const vbRaw = svgEl.getAttribute('viewBox');
    const vb = vbRaw ? vbRaw.split(/[\s,]+/).map(Number) : [];
    const vw = (vb.length === 4 && vb[2] > 0) ? vb[2] : (parseFloat(svgEl.getAttribute('width')) || 0);
    const vh = (vb.length === 4 && vb[3] > 0) ? vb[3] : (parseFloat(svgEl.getAttribute('height')) || 0);

    const els = Array.from(doc.querySelectorAll('path,rect,circle,ellipse,polygon,polyline'));
    const paths = Array.from(doc.querySelectorAll('path'));
    report.total = els.length;
    const strokeCount = els.filter((el) => {
      const s = el.getAttribute('stroke');
      return s && s !== 'none';
    }).length;
    // 判定：很多填充形状、几乎没有描边 → 位图描摹
    const isTrace = paths.length >= TRACE_MIN_PATHS && strokeCount <= paths.length * 0.1;
    report.isTrace = isTrace;
    if (!isTrace) return passthrough();

    const strength = PRESET[opts.strength] || PRESET.standard;
    const spanMM = opts.targetSpanMM || 136;
    const scaleSVG = Math.max(vw, vh, 1) / Math.max(spanMM, 1);
    const minFeatSVG = (opts.minFeatureMM == null ? strength.minFeatureMM : opts.minFeatureMM) * scaleSVG;

    const kept = [];
    const seen = [];
    for (const el of paths) {
      const fill = el.getAttribute('fill') || '#000000';
      if (fill === 'none') continue;
      if (luma(fill) >= strength.luma) { report.droppedLight++; continue; }
      const d = el.getAttribute('d') || '';
      if (!d.trim()) continue;
      // 相对命令拆开会让后续子路径坐标错乱，保持整条
      const subs = hasRelative(d) ? [d] : splitM(d);
      if (subs.length > 1) report.split++;
      for (const one of subs) {
        const bb = bboxOfD(one);
        if (!bb) continue;
        if (vw > 0 && vh > 0 && bb.w >= vw * COVER && bb.h >= vh * COVER) {
          report.droppedFrame++; continue;
        }
        if (Math.hypot(bb.w, bb.h) < minFeatSVG) { report.droppedTiny++; continue; }
        if (strength.mergeNear) {
          // 抗锯齿边缘常留下两条几乎重合的轮廓；重合就只留一条
          const dup = seen.find((q) =>
            Math.abs(q.cx - bb.cx) < bb.w * 0.06 + 1 &&
            Math.abs(q.cy - bb.cy) < bb.h * 0.06 + 1 &&
            Math.abs(q.w - bb.w) < bb.w * 0.06 + 1 &&
            Math.abs(q.h - bb.h) < bb.h * 0.06 + 1);
          if (dup) { report.merged++; continue; }
          seen.push(bb);
        }
        // D15：祖先 <g transform> 不能丢，否则净化后几何整体错位
        const tf = [];
        let anc = el.parentNode;
        while (anc && anc.getAttribute) {
          const at = anc.getAttribute('transform');
          if (at) tf.unshift(at);
          anc = anc.parentNode;
        }
        kept.push('<path d="' + one.replace(/"/g, '&quot;') + '" fill="' + fill + '"' +
          (tf.length ? ' transform="' + tf.join(' ') + '"' : '') + '/>');
      }
    }
    report.kept = kept.length;
    if (!kept.length) return { ok: false, svg: src, isTrace: true, report, error: '净化后没有可用墨线' };
    const vbOut = vbRaw || ('0 0 ' + vw + ' ' + vh);
    const out = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="' + vbOut + '">' + kept.join('') + '</svg>';
    return { ok: true, svg: out, isTrace: true, report };
  }

  const api = { clean, luma, bboxOfD, splitM, PRESET };
  root.MD = root.MD || {};
  root.MD.TraceClean = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
