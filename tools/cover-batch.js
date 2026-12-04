/**
 * cover-batch.js — 封面 DIY 批次压力测试（P1 补充轮）
 *
 *   node tools/cover-batch.js
 *
 * 输入来源：真实打开 `魔法阵绘画/magic-circles/cover.html`，
 *   用页面自己的 build() / PRESETS / randomize() 产出用户会拿到的 SVG，
 *   而不是另写一份「理想化」的测试图。
 *
 * 覆盖：
 *   A 组：12 种版式 × (color/line) × (white/transparent) = 48 组，**全部做几何自检**
 *   B 组：6 组「⚄ 随机组合」自定义封面 = 6 组自检
 *   其中 12 版式(line/white) + 6 随机 = **18 份导出可直接导入拓竹的 3MF**
 *
 * 产物：out/P1封面_*.3mf、out/P1封面批次_统计.json
 */
const puppeteer = require('C:/Users/10104/AppData/Local/Temp/wbtest/node_modules/puppeteer-core');
const path = require('path');
const fs = require('fs');

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const ROOT = path.join(__dirname, '..');                       // 花样唱片/multicolor-disc
const PROJECT = path.join(ROOT, '..', '..');                  // 拓竹唱片样式工具
const PAGE_A = require('url').pathToFileURL(path.join(ROOT, '花样唱片.html')).href;
const PAGE_C = require('url').pathToFileURL(path.join(PROJECT, '魔法阵绘画', 'magic-circles', 'cover.html')).href;
const OUT = path.join(ROOT, 'out');
fs.mkdirSync(OUT, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const safe = (s) => String(s).replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 24);

(async () => {
  const browser = await puppeteer.launch({
    executablePath: EDGE, headless: 'new',
    args: ['--allow-file-access-from-files', '--no-sandbox', '--use-gl=swiftshader'],
    defaultViewport: { width: 1440, height: 940 },
  });

  // ---- 封面 DIY：取真实产出的 SVG ----
  const pageC = await browser.newPage();
  pageC.on('pageerror', (e) => console.log('[封面页错误]', e.message));
  await pageC.goto(PAGE_C, { waitUntil: 'load' });
  await wait(900);

  const cases = await pageC.evaluate(() => {
    const out = [];
    const keys = Object.keys(PRESETS);
    // A 组：12 版式 × 2 模式 × 2 背景 —— 全部自检，只有 line/white 导出 3MF
    keys.forEach((k, i) => {
      for (const mode of ['color', 'line']) {
        for (const bg of ['white', 'transparent']) {
          const c = { ...cfg, preset: k, useUpload: false, mode, bg, repeat: 1, orbit: 0, rot: 0 };
          const tag = String(i + 1).padStart(2, '0') + '_' + PRESETS[k].label;
          out.push({
            name: '版式' + tag + '_' + mode + '_' + bg,
            label: PRESETS[k].label,
            group: 'preset',
            export: mode === 'line' && bg === 'white',
            fileTag: 'P1封面_' + String(i + 1).padStart(2, '0') + '_' + PRESETS[k].label,
            svg: build(c),
          });
        }
      }
    });
    // B 组：6 组随机组合（复现「⚄ 随机组合」按钮），全部导出
    for (let i = 0; i < 6; i++) {
      randomize();
      cfg.useUpload = false;
      const tag = '随机' + String(i + 1).padStart(2, '0');
      out.push({
        name: tag + '_' + cfg.preset + '_' + cfg.pattern + '_' + cfg.mode + '_' + cfg.bg,
        label: PRESETS[cfg.preset].label,
        group: 'random',
        export: true,
        fileTag: 'P1封面_' + tag + '_' + PRESETS[cfg.preset].label,
        meta: { size: cfg.size, rot: cfg.rot, repeat: cfg.repeat, pattern: cfg.pattern },
        svg: build(cfg),
      });
    }
    return out;
  });
  console.log('封面 DIY 产出 SVG：' + cases.length + ' 组（48 版式组合 + 6 随机）\n');
  await pageC.close();

  // ---- 主程序：新内核切割 + 导出 ----
  const pageA = await browser.newPage();
  pageA.on('pageerror', (e) => console.log('[主程序页错误]', e.message));
  await pageA.goto(PAGE_A, { waitUntil: 'load' });
  await wait(1100);
  await pageA.addScriptTag({ path: path.join(ROOT, 'js', 'cut-core.js') });
  await wait(200);
  const ready = await pageA.evaluate(() => !!(window.MD && MD.CutCore && MD.ThreeMF && MD.SvgPattern));
  if (!ready) { console.error('新内核未就绪'); await browser.close(); process.exit(1); }

  const rows = [];
  let bad = 0, cliCount = 0;
  for (const c of cases) {
    const res = await pageA.evaluate(async (svgText, opts, needExport) => {
      const r = MD.CutCore.cut(svgText, opts);
      if (!r.ok) return { ok: false, error: r.error, warnings: r.warnings };
      const o = {
        ok: true,
        stats: r.stats,
        warnings: r.warnings,
        names: r.parts.map((p) => p.name),
      };
      if (needExport) {
        const parts = r.parts.map((p) => ({ name: p.name, mesh: p.mesh, extruder: 1 }));
        const buf = await MD.ThreeMF.build3mf(parts, { plateCenter: [128, 128], objectName: 'CoverP1' });
        let s = '';
        const CH = 0x8000;
        for (let i = 0; i < buf.length; i += CH) s += String.fromCharCode.apply(null, buf.subarray(i, i + CH));
        o.b64 = btoa(s);
      }
      return o;
    }, c.svg, { D: 170, hole: 7.5, slotMM: 0.6, thickness: 0.4, detail: 'standard', lineSplit: false }, c.export);

    if (!res.ok) {
      console.log('  失败  ' + c.name + ' → ' + res.error);
      bad++;
      rows.push({ name: c.name, ok: false, error: res.error });
      continue;
    }
    const s = res.stats;
    const healthy = s.meshBad === 0 && s.openEdges === 0 && s.nonManifold === 0 && Math.abs(s.coverage - 1) < 0.005;
    if (!healthy) bad++;
    let file = '';
    if (c.export && res.b64) {
      file = path.join(OUT, safe(c.fileTag) + '_170mm.3mf');
      fs.writeFileSync(file, Buffer.from(res.b64, 'base64'));
      cliCount++;
    }
    rows.push({
      name: c.name, group: c.group, export: c.export, file,
      cells: s.cellCount, parts: s.partCount, tris: s.triangles,
      coverage: s.coverage, meshBad: s.meshBad, open: s.openEdges, nm: s.nonManifold,
      tiny: s.tinyAbsorbed, rawPaths: s.rawPathCount, paths: s.pathCount,
      ok: healthy, warnings: res.warnings,
    });
    console.log((healthy ? '  通过  ' : '  异常  ') + c.name.padEnd(46) +
      ' 分区 ' + String(s.cellCount).padStart(3) +
      ' 部件 ' + String(s.partCount).padStart(3) +
      ' 三角 ' + String(s.triangles).padStart(6) +
      ' 守恒 ' + (s.coverage * 100).toFixed(3) + '%' +
      ' 开放 ' + s.openEdges + ' 非流形 ' + s.nonManifold +
      (c.export ? '  → 3MF' : ''));
  }

  await browser.close();
  const report = path.join(OUT, 'P1封面批次_统计.json');
  fs.writeFileSync(report, JSON.stringify(rows, null, 2));
  const exported = rows.filter((r) => r.export && r.ok).length;
  console.log('\n汇总：自检 ' + rows.length + ' 组，异常 ' + bad + ' 组；导出 3MF ' + exported + ' 份');
  console.log('统计文件：' + report);
  process.exit(bad === 0 ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
