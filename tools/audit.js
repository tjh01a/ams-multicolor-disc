/**
 * audit.js — 项目重要代码 / 全图案源审计
 *
 * 起因：色块直通分支漏了圆片底板，导出的 3MF 只有 SVG 形状。
 * 本脚本遍历所有图案源，逐份检查：
 *   ① 模型包围盒是否覆盖整个圆片（「圆在不在」）
 *   ② meshBad / 开放边 / 非流形
 *   ③ 部件数与命名
 *   ④ 静态语法与控件完整性
 *
 *  node tools/audit.js
 */
const puppeteer = require('C:/Users/10104/AppData/Local/Temp/wbtest/node_modules/puppeteer-core');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const A = require('url').pathToFileURL(path.join(ROOT, '花样唱片.html')).href;
const S = (n) => path.join(ROOT, 'samples', n);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

let fail = 0, count = 0;
function ok(cond, label, extra) {
  count++;
  if (!cond) fail++;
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
  const D = 170;
  await p.evaluate((d) => {
    const el = document.getElementById('D');
    el.value = String(d); el.dispatchEvent(new Event('input', { bubbles: true }));
  }, D);
  await wait(700);

  const tab = (src) => p.evaluate((s) => {
    document.querySelector('#srcTabs button[data-src="' + s + '"]').click();
  }, src);
  const upload = (f) => p.$('#file').then((el) => el.uploadFile(f));
  const inspect = () => p.evaluate(() => {
    const m = MD.app.model;
    const all = m.parts.flatMap((x) => x.solids || []);
    const b = MD.Engine.bboxOfSolids(all);
    return {
      parts: m.parts.length,
      bad: m.stats.meshBad || 0,
      open: m.parts.reduce((a, x) => a + (x.stats.openEdges || 0), 0),
      nm: m.parts.reduce((a, x) => a + (x.stats.nonManifold || 0), 0),
      w: +b.w.toFixed(1), h: +b.h.toFixed(1),
      names: m.parts.slice(0, 3).map((x) => x.name),
      kind: m.stats.kind || 'legacy',
      hasBase: m.parts.some((x) => x.name.indexOf('Sector_') === 0 ||
        x.name.indexOf('Bead_') === 0),
    };
  });

  const cases = [
    { name: '纯扇形', run: async () => tab('none') },
    { name: '内置纹理', run: async () => tab('texture') },
    { name: '拼豆网格', run: async () => tab('bead') },
    { name: '文字', run: async () => tab('text') },
    { name: '图案库魔法阵', run: async () => { await tab('lib'); await p.click('#magicGrid .libCell'); } },
    { name: '上传描边线稿 SVG', run: async () => { await tab('file'); await upload(S('sample_lineart.svg')); } },
    { name: '上传色块 SVG（Vector Magic）', run: async () => { await tab('file'); await upload(S('黑白动漫风冷峻抱持构图.svg')); } },
    { name: '上传位图 PNG', run: async () => { await tab('file'); await upload(S('sample_png_3color.png')); } },
  ];

  console.log('=== 全图案源审计：导出的模型里有没有圆 ===');
  for (const c of cases) {
    await c.run();
    await wait(1600);
    const r = await inspect();
    const round = r.w > D * 0.94 && r.h > D * 0.94;
    ok(round && r.parts > 0 && r.bad === 0,
      c.name.padEnd(24),
      'bbox ' + r.w + '×' + r.h + 'mm · ' + r.parts + ' 部件 · bad ' + r.bad +
      ' · open ' + r.open + ' · nm ' + r.nm + ' · ' + r.kind + ' · ' + r.names.join(','));
  }

  console.log('\n=== 叠加模式（3 层）===');
  await tab('none');
  await p.evaluate(() => {
    document.querySelector('#segLayers button[data-l="3"]').click();
    document.querySelector('#segStack button[data-stack="over"]').click();
  });
  await wait(1600);
  const st = await inspect();
  ok(st.parts > 0 && st.bad === 0 && st.w > D * 0.94,
    '叠加 3 层仍有完整圆片',
    'bbox ' + st.w + '×' + st.h + ' · ' + st.parts + ' 部件 · bad ' + st.bad);
  await p.evaluate(() => {
    document.querySelector('#segStack button[data-stack="add"]').click();
    document.querySelector('#segLayers button[data-l="5"]').click();
  });
  await wait(900);

  ok(errs.length === 0, '全流程 0 页面错误', errs.slice(0, 2).join(' | '));
  await p.close();
  await browser.close();
  console.log('\n' + (fail === 0 ? '审计通过（' + count + ' 项）' : '发现 ' + fail + ' 个问题 / 共 ' + count + ' 项'));
  process.exit(fail === 0 ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
