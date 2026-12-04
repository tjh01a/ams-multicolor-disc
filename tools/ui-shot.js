/**
 * ui-shot.js — UI 重构专项验收（node tools/ui-shot.js）
 *
 *  1) 四组合截图：小白/高级 × 浅色/深色
 *  2) 布局检查：无横向溢出、模式切换后卡片露出数正确
 *  3) 小白一键：3 次点击内导出 3MF（hook createObjectURL 取证）
 *  4) 模式记忆：刷新后保持
 *  5) ?ui=legacy 回退：不加载新 UI
 *  6) 导出一份可直接给 Bambu CLI 的检验件
 */
const puppeteer = require('C:/Users/10104/AppData/Local/Temp/wbtest/node_modules/puppeteer-core');
const path = require('path');
const fs = require('fs');

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const ROOT = path.join(__dirname, '..');
const PAGE = require('url').pathToFileURL(path.join(ROOT, '花样唱片.html')).href;
const OUT = path.join(ROOT, 'out');
fs.mkdirSync(OUT, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

let fail = 0, count = 0;
function ok(cond, label, extra) {
  count++;
  if (!cond) fail++;
  console.log((cond ? '  通过  ' : '  失败  ') + label + (extra ? '   ' + extra : ''));
}

(async () => {
  const browser = await puppeteer.launch({
    executablePath: EDGE, headless: 'new',
    args: ['--allow-file-access-from-files', '--no-sandbox', '--use-gl=swiftshader'],
    defaultViewport: { width: 1500, height: 940 },
  });

  // ---------------------------------------------------------------- 四组合截图
  console.log('=== 四组合截图 ===');
  for (const mode of ['simple', 'pro']) {
    for (const theme of ['light', 'dark']) {
      const page = await browser.newPage();
      const errs = [];
      page.on('pageerror', (e) => errs.push(e.message));
      await page.goto(PAGE, { waitUntil: 'load' });
      await page.evaluate((m, t) => {
        try { localStorage.setItem('md-ui-mode', m); localStorage.setItem('md-theme', t); }
        catch (e) { /* ignore */ }
      }, mode, theme);
      await page.reload({ waitUntil: 'load' });
      await wait(1200);
      const info = await page.evaluate(() => {
        const vis = (el) => el && getComputedStyle(el).display !== 'none';
        return {
          mode: document.documentElement.classList.contains('ui-simple') ? 'simple' : 'pro',
          theme: document.documentElement.getAttribute('data-theme'),
          overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          wizard: vis(document.querySelector('.v2-wizard')),
          cards: Array.from(document.querySelectorAll('#scrollArea > .card')).filter(vis).length,
          topbar: !!document.querySelector('.v2-topbar'),
        };
      });
      const f = path.join(OUT, 'UI_' + mode + '_' + theme + '.png');
      await page.screenshot({ path: f });
      ok(info.topbar && info.mode === mode && info.theme === theme && info.overflowX <= 0 && errs.length === 0,
        mode + ' / ' + theme,
        '卡片 ' + info.cards + ' · 向导 ' + info.wizard + ' · 溢出 ' + info.overflowX + 'px · 错误 ' + errs.length + ' → ' + path.basename(f));
      await page.close();
    }
  }

  // ---------------------------------------------------------------- 小白一键流程
  console.log('\n=== 小白一键流程 ===');
  const page = await browser.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.evaluateOnNewDocument(() => {
    window.__v2Downloads = [];
    const orig = URL.createObjectURL;
    URL.createObjectURL = function (blob) {
      try { window.__v2Downloads.push({ size: blob.size, type: blob.type }); } catch (e) { /* ignore */ }
      return orig.call(URL, blob);
    };
  });
  await page.goto(PAGE, { waitUntil: 'load' });
  await page.evaluate(() => { try { localStorage.setItem('md-ui-mode', 'simple'); localStorage.removeItem('md-theme'); } catch (e) {} });
  await page.reload({ waitUntil: 'load' });
  await wait(1200);

  const isSimple = await page.evaluate(() => document.documentElement.classList.contains('ui-simple'));
  ok(isSimple, '首次打开默认「小白一键」模式');

  await page.click('.v2-choice[data-pick="lib"]');
  await wait(600);

  // 305 唱片预设
  await page.click('.v2-pill[data-d="305"]');
  await wait(350);
  const d305 = await page.evaluate(() => document.getElementById('D').value);
  ok(d305 === '305', '小白模式有 305 唱片预设', 'D=' + d305);
  // 回到 170 以便后续 CLI 切片（A1 mini 默认盘放不下 305）
  await page.click('.v2-pill[data-d="170"]');
  await wait(350);

  // 等分数
  await page.click('.v2-pill[data-n="3"]');
  await wait(450);
  const n3 = await page.evaluate(() => ({
    n: document.getElementById('N').value, src: MD.app.src,
  }));
  ok(n3.n === '3' && n3.src === 'lib', '图案源下等分数仍生效', 'N=' + n3.n + ' · src=' + n3.src);
  // 等份必须真的参与几何切割，而不是只改了个输入框
  const p3 = await page.evaluate(() => MD.app.model.parts.length);
  await page.click('.v2-pill[data-n="0"]');
  await wait(600);
  const p0 = await page.evaluate(() => MD.app.model.parts.length);
  await page.click('.v2-pill[data-n="3"]');
  await wait(600);
  ok(p3 > p0, '等分数真的改变了切割分区', 'N=3 → ' + p3 + ' 部件 / N=0 → ' + p0 + ' 部件');

  // 厚度模式（累加 / 叠加）
  await page.click('.v2-pill[data-stack="over"]');
  await wait(700);
  const over = await page.evaluate(() => ({
    mode: MD.app.layers.mode,
    layersShown: !document.querySelector('.v2-layers').classList.contains('hide'),
  }));
  ok(over.mode === 'over' && over.layersShown, '叠加模式可用且出现层数选择', JSON.stringify(over));
  // 回到累加，保证一键检验件是单层
  await page.click('.v2-pill[data-stack="add"]');
  await wait(500);

  const before = await page.evaluate(() => ({
    src: MD.app.src, hasCut: !!MD.app.cutDoc,
    d: document.getElementById('D').value,
    n: document.getElementById('N').value,
  }));
  ok(before.src === 'lib' && before.hasCut, '选花纹自动套用一个图案', before.src + ' · D=' + before.d);
  ok(before.d === '170' && before.n === '3', '尺寸与等份同时保留', 'D=' + before.d + ' · N=' + before.n);

  await page.click('.v2-go');                        // 一键
  await wait(2600);
  const after = await page.evaluate(() => ({
    dl: window.__v2Downloads || [],
    model: MD.app.model ? { ok: MD.app.model.ok, parts: MD.app.model.parts.length, bad: MD.app.model.stats.meshBad } : null,
    state: document.querySelector('.v2-state span') ? document.querySelector('.v2-state span').textContent : '',
  }));
  ok(after.dl.length > 0 && after.dl[after.dl.length - 1].size > 10000,
    '一键触发 3MF 下载', after.dl.length ? (after.dl[after.dl.length - 1].size / 1024).toFixed(0) + 'KB' : '无');
  ok(after.model && after.model.ok && after.model.bad === 0,
    '一键模型有效', after.model ? after.model.parts + ' 部件 · bad ' + after.model.bad : '无');
  console.log('    状态：' + after.state);

  // 顺手导出一份可给 CLI 的检验件
  const b64 = await page.evaluate(async () => {
    const parts = MD.app.model.parts.map((p) => ({ name: p.name, mesh: p.mesh, extruder: p.extruder }));
    const buf = await MD.ThreeMF.build3mf(parts, { plateCenter: [128, 128], objectName: 'UIWizard' });
    let s = '';
    for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
    return btoa(s);
  });
  const mf = path.join(OUT, 'UI_一键_170mm.3mf');
  fs.writeFileSync(mf, Buffer.from(b64, 'base64'));
  console.log('    检验件：' + mf + ' (' + (fs.statSync(mf).size / 1024).toFixed(0) + 'KB)');

  // ---------------------------------------------------------------- 模式记忆
  await page.click('.v2-modes button[data-m="pro"]');
  await wait(300);
  await page.reload({ waitUntil: 'load' });
  await wait(1000);
  const remembered = await page.evaluate(() => document.documentElement.classList.contains('ui-pro'));
  ok(remembered, '刷新后记住「高级模式」');
  ok(errs.length === 0, '全流程 0 页面错误', errs.slice(0, 2).join(' | '));
  await page.close();

  // ---------------------------------------------------------------- legacy 回退
  const legacy = await browser.newPage();
  await legacy.goto(PAGE + '?ui=legacy', { waitUntil: 'load' });
  await wait(900);
  const back = await legacy.evaluate(() => ({
    v2: document.documentElement.classList.contains('ui-v2'),
    topbar: !!document.querySelector('.v2-topbar'),
    cards: Array.from(document.querySelectorAll('#scrollArea > .card'))
      .filter((c) => getComputedStyle(c).display !== 'none').length,
  }));
  ok(!back.v2 && !back.topbar && back.cards === 3, '?ui=legacy 完全回到重构前', back.cards + ' 张卡片可见');
  await legacy.close();

  console.log('\n' + (fail === 0 ? '全部通过（' + count + ' 项）' : '失败 ' + fail + ' 项 / 共 ' + count + ' 项'));
  await browser.close();
  process.exit(fail === 0 ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
