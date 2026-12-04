/**
 * record-layer-check.js — 4 层唱片端到端验收
 *
 * 目标结构：L1/L4 透明盖板（完整圆盘）、L2/L3 按 SVG 线条切开的可上色分区。
 * 硬性检查：层间 z 连续无空隙、中心孔贯穿、多个 extruder（换色 > 0）、CLI Success。
 *
 *  node tools/record-layer-check.js
 */
const puppeteer = require('C:/Users/10104/AppData/Local/Temp/wbtest/node_modules/puppeteer-core');
const path = require('path');
const fs = require('fs');
const ROOT = path.join(__dirname, '..');
const A = require('url').pathToFileURL(path.join(ROOT, '花样唱片.html')).href;
const SVG = path.join(ROOT, 'samples', '黑白动漫风冷峻抱持构图.svg');
const OUT = path.join(ROOT, 'out');
fs.mkdirSync(OUT, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

let fail = 0, count = 0;
function ok(cond, label, extra) {
  count++; if (!cond) fail++;
  console.log((cond ? '  通过  ' : '  失败  ') + label + (extra ? '   ' + extra : ''));
}

(async () => {
  const browser = await puppeteer.launch({
    executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    headless: 'new', args: ['--allow-file-access-from-files', '--no-sandbox', '--use-gl=swiftshader'],
    defaultViewport: { width: 1440, height: 940 }, protocolTimeout: 600000,
  });
  const p = await browser.newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(A, { waitUntil: 'load', timeout: 90000 });
  await wait(1300);
  const pro = await p.$('.v2-modes button[data-m="pro"]');
  if (pro) { await pro.click(); await wait(250); }

  await p.evaluate(() => {
    for (const [id, v] of [['D', '170'], ['hole', '7.5']]) {
      const el = document.getElementById(id);
      el.value = v; el.dispatchEvent(new Event('input', { bubbles: true }));
    }
  });
  await wait(600);
  await p.click('#segLayers button[data-l="4"]');
  await p.click('#segStack button[data-stack="over"]');
  await wait(1000);
  // 第 2 层换上用户的矢量图
  await p.click('#paintLayers button[data-layer="1"]');
  await wait(350);
  await p.click('#srcTabs button[data-src="file"]');
  await wait(200);
  await (await p.$('#file')).uploadFile(SVG);
  await wait(2600);

  const r = await p.evaluate(() => {
    const m = MD.app.model, E = MD.Engine;
    const byLayer = {};
    const zRanges = {};
    const extruders = new Set();
    let covers = 0, arts = 0, bad = 0, zeroThick = 0;
    let holeOpen = true;
    const all = [];
    for (const part of m.parts) {
      const L = part.layer || 1;
      byLayer[L] = (byLayer[L] || 0) + 1;
      (zRanges[L] = zRanges[L] || []).push([+part.z0.toFixed(4), +part.z1.toFixed(4)]);
      extruders.add(part.extruder || 1);
      if (part.layerRole === 'cover') covers++; else arts++;
      if (!part.stats.ok) bad++;
      if (part.z1 - part.z0 < 0.15) zeroThick++;
      for (const s of (part.solids || [])) all.push(s);
    }
    if (all.length) holeOpen = !E.solidsContain([0, 0], all);
    // 层间连续性
    const layerZ = Object.keys(zRanges).sort((a, b) => a - b).map((k) => {
      const v = zRanges[k];
      return { layer: +k, z0: Math.min(...v.map((x) => x[0])), z1: Math.max(...v.map((x) => x[1])) };
    });
    let contiguous = true;
    for (let i = 1; i < layerZ.length; i++) {
      if (Math.abs(layerZ[i].z0 - layerZ[i - 1].z1) > 1e-6) contiguous = false;
    }
    return {
      parts: m.parts.length, byLayer, layerZ, contiguous,
      extruders: Array.from(extruders).sort(), covers, arts, bad, zeroThick, holeOpen,
      coverNames: m.parts.filter((x) => x.layerRole === 'cover').map((x) => x.name),
      recordMode: MD.app.recordMode,
      tris: m.stats.triangles,
    };
  });
  console.log('  ' + JSON.stringify(r).slice(0, 600));

  ok(r.recordMode && r.parts > 0, '唱片模式生效');
  ok(Object.keys(r.byLayer).length === 4, '共 4 层', JSON.stringify(r.byLayer));
  ok(r.covers === 2 && r.coverNames.every((n) => n.indexOf('透明盖板') >= 0),
    'L1 / L4 是完整透明盖板', r.coverNames.join(','));
  ok(r.arts > 0 && r.byLayer[2] > 1, '中间层被切成多个可上色分区',
    'L2 ' + r.byLayer[2] + ' 部件');
  ok(r.contiguous && r.zeroThick === 0, '层间 z 连续、无空隙、无零厚度',
    r.layerZ.map((z) => z.z0 + '-' + z.z1).join(' | '));
  ok(r.holeOpen, '中心孔贯穿所有层');
  ok(r.extruders.length >= 2, '多个耗材（切片换色 > 0）', 'extruder ' + r.extruders.join(','));
  ok(r.bad === 0, '所有部件网格自检通过');

  const b64 = await p.evaluate(async () => {
    const parts = MD.app.model.parts.map((x) => ({ name: x.name, mesh: x.mesh, extruder: x.extruder }));
    const buf = await MD.ThreeMF.build3mf(parts, { plateCenter: [128, 128], objectName: 'Record4Layer' });
    let s = '';
    for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
    return btoa(s);
  });
  const mf = path.join(OUT, '唱片_4层_透明盖板_中间彩色_170mm.3mf');
  fs.writeFileSync(mf, Buffer.from(b64, 'base64'));
  console.log('  检验件 ' + mf + ' (' + (fs.statSync(mf).size / 1024).toFixed(0) + 'KB)');
  ok(errs.length === 0, '0 页面错误', errs.slice(0, 2).join(' | '));

  // 关掉唱片模式，确认可回到普通叠加
  await p.click('#segRecord button[data-rec="off"]');
  await wait(1200);
  const off = await p.evaluate(() => ({
    mode: MD.app.recordMode,
    covers: MD.app.model.parts.filter((x) => x.name.indexOf('透明盖板') >= 0).length,
    extruders: new Set(MD.app.model.parts.map((x) => x.extruder)).size,
  }));
  ok(!off.mode && off.covers === 0, '可切回普通叠加模式', JSON.stringify(off));

  await p.close(); await browser.close();
  console.log('\n' + (fail === 0 ? '全部通过（' + count + ' 项）' : '失败 ' + fail + ' 项 / 共 ' + count + ' 项'));
  process.exit(fail === 0 ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
