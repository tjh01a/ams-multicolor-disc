# -*- coding: utf-8 -*-
import io

# ================================================= 1) 记录已知问题（README）
P = 'README.md'
s = io.open(P, encoding='utf-8').read()
old = "## 8. 致谢"
new = """## 已知问题（暂缓）

- **【已暂时隐藏】厚度「叠加」模式**：多层的 3mf 导入拓竹切片后出现**穿层破洞**——
  预览里大片区域缺失、只剩零散碎片（2026-11-04，Disc_D60_N1 + 手绘/SVG 各层均可复现）。
  已核实导出文件本身几何正确：每个部件的 z 范围互不重叠
  （L1 `0–0.2`、L2 `0.202–0.4`、L3 `0.402–0.6`，逐部件核对过顶点），
  怀疑与拓竹对「同一对象内多部件共面堆叠 + 相邻共墙」的处理有关，尚未定位。
  处理：界面已隐藏「厚度模式」切换，固定使用**累加**（单层平面拼色，切片正常）；
  代码路径保留，后续修复后恢复入口。

## 8. 致谢"""
assert old in s
s = s.replace(old, new, 1)
io.open(P, 'w', encoding='utf-8').write(s)
print('readme ok')

# ================================================= 2) 隐藏叠加模块 UI
P2 = '花样唱片.html'
h = io.open(P2, encoding='utf-8').read()

# 2a) 去掉「厚度模式」整块
start = h.find('        <div class="fld block">\n          <span>厚度模式</span>')
if start < 0:
    # 兼容不同缩进
    start = h.find('<span>厚度模式</span>')
    start = h.rfind('        <div class="fld block">', 0, start)
end = h.find('</div>\n', h.find('</div>', h.find('id="segStack"')))  # segStack 的外层结束
# 稳妥做法：按已知结构裁剪
blk_start = h.find('        <div class="fld block">\n          <span>厚度模式</span>')
assert blk_start >= 0, '厚度模式块未找到'
blk_end = h.find('        </div>\n', h.find('id="segStack"'))
blk_end = h.index('\n', blk_end + len('        </div>')) + 1
h = h[:blk_start] + h[blk_end:]

# 2b) 去掉层标签容器
h = h.replace('\n        <div class="paint-layers hide" id="paintLayers"></div>', '')

io.open(P2, 'w', encoding='utf-8').write(h)
print('html ok')

# ================================================= 3) app.js：固定累加模式
P3 = 'js/app.js'
s = io.open(P3, encoding='utf-8').read()

s = s.replace("layers: { count: 5, active: 0, mode: 'over' },", "layers: { count: 5, active: 0, mode: 'add' },")
s = s.replace("layers: { count: 5, active: 0, mode: 'over' }, // add=累加 over=叠加",
              "layers: { count: 5, active: 0, mode: 'add' }, // 累加；叠加模式暂缓（见 README 已知问题）")

# 厚度模式绑定与函数整体注释掉（保留代码便于恢复）
old = """    // 厚度模式
    $('segStack').querySelectorAll('button').forEach((b) => {
      b.addEventListener('click', () => setStackMode(b.getAttribute('data-stack')));
    });

"""
assert old in s
s = s.replace(old, """    // 厚度模式（叠加暂缓，UI 已隐藏）：恢复时取消下面注释
    // $('segStack').querySelectorAll('button').forEach((b) => {
    //   b.addEventListener('click', () => setStackMode(b.getAttribute('data-stack')));
    // });

""")

io.open(P3, 'w', encoding='utf-8').write(s)
print('app ok')
