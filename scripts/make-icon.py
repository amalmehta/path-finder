"""Draws the app icon: electron/icon.png, electron/icon.icns, electron/icon.icon (the macOS 26 layered format), and the web page's public/favicon.png and public/apple-touch-icon.png.
Run with: npm run icon

A chart on paper: a warm off-white tile with faint ink contour lines round a
summit, and one ochre dotted route from a ring (where you are) to a solid point
(where you're going). It replaced a bright orange hill with a cartoon flag,
which read as a children's app beside the calm, ink-and-paper screens. It was
near-black until 2026-11-27, which sat too dark in the Dock among the black
tiles beside it; the paper matches the app's light screens and stands apart.
Tiny sizes drop the contours and draw the route as one solid arc, since dots
blur to grey at 16px and a bent line reads as a stick figure.
The .icon is a folder of two layers - the paper and the chart on it - with a
short JSON description, which Xcode's actool compiles into the app when it is
packaged, so macOS 26 can light and shape it like its own icons rather than
putting the flat picture on a grey tile.
Needs Pillow; iconutil ships with macOS."""
import json
import math
import os
import shutil
import subprocess
import tempfile

from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
S = 4  # draw at 4x, then downscale for clean edges
N = 1024 * S

# The app's ink for the tile, its accent warmed a little for the route, and
# contours darker than the tile, enough to read as lines in the Dock without
# competing with the route (lightened too far on 2026-11-27, darkened a step on the 28th).
# The route is a deeper ochre than the screens' accent, so it holds on paper.
TILE_TOP = (246, 241, 231)
TILE_BOTTOM = (229, 222, 208)
CONTOUR = (178, 167, 148)
ROUTE = (184, 122, 46)


def sc(v):
    return int(round(v * S))


def squircle(size, x0, y0, x1, y1, n=4.0, k=0.3):
    """Straight sides with continuous corners, the shape macOS and iOS draw
    their icons with. Each corner is a quarter superellipse reaching `k` of
    the side in from the edge. The earlier version made the whole tile one
    superellipse, which bowed every side outward so the icon looked puffed
    up beside its neighbours in the Dock."""
    mask = Image.new("L", (size, size), 0)
    r = k * (x1 - x0)
    pts = []
    for cx, cy, a0 in ((x1 - r, y1 - r, 0), (x0 + r, y1 - r, 90), (x0 + r, y0 + r, 180), (x1 - r, y0 + r, 270)):
        for i in range(301):
            t = math.radians(a0 + 90 * i / 300)
            c, s = math.cos(t), math.sin(t)
            pts.append((cx + r * math.copysign(abs(c) ** (2 / n), c), cy + r * math.copysign(abs(s) ** (2 / n), s)))
    ImageDraw.Draw(mask).polygon(pts, fill=255)
    return mask


def tile():
    """The ochre, lit from the top left. Drawn small and scaled up - a
    gradient has no edges to lose."""
    small = Image.new("RGB", (256, 256))
    px = small.load()
    for y in range(256):
        for x in range(256):
            t = y / 255 * 0.75 + x / 255 * 0.25
            px[x, y] = tuple(round(a + (b - a) * t) for a, b in zip(TILE_TOP, TILE_BOTTOM))
    return small.resize((N, N), Image.BICUBIC).convert("RGBA")


def contour(cx, cy, R, wobble):
    """One contour line round the summit. They share one wobble, so they nest
    without touching, and sit flatter than circles, the way a map's do."""
    pts = []
    for i in range(721):
        a = 2 * math.pi * i / 720
        r = R + wobble * (0.5 * math.sin(2 * a + 0.7) + 0.3 * math.sin(3 * a + 2.1))
        pts.append((sc(cx + r * math.cos(a)), sc(cy + r * 0.8 * math.sin(a))))
    return pts


def along(points, step):
    """Points every `step` px along a polyline, ends included, for the dots."""
    out = [points[0]]
    carry = 0.0
    for (x0, y0), (x1, y1) in zip(points, points[1:]):
        seg = math.hypot(x1 - x0, y1 - y0)
        t = step - carry
        while t <= seg:
            out.append((x0 + (x1 - x0) * t / seg, y0 + (y1 - y0) * t / seg))
            t += step
        carry = (carry + seg) % step
    return out


def dot(d, x, y, r, fill):
    d.ellipse([sc(x - r), sc(y - r), sc(x + r), sc(y + r)], fill=fill)


def smooth(points, per=60):
    """A Catmull-Rom curve through `points`: the line passes through every
    one of them and bends instead of kinking, the way a trail does."""
    pts = [points[0]] + list(points) + [points[-1]]
    out = []
    for i in range(1, len(pts) - 2):
        p0, p1, p2, p3 = pts[i - 1], pts[i], pts[i + 1], pts[i + 2]
        for j in range(per):
            t = j / per
            out.append(tuple(
                0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - e) * t * t + (-a + 3 * b - 3 * c + e) * t ** 3)
                for a, b, c, e in zip(p0, p1, p2, p3)))
    out.append(points[-1])
    return out


# The route: a trail that switches back up the slope from the bottom left to
# the summit the contours ring. It used to be four straight legs, which at
# small sizes read as a stick figure or a stock chart rather than a path.
SUMMIT = (600, 420)
START = (262, 768)
ROUTE_PTS = smooth([START, (415, 728), (370, 600), (520, 560), SUMMIT])
# The small version is one clean arc: no switchbacks to blur together.
ARC_PTS = smooth([START, (330, 520), SUMMIT])


def draw(small, paper=True):
    art = tile() if paper else Image.new("RGBA", (N, N), (0, 0, 0, 0))
    d = ImageDraw.Draw(art)
    gold = ROUTE + (255,)
    if small:
        d.line([(sc(x), sc(y)) for x, y in ARC_PTS], fill=gold, width=sc(76), joint="curve")
        x, y = START
        d.ellipse([sc(x - 84), sc(y - 84), sc(x + 84), sc(y + 84)], outline=gold, width=sc(58))
        dot(d, *SUMMIT, 124, gold)
        return art
    # Contours sit flatter than circles and all stay on the tile, so none is
    # cut off by a corner.
    for R, wobble in ((130, 14), (225, 26), (320, 38), (415, 50)):
        d.line(contour(*SUMMIT, R, wobble), fill=CONTOUR + (255,), width=sc(7), joint="curve")
    for x, y in along(ROUTE_PTS, 54)[1:-1]:
        if math.hypot(x - SUMMIT[0], y - SUMMIT[1]) > 80:
            dot(d, x, y, 13, gold)
    # A ring where it starts, a solid point where it ends: here, and there.
    x, y = START
    d.ellipse([sc(x - 36), sc(y - 36), sc(x + 36), sc(y + 36)], outline=gold, width=sc(14))
    dot(d, *SUMMIT, 54, gold)
    return art


# The macOS grid: an 824px squircle centred on the 1024px canvas.
box = [sc(100), sc(100), sc(924), sc(924)]
mask = squircle(N, *box)


def on_grid(art):
    """The art clipped to the squircle, on the soft shadow macOS icons sit on.
    A light rim along the top edge used to be drawn too; on a near-black
    tile it read as a grey outline, so it is gone."""
    small = mask.resize((1024, 1024), Image.LANCZOS)
    shadow = Image.new("L", (1024, 1024), 0)
    shadow.paste(small.point(lambda v: v * 0.35), (0, 12))
    shadow = shadow.filter(ImageFilter.GaussianBlur(14)).resize((N, N), Image.BICUBIC)

    icon = Image.new("RGBA", (N, N), (0, 0, 0, 0))
    icon.paste(Image.new("RGBA", (N, N), (0, 0, 0, 255)), (0, 0), shadow)
    icon.paste(art, (0, 0), mask)
    return icon.resize((1024, 1024), Image.LANCZOS)


big_art = draw(small=False)
small_art = draw(small=True)
full = on_grid(big_art)
tiny = on_grid(small_art)


def at(size):
    return (tiny if size <= 32 else full).resize((size, size), Image.LANCZOS)


png_path = os.path.join(ROOT, "electron", "icon.png")
full.save(png_path)

iconset = tempfile.mkdtemp(suffix=".iconset")
try:
    for size in (16, 32, 128, 256, 512):
        at(size).save(os.path.join(iconset, f"icon_{size}x{size}.png"))
        at(size * 2).save(os.path.join(iconset, f"icon_{size}x{size}@2x.png"))
    icns_path = os.path.join(ROOT, "electron", "icon.icns")
    subprocess.run(["iconutil", "-c", "icns", "-o", icns_path, iconset], check=True)
finally:
    shutil.rmtree(iconset)

# The home-screen icon is full-bleed and opaque - the system rounds the
# corners itself.
crop = tuple(box)
bleed = big_art.crop(crop).convert("RGB")

touch_path = os.path.join(ROOT, "public", "apple-touch-icon.png")
bleed.resize((180, 180), Image.LANCZOS).save(touch_path)

# A browser tab shows the favicon at 16 or 32 points, so it is the simple
# drawing at 64px for sharp 2x screens, with no shadow margin to waste.
fav_path = os.path.join(ROOT, "public", "favicon.png")
side = box[2] - box[0]
fav = Image.new("RGBA", (side, side), (0, 0, 0, 0))
fav.paste(small_art.crop(crop), (0, 0), squircle(side, 0, 0, side - 1, side - 1))
fav.resize((64, 64), Image.LANCZOS).save(fav_path)

# The layered icon for macOS 26: the paper and the chart as two full-bleed
# layers on the 1024 canvas (the system draws the shape, the edge and the
# shadow), described by icon.json. Written fresh each time.
icon_dir = os.path.join(ROOT, "electron", "icon.icon")
shutil.rmtree(icon_dir, ignore_errors=True)
os.makedirs(os.path.join(icon_dir, "Assets"))
tile().crop(crop).resize((1024, 1024), Image.LANCZOS).convert("RGB").save(os.path.join(icon_dir, "Assets", "paper.png"))
draw(small=False, paper=False).crop(crop).resize((1024, 1024), Image.LANCZOS).save(os.path.join(icon_dir, "Assets", "chart.png"))
with open(os.path.join(icon_dir, "icon.json"), "w") as f:
    json.dump({
        "groups": [
            {"layers": [{"image-name": "chart.png", "name": "chart"}], "shadow": {"kind": "neutral", "opacity": 0.3}, "translucency": {"enabled": False, "value": 0}},
            {"layers": [{"image-name": "paper.png", "name": "paper"}], "shadow": {"kind": "none", "opacity": 0}, "translucency": {"enabled": False, "value": 0}},
        ],
        "supported-platforms": {"squares": ["macOS"]},
    }, f, indent=2)

print("wrote " + ", ".join(os.path.relpath(p, ROOT) for p in (png_path, icns_path, icon_dir, fav_path, touch_path)))
