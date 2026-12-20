# -*- coding: utf-8 -*-
"""对生成的长图做客观校验：右侧溢出、异常空白带、边距是否一致。"""
import sys
from PIL import Image
import numpy as np

try:
    sys.stdout.reconfigure(encoding="utf-8")
except Exception:
    pass

path = r"E:\porject\poster\dsh-memory-poster.png"
img = Image.open(path).convert("RGB")
a = np.array(img)
H, W, _ = a.shape
print(f"尺寸: {W} x {H}")

# 背景色（左上角）
bg = a[0, 0].astype(int)
print(f"背景色: {tuple(bg)}")

# 非背景像素 = 内容
diff = np.abs(a.astype(int) - bg).sum(axis=2)
content = diff > 12

cols = content.any(axis=0)
rows = content.any(axis=1)
xs = np.where(cols)[0]
ys = np.where(rows)[0]

print(f"内容横向范围: {xs.min()} .. {xs.max()}   (画布 0..{W-1})")
print(f"内容纵向范围: {ys.min()} .. {ys.max()}   (画布 0..{H-1})")

right_overflow = xs.max() > W - 20
print(f"右侧安全边距: {W-1-xs.max()} px  -> {'[!] 太窄，可能贴边' if right_overflow else '[ok]'}")

# 底部裁剪是否贴边
bottom_margin = H - 1 - ys.max()
print(f"底部留白: {bottom_margin} px  -> {'[!] 内容可能被裁' if bottom_margin < 20 else '[ok]'}")

# 连续空白带
blank = ~rows
runs = []
start = None
for i, b in enumerate(blank):
    if b and start is None:
        start = i
    elif not b and start is not None:
        runs.append((start, i - 1, i - start))
        start = None
if start is not None:
    runs.append((start, len(blank) - 1, len(blank) - start))

big = [r for r in runs if r[2] >= 100]
print(f"\n连续空白带 >=100px 的共 {len(big)} 处：")
for s, e, n in big:
    print(f"  y={s}..{e}  ({n}px)")

# 每 500px 一行内容密度，便于判断是否有半屏空
print("\n分段内容密度（每 500px）:")
for y0 in range(0, H, 500):
    y1 = min(y0 + 500, H)
    seg = content[y0:y1]
    d = seg.mean() * 100
    bar = "#" * int(d / 2)
    print(f"  y={y0:5d}  {d:5.1f}%  {bar}")

# 检查是否有纯色横条（卡片边框断裂等）
print("\n结论: 右侧溢出=%s, 底部裁剪风险=%s, 大空白带=%d" % (right_overflow, bottom_margin < 20, len(big)))
