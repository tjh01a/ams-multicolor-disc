/**
 * text-compare.js — 文字切割「改进前 / 改进后」对照（node tools/text-compare.js）
 *
 * 走的是**主程序真实链路**：上传 SVG → 切换「文字精细模式」→ 取 MD.app.model。
 * 产物：
 *   out/文字_旧_*.png / .3mf     关闭精细模式（旧行为：字腔被微区吸收吞掉）
 *   out/文字_精细_*.png / .3mf  开启精细模式（字腔保护 + 2400 分辨率 + 细槽）
 */
const puppeteer = require('C:/Users/10104/AppData/Local/Temp/wbtest/node_modules/puppeteer-core');
const path = require('path');
const fs = require('fs');

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const ROOT = path.join(__dirname, '..');
const PAGE = require('url').pathToFileURL(path.join(ROOT, '花样唱片.html')).href;
const OUT = path.join(ROOT, 'out');
const SVG_FILE = path.join(ROOT, 'samples', 'sample_text_cn_en.svg');
fs.mkdirSync(OUT, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function capture(page, tag) {
  const r = await page.evaluate(async (tag) => {
    const m = MD.app.model;
    const cv = document.createElement('canvas');
    cv.width = 900; cv.height = 900;
    const ctx = cv.getContext('2d');
    ctx.fillStyle = '#f6f3ee'; ctx.fillRect(0, 0, 900, 900);
    const D = 170, hole = 7.5, sc = 860 / D, ox = 450, oy = 450;
    ctx.beginPath(); ctx.arc(ox, oy, (D / 2) * sc, 0, Math.PI * 2);
    ctx.fillStyle = '#e6e9ef'; ctx.fill();
    const pal = ['#c9d7f5', '#f3d0a9', '#c9e5cf', '#eec9df', '#d9d2ef', '#f2e3ae'];
    let ci = 0;
    const draw = (s, color) => {
      ctx.beginPath();
      for (const ring of [s.outer].concat(s.holes || [])) {
        ring.forEach((p, i) => {
          const x = ox + p[0] * sc, y = oy - p[1] * sc;
          if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
        });
        ctx.closePath();
      }
      ctx.fillStyle = color; ctx.fill('evenodd');
    };
    // 先画分区，再画线条带（线条压在上面，看得清字形）
    for (const p of m.parts) if (p.role !== 'line') for (const s of p.solids || []) draw(s, pal[ci++ % pal.length]);
    for (const p of m.parts) if (p.role === 'line') for (const s of p.solids || []) draw(s, '#2b2f38');
    ctx.beginPath(); ctx.arc(ox, oy, (hole / 2) * sc, 0, Math.PI * 2);
    ctx.fillStyle = '#f6f3ee'; ctx.fill();

    const parts = m.parts.map((p) => ({ name: p.name, mesh: p.mesh, extruder: 1 }));
    const buf = await MD.ThreeMF.build3mf(parts, { plateCenter: [128, 128], objectName: tag });
    let b = '';
    for (let i = 0; i < buf.length; i += 0x8000) {
      b += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
    }
    return {
      png: cv.toDataURL('image/png').split(',')[1],
      b64: btoa(b),
      stat: {
        parts: m.parts.length, cells: m.stats.cells,
        tris: m.stats.triangles, meshBad: m.stats.meshBad,
        tinyAbsorbed: m.stats.tinyAbsorbed, protectedCells: m.stats.protectedCells,
        coverage: m.stats.coverage,
        textRings: MD.app.cutDoc && MD.app.cutDoc.textRings ? MD.app.cutDoc.textRings.length : 0,
        textHoles: MD.app.cutDoc && MD.app.cutDoc.textHoles ? MD.app.cutDoc.textHoles.length : 0,
      },
    };
  }, tag);
  const png = path.join(OUT, '文字_' + tag + '.png');
  const mf = path.join(OUT, '文字_' + tag + '_170mm.3mf');
  fs.writeFileSync(png, Buffer.from(r.png, 'base64'));
  fs.writeFileSync(mf, Buffer.from(r.b64, 'base64'));
  console.log('[' + tag + '] ' + JSON.stringify(r.stat));
  console.log('    示意图 ' + png);
  console.log('    3MF    ' + mf + '  (' + (fs.statSync(mf).size / 1024).toFixed(0) + 'KB)');
  return r.stat;
}

(async () => {
  const browser = await puppeteer.launch({
    executablePath: EDGE, headless: 'new',
    args: ['--allow-file-access-from-files', '--no-sandbox', '--use-gl=swiftshader'],
    defaultViewport: { width: 1440, height: 940 },
  });
  const page = await browser.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.goto(PAGE, { waitUntil: 'load' });
  await wait(1100);
  // 操作原有控件前先切到「高级模式」
  const proBtn = await page.$('.v2-modes button[data-m="pro"]');
  if (proBtn) { await proBtn.click(); await wait(250); }
  await page.click('#segDisc button[data-d="170"]').catch(() => {});
  await page.click('#srcTabs button[data-src="file"]');
  await wait(250);
  await (await page.$('#file')).uploadFile(SVG_FILE);
  await wait(2000);

  const toggle = (on) => page.evaluate((on) => {
    const el = document.getElementById('cutTextFine');
    el.checked = on;
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }, on);

  console.log('=== A 关闭文字精细模式（旧行为） ===');
  await toggle(false); await wait(2200);
  const a = await capture(page, '旧');

  console.log('\n=== B 开启文字精细模式（新） ===');
  await toggle(true); await wait(3000);
  const b = await capture(page, '精细');

  console.log('\n=== 对比 ===');
  console.log('可上色分区：' + a.cells + ' → ' + b.cells +
    '（' + (b.cells > a.cells ? '+' : '') + (b.cells - a.cells) + '）');
  console.log('被吸收的微区：' + a.tinyAbsorbed + ' → ' + b.tinyAbsorbed);
  console.log('受保护的字腔：' + (a.protectedCells || 0) + ' → ' + (b.protectedCells || 0));
  console.log('页面错误：' + errs.length);
  await browser.close();
  process.exit(b.cells > a.cells && b.meshBad === 0 && errs.length === 0 ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
