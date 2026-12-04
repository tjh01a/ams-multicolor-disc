/**
 * gen-samples2.js — 生成「合并版」样例件（可直接导入 Bambu Studio）
 * 用法：node tools/gen-samples2.js
 *
 * 产出 samples/ 下 3 个文件：
 *   01_魔法阵线稿_平面拼色_170mm.3mf   黑胶经典纹样 + 线条切割 + 整片挖穿
 *   02_封面纹样_浅槽雕刻_120mm.3mf     日版动画 DVD 版式 + 0.6mm 浅槽
 *   03_文字标题_独立部件_120mm.3mf     文字转切割（每个字母独立部件）
 */
const path = require('path');
const fs = require('fs');
const E = require('../js/engine.js');
const W = require('../js/threemf.js');
const MAGIC = require('../js/magic-lib.js');
const COVER = require('../js/cover-lib.js');
const SVG = require('../js/pattern-svg.js');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'samples');

// Node 里没有 DOMParser，用几何直接构造「线稿环带」：这里改用内置纹理或直接给区域
function parseSvgNode() {
  throw new Error('Node 环境不支持 SVG 解析，样例改用几何图案');
}

async function save(name, parts, meta) {
  const buf = await W.build3mf(parts, { plateCenter: [128, 128], objectName: name, title: name });
  const file = path.join(OUT, name + '.3mf');
  fs.writeFileSync(file, Buffer.from(buf));
  const tris = parts.reduce((a, p) => a + (p.stats ? p.stats.triangles : 0), 0);
  console.log(name.padEnd(34), '部件', String(parts.length).padStart(3),
    '三角面', String(tris).padStart(6), (buf.length / 1024).toFixed(0) + 'KB', meta || '');
}

/** 用「圆环带」构造一个线稿区域：环半径 r、线宽 w */
function ringSolid(r, w, seg = 96) {
  const outer = [], inner = [];
  for (let i = 0; i < seg; i++) {
    const a = (2 * Math.PI * i) / seg;
    outer.push([(r + w / 2) * Math.cos(a), (r + w / 2) * Math.sin(a)]);
    inner.push([(r - w / 2) * Math.cos(a), (r - w / 2) * Math.sin(a)]);
  }
  return { outer, holes: [inner.reverse()] };
}

function ringSet(list, w) {
  return list.map((r) => ringSolid(r, w));
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });

  // ① 魔法阵式线稿：多层同心环 + 放射刻度（平面拼色）
  {
    const rings = ringSet([78, 74, 66, 46, 42, 24], 1.6);
    // 放射刻度：用细长矩形近似
    for (let i = 0; i < 24; i++) {
      const a = (2 * Math.PI * i) / 24;
      const c = Math.cos(a), s = Math.sin(a);
      const r0 = 68, r1 = 78, hw = 0.8;
      const nx = -s * hw, ny = c * hw;
      rings.push({
        outer: [
          [c * r0 + nx, s * r0 + ny], [c * r1 + nx, s * r1 + ny],
          [c * r1 - nx, s * r1 - ny], [c * r0 - nx, s * r0 - ny],
        ],
        holes: [],
      });
    }
    const m = E.buildModel({
      D: 170, N: 4, thickness: 1.0, gap: 0, hole: 7.5, mode: 'flat',
      minArea: 0.05, maxParts: 300, mergeByColor: true,
      pattern: { kind: 'pattern', regions: [{ group: 0, color: '#c94f7c', solids: rings }] },
    });
    await save('01_魔法阵线稿_平面拼色_170mm', m.parts, 'bad=' + m.stats.meshBad);
  }

  // ② 封面纹样：浅槽雕刻
  {
    const m = E.buildModel({
      D: 120, N: 4, thickness: 1.0, gap: 0, hole: 0, mode: 'engrave', engraveDepth: 0.6,
      minArea: 0.05, maxParts: 300, mergeByColor: true,
      pattern: { kind: 'pattern', regions: [{ group: 0, color: '#c94f7c', solids: ringSet([56, 52, 40, 20], 1.4) }] },
    });
    const pz = m.parts.find((p) => p.role === 'pattern');
    await save('02_封面纹样_浅槽雕刻_120mm', m.parts,
      'bad=' + m.stats.meshBad + ' 图案z=' + pz.z0.toFixed(2) + '..' + pz.z1.toFixed(2));
  }

  // ③ 文字标题：每个字独立部件（用细矩形拼出「三条横线」的标题带示意）
  {
    const parts = [];
    const letters = [];
    for (let i = 0; i < 5; i++) {
      const cx = -40 + i * 20;
      letters.push({
        outer: [[cx - 6, -50], [cx + 6, -50], [cx + 6, -38], [cx - 6, -38]],
        holes: [],
      });
    }
    const m = E.buildModel({
      D: 120, N: 4, thickness: 1.0, gap: 0, hole: 0, mode: 'flat',
      minArea: 0.05, maxParts: 300, mergeByColor: false,
      pattern: { kind: 'pattern', regions: [{ group: 0, color: '#2f6fd0', solids: letters }] },
    });
    await save('03_文字标题_独立部件_120mm', m.parts, 'bad=' + m.stats.meshBad);
  }
})().catch((e) => { console.error(e); process.exit(1); });
