# -*- coding: utf-8 -*-
"""解析 3MF：按 object id 统计每个部件的 z 范围，并与 model_settings 的部件名对应"""
import io
import re
import sys
import zipfile

from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]

path = sys.argv[1] if len(sys.argv) > 1 else str(ROOT / 'out' / 'text3.3mf')
z = zipfile.ZipFile(path)
m = z.read('3D/3dmodel.model').decode('utf-8')

# 每个 <object id> 的所有顶点 z 范围
objs = {}
for om in re.finditer(r'<object id="(\d+)"[^>]*>(.*?)</object>', m, re.S):
    oid = om.group(1)
    body = om.group(2)
    zs = [float(v) for v in re.findall(r'<vertex [^>]*z="([-0-9.eE]+)"', body)]
    if zs:
        objs[oid] = (min(zs), max(zs), len(zs))

ms = z.read('Metadata/model_settings.config').decode('utf-8')
parts = re.findall(r'<part id="(\d+)"[^>]*>\s*<metadata key="name" value="([^"]+)"', ms)

print('%-10s %-22s %s' % ('objectid', '部件名', 'z 范围'))
for pid, name in parts:
    if pid in objs:
        lo, hi, n = objs[pid]
        print('%-10s %-22s %.3f - %.3f  (%d 顶点)' % (pid, name, lo, hi, n))
    else:
        print('%-10s %-22s (无网格)' % (pid, name))
