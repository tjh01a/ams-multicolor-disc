/**
 * p2-smoke.js — P2 接线端到端回归（node tools/p2-smoke.js）
 *
 * 验证：
 *   1) 旧「按颜色分组」parse() 已删除，新内核已加载
 *   2) 上传 SVG → Cell_NN + Lines 部件，网格自检全绿
 *   3) 切割参数（细节强度 / 槽宽）真的改变分区数
 *   4) 图案库点选走新内核
 *   5) 叠加 3 层：每层各自图案，部件带 L1_/L2_/L3_ 前缀
 *   6) 纯扇形 / 内置纹理仍走旧管线，不退化
 *   7) 导出的 3MF 可直接交给 Bambu CLI
 */
const puppeteer = require('C:/Users/10104/AppData/Local/Temp/wbtest/node_modules/puppeteer-core');
const path = require('path');
const fs = require('fs');

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const ROOT = path.join(__dirname, '..');
const PAGE = require('url').pathToFileURL(path.join(ROOT, '花样唱片.html')).href;
const OUT = path.join(ROOT, 'out');
const SVG_FILE = path.join(ROOT, 'samples', 'sample_lineart.svg');
fs.mkdirSync(OUT, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

let fail = 0, count = 0;
function ok(cond, label, extra) {
  count++;
  if (!cond) fail++;
  console.log((cond ? '  通过  ' : '  失败  ') + label + (extra ? '   ' + extra : ''));
}
const snap = (page) => page.evaluate(() => {
  const m = MD.app.model;
  return {
    parts: m.parts.map((p) => p.name),
    n: m.parts.length,
    tris: m.stats.triangles,
    bad: m.stats.meshBad,
    cells: m.stats.cells == null ? null : m.stats.cells,
    src: MD.app.src,
    hasCut: !!MD.app.cutDoc,
  };
});

(async () => {
  const browser = await puppeteer.launch({
    executablePath: EDGE, headless: 'new',
    args: ['--allow-file-access-from-files', '--no-sandbox', '--use-gl=swiftshader'],
    defaultViewport: { width: 1440, height: 940 },
  });
  const page = await browser.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  await page.goto(PAGE, { waitUntil: 'load' });
  await wait(1200);
  // UI 重构后默认是「小白一键」模式（会收起高级卡片），
  // 本套测试验证的是全部控件，因此先切到「高级模式」。
  const proBtn = await page.$('.v2-modes button[data-m="pro"]');
  if (proBtn) { await proBtn.click(); await wait(250); }

  // 1) 模块状态
  const mod = await page.evaluate(() => ({
    cut: !!window.MD.CutCore,
    tools: !!(window.MD.SvgPattern && MD.SvgPattern.shapeStrokes && MD.SvgPattern.textToSolids),
    oldParse: typeof (window.MD.SvgPattern && MD.SvgPattern.parse),
    oldParseWithText: typeof (window.MD.SvgPattern && MD.SvgPattern.parseWithText),
  }));
  ok(mod.cut && mod.tools, '新内核与几何工具已加载');
  ok(mod.oldParse === 'undefined' && mod.oldParseWithText === 'undefined', '旧 parse()/parseWithText() 已删除');

  // 2) 上传 SVG
  await page.click('#segDisc button[data-d="170"]').catch(() => {});
  await wait(300);
  await page.click('#srcTabs button[data-src="file"]');
  await wait(200);
  await (await page.$('#file')).uploadFile(SVG_FILE);
  await wait(2200);
  let s = await snap(page);
  ok(s.hasCut, '上传后生成刀路文档');
  ok(s.parts.some((n) => n.indexOf('Cell_') === 0) && s.parts.indexOf('Lines') >= 0,
     '上传 SVG → Cell_NN + Lines 部件', '前 4 个: ' + s.parts.slice(0, 4).join(','));
  ok(s.bad === 0, '部件网格自检通过', 'bad=' + s.bad);
  const base = s;
  console.log('    标准档：' + s.n + ' 部件 / ' + s.tris + ' 三角面');
  await page.screenshot({ path: path.join(OUT, 'P2_新面板.png'), fullPage: false });

  // 3) 细节强度三档
  const setSel = async (id, v) => page.evaluate((id, v) => {
    const el = document.getElementById(id);
    el.value = v; el.dispatchEvent(new Event('change', { bubbles: true }));
  }, id, v);
  await setSel('cutDetail', 'simple'); await wait(900);
  const simple = await snap(page);
  await setSel('cutDetail', 'fine'); await wait(900);
  const fine = await snap(page);
  await setSel('cutDetail', 'standard'); await wait(900);
  const standard = await snap(page);
  ok(simple.n < standard.n && standard.n < fine.n,
     '细节强度真的改变分区/部件数',
     '简 ' + simple.n + ' < 标准 ' + standard.n + ' < 精细 ' + fine.n);

  // 4) 槽宽
  await page.evaluate(() => {
    const el = document.getElementById('cutSlot');
    el.value = '1.2'; el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await wait(900);
  const wide = await snap(page);
  ok(wide.n !== standard.n || wide.tris !== standard.tris, '切割槽宽改变几何');
  await page.evaluate(() => {
    const el = document.getElementById('cutSlot');
    el.value = '0.6'; el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await wait(700);

  // 5) 图案库
  await page.click('#srcTabs button[data-src="lib"]');
  await wait(250);
  await page.click('#magicGrid .libCell');
  await wait(1200);
  s = await snap(page);
  ok(s.src === 'lib' && s.hasCut && s.parts.some((n) => n.indexOf('Cell_') === 0),
     '图案库点选走新内核', s.parts.slice(0, 3).join(','));

  // 6) 叠加 3 层
  await page.click('#segLayers button[data-l="3"]');
  await page.click('#segStack button[data-stack="over"]');
  await wait(1600);
  s = await snap(page);
  const Ls = ['L1_', 'L2_', 'L3_'].filter((p) => s.parts.some((n) => n.indexOf(p) === 0));
  ok(Ls.length === 3, '叠加 3 层各自产出部件', '层前缀 ' + Ls.join(',') + ' · 共 ' + s.n + ' 部件');
  ok(s.bad === 0, '叠加模式网格自检通过', 'bad=' + s.bad);

  // 6b) 切到第 2 层单独指定图案：验证「每层各自图案」在新内核下仍成立
  const l2Before = s.parts.filter((n) => n.indexOf('L2_') === 0).length;
  await page.click('#paintLayers button[data-layer="1"]');
  await wait(350);
  await page.click('#srcTabs button[data-src="lib"]');
  await wait(200);
  await page.click('#coverGrid .libCell');
  await wait(1400);
  s = await snap(page);
  const l2After = s.parts.filter((n) => n.indexOf('L2_') === 0).length;
  ok(l2After > l2Before && s.parts.filter((n) => n.indexOf('L2_Cell_') === 0).length > 0,
     '第 2 层单独换图案生效', 'L2 部件 ' + l2Before + ' → ' + l2After);
  ok(s.bad === 0, '逐层换图案后网格自检通过', 'bad=' + s.bad);

  // 7) 旧管线不退化
  await page.click('#segStack button[data-stack="add"]');
  await page.click('#srcTabs button[data-src="none"]');
  await wait(900);
  const plain = await snap(page);
  ok(plain.parts.some((n) => n.indexOf('Sector_') === 0), '纯扇形仍走旧管线', plain.parts.join(','));
  await page.click('#srcTabs button[data-src="texture"]');
  await wait(900);
  const tex = await snap(page);
  ok(tex.parts.some((n) => n.indexOf('Texture_') === 0 || n.indexOf('Sector_') === 0),
     '内置纹理仍走旧管线', tex.parts.slice(0, 4).join(','));

  // 7b) 文字转曲：带 <text> 的 SVG 应把字形轮廓并入刀路
  await page.click('#srcTabs button[data-src="file"]');
  await wait(250);
  await (await page.$('#file')).uploadFile(path.join(ROOT, 'samples', 'sample_with_text.svg'));
  await wait(2400);
  const withText = await page.evaluate(() => ({
    rings: MD.app.cutDoc && MD.app.cutDoc.textRings ? MD.app.cutDoc.textRings.length : 0,
    n: MD.app.model.parts.length,
  }));
  ok(withText.rings > 0, '文字转曲产出字形轮廓', withText.rings + ' 组 · ' + withText.n + ' 部件');
  await page.evaluate(() => {
    const el = document.getElementById('cutTextAsCut');
    el.checked = false; el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await wait(900);
  const noText = await snap(page);
  ok(noText.n < withText.n, '关掉文字转曲后字形块消失', withText.n + ' → ' + noText.n);
  await page.evaluate(() => {
    const el = document.getElementById('cutTextAsCut');
    el.checked = true; el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await wait(900);

  // 8) 导出 3MF（当前为带文字的图案）
  await wait(300);
  s = await snap(page);
  ok(s.hasCut && s.parts.some((n) => n.indexOf('Cell_') === 0), '切回上传图案恢复新内核');
  const b64 = await page.evaluate(async () => {
    const parts = MD.app.model.parts.map((p) => ({ name: p.name, mesh: p.mesh, extruder: p.extruder }));
    const buf = await MD.ThreeMF.build3mf(parts, { plateCenter: [128, 128], objectName: 'P2Smoke' });
    let s = '';
    for (let i = 0; i < buf.length; i += 0x8000) {
      s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
    }
    return btoa(s);
  });
  const f = path.join(OUT, 'P2_主程序接线_170mm.3mf');
  fs.writeFileSync(f, Buffer.from(b64, 'base64'));
  ok(fs.statSync(f).size > 10000, '主程序导出 3MF', (fs.statSync(f).size / 1024).toFixed(0) + 'KB');

  ok(errs.length === 0, '控制台 / 页面 0 错误', errs.length ? errs.slice(0, 3).join(' | ') : '');
  console.log('\n' + (fail === 0 ? '全部通过（' + count + ' 项）' : '失败 ' + fail + ' 项 / 共 ' + count + ' 项'));
  console.log('检验件：' + f);
  await browser.close();
  process.exit(fail === 0 ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
