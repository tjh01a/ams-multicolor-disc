/*!
 * threemf.js — 生成「一个对象 + 多个独立部件」的 3MF（Bambu Studio 可逐部件指派耗材）
 * 同时提供 STL ZIP 备选导出。
 */
(function (root, factory) {
  'use strict';
  const api = factory(root);
  root.MD = root.MD || {};
  root.MD.ThreeMF = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis, function (root) {
  'use strict';

  const JSZip = root.JSZip ||
    (typeof require === 'function' ? require('./vendor/jszip.min.js') : null);

  function num(n) {
    if (!isFinite(n)) n = 0;
    let s = n.toFixed(4);
    if (s.indexOf('.') >= 0) s = s.replace(/0+$/, '').replace(/\.$/, '');
    if (s === '-0') s = '0';
    return s;
  }

  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  /**
   * parts: [{name, mesh:{positions,indices}, extruder}]
   * opts: {title, plateCenter:[x,y], objectName}
   */
  function buildFiles(parts, opts) {
    opts = opts || {};
    const pc0 = Number(opts.plateCenter && opts.plateCenter[0]);
    const pc1 = Number(opts.plateCenter && opts.plateCenter[1]);
    const cx = isFinite(pc0) ? pc0 : 0;   // D35：字符串/0 都归一为有限数
    const cy = isFinite(pc1) ? pc1 : 0;
    const objectName = opts.objectName || 'Multicolor_Disc';

    const xml = [];
    xml.push('<?xml version="1.0" encoding="UTF-8"?>');
    xml.push('<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">');
    xml.push(' <metadata name="Application">AMS Multicolor Disc Maker 1.0</metadata>');
    xml.push(' <metadata name="Title">' + esc(opts.title || objectName) + '</metadata>');
    xml.push(' <metadata name="Designer">AMS Multicolor Disc Maker</metadata>');
    xml.push(' <metadata name="Description">One object with multiple printable parts for AMS multi-color printing.</metadata>');
    xml.push(' <resources>');

    parts.forEach((p, i) => {
      const oid = i + 2;
      const pos = p.mesh.positions, idx = p.mesh.indices;
      xml.push('  <object id="' + oid + '" type="model">');
      xml.push('   <mesh>');
      xml.push('    <vertices>');
      for (let v = 0; v < pos.length; v += 3) {
        xml.push('     <vertex x="' + num(pos[v]) + '" y="' + num(pos[v + 1]) + '" z="' + num(pos[v + 2]) + '" />');
      }
      xml.push('    </vertices>');
      xml.push('    <triangles>');
      for (let t = 0; t < idx.length; t += 3) {
        xml.push('     <triangle v1="' + idx[t] + '" v2="' + idx[t + 1] + '" v3="' + idx[t + 2] + '" />');
      }
      xml.push('    </triangles>');
      xml.push('   </mesh>');
      xml.push('  </object>');
    });

    // 父对象：仅由 components 组成 → Bambu Studio 里显示为「一个对象 + 多个部件」
    xml.push('  <object id="1" type="model">');
    xml.push('   <components>');
    parts.forEach((p, i) => {
      xml.push('    <component objectid="' + (i + 2) + '" transform="1 0 0 0 1 0 0 0 1 0 0 0" />');
    });
    xml.push('   </components>');
    xml.push('  </object>');
    xml.push(' </resources>');
    xml.push(' <build>');
    xml.push('  <item objectid="1" transform="1 0 0 0 1 0 0 0 1 ' + num(cx) + ' ' + num(cy) + ' 0" printable="1" />');
    xml.push(' </build>');
    xml.push('</model>');

    // model_settings.config：对象名 + 每个部件的名称/耗材号
    const ms = [];
    ms.push('<?xml version="1.0" encoding="UTF-8"?>');
    ms.push('<config>');
    ms.push('  <object id="1">');
    ms.push('    <metadata key="name" value="' + esc(objectName) + '" />');
    ms.push('    <metadata key="extruder" value="1" />');
    parts.forEach((p, i) => {
      ms.push('    <part id="' + (i + 2) + '" subtype="normal_part">');
      ms.push('      <metadata key="name" value="' + esc(p.name) + '" />');
      ms.push('      <metadata key="extruder" value="' + esc(String(p.extruder || 1)) + '" />');
      ms.push('    </part>');
    });
    ms.push('  </object>');
    ms.push('  <plate>');
    ms.push('    <metadata key="plater_id" value="1" />');
    ms.push('    <metadata key="plater_name" value="" />');
    ms.push('    <metadata key="locked" value="false" />');
    ms.push('    <model_instance>');
    ms.push('      <metadata key="object_id" value="1" />');
    ms.push('      <metadata key="instance_id" value="0" />');
    ms.push('    </model_instance>');
    ms.push('  </plate>');
    ms.push('</config>');

    const contentTypes = '<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">\n' +
      ' <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>\n' +
      ' <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>\n' +
      ' <Default Extension="config" ContentType="application/xml"/>\n' +
      '</Types>';

    const rels = '<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">\n' +
      ' <Relationship Target="/3D/3dmodel.model" Id="rel-1" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>\n' +
      ' <Relationship Target="/Metadata/model_settings.config" Id="rel-2" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/modelsettings"/>\n' +
      '</Relationships>';

    return {
      '[Content_Types].xml': contentTypes,
      '_rels/.rels': rels,
      '3D/3dmodel.model': xml.join('\n'),
      'Metadata/model_settings.config': ms.join('\n'),
    };
  }

  async function build3mf(parts, opts) {
    const files = buildFiles(parts, opts);
    const zip = new JSZip();
    for (const k of Object.keys(files)) zip.file(k, files[k], { createFolders: false });
    const data = await zip.generateAsync({
      type: 'uint8array',
      compression: 'DEFLATE',
      compressionOptions: { level: 6 },
    });
    return data;
  }

  // ------------------------------------------------------------ STL 备选
  function binaryStl(mesh) {
    const pos = mesh.positions, idx = mesh.indices;
    const triCount = idx.length / 3;
    const buf = new ArrayBuffer(84 + triCount * 50);
    const dv = new DataView(buf);
    const enc = new TextEncoder();
    enc.encodeInto('AMS multicolor disc part', new Uint8Array(buf, 0, 80));
    dv.setUint32(80, triCount, true);
    let off = 84;
    for (let t = 0; t < idx.length; t += 3) {
      const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
      const ax = pos[a], ay = pos[a + 1], az = pos[a + 2];
      const bx = pos[b], by = pos[b + 1], bz = pos[b + 2];
      const cx = pos[c], cy = pos[c + 1], cz = pos[c + 2];
      let nx = (by - ay) * (cz - az) - (bz - az) * (cy - ay);
      let ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
      let nz = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len; ny /= len; nz /= len;
      dv.setFloat32(off, nx, true); dv.setFloat32(off + 4, ny, true); dv.setFloat32(off + 8, nz, true);
      dv.setFloat32(off + 12, ax, true); dv.setFloat32(off + 16, ay, true); dv.setFloat32(off + 20, az, true);
      dv.setFloat32(off + 24, bx, true); dv.setFloat32(off + 28, by, true); dv.setFloat32(off + 32, bz, true);
      dv.setFloat32(off + 36, cx, true); dv.setFloat32(off + 40, cy, true); dv.setFloat32(off + 44, cz, true);
      dv.setUint16(off + 48, 0, true);
      off += 50;
    }
    return new Uint8Array(buf);
  }

  async function buildStlZip(parts, opts) {
    opts = opts || {};
    // D08：3MF 用 <item transform> 平移到热床中心，STL 必须做同样的平移
    const pc0 = Number(opts.plateCenter && opts.plateCenter[0]);
    const pc1 = Number(opts.plateCenter && opts.plateCenter[1]);
    const cx = isFinite(pc0) ? pc0 : 0;
    const cy = isFinite(pc1) ? pc1 : 0;
    const zip = new JSZip();
    const lines = [];
    lines.push('AMS 多色圆片 —— 分部件 STL 包');
    lines.push('');
    lines.push('共 ' + parts.length + ' 个部件，单位 mm（已按热床坐标放置）。');
    lines.push('导入方法：Bambu Studio → 文件 → 导入 → 复选全部 STL；');
    lines.push('导入时选择「作为单个对象加载多个部件」，随后在对象列表中逐个部件指派耗材。');
    lines.push('');
    lines.push('部件清单：');
    parts.forEach((p, i) => {
      // D27：清洗部件名，避免 '/' / '..' 造成 ZIP 路径穿越
      const safe = String(p.name || 'part').replace(/[\\/:*?"<>|]/g, '_').slice(0, 80);
      const name = 'parts/' + String(i + 1).padStart(3, '0') + '_' + safe + '.stl';
      let mesh = p.mesh;
      if (cx || cy) {
        const pos = Float32Array.from(p.mesh.positions);
        for (let k = 0; k < pos.length; k += 3) { pos[k] += cx; pos[k + 1] += cy; }
        mesh = { positions: pos, indices: p.mesh.indices };
      }
      zip.file(name, binaryStl(mesh), { createFolders: false });
      lines.push('  ' + String(i + 1).padStart(3, ' ') + '. ' + p.name + '   (耗材 ' + (p.extruder || 1) + ')');
    });
    lines.push('');
    lines.push('提示：STL 不含部件归属信息，需要在 Bambu Studio 里手动组合为一个对象。');
    zip.file('README.txt', lines.join('\r\n'));
    return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 6 } });
  }

  return { buildFiles, build3mf, buildStlZip, binaryStl, num };
});
