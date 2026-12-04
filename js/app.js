/*!
 * app.js — 界面逻辑：参数 → 几何 → 预览 → 导出
 */
(function () {
  'use strict';

  const E = window.MD.Engine;
  const T = window.MD.Textures;
  const SVG = window.MD.SvgPattern;
  const CUT = window.MD.CutCore;
  const TC = window.MD.TraceClean;
  const RAST = window.MD.RasterPattern;
  const W = window.MD.ThreeMF;
  const PV = window.MD.Preview;

  const $ = (id) => document.getElementById(id);
  const num = (id, def) => {
    const el = $(id);
    if (!el) return def;
    const v = parseFloat(el.value);
    return isFinite(v) ? v : def;
  };

  const state = {
    src: 'none',
    fileKind: null,
    pattern: null,       // {regions, bbox, meta}
    tex: { id: 'chess', vals: T.defaults('chess') },
    bead: { n: 12 },
    layers: { count: 5, active: 0, mode: 'add' },
    layerData: [],     // D23：显式初始化，避免 setStackMode 访问 undefined
    srcN: { none: 4, file: 0, texture: 0, bead: 0, text: 0 }, // add=累加 over=叠加
    text: {
      content: 'MAGIC CIRCLE', layout: 'arc', font: 'hei', size: 8, spacing: 10,
      radius: 78, start: 90, facing: 'out', repeat: 3, divide: 'glyph',
      bold: false, dx: 0, dy: 0, rot: 0,
    },
    xform: { sx: 100, sy: 100, dx: 0, dy: 0, rot: 0, keep: true },
    // P2 新内核：上传 SVG / 图案库共用一份「刀路文档」+ 一组切割参数
    cutDoc: null,       // { paths, bbox, name, file?, textRings, warnings }
    recordMode: true,       // 唱片层堆叠模式（首尾透明盖板 + 中间图案层）
    traceClean: true,       // 位图描摹 SVG 输入净化（默认开）
    traceStrength: 'standard',
    cut: {
      slotMM: 0.6,        // 切割槽宽 mm
      detail: 'standard', // simple | standard | fine
      lineSplit: false,   // 线条带是否拆成多个部件（多色描边）
      textAsCut: true,    // <text> 轮廓并入刀路
      textFine: true,     // 文字精细模式：高分辨率 + 字腔保护 + 笔画不降噪
      ignoreBg: true,     // 忽略铺满画布的背景色块
    },
    magicVar: 1,        // 魔法阵：变体 1-20
    magicDens: 1,       // 魔法阵：密度
    magicKey: null,     // 当前魔法阵原型
    coverKey: null,     // 当前封面纹样
    libKind: null,      // 'magic' | 'pattern'
    mode: 'flat',
    engraveDepth: 0.6,  // 浅槽模式的槽深 mm
    blockView: true,   // 预览默认只显示分块线，不上色
    model: null,
    building: false,
    queue: false,
  };

  // ------------------------------------------------------------ UI 小工具
  let toastTimer = 0;
  function toast(msg, isErr) {
    const el = $('toast');
    el.textContent = msg;
    el.className = 'toast show' + (isErr ? ' err' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.className = 'toast'; }, 2600);
  }

  function setStatus(msg, kind) {
    const el = $('status');
    el.textContent = msg;
    el.className = 'status' + (kind ? ' ' + kind : '');
  }

  function fmtNum(n) {
    if (n >= 1000) return (n / 1000).toFixed(n >= 10000 ? 0 : 1) + 'k';
    return String(n);
  }

  // ------------------------------------------------------------ 图案变换
  function transformRegions(regions, bbox, disc, xf, warnings) {
    if (!regions || !regions.length) return [];
    const cx = (bbox.x0 + bbox.x1) / 2;
    const cy = (bbox.y0 + bbox.y1) / 2;
    const span = Math.max(bbox.w, bbox.h) || 1;
    const base = (disc.D * 0.8) / span;
    const kx = base * (xf.sx / 100);
    const ky = base * (xf.keep ? xf.sx : xf.sy) / 100;
    const a = (xf.rot * Math.PI) / 180;
    const ca = Math.cos(a), sa = Math.sin(a);

    const map = (p) => {
      let x = (p[0] - cx) * kx;
      let y = (p[1] - cy) * ky;
      const rx = x * ca - y * sa;
      const ry = x * sa + y * ca;
      return [rx + xf.dx, ry + xf.dy];
    };

    // 高密度 SVG（位图转矢量常见）会产生几万~几十万个点，
    // 导致 27 万三角面、非流形边与反面片。这里按圆片尺寸自动简化，
    // 并限制总点数上限（eps 逐轮放大直到达标），精度损失低于喷嘴分辨率。
    const capPts = 26000;
    const eps0 = Math.max(0.03, disc.D * 0.0006);
    const countPts = (rs) => {
      let n = 0;
      for (const r of rs) {
        n += r.outer.length;
        for (const h of r.holes || []) n += h.length;
      }
      return n;
    };
    // 近点合并：两个相距小于 minLen 的顶点会因三角化退化而产生破面/非流形
    const collapseClose = (ring, minLen) => {
      if (ring.length < 3) return ring;
      const out = [];
      for (const p of ring) {
        const last = out[out.length - 1];
        if (last && Math.hypot(p[0] - last[0], p[1] - last[1]) < minLen) continue;
        out.push(p);
      }
      if (out.length > 2) {
        const a = out[0], b = out[out.length - 1];
        if (Math.hypot(a[0] - b[0], a[1] - b[1]) < minLen) out.pop();
      }
      return out.length >= 3 ? out : ring;
    };

    const makeSolids = (eps) => regions.map((r) => ({
      group: r.group,
      color: r.color,
      solids: r.solids.map((s0) => {
        const minLen = Math.max(0.15, eps * 2.5);
        const outer = collapseClose(RAST.simplifyLoop(s0.outer.map(map), eps), minLen);
        const holes = (s0.holes || []).map((h) => collapseClose(RAST.simplifyLoop(h.map(map), eps), minLen));
        return { outer, holes };
      }),
    }));

    let eps = eps0;
    let mapped = makeSolids(eps);
    let n = countPts(mapped.flatMap((r) => r.solids));
    let rounds = 0;
    while (n > capPts && rounds < 6) {
      eps *= 1.7;
      mapped = makeSolids(eps);
      n = countPts(mapped.flatMap((r) => r.solids));
      rounds++;
    }
    if (rounds && warnings) {
      warnings.push(`图案点数较多，已自动简化（${n} 点，精度 ${eps.toFixed(3)}mm）`);
    }

    return mapped;
  }

  /** 拼豆网格：把圆片切成 n×n 小格；有图案时按图案色块给格子归组 */
  function beadRegions(disc, spec) {
    spec = spec || liveSpec();
    const R = disc.D / 2;
    const n = Math.max(4, Math.min(48, Math.round((spec.bead && spec.bead.n) || 12)));
    const size = disc.D / n;
    const guide = spec.pattern && spec.pattern.regions && spec.pattern.regions.length
      ? transformRegions(spec.pattern.regions, spec.pattern.bbox, disc, spec.xform)
      : null;
    const boxes = guide ? guide.map((g) => E.bboxOfSolids(g.solids)) : null;

    const cells = [];
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const x0 = -R + i * size;
        const y0 = -R + j * size;
        const cx = x0 + size / 2;
        const cy = y0 + size / 2;
        const nx = Math.max(0, Math.abs(cx) - size / 2);
        const ny = Math.max(0, Math.abs(cy) - size / 2);
        if (Math.hypot(nx, ny) > R) continue; // 完全在圆外
        let group = null, color = null, label = null;
        if (guide) {
          for (let k = 0; k < guide.length; k++) {
            const b = boxes[k];
            if (cx < b.x0 || cx > b.x1 || cy < b.y0 || cy > b.y1) continue;
            if (E.solidsContain([cx, cy], guide[k].solids)) {
              group = guide[k].group;
              color = guide[k].color;
              break;
            }
          }
          if (group === null) { group = 'bg'; label = 'Bead_BG'; }
        } else {
          group = 'c' + (j * n + i); // 没图案 → 逐格一个部件
        }
        cells.push({ group, color, label, solid: E.rectSolid(x0, y0, x0 + size, y0 + size) });
      }
    }

    // 统计：格子数 / 合并后部件数
    const gset = new Set(cells.map((c) => c.group));
    const cellSize = size;
    if ($('beadInfo')) {
      const mergeOn = $('merge').checked;
      const planned = guide && mergeOn ? gset.size : cells.length;
      const over = planned > Math.max(4, Math.round(num('maxParts', 1200)));
      $('beadInfo').className = over ? 'hint err' : guide ? 'hint ok' : 'hint';
      if (guide) {
        $('beadInfo').textContent = mergeOn
          ? `圆内 ${cells.length} 格 · 按图案归为 ${gset.size} 组 → ${gset.size} 个部件`
          : `圆内 ${cells.length} 格 · 未合并 → ${cells.length} 个部件（按图案着色）`;
      } else {
        $('beadInfo').textContent = `圆内 ${cells.length} 格 · 每格一个部件（共 ${cells.length} 个）`;
      }
      if (over) $('beadInfo').textContent += `　⚠ 超过部件上限，请减少格数或开启「按图案颜色合并」`;
    }
    if ($('beadNv')) $('beadNv').textContent = n;
    if ($('beadSize')) $('beadSize').textContent = cellSize.toFixed(2);

    return {
      kind: 'bead',
      regions: cells.map((c) => ({ group: c.group, color: c.color, label: c.label, solids: [c.solid] })),
    };
  }

  function readText() {
    const t = state.text;
    t.content = $('txtContent').value;
    t.layout = $('txtLayout').value;
    t.font = $('txtFont').value;
    t.size = num('txtSize', 8);
    t.spacing = num('txtSpacing', 10);
    t.radius = num('txtRadius', 78);
    t.start = num('txtStart', 90);
    t.facing = $('txtFacing').value;
    t.repeat = Math.round(num('txtRepeat', 3));
    t.divide = $('txtDivide').value;
    t.bold = $('txtBold').checked;
    t.dx = num('txtDx', 0);
    t.dy = num('txtDy', 0);
    t.rot = num('txtRot', 0);
    $('txtSizeV').textContent = t.size.toFixed(1);
    $('txtSpV').textContent = t.spacing;
    $('txtRadV').textContent = t.radius;
    $('txtRepeat').disabled = t.layout !== 'repeat';
    $('txtFacing').disabled = t.layout === 'line';
    $('txtRadius').disabled = t.layout === 'line';
    return t;
  }

  // ---------------- 手绘 & 分层 ----------------
  /** 叠加模式：每层单独拼装，再按层高平移 */
  function buildLayered(disc) {
    snapshotActive();
    const L = Math.max(1, Math.min(5, state.layers.count));
    const th = 0.2;
    const parts = [];
    const warnings = [];
    let tris = 0, bad = 0, area = 0;

    for (let i = 0; i < L; i++) {
      const spec = state.layerData[i] || null;
      const N = Math.max(1, Math.min(12, Math.round((spec && spec.n) || disc.N || 1)));
      // 唱片模式：首尾层是透明盖板（完整圆盘、忽略该层图案），中间层是彩色图案层
      // D05：L=2 时两层都是首尾，会变成两个盖板、图案全丢；必须至少 3 层
      const isCover = !!state.recordMode && L >= 3 && (i === 0 || i === L - 1);
      const cut = (!isCover && spec) ? cutModelFor(disc, spec, { thickness: th, recordArt: true }) : null;
      const pat = (isCover || cut) ? null : patternFor(spec, disc, true);
      const m = isCover ? E.buildModel({
        D: disc.D, N: 1, thickness: th, gap: 0, hole: disc.hole,
        mode: 'flat', minArea: 0, maxParts: 10, mergeByColor: true, pattern: null,
      }) : (cut || E.buildModel({
        D: disc.D, N, thickness: th, gap: 0, hole: disc.hole,
        mode: 'flat', minArea: 0.02, maxParts: 600, mergeByColor: true,
        pattern: pat,
      }));
      if (!m.ok) continue;
      // 所有层统一抬高 EPSZ：层界面避开 0.2mm 切片平面（历史穿层问题），
      // 但层间严格连续、层厚严格 th，不再留 0.01mm 空隙或把部件压薄。
      const EPSZ = 0.01;
      const z0 = i * th + EPSZ;
      const z1 = z0 + th;
      const kz = 1;
      for (const p of m.parts) {
        const pos = p.mesh.positions;
        for (let k = 2; k < pos.length; k += 3) pos[k] = z0 + pos[k] * kz;
        p.z0 = z0;
        p.z1 = z1;
        p.layerRole = isCover ? 'cover' : 'art';
        const raw = p.name;
        let short;
        if (raw.indexOf('Sector_') === 0) {
          const idx = raw.slice(7);
          short = (N > 1) ? '底' + idx : '底';
        } else {
          short = raw.replace(/^(Texture|Text|Pattern|ColorLayer|Bead)_/, '');
        }
        p.name = isCover ? 'L' + (i + 1) + '_透明盖板' : 'L' + (i + 1) + '_' + short;
        p.layer = i + 1;
        p.color = p.name.endsWith('_底') ? '#e2e7ee' : p.color;
        parts.push(p);
        tris += p.stats.triangles;
        if (!p.stats.ok) bad++;
        area += p.area;
      }
    }
    return {
      ok: parts.length > 0,
      parts,
      warnings,
      stats: {
        partCount: parts.length,
        triangles: tris,
        area,
        discArea: Math.PI * Math.pow(disc.D / 2, 2),
        coverage: 1,
        ms: 0,
        meshBad: bad,
        layered: L,
      },
    };
  }

  /** 把当前界面上的图案配置打包成一份「层规格」 */
  function liveSpec() {
    return {
      src: state.src,
      n: Math.max(1, Math.min(12, Math.round(num('N', 4)))),
      tex: { id: state.tex.id, vals: Object.assign({}, state.tex.vals) },
      text: Object.assign({}, state.text),
      bead: Object.assign({}, state.bead),
      pattern: state.pattern,
      xform: Object.assign({}, state.xform),
      fileKind: state.fileKind,
      cutDoc: state.cutDoc,
      cut: Object.assign({}, state.cut),
      traceClean: state.traceClean, traceStrength: state.traceStrength,
      recordMode: state.recordMode,
      // D17：图案身份的全部决定因素都要进层快照，否则切层后命名/刷新错乱
      libKind: state.libKind, magicKey: state.magicKey, coverKey: state.coverKey,
      magicVar: state.magicVar, magicDens: state.magicDens,
      srcN: Object.assign({}, state.srcN),
    };
  }

  let DEFAULT_SPEC = null;

  function snapshotActive() {
    if (!state.layerData) state.layerData = [];
    state.layerData[state.layers.active] = liveSpec();
  }

  /** 按一份层规格生成图案区域 */
  function patternFor(spec, disc, quiet) {
    if (!spec) return null;
    const warnings = quiet ? null : [];
    if (spec.src === 'text') {
      const res = window.MD.TextPattern.build(spec.text, disc.D);
      if (!res.ok) {
        if (!quiet) {
          const info = $('txtInfo');
          info.className = 'hint err';
          info.textContent = res.error || '文字生成失败';
        }
        return null;
      }
      if (!quiet) {
        const info = $('txtInfo');
        info.className = 'hint ok';
        info.textContent = `${res.glyphCount} 个字符 → ${res.regions.length} 个部件` +
          (spec.text.divide === 'glyph' ? '（导入拓竹后可逐字上色）' : '（整段一个颜色）');
      }
      return { kind: 'text', regions: res.regions };
    }
    if (spec.src === 'bead') return beadRegions(disc, spec);
    if (spec.src === 'texture') {
      return { kind: 'texture', regions: T.build(spec.tex.id, spec.tex.vals, disc.D / 2) };
    }
    if ((spec.src === 'file' || spec.src === 'lib') && spec.pattern) {
      return {
        kind: 'pattern',
        regions: transformRegions(spec.pattern.regions, spec.pattern.bbox, disc, spec.xform, warnings),
      };
    }
    return null;
  }

  function currentPattern(disc) {
    return patternFor(liveSpec(), disc, false);
  }

  /** 把某层的规格套回界面控件 */
  function applySpec(spec) {
    if (!spec) return;
    state.src = spec.src;
    state.tex = { id: spec.tex.id, vals: Object.assign({}, spec.tex.vals) };
    state.text = Object.assign({}, spec.text);
    state.bead = Object.assign({}, spec.bead);
    state.pattern = spec.pattern;
    state.fileKind = spec.fileKind || null;
    state.xform = Object.assign({}, spec.xform);
    state.cutDoc = spec.cutDoc || null;
    state.recordMode = spec.recordMode !== false;
    state.libKind = spec.libKind || null;
    state.magicKey = spec.magicKey || null;
    state.coverKey = spec.coverKey || null;
    state.magicVar = spec.magicVar || 1;
    state.magicDens = spec.magicDens || 1;
    if (spec.srcN) state.srcN = Object.assign({}, spec.srcN);
    state.traceClean = spec.traceClean !== false;
    state.traceStrength = spec.traceStrength || 'standard';
    state.cut = Object.assign({
      slotMM: 0.6, detail: 'standard', lineSplit: false,
      textAsCut: true, textFine: true, ignoreBg: true,
    }, spec.cut || {});
    if (spec.n) {
      $('N').value = spec.n;
      syncN();
    }
    syncUIFromState();
  }

  function syncCutInfo() {
    const el = $('cutInfo');
    if (!el) return;
    const lv = { simple: '简', standard: '标准', fine: '精细' }[state.cut.detail] || state.cut.detail;
    el.textContent = lv + ' · 槽宽 ' + (+state.cut.slotMM).toFixed(2) + 'mm · ' +
      (state.cut.lineSplit ? '线条拆成多个部件' : '线条为单独部件') +
      (state.cut.textFine ? ' · 文字精细' : '');
  }

  function syncUIFromState() {
    // 图案源标签
    $('srcTabs').querySelectorAll('button').forEach((b) => {
      b.classList.toggle('on', b.getAttribute('data-src') === state.src);
    });
    $('paneFile').classList.toggle('hide', state.src !== 'file');
    $('paneTex').classList.toggle('hide', state.src !== 'texture');
    $('paneBead').classList.toggle('hide', state.src !== 'bead');
    $('paneText').classList.toggle('hide', state.src !== 'text');
    $('paneLib').classList.toggle('hide', state.src !== 'lib');
    const showXform = state.src === 'file' || state.src === 'lib' ||
      (state.src === 'bead' && !!(state.pattern && state.pattern.regions));
    $('paneXform').classList.toggle('hide', !showXform);

    // 新内核切割参数
    if ($('segRecord')) {
      $('segRecord').querySelectorAll('button').forEach((b) => {
        b.classList.toggle('on', (b.getAttribute('data-rec') === 'on') === !!state.recordMode);
      });
    }
    if ($('traceClean')) {
      $('traceClean').checked = !!state.traceClean;
      $('traceStrength').value = state.traceStrength;
      $('traceInfo').textContent = state.traceClean
        ? '自动识别位图描摹输出，只保留深色墨线；手绘线稿原样放行'
        : '净化已关闭：所有颜色阶的边界都会成为切线，可能产生细碎分区';
    }
    if ($('cutSlot')) {
      $('cutSlot').value = state.cut.slotMM;
      $('cutSlotV').textContent = (+state.cut.slotMM).toFixed(2);
      $('cutDetail').value = state.cut.detail;
      $('cutLineSplit').checked = !!state.cut.lineSplit;
      $('cutTextAsCut').checked = !!state.cut.textAsCut;
      $('cutTextFine').checked = !!state.cut.textFine;
      $('cutIgnoreBg').checked = !!state.cut.ignoreBg;
      syncCutInfo();
    }

    // 纹理
    $('texSel').value = state.tex.id;
    renderTexParams();
    // 拼豆
    $('beadN').value = state.bead.n;
    $('beadNv').textContent = state.bead.n;
    // 文字
    $('txtContent').value = state.text.content;
    $('txtLayout').value = state.text.layout;
    $('txtFont').value = state.text.font;
    $('txtSize').value = state.text.size;
    $('txtSpacing').value = state.text.spacing;
    $('txtRadius').value = state.text.radius;
    $('txtStart').value = state.text.start;
    $('txtFacing').value = state.text.facing;
    $('txtRepeat').value = state.text.repeat;
    $('txtDivide').value = state.text.divide;
    $('txtBold').checked = !!state.text.bold;
    $('txtDx').value = state.text.dx;
    $('txtDy').value = state.text.dy;
    $('txtRot').value = state.text.rot;
    $('txtSizeV').textContent = (+state.text.size).toFixed(1);
    $('txtSpV').textContent = state.text.spacing;
    $('txtRadV').textContent = state.text.radius;
    // 变换
    $('pScale').value = state.xform.sx;
    $('pScaleY').value = state.xform.keep ? state.xform.sx : state.xform.sy;
    $('pdx').value = state.xform.dx;
    $('pdy').value = state.xform.dy;
    $('prot').value = state.xform.rot;
    $('pkeep').checked = !!state.xform.keep;
    $('pScaleY').disabled = !!state.xform.keep;   // D23：切层后恢复禁用状态
    $('pScaleV').textContent = state.xform.sx + '%';
    $('pScaleYV').textContent = (state.xform.keep ? state.xform.sx : state.xform.sy) + '%';
    // 文件信息
    const f = $('fileInfo');
    if (state.cutDoc) {
      f.className = 'hint ok';
      f.textContent = state.cutDoc.name + ' · ' + state.cutDoc.paths.length + ' 条刀路' +
        (state.cutDoc.textRings && state.cutDoc.textRings.length
          ? ' + ' + state.cutDoc.textRings.length + ' 组文字轮廓' : '');
    } else if (state.pattern && state.pattern.meta) {
      f.className = 'hint ok';
      f.textContent = state.pattern.meta.name + ' · ' + state.pattern.regions.length + ' 组颜色';
    }
  }

  /** 切换层：先把当前这层存起来，再把目标层套回界面 */
  function switchLayer(idx) {
    if (idx === state.layers.active) return;
    snapshotActive();
    state.layers.active = idx;
    applySpec(state.layerData[idx] || DEFAULT_SPEC);
    renderPaintLayers();
    state.keepView = true;
    build();
  }

  // ------------------------------------------------------------ 分层 / 手绘 UI
  function setLayerCount(n) {
    n = Math.max(1, Math.min(5, Math.round(n)));
    state.layers.count = n;
    $('segLayers').querySelectorAll('button').forEach((b) => {
      b.classList.toggle('on', parseInt(b.getAttribute('data-l'), 10) === n);
    });
    const T = n * 0.2;
    $('T').value = T.toFixed(2);
    $('layerInfo').textContent = n + ' 层 = ' + T.toFixed(2) + 'mm';
    if (!state.layerData) state.layerData = [];
    state.layers.active = Math.min(state.layers.active, n - 1);
    renderPaintLayers();
    state.keepView = true;
    schedule();
  }

  function setStackMode(m) {
    state.layers.mode = m;
    const over = m === 'over';
    $('segStack').querySelectorAll('button').forEach((b) => {
      b.classList.toggle('on', b.getAttribute('data-stack') === m);
    });
    // 叠加模式下只隐藏「平面/浮雕」这组（每层固定平面拼色），其余设置仍可用
    $('modes').style.display = over ? 'none' : '';
    $('reliefRow').style.display = (!over && state.mode === 'relief') ? '' : 'none';
    $('engraveRow').style.display = (!over && state.mode === 'engrave') ? '' : 'none';
    $('T').readOnly = over;
    $('paintLayers').classList.toggle('hide', !over);
    const nLabel = document.querySelector('#segN') && document.querySelector('#segN').previousElementSibling;
    if (nLabel && nLabel.tagName === 'SPAN') nLabel.textContent = over ? '等分数 N（仅当前层）' : '等分数 N';
    if (over && !state.layerData[state.layers.active]) snapshotActive();
    state.keepView = false;
    schedule();
  }

  function renderPaintLayers() {
    const el = $('paintLayers');
    if (!el) return;
    const n = state.layers.count;
    el.innerHTML = Array.from({ length: n }, (_, i) =>
      `<button data-layer="${i}" class="${i === state.layers.active ? 'on' : ''}">层${i + 1}</button>`).join('');
    el.querySelectorAll('button').forEach((b) => {
      b.addEventListener('click', () => switchLayer(parseInt(b.getAttribute('data-layer'), 10)));
    });
  }

  // ------------------------------------------------------------ 构建
  // ------------------------------------------------------------ P2 新内核构建路径
  /** 整组部件绕 X 轴翻 180°：图案面落到 Z=0 贴热床 */
  function flipModel(model) {
    let zTop = 0;
    for (const p of model.parts) {
      const pos = p.mesh.positions;
      for (let i = 2; i < pos.length; i += 3) if (pos[i] > zTop) zTop = pos[i];
    }
    for (const p of model.parts) {
      const pos = p.mesh.positions;
      for (let i = 0; i < pos.length; i += 3) {
        pos[i + 1] = -pos[i + 1];
        pos[i + 2] = zTop - pos[i + 2];
      }
      const t = p.z0;
      p.z0 = zTop - p.z1;
      p.z1 = zTop - t;
    }
  }

  /**
   * 刀路文档 → 「一个分区 = 一个部件」的 model。
   * 返回结构与 E.buildModel 一致，所以预览 / 导出 / HUD / 图例都不用改。
   * 只有「上传 SVG / 图案库」走这里，其它图案源一律保留旧管线。
   */
  function cutModelFor(disc, spec, opts) {
    opts = opts || {};
    const doc = spec && spec.cutDoc;
    if (!doc || !(spec.src === 'file' || spec.src === 'lib') || spec.fileKind !== 'svg') return null;
    const c = spec.cut || state.cut;
    const xf = spec.xform || state.xform;
    const tf = {
      targetSpan: disc.D * 0.8,
      scaleX: xf.sx,
      scaleY: xf.keep ? xf.sx : xf.sy,
      rot: xf.rot, dx: xf.dx, dy: xf.dy,
    };
    const paths = CUT.mapPaths(doc.paths, doc.bbox, tf);
    const fine = !!c.textFine;
    // 文字轮廓单独标记：keep 让它躲开降噪（汉字点/撇不会被当短枝删掉），
    // w 给它更细的槽（笔画不会被 0.6mm 环带削瘦），最后统一进一次 union。
    const extra = (c.textAsCut && doc.textRings && doc.textRings.length)
      ? CUT.mapPaths(doc.textRings.map((r) => ({
          pts: r.pts, closed: r.closed,
          keep: fine,
          w: fine ? Math.max(0.35, Math.min(0.4, c.slotMM * 0.7)) : 0,
        })), doc.bbox, tf)
      : [];
    // 字腔保护区：这些小分区即使小于微区阈值也不吸收，A/B/O/口 才能保留成可上色的孔
    const protect = (c.textAsCut && fine && doc.textProtect && doc.textProtect.length)
      ? CUT.mapPaths(doc.textProtect.map((h) => ({ pts: h, closed: true })), doc.bbox, tf)
          .map((p) => ({ outer: p.pts, holes: [] }))
      : [];
    // 等分数 N：把 N 条径向线当作刀路，偏移出的切割带就是扇形缝。
    // 不能用「扇形并集」当 disc —— gap=0 时它在几何上等于整圆，等于没切。
    const N = Math.max(1, Math.min(12, Math.round(spec.n || 1)));
    const seams = [];
    if (N > 1) {
      const R = disc.D / 2, hr = (disc.hole || 0) / 2;
      const a0 = disc.startAngle || 0;
      const seamW = Math.max(0.35, disc.gap || 0);
      for (let i = 0; i < N; i++) {
        const a = (a0 + (i * 360) / N) * Math.PI / 180;
        const ca = Math.cos(a), sa = Math.sin(a);
        seams.push({
          pts: [[ca * hr, sa * hr], [ca * R * 1.25, sa * R * 1.25]],
          closed: false,
          keep: true,   // 径向缝不能被「删短枝」降噪吃掉
          w: seamW,
        });
      }
    }
    const r = CUT.cutPaths(paths.concat(extra, seams), {
      D: disc.D, hole: disc.hole,
      slotMM: c.slotMM, detail: c.detail, lineSplit: c.lineSplit,
      thickness: opts.thickness == null ? disc.thickness : opts.thickness,
      protect,
      // 细节强度改成控制「最小可上色分区」：简 = 少量大块，精细 = 更多完整块。
      // 唱片模式的中间层必须保留足够多的实体分区，否则中间层没东西可上色。
      minCellMM2: opts.recordArt ? Math.max(c.slotMM * c.slotMM * 4,
        Math.PI * Math.pow(disc.D / 2, 2) * 0.0008) : (function () {
        const area = Math.PI * Math.pow(disc.D / 2, 2);
        const k = c.detail === 'fine' ? 0.0008 : c.detail === 'simple' ? 0.006 : 0.002;
        return area * k;
      })(),
    });
    if (!r.ok) {
      return {
        ok: false, error: r.error || '切割失败', parts: [], warnings: r.warnings,
        stats: { partCount: 0, triangles: 0, area: 0, discArea: 0, coverage: 0, ms: 0, meshBad: 0 },
      };
    }
    return {
      ok: true,
      parts: r.parts,
      warnings: r.warnings,
      stats: {
        partCount: r.stats.partCount,
        triangles: r.stats.triangles,
        area: r.stats.cellArea + r.stats.bandArea,
        discArea: r.stats.discArea,
        coverage: r.stats.coverage,
        cells: r.stats.cellCount,
        tinyAbsorbed: r.stats.tinyAbsorbed,
        protectedCells: r.stats.protectedCells,
        ms: 0,
        meshBad: r.stats.meshBad,
      },
    };
  }

  function build() {
    if (state.building) { state.queue = true; return; }
    state.building = true;
    $('busy').classList.remove('hide');

    // 让浏览器先画出 busy
    setTimeout(() => {
      const t0 = performance.now();
      try {
        if (state.src === 'text') readText();   // 文字参数藏在 DOM 里，先同步
        const disc = {
          D: Math.max(10, Math.min(400, num('D', 60))),
          N: Math.max(1, Math.min(12, Math.round(num('N', 4)))),
          startAngle: num('startAngle', 0),
          thickness: Math.max(0.2, num('T', 1)),
          gap: Math.max(0, num('gap', 0.1)),
          hole: Math.min(Math.max(0, num('hole', 0)),
            Math.max(10, Math.min(400, num('D', 60))) * 0.9),  // P8：孔不能大于盘
        };
        const stacked = state.layers.mode === 'over';
        const spec = liveSpec();
        // P2：上传 SVG / 图案库统一走「刀路 → 切线切开 → 分区」链路
        const cutSpec = stacked ? null : cutModelFor(disc, spec, { thickness: disc.thickness });
        const pattern = (stacked || cutSpec) ? null : currentPattern(disc);
        const model = stacked ? buildLayered(disc)
          : cutSpec ? cutSpec
          : E.buildModel({
          D: disc.D, N: disc.N, startAngle: disc.startAngle,
          thickness: disc.thickness, gap: disc.gap, hole: disc.hole,
          mode: state.mode,
          reliefHeight: num('reliefH', 0.8),
          engraveDepth: num('engraveD', 0.6),
          minArea: Math.max(0, num('minArea', 0.5)),
          maxParts: Math.max(4, Math.round(num('maxParts', 1200))),
          mergeByColor: $('merge').checked,
          cutPatternByGap: $('cutGap').checked,
          flipZ: $('flip').checked,
          pattern,
        });
        if (stacked) {
          model.stats.ms = Math.round(performance.now() - t0);
          // 反转：层叠同样适用
          if ($('flip').checked) {
            let zTop = 0;
            for (const p of model.parts) {
              const pos = p.mesh.positions;
              for (let i = 2; i < pos.length; i += 3) if (pos[i] > zTop) zTop = pos[i];
            }
            for (const p of model.parts) {
              const pos = p.mesh.positions;
              for (let i = 0; i < pos.length; i += 3) {
                pos[i + 1] = -pos[i + 1];
                pos[i + 2] = zTop - pos[i + 2];
              }
            }
          }
        } else if (cutSpec) {
          model.stats.ms = Math.round(performance.now() - t0);
          if ($('flip').checked) flipModel(model);
        }

        const pre = parseInt($('preEx').value, 10) || 1;
        if (stacked && state.recordMode && pre <= 1) {
          // 唱片模式自动分色：透明盖板固定耗材 1，中间图案层的分区轮流 2/3/4，
          // 3MF 的 model_settings.config 才会出现多耗材 → 切片换色次数 > 0。
          let artIdx = 0;
          model.parts.forEach((p) => {
            p.extruder = p.layerRole === 'cover' ? 1 : 2 + (artIdx++ % 3);
          });
        } else {
          model.parts.forEach((p, i) => { p.extruder = pre > 1 ? (i % pre) + 1 : 1; });
        }
        state.model = model;
        state.buildSeq = (state.buildSeq || 0) + 1;   // D06：供一键模式判断「本次 build 已完成」
        state.disc = disc;

        // 预览默认「分块视图」：统一底色 + 分块线，不涂颜色
        const blockMode = state.blockView;

        renderHud(model, disc);
        renderLegend(model.parts, blockMode ? { cells: model.parts.length, layered: stacked } : null);
        renderWarnings(model.warnings);
        const keepView = state.keepView && state.lastD === disc.D;
        PV.setModel(model.parts, {
          radius: disc.D / 2,
          height: stacked ? 0.2 : disc.thickness + (state.mode === 'relief' ? num('reliefH', 0.8) : 0),
          keepView,
          blockMode,
          explode: stacked,
          layerCount: stacked ? state.layers.count : 1,
          activeLayer: state.layers.active + 1,
          spacing: disc.D * 1.15,
        });
        state.keepView = true;
        state.lastD = disc.D;

        if (model.ok) {
          const s = model.stats;
          const flipTip = $('flip').checked ? ' · 已反转 180°（图案面朝下，预览看到的是背面）' : '';
          const stackTip = stacked ? ` · ${state.layers.count} 层并排显示，点盘子或层标签可切换编辑` : '';
          setStatus(`已生成 ${s.partCount} 个部件 · ${s.triangles} 三角面 · 耗时 ${s.ms}ms${flipTip}${stackTip}`, 'ok');
          $('btnExport').disabled = false;
          $('btnStl').disabled = false;
        } else {
          setStatus(model.error || '生成失败', 'err');
          $('btnExport').disabled = true;
          $('btnStl').disabled = true;
        }
      } catch (err) {
        console.error(err);
        setStatus('生成出错：' + (err && err.message ? err.message : err), 'err');
        toast('生成出错，请检查参数或图案', true);
      } finally {
        state.building = false;
        $('busy').classList.add('hide');
        if (state.queue) { state.queue = false; build(); }
      }
    }, 16);
  }

  let buildTimer = 0;
  function schedule() {
    clearTimeout(buildTimer);
    buildTimer = setTimeout(build, 150);
  }

  // ------------------------------------------------------------ 渲染
  function renderHud(model, disc) {
    // HUD 数字用里程表式滚动（移植自 affectui/number-ticker）
    if (window.MD.Motion) {
      window.MD.Motion.ticker($('stParts'), model.parts.length, 650);
      window.MD.Motion.ticker($('stTris'), model.stats.triangles || 0, 750);
    } else {
      $('stParts').textContent = model.parts.length;
      $('stTris').textContent = fmtNum(model.stats.triangles || 0);
    }
    const bad = model.stats.meshBad || 0;
    const wrap = $('stCheckWrap');
    $('stCheck').textContent = bad === 0 ? '通过' : bad + ' 异常';
    wrap.className = 'stat ' + (bad === 0 ? 'ok' : 'bad');
  }

  function renderLegend(parts, gridInfo) {
    const el = $('legend');
    if (!parts.length) { el.innerHTML = ''; el.style.display = 'none'; return; }
    el.style.display = '';
    if (gridInfo && gridInfo.layered) {
      const byLayer = {};
      for (const p of parts) {
        const L = p.layer || 0;
        byLayer[L] = (byLayer[L] || 0) + 1;
      }
      const rowsL = Object.keys(byLayer).sort((a, b) => a - b).map((L) =>
        `<div class="lg-i"><span class="dot" style="background:#8b9cb4"></span><span class="nm">第${L}层</span><span class="ex">${byLayer[L]} 个</span></div>`
      ).join('');
      el.innerHTML = `<div class="lg-h"><span>分层部件</span><span>共 ${parts.length}</span></div>${rowsL}`;
      return;
    }
    if (gridInfo && parts.length > 24) {
      el.innerHTML = `<div class="lg-h"><span>部件</span><span>共 ${gridInfo.cells} 个</span></div>
        <div class="lg-i"><span class="dot" style="background:#e2e7ee"></span><span class="nm">分块视图 · 未上色</span></div>
        <div class="lg-i" style="color:#8a93a0;line-height:1.4">颜色在拓竹里逐块指定；部件太多时可在对象列表里多选后批量改色。</div>`;
      return;
    }
    const max = 80;
    const rows = parts.slice(0, max).map((p) => (
      `<div class="lg-i" title="${p.name} · ${p.area.toFixed(1)}mm²">
        <span class="dot" style="background:${gridInfo ? '#e2e7ee' : p.color}"></span>
        <span class="nm">${p.name}</span>
        <span class="ex">T${p.extruder || 1}</span>
      </div>`
    )).join('');
    const more = parts.length > max
      ? `<div class="lg-i" style="color:#8a93a0">… 还有 ${parts.length - max} 个部件</div>` : '';
    const head = gridInfo ? '分块' : '预览配色';
    el.innerHTML = `<div class="lg-h"><span>部件（${parts.length}）· ${head}</span><span>耗材</span></div>${rows}${more}`;
  }

  function renderWarnings(list) {
    const el = $('warns');
    if (!list || !list.length) { el.className = 'warns hide'; el.innerHTML = ''; return; }
    el.className = 'warns';
    el.innerHTML = list.slice(0, 3).map((w) => `<div class="warn">${w}</div>`).join('');
  }

  // ------------------------------------------------------------ 文件上传
  /**
   * 从 SVG 文本里提取文字轮廓（异步栅格化）。
   * 「上传图案」与「跨模块发送过来的素材」共用，避免封面 DIY 的标题在发送后丢失。
   */
  async function textParts(text) {
    const out = { textRings: [], textHoles: [], textProtect: [] };
    if (!state.cut.textAsCut || !/<text[\s>\/]/i.test(text)) return out;
    try {
      const t = await SVG.textToSolids(text, {
        textRes: state.cut.textFine ? 2400 : 1200,
      });
      if (t && t.solids) {
        // 栅格化轮廓会带出像素级噪点字腔；把它们也当刀路/保护区，就是「文字很碎」的来源。
        // 借鉴 vinyl-engine 的最小特征过滤：只保留相对主字形足够大的轮廓与字腔。
        const areaOf = (r) => Math.abs(E.ringArea(r));
        const maxA = Math.max(1, ...t.solids.map((s) => areaOf(s.outer)));
        const minGlyph = maxA * 0.002;
        const minCavity = maxA * 0.004;
        for (const s of t.solids) {
          if (areaOf(s.outer) < minGlyph) { out.skipped = (out.skipped || 0) + 1; continue; }
          out.textRings.push({ pts: s.outer, closed: true });
          out.textProtect.push(s.outer);
          for (const h of s.holes || []) {
            if (areaOf(h) < minCavity) { out.skipped = (out.skipped || 0) + 1; continue; }
            out.textRings.push({ pts: h, closed: true });
            out.textHoles.push(h);
            out.textProtect.push(h);
          }
        }
      }
    } catch (e) { /* 文字转曲失败不阻断主图案 */ }
    return out;
  }

  let loadSeq = 0;   // D18：异步解析的代次令牌
  async function loadFile(file) {
    if (!file) return;
    const mySeq = ++loadSeq;
    const name = file.name || 'pattern';
    const lower = name.toLowerCase();
    const info = $('fileInfo');
    info.className = 'hint';
    info.textContent = '正在解析 ' + name + ' …';

    try {
      if (lower.endsWith('.svg')) {
        const text = await file.text();
        if (mySeq !== loadSeq) return;
        // 位图描摹输出先净化：丢白纸/抗锯齿色阶/画布边框，拆复合子路径、滤掉小斑点
        const tc = TC.clean(text, { enabled: state.traceClean, strength: state.traceStrength });
        if (tc.ok === false && tc.isTrace) throw new Error(tc.error || '图案净化失败');   // D30
        const svgText = (tc.ok && tc.isTrace) ? tc.svg : text;
        // 所有 SVG 统一按「轮廓 = 切线」处理：填充形状取外轮廓、描边取中心线，
        // 再由 cut-core 把圆片（带中心孔）切成多个共面部件。
        const doc = CUT.fromSVG(svgText, { ignoreBg: state.cut.ignoreBg });
        if (!doc.ok) throw new Error(doc.error || 'SVG 解析失败');
        const tp = await textParts(text);
        if (mySeq !== loadSeq) return;
        state.cutDoc = {
          paths: doc.paths, bbox: doc.bbox, name, file,
          textRings: tp.textRings, textHoles: tp.textHoles,
          textProtect: tp.textProtect, warnings: doc.warnings,
          cleanReport: tc.report,
        };
        state.pattern = null;
        state.fileKind = 'svg';
        info.className = 'hint ok';
        const cr = tc.report;
        info.textContent = name + ' · ' + doc.paths.length + ' 条切线' +
          (tp.textRings.length ? ' + ' + tp.textRings.length + ' 组文字轮廓' : '') +
          (cr.isTrace ? ' · 已净化 −' + cr.droppedLight + ' 浅色层 / −' +
            cr.droppedFrame + ' 边框 / −' + cr.droppedTiny + ' 斑点' : '');
        if (doc.warnings && doc.warnings.length) toast(doc.warnings[0]);
      } else if (/\.(png|jpe?g|webp|bmp)$/.test(lower)) {
        const kRaw = $('kColors').value;
        const res = await RAST.fromFile(file, {
          colors: kRaw === 'auto' ? 0 : parseInt(kRaw, 10),
          resolution: num('res', 240),
          simplify: 0.85,
        });
        if (!res.ok) throw new Error(res.error || '图片矢量化失败');
        state.cutDoc = null; // 位图仍走旧通道（P6 重做）
        state.pattern = { regions: res.regions, bbox: res.bbox, meta: { name, type: 'raster', file } };
        state.fileKind = 'raster';
        info.className = 'hint ok';
        info.textContent = `${name} · 量化为 ${res.regions.length} 色 · ${res.size.w}×${res.size.h}px`;
      } else {
        throw new Error('仅支持 SVG / PNG / JPG');
      }
      state.src = 'file';
      setSrc('file');
      state.keepView = true;
    } catch (err) {
      console.error(err);
      info.className = 'hint err';
      info.textContent = String(err.message || err);
      toast(String(err.message || err), true);
    }
  }

  // ------------------------------------------------------------ 纹理参数 UI
  function renderTexParams() {
    const t = T.LIST.find((x) => x.id === state.tex.id);
    const host = $('texParams');
    if (!t) { host.innerHTML = ''; return; }
    host.innerHTML = t.params.map((p) => `
      <label class="fld block">
        <span>${p.label} <b id="tv_${p.key}">${state.tex.vals[p.key]}</b></span>
        <input type="range" data-tp="${p.key}" min="${p.min}" max="${p.max}" step="${p.step}" value="${state.tex.vals[p.key]}">
      </label>`).join('');
    host.querySelectorAll('input[data-tp]').forEach((inp) => {
      inp.addEventListener('input', () => {
        const key = inp.getAttribute('data-tp');
        state.tex.vals[key] = parseFloat(inp.value);
        const lab = $('tv_' + key);
        if (lab) lab.textContent = inp.value;
        schedule();
      });
    });
  }

  function renderTexSelect() {
    $('texSel').innerHTML = T.LIST.map((t) => `<option value="${t.id}">${t.name}</option>`).join('');
    $('texSel').value = state.tex.id;
  }

  // ------------------------------------------------------------ 切换图案源
  /** 图案库：把选中的矢量图案生成单色线稿 SVG，走与上传 SVG 相同的解析/切割链路 */
  /** 图案库 / 上传 SVG 共用：把一段线稿 SVG 变成一份「刀路文档」 */
  function useCutSVG(text, name, label) {
    const doc = CUT.fromSVG(text, { ignoreBg: state.cut.ignoreBg });
    if (!doc.ok) { toast(doc.error || '图案解析失败'); return false; }
    state.cutDoc = {
      paths: doc.paths, bbox: doc.bbox, name,
      textRings: [], warnings: doc.warnings,
    };
    state.pattern = null;
    state.fileKind = 'svg';
    const info = $('libInfo');
    if (info) {
      info.className = 'hint ok';
      info.textContent = '已套用「' + label + '」· ' + doc.paths.length + ' 条刀路';
    }
    return true;
  }

  function applyLib(key) {
    if (!window.MD || !MD.PatternLib) { toast('图案库未加载'); return; }
    const text = MD.PatternLib.toSVG(key, { lineWidth: 1.2 });
    if (!useCutSVG(text, key, MD.PatternLib.PATTERNS[key].label)) return;
    state.libKind = 'pattern';
    setSrc('lib');
  }

  /** 封面纹样：12 种唱片版式 → 圆形构图线稿 */
  function applyCover(key) {
    if (!window.MD || !MD.CoverLib) { toast('封面纹样库未加载'); return; }
    const text = MD.CoverLib.toSVG(key, { lineWidth: 1.2 });
    if (!useCutSVG(text, key, MD.CoverLib.COVERS[key].label)) return;
    state.libKind = 'cover';
    state.coverKey = key;
    setSrc('lib');
  }

  /** 魔法阵：12 原型 × 20 变体，参数改动后重新生成 */
  function applyMagic(key) {
    if (!window.MD || !MD.MagicLib) { toast('魔法阵库未加载'); return; }
    state.magicKey = key;
    state.libKind = 'magic';
    const text = MD.MagicLib.toSVG(key, {
      variant: state.magicVar, density: state.magicDens, rot: 0, lineWidth: 1.2,
    });
    const label = MD.MagicLib.PROTOS[key].label + ' 第 ' + state.magicVar + ' 变体';
    if (!useCutSVG(text, key, label)) return;
    setSrc('lib');
  }

  function setSrc(src) {
    state.src = src;
    if (state.srcN && state.srcN[src] != null) {
      $('N').value = state.srcN[src];
      syncN();
    }
    $('srcTabs').querySelectorAll('button').forEach((b) => {
      b.classList.toggle('on', b.getAttribute('data-src') === src);
    });
    $('paneFile').classList.toggle('hide', src !== 'file');
    $('paneTex').classList.toggle('hide', src !== 'texture');
    $('paneBead').classList.toggle('hide', src !== 'bead');
    $('paneText').classList.toggle('hide', src !== 'text');
    $('paneLib').classList.toggle('hide', src !== 'lib');
    // 变换面板：上传图案 / 图案库（都走新内核，支持 xform）；拼豆有图案时也可调
    const showXform = src === 'file' || src === 'lib' ||
      (src === 'bead' && !!(state.pattern && state.pattern.regions));
    $('paneXform').classList.toggle('hide', !showXform);
    state.keepView = true;
    schedule();
  }

  // ------------------------------------------------------------ 导出
  /** 文件名清洗：去扩展名、去 Windows 非法字符、空格转连字符、限长 */
  function cleanStem(s, max) {
    return String(s == null ? '' : s)
      .replace(/\.[a-z0-9]{2,5}$/i, '')
      .replace(/[\\/:*?"<>|]+/g, '')
      .replace(/\s+/g, '-')
      .slice(0, max || 20) || '未命名';
  }

  /** 本地时间戳 YYYYMMDD-HHmmss（精确到秒，同参数连导也不撞名） */
  function timeStamp() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    return String(d.getFullYear()) + p(d.getMonth() + 1) + p(d.getDate()) +
      '-' + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds()) +
      String(d.getMilliseconds()).padStart(3, '0');   // D34：同秒连导不撞名
  }

  /** 当前图案的可读名字（用于文件名与 3MF 内部对象名） */
  function patternLabel() {
    if (state.src === 'none') return '纯扇形';
    if (state.src === 'texture') return '纹理-' + state.tex.id;
    if (state.src === 'bead') return '拼豆' + state.bead.n;
    if (state.src === 'text') return '文字';
    if (state.fileKind === 'raster') return '位图';
    if (state.src === 'file' && state.cutDoc) return state.cutDoc.name;  // D16：上传文件优先
    if (state.libKind === 'bridge' && state.cutDoc) return state.cutDoc.name;
    if (state.libKind === 'magic' && state.magicKey && window.MD.MagicLib) {
      return window.MD.MagicLib.PROTOS[state.magicKey].label + state.magicVar + '式';
    }
    if (state.libKind === 'cover' && state.coverKey && window.MD.CoverLib) {
      return window.MD.CoverLib.COVERS[state.coverKey].label;
    }
    if (state.libKind === 'pattern' && state.cutDoc && window.MD.PatternLib) {
      return (window.MD.PatternLib.PATTERNS[state.cutDoc.name] || {}).label || state.cutDoc.name;
    }
    if (state.cutDoc) return state.cutDoc.name;
    return '图案';
  }

  /**
   * 自动命名：花样唱片_D170_曼陀罗1式_N3_19块_20261106-1907
   * withStamp=false 用于 3MF 内部对象名（不带时间，拓竹对象树里更干净）。
   */
  function exportStem(withStamp) {
    const d = state.disc || { D: 60, N: 4 };
    const bits = ['花样唱片', 'D' + Math.round(d.D), cleanStem(patternLabel(), 20)];
    const N = Math.max(0, Math.round(d.N || 1));
    bits.push(N > 1 ? 'N' + N : '整圆');
    if (state.layers.mode === 'over') bits.push(state.layers.count + '层叠加');
    bits.push((state.model ? state.model.parts.length : 0) + '块');
    if (withStamp !== false) bits.push(timeStamp());
    return bits.join('_');
  }

  function download(data, filename) {
    const blob = data instanceof Blob ? data : new Blob([data], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    // 立刻回收会让部分浏览器取消下载，留足时间再释放
    setTimeout(() => URL.revokeObjectURL(url), 2000);   // D49：短时连导不再堆积 Blob
  }

  function guardExport() {
    const m = state.model;
    if (!m || !m.ok || !m.parts.length) { toast('还没有可导出的几何', true); return false; }
    const max = Math.max(4, Math.round(num('maxParts', 1200)));  // D07：与 build 口径一致
    if (m.parts.length > max) {
      toast(`部件数 ${m.parts.length} 超过上限 ${max}，请开启合并或提高过滤`, true);
      return false;
    }
    return true;
  }

  async function doExport3mf() {
    if (!guardExport()) return;
    const btn = $('btnExport');
    btn.disabled = true;
    const old = btn.textContent;
    btn.textContent = '正在打包…';
    try {
      const m = state.model;
      const parts = m.parts.map((p) => ({ name: p.name, mesh: p.mesh, extruder: p.extruder }));
      const stem = exportStem(false);           // 3MF 内部对象名：不带时间，拓竹对象树更干净
      const buf = await W.build3mf(parts, {
        plateCenter: [num('cx', 128), num('cy', 128)],
        objectName: stem,
        title: stem,
      });
      const file = exportStem(true) + '.3mf';   // 文件名：带参数 + 时间，永不重名
      download(new Blob([buf], { type: 'model/3mf' }), file);
      const mode = (parseInt($('preEx').value, 10) || 1) > 1 ? '已预分配 1–4 号耗材' : '未预分配耗材，导入后逐块指定';
      setStatus(`已导出 ${file} · ${m.parts.length} 部件 · ${(buf.length / 1024).toFixed(0)}KB · ${mode}`, 'ok');
      toast('已导出 ' + file);
    } catch (err) {
      console.error(err);
      setStatus('导出失败：' + err.message, 'err');
      toast('导出失败', true);
    } finally {
      btn.disabled = !(state.model && state.model.ok);   // D20：坏模型时保持禁用
      btn.textContent = old;
    }
  }

  async function doExportStl() {
    if (!guardExport()) return;
    const btn = $('btnStl');
    btn.disabled = true;
    const old = btn.textContent;
    btn.textContent = '正在打包…';
    try {
      const m = state.model;
      const parts = m.parts.map((p) => ({ name: p.name, mesh: p.mesh, extruder: p.extruder }));
      const buf = await W.buildStlZip(parts, {});
      const file = exportStem(true) + '_分部件STL.zip';
      download(new Blob([buf], { type: 'application/zip' }), file);
      setStatus(`已导出 ${file} · ${m.parts.length} 个部件`, 'ok');
    } catch (err) {
      setStatus('导出失败：' + err.message, 'err');
    } finally {
      btn.disabled = !(state.model && state.model.ok);
      btn.textContent = old;
    }
  }

  // ------------------------------------------------------------ 绑定
  function bind() {
    PV.init($('view'));
    PV.setPickHandler((layer) => switchLayer(layer - 1));
    renderTexSelect();
    renderTexParams();

    // 数字输入
    ['D', 'T', 'N', 'startAngle', 'gap', 'hole', 'reliefH', 'minArea', 'maxParts', 'cx', 'cy', 'res']
      .forEach((id) => {
        const el = $(id);
        if (!el) return;
        el.addEventListener('input', () => {
          if (id === 'N') syncN();
          schedule();
        });
      });

    // 间隙预设
    $('segGap').querySelectorAll('button').forEach((b) => {
      b.addEventListener('click', () => {
        $('gap').value = b.getAttribute('data-gap');
        $('segGap').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
        schedule();
      });
    });
    $('gap').addEventListener('input', () => {
      const v = num('gap', 0);
      $('segGap').querySelectorAll('button').forEach((x) => {
        x.classList.toggle('on', Math.abs(parseFloat(x.getAttribute('data-gap')) - v) < 1e-6);
      });
    });

    // N 分段按钮
    $('segN').querySelectorAll('button').forEach((b) => {
      b.addEventListener('click', () => {
        $('N').value = b.getAttribute('data-n');
        if (state.srcN) state.srcN[state.src] = parseInt(b.getAttribute('data-n'), 10);
        syncN();
        schedule();
      });
    });
    $('N').addEventListener('input', () => {
      if (state.srcN) state.srcN[state.src] = Math.max(0, Math.min(12, Math.round(num('N', 4))));
      syncN();
    });

    // 图案源
    $('srcTabs').querySelectorAll('button').forEach((b) => {
      b.addEventListener('click', () => {
        const src = b.getAttribute('data-src');
        if (src === 'texture' && !state.tex.vals) state.tex.vals = T.defaults(state.tex.id);
        setSrc(src);
      });
    });

    // 唱片预设
    $('segDisc').querySelectorAll('button').forEach((b) => {
      b.addEventListener('click', () => {
        $('D').value = b.getAttribute('data-d');
        $('hole').value = b.getAttribute('data-hole');
        state.keepView = false;
        schedule();
      });
    });

    // 层数
    $('segLayers').querySelectorAll('button').forEach((b) => {
      b.addEventListener('click', () => setLayerCount(parseInt(b.getAttribute('data-l'), 10)));
    });

    // 厚度模式
    $('segStack').querySelectorAll('button').forEach((b) => {
      b.addEventListener('click', () => setStackMode(b.getAttribute('data-stack')));
    });

    // 文字
    ['txtContent', 'txtLayout', 'txtFont', 'txtSize', 'txtSpacing', 'txtRadius', 'txtStart',
      'txtFacing', 'txtRepeat', 'txtDivide', 'txtBold', 'txtDx', 'txtDy', 'txtRot'].forEach((id) => {
      const el = $(id);
      if (!el) return;
      const ev = (el.tagName === 'SELECT' || el.type === 'checkbox') ? 'change' : 'input';
      el.addEventListener(ev, () => { state.keepView = true; schedule(); });
    });

    // 拼豆格数
    $('beadN').addEventListener('input', () => {
      state.bead.n = parseFloat($('beadN').value);
      state.keepView = true;
      schedule();
    });

    // 纹理
    $('texSel').addEventListener('change', () => {
      state.tex.id = $('texSel').value;
      state.tex.vals = T.defaults(state.tex.id);
      renderTexParams();
      state.src = 'texture';
      state.keepView = true;
      build();
    });

    // 上传
    const drop = $('drop');
    const fileIn = $('file');
    drop.addEventListener('click', () => fileIn.click());
    fileIn.addEventListener('change', () => {
      if (fileIn.files && fileIn.files[0]) loadFile(fileIn.files[0]);
      fileIn.value = '';
    });
    ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => {
      e.preventDefault(); drop.classList.add('over');
    }));
    ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => {
      e.preventDefault(); drop.classList.remove('over');
    }));
    drop.addEventListener('drop', (e) => {
      const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      // D31：.amsdoc 由 bridge.js 处理，这里不能同时当成图案文件解析
      if (f && !/\.amsdoc$/i.test(f.name)) loadFile(f);
    });
    // 图案库网格
    if ($('libGrid') && window.MD && MD.PatternLib) {
      $('libGrid').innerHTML = MD.PatternLib.list().map((p) =>
        '<button class="libCell" data-k="' + p.key + '" title="' + p.label + '">' +
        MD.PatternLib.toSVG(p.key, { lineWidth: 2.6 }) +
        '<span>' + p.label + '</span></button>').join('');
      $('libGrid').addEventListener('click', (e) => {
        const b = e.target.closest('.libCell');
        if (b) applyLib(b.getAttribute('data-k'));
      });
    }

    // 封面纹样网格
    if ($('coverGrid') && window.MD && MD.CoverLib) {
      $('coverGrid').innerHTML = MD.CoverLib.list().map((p) =>
        '<button class="libCell" data-c="' + p.key + '" title="' + p.label + ' · ' + p.desc + '">' +
        MD.CoverLib.toSVG(p.key, { lineWidth: 2.6 }) +
        '<span>' + p.label + '</span></button>').join('');
      $('coverGrid').addEventListener('click', (e) => {
        const b = e.target.closest('.libCell');
        if (b) applyCover(b.getAttribute('data-c'));
      });
    }

    // 魔法阵网格 + 变体/密度
    if ($('magicGrid') && window.MD && MD.MagicLib) {
      $('magicGrid').innerHTML = MD.MagicLib.list().map((p) =>
        '<button class="libCell" data-m="' + p.key + '" title="' + p.label + '">' +
        MD.MagicLib.toSVG(p.key, { variant: 1, density: 1, lineWidth: 2.6 }) +
        '<span>' + p.label + '</span></button>').join('');
      $('magicGrid').addEventListener('click', (e) => {
        const b = e.target.closest('.libCell');
        if (b) applyMagic(b.getAttribute('data-m'));
      });
      let mt = 0;
      const refreshMagic = () => {
        state.magicVar = parseInt($('magicVar').value, 10) || 1;
        state.magicDens = (parseInt($('magicDens').value, 10) || 100) / 100;
        $('mvV').textContent = state.magicVar;
        $('mdV').textContent = Math.round(state.magicDens * 100);
        clearTimeout(mt);
        mt = setTimeout(() => {
          if (state.src === 'lib' && state.libKind === 'magic' && state.magicKey) applyMagic(state.magicKey);
        }, 220);
      };
      $('magicVar').addEventListener('input', refreshMagic);
      $('magicDens').addEventListener('input', refreshMagic);
    }

    $('kColors').addEventListener('change', () => {
      if (state.src === 'file' && state.fileKind === 'raster' && state.pattern && state.pattern.meta.file) {
        loadFile(state.pattern.meta.file);
      }
    });
    $('res').addEventListener('change', () => {
      if (state.src === 'file' && state.fileKind === 'raster' && state.pattern && state.pattern.meta.file) {
        loadFile(state.pattern.meta.file);
      }
    });

    // 把当前图案一键套用到所有中间层（唱片模式 L2..L(n-1)）
    $('applyAllArt').addEventListener('click', () => {
      if (!state.recordMode) { toast('请先切到唱片模式'); return; }
      const L = Math.max(1, Math.min(5, state.layers.count));
      const cur = liveSpec();
      let n = 0;
      for (let i = 1; i < L - 1; i++) { state.layerData[i] = Object.assign({}, cur); n++; }
      renderPaintLayers();
      schedule();
      toast(n ? '已把当前图案应用到 ' + n + ' 个中间层' : '当前层数没有中间层');
    });

    // 唱片层堆叠模式
    $('segRecord').querySelectorAll('button').forEach((b) => {
      b.addEventListener('click', () => {
        state.recordMode = b.getAttribute('data-rec') === 'on';
        $('segRecord').querySelectorAll('button').forEach((x) =>
          x.classList.toggle('on', (x.getAttribute('data-rec') === 'on') === !!state.recordMode));
        schedule();
      });
    });

    // 图案净化：改变开关/强度需要重新解析源文件
    const onTrace = () => {
      state.traceClean = $('traceClean').checked;
      state.traceStrength = $('traceStrength').value;
      // D22：不能调全量 syncUIFromState（会把刚输入但尚未同步到 state 的文字冲掉）
      if ($('traceInfo')) $('traceInfo').textContent = state.traceClean
        ? '自动识别位图描摹输出，只保留深色墨线；手绘线稿原样放行'
        : '净化已关闭：所有颜色阶的边界都会成为切线，可能产生细碎分区';
      const file = state.cutDoc && state.cutDoc.file;
      if (state.src === 'file' && file) loadFile(file);
      else schedule();
    };
    $('traceClean').addEventListener('change', onTrace);
    $('traceStrength').addEventListener('change', onTrace);

    // P2 切割参数：只影响几何，直接重算，不必重新解析 SVG（比旧管线快得多）
    const readCut = () => {
      state.cut.slotMM = parseFloat($('cutSlot').value) || 0.6;
      state.cut.detail = $('cutDetail').value;
      state.cut.lineSplit = $('cutLineSplit').checked;
      state.cut.textAsCut = $('cutTextAsCut').checked;
      state.cut.textFine = $('cutTextFine').checked;
      state.cut.ignoreBg = $('cutIgnoreBg').checked;
      $('cutSlotV').textContent = state.cut.slotMM.toFixed(2);
      syncCutInfo();
      schedule();
    };
    ['cutSlot', 'cutDetail', 'cutLineSplit', 'cutTextAsCut'].forEach((id) => {
      const el = $(id);
      if (el) el.addEventListener(id === 'cutDetail' ? 'change' : 'input', readCut);
    });
    // 「忽略背景」会改变刀路提取本身，需要拿源文件重新解析一次
    $('cutIgnoreBg').addEventListener('change', () => {
      readCut();
      if (state.src === 'file' && state.cutDoc && state.cutDoc.file) loadFile(state.cutDoc.file);
    });
    // 「文字精细模式」改变栅格分辨率，也要重新解析一次
    $('cutTextFine').addEventListener('change', () => {
      readCut();
      if (state.src === 'file' && state.cutDoc && state.cutDoc.file) loadFile(state.cutDoc.file);
    });

    // 变换
    const xf = () => {
      state.xform.sx = num('pScale', 100);
      state.xform.sy = num('pScaleY', 100);
      state.xform.dx = num('pdx', 0);
      state.xform.dy = num('pdy', 0);
      state.xform.rot = num('prot', 0);
      state.xform.keep = $('pkeep').checked;
      $('pScaleV').textContent = state.xform.sx + '%';
      $('pScaleYV').textContent = state.xform.sy + '%';
      $('pScaleY').disabled = state.xform.keep;
      schedule();
    };
    ['pScale', 'pScaleY', 'pdx', 'pdy', 'prot'].forEach((id) => {
      const el = $(id);
      if (el) el.addEventListener('input', xf);
    });
    $('pkeep').addEventListener('change', xf);
    $('pScale').addEventListener('input', () => {
      if ($('pkeep').checked) $('pScaleY').value = $('pScale').value;
    });

    // 模式
    $('modes').querySelectorAll('.mode').forEach((b) => {
      b.addEventListener('click', () => {
        state.mode = b.getAttribute('data-mode');
        $('modes').querySelectorAll('.mode').forEach((x) => x.classList.toggle('on', x === b));
        $('reliefRow').style.display = state.mode === 'relief' ? '' : 'none';
        $('engraveRow').style.display = state.mode === 'engrave' ? '' : 'none';
        state.keepView = false;
        build();
      });
    });

    ['merge', 'cutGap', 'flip'].forEach((id) => {
      $(id).addEventListener('change', () => { state.keepView = true; schedule(); });
    });
    $('preEx').addEventListener('change', () => { state.keepView = true; schedule(); });

    // 视角
    $('btnTop').addEventListener('click', () => {
      PV.setView('top');
      $('btnTop').classList.add('on'); $('btnIso').classList.remove('on');
    });
    $('btnIso').addEventListener('click', () => {
      PV.setView('iso');
      $('btnIso').classList.add('on'); $('btnTop').classList.remove('on');
    });
    $('btnReset').addEventListener('click', () => PV.fit());
    $('btnBlock').addEventListener('click', () => {
      state.blockView = !state.blockView;
      $('btnBlock').classList.toggle('on', state.blockView);
      $('btnBlock').textContent = state.blockView ? '分块' : '配色';
      state.keepView = true;
      build();
    });

    // 导出
    $('btnExport').addEventListener('click', doExport3mf);
    $('btnStl').addEventListener('click', doExportStl);

    // 帮助
    $('btnHelp').addEventListener('click', () => $('modal').classList.remove('hide'));
    $('btnCloseHelp').addEventListener('click', () => $('modal').classList.add('hide'));
    $('modal').addEventListener('click', (e) => {
      if (e.target === $('modal')) $('modal').classList.add('hide');
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') $('modal').classList.add('hide');
    });
  }

  function syncN() {
    if (state.srcN && state.srcN[state.src] == null) state.srcN[state.src] = Math.round(num('N', 4));
    const n = Math.round(num('N', 4));
    $('segN').querySelectorAll('button').forEach((b) => {
      b.classList.toggle('on', parseInt(b.getAttribute('data-n'), 10) === n);
    });
  }

  // ------------------------------------------------------------ 启动
  window.addEventListener('DOMContentLoaded', () => {
    bind();
    syncN();
    DEFAULT_SPEC = JSON.parse(JSON.stringify(liveSpec()));
    setLayerCount(state.layers.count);
    state.keepView = false;
    build();
  });

  // 调试/自动化钩子（不影响正常使用）
  window.MD = window.MD || {};
  window.MD.app = state;

  /** P4：跨模块素材接收入口 —— 图鉴 / 工坊 / 封面 DIY 发来的成品直接落到新内核 */
  window.MD.applyBridgeSVG = async function (payload) {
    if (!payload || !payload.svg) return false;
    const label = payload.name || '素材';
    // 封面 DIY 若上传的是矢量 SVG，会附上原始文本：优先用原始轮廓做切线，
    // 避免用版式转过的描边版（会多出内部重描线）。
    const text = payload.rawSvg || payload.svg;
    const tc = TC.clean(text, { enabled: state.traceClean, strength: state.traceStrength });
    if (tc.ok === false && tc.isTrace) { toast(tc.error || '图案净化失败', true); return false; }  // D30
    const svgText = (tc.ok && tc.isTrace) ? tc.svg : text;
    const doc = CUT.fromSVG(svgText, { ignoreBg: state.cut.ignoreBg });
    if (!doc.ok) { toast(doc.error || '素材解析失败', true); return false; }
    const mySeq = ++loadSeq;
    const tp = await textParts(text);
    if (mySeq !== loadSeq) return false;   // D18
    state.cutDoc = {
      paths: doc.paths, bbox: doc.bbox, name: label,
      textRings: tp.textRings, textHoles: tp.textHoles,
      textProtect: tp.textProtect, warnings: doc.warnings,
      from: payload.from || '', cleanReport: tc.report,
    };
    state.pattern = null;
    state.fileKind = 'svg';
    state.libKind = 'bridge';
    state.src = 'lib';
    setSrc('lib');
    const info = $('libInfo');
    if (info) {
      info.className = 'hint ok';
      info.textContent = '已套用「' + label + '」· ' + doc.paths.length + ' 条切线' +
        (payload.from ? ' · 来自' + payload.from : '');
    }
    toast('已套用「' + label + '」' + (payload.from ? ' · 来自' + payload.from : ''));
    return true;
  };
})();
