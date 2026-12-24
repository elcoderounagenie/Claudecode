"""Paints the effect textures into Game/Art/Fx and the stone textures into Game/Art/Textures.

Run:  python art/fx_textures.py      (Python 3.10+ with NumPy; Blender's own Python works)
Fire, smoke and flames come from a small fluid simulation, stored as 8 x 8 frames in one image.
"""
import os, struct, sys, zlib
import numpy as np

ART = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "Game", "Art")
FX, TEX = os.path.join(ART, "Fx"), os.path.join(ART, "Textures")
rng = np.random.default_rng(7)

def png(path, img):
    a = (np.clip(img, 0, 1) * 255 + .5).astype(np.uint8); h, w, c = a.shape
    raw = np.hstack([np.zeros((h, 1), np.uint8), a.reshape(h, w * c)]).tobytes()
    chunk = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d))
    with open(path, "wb") as f:
        f.write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, {3: 2, 4: 6}[c], 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw, 6)) + chunk(b"IEND", b""))
    print(os.path.basename(path), w, h)

def noise(n, cells, octaves=6, gain=.5, seed=0):
    """Tileable fractal noise, about -1..1."""
    r = np.random.default_rng(seed); out = np.zeros((n, n)); amp = 1
    for o in range(octaves):
        c = cells * 2 ** o
        if c > n // 2: break
        g = r.uniform(0, 2 * np.pi, (c, c)); gx, gy = np.cos(g), np.sin(g)
        t = np.arange(n) * c / n; i = t.astype(int); f = t - i; s = f * f * f * (f * (f * 6 - 15) + 10); j = (i + 1) % c
        def dot(a, b, fa, fb): return gx[np.ix_(a, b)] * fb[None] + gy[np.ix_(a, b)] * fa[:, None]
        top = dot(i, i, f, f) * (1 - s) + dot(i, j, f, f - 1) * s; low = dot(j, i, f - 1, f) * (1 - s) + dot(j, j, f - 1, f - 1) * s
        out += amp * 1.5 * (top * (1 - s[:, None]) + low * s[:, None]); amp *= gain
    return out

def cells(n, count, seed=0, warp=None):
    """Tileable Voronoi: distance to the nearest edge and the id of the cell."""
    r = np.random.default_rng(seed); g = (np.stack(np.meshgrid(np.arange(count), np.arange(count), indexing="ij"), -1) + r.uniform(.12, .88, (count, count, 2))) / count
    y, x = np.meshgrid((np.arange(n) + .5) / n, (np.arange(n) + .5) / n, indexing="ij")
    if warp is not None: y, x = y + warp[0], x + warp[1]
    ci, cj = np.floor(y * count).astype(int), np.floor(x * count).astype(int); best = np.full((3, n, n), 9.); ids = np.zeros((n, n), int)
    for a in range(-2, 3):
        for b in range(-2, 3):
            i, j = ci + a, cj + b; p = g[i % count, j % count] + np.stack([i // count, j // count], -1); d = np.hypot(p[..., 0] - y, p[..., 1] - x)
            new = d < best[0]; best[1] = np.where(new, best[0], np.minimum(best[1], d)); ids = np.where(new, (i % count) * count + j % count, ids); best[0] = np.where(new, d, best[0])
    return (best[1] - best[0]) * count, ids

# ---------------------------------------------------------------- fluid
N, SUB = 256, 3
Y, X = np.meshgrid(np.arange(N, dtype=np.float32), np.arange(N, dtype=np.float32), indexing="ij")   # row 0 is the top
KX, KY = np.meshgrid(np.fft.rfftfreq(N) * 2 * np.pi, np.fft.fftfreq(N) * 2 * np.pi); K2 = KX ** 2 + KY ** 2; K2[0, 0] = 1

def advect(fields, u, v):
    y, x = np.clip(Y - v, 0, N - 1.001), np.clip(X - u, 0, N - 1.001); i, j = y.astype(np.int32), x.astype(np.int32); fy, fx = y - i, x - j; k = i * N + j
    out = []
    for q in fields:
        q = q.ravel(); out.append((q[k] * (1 - fx) + q[k + 1] * fx) * (1 - fy) + (q[k + N] * (1 - fx) + q[k + N + 1] * fx) * fy)
    return out

def project(u, v):
    U, W = np.fft.rfft2(u), np.fft.rfft2(v); d = (KX * U + KY * W) / K2
    return np.fft.irfft2(U - KX * d, (N, N)).astype(np.float32), np.fft.irfft2(W - KY * d, (N, N)).astype(np.float32)

def swirl(u, v, power):
    w = np.gradient(v, axis=1) - np.gradient(u, axis=0); gy, gx = np.gradient(np.abs(w)); l = np.hypot(gx, gy) + 1e-5
    return u + power * gy / l * w, v - power * gx / l * w

def burst(seed, lift, cool, fade, grow, squash=1.0, frames=64):
    """A ball of hot gas let go at once: it swells, curls up and thins out. Returns heat and soot for every frame."""
    cy = N * .56; a = np.arctan2(Y - cy, X - N / 2); r = np.hypot(Y - cy, X - N / 2); rough = noise(N, 5, 5, .55, seed); fine = noise(N, 14, 4, .6, seed + 9)
    heat = (np.clip((N * (.125 + .045 * rough) - r) / 9, 0, 1) * np.clip(.78 + .55 * fine, .25, 1)).astype(np.float32); soot = heat.copy()
    u, v = np.zeros((2, N, N), np.float32); gust = [np.stack([noise(N, c, 4, .6, seed + 20 + i + c) for i in range(2)]).astype(np.float32) for c in (4, 9)]; out = []
    for n in range(frames):
        out.append((heat, soot)); swell = grow * np.exp(-n / 7)
        for s in range(SUB):
            k = np.clip(soot, 0, 1); v = v - lift * heat; g = gust[0] * .10 + gust[1] * (.42 * np.exp(-n / 10) + .05)
            u, v = swirl(u, v, .30); u, v = project(u + g[0] * k, v + g[1] * k); u, v = u * .98, v * .98
            e = swell * np.minimum(r / (N * .13), 1.6) * np.exp(-(r / (N * .40)) ** 4)
            u, v, heat, soot = advect((u, v, heat, soot), u + e * np.cos(a), v + e * np.sin(a) * squash); heat *= cool; soot *= fade
    return out

def flame(seed, frames=64, blend=20):
    """A steady flame; the end is blended into the start so that it loops."""
    u = v = heat = np.zeros((N, N), np.float32); r = np.random.default_rng(seed); out = []
    for n in range(50 + frames + blend):
        for s in range(SUB):
            t = (n * SUB + s) * .11; x0 = N / 2 + 5 * np.sin(t * 1.7) + 3 * np.sin(t * 4.1)
            src = np.exp(-(((X - x0) / (N * .085)) ** 2 + ((Y - N * .87) / (N * .035)) ** 2)) * (1 + .35 * np.sin(X * .33 + t * 5))
            heat = np.maximum(heat, src.astype(np.float32)); v = v - .34 * heat; u = u + (.12 * np.sin(Y * .07 + t * 3.1) * heat).astype(np.float32)
            u, v = swirl(u, v, .30); u, v = project(u, v); u, v = u * .975, v * .975; u, v, heat = advect((u, v, heat), u, v); heat = np.maximum(heat * .982 - .003, 0)
        out.append(heat)
    out = out[50:]
    return [out[i] if i >= blend else out[i] * (i / blend) + out[frames + i] * (1 - i / blend) for i in range(frames)]

BORDER = np.clip(np.minimum(np.minimum(X, N - 1 - X), np.minimum(Y, N - 1 - Y)) / 22, 0, 1) ** 1.5
def sheet(frames):
    f = [q * BORDER[..., None] if q.shape[2] == 3 else np.dstack([q[..., :3], q[..., 3] * BORDER]) for q in frames]
    return np.vstack([np.hstack(f[i * 8:i * 8 + 8]) for i in range(8)])
def fire(h):
    h = np.clip(h, 0, 1); return np.dstack([np.clip(h * 1.7 - .08, 0, 1) ** 1.1, np.clip(h * 1.5 - .20, 0, 1) ** 1.2, np.clip(h * 1.35 - .45, 0, 1) ** 1.6])
def smoke(d):
    d = np.clip(d, 0, 2); shade = np.exp(-np.cumsum(d, 0) * .035); side = np.exp(-np.cumsum(d, 1) * .02); gy, gx = np.gradient(d)
    lit = np.clip(.18 + .5 * shade + .32 * side - 3.2 * (gy * .7 + gx * .3) * -1 * (d > .02), 0, 1); return np.dstack([lit, lit * .985, lit * .965, np.clip(d * 1.5, 0, 1) ** 1.15])

# ---------------------------------------------------------------- single pictures
def polar(n):
    y, x = np.meshgrid((np.arange(n) + .5) / n * 2 - 1, (np.arange(n) + .5) / n * 2 - 1, indexing="ij"); return x, y, np.hypot(x, y), np.arctan2(y, x)
grey = lambda a: np.dstack([a] * 3)
step = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
def wrap(tex, a, r, turns=1, reach=1):
    """Reads a tileable texture along the angle, so rings and arcs get streaks."""
    n = len(tex); return tex[(np.abs(r) * reach * n).astype(int) % n, ((a / (2 * np.pi) + 1) * turns * n).astype(int) % n]

def pictures():
    x, y, r, a = polar(256)
    png(f"{FX}/T_Fx_Glow.png", grey(np.clip(np.exp(-(r / .33) ** 2) * .75 + .25 * np.exp(-(r / .10) ** 2) - .0001, 0, 1) * step(1, .75, r)))
    png(f"{FX}/T_Fx_Spark.png", grey(np.exp(-(y / (.10 * (1.02 - np.clip(x, -1, 1)) * .55 + .012)) ** 2) * step(-1, .55, x) * step(.98, .8, x)))   # head at +X
    x, y, r, a = polar(1024); n1, n2 = noise(1024, 8, 6, .55, 11), noise(1024, 3, 6, .6, 12)
    q = r + .025 * wrap(n2, a, r, 1, .2); ring = np.exp(-((q - .86) / .018) ** 2) + .55 * step(.42, .87, q) ** 3 * step(.90, .86, q) * (.6 + .9 * np.clip(wrap(n1, a, r, 3, .12) + .25, 0, 1))
    png(f"{FX}/T_Fx_Ring.png", grey(ring * step(.99, .92, r)))
    # sweep: bright head at angle 0, tail towards negative angles. Red is the body of the arc, green its white-hot rim,
    # blue runs from 0 at the end of the tail to 1 at the head, so the game can let the trail grow and die away.
    n = 1024; t = np.where(a > 0, a - 2 * np.pi, a); u = np.clip(1 + t / 4.6, 0, 1); tail = u ** 1.5 * step(.03, -.02, t); wide = (.02 + .30 * u ** 1.1) * (.12 + .88 * step(0, -.45, t) ** .6)
    f = (.955 - r) / wide; along = ((t / (2 * np.pi)) * n * .22).astype(int) % n   # f: 0 at the rim, 1 at the inner side; brush strokes run along the arc
    brush = noise(n, 9, 5, .62, 13)[(np.clip(f, 0, 1.6) * n * .42).astype(int) % n, along]; fine = noise(n, 40, 3, .7, 14)[(np.clip(f, 0, 1.6) * n * .42).astype(int) % n, along]
    ragged = f + .30 * brush * (1.25 - u); body = step(-.02, .05, f) * np.clip(1 - ragged, 0, 1) ** 1.15 * np.clip(.80 + .9 * brush + .5 * fine, .05, 1.5)
    rim = np.exp(-((f - .05) / .055) ** 2) * u ** .8 + .7 * np.clip(1 - f * 2.6, 0, 1) * step(-.02, .04, f) * u ** 4
    threads = np.zeros_like(r)      # thin loose threads of light that leave the arc and come back
    for k, (at, bend, phase, thin, reach) in enumerate(((.60, .035, .4, .0028, .75), (.665, .05, 2.1, .0022, .95), (.50, .03, 3.6, .002, .6), (.985, .008, 1.2, .0018, 1), (.555, .045, 5.2, .0016, .85))):
        path = at + bend * np.sin(t * 1.3 + phase) - .05 * (1 - u); threads += (1 - .12 * k) * np.exp(-((r - path) / thin) ** 2) * step(0, .25, u) * step(reach, reach - .3, u) * step(-.5, .3, np.sin(t * 2.1 + phase * 2))
    haze = .10 * step(.25, .9, r) * step(.99, .93, r) * u ** 2
    png(f"{FX}/T_Fx_Slash.png", np.dstack([np.clip(tail * body + .8 * threads * step(.03, -.02, t) + haze * step(.03, -.02, t), 0, 1), np.clip(tail * rim + .35 * threads * step(.03, -.02, t), 0, 1), np.where(u > .0031308, 1.055 * u ** (1 / 2.4) - .055, 0) * (t < .03)]) * np.dstack([step(1, .985, r)] * 2 + [np.ones_like(r)]))
    # crescent moon with a worn face
    d = step(.90, .885, r) * step(.70, .73, np.hypot(x - .30, y)); png(f"{FX}/T_Fx_Moon.png", grey(np.clip(d * (.62 + .4 * n1 + .3 * n2) + .75 * np.exp(-((r - .885) / .012) ** 2) * step(.68, .8, np.hypot(x - .3, y)) + .22 * d, 0, 1)))
    # danger area: rim, broken inner ring, runes, heat haze
    k = np.abs(((a / (2 * np.pi) * 24) % 1) - .5); tooth = step(.30, .26, k) * step(.80, .81, r) * step(.865, .855, r)
    warn = np.exp(-((r - .94) / .014) ** 2) + .6 * np.exp(-((r - .885) / .005) ** 2) + .55 * tooth + .30 * step(.2, .95, r) * step(.955, .945, r) * np.clip(.55 + n2 + .5 * n1, 0, 1.4)
    png(f"{FX}/T_Fx_Warn.png", grey(np.clip(warn, 0, 1)))
    # cracks: more and wider towards the middle; colour is heat, alpha is the crack itself with soot around it
    w = (noise(1024, 5, 5, .55, 21) * .035, noise(1024, 5, 5, .55, 22) * .035); e1, _ = cells(1024, 7, 23, w); e2, _ = cells(1024, 17, 24, w); reach = np.clip(1.02 - r + .16 * n2, 0, 1)
    rays = np.abs(((a / (2 * np.pi) * 9 + .35 * n2 + .1 * np.sin(r * 9)) % 1) - .5) * r * .7
    c = np.maximum.reduce([np.clip(1 - e1 / (.17 * reach + .001), 0, 1), np.clip(1 - e2 / (.16 * np.clip(reach - .45, 0, 1) + .001), 0, 1), np.clip(1 - rays / (.026 * reach + .0005), 0, 1)]) * step(0, .18, reach) * step(1, .93, r)
    heat = c ** 1.2 * step(.05, .75, reach); png(f"{FX}/T_Fx_Crack.png", np.dstack([heat, heat ** 1.9, heat ** 3.2, np.clip(c * 1.6 + .42 * step(.35, 1, reach) * np.clip(.7 + n1, 0, 1), 0, 1)]))

def stone():
    """Tileable rock for walls and chunks, worn paving for the floor; both with normals (OpenGL, like Blender's)."""
    n = 1024
    def normal(h, k):
        dy, dx = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * k, (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * k; l = np.sqrt(dx * dx + dy * dy + 1); return np.dstack([-dx / l, dy / l, 1 / l]) * .5 + .5
    big, mid, fine = noise(n, 3, 8, .55, 31), noise(n, 12, 6, .6, 32), noise(n, 64, 4, .7, 33); warp = (noise(n, 6, 5, .5, 34) * .03, noise(n, 6, 5, .5, 35) * .03)
    e, ids = cells(n, 5, 36, warp); crack = np.clip(e / .10, 0, 1) ** .6; h = big * .9 + mid * .5 + fine * .13 + crack * .5 + np.random.default_rng(1).uniform(-.3, .3, 25)[ids] * crack
    v = np.clip(.42 + .20 * big + .20 * mid + .14 * fine, .06, 1) * (.45 + .55 * crack); tint = np.clip(.5 + noise(n, 4, 4, .5, 37), 0, 1)[..., None]
    png(f"{TEX}/T_Rock.png", v[..., None] * (np.array([1, .95, .89]) * tint + np.array([.90, .93, .95]) * (1 - tint))); png(f"{TEX}/T_Rock_N.png", normal(h, 7))
    e, ids = cells(n, 6, 41, tuple(q * .35 for q in warp)); gap = step(.03, .13, e); tone = np.random.default_rng(2).uniform(.72, 1.12, 36)[ids]; chip = np.clip((mid + .15) * 3, 0, 1)
    h = gap * (1.5 + .35 * big + .22 * mid * chip) + fine * .16 + np.random.default_rng(3).uniform(-.25, .25, 36)[ids] * gap; v = np.clip(.44 + .16 * big + .15 * mid + .15 * fine, .05, 1) * tone * (.30 + .70 * gap)
    moss = np.clip((noise(n, 5, 6, .6, 44) - .12) * 2.5, 0, 1) * (1 - gap * .75); rgb = v[..., None] * np.array([1, .94, .86]); rgb = rgb * (1 - moss[..., None] * .75) + np.array([.17, .19, .09]) * moss[..., None] * .75
    png(f"{TEX}/T_Floor.png", rgb); png(f"{TEX}/T_Floor_N.png", normal(h, 6))

if __name__ == "__main__":
    os.makedirs(FX, exist_ok=True); os.makedirs(TEX, exist_ok=True)
    if "--pictures" in sys.argv: pictures(); sys.exit()
    pictures(); stone()
    png(f"{FX}/T_Fx_Fire.png", sheet([fire(np.clip(h * 1.15, 0, 1)) for h, _ in burst(3, .035, .9885, .99, 2.3)]))
    png(f"{FX}/T_Fx_Smoke.png", sheet([smoke(s) for _, s in burst(5, .022, .992, .9945, 1.7)]))
    png(f"{FX}/T_Fx_Dust.png", sheet([smoke(s * .8) for _, s in burst(9, .006, .985, .991, 2.4, .75)]))
    png(f"{FX}/T_Fx_Flame.png", sheet([fire(h) for h in flame(4)]))
