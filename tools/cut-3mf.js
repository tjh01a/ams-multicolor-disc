/**
 * cut-3mf.js — P1 检验件生成器（不接 UI，直接在浏览器里调用新内核）
 *
 *   node tools/cut-3mf.js
 *
 * 产物：out/P1_*.3mf —— 可直接导入 Bambu Studio 检查「每个分区一个部件、可逐块填色」。
 * 对照数据会打印到控制台：分区数 / 部件数 / 面积守恒 / 开放边 / 非流形 / 三角面。
 */
const puppeteer = require('C:/Users/10104/AppData/Local/Temp/wbtest/node_modules/puppeteer-core');
const path = require('path');
const fs = require('fs');

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const ROOT = path.join(__dirname, '..');
const PAGE = require('url').pathToFileURL(path.join(ROOT, '花样唱片.html')).href;
const OUT = path.join(ROOT, 'out');
const USER_LINEART = path.join(ROOT, 'samples', 'sample_lineart.svg');
fs.mkdirSync(OUT, { recursive: true });

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const CASES = [
  {
    name: 'P1_图案库魔法阵_新内核_170mm',
    svg: null, // 用页面内 MD.MagicLib 现场生成
    opts: { D: 170, hole: 7.5, slotMM: 0.7, thickness: 0.4, detail: 'standard', lineSplit: false },
  },
  {
    name: 'P1_用户白底线稿_新内核_170mm',
    file: USER_LINEART,
    opts: { D: 170, hole: 7.5, slotMM: 0.6, thickness: 0.4, detail: 'standard', lineSplit: false },
  },
  {
    name: 'P1_填充式SVG_新内核_170mm',
    file: path.join(ROOT, 'samples', 'sample_svg_3color.svg'),
    opts: { D: 170, hole: 7.5, slotMM: 0.6, thickness: 0.4, detail: 'standard', lineSplit: false },
  },
  {
    name: 'P1_图案库魔法阵_线条可多色_170mm',
    svg: null,
    opts: { D: 170, hole: 7.5, slotMM: 0.7, thickness: 0.4, detail: 'standard', lineSplit: true },
  },
  {
    name: 'P1_图案库魔法阵_简_170mm',
    svg: null,
    opts: { D: 170, hole: 7.5, slotMM: 0.7, thickness: 0.4, detail: 'simple', lineSplit: false },
  },
  {
    name: 'P1_图案库魔法阵_精细_170mm',
    svg: null,
    opts: { D: 170, hole: 7.5, slotMM: 0.7, thickness: 0.4, detail: 'fine', lineSplit: false },
  },
];

(async () => {
  const browser = await puppeteer.launch({
    executablePath: EDGE, headless: 'new',
    args: ['--allow-file-access-from-files', '--no-sandbox', '--use-gl=swiftshader'],
    defaultViewport: { width: 1440, height: 940 },
  });
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.log('[页面错误]', e.message));
  await page.goto(PAGE, { waitUntil: 'load' });
  await wait(1200);
  await page.addScriptTag({ path: path.join(ROOT, 'js', 'cut-core.js') });
  await wait(200);

  const ready = await page.evaluate(() => !!(window.MD && MD.CutCore && MD.MagicLib && MD.SvgPattern && MD.ThreeMF));
  if (!ready) { console.error('新内核或依赖未加载成功'); await browser.close(); process.exit(1); }
  console.log('页面依赖就绪：CutCore / MagicLib / SvgPattern / ThreeMF\n');

  for (const c of CASES) {
    let text;
    if (c.file) {
      if (!fs.existsSync(c.file)) { console.log('跳过（文件不存在）:', c.file); continue; }
      text = fs.readFileSync(c.file, 'utf8');
    } else {
      text = await page.evaluate(() => MD.MagicLib.toSVG('mandala', { variant: 7, density: 1.2, lineWidth: 1.2 }));
    }

    const res = await page.evaluate(async (svgText, opts) => {
      const r = MD.CutCore.cut(svgText, opts);
      if (!r.ok) return { ok: false, error: r.error, warnings: r.warnings };
      const parts = r.parts.map((p) => ({ name: p.name, mesh: p.mesh, extruder: 1 }));
      const buf = await MD.ThreeMF.build3mf(parts, { plateCenter: [128, 128], objectName: 'CutCoreP1' });
      let s = '';
      const CH = 0x8000;
      for (let i = 0; i < buf.length; i += CH) s += String.fromCharCode.apply(null, buf.subarray(i, i + CH));
      return {
        ok: true,
        b64: btoa(s),
        stats: r.stats,
        warnings: r.warnings,
        names: r.parts.map((p) => p.name),
      };
    }, text, c.opts);

    if (!res.ok) {
      console.log('[' + c.name + '] 失败：' + res.error, res.warnings || '');
      continue;
    }
    const f = path.join(OUT, c.name + '.3mf');
    fs.writeFileSync(f, Buffer.from(res.b64, 'base64'));
    const s = res.stats;
    console.log('[' + c.name + ']');
    console.log('  分区 ' + s.cellCount + ' 个 / 部件 ' + s.partCount + ' 个 / 三角面 ' + s.triangles);
    console.log('  面积守恒 ' + (s.coverage * 100).toFixed(3) + '%  ·  meshBad ' + s.meshBad +
      '  ·  开放边 ' + s.openEdges + '  ·  非流形 ' + s.nonManifold);
    console.log('  刀路 ' + s.rawPathCount + ' → 降噪后 ' + s.pathCount +
      '  ·  微小分区吸收 ' + s.tinyAbsorbed + '  ·  槽宽 ' + s.slotMM + 'mm');
    console.log('  部件名 ' + res.names.slice(0, 8).join(', ') + (res.names.length > 8 ? ' …' : ''));
    console.log('  文件 ' + (fs.statSync(f).size / 1024).toFixed(0) + 'KB  →  ' + f);
    if (res.warnings && res.warnings.length) console.log('  提示 ' + res.warnings.join(' / '));
    console.log('');
  }

  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
