# -*- coding: utf-8 -*-
import io

p = 'js/app.js'
s = io.open(p, encoding='utf-8').read()

# 1) 状态：每个图案源记住自己的等分数（纯扇形 4，其余 0=整圆不分）
s = s.replace("""    layers: { count: 5, active: 0, mode: 'add' },""",
"""    layers: { count: 5, active: 0, mode: 'add' },
    srcN: { none: 4, file: 0, texture: 0, bead: 0, text: 0 },""")

# 2) 切换图案源时，把该源的等分数套回输入框
s = s.replace("""  function setSrc(src) {
    state.src = src;""",
"""  function setSrc(src) {
    state.src = src;
    if (state.srcN && state.srcN[src] != null) {
      $('N').value = state.srcN[src];
      syncN();
    }""")

# 3) 改 N 时存进当前源；等分芯片点击也存
s = s.replace("""    $('segN').querySelectorAll('button').forEach((b) => {
      b.addEventListener('click', () => {
        $('N').value = b.getAttribute('data-n');
        syncN();
        schedule();
      });
    });""",
"""    $('segN').querySelectorAll('button').forEach((b) => {
      b.addEventListener('click', () => {
        $('N').value = b.getAttribute('data-n');
        if (state.srcN) state.srcN[state.src] = parseInt(b.getAttribute('data-n'), 10);
        syncN();
        schedule();
      });
    });""")

# N 输入框的绑定（找到现有的 N 监听并加保存）
old = """    $('N').addEventListener('input', () => {
      syncN();
      schedule();
    });"""
if old in s:
    s = s.replace(old, """    $('N').addEventListener('input', () => {
      if (state.srcN) state.srcN[state.src] = Math.round(num('N', 4));
      syncN();
      schedule();
    });""")
else:
    # 可能是其它写法，兜底：在 syncN 定义后加一个包装
    s = s.replace("""  function syncN() {
    const n = Math.round(num('N', 4));""",
"""  function syncN() {
    if (state.srcN && state.srcN[state.src] == null) state.srcN[state.src] = Math.round(num('N', 4));
    const n = Math.round(num('N', 4));""")

io.open(p, 'w', encoding='utf-8').write(s)
print('app ok')

# 4) 输入框允许 0，标签注明
P = '花样唱片.html'
h = io.open(P, encoding='utf-8').read()
h = h.replace('<input id="N" type="number" value="4" min="1" max="12" step="1">',
              '<input id="N" type="number" value="4" min="0" max="12" step="1">')
# 标签提示
h = h.replace('<span>等分数 N</span>', '<span>等分数 N · 0 = 整圆不分</span>')
io.open(P, 'w', encoding='utf-8').write(h)
print('html ok')
