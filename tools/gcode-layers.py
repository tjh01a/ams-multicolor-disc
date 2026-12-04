# -*- coding: utf-8 -*-
"""逐层统计每个切片层使用的耗材（T 命令）与挤出量"""
import io
import re

from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]

path = str(ROOT / 'out' / 'sl_fil' / 'plate_1.gcode')
cur_t = 1
cur_z = None
layers = []   # (print_z, {filament: E})
cur_e = {}
total = {}

for line in io.open(path, encoding='utf-8', errors='ignore'):
    if line.startswith(';LAYER_CHANGE'):
        if cur_z is not None:
            layers.append((cur_z, dict(cur_e)))
        cur_e = {}
    m = re.match(r'^G1 Z([-0-9.]+)', line)
    if m:
        cur_z = float(m.group(1))
    m = re.match(r'^T(\d+)', line)
    if m:
        cur_t = int(m.group(1)) + 1
    m = re.match(r'^G1 .* E([-0-9.]+)', line)
    if m and line.startswith('G1') and 'X' in line:
        try:
            e = float(m.group(1))
        except ValueError:
            continue
        cur_e[cur_t] = cur_e.get(cur_t, 0.0) + e
        total[cur_t] = total.get(cur_t, 0.0) + e
if cur_z is not None:
    layers.append((cur_z, dict(cur_e)))

print('切片层数:', len(layers))
for z, es in layers:
    print('z=%-6s 耗材: %s' % (z, {k: round(v, 3) for k, v in sorted(es.items())}))
print('总计:', {k: round(v, 2) for k, v in sorted(total.items())})
