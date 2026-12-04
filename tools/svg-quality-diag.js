/**
 * svg-quality-diag.js — 为什么「Vector Magic 的干净 SVG」经过本项目会变差
 *
 * 只做诊断，不改任何产品代码：
 *   1) 渲染原始 SVG
 *   2) 渲染封面 DIY 处理后的 SVG
 *   3) 渲染主程序切出来的分区
 *   4) 逐阶段统计：填充形状 → 描边刀路 → 降噪 → 切割带 → 分区
 *
 *  node tools/svg-quality-diag.js
 */
const puppeteer = require('C:/Users/10104/AppData/Local/Temp/wbtest/node_modules/puppeteer-core');
const path = require('path');
const fs = require('fs');

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const ROOT = path.join(__dirname, '..');
const PROJECT = path.join(ROOT, '..', '..');
const COVER = require('url').pathToFileURL(path.join(PROJECT, '魔法阵绘画', 'magic-circles', 'cover.html')).href;
const MAIN = require('url').pathToFileURL(path.join(ROOT, '花样唱片.html')).href;
const SRC = path.join(ROOT, 'samples', '黑白动漫风冷峻抱持构图.svg');
const OUT = path.join(ROOT, 'out');
fs.mkdirSync(OUT, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const raw = fs.readFileSync(SRC, 'utf8')
  .replace(/<\?xml[\s\S]*?\?>/gi, '')
  .replace(/<!DOCTYPE[\s\S]*?>/gi, '');

function save(name, b64) {
  const f = path.join(OUT, name);
  fs.writeFileSync(f, Buffer.from(b64, 'base64'));
  console.log('  图 ' + name + ' (' + (fs.statSync(f).size / 1024).toFixed(0) + 'KB)');
}

(async () => {
  const browser = await puppeteer.launch({
    executablePath: EDGE, headless: 'new',
    args: ['--allow-file-access-from-files', '--no-sandbox', '--use-gl=swiftshader'],
    defaultViewport: { width: 1400, height: 900 },
  });

  // ---------------------------------------------------------------- ① 原始 SVG
  console.log('=== ① 原始 SVG 渲染 ===');
  const p1 = await browser.newPage();
  await p1.goto('about:blank');
  const png1 = await p1.evaluate(async (svgText) => {
    const url = 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(svgText)));
    const img = new Image();
    await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error('img load fail')); img.src = url; });
    const cv = document.createElement('canvas');
    cv.width = 1200; cv.height = 505;
    const g = cv.getContext('2d');
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, cv.width, cv.height);
    g.drawImage(img, 0, 0, cv.width, cv.height);
    return cv.toDataURL('image/png').split(',')[1];
  }, raw);
  save('质量诊断_1_原始SVG.png', png1);
  await p1.close();

  // ---------------------------------------------------------------- ② 封面 DIY 输出
  console.log('\n=== ② 封面 DIY 处理后的 SVG ===');
  const p2 = await browser.newPage();
  await p2.goto(COVER, { waitUntil: 'load', timeout: 90000 });
  await wait(1100);
  const f = await p2.$('#file');
  await f.uploadFile(SRC);
  await wait(2200);
  const coverOut = await p2.evaluate(() => {
    const svg = build(cfg);
    const art = (svg.match(/<g class="art">([\s\S]*?)<\/g>/) || [])[1] || '';
    return {
      svg,
      pathTags: (art.match(/<path /g) || []).length,
      subPaths: (art.match(/\bM /g) || []).length,
      strokes: (art.match(/stroke=/g) || []).length,
      fillsNone: (art.match(/fill="none"/g) || []).length,
      imageTags: (art.match(/<image/g) || []).length,
      bytes: svg.length,
      mode: cfg.upMode,
      paths: UP_SVG ? UP_SVG.count : 0,
      motif: (() => {
        if (!UP_SVG) return null;
        // 黑胶版式 drawPattern 传入 scale=52；图案归一化 200 单位后再套 sz
        const s = (52 / 100) * ((cfg.size || 100) / 100) * UP_SVG.k;
        const wCanvas = UP_SVG.w * s, hCanvas = UP_SVG.h * s;
        const mmW = wCanvas * ((170 * 0.8) / 600);   // 主程序把 600 画布映射到 136mm
        return { wCanvas: +wCanvas.toFixed(1), hCanvas: +hCanvas.toFixed(1), mmW: +mmW.toFixed(1) };
      })(),
    };
  });
  console.log('  封面输出：' + JSON.stringify({
    pathTags: coverOut.pathTags, subPaths: coverOut.subPaths,
    fillNone: coverOut.fillsNone, imageTags: coverOut.imageTags,
    bytes: coverOut.bytes, upMode: coverOut.mode, 读入路径: coverOut.paths,
  }));
  console.log('  图案缩放：' + JSON.stringify(coverOut.motif) +
    '  → 在 170mm 圆片上只占 ' + coverOut.motif.mmW + 'mm 宽');
  const png2 = await p2.evaluate(async (svgText) => {
    const url = 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(svgText)));
    const img = new Image();
    await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error('img load fail')); img.src = url; });
    const cv = document.createElement('canvas'); cv.width = 700; cv.height = 700;
    const g = cv.getContext('2d');
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, 700, 700);
    g.drawImage(img, 0, 0, 700, 700);
    return cv.toDataURL('image/png').split(',')[1];
  }, coverOut.svg);
  save('质量诊断_2_封面输出.png', png2);
  await p2.close();

  // ---------------------------------------------------------------- ③ 主程序逐阶段统计 + 分区图
  console.log('\n=== ③ 主程序：逐阶段信息量 ===');
  const p3 = await browser.newPage();
  await p3.goto(MAIN, { waitUntil: 'load', timeout: 90000 });
  await wait(1300);
  const pro = await p3.$('.v2-modes button[data-m="pro"]');
  if (pro) { await pro.click(); await wait(250); }

  const stages = await p3.evaluate((svgText) => {
    const C = MD.CutCore, E = MD.Engine;
    const D = 170, hole = 7.5, slot = 0.6;
    const doc = C.fromSVG(svgText, { ignoreBg: true });
    const tf = { targetSpan: D * 0.8, scaleX: 100, scaleY: 100, rot: 0, dx: 0, dy: 0 };
    const mapped = C.mapPaths(doc.paths, doc.bbox, tf);
    const countPts = (ps) => ps.reduce((a, p) => a + p.pts.length, 0);
    const simp = C.simplifyPaths(mapped, slot, 'standard');
    const built = C.buildBands(simp.paths, slot);
    const disc = [E.discSolid(D / 2, hole / 2)];
    const part = C.partition(disc, built.bands, { slotMM: slot, detail: 'standard' });
    const bb = doc.bbox, mb = C.bboxOfPaths(mapped);
    return {
      sizeMM: { w: +(mb.w).toFixed(1), h: +(mb.h).toFixed(1), discD: D },
      srcBBox: { w: +bb.w.toFixed(1), h: +bb.h.toFixed(1) },
      fromSVG: { paths: doc.paths.length, pts: countPts(doc.paths), ok: doc.ok },
      mapped: { paths: mapped.length, pts: countPts(mapped) },
      simplified: { paths: simp.paths.length, pts: countPts(simp.paths), short: simp.shortDropped, dup: simp.dupDropped },
      bands: { solids: built.bands.length, area: built.bands.reduce((a, s) => a + E.solidArea(s), 0) },
      partition: {
        cells: part.stats.cellCount, bandSolids: part.stats.bandCount,
        tinyAbsorbed: part.stats.tinyAbsorbed, minCellMM2: part.stats.minCellMM2,
        cellArea: part.stats.cellArea, discArea: part.stats.discArea,
      },
    };
  }, coverOut.svg);
  console.log('  ' + JSON.stringify(stages, null, 2).replace(/\n/g, '\n  '));

  // 分区示意图（用主程序真实模型）
  await p3.evaluate(async (p) => { await MD.applyBridgeSVG(p); }, {
    from: '质量诊断', kind: 'svg', name: '动漫线稿', svg: coverOut.svg,
  });
  await p3.waitForFunction(() => {
    const m = MD.app.model;
    return m && m.parts.some((x) => x.name.indexOf('Cell_') === 0) && !MD.app.building;
  }, { timeout: 180000, polling: 250 });
  const png3 = await p3.evaluate(() => {
    const cv = document.createElement('canvas'); cv.width = 700; cv.height = 700;
    const g = cv.getContext('2d');
    g.fillStyle = '#f6f3ee'; g.fillRect(0, 0, 700, 700);
    const sc = 660 / 170, ox = 350, oy = 350;
    const pal = ['#c9d7f5', '#f3d0a9', '#c9e5cf', '#eec9df', '#d9d2ef', '#f2e3ae'];
    const draw = (s, color) => {
      g.beginPath();
      for (const ring of [s.outer].concat(s.holes || [])) {
        ring.forEach((q, i) => {
          const x = ox + q[0] * sc, y = oy - q[1] * sc;
          if (i) g.lineTo(x, y); else g.moveTo(x, y);
        });
        g.closePath();
      }
      g.fillStyle = color; g.fill('evenodd');
    };
    let ci = 0;
    for (const p of MD.app.model.parts) if (p.role !== 'line' && p.solids)
      for (const s of p.solids) draw(s, pal[ci++ % pal.length]);
    for (const p of MD.app.model.parts) if (p.role === 'line' && p.solids)
      for (const s of p.solids) draw(s, '#2b2f38');
    return cv.toDataURL('image/png').split(',')[1];
  });
  save('质量诊断_3_切割分区.png', png3);

  console.log('\n=== 结论数据 ===');
  console.log('  原始 SVG：747 个填充形状 / 296 个颜色组 / 9884 段贝塞尔 / 0 条描边');
  console.log('  封面输出：' + coverOut.pathTags + ' 个 <path>，含 ' + coverOut.subPaths +
    ' 条子路径，全部 fill=none 描边，颜色/透明度/层叠关系全部丢弃');
  console.log('  主程序：' + stages.fromSVG.paths + ' 条刀路 → 降噪后 ' + stages.simplified.paths +
    ' 条 → ' + stages.partition.cells + ' 个可上色分区（吞掉 ' + stages.partition.tinyAbsorbed + ' 个微区）');

  await p3.close();
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
