"""Lyra's scythe: a double crescent blade, a golden moon that holds a crystal, a wing of steel feathers, a vine on the shaft."""
import math
import numpy as np
from mathutils import Vector as V

SPINE = lambda t: V((10 + 77 * math.cos(math.radians(103 - 109 * t)), 0, 21 + 78 * math.sin(math.radians(103 - 109 * t))))
# its outermost points: the animations keep them above the floor
ENDS = ((-12, 0, -112), (0, 0, 113), (60, 0, 92), (87, 0, 16), (-73, 0, 88), (-60, 0, 112), (-48, 0, 58))

def scythe(m, centre):
    """Shaft along +Z, blade towards +X. It stays straight and thin where the hands slide (z -45..42)."""
    from lyra_detail import gem, loft, plate
    B = "scythe"; O = V(centre); P = lambda x, z, y=0: O + V((x, y, z)); flat = lambda c: P(c.x, c.y, c.z)

    def crescent(spine, width, count, bands, thick, edge):
        """A curved blade. bands: (material, from, to) across it, 0 = spine, 1 = cutting edge."""
        rows = []
        for i in range(count + 1):
            t = i / count; p = spine(t); d = (spine(min(t + .01, 1)) - spine(max(t - .01, 0))).normalized()
            rows.append((p, V((-d.z, 0, d.x)) * edge, width(t), t))  # the edge lies on this side of the spine
        half = lambda k, t: thick * (1 - .75 * t) * (.35 + 2.6 * k if k < .25 else 1.0 * (1 - ((k - .25) / .75) ** 1.5) + .02)
        for mat, a, b in bands:
            ring = []
            for p, q, w, t in rows:
                side = [(a + (b - a) * j / 3) for j in range(4)]
                ring.append([O + p + q * w * k + V((0, half(k, t), 0)) for k in side] + [O + p + q * w * k - V((0, half(k, t), 0)) for k in reversed(side)])
            loft(m, B, mat, ring)
        return rows

    # ---- blades
    wide = lambda t: 30 * (1 - t) ** .66 * (.62 + .52 * math.sin(math.pi * min(1, .12 + t * 1.25))) + .05
    big = crescent(SPINE, wide, 52, (("Shaft", 0, .13), ("Gold", .13, .175), ("Steel", .175, .56), ("Tide", .56, .76), ("Edge", .76, .94), ("Glow", .94, 1)), 1.7, -1)
    inner = lambda t: V((9 + 45 * math.cos(math.radians(92 - 92 * t)), 0, 14 + 47 * math.sin(math.radians(92 - 92 * t))))
    crescent(inner, lambda t: 9.5 * (1 - t) ** .7 * (.7 + .5 * math.sin(math.pi * min(1, t * 1.5))) + .05, 30, (("Gold", 0, .16), ("Steel", .16, .50), ("Tide", .50, .74), ("Edge", .74, 1)), 1.0, -1)
    # golden claw that carries it
    plate(m, B, "Gold", [[(-2.6, 66), (3, 65.5), (9, 64.5), (17, 63.2), (11, 60.5), (15, 56), (8.5, 56.5), (5, 52), (2.2, 47), (-1.8, 46), (-2.2, 56)]], flat, 1.3, .5)
    gem(m, B, "Crystal", P(4, 60, -1.5), (0, -1, 0), (0, 0, 1), 1.7, 2.3, 1.4); gem(m, B, "Crystal", P(4, 60, 1.5), (0, 1, 0), (0, 0, 1), 1.7, 2.3, 1.4)

    def leaf(at, along, length, width, mat, half=.3, y=0.0, bend=.18, bevel=.2):
        """Pointed leaf from a root point, slightly curved."""
        d = V((along[0], along[1])).normalized(); q = V((-d.y, d.x)); at = V(at); up, low = [], []
        for i in range(9):
            t = i / 8; w = width * max(math.sin(math.pi * t ** .62), 0) * (1 - .25 * t) / 2 if 0 < i < 8 else 0; c = at + d * length * t + q * bend * length * t * t
            up.append(c + q * w); low.append(c - q * w)
        plate(m, B, mat, [up + low[-2:0:-1]], lambda c: P(c.x, c.y, y + c.z), half, bevel)

    # engraving on both faces of the big blade: a chain of small moons and stars, smaller towards the tip
    for i in range(5, 40, 5):
        p, q, w, t = big[i]; c = p + q * w * .38; d = V((q.z, 0, -q.x)); s = .085 * w + .35
        for y in (1, -1):
            put = lambda k, c=c, d=d, q=q, y=y: O + c + d * k.x + q * k.y + V((0, y * (1.55 * (1 - .75 * t) + .1 + k.z), 0))
            star = [(math.cos(a) * r, math.sin(a) * r) for n in range(8) for a, r in ((n * math.pi / 4, (s * 1.9 if n % 4 == 0 else s * 1.3) if n % 2 == 0 else s * .42),)]
            moon = [(s * 1.4 * math.cos(a), s * 1.4 * math.sin(a)) for a in np.linspace(.75, 2 * math.pi - .75, 16)] + [(s * .55 + s * 1.0 * math.cos(a), s * 1.0 * math.sin(a)) for a in np.linspace(2 * math.pi - 1.25, 1.25, 12)]
            plate(m, B, "Glow" if i % 2 else "Gold", [star if i % 2 else moon], put, .10, .05)
    # gold thorns along the spine
    for i in (9, 16, 23, 30):
        p, q, w, t = big[i]; d = V((q.z, 0, -q.x)); root = p + q * .8; way = -q * .8 - d * .75
        leaf((root.x, root.z), (way.x, way.z), 12 - i * .2, 4.2 - i * .06, "Gold" if i % 2 else "Shaft", .45, bend=-.22)

    # ---- golden moon with the crystal
    heart = V((-3, 80)); ring = []
    for a in np.linspace(math.radians(38), math.radians(322), 44):
        k = max(math.sin((a - math.radians(38)) / math.radians(284) * math.pi), 0); r = .5 + 2.5 * k ** .8; c = heart + V((math.cos(a - .35), math.sin(a - .35))) * (15.5 - r * .55)
        out = (c - heart).normalized(); ring.append([P(*(c + out * r * math.cos(b)), 1.0 * (.35 + k) * math.sin(b) * 1.5) for b in np.linspace(0, 2 * math.pi, 9)[:-1]])
    loft(m, B, "Gold", ring)
    for a in range(0, 360, 45):  # rays
        d = V((math.cos(math.radians(a + 22)), math.sin(math.radians(a + 22)))); leaf(heart + d * 6.6, d, 6.4 if a % 90 else 8.2, 2.0, "Gold", .35, bend=0)
    core = lambda k, y: [P(heart.x + 6.0 * k * math.cos(b), heart.y + 8.2 * k * math.sin(b), y) for b in np.linspace(0, 2 * math.pi, 7)[:-1]]
    loft(m, B, "Tide", [core(1, -1.0), core(1, 1.0)])
    for y in (1, -1):  # cut like a jewel: dark girdle, lit facets, a bright table
        loft(m, B, "Crystal", [core(1, y), core(.55, y * 4.2)], False); loft(m, B, "Glow", [core(.55, y * 4.2), core(.30, y * 5.2)])
    m.tube(B, "Gold", [P(heart.x + 7.0 * math.cos(b), heart.y + 9.2 * math.sin(b)) for b in np.linspace(0, 2 * math.pi, 31)], [.85] * 31, 6)

    # ---- wing behind the moon: five feathers, each a dark blade with a gold quill and a bright rim
    for i, (angle, length) in enumerate(((128, 40), (146, 53), (164, 58), (184, 49), (206, 35))):
        a = math.radians(angle); d = (math.cos(a), math.sin(a)); root = heart + V(d) * 12.5; y = (.5 if i % 2 else -.5)
        leaf(root, d, length, 11.5, "Edge", .22, y, .16, .1); leaf(root + V(d) * .4, d, length * .93, 8.6, "Steel", .55, y, .165, .25)
        leaf(root + V(d) * 1.5, d, length * .70, 1.7, "Gold", 1.0, y, .12, .15)
    # finial
    m.tube(B, "Gold", [P(0, z) for z in (95, 96.5, 98, 99.5)], [1.8, 3.0, 3.0, 1.6], 12)
    m.tube(B, "Crystal", [P(0, z) for z in (99, 103, 113)], [1.6, 2.5, .1], 6)
    for k in (1, -1): leaf((0, 96), (.75 * k, 1), 13, 3.6, "Gold", .5, bend=.3 * k)

    # ---- shaft
    path = [(-9 * ((-45 - h) / 45) ** 2 if h < -45 else 0, h) for h in np.linspace(-90, 42, 26)] + [(0, 50), (0, 58), (-1.5, 66), (-3, 72)]
    m.tube(B, "Shaft", [P(*p) for p in path], [1.3] * 26 + [1.5, 1.8, 2.2, 2.4], 12); m.tube(B, "Shaft", [P(-3, 88), P(-1.2, 92), P(0, 96)], [2.2, 1.9, 1.7], 12)
    for h0 in (-34, 4):  # wrapped grip
        t = np.linspace(0, 1, 90); m.tube(B, "Sash", [P(1.38 * math.cos(a * 50), h0 + 24 * a, 1.38 * math.sin(a * 50)) for a in t], [.32] * 90, 5)
    for h in (-46, -37, -9, 2, 30, 41): m.tube(B, "Gold", [P(0, h + d) for d in (-1.2, -.6, 0, .6, 1.2)], [1.45, 2.0, 1.75, 2.0, 1.45], 12)
    bend = lambda h: -9 * ((-45 - h) / 45) ** 2 if h < -45 else (-1.5 * max(0, h - 58) / 8)
    for lo, hi, turns, r in ((-84, -48, 3.0, 1.7), (44, 66, 2.0, 2.35)):  # gold vine with leaves
        t = np.linspace(0, 1, 60); w = lambda a: P(bend(lo + (hi - lo) * a) + r * math.cos(a * turns * 2 * math.pi), lo + (hi - lo) * a, r * math.sin(a * turns * 2 * math.pi))
        m.tube(B, "Gold", [w(a) for a in t], [.42] * 60, 6)
        for n in range(int(turns * 2)):
            a = (n + .25) / (turns * 2); z = lo + (hi - lo) * a; k = 1 if n % 2 else -1; leaf((bend(z) + 1.3 * k, z), (k, .9), 6.5, 2.7, "Gold", .16, bend=.25 * k)
    # foot: small moon, crystal drop and spike
    e = V((bend(-90), -90)); m.tube(B, "Gold", [P(e.x + d * .12, e.y - d) for d in (-3, -1, 1, 2.5)], [1.5, 2.5, 2.5, 1.4], 12)
    for k in (1, -1): leaf((e.x, e.y - 1), (k, -.35), 11, 3.4, "Gold", .4, bend=-.5 * k)
    leaf((e.x - .2, e.y - 1), (-.16, -1), 19, 6.0, "Steel", .5, bend=0); leaf((e.x - .2, e.y - 1), (-.16, -1), 21.5, 2.2, "Edge", .75, bend=0)
