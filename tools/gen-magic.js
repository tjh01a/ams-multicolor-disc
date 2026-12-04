const fs = require('fs');
const E = require(require('path').join(__dirname, '..', 'js', 'engine.js'));
const T = require(require('path').join(__dirname, '..', 'js', 'textures.js'));
const W = require(require('path').join(__dirname, '..', 'js', 'threemf.js'));
(async () => {
  fs.mkdirSync('out', { recursive: true });
  for (const id of ['magic5', 'magic8']) {
    const regions = T.build(id, { width: 1.5 }, 30);
    const m = E.buildModel({
      D: 60, N: 4, thickness: 1, gap: 0, hole: 0, minArea: 0.5, maxParts: 200,
      mergeByColor: true, pattern: { kind: 'texture', regions },
    });
    const parts = m.parts.map((p) => ({ name: p.name, mesh: p.mesh, extruder: 1 }));
    const buf = await W.build3mf(parts, { plateCenter: [128, 128], objectName: 'Magic_' + id });
    fs.writeFileSync('out/magic_' + id + '.3mf', Buffer.from(buf));
    console.log(id, m.parts.length, '部件', (buf.length / 1024).toFixed(0) + 'KB');
  }
})();
