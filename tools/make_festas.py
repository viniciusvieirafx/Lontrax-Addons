"""Christmas Eve/Day party and New Year theme sprites (same pixel style as the otter).

    python tools/make_festas.py

Writes into src/ui:
  lontrinha-<anim>-ano.png   the otter's sheets with a party hat
  natal-treno.png            the otter in Santa's sleigh, pulled by a reindeer
  ano-digitos.png            0-9 as golden balloons (20x26 each)
  ano-champanhe.png, ano-tacas.png, ano-uvas.png, ano-chapeu.png, ano-relogio.png, ano-estrela.png
Original drawings, no game art.
"""
import math
import os
from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
UI = os.path.join(ROOT, "src", "ui")
O = (26, 18, 12, 255)
NONE = (0, 0, 0, 0)
RED, RED_HI, RED_LO = (200, 40, 58, 255), (236, 88, 96, 255), (138, 22, 38, 255)
WHITE, WHITE_LO = (246, 246, 246, 255), (196, 204, 220, 255)
GOLD, GOLD_HI, GOLD_LO = (226, 186, 80, 255), (250, 232, 160, 255), (154, 116, 36, 255)
PURP, PURP_HI, PURP_LO = (126, 76, 206, 255), (176, 134, 244, 255), (78, 42, 140, 255)
GREEN, GREEN_HI, GREEN_LO = (38, 104, 66, 255), (78, 158, 100, 255), (22, 66, 42, 255)
BROWN, BROWN_HI, BROWN_LO = (138, 90, 52, 255), (176, 124, 78, 255), (92, 58, 32, 255)


def outline(im):
    px = im.load()
    w, h = im.size
    add = []
    for y in range(h):
        for x in range(w):
            if not px[x, y][3] and any(
                0 <= x + dx < w and 0 <= y + dy < h and px[x + dx, y + dy][3] and px[x + dx, y + dy] != O
                for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))
            ):
                add.append((x, y))
    for p in add:
        px[p] = O
    return im


def save(im, name):
    im.save(os.path.join(UI, name))
    print("ok", name, im.size)


def new(w, h):
    im = Image.new("RGBA", (w, h), NONE)
    return im, ImageDraw.Draw(im)


# ---------- otter with a party hat: the helmet above the eyes becomes a striped cone ----------
FUR = {(138, 90, 52), (104, 66, 36)}
METAL = {(180, 190, 210), (232, 238, 248), (112, 122, 146), (226, 186, 80), (154, 116, 36)}


def chapeu_sheet(sheet, fw, ox):
    im = Image.open(os.path.join(UI, sheet)).convert("RGBA")
    px = im.load()
    for f in range(im.size[0] // fw):
        x0 = f * fw + ox
        cols = range(x0 + 5, x0 + 23)
        eye = next((y for y in range(28) if any(px[x, y][:3] in FUR for x in cols)), 9)
        for y in range(eye):
            for x in cols:
                c = px[x, y]
                if not c[3] or c[:3] not in METAL:
                    continue
                if y == eye - 1:
                    px[x, y] = GOLD if (x - x0) % 2 else GOLD_HI
                elif c[:3] in {(226, 186, 80), (154, 116, 36)}:
                    px[x, y] = GOLD_HI
                else:
                    px[x, y] = GOLD if (x - x0 + y) % 5 == 0 else (PURP_HI if c[:3] == (232, 238, 248) else PURP_LO if c[:3] == (112, 122, 146) else PURP)
    save(im, sheet.replace(".png", "-ano.png"))


for s in ("parada", "avisando", "trabalhando", "comemorando"):
    chapeu_sheet(f"lontrinha-{s}.png", 28, 0)
chapeu_sheet("lontrinha-luta.png", 36, 8)


# ---------- sleigh: reindeer in front (right), otter with the Santa hat driving ----------
def treno():
    im, d = new(84, 34)
    # reindeer, running to the right
    d.ellipse((56, 15, 72, 23), fill=BROWN)
    d.line((58, 22, 70, 22), fill=BROWN_LO)
    d.polygon([(68, 17), (72, 9), (75, 10), (73, 19)], fill=BROWN)
    d.ellipse((71, 6, 79, 12), fill=BROWN_HI)
    d.rectangle((79, 8, 80, 10), fill=RED_HI)
    d.point((75, 8), fill=O)
    for a in (71, 74):
        d.line((a, 6, a - 2, 1), fill=GOLD_LO)
        d.line((a - 1, 3, a + 2, 1), fill=GOLD_LO)
    d.line((70, 21, 76, 27), fill=BROWN_LO, width=2)
    d.line((67, 22, 71, 29), fill=BROWN, width=2)
    d.line((60, 21, 54, 27), fill=BROWN_LO, width=2)
    d.line((62, 22, 58, 29), fill=BROWN, width=2)
    d.rectangle((54, 14, 56, 16), fill=WHITE)
    d.line((70, 13, 73, 16), fill=RED, width=2)
    outline(im)
    # otter (first frame), only its upper half shows above the sleigh
    ot = Image.open(os.path.join(UI, "lontrinha-comemorando-natal.png")).convert("RGBA").crop((0, 0, 28, 21))
    im.alpha_composite(ot, (14, 0))
    # sack of gifts, then the sleigh body over both
    s, sd = new(84, 34)
    sd.ellipse((4, 7, 17, 22), fill=BROWN_HI)
    sd.rectangle((8, 5, 13, 8), fill=GOLD)
    sd.polygon([(2, 15), (8, 18), (36, 18), (42, 12), (46, 12), (44, 19), (38, 27), (8, 27), (3, 22)], fill=RED)
    sd.line((4, 18, 40, 18), fill=RED_HI)
    sd.line((8, 26, 38, 26), fill=RED_LO)
    sd.line((6, 21, 41, 21), fill=GOLD)
    sd.line((12, 27, 12, 30), fill=GOLD_LO)
    sd.line((34, 27, 34, 30), fill=GOLD_LO)
    sd.line((4, 31, 42, 31), fill=GOLD)
    sd.line((42, 31, 47, 27), fill=GOLD)
    im.alpha_composite(outline(s))
    ImageDraw.Draw(im).line((45, 15, 70, 15), fill=GOLD_LO)
    save(im, "natal-treno.png")


treno()


# ---------- golden balloon digits ----------
FONT = {
    "0": ("01110", "11011", "11011", "11011", "11011", "11011", "01110"),
    "1": ("00110", "01110", "00110", "00110", "00110", "00110", "01111"),
    "2": ("01110", "11011", "00011", "00110", "01100", "11000", "11111"),
    "3": ("11110", "00011", "00011", "01110", "00011", "00011", "11110"),
    "4": ("00011", "00111", "01111", "11011", "11111", "00011", "00011"),
    "5": ("11111", "11000", "11110", "00011", "00011", "11011", "01110"),
    "6": ("01110", "11000", "11000", "11110", "11011", "11011", "01110"),
    "7": ("11111", "00011", "00110", "00110", "01100", "01100", "01100"),
    "8": ("01110", "11011", "11011", "01110", "11011", "11011", "01110"),
    "9": ("01110", "11011", "11011", "01111", "00011", "00011", "01110"),
}


def digitos():
    sheet = Image.new("RGBA", (200, 26), NONE)
    for n, rows in FONT.items():
        im, d = new(20, 26)
        on = {(x, y) for y, r in enumerate(rows) for x, c in enumerate(r) if c == "1"}
        for x, y in on:
            d.rectangle((2 + x * 3, 2 + y * 3, 5 + x * 3, 5 + y * 3), fill=GOLD)
        px = im.load()
        solid = {(x, y) for x in range(20) for y in range(26) if px[x, y][3]}
        for x, y in solid:  # light from the top left, shade at the bottom right: reads as inflated foil
            if (x - 1, y) not in solid or (x, y - 1) not in solid:
                px[x, y] = GOLD_HI
            elif (x + 1, y) not in solid or (x, y + 1) not in solid:
                px[x, y] = GOLD_LO
        outline(im)
        sheet.paste(im, (int(n) * 20, 0))
    save(sheet, "ano-digitos.png")


digitos()


def champanhe():
    im, d = new(18, 34)
    d.rectangle((7, 2, 10, 5), fill=GOLD_HI)
    d.rectangle((7, 6, 10, 12), fill=GOLD)
    d.polygon([(7, 13), (10, 13), (14, 18), (14, 31), (3, 31), (3, 18)], fill=GREEN)
    d.line((5, 18, 5, 30), fill=GREEN_HI)
    d.line((13, 18, 13, 31), fill=GREEN_LO)
    d.rectangle((3, 21, 14, 27), fill=WHITE)
    d.line((3, 27, 14, 27), fill=GOLD)
    d.line((3, 21, 14, 21), fill=GOLD)
    d.rectangle((7, 23, 10, 25), fill=PURP)
    save(outline(im), "ano-champanhe.png")


def tacas():
    im, d = new(30, 26)
    for flip in (0, 1):
        g, gd = new(30, 26)
        gd.polygon([(5, 3), (11, 2), (12, 12), (9, 14), (7, 14), (5, 12)], fill=(220, 232, 250, 255))
        gd.polygon([(5, 7), (11, 6), (12, 12), (9, 14), (7, 14), (5, 12)], fill=GOLD)
        gd.point((7, 9), fill=GOLD_HI)
        gd.point((9, 8), fill=WHITE)
        gd.point((9, 11), fill=GOLD_HI)
        gd.line((8, 15, 8, 21), fill=WHITE_LO)
        gd.line((5, 22, 11, 22), fill=WHITE)
        outline(g)
        g = g.rotate(-10, center=(8, 22))
        if flip:
            g = g.transpose(Image.FLIP_LEFT_RIGHT)
        im.alpha_composite(g)
    save(im, "ano-tacas.png")


def uvas():  # twelve grapes: a Brazilian New Year's good luck charm
    im, d = new(22, 26)
    d.line((11, 2, 11, 6), fill=BROWN_LO, width=2)
    d.polygon([(11, 5), (17, 1), (20, 5), (15, 8)], fill=GREEN_HI)
    for y, xs in ((7, (3, 8, 13)), (11, (5, 10, 15)), (15, (6, 11)), (11, (1,)), (18, (9,))):
        for x in xs:
            d.ellipse((x, y, x + 4, y + 4), fill=PURP)
            d.arc((x, y, x + 4, y + 4), 0, 110, fill=PURP_LO)
            d.point((x + 1, y + 1), fill=PURP_HI)
    save(outline(im), "ano-uvas.png")


def chapeu():
    im, d = new(16, 18)
    d.polygon([(2, 15), (13, 15), (8, 3)], fill=PURP)
    d.polygon([(4, 11), (11, 11), (10, 8), (6, 8)], fill=GOLD)
    d.line((8, 4, 12, 14), fill=PURP_LO)
    d.line((2, 15, 13, 15), fill=GOLD_HI)
    d.ellipse((6, 1, 9, 4), fill=GOLD_HI)
    save(outline(im), "ano-chapeu.png")


def relogio():  # golden clock ring around the crest
    s = 34
    im, d = new(s, s)
    px = im.load()
    c = (s - 1) / 2
    for y in range(s):
        for x in range(s):
            r = math.hypot(x - c, y - c)
            if 12 <= r <= 15.6:
                px[x, y] = GOLD_HI if r > 14.8 and x + y < s else GOLD_LO if r < 12.8 else PURP_LO
                if r > 14.8 and x + y >= s:
                    px[x, y] = GOLD
    for i in range(12):
        a = i * math.pi / 6
        x, y = round(c + 13.8 * math.sin(a)), round(c - 13.8 * math.cos(a))
        px[x, y] = GOLD_HI
        if i % 3 == 0:
            for dx, dy in ((1, 0), (0, 1), (1, 1)):
                px[min(s - 1, x + dx), min(s - 1, y + dy)] = GOLD_HI
    save(outline(im), "ano-relogio.png")


def estrela():
    im, d = new(15, 15)
    pts = [(7 + (6 if i % 2 == 0 else 2.6) * math.sin(i * math.pi / 5), 7.4 - (6 if i % 2 == 0 else 2.6) * math.cos(i * math.pi / 5)) for i in range(10)]
    d.polygon(pts, fill=GOLD)
    d.point([(7, 4), (6, 5), (5, 6)], fill=GOLD_HI)
    save(outline(im), "ano-estrela.png")


champanhe()
tacas()
uvas()
chapeu()
relogio()
estrela()
