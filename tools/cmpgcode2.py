# -*- coding: utf-8 -*-
"""按 Z 分段比较两个 gcode：带文字 vs 不带文字，检验第 2 层是否被文字污染"""
import io

from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]

def sections(path):
    """按 Z 移动分段，返回 {z: [extrude 行]}"""
    segs = {}
    cur_z = 0.0
    order = []
    for line in io.open(path, encoding='utf-8', errors='ignore'):
        line = line.rstrip('\n')
        if line.startswith('G1 Z'):
            try:
                cur_z = round(float(line[4:]), 3)
            except ValueError:
                pass
            continue
        if line.startswith('G1') and ' X' in line and ' E' in line:
            segs.setdefault(cur_z, []).append(line)
    return segs

a = sections(str(ROOT / 'out' / 'sl_plain3' / 'plate_1.gcode'))
b = sections(str(ROOT / 'out' / 'sl_text3' / 'plate_1.gcode'))

print('分段 Z:', sorted(a.keys()), '/', sorted(b.keys()))
for z in sorted(set(list(a.keys()) + list(b.keys()))):
    sa = set(a.get(z, []))
    sb = set(b.get(z, []))
    same = (sa == sb)
    extra = len(sb - sa)
    missing = len(sa - sb)
    print('z=%-6s plain=%4d 行  text=%4d 行  %s (text多%d / 少%d)' %
          (z, len(sa), len(sb), '一致' if same else '不同', extra, missing))
