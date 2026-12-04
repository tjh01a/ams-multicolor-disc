const puppeteer = require('C:/Users/10104/AppData/Local/Temp/wbtest/node_modules/puppeteer-core');
const path = require('path');
const fs = require('fs');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PAGE = require('url').pathToFileURL(require('path').join(__dirname, '..', '花样唱片.html')).href;
const OUT = require('path').join(__dirname, '..', 'out');
fs.mkdirSync(OUT, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function build(page, withText, name) {
  await page.evaluate(() => { location.reload(); });
  await wait(1500);
  await page.click('#segDisc button[data-d="170"]');
  await wait(400);
  await page.click('#segLayers button[data-l="3"]');
  await wait(400);
  await page.click('#segStack button[data-stack="over"]');
  await wait(900);
  if (withText) {
    await page.click('#paintLayers button[data-layer="2"]');
    await wait(500);
    await page.click('#srcTabs button[data-src="text"]');
    await wait(400);
    await page.evaluate(() => {
      const c = document.getElementById('txtContent');
      c.value = 'HELLO';
      c.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await wait(1500);
  }
  const b64 = await page.evaluate(async (nm) => {
    const m = MD.app.model;
    const parts = m.parts.map((p) => ({ name: p.name, mesh: p.mesh, extruder: 1 }));
    const buf = await MD.ThreeMF.build3mf(parts, { plateCenter: [90, 90], objectName: nm });
    let s = '';
    const CH = 0x8000;
    for (let i = 0; i < buf.length; i += CH) s += String.fromCharCode.apply(null, buf.subarray(i, i + CH));
    return btoa(s);
  }, name);
  fs.writeFileSync(path.join(OUT, name + '.3mf'), Buffer.from(b64, 'base64'));
  console.log('built', name);
}

(async () => {
  const browser = await puppeteer.launch({ executablePath: EDGE, headless: 'new', args: ['--allow-file-access-from-files', '--no-sandbox', '--use-gl=swiftshader'], defaultViewport: { width: 1440, height: 940 } });
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.log('[e]', e.message));
  await page.goto(PAGE, { waitUntil: 'load' });
  await wait(1200);
  await build(page, false, 'plain3');
  await build(page, true, 'text3');
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
