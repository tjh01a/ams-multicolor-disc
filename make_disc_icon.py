# -*- coding: utf-8 -*-
"""
make_disc_icon.py — 为「花样唱片 / AMS 多色圆片」生成多尺寸 ICO
（纯 Python 标准库：手写 PNG 编码 + ICO 封装，不依赖 Pillow）

图案：黑胶圆盘 + 四色等分扇区（对应 AMS 逐块上色）+ 同心沟槽 + 中心标签上的切割纹样 + 中心孔。
四色扇区是最能代表这个工具的特征，缩到 16px 也能一眼认出。

用法：
  python make_disc_icon.py <输出.ico> [--preview <预览.png>]
"""
import math
import os
import struct
import sys
import zlib

# 四个扇区色（与界面紫粉主题协调，但彼此区分度足够）
SECTORS = [
    (217, 106, 168),   # 粉
    (224, 163, 60),    # 金
    (63, 168, 160),    # 青
    (91, 107, 208),    # 靛
]
LABEL = (246, 240, 233)      # 中心标签（米白）
INK = (34, 24, 32)           # 标签上的纹样与中心孔
DIM = 0.42                   # 扇区暗角强度


def clamp(v, a=0.0, b=1.0):
    return max(a, min(b, v))


def smooth(e0, e1, x):
    t = clamp((x - e0) / (e1 - e0))
    return t * t * (3 - 2 * t)


def mix(c1, c2, t):
    return tuple(c1[i] + (c2[i] - c1[i]) * t for i in range(3))


def cov_ring(r, R, w, px):
    """半径 R、半宽 w 的圆环覆盖率（抗锯齿）"""
    return 1 - smooth(w, w + px * 1.6, abs(r - R))


def star_radius(a, n, r_out, r_in, rot=-90.0):
    """n 角星的极坐标半径（直线边用插值近似）"""
    step = 2 * math.pi / n
    t = ((a - math.radians(rot)) % step) / step
    # 三角波：0 → 外, 0.5 → 内, 1 → 外
    k = 1 - abs(2 * t - 1)
    return r_in + (r_out - r_in) * k


def render(size):
    px = 1.0 / size
    # 小尺寸（16/24/32）做简化：中心纹样会糊成噪点，只保留标签圆与中心孔
    small = size <= 32
    rows = []
    for j in range(size):
        row = bytearray()
        for i in range(size):
            x = (i + 0.5) / size * 2 - 1
            y = (j + 0.5) / size * 2 - 1
            r = math.hypot(x, y)
            alpha = 1 - smooth(0.955, 1.0, r)
            if alpha <= 0:
                row += bytes((0, 0, 0, 0))
                continue

            a = math.atan2(y, x)
            ad = math.degrees(a)

            # ---- 四色扇区 ----
            seg = ((ad + 45.0) % 360.0) / 90.0        # 0..4
            idx = int(seg) % 4
            col = SECTORS[idx]
            # 径向暗角 + 每格内轻微明暗，像真实压制的唱片
            col = mix(col, tuple(int(v * (1 - DIM)) for v in col), clamp(r) * 0.55)
            # 扇区分割线（细缝）
            edge = min(seg - int(seg), 1 - (seg - int(seg)))
            gapw = 0.030 if size <= 32 else 0.018
            if edge < gapw:
                col = mix(col, (250, 246, 240), 0.55)

            # ---- 同心沟槽 ----
            grooves = 0.0
            for R in ((0.84, 0.70) if small else (0.86, 0.78, 0.70, 0.62)):
                grooves = max(grooves, cov_ring(r, R, 0.004, px))
            if grooves > 0:
                col = mix(col, (255, 255, 255), grooves * (0.34 if small else 0.30))

            # ---- 外圈 ----
            if cov_ring(r, 0.945, 0.010, px) > 0.5:
                col = mix(col, (252, 250, 247), 0.85)

            # ---- 中心标签 ----
            if small:
                # 小尺寸：干净的标签圆 + 中心孔，不放纹样
                if r < 0.365:
                    col = LABEL
                    if cov_ring(r, 0.350, 0.014, px) > 0.5:
                        col = mix(col, INK, 0.45)
                if r < 0.072:
                    col = INK
            elif r < 0.40:
                # 标签底
                col = LABEL
                # 标签外圈细线
                if cov_ring(r, 0.385, 0.010, px) > 0.5:
                    col = mix(col, INK, 0.55)
                # 五角星纹样（切割图案的象征）
                rs = star_radius(a, 5, 0.285, 0.115)
                if abs(r - rs) < 0.016:
                    col = mix(col, INK, 0.88)
                # 标签内环
                if cov_ring(r, 0.335, 0.008, px) > 0.5:
                    col = mix(col, INK, 0.35)
                # 中心孔
                if r < 0.058:
                    col = INK

            row += bytes((int(clamp(col[0], 0, 255)),
                          int(clamp(col[1], 0, 255)),
                          int(clamp(col[2], 0, 255)),
                          int(alpha * 255)))
        rows.append(bytes(row))
    return rows


def png_bytes(size, rows):
    raw = b"".join(b"\x00" + r for r in rows)

    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + \
               struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    return (b"\x89PNG\r\n\x1a\n" +
            chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)) +
            chunk(b"IDAT", zlib.compress(raw, 9)) +
            chunk(b"IEND", b""))


SIZES = [16, 24, 32, 48, 64, 128, 256]


def make_ico(path):
    imgs = [(s, png_bytes(s, render(s))) for s in SIZES]
    head = struct.pack("<HHH", 0, 1, len(imgs))
    off = 6 + 16 * len(imgs)
    entries, data = b"", b""
    for s, blob in imgs:
        w = 0 if s >= 256 else s
        entries += struct.pack("<BBBBHHII", w, w, 0, 0, 1, 32, len(blob), off)
        off += len(blob)
        data += blob
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    with open(path, "wb") as fp:
        fp.write(head + entries + data)
    return os.path.getsize(path)


if __name__ == "__main__":
    args = sys.argv[1:]
    preview = None
    if "--preview" in args:
        k = args.index("--preview")
        preview = args[k + 1]
        del args[k:k + 2]
    if not args:
        args = [os.path.join(os.path.dirname(os.path.abspath(__file__)), "disc.ico")]
    for path in args:
        print("ICO", path, make_ico(path), "bytes")
    if preview:
        with open(preview, "wb") as fp:
            fp.write(png_bytes(256, render(256)))
        print("PREVIEW", preview, os.path.getsize(preview), "bytes")
