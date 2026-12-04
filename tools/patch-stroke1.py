# -*- coding: utf-8 -*-
import io

# ================================================= 1) engine.js：描边带偏移
p = 'js/engine.js'
s = io.open(p, encoding='utf-8').read()

old = """  /** 多边形的等距偏移（正=外扩，负=收缩），用于剔除细到打不出来的碎条 */"""
new = """  /**
   * 描边带：把开放/闭合折线按半宽 halfW 膨胀成「有宽度的填充带」，
   * 用于把 SVG 描边线稿转成可打印的填充轮廓。
   * polylines 与返回环均为原始坐标单位；closed=true 时返回内外两圈（配合 even-odd 成环带）。
   */
  function strokeBands(polylines, halfW, closed) {
    if (!polylines.length || !isFinite(halfW) || Math.abs(halfW) < 1e-9) return [];
    const co = new ClipperLib.ClipperOffset(2, Math.max(0.05, Math.abs(halfW) * 0.1));
    co.AddPaths(polylines.map((p) => p.map((q) => ({ X: q[0], Y: q[1] }))),
      ClipperLib.JoinType.jtRound,
      closed ? ClipperLib.EndType.etClosedLine : ClipperLib.EndType.etOpenRound);
    const out = new ClipperLib.Paths();
    co.Execute(out, halfW);
    return out.map((r) => r.map((q) => [q.X, q.Y])).filter((r) => r.length >= 3);
  }

  /** 多边形的等距偏移（正=外扩，负=收缩），用于剔除细到打不出来的碎条 */"""
assert old in s
s = s.replace(old, new, 1)

# 导出
s = s.replace("""    pointInRing, solidsContain,""",
"""    pointInRing, solidsContain, strokeBands,""")

io.open(p, 'w', encoding='utf-8').write(s)
print('engine ok')

# ================================================= 2) pattern-svg.js：子路径闭合信息 + 描边转换
p = 'js/pattern-svg.js'
s = io.open(p, encoding='utf-8').read()

# 2a) pathToRings 记录闭合标记
old1 = """    const rings = [];
    let cur = null;

    const num = () => parseFloat(tokens[i++]);
    const ensure = () => { if (!cur) { cur = [[x, y]]; rings.push(cur); } };"""
new1 = """    const rings = [];
    const closedFlags = [];
    let cur = null;

    const num = () => parseFloat(tokens[i++]);
    const ensure = () => { if (!cur) { cur = [[x, y]]; rings.push(cur); closedFlags.push(false); } };"""
assert old1 in s
s = s.replace(old1, new1, 1)

old2 = """          cur = [[x, y]]; rings.push(cur);
          sx = x; sy = y;"""
new2 = """          cur = [[x, y]]; rings.push(cur); closedFlags.push(false);
          sx = x; sy = y;"""
assert old2 in s
s = s.replace(old2, new2, 1)

old3 = """        case 'Z': {
          if (cur && cur.length) cur.push([sx, sy]);
          cur = null; x = sx; y = sy;"""
new3 = """        case 'Z': {
          if (cur && cur.length) cur.push([sx, sy]);
          if (closedFlags.length) closedFlags[closedFlags.length - 1] = true;
          cur = null; x = sx; y = sy;"""
assert old3 in s
s = s.replace(old3, new3, 1)

old4 = """    return rings
      .map((r) => r.filter((p, k) => k === 0 || Math.hypot(p[0] - r[k - 1][0], p[1] - r[k - 1][1]) > 1e-9))
      .filter((r) => r.length >= 3);
  }"""
new4 = """    const subs = rings.map((r, i) => ({
      pts: r.filter((p, k) => k === 0 || Math.hypot(p[0] - r[k - 1][0], p[1] - r[k - 1][1]) > 1e-9),
      closed: !!closedFlags[i],
    }));
    return subs;
  }

  /** path d → 闭合环（兼容旧接口，开放子路径隐式闭合） */
  function pathToRings(d) {
    return pathToSubpaths(d).map((sp) => sp.pts).filter((r) => r.length >= 3);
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
        const nums = (el.getAttribute('points') || '').match(/[-+]?[\\d.]+(?:e[-+]?\\d+)?/gi) || [];
        const pts = [];
        for (let i = 0; i + 1 < nums.length; i += 2) pts.push([parseFloat(nums[i]), parseFloat(nums[i + 1])]);
        return pts.length >= 3 ? [{ pts, closed: true }] : [];
      }
      case 'polyline': {
        const nums = (el.getAttribute('points') || '').match(/[-+]?[\\d.]+(?:e[-+]?\\d+)?/gi) || [];
        const pts = [];
        for (let i = 0; i + 1 < nums.length; i += 2) pts.push([parseFloat(nums[i]), parseFloat(nums[i + 1])]);
        return pts.length >= 2 ? [{ pts, closed: false }] : [];
      }
      default:
        return [];
    }
  }"""
assert old4 in s
s = s.replace(old4, new4, 1)

io.open(p, 'w', encoding='utf-8').write(s)
print('svg part1 ok')
