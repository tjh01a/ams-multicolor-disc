/**
 * audit-fixes-check.js — 代码审查修复项的自动化回归
 *
 * 覆盖：D01 死循环 / D02 网格自检 / D03 差集吞底盘 / D04 hole 越界 /
 *       D09 scale() / D10 Node 导出 / D05 唱片模式 L<3 / D07 maxParts /
 *       D16 导出命名 / D29 legacy / D28 3MF 规范 / D54 3MF 耗材元数据
 *
 *  node tools/audit-fixes-check.js
 */
const puppeteer = require('C:/Users/10104/AppData/Local/Temp/wbtest/node_modules/puppeteer-core');
const path = require('path');
const fs = require('fs');
const ROOT = path.join(__dirname, '..');
const A = require('url').pathToFileURL(path.join(ROOT, '花样唱片.html')).href;
const SVG = path.join(ROOT, 'samples', 'sample_lineart.svg');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

let fail = 0, count = 0;
function ok(cond, label, extra) {
  count++; if (!cond) fail++;
  console.log((cond ? '  通过  ' : '  失败  ') + label + (extra ? '   ' + extra : ''));
}

(async () => {
  console.log('=== Node 内核断言 ===');
  global.MD = {};
  const S = require('../js/pattern-svg.js');
  const E = require('../js/engine.js');
  const PL = require('../js/pattern-lib.js');

  // D01：Z 后紧跟数字不再挂死（若回归，这里会占死主线程，外层需 timeout 兜底）
  const z = S.pathToSubpaths('M0 0 L10 10 Z 5 5');
  ok(Array.isArray(z) && z.length > 0, 'D01 Z 后数字不死循环', '返回 ' + z.length + ' 条');

  // D09
  const m = S.parseTransform('scale()');
  ok(m.every((v) => isFinite(v)), 'D09 scale() 返回有限矩阵', JSON.stringify(m));

  // D03
  const disc = [E.discSolid(30, 0)];
  const degen = [{ outer: [[1, 1], [1, 1], [1, 1]], holes: [] }];
  const diff = E.difference(disc, degen);
  ok(diff.length > 0 && E.solidsArea(diff) > 1000, 'D03 退化 clip 不再吞掉底盘',
    'area=' + Math.round(E.solidsArea(diff)));

  // D02
  const mesh = E.meshFromSolids([{ outer: E.circleRing(20), holes: [] }], 0, 1);
  const idx = new Uint32Array(mesh.indices.length);
  for (let i = 0; i < mesh.indices.length; i += 3) {
    idx[i] = mesh.indices[i]; idx[i + 1] = mesh.indices[i + 2]; idx[i + 2] = mesh.indices[i + 1];
  }
  const st = E.analyzeMesh({ positions: mesh.positions, indices: idx });
  ok(!st.ok && st.volume < 0, 'D02 反向法线网格被判不合格', 'volume=' + st.volume.toFixed(1));

  // D04
  const bad = E.buildModel({ D: 100, hole: 300, N: 4, thickness: 1 });
  ok(bad.ok && (bad.warnings || []).some((w) => w.indexOf('无孔处理') >= 0) &&
    !(bad.warnings || []).some((w) => w.indexOf('覆盖率 0.0%') >= 0),
    'D04 hole>D 真正按无孔处理', JSON.stringify(bad.warnings || []).slice(0, 90));

  // D10
  ok(typeof PL.list === 'function' && typeof PL.toSVG === 'function',
    'D10 pattern-lib Node 可用', Object.keys(PL).join(','));

  console.log('\n=== 浏览器断言 ===');
  const browser = await puppeteer.launch({
    executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    headless: 'new', args: ['--allow-file-access-from-files', '--no-sandbox', '--use-gl=swiftshader'],
    defaultViewport: { width: 1440, height: 940 }, protocolTimeout: 600000,
  });
  try {
    const p = await browser.newPage();
    const errs = [];
    p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(A, { waitUntil: 'load', timeout: 90000 });
    await wait(1300);
    const pro = await p.$('.v2-modes button[data-m="pro"]');
    if (pro) { await pro.click(); await wait(250); }

    // D05：L=2 时唱片模式不能把两层都做成盖板
    await p.click('#segLayers button[data-l="2"]');
    await p.click('#segStack button[data-stack="over"]');
    await wait(1100);
    const l2 = await p.evaluate(() => ({
      parts: MD.app.model.parts.length,
      covers: MD.app.model.parts.filter((x) => x.layerRole === 'cover').length,
    }));
    ok(l2.covers === 0, 'D05 L=2 唱片模式退化为普通叠加', JSON.stringify(l2));
    await p.click('#segLayers button[data-l="4"]');
    await wait(900);

    // D07：maxParts=0 仍能导出（不再被 guardExport 永久拦截）
    await p.evaluate(() => {
      const el = document.getElementById('maxParts');
      el.value = '0'; el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await wait(900);
    const guard = await p.evaluate(() => {
      const btn = document.getElementById('btnExport');
      return { disabled: btn.disabled, modelOk: MD.app.model.ok };
    });
    ok(guard.modelOk && !guard.disabled, 'D07 maxParts=0 不阻断导出', JSON.stringify(guard));
    await p.evaluate(() => {
      const el = document.getElementById('maxParts');
      el.value = '1200'; el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await wait(700);

    // D16：先点魔法阵，再上传 SVG，文件信息应使用上传文件名
    await p.click('#srcTabs button[data-src="lib"]');
    await wait(200);
    await p.click('#magicGrid .libCell');
    await wait(500);
    await p.click('#srcTabs button[data-src="file"]');
    await wait(200);
    await (await p.$('#file')).uploadFile(SVG);
    await wait(1500);
    const info = await p.evaluate(() => document.getElementById('fileInfo').textContent);
    ok(info.indexOf('sample_lineart') >= 0, 'D16 上传后信息不再沿用旧图案名', info.slice(0, 100));

    // D28 / D54：3MF 结构与耗材元数据
    const mf = await p.evaluate(async () => {
      const parts = MD.app.model.parts.map((x) => ({ name: x.name, mesh: x.mesh, extruder: x.extruder }));
      const buf = await MD.ThreeMF.build3mf(parts, { plateCenter: [128, 128], objectName: 'Audit' });
      const zip = await window.JSZip.loadAsync(buf);
      const ct = await zip.file('[Content_Types].xml').async('string');
      const cfg = await zip.file('Metadata/model_settings.config').async('string');
      const ex = Array.from(cfg.matchAll(/<metadata key="extruder" value="(\d+)"\s*\/>/g)).map((x) => x[1]);
      return { hasConfigDecl: ct.indexOf('Extension="config"') >= 0,
        extruders: Array.from(new Set(ex)).sort(),
        expected: Array.from(new Set(parts.map((x) => String(x.extruder || 1)))).sort() };
    }).catch((e) => ({ error: e.message }));
    ok(!mf.error && mf.hasConfigDecl &&
      JSON.stringify(mf.extruders) === JSON.stringify(mf.expected),
      'D28/D54 3MF 声明 config 且耗材与内存一致', JSON.stringify(mf).slice(0, 140));

    ok(errs.length === 0, '0 页面错误', errs.slice(0, 2).join(' | '));
    await p.close();

    // D29：legacy 下 bridge 不再注入「我的素材」
    const lp = await browser.newPage();
    await lp.goto(A + '?ui=legacy', { waitUntil: 'load', timeout: 90000 });
    await wait(1000);
    const legacy = await lp.evaluate(() => ({
      v2: document.documentElement.classList.contains('ui-v2'),
      topbar: !!document.querySelector('.v2-topbar'),
      inbox: !!document.querySelector('.v2-inbox'),
    }));
    ok(!legacy.v2 && !legacy.topbar && !legacy.inbox, 'D29 legacy 不注入新 UI', JSON.stringify(legacy));
    await lp.close();
  } finally {
    await browser.close();
  }

  console.log('\n' + (fail === 0 ? '全部通过（' + count + ' 项）' : '失败 ' + fail + ' 项 / 共 ' + count + ' 项'));
  process.exit(fail === 0 ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
