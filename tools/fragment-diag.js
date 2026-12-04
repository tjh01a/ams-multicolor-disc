/**
 * fragment-diag.js — 「上色时细碎分区」来源诊断
 *
 * 对照 vinyl-engine 的 clean_trace.py / logo.ts 思路，量化当前链路到底把什么切碎了：
 *   ① 矢量化 SVG 的浅色（白纸/抗锯齿）图层是否全被当成切线
 *   ② 覆盖画布的边框路径
 *   ③ 复合子路径（多个 M）造成的直线弦
 *   ④ 切割带 / 微区吸收产生的小碎片
 *   ⑤ 文字栅格化轮廓的碎片
 *
 *  node tools/fragment-diag.js
 */
const puppeteer = require('C:/Users/10104/AppData/Local/Temp/wbtest/node_modules/puppeteer-core');
const path = require('path');
const fs = require('fs');
const ROOT = path.join(__dirname, '..');
const A = require('url').pathToFileURL(path.join(ROOT, '花样唱片.html')).href;
const SVG = fs.readFileSync('C:/Users/10104/Pictures/沉睡的几何华服少女.svg', 'utf8');
const TEXT = fs.readFileSync(path.join(ROOT, 'samples', 'sample_with_text.svg'), 'utf8');

(async () => {
  const b = await puppeteer.launch({
    executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    headless: 'new', args: ['--allow-file-access-from-files', '--no-sandbox', '--use-gl=swiftshader'],
    protocolTimeout: 600000,
  });
  const p = await b.newPage();
  p.on('pageerror', (e) => console.log('[pageerror]', e.message));
  await p.goto(A, { waitUntil: 'load' });

  const r = await p.evaluate((svgText, textSvg) => {
    const CUT = MD.CutCore, E = MD.Engine, SVG = MD.SvgPattern;
    const clean = (s) => s.replace(/<\?xml[\s\S]*?\?>/gi, '').replace(/<!DOCTYPE[\s\S]*?>/gi, '');
    const doc = new DOMParser().parseFromString(clean(svgText), 'image/svg+xml');
    const vb = doc.documentElement.getAttribute('viewBox').split(/[\s,]+/).map(Number);
    const lum = (hex) => {
      const c = String(hex).replace('#', '');
      if (!/^[0-9a-f]{6}$/i.test(c)) return 128;
      return 0.299 * parseInt(c.slice(0, 2), 16) + 0.587 * parseInt(c.slice(2, 4), 16) + 0.114 * parseInt(c.slice(4, 6), 16);
    };
    const paths = Array.from(doc.querySelectorAll('path'));
    let light = 0, dark = 0, frame = 0, multi = 0, subs = 0;
    const darkTexts = [];
    for (const el of paths) {
      const d = el.getAttribute('d') || '';
      const fill = el.getAttribute('fill') || '#000000';
      const mCount = (d.match(/\bM\s/g) || []).length;
      subs += mCount;
      if (mCount > 1) multi++;
      if (lum(fill) >= 200) light++;
      else {
        dark++;
        if (darkTexts.length < 600) darkTexts.push(d);
      }
      // 覆盖整个画布的路径
      const nums = (d.match(/-?\d+(?:\.\d+)?/g) || []).map(Number);
      if (nums.length >= 4) {
        const xs = nums.filter((_, i) => i % 2 === 0), ys = nums.filter((_, i) => i % 2 === 1);
        const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
        if (w >= vb[2] * 0.9 && h >= vb[3] * 0.9) frame++;
      }
    }

    const tf = { targetSpan: 136, scaleX: 100, scaleY: 100, rot: 0, dx: 0, dy: 0 };
    const run = (text) => {
      const parsed = CUT.fromSVG(text, { ignoreBg: true });
      const mapped = CUT.mapPaths(parsed.paths, parsed.bbox, tf);
      const simp = CUT.simplifyPaths(mapped, 0.6, 'standard');
      const built = CUT.buildBands(simp.paths, 0.6);
      const part = CUT.partition([E.discSolid(85, 3.75)], built.bands, { slotMM: 0.6, detail: 'standard' });
      const made = CUT.partsFromCells(part.cells, part.bands, { thickness: 1, splitLines: false });
      const lines = made.parts.find((x) => x.name === 'Lines');
      const areas = (built.bands || []).map((s) => Math.abs(E.solidArea(s)));
      return {
        paths: parsed.paths.length,
        pts: parsed.paths.reduce((a, x) => a + x.pts.length, 0),
        simplified: simp.paths.length,
        shortDropped: simp.shortDropped, dupDropped: simp.dupDropped,
        bands: built.bands.length,
        bandFragmentsUnder1mm2: areas.filter((a) => a < 1).length,
        bandArea: Math.round(areas.reduce((a, x) => a + x, 0)),
        cells: part.stats.cellCount,
        tinyAbsorbed: part.stats.tinyAbsorbed,
        parts: made.parts.length,
        lineSolids: lines ? lines.solids.length : 0,
        lineFragmentsUnder1mm2: lines ? lines.solids.filter((s) => Math.abs(E.solidArea(s)) < 1).length : 0,
      };
    };

    // 当前链路：整张 SVG 原样喂进去
    const before = run(svgText);
    // 参考 vinyl-engine：只保留深色层、去掉画布边框、拆复合子路径
    const root = doc.documentElement;
    const bb = root.getAttribute('viewBox');
    const kept = [];
    for (const el of paths) {
      const fill = el.getAttribute('fill') || '#000000';
      if (lum(fill) >= 200) continue;
      const d = el.getAttribute('d') || '';
      const parts2 = d.split(/(?=\s*M\s)/).map((s) => s.trim()).filter((s) => s.startsWith('M'));
      for (const one of parts2) kept.push(`<path d="${one}" fill="none" stroke="#111" stroke-width="1"/>`);
    }
    const cleaned = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${bb}">${kept.join('')}</svg>`;
    const after = run(cleaned);

    return {
      svg: { total: paths.length, light, dark, frame, multiPaths: multi, subpaths: subs, viewBox: bb },
      before, after, cleanedPaths: kept.length,
    };
  }, SVG, TEXT);

  // 文字诊断（单独跑，textToSolids 是 async）
  const t = await p.evaluate(async (textSvg) => {
    const S = MD.SvgPattern, E = MD.Engine;
    const res = await S.textToSolids(textSvg, { textRes: 2400 });
    const solids = res ? res.solids : [];
    let pts = 0, holes = 0, tiny = 0;
    for (const s of solids) {
      pts += s.outer.length;
      holes += (s.holes || []).length;
      for (const h of s.holes || []) pts += h.length;
      if (Math.abs(E.ringArea(s.outer)) < 4) tiny++;
    }
    return { solids: solids.length, holes, pts, tinySolids: tiny, count: res ? res.count : 0 };
  }, TEXT);

  console.log('=== 输入 SVG 结构 ===');
  console.log(JSON.stringify(r.svg, null, 2));
  console.log('\n=== 当前链路（全部图层当切线）===');
  console.log(JSON.stringify(r.before, null, 2));
  console.log('\n=== 参考 vinyl-engine 清理后（只留深色墨线）===');
  console.log('清理后路径数 ' + r.cleanedPaths);
  console.log(JSON.stringify(r.after, null, 2));
  console.log('\n=== 文字（当前栅格化轮廓）===');
  console.log(JSON.stringify(t, null, 2));
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
