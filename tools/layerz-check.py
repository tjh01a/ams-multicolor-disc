# -*- coding: utf-8 -*-
"""layerz-check.py — 逐层检查 gcode：挤出段数 / XY 包围盒 / 是否出现「方形边界」痕迹

用途：穿层定位对照实验。比较不同层间抬升量（EPSZ）切出来的 gcode 是否一致，
以及上层图案有没有在下层留下切割边界（= 穿层）。

用法：
  python tools/layerz-check.py out/zcase/sl_z_eps2/plate_1.gcode [更多 gcode ...]
"""
import io
import sys
from pathlib import Path

SQUARE = 23.0   # gen-zcases.js 里方形图案半宽（46mm 边长）
TOL = 0.35      # 判定「贴着方形边界」的容差


def parse(path):
    """返回 {z: {n, x0,x1,y0,y1, edge}}"""
    layers = {}
    z = 0.0
    x = y = None
    for line in io.open(path, encoding='utf-8', errors='ignore'):
        line = line.strip()
        if not line or line[0] in ';':
            continue
        parts = line.split(' ')
        if parts[0] not in ('G0', 'G1', 'G2', 'G3'):
            continue
        nx, ny, nz, has_e = None, None, None, False
        for p in parts[1:]:
            if not p:
                continue
            c, v = p[0], p[1:]
            try:
                if c == 'X':
                    nx = float(v)
                elif c == 'Y':
                    ny = float(v)
                elif c == 'Z':
                    nz = float(v)
                elif c == 'E':
                    has_e = True
            except ValueError:
                pass
        if nz is not None:
            z = round(nz, 3)
        if nx is not None:
            x = nx
        if ny is not None:
            y = ny
        if not has_e or x is None or y is None:
            continue
        # 该段终点落在哪一层（按当前 z）
        rec = layers.setdefault(z, {'n': 0, 'x0': 1e9, 'x1': -1e9, 'y0': 1e9, 'y1': -1e9, 'edge': 0})
        rec['n'] += 1
        rec['x0'] = min(rec['x0'], x); rec['x1'] = max(rec['x1'], x)
        rec['y0'] = min(rec['y0'], y); rec['y1'] = max(rec['y1'], y)
        if abs(abs(x) - SQUARE) < TOL or abs(abs(y) - SQUARE) < TOL:
            rec['edge'] += 1
    return layers


def main():
    files = sys.argv[1:]
    if not files:
        root = Path(__file__).resolve().parents[1]
        files = sorted(str(p) for p in (root / 'out' / 'zcase').glob('sl_*/plate_1.gcode'))
    if not files:
        print('没有找到 gcode')
        return

    data = {}
    for f in files:
        name = Path(f).parent.name
        data[name] = parse(f)
        lay = data[name]
        print('=== %s ===' % name)
        for z in sorted(lay):
            r = lay[z]
            print('  z=%-6.3f 段数 %5d  X %7.2f..%7.2f  Y %7.2f..%7.2f  方形边界段 %d'
                  % (z, r['n'], r['x0'], r['x1'], r['y0'], r['y1'], r['edge']))

    names = list(data)
    if len(names) > 1:
        print('\n=== 逐层一致性 ===')
        base = names[0]
        zs = set()
        for n in names:
            zs |= set(data[n])
        for z in sorted(zs):
            sig = []
            for n in names:
                r = data[n].get(z)
                sig.append('-' if not r else '%d/%d' % (r['n'], r['edge']))
            same = len(set(sig)) == 1
            print('  z=%-6.3f %s  %s' % (z, '  一致' if same else '  不同', '  '.join(
                '%s=%s' % (n, s) for n, s in zip(names, sig))))


if __name__ == '__main__':
    main()
