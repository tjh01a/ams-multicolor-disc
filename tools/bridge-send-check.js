/**
 * bridge-send-check.js — 「发送到 AMS 圆片」的窗口行为回归
 *
 * 场景 A（主程序已打开）：只发数据、不新开标签；A 通过 storage 事件即时收到并弹提示。
 * 场景 B（主程序未打开）：才新开一个带数据的主程序标签，且绝不是 about:blank。
 *
 *   node tools/bridge-send-check.js
 */
const puppeteer = require('C:/Users/10104/AppData/Local/Temp/wbtest/node_modules/puppeteer-core');
const path = require('path');

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const ROOT = path.join(__dirname, '..');
const PROJECT = path.join(ROOT, '..', '..');
const MAGIC = path.join(PROJECT, '魔法阵绘画', 'magic-circles');
const A = require('url').pathToFileURL(path.join(ROOT, '花样唱片.html')).href;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const SOURCES = [
  { name: '唱片封面 DIY', file: 'cover.html', prepare: '' },
  { name: '魔法阵图鉴', file: 'index.html', prepare: 'try{open(DATA[0].idx);}catch(e){}' },
  { name: '魔法阵工坊', file: 'editor.html', prepare: '' },
];

let fail = 0, count = 0;
function ok(cond, label, extra) {
  count++;
  if (!cond) fail++;
  console.log((cond ? '  通过  ' : '  失败  ') + label + (extra ? '   ' + extra : ''));
}
const urlOf = (file) => require('url').pathToFileURL(path.join(MAGIC, file)).href;

(async () => {
  const browser = await puppeteer.launch({
    executablePath: EDGE, headless: 'new',
    args: ['--allow-file-access-from-files', '--no-sandbox', '--use-gl=swiftshader'],
    defaultViewport: { width: 1440, height: 940 },
  });

  // ---------------------------------------------------------------- 场景 A：主程序已打开
  console.log('=== 场景 A：主程序已经开着 → 不新开标签 ===');
  const aPage = await browser.newPage();
  const aErrs = [];
  aPage.on('pageerror', (e) => aErrs.push(e.message));
  await aPage.goto(A, { waitUntil: 'load', timeout: 90000 });
  await wait(1300);
  ok(await aPage.evaluate(() => !!(window.Bridge && Bridge.isMainAlive())),
    '主程序心跳已启动');

  for (const s of SOURCES) {
    const src = await browser.newPage();
    await src.goto(urlOf(s.file), { waitUntil: 'load', timeout: 90000 });
    await wait(1100);
    await src.waitForFunction(() => !!window.Bridge, { timeout: 12000 }).catch(() => {});
    if (s.prepare) await src.evaluate((p) => { try { eval(p); } catch (e) { /* ignore */ } }, s.prepare);
    await wait(250);

    const before = (await browser.pages()).length;
    const aliveBefore = await src.evaluate(() => window.Bridge.isMainAlive());
    await src.click('#btnSendDisc');
    await wait(1400);
    const after = (await browser.pages()).length;

    ok(aliveBefore, s.name + ' 检测到主程序已打开');
    ok(after === before, s.name + ' 点击后窗口数不变（没有新标签）', before + ' → ' + after);

    const aState = await aPage.evaluate(() => ({
      cells: document.querySelectorAll('.v2-inbox .libCell').length,
      toast: (document.getElementById('toast') || {}).textContent || '',
      title: document.title,
    }));
    ok(aState.cells > 0, s.name + ' 数据即时送达主程序', aState.cells + ' 项素材');
    ok(aState.toast.indexOf('收到') >= 0 || aState.title.indexOf('收到新素材') >= 0,
      s.name + ' 主程序给出可见提示', aState.toast.slice(0, 40));
    await src.close();
  }
  ok(aErrs.length === 0, '主程序 0 页面错误', aErrs.slice(0, 2).join(' | '));

  // ---------------------------------------------------------------- 场景 B：主程序未打开
  console.log('\n=== 场景 B：主程序没开 → 才新开一个标签 ===');
  await aPage.close();          // pagehide 会清掉心跳
  await wait(500);
  const src = await browser.newPage();
  const srcErrs = [];
  src.on('pageerror', (e) => srcErrs.push(e.message));
  await src.goto(urlOf('cover.html'), { waitUntil: 'load', timeout: 90000 });
  await wait(1100);
  await src.waitForFunction(() => !!window.Bridge, { timeout: 12000 }).catch(() => {});
  // 双保险：确保心跳确实不在（关闭事件可能没触发）
  await src.evaluate(() => { try { localStorage.removeItem('amsdoc.alive'); } catch (e) {} });

  const beforeB = (await browser.pages()).length;
  const popupP = new Promise((res) => {
    const timer = setTimeout(() => res(null), 8000);
    src.once('popup', (w) => { clearTimeout(timer); res(w); });
  });
  await src.click('#btnSendDisc');
  const popup = await popupP;
  await wait(1700);
  const afterB = (await browser.pages()).length;
  ok(afterB === beforeB + 1, '确实新开了一个标签', beforeB + ' → ' + afterB);
  ok(!!popup, '捕获到新窗口');
  if (popup) {
    const info = await popup.evaluate(() => ({
      href: location.href, title: document.title,
      inbox: !!document.querySelector('.v2-inbox'),
      cells: document.querySelectorAll('.v2-inbox .libCell').length,
      hasMD: !!(window.MD && MD.app),
    })).catch((e) => ({ href: 'ERR ' + e.message, title: '', inbox: false, cells: 0, hasMD: false }));
    ok(info.href.indexOf('about:blank') < 0 && info.title.indexOf('AMS') >= 0 && info.hasMD,
      '新标签是主程序、不是空白页', info.title);
    ok(info.inbox && info.cells > 0, '新标签收到素材', info.cells + ' 项');
    await popup.close();
  }
  ok(srcErrs.length === 0, '发送页 0 页面错误', srcErrs.slice(0, 2).join(' | '));
  await src.close();

  console.log('\n' + (fail === 0 ? '全部通过（' + count + ' 项）' : '失败 ' + fail + ' 项 / 共 ' + count + ' 项'));
  await browser.close();
  process.exit(fail === 0 ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
