/**
 * gen-zcases.js — 穿层定位对照件：同一模型，只改层间抬升量 EPSZ
 * 用法：node tools/gen-zcases.js
 * 产物：out/zcase/z_eps{2,10,20}.3mf（2 层 × 0.2mm，第 1 层中心有方形图案）
 */
const path = require('path');
const fs = require('fs');
const E = require('../js/engine.js');
const W = require('../js/threemf.js');

const OUT = path.join(__dirname, '..', 'out', 'zcase');
fs.mkdirSync(OUT, { recursive: true });

const D = 120, N = 4, TH = 0.2, LAYERS = 2;

function square(cx, cy, w) {
  const h = w / 2;
  return {
    outer: [[cx - h, cy - h], [cx + h, cy - h], [cx + h, cy + h], [cx - h, cy + h]],
    holes: [],
  };
}

async function gen(epsz, name) {
  const parts = [];
  for (let i = 0; i < LAYERS; i++) {
    // 图案放在【上层】（复现报告的穿层破洞场景）；下层纯扇形
    const pattern = i === LAYERS - 1
      ? { kind: 'pattern', regions: [{ group: 0, color: '#c94f7c', solids: [square(0, 0, 46)] }] }
      : null;
    const m = E.buildModel({
      D, N, thickness: TH, gap: 0, hole: 0, mode: 'flat',
      minArea: 0.02, maxParts: 200, mergeByColor: true, pattern,
    });
    if (!m.ok) throw new Error('第 ' + (i + 1) + ' 层构建失败');
    const z0 = i === 0 ? 0 : i * TH + epsz;
    const z1 = (i + 1) * TH;
    const kz = (z1 - z0) / TH;
    for (const p of m.parts) {
      const pos = p.mesh.positions;
      for (let k = 2; k < pos.length; k += 3) pos[k] = z0 + pos[k] * kz;
      p.z0 = z0; p.z1 = z1;
      p.name = 'L' + (i + 1) + '_' + p.name;
      p.extruder = /Pattern/.test(p.name) ? 2 : 1;
      parts.push(p);
    }
  }
  const buf = await W.build3mf(parts, {
    plateCenter: [128, 128], objectName: name, title: name,
  });
  fs.writeFileSync(path.join(OUT, name + '.3mf'), Buffer.from(buf));
  const tris = parts.reduce((a, p) => a + p.stats.triangles, 0);
  const zs = parts.map((p) => p.name + ' z=' + p.z0.toFixed(3) + '..' + p.z1.toFixed(3));
  console.log(name.padEnd(8), 'EPSZ=' + epsz, 'parts', parts.length, 'tris', tris);
  console.log('   ' + zs.join(' | '));
}


/** 浮雕对照件：底板完整 + 图案凸起 0.8mm，验证共面接触是否被消除 */
async function genRelief() {
  const m = E.buildModel({
    D, N, thickness: 0.4, gap: 0, hole: 0, mode: 'relief', reliefHeight: 0.8,
    minArea: 0.02, maxParts: 200, mergeByColor: true,
    pattern: { kind: 'pattern', regions: [{ group: 0, color: '#c94f7c', solids: [square(0, 0, 46)] }] },
  });
  const parts = m.parts.map((p) => Object.assign(p, { extruder: /Pattern/.test(p.name) ? 2 : 1 }));
  const buf = await W.build3mf(parts, { plateCenter: [128, 128], objectName: 'z_relief', title: 'z_relief' });
  fs.writeFileSync(path.join(OUT, 'z_relief.3mf'), Buffer.from(buf));
  console.log('z_relief'.padEnd(8), 'parts', parts.length, 'tris', m.stats.triangles,
    'pattern z=' + parts.find((p) => /Pattern/.test(p.name)).z0.toFixed(3) + '..' + parts.find((p) => /Pattern/.test(p.name)).z1.toFixed(3));
}

(async () => {
  await gen(0.000, 'z_eps0');
  await gen(0.002, 'z_eps2');
  await gen(0.010, 'z_eps10');
  await gen(0.020, 'z_eps20');
  await genRelief();
})().catch((e) => { console.error(e); process.exit(1); });
