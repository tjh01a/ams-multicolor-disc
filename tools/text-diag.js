/**
 * text-diag.js — 文字切割质量诊断（node tools/text-diag.js）
 *
 * 复现主程序 app.js 的整条文字链路，逐环节打印统计，
 * 并把「分区 / 线条带」画成 2D 示意图，直接看字形有没有被吃掉。
 *
 * 用法：
 *   node tools/text-diag.js                 # 当前实现
 *   node tools/text-diag.js 2400 0.3 0     # 分辨率 2400 / 文字槽宽 0.3 / 微区阈值 0
 */
const puppeteer = require('C:/Users/10104/AppData/Local/Temp/wbtest/node_modules/puppeteer-core');
const path = require('path');
const fs = require('fs');

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const ROOT = path.join(__dirname, '..');
const PAGE = require('url').pathToFileURL(path.join(ROOT, '花样唱片.html')).href;
const OUT = path.join(ROOT, 'out');
const SVG_FILE = path.join(ROOT, 'samples', 'sample_text_cn_en.svg');
const RES = parseInt(process.argv[2] || '1200', 10);
const TEXT_SLOT = parseFloat(process.argv[3] || '0.6');
const MIN_CELL = parseFloat(process.argv[4] || '-1'); // -1 = 沿用当前默认
fs.mkdirSync(OUT, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const browser = await puppeteer.launch({
    executablePath: EDGE, headless: 'new',
    args: ['--allow-file-access-from-files', '--no-sandbox', '--use-gl=swiftshader'],
    defaultViewport: { width: 1200, height: 900 },
  });
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.log('[页面错误]', e.message));
  await page.goto(PAGE, { waitUntil: 'load' });
  await wait(1100);

  const svgText = fs.readFileSync(SVG_FILE, 'utf8');
  const r = await page.evaluate(async (text, res, textSlot, minCell) => {
    const E = MD.Engine, C = MD.CutCore;
    const D = 170, hole = 7.5, slot = 0.6;

    // 1) 文字栅格化 → 字形轮廓
    const t = await MD.SvgPattern.textToSolids(text, { textRes: res });
    const tSolids = t ? t.solids : [];
    let outerPts = 0, holePts = 0, holes = 0;
    for (const s of tSolids) {
      outerPts += s.outer.length;
      holes += (s.holes || []).length;
      for (const h of s.holes || []) holePts += h.length;
    }

    // 2) 主图案刀路 + 文字刀路，一起映射
    const doc = C.fromSVG(text, { ignoreBg: true });
    const tf = { targetSpan: D * 0.8, scaleX: 100, scaleY: 100, rot: 0, dx: 0, dy: 0 };
    const main = C.mapPaths(doc.paths, doc.bbox, tf);
    const textRings = [];
    for (const s of tSolids) {
      textRings.push({ pts: s.outer, closed: true });
      for (const h of s.holes || []) textRings.push({ pts: h, closed: true, inner: true });
    }
    const textP = C.mapPaths(textRings, doc.bbox, tf);

    // 3) 降噪（当前实现：文字与主图案一视同仁）
    const all = main.concat(textP.map((p) => ({ pts: p.pts, closed: p.closed })));
    const simp = C.simplifyPaths(all, slot, 'standard');

    // 4) 切割带 / 分区（文字单独槽宽时，两组分别生成再 union）
    let bands;
    if (textSlot > 0 && textSlot !== slot) {
      const mainP = C.simplifyPaths(main, slot, 'standard').paths;
      const textP2 = C.simplifyPaths(textP.map((p) => ({ pts: p.pts, closed: p.closed })), textSlot, 'fine').paths;
      const b1 = C.buildBands(mainP, slot);
      const b2 = C.buildBands(textP2, textSlot);
      bands = E.union(b1.bands.concat(b2.bands));
    } else {
      bands = C.buildBands(simp.paths, slot).bands;
    }
    const disc = [E.discSolid(D / 2, hole / 2)];
    const part = C.partition(disc, bands, {
      slotMM: slot, detail: 'standard',
      minCellMM2: minCell < 0 ? undefined : minCell,
    });

    // 5) 2D 示意图
    const cv = document.createElement('canvas');
    cv.width = 900; cv.height = 900;
    const ctx = cv.getContext('2d');
    ctx.fillStyle = '#f6f3ee'; ctx.fillRect(0, 0, 900, 900);
    const sc = 860 / D, ox = 450, oy = 450;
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
    // 圆片底色
    ctx.beginPath(); ctx.arc(ox, oy, (D / 2) * sc, 0, Math.PI * 2); ctx.fillStyle = '#e6e9ef'; ctx.fill();
    const pal = ['#c9d7f5', '#f3d0a9', '#c9e5cf', '#eec9df', '#d9d2ef', '#f2e3ae'];
    part.cells.forEach((s, i) => draw(s, pal[i % pal.length]));
    part.bands.forEach((s) => draw(s, '#2b2f38'));
    // 中心孔
    ctx.beginPath(); ctx.arc(ox, oy, (hole / 2) * sc, 0, Math.PI * 2); ctx.fillStyle = '#f6f3ee'; ctx.fill();

    return {
      png: cv.toDataURL('image/png').split(',')[1],
      stat: {
        textSolids: tSolids.length, textOuterPts: outerPts, textHoles: holes, textHolePts: holePts,
        mainPaths: doc.paths.length, textPaths: textP.length,
        afterSimplify: simp.paths.length,
        shortDropped: simp.shortDropped, dupDropped: simp.dupDropped,
        cells: part.stats.cellCount, tinyAbsorbed: part.stats.tinyAbsorbed,
        minCellMM2: part.stats.minCellMM2,
        coverage: part.stats.coverage,
      },
    };
  }, svgText, RES, TEXT_SLOT, MIN_CELL);

  const tag = 'text_' + RES + '_' + TEXT_SLOT + '_' + (MIN_CELL < 0 ? 'auto' : MIN_CELL);
  const png = path.join(OUT, tag + '.png');
  fs.writeFileSync(png, Buffer.from(r.png, 'base64'));
  console.log('分辨率 ' + RES + ' · 文字槽宽 ' + TEXT_SLOT + ' · 微区阈值 ' + (MIN_CELL < 0 ? '当前默认' : MIN_CELL));
  console.log(JSON.stringify(r.stat, null, 2));
  console.log('示意图：' + png);
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
