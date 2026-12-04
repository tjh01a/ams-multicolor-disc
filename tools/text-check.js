const puppeteer = require('C:/Users/10104/AppData/Local/Temp/wbtest/node_modules/puppeteer-core');
const path = require('path');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PAGE = require('url').pathToFileURL(require('path').join(__dirname, '..', '花样唱片.html')).href;
const OUT = require('path').join(__dirname, '..', 'out');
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
  await page.click('#srcTabs button[data-src="text"]');
  await wait(1500);
  console.log('默认:', await page.evaluate(() => document.getElementById('status').textContent), '|', await page.evaluate(() => document.getElementById('txtInfo').textContent));
  await page.click('#btnTop');
  await wait(500);
  await page.screenshot({ path: path.join(OUT, 'text-arc.png') });

  const shot = async (name, setup) => {
    await page.evaluate(setup);
    await wait(1800);
    await page.screenshot({ path: path.join(OUT, 'text-' + name + '.png') });
    console.log(name.padEnd(10), await page.evaluate(() => document.getElementById('status').textContent),
      '|', await page.evaluate(() => document.getElementById('txtInfo').textContent));
  };

  await shot('double', () => {
    document.getElementById('txtLayout').value = 'doubleArc';
    document.getElementById('txtLayout').dispatchEvent(new Event('change', { bubbles: true }));
    const c = document.getElementById('txtContent');
    c.value = 'STARLIGHT MEMORY\n月光的记忆';
    c.dispatchEvent(new Event('input', { bubbles: true }));
  });

  await shot('line', () => {
    document.getElementById('txtLayout').value = 'line';
    document.getElementById('txtLayout').dispatchEvent(new Event('change', { bubbles: true }));
    const c = document.getElementById('txtContent');
    c.value = '魔法少女\nMAGIC GIRL';
    c.dispatchEvent(new Event('input', { bubbles: true }));
  });

  await shot('repeat', () => {
    document.getElementById('txtLayout').value = 'repeat';
    document.getElementById('txtLayout').dispatchEvent(new Event('change', { bubbles: true }));
    const c = document.getElementById('txtContent');
    c.value = 'SAKURA ';
    c.dispatchEvent(new Event('input', { bubbles: true }));
    const r = document.getElementById('txtRepeat');
    r.value = '4'; r.dispatchEvent(new Event('input', { bubbles: true }));
  });

  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
