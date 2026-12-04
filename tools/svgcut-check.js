const puppeteer = require('C:/Users/10104/AppData/Local/Temp/wbtest/node_modules/puppeteer-core');
const path = require('path');
const fs = require('fs');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PAGE = require('url').pathToFileURL(require('path').join(__dirname, '..', '花样唱片.html')).href;
const OUT = require('path').join(__dirname, '..', 'out');
fs.mkdirSync(OUT, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const browser = await puppeteer.launch({ executablePath: EDGE, headless: 'new', args: ['--allow-file-access-from-files', '--no-sandbox', '--use-gl=swiftshader'], defaultViewport: { width: 1440, height: 940 } });
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.log('[e]', e.message));
  await page.goto(PAGE, { waitUntil: 'load' });
  await wait(1100);

  // 唱片 200 + 上传 SVG 当纹理切割
  await page.click('#segDisc button[data-d="170"]');
  await wait(600);
  await page.click('#srcTabs button[data-src="file"]');
  await wait(300);
  await (await page.$('#file')).uploadFile(path.join(__dirname, '..', 'samples', 'sample_svg_3color.svg'));
  await wait(1800);

  console.log('状态:', await page.evaluate(() => document.getElementById('status').textContent));
  console.log('部件:', await page.evaluate(() => MD.app.model.parts.map((p) => p.name).join(',')));
  console.log('模式:', await page.evaluate(() => MD.app.layers.mode));

  await page.click('#btnTop');
  await wait(500);
  await page.screenshot({ path: path.join(OUT, 'svg-cut.png') });

  const b64 = await page.evaluate(async () => {
    const m = MD.app.model;
    const parts = m.parts.map((p) => ({ name: p.name, mesh: p.mesh, extruder: 1 }));
    const buf = await MD.ThreeMF.build3mf(parts, { plateCenter: [128, 128], objectName: 'SvgCut' });
    let s = '';
    const CH = 0x8000;
    for (let i = 0; i < buf.length; i += CH) s += String.fromCharCode.apply(null, buf.subarray(i, i + CH));
    return btoa(s);
  });
  fs.writeFileSync(path.join(OUT, 'svgcut.3mf'), Buffer.from(b64, 'base64'));
  console.log('导出', (fs.statSync(path.join(OUT, 'svgcut.3mf')).size / 1024).toFixed(0) + 'KB');
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
