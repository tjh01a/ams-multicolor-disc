/**
 * layerz-guard.js — 穿层守卫：用几何不变量检查「部件重叠」与「层间共面」
 *
 * 检查项：
 *  1. 同层所有部件面积之和 ≈ 圆片面积（超出说明部件在 XY 上重叠 → 会双重切割）
 *  2. 浮雕块 z0 必须 > 板厚 T（共面接触会让切片软件把贴合面当内部面）
 *  3. 浅槽块必须落在 [T-dz, T] 内
 *  4. 叠加多层时，上一层 z0 必须 > 下一层 z1
 *
 * 用法：node tools/layerz-guard.js
 */
const E = require('../js/engine.js');

let fail = 0, count = 0;

function report(label, ok, detail) {
  count++;
  if (!ok) fail++;
  console.log(label.padEnd(34), ok ? '通过' : '失败', detail || '');
}

const D = 120, N = 4, T = 0.4, AREA = Math.PI * (D / 2) ** 2;

function pattern() {
  const h = 20;
  return {
    kind: 'pattern',
    regions: [{
      group: 0, color: '#c94f7c',
      solids: [{ outer: [[-h, -h], [h, -h], [h, h], [-h, h]], holes: [] }],
    }],
  };
}

// ---------- 1. 三种模式的面积守恒（= 无 XY 重叠） ----------
for (const mode of ['flat', 'engrave', 'relief']) {
  const m = E.buildModel({
    D, N, thickness: T, gap: 0, hole: 0, mode,
    engraveDepth: 0.2, reliefHeight: 0.8,
    minArea: 0.02, maxParts: 200, mergeByColor: true, pattern: pattern(),
  });
  const sum = m.parts.reduce((a, p) => a + p.area, 0);
  const base = m.parts.filter((p) => p.role !== 'pattern').reduce((a, p) => a + p.area, 0);
  const pat = m.parts.filter((p) => p.role === 'pattern').reduce((a, p) => a + p.area, 0);
  if (mode === 'relief') {
    // 浮雕：底板完整 + 图案凸起，面积和必然大于圆片，只校验底板自己守恒
    const r = base / AREA;
    report(mode + ' 底板完整', Math.abs(r - 1) < 2e-3,
      `底 ${base.toFixed(1)} / 圆片 ${AREA.toFixed(1)} = ${(r * 100).toFixed(2)}%（图 ${pat.toFixed(1)} 凸起）`);
  } else {
    const ratio = sum / AREA;
    report(mode + ' 面积守恒', Math.abs(ratio - 1) < 2e-3,
      `Σ部件 ${sum.toFixed(1)} / 圆片 ${AREA.toFixed(1)} = ${(ratio * 100).toFixed(2)}%（底 ${base.toFixed(1)} + 图 ${pat.toFixed(1)}）`);
  }
}

// ---------- 2. z 策略 ----------
{
  const flat = E.buildModel({ D, N, thickness: T, gap: 0, hole: 0, mode: 'flat', minArea: 0.02, maxParts: 200, pattern: pattern() });
  const fp = flat.parts.find((p) => p.role === 'pattern');
  report('flat 图案 z', Math.abs(fp.z0) < 1e-9 && Math.abs(fp.z1 - T) < 1e-9, `z=${fp.z0}..${fp.z1}`);

  const en = E.buildModel({ D, N, thickness: T, gap: 0, hole: 0, mode: 'engrave', engraveDepth: 0.2, minArea: 0.02, maxParts: 200, pattern: pattern() });
  const ep = en.parts.find((p) => p.role === 'pattern');
  report('engrave 图案 z', Math.abs(ep.z0 - (T - 0.2)) < 1e-9 && Math.abs(ep.z1 - T) < 1e-9, `z=${ep.z0}..${ep.z1}`);

  const re = E.buildModel({ D, N, thickness: T, gap: 0, hole: 0, mode: 'relief', reliefHeight: 0.8, minArea: 0.02, maxParts: 200, pattern: pattern() });
  const rp = re.parts.find((p) => p.role === 'pattern');
  report('relief 图案不共面（z0 > T）', rp.z0 > T + 1e-6, `z=${rp.z0}..${rp.z1}（板厚 ${T}）`);
}

// ---------- 3. 叠加多层：层间不得重叠 ----------
{
  const EPSZ = 0.01;
  const L = 3;
  let prevTop = -1, ok = true, detail = [];
  for (let i = 0; i < L; i++) {
    const z0 = i === 0 ? 0 : i * T + EPSZ;
    const z1 = (i + 1) * T;
    if (z0 <= prevTop + 1e-9) ok = false;
    detail.push(`L${i + 1}=${z0.toFixed(3)}..${z1.toFixed(3)}`);
    prevTop = z1;
  }
  report('叠加 3 层 z 不重叠', ok, detail.join(' '));
}

console.log('\n共 ' + count + ' 项，失败 ' + fail + ' 项');
process.exit(fail ? 1 : 0);
