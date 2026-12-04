/**
 * cut-test.js — 新线条切割内核几何回归（Node 直接跑：node tools/cut-test.js）
 *
 * 核心断言：
 *   1) 面积守恒  Σ分区 + Σ切割带 = 圆片面积（误差 < 0.5%）
 *   2) 闭合性    交叉刀路融合后，分区数 == 理论值（多/少都说明有断口或碎片）
 *   3) 拓扑      每个部件 meshBad=0 / openEdges=0 / nonManifold=0
 *   4) 降噪      短枝与重描线被合并，复杂图案不炸三角面
 */
const C = require('../js/cut-core.js');
const E = require('../js/engine.js');

let fail = 0, count = 0;
function ok(cond, label, extra) {
  count++;
  if (!cond) fail++;
  console.log((cond ? '  通过  ' : '  失败  ') + label + (extra ? '   ' + extra : ''));
  return cond;
}

function circle(cx, cy, r, n) {
  n = n || 96;
  const pts = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  return { pts, closed: true };
}
function star(cx, cy, r1, r2, spikes) {
  const pts = [];
  for (let i = 0; i < spikes * 2; i++) {
    const a = (i / (spikes * 2)) * Math.PI * 2 - Math.PI / 2;
    const r = i % 2 ? r2 : r1;
    pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  return { pts, closed: true };
}
function line(x0, y0, x1, y1) { return { pts: [[x0, y0], [x1, y1]], closed: false }; }

function run(label, paths, opts) {
  opts = opts || {};
  const D = opts.D || 60;
  const hole = opts.hole || 0;
  const slot = opts.slot || 0.6;
  const disc = E.discSolid(D / 2, hole / 2);
  const simp = C.simplifyPaths(paths, slot, opts.detail || 'standard');
  const built = C.buildBands(simp.paths, slot);
  const part = C.partition(disc, built.bands, { slotMM: slot, minCellMM2: opts.minCellMM2 });
  const made = C.partsFromCells(part.cells, part.bands, {
    thickness: 0.4, z0: 0, lineSplit: !!opts.lineSplit,
  });
  const err = Math.abs(part.stats.coverage - 1) * 100;
  const detail = 'cells ' + part.stats.cellCount +
    ' parts ' + made.stats.partCount +
    ' tris ' + made.stats.triangles +
    ' 守恒 ' + (part.stats.coverage * 100).toFixed(3) + '%' +
    ' bad ' + made.stats.meshBad +
    ' open ' + made.stats.openEdges +
    ' nm ' + made.stats.nonManifold;
  console.log('\n[' + label + ']  ' + detail);

  ok(made.stats.meshBad === 0, label + ' · 部件网格自检', 'bad=' + made.stats.meshBad);
  ok(made.stats.openEdges === 0, label + ' · 无开放边', 'open=' + made.stats.openEdges);
  ok(made.stats.nonManifold === 0, label + ' · 无非流形边', 'nm=' + made.stats.nonManifold);
  ok(err < 0.5, label + ' · 面积守恒 <0.5%', '误差=' + err.toFixed(4) + '%');
  ok(made.parts.length === part.stats.cellCount + 1 ||
     (opts.lineSplit && made.parts.length > part.stats.cellCount),
     label + ' · 每分区一个部件 + 线条部件');
  return { part, made, simp, err, detail };
}

console.log('=== cut-core 几何回归 ===');

// 1) 一个闭合圆环：应把圆片分成「环内 / 环外」两块，且线条不断口
let r = run('单圆环', [circle(0, 0, 15)]);
ok(r.part.stats.cellCount === 2, '单圆环 · 分区数 = 2（闭合无断口）', '实际 ' + r.part.stats.cellCount);

// 2) 同心双环：3 块
r = run('同心双环', [circle(0, 0, 10), circle(0, 0, 20)]);
ok(r.part.stats.cellCount === 3, '同心双环 · 分区数 = 3', '实际 ' + r.part.stats.cellCount);

// 3) 十字交叉：4 块（旧管线会在交叉处断口 → 少于/多于 4 块）
r = run('十字交叉', [line(-40, 0, 40, 0), line(0, -40, 0, 40)]);
ok(r.part.stats.cellCount === 4, '十字交叉 · 分区数 = 4（交叉融合无断口）', '实际 ' + r.part.stats.cellCount);

// 4) 圆 + 十字：环内 4 块 + 环外 4 块
r = run('圆环+十字', [circle(0, 0, 15), line(-40, 0, 40, 0), line(0, -40, 0, 40)]);
ok(r.part.stats.cellCount === 8, '圆环+十字 · 分区数 = 8', '实际 ' + r.part.stats.cellCount);

// 5) 中心孔：面积守恒仍以带孔圆片为基准
r = run('中心孔 Ø7.5', [circle(0, 0, 15)], { hole: 7.5 });
ok(r.part.stats.cellCount === 2, '中心孔 · 分区数 = 2', '实际 ' + r.part.stats.cellCount);

// 6) 微小分区必须被吸收而不是丢弃（丢弃 = 破洞）
r = run('微小分区吸收', [circle(0, 0, 15)], { minCellMM2: 1200 });
ok(r.part.stats.tinyAbsorbed > 0, '微小分区 · 已吸收进线条带', '吸收 ' + r.part.stats.tinyAbsorbed);

// 7) 复杂魔法阵：外环 + 内环 + 星 + 8 条放射线（模拟 B1 图鉴密度）
const magic = [circle(0, 0, 27, 128), circle(0, 0, 22, 128), star(0, 0, 18, 9, 8)];
for (let i = 0; i < 8; i++) {
  const a = (i / 8) * Math.PI * 2;
  magic.push(line(Math.cos(a) * 6, Math.sin(a) * 6, Math.cos(a) * 22, Math.sin(a) * 22));
}
r = run('复杂魔法阵', magic);
ok(r.made.stats.triangles < 50000, '复杂魔法阵 · 三角面 < 5 万', '实际 ' + r.made.stats.triangles);
ok(r.part.stats.cellCount >= 8, '复杂魔法阵 · 分区数合理', '实际 ' + r.part.stats.cellCount);

// 8) 线条拆分成多部件（C 开关）
r = run('线条拆分开关', [circle(0, 0, 15), circle(28, 0, 5)], { lineSplit: true, D: 80 });
ok(r.made.parts.filter((p) => p.role === 'line').length >= 2,
   '线条拆分开关 · 产出多个 Line_N 部件',
   '实际 ' + r.made.parts.filter((p) => p.role === 'line').length);

// 9) 拓扑降噪：重描线应被合并
const dup = [circle(0, 0, 15), circle(0, 0, 15.05), line(-25, 25, -24.6, 25)];
const s = C.simplifyPaths(dup, 0.6, 'standard');
ok(s.dupDropped > 0, '拓扑降噪 · 近重复圆被合并', '合并 ' + s.dupDropped);
ok(s.shortDropped > 0, '拓扑降噪 · 孤立短枝被删除', '删除 ' + s.shortDropped);

// 10) 稳定编号：同一图案换槽宽，Cell_01 的重心应落在大体相同方位
function firstCentroid(paths, slot) {
  const disc = E.discSolid(30, 0);
  const built = C.buildBands(C.simplifyPaths(paths, slot, 'standard').paths, slot);
  const part = C.partition(disc, built.bands, { slotMM: slot });
  return C.solidCentroid(part.cells[0]);
}
const c1 = firstCentroid([circle(0, 0, 15)], 0.5);
const c2 = firstCentroid([circle(0, 0, 15)], 0.9);
ok(Math.hypot(c1[0] - c2[0], c1[1] - c2[1]) < 3,
   '稳定编号 · 改槽宽不导致分区顺序错乱',
   '(' + c1.map((v) => v.toFixed(1)) + ') → (' + c2.map((v) => v.toFixed(1)) + ')');

console.log('\n' + (fail === 0 ? '全部通过（' + count + ' 项）' : '失败 ' + fail + ' 项 / 共 ' + count + ' 项'));
process.exit(fail === 0 ? 0 : 1);
