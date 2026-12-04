const puppeteer = require('C:/Users/10104/AppData/Local/Temp/wbtest/node_modules/puppeteer-core');
const path = require('path');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PAGE = require('url').pathToFileURL(require('path').join(__dirname, '..', '花样唱片.html')).href;
const OUT = require('path').join(__dirname, '..', 'out');
const SAMPLES = require('path').join(__dirname, '..', 'samples');
const fs = require('fs');
fs.mkdirSync(OUT, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const browser = await puppeteer.launch({ executablePath: EDGE, headless: 'new', args: ['--allow-file-access-from-files', '--no-sandbox', '--use-gl=swiftshader'], defaultViewport: { width: 1400, height: 900 } });
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.log('[e]', e.message));
  page.on('console', (m) => { if (m.type() === 'error') console.log('[c]', m.text()); });
  await page.goto(PAGE, { waitUntil: 'load' });
  await wait(1000);

  // 1) 纯拼豆（无图案）
  await page.click('#srcTabs button[data-src="bead"]');
  await wait(1200);
  console.log('纯拼豆:', await page.evaluate(() => document.getElementById('beadInfo').textContent));
  console.log('  状态:', await page.evaluate(() => document.getElementById('status').textContent));
  await page.screenshot({ path: path.join(OUT, 'bead-plain.png') });

  // 2) 上传 SVG 后按图案归组
  await page.click('#srcTabs button[data-src="file"]');
  await (await page.$('#file')).uploadFile(path.join(SAMPLES, 'sample_svg_3color.svg'));
  await wait(1800);
  await page.click('#srcTabs button[data-src="bead"]');
  await wait(1500);
  console.log('SVG+拼豆:', await page.evaluate(() => document.getElementById('beadInfo').textContent));
  console.log('  状态:', await page.evaluate(() => document.getElementById('status').textContent));
  const names = await page.evaluate(() => MD.app.model.parts.map((p) => p.name).join(','));
  console.log('  部件:', names);
  await page.screenshot({ path: path.join(OUT, 'bead-svg.png') });

  // 3) 关闭合并 → 逐格
  await page.click('#merge');
  await wait(1500);
  console.log('不合并:', await page.evaluate(() => document.getElementById('beadInfo').textContent),
    '|', await page.evaluate(() => document.getElementById('stParts').textContent), '部件');

  // 4) 导出拼豆（合并）
  await page.click('#merge');
  await wait(1200);
  const b64 = await page.evaluate(async () => {
    const m = MD.app.model;
    const parts = m.parts.map((p) => ({ name: p.name, mesh: p.mesh, extruder: 1 }));
    const buf = await MD.ThreeMF.build3mf(parts, { plateCenter: [128, 128], objectName: 'Bead' });
    let s = '';
    const CH = 0x8000;
    for (let i = 0; i < buf.length; i += CH) s += String.fromCharCode.apply(null, buf.subarray(i, i + CH));
    return btoa(s);
  });
  fs.writeFileSync(path.join(OUT, 'bead_svg.3mf'), Buffer.from(b64, 'base64'));
  console.log('导出 bead_svg.3mf', (fs.statSync(path.join(OUT, 'bead_svg.3mf')).size / 1024).toFixed(0) + 'KB');

  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
