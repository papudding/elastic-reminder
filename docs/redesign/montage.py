"""把 docs/redesign 下的单屏 PNG 拼成一张总览图。"""
from PIL import Image, ImageDraw, ImageFont, ImageFilter

PHONE_W, GAP, MARGIN, DS_W = 570, 40, 70, 1860
FILES = ["01-today.png", "02-schedule.png", "03-pool.png", "04-routines.png", "05-stats.png"]
NAMES = ["今日", "日程", "任务库", "固定项", "统计"]

phones = []
for name in FILES:
    image = Image.open(f"docs/redesign/{name}").convert("RGBA")
    phones.append(image.resize((PHONE_W, round(image.height * PHONE_W / image.width)), Image.LANCZOS))

PH = phones[0].height
W = PHONE_W * 5 + GAP * 4 + MARGIN * 2
TOP = 196
DS_TOP = TOP + PH + 80
ds = Image.open("docs/redesign/design-system.png").convert("RGBA")
ds = ds.resize((DS_W, round(ds.height * DS_W / ds.width)), Image.LANCZOS)
H = DS_TOP + ds.height + MARGIN

bg = Image.new("RGBA", (W, H), (237, 228, 213, 255))
draw = ImageDraw.Draw(bg)
title = ImageFont.truetype("/System/Library/Fonts/Supplemental/Songti.ttc", 46, index=1)
sub = ImageFont.truetype("/System/Library/Fonts/Hiragino Sans GB.ttc", 22, index=0)
label_font = ImageFont.truetype("/System/Library/Fonts/Hiragino Sans GB.ttc", 24, index=2)

draw.text((MARGIN, 52), "弹性任务清单 · 重设计", font=title, fill=(31, 27, 21, 255))
draw.text((MARGIN + 4, 116), "纸感清单·精炼版 · 390 × 844 手机端五屏 + 设计系统", font=sub, fill=(110, 100, 86, 255))
draw.line([(MARGIN, 166), (W - MARGIN, 166)], fill=(213, 201, 179, 255), width=1)

shadow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
pen = ImageDraw.Draw(shadow)
for index in range(5):
    x = MARGIN + index * (PHONE_W + GAP)
    pen.rounded_rectangle([x + 2, TOP + 16, x + PHONE_W + 2, TOP + PH + 16], radius=40, fill=(60, 50, 34, 40))
bg.alpha_composite(shadow.filter(ImageFilter.GaussianBlur(18)))


def rounded(image, radius):
    mask = Image.new("L", image.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, image.width - 1, image.height - 1], radius=radius, fill=255)
    out = image.copy()
    out.putalpha(mask)
    return out


for index, image in enumerate(phones):
    x = MARGIN + index * (PHONE_W + GAP)
    bg.alpha_composite(rounded(image, 40), (x, TOP))
    pen = ImageDraw.Draw(bg)
    pen.rounded_rectangle([x, TOP, x + PHONE_W - 1, TOP + PH - 1], radius=40, outline=(213, 201, 179, 255), width=2)
    width = pen.textlength(NAMES[index], font=label_font)
    pen.text((x + (PHONE_W - width) / 2, TOP + PH + 22), NAMES[index], font=label_font, fill=(74, 67, 57, 255))

bg.alpha_composite(ds, ((W - DS_W) // 2, DS_TOP))
bg.convert("RGB").save("docs/redesign/contact-sheet.png", optimize=True)
print("contact-sheet.png", bg.size)
