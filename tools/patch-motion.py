# -*- coding: utf-8 -*-
import io

# ------------------------------------------------ 1) motion.js 引入 + 背景网格 + busy
P = '花样唱片.html'
h = io.open(P, encoding='utf-8').read()

h = h.replace('<body>\n<div id="app">',
'''<body>
<div class="gb-grid" aria-hidden="true"></div>
<div id="app">''')

h = h.replace('<div class="busy hide" id="busy"><span class="spin"></span>重新计算…</div>',
'''<div class="busy hide" id="busy"><span class="ui-shm busy-bar"></span><span class="ui-shm-text">正在重新计算…</span></div>''')

h = h.replace('<script src="js/pattern-text.js"></script>',
              '<script src="js/pattern-text.js"></script>\n<script src="js/motion.js"></script>')

io.open(P, 'w', encoding='utf-8').write(h)
print('html ok')

# ------------------------------------------------ 2) CSS
P2 = 'css/style.css'
c = io.open(P2, encoding='utf-8').read()

c += '''

/* ---------------------------------------------------------- 动效
   数字滚动移植自 affectui 的 motion/number-ticker（MIT License）
   https://github.com/flohoeller/affectui */
.ui-nt {
  --ui-nt-lh: 1.15em;
  position: relative;
  display: inline-flex;
  line-height: var(--ui-nt-lh);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.ui-nt__track { display: inline-flex; align-items: flex-start; height: var(--ui-nt-lh); line-height: var(--ui-nt-lh); }
.ui-nt__col {
  display: inline-block;
  height: var(--ui-nt-lh);
  overflow: hidden;
  -webkit-mask-image: linear-gradient(transparent, #000 14%, #000 86%, transparent);
  mask-image: linear-gradient(transparent, #000 14%, #000 86%, transparent);
}
.ui-nt__stack { display: flex; flex-direction: column; will-change: transform; }
.ui-nt__cell, .ui-nt__static { display: block; height: var(--ui-nt-lh); text-align: center; }
.ui-nt__static { white-space: pre; }

/* 微光扫过（骨架条 / 文字高亮），同样移植自 affectui/shimmer-loader */
.ui-shm {
  display: block;
  width: 100%;
  height: 10px;
  border-radius: 5px;
  background-color: #e8edf4;
  background-image: linear-gradient(100deg, transparent 0%, transparent 30%, rgba(255,255,255,.95) 50%, transparent 70%, transparent 100%);
  background-size: 150vw 100%;
  background-repeat: repeat-x;
  background-attachment: fixed;
  animation: ui-shm-sweep 2.2s linear infinite;
}
@keyframes ui-shm-sweep {
  from { background-position: -50vw 0; }
  to { background-position: 100vw 0; }
}
.ui-shm-text {
  display: inline-block;
  color: #7d8797;
  background-image: linear-gradient(90deg, #7d8797 0%, #7d8797 40%, var(--accent) 50%, #7d8797 60%, #7d8797 100%);
  background-size: 300% 100%;
  background-position: 100% 0;
  -webkit-background-clip: text;
  background-clip: text;
  -webkit-text-fill-color: transparent;
  animation: ui-shm-text 2s linear infinite;
}
@keyframes ui-shm-text {
  from { background-position: 100% 0; }
  to { background-position: 0% 0; }
}

/* 淡淡的漂移网格背景（移植自 affectui/grid-background） */
.gb-grid {
  position: fixed;
  inset: -48px;
  z-index: 0;
  pointer-events: none;
  -webkit-mask-image: radial-gradient(ellipse at center, #000 20%, transparent 72%);
  mask-image: radial-gradient(ellipse at center, #000 20%, transparent 72%);
  background-image:
    linear-gradient(to right, rgba(15,35,70,.055) 1px, transparent 1px),
    linear-gradient(to bottom, rgba(15,35,70,.055) 1px, transparent 1px);
  background-size: 48px 48px;
  animation: gb-drift 3s linear infinite;
}
@keyframes gb-drift {
  from { transform: translate3d(0, 0, 0); }
  to { transform: translate3d(-48px, 48px, 0); }
}
#app { position: relative; z-index: 1; }

/* 忙碌浮层：用微光条替代旋转圈 */
.busy { flex-direction: column; gap: 10px; padding: 14px 20px; }
.busy .busy-bar { width: 150px; }
.busy .spin { display: none; }

@media (prefers-reduced-motion: reduce) {
  .ui-shm, .ui-shm-text, .gb-grid { animation: none; }
  .ui-shm-text { -webkit-text-fill-color: currentColor; background-image: none; }
}
'''
io.open(P2, 'w', encoding='utf-8').write(c)
print('css ok')

# ------------------------------------------------ 3) app.js：HUD 数字滚动
P3 = 'js/app.js'
s = io.open(P3, encoding='utf-8').read()
old = """  function renderHud(model, disc) {
    $('stParts').textContent = model.parts.length;
    $('stTris').textContent = fmtNum(model.stats.triangles || 0);"""
new = """  function renderHud(model, disc) {
    // HUD 数字用里程表式滚动（移植自 affectui/number-ticker）
    if (window.MD.Motion) {
      window.MD.Motion.ticker($('stParts'), model.parts.length, 650);
      window.MD.Motion.ticker($('stTris'), model.stats.triangles || 0, 750);
    } else {
      $('stParts').textContent = model.parts.length;
      $('stTris').textContent = fmtNum(model.stats.triangles || 0);
    }"""
assert old in s
s = s.replace(old, new, 1)
io.open(P3, 'w', encoding='utf-8').write(s)
print('app ok')
