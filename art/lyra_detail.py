"""Hand-made detail on top of the body: the black winged scythe, gold armour, jewels, embroidered overskirt."""
import math
import bpy, bmesh
import numpy as np
from mathutils import Matrix, Vector as V
from mathutils.bvhtree import BVHTree
from looks import material
from lyra_cloth import SKIRT, chain_weights

def arcs(points, sag, n=5):
    """Closed outline whose edges bow inwards, so every corner becomes a thorn."""
    out = []; area = sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(points, points[1:] + points[:1])); k = 1 if area > 0 else -1
    for a, b in zip(points, points[1:] + points[:1]):
        a, b = V(a), V(b); d = b - a; inward = V((-d.y, d.x)) * k
        out += [a + d * (i / n) + inward * sag * 4 * (i / n) * (1 - i / n) for i in range(n)]
    return out

def plate(m, bone, mat, outlines, put, half=.4, bevel=.25):
    """Bevelled plate from flat outlines (later ones are holes). put maps (u, v, out) to a place on the body."""
    cu = bpy.data.curves.new("p", "CURVE"); cu.dimensions = "2D"; cu.fill_mode = "BOTH"; cu.extrude = half; cu.bevel_depth = bevel; cu.bevel_resolution = 0; cu.offset = -bevel
    for pts in outlines:
        s = cu.splines.new("POLY"); s.points.add(len(pts) - 1); s.use_cyclic_u = True
        for q, p in zip(s.points, pts): q.co = (p[0], p[1], 0, 1)
    o = bpy.data.objects.new("p", cu); me = o.to_mesh()
    m.add(bone, mat, [put(v.co) for v in me.vertices], [list(f.vertices) for f in me.polygons])
    o.to_mesh_clear(); bpy.data.objects.remove(o); bpy.data.curves.remove(cu)

def loft(m, bone, mat, rows, caps=True):
    k = len(rows[0]); n = len(rows)
    f = [(i * k + a, i * k + (a + 1) % k, (i + 1) * k + (a + 1) % k, (i + 1) * k + a) for i in range(n - 1) for a in range(k)]
    m.add(bone, mat, [p for r in rows for p in r], f + ([tuple(range(k)), tuple(range(n * k - k, n * k))] if caps else []))

def gem(m, bone, mat, at, out, up, w, h, deep):
    """Faceted cabochon in a gold claw setting."""
    out, up = V(out).normalized(), V(up); up = (up - out * up.dot(out)).normalized(); side = up.cross(out); at = V(at)
    ring = lambda k, d, n=8: [at + side * math.cos(2 * math.pi * i / n) * w * k + up * math.sin(2 * math.pi * i / n) * h * k + out * d for i in range(n)]
    loft(m, bone, "Gold", [ring(1.35, -.3), ring(1.35, deep * .35), ring(1.02, deep * .55)])
    loft(m, bone, mat, [ring(1.02, 0), ring(1.0, deep * .6), ring(.62, deep), ring(.1, deep * 1.05)])

# ---------------------------------------------------------------- scythe
ENDS = ((-9, 0, -96), (0, 0, 119), (60, 0, 92), (85, 0, 18), (-60, 0, 66), (-62, 0, 86))

def scythe(m, centre):
    """Black thorned scythe: shaft along +Z, blade towards +X. It stays straight where the hands slide (z -45..42)."""
    x, y, z = centre; B = "scythe"; P = lambda a, b, s=0: V((x + a, y + s, z + b)); flat = lambda c: P(c.x, c.y, c.z)
    path = [(-9 * ((-45 - h) / 45) ** 2 if h < -45 else 0, h) for h in np.linspace(-88, 42, 24)] + [(-2, 47), (-8, 55), (-8.5, 58), (-3, 65), (-1, 70), (0, 88)]
    m.tube(B, "Shaft", [P(*p) for p in path], [1.35] * 24 + [1.6, 2.0, 2.0, 1.8, 1.9, 2.4], 12)
    # wrapped grip, gold collars
    for h0 in (-34, 4): 
        t = np.linspace(0, 1, 90); m.tube(B, "Sash", [P(1.42 * math.cos(a * 50), h0 + 24 * a, 1.42 * math.sin(a * 50)) for a in t], [.34] * 90, 5)
    for h in (-37, -9, 2, 30, 41, -46): m.tube(B, "Gold", [P(0, h + d) for d in (-1.1, -.5, .5, 1.1)], [1.5, 2.05, 2.05, 1.5], 12)
    # spear at the foot
    foot = [(-6.5, -84), (-4.6, -87), (-6, -92), (-14, -104), (-12.5, -92), (-10.6, -87)]
    plate(m, B, "Shaft", [arcs(foot, -.05)], flat, .55, .45); m.tube(B, "Gold", [P(-6.9, -82), P(-7.4, -84), P(-8, -86.5)], [1.6, 2.2, 1.5], 10)
    # thorned wing behind the blade, with cut-outs and a gold inlay
    wing = [(7, 66), (-4, 63), (-9, 52), (-13, 63), (-20, 57), (-24, 63), (-37, 55), (-33, 66), (-44, 68), (-58, 60), (-52, 73), (-64, 84), (-48, 81), (-43, 87),
            (-52, 101), (-36, 94), (-30, 90), (-30, 104), (-19, 114), (-19, 99), (-11, 94), (-8, 106), (0, 99), (9, 102), (14, 90)]
    holes = [[(-14, 72), (-24, 69), (-20, 77), (-24, 86), (-13, 84), (-17, 78)], [(-31, 72), (-44, 75), (-32, 83), (-34, 77)], [(-3, 72), (-8, 77), (-3, 83), (2, 77)]]
    plate(m, B, "Shaft", [arcs(wing, .10)] + [arcs(h, .12) for h in holes], flat, .75, .55)
    for s in (1, -1):
        for a, b in (((-10, 90), (-30, 88)), ((-28, 87), (-46, 75)), ((-10, 67), (-29, 65))):
            a, b = V(a), V(b); d = b - a; q = V((-d.y, d.x)).normalized()
            plate(m, B, "Gold", [[a, a + d * .35 + q * .9, b, a + d * .35 - q * .9]], lambda c, s=s: P(c.x, c.y, s * 1.35 + c.z), .15, .1)
        gem(m, B, "Glow", P(-3, 77, s * .2), (0, s, 0), (0, 0, 1), 3.2, 4.0, 2.6)
    # barbed spike on top
    r = [3.0, 3.4, 1.7, 2.9, 1.5, 2.4, 1.2, 1.9, .9, .1]; m.tube(B, "Shaft", [P(0, 94 + i * 2.8) for i in range(10)], r, 8)
    # crescent blade: black body, bright cutting edge on the inside
    n, body, edge, line = 40, [], [], []
    for i in range(n + 1):
        t = i / n; a = math.radians(100 - 104 * t); c, s = math.cos(a), math.sin(a)
        o = V((10 + 76 * c, 0, 22 + 74 * s)); q = V((-c, 0, -s * .97)).normalized(); w = 25 * (1 - t) ** .62 * (.80 + .35 * math.sin(math.pi * min(1, t * 1.5))) + .06
        k = 1 - .8 * t; at = lambda d, side: V(centre) + o + q * (w * d) + V((0, side * k, 0))
        body.append([at(0, .5), at(.10, 1.5), at(.45, 1.15), at(.74, .6), at(.74, -.6), at(.45, -1.15), at(.10, -1.5), at(0, -.5)])
        edge.append([at(.72, .55), at(1.0, 0), at(.72, -.55)]); line.append((o + q * (w * .30), w, k))
    loft(m, B, "Shaft", body); loft(m, B, "Edge", edge)
    for i in range(4, 30, 4):  # runes along the blade
        o, w, k = line[i]; d = (line[i + 1][0] - line[i - 1][0]).normalized(); q = V((d.z, 0, -d.x)); size = .09 * w + .5
        for s in (1, -1):
            C = V(centre) + o; put = lambda c, s=s: C + d * c.x + q * c.y + V((0, s * (1.32 * k + c.z), 0))
            plate(m, B, "Glow" if i % 8 else "Gold", [[(-size * 1.7, 0), (0, size * .7), (size * 1.7, 0), (0, -size * .7)]], put, .12, .08)
    for j in (8, 15, 22):  # thorns on the spine
        t = j / n; a = math.radians(100 - 104 * t); o = V((10 + 76 * math.cos(a), 22 + 74 * math.sin(a))); d = V((math.sin(a), -math.cos(a))); q = V((math.cos(a), math.sin(a)))
        plate(m, B, "Shaft", [arcs([o - d * 5 - q * 2, o + d * 5 - q * 2, o - d * 5 + q * (9 - j * .15)], .10)], flat, .3, .3)

# ---------------------------------------------------------------- outfit
def outfit(m, body, J):
    """m collects rigid pieces (one bone each); returns extra skinned cloth objects."""
    keep = {i for i, s in enumerate(body.data.materials) if s.name in ("Dress", "Skirt", "Sash", "Skin", "Boot", "White", "Gold")}
    cloth = {i for i, s in enumerate(body.data.materials) if s.name in ("Dress", "Skirt", "Skin", "Boot")}
    co = [v.co.copy() for v in body.data.vertices]
    tree = lambda ok: BVHTree.FromPolygons(co, [tuple(p.vertices) for p in body.data.polygons if p.material_index in ok])
    full, bare = tree(keep), tree(cloth); gown = tree({i for i, s in enumerate(body.data.materials) if s.name in ("Skirt", "Gold")}); H = lambda b: V(J[b][0])
    def skin(centre, d, reach, t=full):
        """Outermost surface seen from outside, looking at centre against d."""
        d = V(d).normalized(); p = t.ray_cast(V(centre) + d * reach, -d, reach)[0]
        return (p - V(centre)).length if p else None
    def ring(axis0, axis1, t, n, reach, extra, e, f, tr=full):
        c = axis0.lerp(axis1, t); r = [skin(c, e * math.cos(a) + f * math.sin(a), reach, tr) for a in np.linspace(0, 2 * math.pi, n + 1)[:-1]]
        good = sorted(x for x in r if x); mid = good[len(good) // 2] if good else reach * .4
        r = [min(x or mid, mid * 1.35) for x in r]; r = [(r[i - 1] + 2 * r[i] + r[(i + 1) % n]) / 4 + extra for i in range(n)]
        return [c + (e * math.cos(a) + f * math.sin(a)) * q for a, q in zip(np.linspace(0, 2 * math.pi, n + 1)[:-1], r)]
    def band(bone, mat, a, b, ts, reach, e, f, n=28, tr=full):
        rows = [ring(a, b, t, n, reach, x, e, f, tr) for t, x in ts]; loft(m, bone, mat, rows, False)
    X, Y, Z = V((1, 0, 0)), V((0, 1, 0)), V((0, 0, 1))
    # --- belt: navy leather, gold rims, studs, a jewelled buckle
    lo, hi = V((0, 0, 103)), V((0, 0, 111)); wr = lambda x: [(t, d + x) for t, d in ((0, .2), (.02, 1.0), (.98, 1.0), (1, .2))]
    band("pelvis", "Sash", lo, hi, wr(0), 30, X, Y, 48)
    for t in (0, 1): band("pelvis", "Gold", lo, hi, [(t - .07, .9), (t - .05, 1.7), (t + .05, 1.7), (t + .07, .9)], 30, X, Y, 48)
    waist = ring(lo, hi, .5, 48, 30, 1.0, X, Y)
    for i in range(4, 45, 4):
        if 14 < i < 34: continue  # the bow sits there
        p = waist[i]; d = (p - V((0, 0, p.z))).normalized(); s = Z.cross(d)
        m.add("pelvis", "Gold", [p + s * 1.5, p + Z * 1.9, p - s * 1.5, p - Z * 1.9, p + d * 1.3], [(0, 1, 4), (1, 2, 4), (2, 3, 4), (3, 0, 4)])
    p = waist[0]; R = 14
    def wrap(at, out, up, R):
        out = V(out).normalized(); up = (V(up) - out * V(up).dot(out)).normalized(); side = up.cross(out)
        return lambda c: V(at) + side * (R + c.z) * math.sin(c.x / R) + out * ((R + c.z) * math.cos(c.x / R) - R) + up * c.y
    front = wrap(p + X * .5, X, Z, R)
    for k in (1, -1):
        F = lambda c, k=k: front(V((c.x * k, c.y, c.z)))
        plate(m, "pelvis", "Gold", [arcs([(1.5, 5.5), (5.5, 7.5), (13, 2.2), (9, .4), (13.5, -2.5), (6, -5), (1.5, -7)], .07), arcs([(5, 3), (9, 1.5), (5.6, -.8)], .05)], F, .45, .3)
        plate(m, "pelvis", "Metal", [arcs([(3, 9), (4.5, 5), (8, 6.4)], .08)], F, .3, .2)
    plate(m, "pelvis", "Gold", [arcs([(0, 10.5), (3.2, 2), (2.6, -4), (0, -14), (-2.6, -4), (-3.2, 2)], .06)], lambda c: front(V((c.x, c.y, c.z + .9))), .45, .35)
    gem(m, "pelvis", "Glow", p + X * 1.8 + Z * .5, X, Z, 1.9, 2.8, 1.8)
    # --- breast plate line and jewel under the collar bow
    for z0, w, h in ((126, 5.2, 6.0),):
        r = skin((0, 0, z0), X, 40); C = wrap((r + .5, 0, z0), X, Z, 11)
        for k in (1, -1):
            plate(m, "chest", "Gold", [arcs([(.6, 3.5), (w, h), (w + 5, 4.5), (w + 1, 1.6), (w + 1.6, -1.6), (1.6, -5), (.6, -7)], .08), arcs([(2.4, 1.8), (w - .4, 3.4), (w - .8, .4), (2.4, -1.8)], .05)],
                  lambda c, k=k: C(V((c.x * k, c.y, c.z))), .3, .25)
        gem(m, "chest", "Glow", (r + .9, 0, z0 - .3), X, Z, 1.5, 2.1, 1.5)
    # --- limbs
    for s, k in (("l", 1), ("r", -1)):
        sh, el, wr_ = H(f"upperarm_{s}"), H(f"forearm_{s}"), H(f"hand_{s}")
        d = (wr_ - el).normalized(); out = (V((-.35, k, .55)) - d * V((-.35, k, .55)).dot(d)).normalized(); f = d.cross(out)
        # gauntlet: dark sleeve, gold rims, three overlapping plates and a jewel
        band(f"forearm_{s}", "Boot", el, wr_, [(.10, .15), (.12, .6), (.35, .65), (.60, .55), (.62, .1)], 9, out, f, 24, bare)
        for t in (.11, .36, .60): band(f"forearm_{s}", "Gold", el, wr_, [(t - .022, .5), (t - .012, 1.05), (t + .012, 1.05), (t + .022, .5)], 9, out, f, 24, bare)
        for i, t in enumerate((.50, .30, .10)):
            r = (skin(el.lerp(wr_, t), out, 9, bare) or 4) + 1.1 + i * .35; W = wrap(el.lerp(wr_, t) + out * r, out, -d, 4.6); g = 1 + i * .16
            plate(m, f"forearm_{s}", "Gold" if i != 1 else "Metal", [arcs([(0, 6 * g), (3.4 * g, 2.2), (4.4 * g, -3.4), (1.6, -2.2), (0, -4.6), (-1.6, -2.2), (-4.4 * g, -3.4), (-3.4 * g, 2.2)], .06)], W, .28, .25)
        r = (skin(el.lerp(wr_, .30), out, 9, bare) or 4) + 1.9; gem(m, f"forearm_{s}", "Glow", el.lerp(wr_, .30) + out * r, out, d, 1.0, 1.6, 1.1)
        # shoulder guard: big and layered on her left, a small one on the right
        a = (el - sh).normalized(); o2 = (V((0, k, .75)) - a * V((0, k, .75)).dot(a)).normalized(); big = 1.0 if k > 0 else .72
        for i in range(3 if k > 0 else 2):
            t = .06 + .15 * i; c = sh.lerp(el, t); r = (skin(c, o2, 20) or 9) + 1.4 - i * .25; W = wrap(c + o2 * r, o2, -a, 9.5); g = big * (1.12 - .13 * i)
            shape = arcs([(0, 6.5), (6 * g, 5), (12.5 * g, 7.5), (10.5 * g, -1), (6 * g, -5.2), (2.4, -4.2), (0, -9 * g), (-2.4, -4.2), (-6 * g, -5.2), (-10.5 * g, -1), (-12.5 * g, 7.5), (-6 * g, 5)], .05)
            plate(m, f"upperarm_{s}", "Gold", [shape], W, .4, .35)
            plate(m, f"upperarm_{s}", "Boot", [[V(p) * .74 for p in shape]], lambda c, W=W: W(V((c.x, c.y, c.z + .55))), .22, .15)
        c = sh.lerp(el, .06); r = (skin(c, o2, 20) or 9) + 2.2; gem(m, f"upperarm_{s}", "Glow", c + o2 * r, o2, a, 2.1 * big, 2.6 * big, 1.9 * big)
        # greaves
        kn, an = H(f"shin_{s}"), H(f"foot_{s}"); d = (an - kn).normalized(); fr = (X - d * X.dot(d)).normalized(); f = d.cross(fr)
        for t in (.60, .92): band(f"shin_{s}", "Gold", kn, an, [(t - .02, .3), (t - .012, 1.0), (t + .012, 1.0), (t + .02, .3)], 14, fr, f, 24, bare)
        for t, g in ((.76, 1.0), (.64, .8)):
            r = (skin(kn.lerp(an, t), fr, 14, bare) or 5) + .8 + (.4 if g < 1 else 0); W = wrap(kn.lerp(an, t) + fr * r, fr, -d, 5.2)
            plate(m, f"shin_{s}", "Gold" if g < 1 else "Metal", [arcs([(0, 7 * g), (3 * g, 3), (6 * g, 4.5), (4.2 * g, -2), (0, -9 * g), (-4.2 * g, -2), (-6 * g, 4.5), (-3 * g, 3)], .06)], W, .3, .25)
        r = (skin(kn.lerp(an, .64), fr, 14, bare) or 5) + 1.7; gem(m, f"shin_{s}", "Glow", kn.lerp(an, .64) + fr * r, fr, -d, .9, 1.4, 1.0)
    # --- crescent moon hairpin with hanging stars, on her left
    head = H("head"); c = V((head.x + 1, 0, 167)); d = V((.62, .72, .30)).normalized()
    allm = tree({i for i, s in enumerate(body.data.materials) if s.name == "Hair"}); r = (skin(c, d, 25, allm) or 11) + .7; W = wrap(c + d * r, d, Z, 10)
    moon = [V((4.6 * math.cos(a), 4.6 * math.sin(a))) for a in np.linspace(.6, 5.7, 26)] + [V((1.5 + 3.5 * math.cos(a), 3.5 * math.sin(a))) for a in np.linspace(5.35, .93, 22)]
    plate(m, "head", "Gold", [moon], W, .3, .25); gem(m, "head", "Glow", W(V((1.2, 0, .3))), d, Z, .9, 1.2, .9)
    for u, v, q in ((5.6, 3.4, 1.7), (6.6, -1.6, 1.2), (-1, -7.4, 1.4)):
        plate(m, "head", "Gold", [arcs([V((u + math.cos(a) * q * (1.25 if i % 2 == 0 else .5), v + math.sin(a) * q * (1.25 if i % 2 == 0 else .5))) for i, a in enumerate(np.linspace(0, 2 * math.pi, 9)[:-1])], .02)], W, .2, .15)
    # --- pointed overskirt panels, following the skirt
    out = []
    for mid, wide, tip in ((62, 25, 47), (-62, 25, 47), (118, 25, 40), (-118, 25, 40), (152, 14, 32), (-152, 14, 32)):
        out += panel(mid, wide, tip, lambda a, z: skin((0, 0, z), V((math.cos(a), math.sin(a), 0)), 42, gown), len(out))
    return out

def panel(mid, wide, tip, radius, seed, rows=26, cols=17):
    """Curved cloth tongue: navy with a raised gold border. v runs down, u across."""
    P = np.zeros((rows, cols, 3)); top = 104.0
    for i in range(rows):
        v = i / (rows - 1); half = math.radians(wide) * (.42 + .75 * v ** .7) * (1 if v < .62 else math.sqrt(max(0, 1 - ((v - .62) / .38) ** 1.7)) * .97 + .03)
        for j in range(cols):
            u = j / (cols - 1) * 2 - 1; a = math.radians(mid) + u * half; z = top + (tip - top) * v
            q = max([radius(a + b, max(z, 62)) or 0 for b in (-.09, 0, .09)] or [0]); P[i, j] = (q, a, z)
    flat = P[..., 0]; flat[flat < 5] = np.nan; lines = np.nanmax(flat, axis=1)
    for i in range(rows): flat[i] = np.where(np.isnan(flat[i]), lines[i], flat[i])
    for _ in range(4): flat[1:-1] = (flat[:-2] + 2 * flat[1:-1] + flat[2:]) / 4; flat[:, 1:-1] = (flat[:, :-2] + 2 * flat[:, 1:-1] + flat[:, 2:]) / 4
    objs = []
    def surface(sub, lift, thick, mat, name):
        i0, i1, j0, j1 = sub; g = P[i0:i1, j0:j1]; r = g[..., 0] + lift; xyz = np.stack([r * np.cos(g[..., 1]), r * np.sin(g[..., 1]), g[..., 2]], -1)
        n, k = xyz.shape[:2]; W = chain_weights("skirt", SKIRT, xyz, "pelvis", None)
        me = bpy.data.meshes.new(name); me.from_pydata(xyz.reshape(-1, 3).tolist(), [], [(a * k + b, (a + 1) * k + b, (a + 1) * k + b + 1, a * k + b + 1) for a in range(n - 1) for b in range(k - 1)])
        uv = me.uv_layers.new(name="UVMap")
        for l in me.loops: a, b = divmod(l.vertex_index, k); uv.data[l.index].uv = ((b + j0) / (cols - 1), (a + i0) / (rows - 1))
        me.materials.append(material(mat)); me.polygons.foreach_set("use_smooth", [True] * len(me.polygons)); o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o)
        for bone, w in W.items():
            w = np.asarray(w).reshape(-1); ids = np.nonzero(w > .004)[0]
            if len(ids):
                vg = o.vertex_groups.new(name=bone)
                for q in ids: vg.add([int(q)], float(w[q]), "REPLACE")
        s = o.modifiers.new("s", "SOLIDIFY"); s.thickness = thick; s.offset = 0; bpy.context.view_layer.objects.active = o; bpy.ops.object.modifier_apply(modifier="s"); objs.append(o)
    surface((0, rows, 0, cols), 1.3, .35, "Panel", f"Panel{seed}")
    surface((0, rows, 0, 2), 1.45, .8, "Gold", "Trim"); surface((0, rows, cols - 2, cols), 1.45, .8, "Gold", "Trim"); surface((rows - 3, rows, 0, cols), 1.45, .8, "Gold", "Trim")
    return objs

def inked(o, width=.13):
    """The same ink line the rest of her has."""
    q = o.copy(); q.data = o.data.copy(); bpy.context.scene.collection.objects.link(q); normals = [v.normal.copy() for v in q.data.vertices]
    for v, n in zip(q.data.vertices, normals): v.co += n * width
    q.data.flip_normals(); q.data.materials.clear(); q.data.materials.append(material("Ink")); q.data.polygons.foreach_set("material_index", [0] * len(q.data.polygons)); return [o, q]
