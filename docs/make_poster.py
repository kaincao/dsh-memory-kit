# -*- coding: utf-8 -*-
"""生成 DSH 长期记忆套件的竖版信息长图（1080 宽，适合微信 / 小红书传播）。"""
import os
from PIL import Image, ImageDraw, ImageFont

W = 1080
MARGIN = 68
CW = W - MARGIN * 2
H_MAX = 9600

# ── 配色 ────────────────────────────────────────────────────────────────────
BG      = (11, 14, 20)
SURF    = (20, 26, 36)
SURF2   = (27, 36, 49)
BORDER  = (36, 48, 64)
TEXT    = (232, 238, 246)
MUTED   = (139, 151, 168)
MINT    = (94, 234, 212)
BLUE    = (96, 165, 250)
AMBER   = (251, 191, 36)
RED     = (248, 113, 113)
GREEN   = (74, 222, 128)
PURPLE  = (167, 139, 250)

FDIR = r"C:\Windows\Fonts"
def F(name, size):
    return ImageFont.truetype(os.path.join(FDIR, name), size)

f_hero   = F("msyhbd.ttc", 78)
f_h2     = F("msyhbd.ttc", 44)
f_h3     = F("msyhbd.ttc", 32)
f_body   = F("msyh.ttc", 27)
f_small  = F("msyh.ttc", 23)
f_tiny   = F("msyh.ttc", 20)
f_num    = F("msyhbd.ttc", 56)
f_mono   = F("consola.ttf", 22)
f_monob  = F("consolab.ttf", 24)

img = Image.new("RGB", (W, H_MAX), BG)
d = ImageDraw.Draw(img)
y = 0

# ── 文本工具 ────────────────────────────────────────────────────────────────
def is_word_char(c):
    return c.isascii() and (c.isalnum() or c in "_-./:@#%+=()[]{}<>\"'")

def tokenize(s):
    out, buf = [], ""
    for c in s:
        if is_word_char(c):
            buf += c
        else:
            if buf:
                out.append(buf); buf = ""
            out.append(c)
    if buf:
        out.append(buf)
    return out

def wrap(s, font, maxw):
    lines, cur = [], ""
    for tok in tokenize(s):
        if tok == "\n":
            lines.append(cur); cur = ""
            continue
        trial = cur + tok
        if font.getlength(trial) <= maxw or cur == "":
            cur = trial
        else:
            lines.append(cur)
            cur = tok.lstrip() if tok.strip() == "" else tok
    if cur:
        lines.append(cur)
    return lines

def para(s, x, yy, fill, font, maxw, lh=1.62):
    step = int(font.size * lh)
    for line in wrap(s, font, maxw):
        d.text((x, yy), line, font=font, fill=fill)
        yy += step
    return yy

def card(x, yy, w, h, fill=SURF, outline=BORDER, r=18):
    d.rounded_rectangle([x, yy, x + w, yy + h], radius=r, fill=fill, outline=outline, width=2)

def section(no, title, sub):
    global y
    y += 74
    d.rounded_rectangle([MARGIN, y, MARGIN + 58, y + 58], radius=14, fill=SURF2, outline=BORDER, width=2)
    tw = f_num.getlength(no)
    d.text((MARGIN + 29 - tw / 2, y + 2), no, font=f_num, fill=MINT)
    d.text((MARGIN + 82, y - 4), title, font=f_h2, fill=TEXT)
    yy = y + 56
    if sub:
        yy = para(sub, MARGIN + 82, yy, MUTED, f_small, CW - 82)
    y = yy + 18

# ═══════════════════════════════════════════════════════════════════════════
# 封面
# ═══════════════════════════════════════════════════════════════════════════
y = 96
d.rounded_rectangle([MARGIN, y, MARGIN + 372, y + 44], radius=22, fill=(24, 40, 38), outline=(38, 78, 70), width=2)
d.text((MARGIN + 22, y + 6), "DeepSeek Harness · 长期记忆", font=f_tiny, fill=MINT)
y += 78

for line in ["把长期记忆", "从黑盒里拿出来"]:
    d.text((MARGIN, y), line, font=f_hero, fill=TEXT)
    y += 96

y += 10
y = para("Markdown 当真相源，Git 当审计，SQLite FTS5 当检索，", MARGIN, y, MUTED, f_body, CW)
y = para("再用三层闸门把密钥挡在记忆之外。", MARGIN, y, MUTED, f_body, CW)

y += 34
tags = ["可编辑", "可回滚", "可遗忘", "可脱敏", "MIT 开源"]
tx = MARGIN
for t in tags:
    tw = f_body.getlength(t)
    d.rounded_rectangle([tx, y, tx + tw + 40, y + 52], radius=26, fill=SURF2, outline=BORDER, width=2)
    d.text((tx + 20, y + 9), t, font=f_body, fill=TEXT)
    tx += tw + 56
y += 86

d.text((MARGIN, y), "github.com/kaincao/dsh-memory-kit", font=f_small, fill=BLUE)
y += 48

d.line([MARGIN, y, W - MARGIN, y], fill=BORDER, width=2)
y += 10

# ═══════════════════════════════════════════════════════════════════════════
# 01 问题
# ═══════════════════════════════════════════════════════════════════════════
section("01", "为什么不用向量库", "个人 Agent 的记忆，难点从来不是「语义不够好」")

items = [
    ("记错了改不动", "浮点数向量里定位不到那一条，只能整库重建", RED),
    ("写脏了回不去", "没有版本历史，查不到「它什么时候改了什么」", AMBER),
    ("精确 ID 召回差", "task_xxx、错误码、文件路径被语义相近项挤掉", BLUE),
    ("密钥删不干净", "随 embedding 送进云端，删除也难说彻底", PURPLE),
]
colw = (CW - 24) // 2
for i, (t, s, c) in enumerate(items):
    cx = MARGIN + (i % 2) * (colw + 24)
    cy = y + (i // 2) * 148
    card(cx, cy, colw, 132)
    d.rounded_rectangle([cx + 24, cy + 26, cx + 30, cy + 106], radius=3, fill=c)
    d.text((cx + 48, cy + 24), t, font=f_h3, fill=TEXT)
    para(s, cx + 48, cy + 72, MUTED, f_small, colw - 72, 1.5)
y += 148 * 2 + 10

# ═══════════════════════════════════════════════════════════════════════════
# 02 架构
# ═══════════════════════════════════════════════════════════════════════════
section("02", "鸟瞰：一条记忆的六段旅程", "从落笔到注入，每一步都可追溯")

steps = [
    ("写入", "AGENTS.md / notes/*.md", "纯文本，人随时能改", BLUE),
    ("拦截", "守卫插件", "含凭据直接拒绝落盘", RED),
    ("审计", "git commit", "每改一次留一条记录", GREEN),
    ("索引", "FTS5 trigram", "可重建的派生数据", MINT),
    ("注入", "每轮注入 + 按需检索", "短的核心，长的检索", PURPLE),
    ("遗忘", "forget 删小节", "删掉即遗忘，git 兜底", AMBER),
]
rowh = 104
for i, (t, s, note, c) in enumerate(steps):
    cy = y + i * (rowh + 16)
    card(MARGIN, cy, CW, rowh, SURF if i % 2 == 0 else SURF2)
    d.rounded_rectangle([MARGIN + 22, cy + 22, MARGIN + 60, cy + rowh - 22], radius=10, fill=(c[0]//5+18, c[1]//5+22, c[2]//5+28), outline=c, width=2)
    nw = f_body.getlength(str(i + 1))
    d.text((MARGIN + 41 - nw / 2, cy + 34), str(i + 1), font=f_body, fill=c)
    d.text((MARGIN + 84, cy + 20), t, font=f_h3, fill=TEXT)
    d.text((MARGIN + 84, cy + 62), s, font=f_small, fill=MUTED)
    nw2 = f_tiny.getlength(note)
    d.text((MARGIN + CW - 28 - nw2, cy + 64), note, font=f_tiny, fill=(c[0], c[1], c[2]))
y += rowh * 6 + 16 * 5 + 26

# ═══════════════════════════════════════════════════════════════════════════
# 03 三层脱敏
# ═══════════════════════════════════════════════════════════════════════════
section("03", "三层闸门：密钥进不来", "一条密钥有三条路径，所以有三道闸")

layers = [
    ("第 1 层 · 落盘前", "守卫插件", "write / edit 时拦截", "密钥根本进不了文件", RED),
    ("第 2 层 · 提交前", "pre-commit", "扫描暂存区 blob", "不会留在 git 历史里", AMBER),
    ("第 3 层 · 事后", "审计扫描", "全仓定期体检", "漏网的会被发现", BLUE),
]
for i, (stage, name, how, gain, c) in enumerate(layers):
    cy = y + i * 136
    card(MARGIN, cy, CW, 120)
    d.rounded_rectangle([MARGIN + 24, cy + 24, MARGIN + 34, cy + 96], radius=5, fill=c)
    d.text((MARGIN + 52, cy + 20), stage, font=f_tiny, fill=c)
    d.text((MARGIN + 52, cy + 46), name, font=f_h3, fill=TEXT)
    d.text((MARGIN + 52, cy + 86), how, font=f_small, fill=MUTED)
    gw = f_small.getlength(gain)
    d.text((MARGIN + CW - 28 - gw, cy + 50), gain, font=f_small, fill=GREEN)
y += 136 * 3 - 16 + 8

# 实测拦截
card(MARGIN, y, CW, 210, fill=(30, 18, 20), outline=(80, 36, 40))
d.text((MARGIN + 26, y + 18), "实测：写入被拒绝（真实输出）", font=f_tiny, fill=RED)
yy = y + 52
for line in [
    "拒绝写入：内容里含疑似凭据，且目标在长期记忆范围内",
    "  目标 E:\\porject\\memory\\notes\\guard-live-test.md",
    "  第 3 行 [assignment]  - 配置: …: hunt…r2",
    "  第 4 行 [openai-key]  - 密钥: sk-p…89",
]:
    d.text((MARGIN + 26, yy), line, font=f_mono, fill=(200, 180, 180))
    yy += 36
y += 210 + 26

# ═══════════════════════════════════════════════════════════════════════════
# 04 分层注入
# ═══════════════════════════════════════════════════════════════════════════
section("04", "分层：短的注入，长的检索", "别把所有记忆都塞进每一轮")

colw = (CW - 24) // 2
card(MARGIN, y, colw, 250)
d.text((MARGIN + 24, y + 22), "注入层", font=f_tiny, fill=MINT)
d.text((MARGIN + 24, y + 50), "AGENTS.md", font=f_h3, fill=TEXT)
d.text((MARGIN + 24, y + 96), "3.1 KB / 64 KB 预算", font=f_small, fill=TEXT)
para("每轮随上下文发出。只放铁律：偏好、环境、约定。", MARGIN + 24, y + 138, MUTED, f_small, colw - 48, 1.5)
para("超预算会被整文件丢弃。", MARGIN + 24, y + 196, AMBER, f_tiny, colw - 48, 1.4)

cx2 = MARGIN + colw + 24
card(cx2, y, colw, 250)
d.text((cx2 + 24, y + 22), "检索层", font=f_tiny, fill=BLUE)
d.text((cx2 + 24, y + 50), "notes/*.md", font=f_h3, fill=TEXT)
d.text((cx2 + 24, y + 96), "45 个小节 / 按需", font=f_small, fill=TEXT)
para("不注入，零上下文成本；用关键词查到 文件:行号。", cx2 + 24, y + 138, MUTED, f_small, colw - 48, 1.5)
para("跨工作区的细节放 ~/.dsh/notes/。", cx2 + 24, y + 196, MUTED, f_tiny, colw - 48, 1.4)
y += 250 + 30

# ═══════════════════════════════════════════════════════════════════════════
# 05 遗忘
# ═══════════════════════════════════════════════════════════════════════════
section("05", "遗忘：删就是删", "Markdown 是真相源，不需要软失效表")

card(MARGIN, y, CW, 268)
cmd_lines = [
    ("$ mem.ps1 forget 临时实验", TEXT),
    ("  将删除 1 个小节（未执行，加 --yes 才会真删）", MUTED),
    ("  notes/demo.md:7-10   临时实验条目", MUTED),
    ("", MUTED),
    ("$ mem.ps1 forget 临时实验 --yes", TEXT),
    ("  已删除 1 个小节 · 索引已重建 · 已提交", GREEN),
]
yy = y + 24
for line, c in cmd_lines:
    if line:
        d.text((MARGIN + 26, yy), line, font=f_mono, fill=c)
    yy += 38
y += 268 + 22

y = para("为什么不用软失效：Markdown 删掉就是遗忘，审计痕迹由 git commit 免费提供；",
         MARGIN, y, MUTED, f_small, CW, 1.5)
y = para("再维护一张「什么被忘了」的表，等于在真相源之外留第二份状态。",
         MARGIN, y + 6, MUTED, f_small, CW, 1.5)
y += 20

# ═══════════════════════════════════════════════════════════════════════════
# 06 数据
# ═══════════════════════════════════════════════════════════════════════════
section("06", "实测数据", "都是这台机器上跑出来的数字")

bars = [("维护前", 125.87, RED, 1.0), ("维护后", 62.56, GREEN, 62.56 / 125.87)]
bx = MARGIN + 130
# 给右侧数值标签留出空间，否则标签会顶破 68px 的右边距
bmax = CW - 300
for i, (label, val, c, ratio) in enumerate(bars):
    cy = y + i * 78
    d.text((MARGIN, cy + 6), label, font=f_small, fill=MUTED)
    d.rounded_rectangle([bx, cy, bx + bmax, cy + 44], radius=8, fill=SURF2)
    d.rounded_rectangle([bx, cy, bx + max(8, int(bmax * ratio)), cy + 44], radius=8, fill=(c[0]//3+10, c[1]//3+12, c[2]//3+14))
    d.rounded_rectangle([bx, cy, bx + max(8, int(bmax * ratio)), cy + 44], radius=8, outline=c, width=2)
    vs = f"{val:.2f} MB"
    d.text((bx + bmax + 14, cy + 6), vs, font=f_small, fill=c)
y += 168

d.text((MARGIN, y), "一次 FTS5 optimize + WAL checkpoint + VACUUM：", font=f_small, fill=MUTED)
d.text((MARGIN + 470, y - 8), "−63 MB", font=f_h2, fill=GREEN)
y += 62

# 分词对照
card(MARGIN, y, CW, 232)
d.text((MARGIN + 24, y + 18), "中文分词对照（同一份数据）", font=f_tiny, fill=BLUE)
hdr = [("查询", MARGIN + 40), ("trigram", MARGIN + 380), ("unicode61", MARGIN + 660)]
for t, xx in hdr:
    d.text((xx, y + 54), t, font=f_small, fill=MUTED)
rows = [("记忆", "0 条", "0 条"), ("长期记忆", "1 条", "0 条"), ("记忆文件", "1 条", "0 条")]
for i, (q, a, b) in enumerate(rows):
    ry = y + 96 + i * 40
    d.text((MARGIN + 40, ry), q, font=f_small, fill=TEXT)
    d.text((MARGIN + 380, ry), a, font=f_small, fill=GREEN)
    d.text((MARGIN + 660, ry), b, font=f_small, fill=RED)
y += 232 + 18
y = para("unicode61 把连续汉字当一个 token，中文查询全军覆没；trigram 可用但要求 ≥3 字。",
         MARGIN, y, MUTED, f_small, CW, 1.5)
y += 24

# ═══════════════════════════════════════════════════════════════════════════
# 07 不做
# ═══════════════════════════════════════════════════════════════════════════
section("07", "明确不做：4 槽位预算", "很多方案会切固定预算，这里刻意不做")

walls = [
    "agent loop 不归插件管，只能从三个点介入",
    "system prompt 是 prefix-stable，硬切等于每轮改开头",
    "KV cache 从第一个变化 token 起全部失效",
    "还会和 compaction 的水位线互相触发",
]
for i, w in enumerate(walls):
    cy = y + i * 62
    d.ellipse([MARGIN + 4, cy + 18, MARGIN + 16, cy + 30], fill=AMBER)
    d.text((MARGIN + 34, cy + 10), w, font=f_body, fill=TEXT)
y += 62 * 4 + 10
y = para("省下的 token 会以缓存失效的形式还回去。", MARGIN + 34, y, AMBER, f_small, CW - 34, 1.5)
y += 24

# ═══════════════════════════════════════════════════════════════════════════
# 08 限制
# ═══════════════════════════════════════════════════════════════════════════
section("08", "已知限制", "写清楚边界，比吹功能有用")

limits = [
    ("中文检索 ≥3 字", "2 字自动回退 LIKE 全表扫描"),
    ("守卫只覆盖 write/edit", "shell 重定向绕得过去，靠 pre-commit 兜底"),
    ("core.hooksPath 不随 clone", "每台新机器要装一次，审计会提醒"),
    ("VACUUM 需要空闲", "DSH 正忙时可能拿不到锁"),
]
for i, (t, s) in enumerate(limits):
    cy = y + i * 92
    card(MARGIN, cy, CW, 78, fill=SURF)
    d.text((MARGIN + 24, cy + 14), t, font=f_small, fill=TEXT)
    d.text((MARGIN + 24, cy + 44), s, font=f_tiny, fill=MUTED)
y += 92 * 4

# ═══════════════════════════════════════════════════════════════════════════
# 结尾
# ═══════════════════════════════════════════════════════════════════════════
y += 70
d.line([MARGIN, y, W - MARGIN, y], fill=BORDER, width=2)
y += 46
d.text((MARGIN, y), "dsh-memory-kit", font=f_h2, fill=MINT)
y += 66
y = para("给 DeepSeek Harness 的长期记忆套件 · 三层脱敏 · 可重建索引 · 可回滚审计",
         MARGIN, y, MUTED, f_small, CW, 1.5)
y += 26
d.text((MARGIN, y), "Markdown 是真相源，其他都是派生物。", font=f_body, fill=TEXT)
y += 72

d.text((MARGIN, y), "作者：飘的沙鸥", font=f_body, fill=TEXT)
y += 54
d.text((MARGIN, y), "MIT License · github.com/kaincao/dsh-memory-kit", font=f_small, fill=BLUE)
y += 58

# 裁剪
img = img.crop((0, 0, W, min(y + 60, H_MAX)))
out = r"E:\porject\poster\dsh-memory-poster.png"
os.makedirs(os.path.dirname(out), exist_ok=True)
img.save(out, "PNG")
print(f"OK {out} {img.size[0]}x{img.size[1]}")
