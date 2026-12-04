/**
 * geom-test.js — 几何内核回归测试（Node 直接跑：node tools/geom-test.js）
 * 覆盖：参数边界 / 7 种纹理 / 合并开关 / 浮雕模式 / 网格自检
 */
const E = require('../js/engine.js');
const T = require('../js/textures.js');

let fail = 0;
let count = 0;

function check(label, params) {
  count++;
  const m = E.buildModel(Object.assign({ minArea: 0.5, maxParts: 200 }, params));
  const pinch = m.parts.reduce((a, p) => a + p.stats.nonManifold, 0);
  const bad = m.stats.meshBad;
  const ok = m.ok && bad === 0;
  if (!ok) fail++;
  console.log(
    label.padEnd(28),
    'parts', String(m.parts.length).padStart(3),
    'tris', String(m.stats.triangles).padStart(6),
    'bad', bad,
    'pinch', pinch,
    'cov', (m.stats.coverage * 100).toFixed(1) + '%',
    ok ? '' : '  <-- 失败'
  );
  return m;
}

console.log('--- 参数边界 ---');
check('D=10 N=1', { D: 10, N: 1, thickness: 0.4, gap: 0, hole: 0 });
check('D=10 N=12', { D: 10, N: 12, thickness: 0.4, gap: 0.05, hole: 0 });
check('D=300 N=8 hole60', { D: 300, N: 8, thickness: 5, gap: 0.2, hole: 60 });
check('T=0.2', { D: 60, N: 4, thickness: 0.2, gap: 0.2, hole: 0 });
check('gap=0.9', { D: 60, N: 4, thickness: 1, gap: 0.9, hole: 0 });
check('hole=40', { D: 60, N: 4, thickness: 1, gap: 0.1, hole: 40 });
check('N=2 start=45', { D: 60, N: 2, thickness: 1, gap: 0.1, hole: 0, startAngle: 45 });
check('N=4 gap=0', { D: 60, N: 4, thickness: 1, gap: 0, hole: 0 });

console.log('--- 内置纹理 ---');
for (const id of ['chess', 'rings', 'stripes', 'honeycomb', 'waves', 'grid', 'dots']) {
  const regions = T.build(id, T.defaults(id), 30);
  const base = {
    D: 60, N: 4, thickness: 1, gap: 0.1, hole: 0,
    pattern: { kind: 'texture', regions },
  };
  const a = check('纹理 ' + id + ' 合并', Object.assign({ mergeByColor: true }, base));
  const b = check('纹理 ' + id + ' 拆分', Object.assign({ mergeByColor: false }, base));
  if (id === 'chess' && b.parts.length !== 16) { console.log('  !! 棋盘格应为 16 个部件'); fail++; }
  if (id === 'rings' && a.parts.length !== 3) { console.log('  !! 三环应为 3 个部件'); fail++; }
}

console.log('--- 浮雕 ---');
check('浮雕 chess', {
  D: 60, N: 4, thickness: 1, gap: 0.1, hole: 0, mode: 'relief', reliefHeight: 0.8,
  mergeByColor: true, pattern: { kind: 'texture', regions: T.build('chess', { n: 4 }, 30) },
});

console.log('--- 部件数上限 ---');
const many = E.buildModel({
  D: 60, N: 4, thickness: 1, gap: 0.1, hole: 0, minArea: 0.5, maxParts: 50, mergeByColor: false,
  pattern: { kind: 'texture', regions: T.build('dots', { spacing: 5, diameter: 2.5 }, 30) },
});
if (!many.warnings.some((w) => w.indexOf('超过上限') >= 0)) { console.log('  !! 未给出超限提示'); fail++; }
else console.log('超限提示 OK：', many.warnings[0]);

console.log('');
console.log(fail === 0 ? `全部通过（${count} 组）` : `失败 ${fail} 组`);
process.exit(fail === 0 ? 0 : 1);
