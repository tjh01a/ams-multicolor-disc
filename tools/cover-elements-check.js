/**
 * cover-elements-check.js — 封面 DIY 两个优化点的端到端验收
 *
 *  1) 空白画布 / 逐元素勾选：默认全有 → 空白全无 → 逐项勾选只出现那一项
 *  2) SVG 矢量直读：上传用户的 747 路径 SVG → 不栅格化、输出纯 <path> → 发送到 A 能切割
 *
 *  node tools/cover-elements-check.js
 */
const puppeteer = require('C:/Users/10104/AppData/Local/Temp/wbtest/node_modules/puppeteer-core');
const path = require('path');
const fs = require('fs');

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const ROOT = path.join(__dirname, '..');
const PROJECT = path.join(ROOT, '..', '..');
const C = require('url').pathToFileURL(path.join(PROJECT, '魔法阵绘画', 'magic-circles', 'cover.html')).href;
const A = require('url').pathToFileURL(path.join(ROOT, '花样唱片.html')).href;
const SVG = path.join(ROOT, 'samples', '黑白动漫风冷峻抱持构图.svg');
const OUT = path.join(ROOT, 'out');
fs.mkdirSync(OUT, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

let fail = 0, count = 0;
function ok(cond, label, extra) {
  count++;
  if (!cond) fail++;
  console.log((cond ? '  通过  ' : '  失败  ') + label + (extra ? '   ' + extra : ''));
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
  await page.goto(C, { waitUntil: 'load', timeout: 90000 });
  await wait(1200);

  // ---------------------------------------------------------------- 优化点 1
  console.log('=== 优化点 1：空白模式 / 逐元素勾选 ===');
  const inspect = () => page.evaluate(() => {
    const svg = build(cfg);
    const art = (svg.match(/<g class="art">([\s\S]*?)<\/g>/) || [])[1] || '';
    return {
      paths: (art.match(/<path /g) || []).length,
      texts: (art.match(/<text /g) || []).length,
      hasTitle: art.indexOf('魔法阵夜想曲') >= 0,
      hasArtist: art.indexOf('MOONLIGHT CIRCLE') >= 0,
      hasVol: art.indexOf('Vol.01') >= 0,
      hasArc: /[aA] [\d.]+,[\d.]+/.test(art),
      hasRect: /h 556 v 556/.test(art),
      len: art.length,
      blank: !!cfg.blank,
      show: Object.assign({}, cfg.show),
    };
  });

  const d0 = await inspect();
  ok(d0.paths > 0 && d0.texts > 0, '默认版式元素齐全',
    d0.paths + ' 组路径 / ' + d0.texts + ' 处文字');

  await page.click('#elemChips [data-el="blank"]');
  await wait(300);
  const dB = await inspect();
  ok(dB.blank && dB.paths === 0 && dB.texts === 0 && dB.len < 30,
    '空白画布：什么都不画', dB.paths + ' 路径 / ' + dB.texts + ' 文字');
  await page.screenshot({ path: path.join(OUT, '封面DIY_空白模式.png') });

  await page.click('#elemChips [data-el="title"]');
  await wait(250);
  const dT = await inspect();
  ok(!dT.blank && dT.hasTitle && dT.texts > 0 && dT.paths === 0,
    '只勾主标题 → 只出现标题', dT.texts + ' 处文字 / ' + dT.paths + ' 路径');

  await page.click('#elemChips [data-el="frame"]');
  await wait(250);
  const dF = await inspect();
  ok(dF.paths > 0 && dF.hasRect && !dF.hasArc,
    '再勾外框 → 出现矩形框、仍无纹路圆环', dF.paths + ' 路径');

  await page.click('#elemChips [data-el="rings"]');
  await wait(250);
  const dR = await inspect();
  ok(dR.hasArc, '再勾唱片纹路 → 出现同心圆');

  await page.click('#elemChips [data-el="motif"]');
  await wait(250);
  const dM = await inspect();
  ok(dM.paths > dR.paths, '再勾主体图案 → 图案路径加入', dR.paths + ' → ' + dM.paths + ' 路径');

  // 恢复全开
  await page.click('#elemChips [data-el="blank"]');
  await wait(200);
  await page.click('#elemChips [data-el="blank"]');
  await wait(250);
  const dAll = await inspect();
  ok(!dAll.blank && dAll.paths > 0 && dAll.texts > 0, '取消空白画布 → 全部恢复');

  // ---------------------------------------------------------------- 优化点 2
  console.log('\n=== 优化点 2：上传 SVG 矢量直读 ===');
  const fileInput = await page.$('#file');
  await fileInput.uploadFile(SVG);
  await wait(2200);
  const up = await page.evaluate(() => ({
    mode: cfg.upMode,
    useUpload: cfg.useUpload,
    count: UP_SVG ? UP_SVG.count : 0,
    k: UP_SVG ? UP_SVG.k : 0,
    stat: (document.getElementById('statline') || {}).textContent || '',
    toast: (document.getElementById('toast') || {}).textContent || '',
    svgLen: build(cfg).length,
    hasImage: build(cfg).indexOf('<image') >= 0,
    hasSourcePath: build(cfg).indexOf('M 961.56 0.00') >= 0,
  }));
  ok(up.mode === 'svg' && up.useUpload, '自动切到 SVG 矢量模式', up.mode);
  ok(up.count === 747, '747 条路径全部读入', up.count + ' 条 · 缩放 ' + up.k.toFixed(4));
  ok(!up.hasImage && up.hasSourcePath, '输出是纯矢量 <path>，不是位图贴图',
    (up.svgLen / 1024).toFixed(0) + 'KB');
  ok(up.stat.indexOf('SVG 矢量') >= 0 || up.toast.indexOf('SVG 矢量') >= 0,
    '界面给出矢量模式反馈', (up.stat || up.toast).slice(0, 60));
  await page.screenshot({ path: path.join(OUT, '封面DIY_SVG矢量模式.png') });

  // 发送到 A 的 payload 必须保留矢量图案
  const payload = await page.evaluate(() => window.__amsPayload ? window.__amsPayload() : null);
  ok(!!(payload && payload.svg && payload.svg.indexOf('M 961.56 0.00') >= 0),
    '「发送到 AMS 圆片」带上矢量图案', payload ? (payload.svg.length / 1024).toFixed(0) + 'KB' : '无');

  // ---------------------------------------------------------------- A 侧切割
  console.log('\n=== 发送到主程序并切割 ===');
  const a = await browser.newPage();
  const aErrs = [];
  a.on('pageerror', (e) => aErrs.push(e.message));
  await a.goto(A, { waitUntil: 'load', timeout: 90000 });
  await wait(1300);
  const pro = await a.$('.v2-modes button[data-m="pro"]');
  if (pro) { await pro.click(); await wait(250); }

  const t0 = Date.now();
  let applied = null;
  try {
    // applyBridgeSVG 之后 build() 有 150ms 防抖，必须等真正切完再读模型
    await a.evaluate(async (p) => { await MD.applyBridgeSVG(p); }, payload);
    // 所有 SVG 统一走切线链路，产出 Cell_ 分区
    await a.waitForFunction(() => {
      const m = MD.app.model;
      return m && m.parts.some((x) => x.name.indexOf('Cell_') === 0) && !MD.app.building;
    }, { timeout: 120000, polling: 250 });
    applied = await a.evaluate(() => {
      const m = MD.app.model;
      return {
        okApply: true,
        paths: MD.app.cutDoc ? MD.app.cutDoc.paths.length : 0,
        parts: m.parts.length,
        bad: m.stats.meshBad,
        names: m.parts.slice(0, 3).map((x) => x.name),
        kind: m.stats.kind || 'cut',
      };
    });
  } catch (e) {
    applied = { error: e.message };
  }
  const ms = Date.now() - t0;
  console.log('    耗时 ' + ms + 'ms · ' + JSON.stringify(applied).slice(0, 180));
  ok(!applied.error && applied.okApply && applied.paths > 0,
    '主程序收到矢量切线', applied.paths + ' 条');
  ok(!applied.error && applied.parts > 0 && applied.bad === 0 &&
     applied.names.some((n) => n.indexOf('Cell_') === 0),
    '生成可上色分区且网格自检通过', applied.parts + ' 部件 · bad ' + applied.bad);

  if (!applied.error && applied.parts > 0) {
    const b64 = await a.evaluate(async () => {
      const parts = MD.app.model.parts.map((p) => ({ name: p.name, mesh: p.mesh, extruder: p.extruder }));
      const buf = await MD.ThreeMF.build3mf(parts, { plateCenter: [128, 128], objectName: 'CoverSVG' });
      let s = '';
      for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
      return btoa(s);
    });
    const f = path.join(OUT, '封面DIY_SVG矢量切割_170mm.3mf');
    fs.writeFileSync(f, Buffer.from(b64, 'base64'));
    console.log('    检验件 ' + f + ' (' + (fs.statSync(f).size / 1024).toFixed(0) + 'KB)');
  }

  ok(errs.length === 0 && aErrs.length === 0, '两端 0 页面错误',
    errs.concat(aErrs).slice(0, 2).join(' | '));
  await a.close();
  await page.close();
  console.log('\n' + (fail === 0 ? '全部通过（' + count + ' 项）' : '失败 ' + fail + ' 项 / 共 ' + count + ' 项'));
  await browser.close();
  process.exit(fail === 0 ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
