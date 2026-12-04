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
  await wait(1000);
  await page.click('#segDisc button[data-d="170"]');
  await wait(400);
  await page.click('#segLayers button[data-l="3"]');
  await wait(400);
  await page.click('#segStack button[data-stack="over"]');
  await wait(900);

  // 层1 = 上传 SVG（用现成样例），层2/3 = 纯扇形
  await page.click('#srcTabs button[data-src="file"]');
  await wait(300);
  await (await page.$('#file')).uploadFile(path.join(__dirname, '..', 'samples', 'sample_svg_3color.svg'));
  await wait(1800);

  const rows = await page.evaluate(() => MD.app.model.parts.map((p) => {
    const P = p.mesh.positions;
    let zmin = 1e9, zmax = -1e9, rmax = 0;
    for (let i = 0; i < P.length; i += 3) {
      zmin = Math.min(zmin, P[i + 2]); zmax = Math.max(zmax, P[i + 2]);
      rmax = Math.max(rmax, Math.hypot(P[i], P[i + 1]));
    }
    return { name: p.name, z: [ +zmin.toFixed(3), +zmax.toFixed(3) ], rmax: +rmax.toFixed(1), tris: p.stats.triangles };
  }));
  console.log(JSON.stringify(rows, null, 1));
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
