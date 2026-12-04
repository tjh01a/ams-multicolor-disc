// 浏览器冒烟测试：打开页面 → 采集控制台错误 → 截图 → 导出 3MF
const puppeteer = require('C:/Users/10104/AppData/Local/Temp/wbtest/node_modules/puppeteer-core');
const fs = require('fs');
const path = require('path');

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PAGE = require('url').pathToFileURL(require('path').join(__dirname, '..', '花样唱片.html')).href;
const OUT = require('path').join(__dirname, '..', 'out');
fs.mkdirSync(OUT, { recursive: true });

(async () => {
  const browser = await puppeteer.launch({
    executablePath: EDGE,
    headless: 'new',
    args: ['--allow-file-access-from-files', '--no-sandbox', '--disable-gpu', '--use-gl=swiftshader'],
    defaultViewport: { width: 1500, height: 960, deviceScaleFactor: 1 },
  });
  const page = await browser.newPage();
  const logs = [];
  page.on('console', (m) => logs.push('[' + m.type() + '] ' + m.text()));
  page.on('pageerror', (e) => logs.push('[pageerror] ' + e.message));
  page.on('requestfailed', (r) => logs.push('[reqfail] ' + r.url() + ' ' + (r.failure() || {}).errorText));

  await page.goto(PAGE, { waitUntil: 'load', timeout: 60000 });
  await new Promise((r) => setTimeout(r, 1500));
  // UI 重构默认「小白一键」会收起高级卡片，本测试要操作原有控件 → 切高级模式
  const proBtn = await page.$('.v2-modes button[data-m="pro"]');
  if (proBtn) { await proBtn.click(); await new Promise((r) => setTimeout(r, 250)); }

  const stat = await page.evaluate(() => ({
    parts: document.getElementById('stParts').textContent,
    tris: document.getElementById('stTris').textContent,
    check: document.getElementById('stCheck').textContent,
    status: document.getElementById('status').textContent,
    legend: document.querySelectorAll('#legend .lg-i').length,
    canvas: !!document.querySelector('#view'),
  }));
  console.log('初始状态', JSON.stringify(stat));

  await page.screenshot({ path: path.join(OUT, 'ui-default.png') });

  // 切到纹理：棋盘格
  await page.click('#srcTabs button[data-src="texture"]');
  await new Promise((r) => setTimeout(r, 900));
  console.log('棋盘格', await page.evaluate(() => document.getElementById('status').textContent));
  await page.screenshot({ path: path.join(OUT, 'ui-chess.png') });

  // 同心圆环
  await page.select('#texSel', 'rings');
  await new Promise((r) => setTimeout(r, 900));
  console.log('圆环', await page.evaluate(() => document.getElementById('status').textContent));

  // 波浪 + 浮雕
  await page.select('#texSel', 'waves');
  await new Promise((r) => setTimeout(r, 400));
  await page.click('#modes .mode[data-mode="relief"]');
  await new Promise((r) => setTimeout(r, 900));
  console.log('波浪浮雕', await page.evaluate(() => document.getElementById('status').textContent));
  await page.screenshot({ path: path.join(OUT, 'ui-waves-relief.png') });

  // 回到平面 + 合并关闭
  await page.click('#modes .mode[data-mode="flat"]');
  await page.click('#merge');
  await new Promise((r) => setTimeout(r, 900));
  console.log('波浪不合并', await page.evaluate(() => document.getElementById('status').textContent));

  // 导出 3MF
  const client = await page.target().createCDPSession();
  await client.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: OUT });
  await page.click('#srcTabs button[data-src="texture"]');
  await page.select('#texSel', 'chess');
  await new Promise((r) => setTimeout(r, 800));
  await page.click('#btnExport');
  await new Promise((r) => setTimeout(r, 2500));

  fs.writeFileSync(path.join(OUT, 'console.log'), logs.join('\n'), 'utf8');
  console.log('控制台日志条数', logs.length);
  logs.slice(0, 20).forEach((l) => console.log('  ' + l));
  await browser.close();
})().catch((e) => { console.error('测试失败', e); process.exit(1); });
