/**
 * bridge-check.js — P3/P4 三模块整合端到端验收（node tools/bridge-check.js）
 *
 * 对图鉴 / 工坊 / 封面 DIY 各走一遍：
 *   页面点「发送到 AMS 圆片」→ 取出 payload → Bridge.send → A 收到「我的素材」
 *   → 点素材套用新内核 → 导出 3MF
 *
 * 断言重点是「传的是数据，不是跳转」：A 里必须出现 cutDoc.paths 与 Cell_NN 部件。
 */
const puppeteer = require('C:/Users/10104/AppData/Local/Temp/wbtest/node_modules/puppeteer-core');
const path = require('path');
const fs = require('fs');

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const ROOT = path.join(__dirname, '..');
const PROJECT = path.join(ROOT, '..', '..');
const MAGIC = path.join(PROJECT, '魔法阵绘画', 'magic-circles');
const A = require('url').pathToFileURL(path.join(ROOT, '花样唱片.html')).href;
const OUT = path.join(ROOT, 'out');
fs.mkdirSync(OUT, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const CASES = [
  { name: '魔法阵图鉴', file: 'index.html', prepare: 'try{open(DATA[0].idx);}catch(e){}' },
  { name: '魔法阵工坊', file: 'editor.html', prepare: '' },
  { name: '唱片封面 DIY', file: 'cover.html', prepare: '' },
];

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

  for (const c of CASES) {
    console.log('\n=== ' + c.name + ' → AMS 圆片 ===');
    const src = await browser.newPage();
    const srcErrs = [];
    src.on('pageerror', (e) => srcErrs.push(e.message));
    const url = require('url').pathToFileURL(path.join(MAGIC, c.file)).href;
    await src.goto(url, { waitUntil: 'load', timeout: 90000 });
    await wait(1200);
    try { await src.waitForFunction(() => !!window.Bridge, { timeout: 12000 }); }
    catch (e) { /* 下面统一断言 */ }

    const hasBridge = await src.evaluate(() => !!window.Bridge && !!window.__amsPayload);
    ok(hasBridge, c.name + ' 数据总线已加载');
    if (!hasBridge) { await src.close(); continue; }

    const payload = await src.evaluate((prep) => {
      // eslint-disable-next-line no-eval
      if (prep) eval(prep);
      return window.__amsPayload ? window.__amsPayload() : null;
    }, c.prepare);
    ok(!!(payload && payload.svg && payload.svg.length > 100),
      c.name + ' 产出 cut-ready SVG', payload ? (payload.svg.length / 1024).toFixed(1) + 'KB · ' + payload.name : '无');
    if (!payload || !payload.svg) { await src.close(); continue; }

    // 模拟点击发送按钮（noWindow 避免测试里弹新标签）
    const sent = await src.evaluate((p) => window.Bridge.send(p, { noWindow: true }), payload);
    ok(!!sent.id && sent.kind === 'svg', c.name + ' 发送写入数据总线', 'id=' + sent.id);
    const hash = await src.evaluate((p) => window.Bridge.encode(p), sent);
    await src.close();

    // ---- A 侧：带 hash 打开，验证收到的是数据 ----
    const a = await browser.newPage();
    const aErrs = [];
    a.on('pageerror', (e) => aErrs.push(e.message));
    await a.goto(A + '#amsdoc=' + hash, { waitUntil: 'load', timeout: 90000 });
    await wait(1500);
    const proBtn = await a.$('.v2-modes button[data-m="pro"]');
    if (proBtn) { await proBtn.click(); await wait(250); }

    const inbox = await a.evaluate(() => ({
      hasBox: !!document.querySelector('.v2-inbox'),
      cells: document.querySelectorAll('.v2-inbox .libCell').length,
      apply: typeof (window.MD && MD.applyBridgeSVG),
    }));
    ok(inbox.hasBox && inbox.cells > 0 && inbox.apply === 'function',
      c.name + ' 出现在 A 的「我的素材」', inbox.cells + ' 项');

    await a.evaluate((nm) => {
      const b = Array.from(document.querySelectorAll('.v2-inbox .libCell'))
        .find((x) => x.title.indexOf(nm) >= 0) ||
        document.querySelector('.v2-inbox .libCell');
      if (b) b.click();
    }, payload.name);
    await wait(2200);

    const applied = await a.evaluate(() => {
      const st = window.MD && MD.app;
      return {
        src: st && st.src,
        libKind: st && st.libKind,
        paths: st && st.cutDoc ? st.cutDoc.paths.length : 0,
        from: st && st.cutDoc ? st.cutDoc.from : '',
        model: st && st.model ? { ok: st.model.ok, parts: st.model.parts.length, bad: st.model.stats.meshBad,
          names: st.model.parts.slice(0, 3).map((p) => p.name) } : null,
      };
    });
    ok(applied.src === 'lib' && applied.libKind === 'bridge' && applied.paths > 0,
      c.name + ' 素材被新内核消费（不是只跳转）',
      applied.paths + ' 条刀路 · 来自' + applied.from);
    ok(applied.model && applied.model.ok && applied.model.bad === 0 &&
       applied.model.names.some((n) => n.indexOf('Cell_') === 0),
      c.name + ' 生成可上色分区',
      applied.model ? applied.model.parts + ' 部件 · ' + applied.model.names.join(',') : '无');

    if (applied.model && applied.model.ok) {
      const b64 = await a.evaluate(async () => {
        const parts = MD.app.model.parts.map((p) => ({ name: p.name, mesh: p.mesh, extruder: p.extruder }));
        const buf = await MD.ThreeMF.build3mf(parts, { plateCenter: [128, 128], objectName: 'P4Bridge' });
        let s = '';
        for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
        return btoa(s);
      });
      const f = path.join(OUT, 'P4_' + c.name.replace(/[^\w\u4e00-\u9fa5]/g, '') + '_170mm.3mf');
      fs.writeFileSync(f, Buffer.from(b64, 'base64'));
      console.log('    检验件 ' + path.basename(f) + ' (' + (fs.statSync(f).size / 1024).toFixed(0) + 'KB)');
    }
    ok(srcErrs.length === 0 && aErrs.length === 0, c.name + ' 两端 0 页面错误',
      (srcErrs.concat(aErrs)).slice(0, 2).join(' | '));
    await a.close();
  }

  console.log('\n' + (fail === 0 ? '全部通过（' + count + ' 项）' : '失败 ' + fail + ' 项 / 共 ' + count + ' 项'));
  await browser.close();
  process.exit(fail === 0 ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
