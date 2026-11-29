#!/usr/bin/env python3
"""Generate polished energy-themed launcher, adaptive and splash artwork."""
import math
import os

from PIL import Image, ImageChops, ImageDraw, ImageFilter

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RES = os.path.join(BASE, "res")
SUPER = 4

BOLT = [
    (0.52, 0.00),
    (0.06, 0.56),
    (0.40, 0.56),
    (0.18, 1.00),
    (0.96, 0.34),
    (0.56, 0.34),
    (0.82, 0.00),
]


def rgb(c):
    c = c.lstrip("#")
    return tuple(int(c[i:i + 2], 16) for i in (0, 2, 4))


def mix(c1, c2, t):
    return tuple(int(round(c1[i] + (c2[i] - c1[i]) * t)) for i in range(3))


def gradient(size, top, bottom, diagonal=False):
    img = Image.new("RGB", (size, size))
    px = img.load()
    top, bottom = rgb(top), rgb(bottom)
    for y in range(size):
        for x in range(size):
            t = (x + y) / float(2 * (size - 1)) if diagonal else y / float(size - 1)
            px[x, y] = mix(top, bottom, t)
    return img


def bolt_points(size, cx, cy, w, h):
    return [(cx + (nx - 0.5) * w, cy + (ny - 0.5) * h) for nx, ny in BOLT]


def bolt_mask(size, cx, cy, w, h):
    mask = Image.new("L", (size, size), 0)
    ImageDraw.Draw(mask).polygon(bolt_points(size, cx, cy, w, h), fill=255)
    return mask


def bolt_layer(size, cx, cy, w, h, top="#FFF7B8", bottom="#FFB300"):
    grad = gradient(size, top, bottom).convert("RGBA")
    grad.putalpha(bolt_mask(size, cx, cy, w, h))
    return grad


def add_glow(img, cx, cy, radius, color, alpha, blur):
    glow = Image.new("RGBA", img.size, (0, 0, 0, 0))
    r, g, b = rgb(color)
    ImageDraw.Draw(glow).ellipse(
        (cx - radius, cy - radius, cx + radius, cy + radius), fill=(r, g, b, alpha))
    glow = glow.filter(ImageFilter.GaussianBlur(img.width * blur))
    return Image.alpha_composite(img, glow)


def add_shadow(img, cx, cy, w, h, blur, dy):
    hi = img.width
    shadow = Image.new("RGBA", img.size, (0, 0, 0, 0))
    shadow.paste((0, 0, 0, 185), (0, 0, hi, hi), bolt_mask(hi, cx, cy, w, h))
    shadow = shadow.filter(ImageFilter.GaussianBlur(hi * blur))
    shadow = ImageChops.offset(shadow, 0, int(hi * dy))
    return Image.alpha_composite(img, shadow)


def legacy_icon(size):
    hi = size * SUPER
    img = gradient(hi, "#0C3A44", "#04131C", diagonal=True).convert("RGBA")
    cx, cy = hi * 0.50, hi * 0.46
    w, h = hi * 0.44, hi * 0.60

    img = add_glow(img, cx, cy, hi * 0.30, "#2DE2E6", 60, 0.055)
    img = add_shadow(img, cx, cy, w, h, 0.018, 0.016)
    img = Image.alpha_composite(img, bolt_layer(hi, cx, cy, w, h))

    d = ImageDraw.Draw(img)
    d.rounded_rectangle((hi * 0.012, hi * 0.012, hi * 0.988, hi * 0.988),
                        radius=hi * 0.16, outline=(45, 226, 230, 70),
                        width=max(1, int(hi * 0.008)))
    return img.resize((size, size), Image.LANCZOS).convert("RGB")


def splash_logo(size=512):
    hi = size * SUPER
    img = Image.new("RGBA", (hi, hi), (0, 0, 0, 0))
    cx, cy = hi * 0.50, hi * 0.48
    w, h = hi * 0.38, hi * 0.54

    img = add_glow(img, cx, cy, hi * 0.36, "#2DE2E6", 46, 0.05)

    ring = Image.new("RGBA", (hi, hi), (0, 0, 0, 0))
    rd = ImageDraw.Draw(ring)
    rd.ellipse((cx - hi * 0.40, cy - hi * 0.40, cx + hi * 0.40, cy + hi * 0.40),
               outline=(45, 226, 230, 70), width=max(1, int(hi * 0.007)))
    img = Image.alpha_composite(img, ring)

    img = add_shadow(img, cx, cy, w, h, 0.02, 0.02)
    img = Image.alpha_composite(img, bolt_layer(hi, cx, cy, w, h))
    return img.resize((size, size), Image.LANCZOS)


def adaptive_foreground(size=432):
    hi = size * SUPER
    img = Image.new("RGBA", (hi, hi), (0, 0, 0, 0))
    cx, cy = hi * 0.50, hi * 0.50
    w, h = hi * 0.32, hi * 0.46
    img = add_glow(img, cx, cy, hi * 0.30, "#2DE2E6", 45, 0.05)
    img = Image.alpha_composite(img, bolt_layer(hi, cx, cy, w, h))
    return img.resize((size, size), Image.LANCZOS)


for folder, px in [
    ("mipmap-mdpi", 48),
    ("mipmap-hdpi", 72),
    ("mipmap-xhdpi", 96),
    ("mipmap-xxhdpi", 144),
    ("mipmap-xxxhdpi", 192),
]:
    path = os.path.join(RES, folder, "ic_launcher.png")
    legacy_icon(px).save(path, optimize=True)
    print("wrote", path)

splash_logo().save(os.path.join(RES, "drawable", "splash_logo.png"), optimize=True)
adaptive_foreground().save(os.path.join(RES, "drawable", "ic_launcher_foreground.png"),
                           optimize=True)
print("wrote splash_logo.png and ic_launcher_foreground.png")
