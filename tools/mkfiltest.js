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

  await page.click('#segDisc button[data-d="170"]');
  await wait(500);
  await page.click('#segLayers button[data-l="3"]');
  await wait(500);
  await page.click('#segStack button[data-stack="over"]');
  await wait(1000);

  // 三个整圆层（N=1，排除扇区干扰），每层一种耗材
  await page.evaluate(() => {
    const n = document.getElementById('N');
    n.value = '1';
    n.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await wait(1000);

  const b64 = await page.evaluate(async () => {
    const m = MD.app.model;
    const parts = m.parts.map((p) => {
      const layer = p.layer || 1;
      return { name: p.name, mesh: p.mesh, extruder: layer }; // L1→1, L2→2, L3→3
    });
    const buf = await MD.ThreeMF.build3mf(parts, { plateCenter: [90, 90], objectName: 'LayerFilamentTest' });
    let s = '';
    const CH = 0x8000;
    for (let i = 0; i < buf.length; i += CH) s += String.fromCharCode.apply(null, buf.subarray(i, i + CH));
    return btoa(s);
  });
  fs.writeFileSync(path.join(OUT, 'layerfil.3mf'), Buffer.from(b64, 'base64'));
  console.log('built, parts:', await page.evaluate(() => MD.app.model.parts.map((p) => p.name + '@E' + (p.layer || 1)).join(',')));
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
