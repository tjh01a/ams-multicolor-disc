# -*- coding: utf-8 -*-
"""给检验件注入 4 色工程配置，然后逐层统计 gcode 使用的耗材"""
import io
import json
import zipfile
import copy

from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]

BASE = 'C:/Users/10104/AppData/Local/Temp'
SRC = str(ROOT / 'out' / 'layerfil.3mf')
TPL = BASE + '/t3b/Metadata/project_settings.config'
DST = BASE + '/colortest/layerfil4.3mf'

tmpl = json.load(open(TPL, encoding='utf-8'))
cfg = copy.deepcopy(tmpl)
for k in list(cfg.keys()):
    if k.startswith('filament_') and isinstance(cfg[k], list) and len(cfg[k]) == 1:
        cfg[k] = cfg[k] * 3
cfg['filament_colour'] = ['#ff0000', '#00ff00', '#0000ff']
cfg['filament_multi_colour'] = cfg['filament_colour']
cfg['nozzle_diameter'] = ['0.4'] * 3
cfg['filament_settings_id'] = [''] * 3

zin = zipfile.ZipFile(SRC)
with zipfile.ZipFile(DST, 'w', zipfile.ZIP_DEFLATED) as z:
    for it in zin.infolist():
        z.writestr(it, zin.read(it.filename))
    z.writestr('Metadata/project_settings.config', json.dumps(cfg, ensure_ascii=False))
print('built', DST)
