const puppeteer = require('C:/Users/10104/AppData/Local/Temp/wbtest/node_modules/puppeteer-core');
const path = require('path');
const fs = require('fs');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PAGE = require('url').pathToFileURL(require('path').join(__dirname, '..', '花样唱片.html')).href;
const OUT = require('path').join(__dirname, '..', 'out');
fs.mkdirSync(OUT, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function fresh(page) {
  await page.evaluate(() => { location.reload(); });
  await wait(1500);
  await page.evaluate(() => {
    const set = (id, v) => { const el = document.getElementById(id); el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); };
    set('D', '60'); set('N', '1'); set('T', '0.2');
  });
  await wait(600);
  await page.click('#srcTabs button[data-src="file"]');
  await wait(300);
  await (await page.$('#file')).uploadFile(path.join('C:/Users/10104/Downloads', 'QQ20261104-200312.svg'));
  await wait(3500);
}

async function dump(page) {
  return page.evaluate(() => {
    const m = MD.app.model;
    let pts = 0;
    for (const p of m.parts) pts += p.mesh.positions.length / 3;
    return { status: document.getElementById('status').textContent.slice(0, 46),
             parts: m.parts.map((p) => p.name), pts, bad: m.stats.meshBad,
             tris: m.stats.triangles };
  });
}

async function exportB64(page, name) {
  return page.evaluate(async (nm) => {
    const m = MD.app.model;
    const parts = m.parts.map((p) => ({ name: p.name, mesh: p.mesh, extruder: 1 }));
    const buf = await MD.ThreeMF.build3mf(parts, { plateCenter: [128, 128], objectName: nm });
    let s = '';
    const CH = 0x8000;
    for (let i = 0; i < buf.length; i += CH) s += String.fromCharCode.apply(null, buf.subarray(i, i + CH));
    return btoa(s);
  }, name);
}

(async () => {
  const browser = await puppeteer.launch({ executablePath: EDGE, headless: 'new', args: ['--allow-file-access-from-files', '--no-sandbox', '--use-gl=swiftshader'], defaultViewport: { width: 1440, height: 940 } });
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.log('[e]', e.message));
  await page.goto(PAGE, { waitUntil: 'load' });
  await wait(1200);

  // A) 叠加 1 层（和用户的 L1_ 文件同设置）
  await fresh(page);
  await page.click('#segLayers button[data-l="1"]');
  await wait(400);
  await page.click('#segStack button[data-stack="over"]');
  await wait(900);
  let info = await dump(page);
  console.log('A) 叠加1层:', JSON.stringify(info));
  fs.writeFileSync(path.join(OUT, 'new_layered1.3mf'), Buffer.from(await exportB64(page, 'SVG纹理_叠加1层_60mm'), 'base64'));

  // B) 累加（平面拼色）
  await fresh(page);
  await page.evaluate(() => { document.getElementById('T').value = '0.2'; document.getElementById('T').dispatchEvent(new Event('input', { bubbles: true })); });
  await wait(600);
  info = await dump(page);
  console.log('B) 累加:', JSON.stringify(info));
  fs.writeFileSync(path.join(OUT, 'new_flat.3mf'), Buffer.from(await exportB64(page, 'SVG纹理_平面拼色_60mm'), 'base64'));

  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
