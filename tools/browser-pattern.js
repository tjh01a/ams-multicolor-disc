// 图案上传 / 导出 冒烟测试
const puppeteer = require('C:/Users/10104/AppData/Local/Temp/wbtest/node_modules/puppeteer-core');
const fs = require('fs');
const path = require('path');

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PAGE = require('url').pathToFileURL(require('path').join(__dirname, '..', '花样唱片.html')).href;
const OUT = require('path').join(__dirname, '..', 'out');
const SAMPLES = require('path').join(__dirname, '..', 'samples');
fs.mkdirSync(OUT, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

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

  const client = await page.target().createCDPSession();
  await client.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: OUT });

  await page.goto(PAGE, { waitUntil: 'load', timeout: 60000 });
  await wait(1200);

  // 1) 两色 SVG
  await page.click('#srcTabs button[data-src="file"]');
  let input = await page.$('#file');
  await input.uploadFile(path.join(SAMPLES, 'sample_svg_2color.svg'));
  await wait(1500);
  console.log('SVG 2色:', await page.evaluate(() => document.getElementById('status').textContent),
    '|', await page.evaluate(() => document.getElementById('fileInfo').textContent));
  await page.screenshot({ path: path.join(OUT, 'ui-svg2.png') });

  // 合并关闭 → 部件数应增加
  await page.click('#merge');
  await wait(1000);
  console.log('SVG 2色(不合并):', await page.evaluate(() => document.getElementById('status').textContent));
  await page.click('#merge');
  await wait(900);

  // 2) 三色 SVG
  input = await page.$('#file');
  await input.uploadFile(path.join(SAMPLES, 'sample_svg_3color.svg'));
  await wait(1600);
  console.log('SVG 3色:', await page.evaluate(() => document.getElementById('status').textContent),
    '|', await page.evaluate(() => document.getElementById('fileInfo').textContent));
  await page.screenshot({ path: path.join(OUT, 'ui-svg3.png') });

  // 导出 3MF
  await page.click('#btnExport');
  await wait(2500);
  const f1 = path.join(OUT, 'multicolor_disc_with_pattern.3mf');
  if (fs.existsSync(f1)) { fs.renameSync(f1, path.join(OUT, 'test_svg3.3mf')); console.log('导出 test_svg3.3mf'); }
  else console.log('!! 未生成 3MF');

  // 3) 三色 PNG
  input = await page.$('#file');
  await input.uploadFile(path.join(SAMPLES, 'sample_png_3color.png'));
  await wait(2500);
  console.log('PNG:', await page.evaluate(() => document.getElementById('status').textContent),
    '|', await page.evaluate(() => document.getElementById('fileInfo').textContent));
  await page.screenshot({ path: path.join(OUT, 'ui-png.png') });

  await page.click('#btnExport');
  await wait(2500);
  if (fs.existsSync(f1)) { fs.renameSync(f1, path.join(OUT, 'test_png3.3mf')); console.log('导出 test_png3.3mf'); }

  // 4) 放大图案 + 旋转
  await page.evaluate(() => {
    const s = document.getElementById('pScale');
    s.value = 140; s.dispatchEvent(new Event('input', { bubbles: true }));
    const r = document.getElementById('prot');
    r.value = 25; r.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await wait(1200);
  console.log('缩放旋转:', await page.evaluate(() => document.getElementById('status').textContent));
  await page.screenshot({ path: path.join(OUT, 'ui-png-xform.png') });

  // 5) 俯视图
  await page.click('#btnTop');
  await wait(600);
  await page.screenshot({ path: path.join(OUT, 'ui-top.png') });

  // 6) 说明弹窗
  await page.click('#btnHelp');
  await wait(400);
  await page.screenshot({ path: path.join(OUT, 'ui-help.png') });
  await page.click('#btnCloseHelp');

  console.log('控制台日志', logs.length);
  logs.slice(0, 15).forEach((l) => console.log('  ' + l));
  await browser.close();
})().catch((e) => { console.error('测试失败', e); process.exit(1); });
