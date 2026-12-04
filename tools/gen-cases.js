// 从页面内直接取出 3MF 字节，生成一批验收用的模型文件
const puppeteer = require('C:/Users/10104/AppData/Local/Temp/wbtest/node_modules/puppeteer-core');
const fs = require('fs');
const path = require('path');

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PAGE = require('url').pathToFileURL(require('path').join(__dirname, '..', '花样唱片.html')).href;
const OUT = require('path').join(__dirname, '..', 'out');
const SAMPLES = require('path').join(__dirname, '..', 'samples');
fs.mkdirSync(OUT, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function grab(page, name) {
  const b64 = await page.evaluate(async () => {
    const st = MD.app;
    const m = st.model;
    const parts = m.parts.map((p) => ({ name: p.name, mesh: p.mesh, extruder: p.extruder }));
    const buf = await MD.ThreeMF.build3mf(parts, { plateCenter: [128, 128], objectName: 'Disc' });
    let s = '';
    const CH = 0x8000;
    for (let i = 0; i < buf.length; i += CH) s += String.fromCharCode.apply(null, buf.subarray(i, i + CH));
    return btoa(s);
  });
  fs.writeFileSync(path.join(OUT, name + '.3mf'), Buffer.from(b64, 'base64'));
  const info = await page.evaluate(() => ({
    status: document.getElementById('status').textContent,
    parts: MD.app.model.parts.length,
    names: MD.app.model.parts.slice(0, 6).map((p) => p.name),
  }));
  console.log(name.padEnd(22), info.parts, '部件', info.names.join(','));
}

(async () => {
  const browser = await puppeteer.launch({
    executablePath: EDGE, headless: 'new',
    args: ['--allow-file-access-from-files', '--no-sandbox', '--disable-gpu', '--use-gl=swiftshader'],
    defaultViewport: { width: 1500, height: 960 },
  });
  const page = await browser.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  await page.goto(PAGE, { waitUntil: 'load' });
  await wait(1200);

  // A. 4 等分基础盘
  await grab(page, 'case_a_4sector');

  // B. 3 等分 + 中心孔 8mm
  await page.evaluate(() => {
    const n = document.getElementById('N'); n.value = '3'; n.dispatchEvent(new Event('input', { bubbles: true }));
    const h = document.getElementById('hole'); h.value = '8'; h.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await wait(900);
  await grab(page, 'case_b_3sector_hole8');

  // C. 2 色 SVG，平面拼色
  await page.evaluate(() => {
    const h = document.getElementById('hole'); h.value = '0'; h.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.click('#srcTabs button[data-src="file"]');
  await wait(200);
  await (await page.$('#file')).uploadFile(path.join(SAMPLES, 'sample_svg_2color.svg'));
  await wait(1600);
  await grab(page, 'case_c_svg2');

  // D. 3 色 SVG，关闭合并
  await page.click('#merge');
  await wait(300);
  await (await page.$('#file')).uploadFile(path.join(SAMPLES, 'sample_svg_3color.svg'));
  await wait(1700);
  await grab(page, 'case_d_svg3_nomerge');
  await page.click('#merge');
  await wait(600);

  // E. 3 色 PNG
  await (await page.$('#file')).uploadFile(path.join(SAMPLES, 'sample_png_3color.png'));
  await wait(2200);
  await grab(page, 'case_e_png3');
  await page.screenshot({ path: path.join(OUT, 'ui-case-e.png') });

  // F. 棋盘格 4x4 不合并（16 部件）
  await page.click('#srcTabs button[data-src="texture"]');
  await page.select('#texSel', 'chess');
  await wait(300);
  await page.click('#merge');
  await wait(900);
  await grab(page, 'case_f_chess16');
  await page.screenshot({ path: path.join(OUT, 'ui-case-f.png') });
  await page.click('#merge');

  // G. 同心圆环 3 环
  await page.select('#texSel', 'rings');
  await wait(900);
  await grab(page, 'case_g_rings3');

  // H. 浮雕模式 + 波浪
  await page.select('#texSel', 'waves');
  await wait(300);
  await page.click('#modes .mode[data-mode="relief"]');
  await wait(900);
  await grab(page, 'case_h_relief');
  await page.screenshot({ path: path.join(OUT, 'ui-case-h.png') });

  // J. 点阵（大量小部件，验证性能与部件数）
  await page.select('#texSel', 'dots');
  await wait(1200);
  await grab(page, 'case_j_dots');
  await page.screenshot({ path: path.join(OUT, 'ui-case-j.png') });

  // I. 极限：蜂窝细格（部件数上限保护）
  await page.click('#modes .mode[data-mode="flat"]');
  await page.select('#texSel', 'honeycomb');
  await wait(300);
  await page.evaluate(() => {
    const inputs = document.querySelectorAll('#texParams input[data-tp]');
    if (inputs[0]) { inputs[0].value = '3'; inputs[0].dispatchEvent(new Event('input', { bubbles: true })); }
  });
  await wait(1200);
  await page.click('#merge'); // 关闭合并 → 部件数暴涨
  await wait(1500);
  const warn = await page.evaluate(() => document.getElementById('warns').textContent.trim());
  const exDisabled = await page.evaluate(() => document.getElementById('btnExport').disabled);
  console.log('蜂窝细格提示:', warn.slice(0, 90) || '(无)', '| 导出按钮禁用:', exDisabled);
  await page.screenshot({ path: path.join(OUT, 'ui-case-i-limit.png') });

  console.log('页面错误:', errs.length ? errs.slice(0, 5) : '无');
  await browser.close();
})().catch((e) => { console.error('测试失败', e); process.exit(1); });
