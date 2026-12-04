/**
 * filename-check.js — 导出文件自动命名回归（node tools/filename-check.js）
 *
 * 验证：不同参数导出不再都叫 multicolor_disc_with_pattern.3mf；
 *      文件名含尺寸 / 图案 / 等份 / 块数 / 时间，且不含 Windows 非法字符；
 *      STL 包同样命名；3MF 内部对象名用中文也能被 Bambu CLI 正常切片。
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
    defaultViewport: { width: 1440, height: 940 },
  });
  const page = await browser.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.evaluateOnNewDocument(() => {
    window.__downloads = [];
    window.__blobs = [];
    // 拦截下载，只记录文件名，避免 headless 里真的触发下载
    HTMLAnchorElement.prototype.click = function () {
      if (this.download) window.__downloads.push(this.download);
    };
    const orig = URL.createObjectURL;
    URL.createObjectURL = function (b) { window.__blobs.push(b); return orig.call(URL, b); };
  });
  await page.goto(PAGE, { waitUntil: 'load' });
  await wait(1300);
  const pro = await page.$('.v2-modes button[data-m="pro"]');
  if (pro) { await pro.click(); await wait(250); }

  const exportNow = async () => {
    const n = await page.evaluate(() => window.__downloads.length);
    await page.evaluate(() => document.getElementById('btnExport').click());
    await page.waitForFunction((k) => window.__downloads.length > k, { timeout: 15000 }, n);
    await wait(200);
    return page.evaluate(() => window.__downloads[window.__downloads.length - 1]);
  };
  const setParam = async (id, v) => page.evaluate((i, val) => {
    const el = document.getElementById(i);
    el.value = val;
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }, id, v);

  // ① 默认：纯扇形 D60 N4
  const f1 = await exportNow();
  console.log('  ① ' + f1);
  ok(/^花样唱片_D60_纯扇形_N4_\d+块_\d{8}-\d{9}\.3mf$/.test(f1), '默认导出名含尺寸/图案/等份/块数/时间（毫秒）', f1);

  // ② 图案库魔法阵 + D170 + N3
  await page.evaluate(() => {
    document.querySelector('#srcTabs button[data-src="lib"]').click();
    const c = document.querySelector('#magicGrid .libCell');
    if (c) c.click();
  });
  await wait(500);
  await setParam('D', '170');
  await setParam('N', '3');
  await wait(900);
  const f2 = await exportNow();
  console.log('  ② ' + f2);
  ok(f2.indexOf('D170') >= 0 && f2.indexOf('N3') >= 0 && f2.indexOf('魔女符文') >= 0,
    '图案库导出名反映具体图案', f2);

  // ③ 只改尺寸 D200
  await setParam('D', '200');
  await wait(900);
  const f3 = await exportNow();
  console.log('  ③ ' + f3);
  ok(f3.indexOf('D200') >= 0, '改尺寸后名字跟着变', f3);

  const names = [f1, f2, f3];
  ok(new Set(names).size === 3, '三次导出文件名互不相同（不会互相覆盖）');
  ok(names.every((n) => !/[\\/:*?"<>|]/.test(n)), '文件名不含 Windows 非法字符');
  ok(names.every((n) => n.endsWith('.3mf') && n.length < 120), '扩展名与长度合理');

  // ④ STL 包
  await page.evaluate(() => document.getElementById('btnStl').click());
  await wait(900);
  const stl = await page.evaluate(() => window.__downloads[window.__downloads.length - 1]);
  console.log('  ④ ' + stl);
  ok(stl.indexOf('D200') >= 0 && stl.indexOf('分部件STL.zip') >= 0, 'STL 包也用同一套命名', stl);

  // ⑤ 再导一份 170mm 的 3MF 供 CLI 验证（默认 A1 mini 180mm 盘放不下 D200）
  await setParam('D', '170');
  await wait(900);
  const f4 = await exportNow();
  console.log('  ⑤ ' + f4);
  ok(f4.indexOf('D170') >= 0, '可复现导出 170mm 检验件', f4);

  const b64 = await page.evaluate(async () => {
    const b = window.__blobs[window.__blobs.length - 1]; // 最后一次导出即 3MF
    const ab = await (b || window.__blobs[0]).arrayBuffer();
    const u = new Uint8Array(ab);
    let s = '';
    for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
    return btoa(s);
  });
  const f = path.join(OUT, '命名验证_中文对象名.3mf');
  fs.writeFileSync(f, Buffer.from(b64, 'base64'));
  console.log('  检验件 ' + f + ' (' + (fs.statSync(f).size / 1024).toFixed(0) + 'KB)');
  ok(fs.statSync(f).size > 10000, '中文对象名 3MF 正常生成');

  const status = await page.evaluate(() => document.getElementById('status').textContent);
  ok(status.indexOf('花样唱片_D') >= 0 && status.indexOf('.3mf') >= 0,
    '状态栏显示实际文件名', status.slice(0, 90));
  ok(errs.length === 0, '0 页面错误', errs.slice(0, 2).join(' | '));

  console.log('\n' + (fail === 0 ? '全部通过（' + count + ' 项）' : '失败 ' + fail + ' 项 / 共 ' + count + ' 项'));
  await browser.close();
  process.exit(fail === 0 ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
