/**
 * svg-cut-check.js — 「上传 SVG = 按切线切开圆饼」端到端验收
 *
 * 用户验收口径：中心有孔的圆饼，按矢量图的线条切成多个共面部件（像图案库那样），
 * 不能变成双层实体、不能把中心孔盖住。
 *
 *  node tools/svg-cut-check.js
 */
const puppeteer = require('C:/Users/10104/AppData/Local/Temp/wbtest/node_modules/puppeteer-core');
const path = require('path');
const fs = require('fs');

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const ROOT = path.join(__dirname, '..');
const PROJECT = path.join(ROOT, '..', '..');
const MAIN = require('url').pathToFileURL(path.join(ROOT, '花样唱片.html')).href;
const COVER = require('url').pathToFileURL(path.join(PROJECT, '魔法阵绘画', 'magic-circles', 'cover.html')).href;
const SVG = path.join(ROOT, 'samples', '黑白动漫风冷峻抱持构图.svg');
const LINEART = path.join(ROOT, 'samples', 'sample_lineart.svg');
const OUT = path.join(ROOT, 'out');
fs.mkdirSync(OUT, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

let fail = 0, count = 0;
function ok(cond, label, extra) {
  count++;
  if (!cond) fail++;
  console.log((cond ? '  通过  ' : '  失败  ') + label + (extra ? '   ' + extra : ''));
}
const awaitParts = (p, prefix, timeout) => p.waitForFunction((pre) => {
  const m = MD.app.model;
  return m && m.parts.some((x) => x.name.indexOf(pre) === 0) && !MD.app.building;
}, { timeout: timeout || 120000, polling: 200 }, prefix);

const inspect = (p) => p.evaluate(() => {
  const m = MD.app.model;
  const all = m.parts.flatMap((x) => x.solids || []);
  const b = MD.Engine.bboxOfSolids(all);
  const z0 = m.parts.map((x) => +(x.z0 || 0).toFixed(3));
  const z1 = m.parts.map((x) => +(x.z1 || 0).toFixed(3));
  return {
    parts: m.parts.length,
    names: m.parts.slice(0, 4).map((x) => x.name),
    hasCell: m.parts.some((x) => x.name.indexOf('Cell_') === 0),
    hasLines: m.parts.some((x) => x.name === 'Lines'),
    hasBlock: m.parts.some((x) => x.name.indexOf('Block_') === 0 || x.name === 'Disc_Base'),
    w: +b.w.toFixed(1), h: +b.h.toFixed(1),
    bad: m.stats.meshBad || 0,
    coverage: +(m.stats.coverage || 0).toFixed(6),
    singleLayer: new Set(z0).size === 1 && new Set(z1).size === 1,
    holeOpen: !MD.Engine.solidsContain([0, 0], all),
    tris: m.stats.triangles,
  };
});

(async () => {
  const browser = await puppeteer.launch({
    executablePath: EDGE, headless: 'new',
    args: ['--allow-file-access-from-files', '--no-sandbox', '--use-gl=swiftshader'],
    defaultViewport: { width: 1440, height: 940 }, protocolTimeout: 600000,
  });
  const p = await browser.newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(MAIN, { waitUntil: 'load', timeout: 90000 });
  await wait(1300);
  const pro = await p.$('.v2-modes button[data-m="pro"]');
  if (pro) { await pro.click(); await wait(250); }
  // 170mm 圆饼 + 7.5mm 中心孔（与唱片一致）
  await p.evaluate(() => {
    for (const [id, v] of [['D', '170'], ['hole', '7.5']]) {
      const el = document.getElementById(id);
      el.value = v; el.dispatchEvent(new Event('input', { bubbles: true }));
    }
  });
  await wait(700);
  await p.click('#srcTabs button[data-src="file"]');
  await wait(250);

  // ---------------------------------------------------------------- ① 上传填充型 SVG
  console.log('=== ① 上传 Vector Magic SVG（747 填充形状）===');
  await (await p.$('#file')).uploadFile(SVG);
  await awaitParts(p, 'Cell_');
  const a = await inspect(p);
  ok(a.hasCell && a.hasLines, '产出 Cell_ 分区 + Lines（切线切割）', a.names.join(','));
  ok(!a.hasBlock, '不再有 Block_/Disc_Base 实体堆叠', a.parts + ' 部件');
  ok(a.singleLayer, '所有部件共面单层（没有变成两层）');
  ok(a.holeOpen, '中心孔保留、没被盖住');
  ok(a.w > 165 && a.h > 165, '圆饼完整（170mm）', a.w + '×' + a.h);
  ok(a.bad === 0 && Math.abs(a.coverage - 1) < 0.001, '网格自检 / 面积守恒',
    'bad ' + a.bad + ' · coverage ' + a.coverage);

  // ---------------------------------------------------------------- ② 与图案库一致
  console.log('\n=== ② 图案库对照（用户确认「这里都可以」）===');
  await p.click('#srcTabs button[data-src="lib"]');
  await wait(250);
  await p.click('#magicGrid .libCell');
  await awaitParts(p, 'Cell_');
  const b = await inspect(p);
  ok(b.hasCell && b.hasLines && !b.hasBlock && b.singleLayer && b.holeOpen,
    '图案库与上传 SVG 走同一套切线链路', b.parts + ' 部件 · ' + b.names.join(','));

  // ---------------------------------------------------------------- ③ 变换仍然生效
  console.log('\n=== ③ 图案变换 ===');
  await p.click('#srcTabs button[data-src="file"]');
  await wait(200);
  await (await p.$('#file')).uploadFile(LINEART);
  await awaitParts(p, 'Cell_');
  // 切线链路的分区本来就铺满整圆，包围盒恒为 170；用「切割带面积」量变换才有效
  const bandArea = () => p.evaluate(() => {
    const l = MD.app.model.parts.find((x) => x.name === 'Lines');
    return l ? +(l.area || 0).toFixed(0) : 0;
  });
  const setXf = (id, v) => p.evaluate((i, val) => {
    const el = document.getElementById(i);
    el.value = val; el.dispatchEvent(new Event('input', { bubbles: true }));
  }, id, v);
  const a0 = await bandArea();
  await setXf('pScale', '60'); await wait(900);
  const a1 = await bandArea();
  // 缩小后线条集中、交叉融合变少，切割带面积可能增也可能减，只要几何确实重建即可
  ok(a0 > 0 && Math.abs(a1 - a0) > 20, '缩放生效（切割带几何重建）', a0 + ' → ' + a1 + ' mm²');
  await setXf('pScale', '100'); await wait(700);

  // ---------------------------------------------------------------- ④ 封面 DIY 发送
  console.log('\n=== ④ 封面 DIY 上传后发送 ===');
  const cp = await browser.newPage();
  await cp.goto(COVER, { waitUntil: 'load', timeout: 90000 });
  await wait(1100);
  await (await cp.$('#file')).uploadFile(SVG);
  await wait(2000);
  const payload = await cp.evaluate(() => window.__amsPayload ? window.__amsPayload() : null);
  ok(!!(payload && payload.rawSvg), '发送负载带原始 SVG（轮廓更干净）');
  await cp.close();

  const ap = await browser.newPage();
  const aErrs = [];
  ap.on('pageerror', (e) => aErrs.push(e.message));
  await ap.goto(MAIN, { waitUntil: 'load', timeout: 90000 });
  await wait(1300);
  const pro2 = await ap.$('.v2-modes button[data-m="pro"]');
  if (pro2) { await pro2.click(); await wait(250); }
  await ap.evaluate(async (x) => { await MD.applyBridgeSVG(x); }, payload);
  await awaitParts(ap, 'Cell_');
  const c = await inspect(ap);
  ok(c.hasCell && c.hasLines && !c.hasBlock && c.singleLayer,
    '跨模块发送也走切线切割', c.parts + ' 部件');

  // ---------------------------------------------------------------- ⑤ 导出 3MF
  const b64 = await p.evaluate(async () => {
    const parts = MD.app.model.parts.map((x) => ({ name: x.name, mesh: x.mesh, extruder: x.extruder }));
    const buf = await MD.ThreeMF.build3mf(parts, { plateCenter: [128, 128], objectName: 'SVGCut' });
    let s = '';
    for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
    return btoa(s);
  });
  const mf = path.join(OUT, '切线切割_圆饼带孔_170mm.3mf');
  fs.writeFileSync(mf, Buffer.from(b64, 'base64'));
  console.log('    检验件 ' + mf + ' (' + (fs.statSync(mf).size / 1024).toFixed(0) + 'KB)');
  ok(errs.length === 0 && aErrs.length === 0, '两端 0 页面错误',
    errs.concat(aErrs).slice(0, 2).join(' | '));

  await ap.close(); await p.close(); await browser.close();
  console.log('\n' + (fail === 0 ? '全部通过（' + count + ' 项）' : '失败 ' + fail + ' 项 / 共 ' + count + ' 项'));
  process.exit(fail === 0 ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
