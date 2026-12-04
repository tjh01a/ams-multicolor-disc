# -*- coding: utf-8 -*-
import io

p = 'js/pattern-svg.js'
s = io.open(p, encoding='utf-8').read()

# ================================================= walk()：支持描边形状
old = """    const groups = new Map(); // color -> solids[]
    let shapeCount = 0, skipped = 0;
    const INHERIT_KEYS = ['fill'];"""
new = """    const groups = new Map(); // color -> solids[]
    let shapeCount = 0, skipped = 0;
    const INHERIT_KEYS = ['fill', 'stroke', 'stroke-width'];"""
assert old in s
s = s.replace(old, new, 1)

old2 = """      const st = styleMap(el);
      const fillRaw = el.getAttribute('fill') || st.fill || inherited.fill || '#000000';
      const color = normColor(fillRaw);
      if (!color) return;
      if (String(fillRaw).indexOf('url(') === 0) warnings.push('检测到渐变/图案填充，已按单色处理。');

      let rings = shapeRings(el);
      if (!rings.length) return;"""
new2 = """      const st = styleMap(el);
      const fillRaw = el.getAttribute('fill') || st.fill || inherited.fill;
      const strokeRaw = el.getAttribute('stroke') || st.stroke || inherited.stroke;
      const fillNone = !fillRaw || fillRaw === 'none';
      const strokeColor = strokeRaw && strokeRaw !== 'none' ? normColor(strokeRaw) : null;
      const color = fillNone
        ? strokeColor
        : (normColor(fillRaw) || strokeColor);
      if (!color) return;
      if (String(fillRaw).indexOf('url(') === 0) warnings.push('检测到渐变/图案填充，已按单色处理。');

      let rings;
      if (fillNone && strokeColor) {
        // 描边线稿：把线条膨胀成有宽度的填充带（这就是「沿线条切割」的刀路）
        const swRaw = el.getAttribute('stroke-width') || st['stroke-width'] || inherited['stroke-width'] || '1';
        let sw = parseFloat(swRaw);
        if (!isFinite(sw) || sw <= 0) sw = 1;
        if (minWidthUnits && sw < minWidthUnits) {
          sw = minWidthUnits;
          thinWarned = thinWarned || (warnings.push('部分线条过细，已自动加粗到可打印宽度（约 0.35mm）') && false) || true;
        }
        const strokes = shapeStrokes(el);
        rings = [];
        for (const sl of strokes) {
          if (!sl.pts || sl.pts.length < 2) continue;
          if (sl.closed) {
            // 闭合线：内外两圈，even-odd 生成环带
            rings.push.apply(rings, E.strokeBands([sl.pts], sw / 2, true));
          } else {
            rings.push.apply(rings, E.strokeBands([sl.pts], sw / 2, false));
          }
        }
        if (!rings.length) return;
      } else {
        rings = shapeRings(el);
        if (!rings.length) return;
      }"""
assert old2 in s
s = s.replace(old2, new2, 1)

# ================================================= parse(text, opts)：可打印宽度换算
old3 = """  function parse(text) {
    const warnings = [];
    if (typeof DOMParser === 'undefined') {
      return { ok: false, error: '当前环境不支持 SVG 解析', regions: [], warnings };
    }
    const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
    if (doc.querySelector('parsererror')) {
      return { ok: false, error: 'SVG 文件解析失败，可能不是有效的 SVG', regions: [], warnings };
    }

    const svg = doc.documentElement;
    if (!svg || svg.tagName.toLowerCase() !== 'svg') {
      return { ok: false, error: '根节点不是 <svg>', regions: [], warnings };
    }"""
new3 = """  function parse(text, opts) {
    const warnings = [];
    opts = opts || {};
    let minWidthUnits = 0;
    if (typeof DOMParser === 'undefined') {
      return { ok: false, error: '当前环境不支持 SVG 解析', regions: [], warnings };
    }
    const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
    if (doc.querySelector('parsererror')) {
      return { ok: false, error: 'SVG 文件解析失败，可能不是有效的 SVG', regions: [], warnings };
    }

    const svg = doc.documentElement;
    if (!svg || svg.tagName.toLowerCase() !== 'svg') {
      return { ok: false, error: '根节点不是 <svg>', regions: [], warnings };
    }

    // 把「最小可打印线宽 0.35mm」换算成 SVG 单位，过细的线条会被加粗
    if (opts.targetSpan) {
      let span = 0;
      const vb = (svg.getAttribute('viewBox') || '').trim().split(/[\\s,]+/).map(parseFloat);
      if (vb.length === 4 && isFinite(vb[2]) && isFinite(vb[3])) span = Math.max(vb[2], vb[3]);
      if (!span) span = Math.max(parseFloat(svg.getAttribute('width')) || 0, parseFloat(svg.getAttribute('height')) || 0);
      if (span > 0) minWidthUnits = 0.35 / (opts.targetSpan / span);
    }
    let thinWarned = false;"""
assert old3 in s
s = s.replace(old3, new3, 1)

# 导出更新
s = s.replace("""  return { parse, pathToRings, parseTransform, normColor, _mul: mul, _applyM: applyM };""",
"""  return { parse, pathToRings, pathToSubpaths, parseTransform, normColor, _mul: mul, _applyM: applyM };""")

io.open(p, 'w', encoding='utf-8').write(s)
print('svg part2 ok')
