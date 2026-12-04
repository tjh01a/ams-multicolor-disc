const E = require(require('path').join(__dirname, '..', 'js', 'engine.js'));
const T = require(require('path').join(__dirname, '..', 'js', 'textures.js'));

for (const id of ['magic5', 'magic6', 'magic8', 'runes']) {
  const regions = T.build(id, { width: 1.5 }, 30);
  const total = E.solidsArea(regions.flatMap((r) => r.solids));
  const u = E.union(regions.flatMap((r) => r.solids));
  const ua = E.solidsArea(u);
  const overlap = total > ua + 0.5;
  console.log(
    id.padEnd(8),
    'regions', String(regions.length).padStart(3),
    '面积', total.toFixed(1),
    '并集', ua.toFixed(1),
    overlap ? '!! 有重叠' : '无重叠'
  );
  const m = E.buildModel({
    D: 60, N: 4, thickness: 1, gap: 0, hole: 0, minArea: 0.5, maxParts: 200,
    mergeByColor: true, pattern: { kind: 'texture', regions },
  });
  console.log('        parts', m.parts.length, m.parts.map((p) => p.name).join(','),
    '| bad', m.stats.meshBad, '| cov', (m.stats.coverage * 100).toFixed(1) + '%');
}
