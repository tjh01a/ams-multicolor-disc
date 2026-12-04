/*!
 * preview.js — Three.js 预览（Z 轴向上，与切片软件一致）
 */
(function (root) {
  'use strict';
  const THREE = root.THREE;
  if (!THREE) throw new Error('preview.js: 缺少 three.js');

  let renderer, scene, camera, canvasEl;
  let group = null;
  let plate = null;
  let outline = null;
  let gridLines = null;
  let labelBox = null;
  let labels = [];
  let pickHandler = null;
  let needRender = true;
  let rafId = 0;

  const cam = { az: -Math.PI / 2, el: 0.86, dist: 180, target: new THREE.Vector3(0, 0, 0.5) };
  const view = { mode: 'iso', radius: 30, height: 1 };

  function init(canvas) {
    canvasEl = canvas;
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: false });
    renderer.setPixelRatio(Math.min(root.devicePixelRatio || 1, 2));

    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(38, 1, 0.5, 6000);
    camera.up.set(0, 0, 1);

    const hemi = new THREE.HemisphereLight(0xffffff, 0x93a4b8, 0.45);
    scene.add(hemi);
    const key = new THREE.DirectionalLight(0xffffff, 0.5);
    key.position.set(70, -90, 140);
    scene.add(key);
    const fill = new THREE.DirectionalLight(0xffffff, 0.18);
    fill.position.set(-90, 70, 60);
    scene.add(fill);

    bindInput();
    resize();
    loop();
    return api;
  }

  function resize() {
    if (!renderer) return;
    const w = canvasEl.clientWidth || 1;
    const h = canvasEl.clientHeight || 1;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    needRender = true;
  }

  function disposeGroup() {
    if (!group) return;
    group.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) o.material.dispose();
    });
    scene.remove(group);
    group = null;
  }

  /** 分块线：沿每个部件的真实轮廓画线（拼豆格 / 扇形 / 图案区域都通用） */
  function buildPartLines(parts, shift) {
    const pts = [];
    for (const p of parts) {
      const z = (p.z1 == null ? 1 : p.z1) + 0.012;
      const dx = shift ? ((p.layer || 1) - 1 - shift.mid) * shift.spacing : 0;
      const solids = p.solids || [];
      for (const s of solids) {
        for (const ring of [s.outer].concat(s.holes || [])) {
          for (let i = 0; i < ring.length; i++) {
            const a = ring[i], b = ring[(i + 1) % ring.length];
            pts.push(a[0] + dx, a[1], z, b[0] + dx, b[1], z);
          }
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    return new THREE.LineSegments(g, new THREE.LineBasicMaterial({
      color: 0x7d8899, transparent: true, opacity: 0.55,
    }));
  }

  function setModel(parts, opts) {
    opts = opts || {};
    disposeGroup();
    group = new THREE.Group();

    const R = opts.radius || 30;
    const layers = opts.layerCount || 1;
    const explode = !!opts.explode && layers > 1;
    const spacing = opts.spacing || R * 2.4;
    const mid = (layers - 1) / 2;
    view.explode = explode;
    view.spacing = spacing;
    view.layers = layers;
    view.activeLayer = opts.activeLayer || 1;
    view.rowWidth = explode ? (layers - 1) * spacing + R * 2 : R * 2;

    for (const p of parts) {
      const m = p.mesh;
      if (!m || !m.indices.length) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(m.positions), 3));
      g.setIndex(new THREE.BufferAttribute(new Uint32Array(m.indices), 1));
      g.computeVertexNormals();
      const mat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(opts.blockMode
          ? (p.role === 'pattern'
            ? ((p.index || 0) % 2 ? '#a8b6c8' : '#8b9cb4')
            : '#eef2f7')
          : (p.color || '#cccccc')),
        roughness: 0.82,
        metalness: 0.03,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(g, mat);
      mesh.name = p.name;
      mesh.userData.layer = p.layer || 0;
      if (explode) {
        mesh.position.x = ((p.layer || 1) - 1 - mid) * spacing;
        mesh.position.z = -p.z0;   // 摊平到同一高度，方便看每一层
      }
      group.add(mesh);
    }
    scene.add(group);

    // 底板（并排展示时不放）
    if (plate) { scene.remove(plate); plate.geometry.dispose(); plate.material.dispose(); plate = null; }
    if (!explode) {
      const pg = new THREE.CylinderGeometry(R * 1.42, R * 1.42, 0.12, 96);
      pg.rotateX(Math.PI / 2);
      pg.translate(0, 0, -0.12);
      plate = new THREE.Mesh(pg, new THREE.MeshStandardMaterial({
        color: 0xd3dbe6, roughness: 0.95, metalness: 0,
      }));
      scene.add(plate);
    }

    // 圆片轮廓线
    if (outline) { scene.remove(outline); outline.geometry.dispose(); outline.material.dispose(); }
    outline = null;
    if (!explode) {
      const pts = [];
      for (let i = 0; i <= 128; i++) {
        const a = (i / 128) * Math.PI * 2;
        pts.push(new THREE.Vector3(Math.cos(a) * R, Math.sin(a) * R, (opts.height || 1) + 0.01));
      }
      outline = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts),
        new THREE.LineBasicMaterial({ color: 0x8b95a4, transparent: true, opacity: 0.55 }));
      scene.add(outline);
    }

    // 分块线（并排时每盘单独偏移）
    if (gridLines) { scene.remove(gridLines); gridLines.geometry.dispose(); gridLines.material.dispose(); gridLines = null; }
    if (opts.blockMode) {
      gridLines = buildPartLines(parts, explode ? { spacing, mid } : null);
      scene.add(gridLines);
    }

    buildLabels(parts, R, spacing, mid, explode, opts);

    view.radius = R;
    view.height = opts.height || 1;
    if (!opts.keepView) fit();
    needRender = true;
  }

  // ---------------------------------------------------------------- 层标签
  function buildLabels(parts, R, spacing, mid, explode, opts) {
    if (!labelBox) {
      labelBox = document.createElement('div');
      labelBox.className = 'layer-labels';
      canvasEl.parentNode.appendChild(labelBox);
    }
    const layerNames = [];
    const seen = {};
    for (const p of parts) {
      const L = p.layer || 0;
      if (!L) continue;
      if (!seen[L]) { seen[L] = { z0: p.z0, z1: p.z1 }; layerNames.push(L); }
      else { seen[L].z0 = Math.min(seen[L].z0, p.z0); seen[L].z1 = Math.max(seen[L].z1, p.z1); }
    }
    labelBox.innerHTML = '';
    labels = [];
    if (!explode || !layerNames.length) { labelBox.style.display = 'none'; return; }
    labelBox.style.display = '';
    layerNames.sort((a, b) => a - b).forEach((L) => {
      const el = document.createElement('div');
      el.className = 'layer-label' + (L === (opts.activeLayer || 1) ? ' on' : '');
      el.innerHTML = `<b>第${L}层</b><span>${seen[L].z0.toFixed(2)}–${seen[L].z1.toFixed(2)}mm</span>`;
      el.addEventListener('click', () => { if (pickHandler) pickHandler(L); });
      labelBox.appendChild(el);
      labels.push({ el, x: (L - 1 - mid) * spacing, y: R * 1.14, z: 0 });
    });
  }

  function updateLabels() {
    if (!labels || !labels.length) return;
    const w = canvasEl.clientWidth, h = canvasEl.clientHeight;
    const v = new THREE.Vector3();
    for (const L of labels) {
      v.set(L.x, L.y, L.z).project(camera);
      const sx = (v.x * 0.5 + 0.5) * w;
      const sy = (-v.y * 0.5 + 0.5) * h;
      L.el.style.transform = `translate(-50%, 0) translate(${sx}px, ${sy}px)`;
    }
  }

  function fit() {
    const R = view.radius || 30;
    const rv = Math.max(R * 1.5, (view.rowWidth || R * 2) * 0.55);
    const vFov = (camera.fov * Math.PI) / 180;
    const hFov = 2 * Math.atan(Math.tan(vFov / 2) * (camera.aspect || 1));
    cam.dist = rv / Math.sin(Math.min(vFov, hFov) / 2);
    cam.target.set(0, 0, (view.height || 1) * 0.5);
    applyCam();
  }

  function setView(name) {
    if (name === 'top') {
      cam.el = Math.PI / 2;
      cam.az = -Math.PI / 2;
    } else {
      cam.el = 0.86;
      cam.az = -Math.PI / 2 + 0.35;
    }
    view.mode = name;
    applyCam();
  }

  function applyCam() {
    cam.el = Math.max(0.06, Math.min(Math.PI / 2, cam.el));
    // 俯视时 up 不能与视线平行，否则画面朝向不稳定（会随机镜像/旋转）
    const topView = cam.el > Math.PI / 2 - 0.02;
    const el = topView ? Math.PI / 2 - 1e-4 : cam.el;
    const c = Math.cos(el), s = Math.sin(el);
    camera.position.set(
      cam.target.x + cam.dist * c * Math.cos(cam.az),
      cam.target.y + cam.dist * c * Math.sin(cam.az),
      cam.target.z + cam.dist * s
    );
    if (topView) camera.up.set(0, 1, 0);
    else camera.up.set(0, 0, 1);
    camera.lookAt(cam.target);
    needRender = true;
  }

  function bindInput() {
    let dragging = null;
    let lastX = 0, lastY = 0, downX = 0, downY = 0;

    const pickAt = (e) => {
      const r = canvasEl.getBoundingClientRect();
      const nx = ((e.clientX - r.left) / r.width) * 2 - 1;
      const ny = -((e.clientY - r.top) / r.height) * 2 + 1;
      const ray = new THREE.Raycaster();
      ray.setFromCamera(new THREE.Vector2(nx, ny), camera);
      const hits = ray.intersectObjects(group ? group.children : [], false);
      if (hits.length) {
        const layer = hits[0].object.userData.layer;
        if (layer) pickHandler(layer);
      }
    };

    const down = (e) => {
      dragging = (e.button === 2 || e.shiftKey) ? 'pan' : 'orbit';
      lastX = e.clientX; lastY = e.clientY;
      downX = e.clientX; downY = e.clientY;
      canvasEl.setPointerCapture && canvasEl.setPointerCapture(e.pointerId);
      e.preventDefault();
    };
    const move = (e) => {
      if (!dragging) return;
      const dx = e.clientX - lastX, dy = e.clientY - lastY;
      lastX = e.clientX; lastY = e.clientY;
      if (dragging === 'orbit') {
        cam.az -= dx * 0.008;
        cam.el += dy * 0.006;
        if (cam.el > Math.PI / 2) cam.el = Math.PI / 2;
        if (cam.el < 0.04) cam.el = 0.04;
      } else {
        const k = cam.dist / 700;
        const right = new THREE.Vector3().crossVectors(camera.up, new THREE.Vector3().subVectors(cam.target, camera.position)).normalize();
        cam.target.addScaledVector(right, dx * k);
        cam.target.z += dy * k;
      }
      applyCam();
    };
    const up = (e) => {
      const moved = Math.hypot(e.clientX - downX, e.clientY - downY);
      dragging = null;
      try { canvasEl.releasePointerCapture(e.pointerId); } catch (_) {}
      if (moved < 5 && pickHandler) pickAt(e);
    };

    canvasEl.addEventListener('pointerdown', down);
    canvasEl.addEventListener('pointermove', move);
    canvasEl.addEventListener('pointerup', up);
    canvasEl.addEventListener('pointercancel', up);
    canvasEl.addEventListener('contextmenu', (e) => e.preventDefault());
    canvasEl.addEventListener('wheel', (e) => {
      e.preventDefault();
      const f = Math.exp(e.deltaY * 0.0012);
      cam.dist = Math.max(view.radius * 0.8, Math.min(view.radius * 14, cam.dist * f));
      applyCam();
    }, { passive: false });

    // 触摸缩放
    let pinch = null;
    canvasEl.addEventListener('touchmove', (e) => {
      if (e.touches.length === 2) {
        const d = Math.hypot(
          e.touches[0].clientX - e.touches[1].clientX,
          e.touches[0].clientY - e.touches[1].clientY
        );
        if (pinch) {
          cam.dist = Math.max(view.radius * 0.8, Math.min(view.radius * 14, cam.dist * (pinch / d)));
          applyCam();
        }
        pinch = d;
      }
    }, { passive: true });
    canvasEl.addEventListener('touchend', () => { pinch = null; });

    if (root.ResizeObserver) new ResizeObserver(resize).observe(canvasEl);
    root.addEventListener('resize', resize);

    // GPU 上下文可能被系统回收：恢复后必须重画一帧，否则画布会一直空着
    canvasEl.addEventListener('webglcontextlost', (e) => { e.preventDefault(); });
    canvasEl.addEventListener('webglcontextrestored', () => { needRender = true; });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) needRender = true; });
  }

  function loop() {
    rafId = requestAnimationFrame(loop);
    if (!needRender) return;
    needRender = false;
    renderer.render(scene, camera);
    updateLabels();
  }

  function render() { needRender = true; }

  const api = {
    init, setModel, setView, fit, resize, render,
    setPickHandler: (fn) => { pickHandler = fn; },
    get camera() { return camera; },
    get scene() { return scene; },
    get group() { return group; },
  };
  root.MD = root.MD || {};
  root.MD.Preview = api;
})(window);
