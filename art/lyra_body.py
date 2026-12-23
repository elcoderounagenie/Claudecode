"""Lyra: anime head, long hair and dress on MakeHuman's CC0 adult base body (see docs/credits.md)."""
import json, os
from zlib import crc32
import bpy, bmesh
import numpy as np
from mathutils import Matrix, Vector as V, noise
from looks import material
from lyra_cloth import HAIR, SKIRT, chain_weights

HEIGHT = 171.0
BODY = 13380  # vertices after this are MakeHuman helper geometry
SHAPE = {  # slim adult woman
    "macrodetails/caucasian-female-young": 1, "macrodetails/universal-female-young-averagemuscle-averageweight": .2,
    "macrodetails/universal-female-young-averagemuscle-minweight": .8,
    "macrodetails/proportions/female-young-averagemuscle-averageweight-idealproportions": 1,
}
def owner(bone):
    """MakeHuman bone -> our bones with weights."""
    side = "_l" if bone.endswith(".L") else "_r"
    b = bone.split(".")[0]
    if b in ("root", "pelvis"): return {"pelvis": 1}
    if b.startswith("spine"): return {"pelvis": {"5": .85, "4": .5, "3": .15}.get(b[-1], 0), "chest": {"5": .15, "4": .5, "3": .85}.get(b[-1], 1)}
    if b in ("breast", "clavicle") or b.startswith("shoulder"): return {"chest": 1}
    if b == "neck01": return {"chest": .75, "head": .25}
    if b == "neck02": return {"chest": .4, "head": .6}
    for mh, ours in (("upperarm", "upperarm"), ("lowerarm", "forearm"), ("upperleg", "thigh"), ("lowerleg", "shin"), ("foot", "foot"), ("toe", "foot"),
                     ("wrist", "hand"), ("metacarpal", "hand"), ("finger", "hand")):
        if b.startswith(mh): return {ours + side: 1}
    return {"head": 1}

# anime head cross-sections from chin to crown: centre x, half width, front depth, back depth
SLICE_H = np.linspace(0, 23.5, 95)
_h = [0, .5, 1.5, 3, 5, 7.5, 10.5, 14, 17.5, 20.5, 22.5, 23.3, 23.5]
_s = [(6.6, .5, .5, 1.0), (6.0, 1.5, 1.5, 2.4), (4.7, 3.0, 3.1, 4.2), (3.0, 4.8, 5.0, 5.6), (1.4, 6.5, 6.8, 6.6), (.4, 7.7, 7.9, 8.0), (0, 8.4, 8.3, 9.3),
      (0, 8.7, 8.6, 10.2), (0, 8.3, 8.1, 9.8), (0, 6.5, 6.3, 7.7), (0, 3.7, 3.6, 4.4), (0, 1.5, 1.5, 1.8), (0, .05, .05, .05)]

def smooth(x, y, at):
    """Monotone-ish cubic through the points (finite-difference tangents)."""
    x, y = np.asarray(x, float), np.asarray(y, float); m = np.gradient(y, x); i = np.clip(np.searchsorted(x, at, "right") - 1, 0, len(x) - 2)
    h = x[i + 1] - x[i]; u = (at - x[i]) / h
    return (2*u**3 - 3*u**2 + 1) * y[i] + (u**3 - 2*u**2 + u) * h * m[i] + (3*u**2 - 2*u**3) * y[i + 1] + (u**3 - u**2) * h * m[i + 1]

SLICES = [np.maximum(smooth(_h, [r[i] for r in _s], SLICE_H), 0) for i in range(4)]

class Lyra:
    def __init__(self, mh):
        self.mh = mh
        base = np.load(os.path.join(mh, "3dobjs", "base.npz")); targets = np.load(os.path.join(mh, "targets.npz"))
        co = base["coord"].astype(float).copy()
        for name, amount in SHAPE.items():
            co[targets[f"targets/{name}.index"]] += targets[f"targets/{name}.vector"] * 1e-3 * amount
        skel = json.load(open(os.path.join(mh, "rigs", "default.mhskel")))
        self.raw_scale = HEIGHT / np.ptp(co[:BODY, 1])
        self.floor = co[:BODY, 1].min()
        self.src = co
        self.co = self.to_ours(co)
        self.joint = lambda b, end="head": V(self.co[skel["joints"][skel["bones"][b][end]]].mean(0))
        weights = json.load(open(os.path.join(mh, "rigs", "default_weights.mhw")))["weights"]
        self.bones = ["pelvis", "chest", "head"] + [f"{b}_{s}" for b in ("upperarm", "forearm", "hand", "thigh", "shin", "foot") for s in "lr"]
        self.bones += [f"{n}{c}_{k}" for n, chains in (("hair", HAIR), ("skirt", SKIRT)) for c in range(len(chains)) for k in range(len(chains[c]) - 1)]
        self.W = np.zeros((len(co), len(self.bones)))
        self.mhw = {}
        for bone, pairs in weights.items():
            idx = np.array([p[0] for p in pairs], int); w = np.array([p[1] for p in pairs], float)
            self.mhw[bone] = (idx, w)
            for ours, share in owner(bone).items(): np.add.at(self.W[:, self.bones.index(ours)], idx, w * share)
        self.W /= np.maximum(self.W.sum(1, keepdims=True), 1e-9)
        faces, uvs = base["fvert"], base["fuvs"]
        keep = (faces < BODY).all(1)
        self.faces, self.fuv, self.uv = faces[keep], uvs[keep], base["texco"]
        self.hands = {}
        for side in "LR": self.curl(side)

    def to_ours(self, co):
        c = co * self.raw_scale
        return np.stack([c[:, 2], c[:, 0], c[:, 1] - self.floor * self.raw_scale], 1)

    def curl(self, side):
        """Closes the fingers into a grip and records where a shaft sits in the fist."""
        J = lambda b, e="head": self.joint(f"{b}.{side}", e)
        wrist, knuckle = J("wrist"), J("finger3-1")
        f = (knuckle - wrist).normalized()
        g = J("finger2-1") - J("finger5-1"); g = (g - f * g.dot(f)).normalized()     # towards the thumb
        n = f.cross(g) if f.cross(g).z < 0 else g.cross(f)                            # palms face down at rest
        moved = {}
        for finger in range(1, 6):
            M = Matrix.Identity(4)
            for k, angle in enumerate((34, 38, 48) if finger == 1 else (62, 80, 48), 1):
                name = f"finger{finger}-{k}"; at = J(name); d = (J(name, "tail") - at).normalized()
                axis = d.cross(n).normalized() if finger == 1 else f.cross(n)
                M = M @ Matrix.Translation(at) @ Matrix.Rotation(np.radians(angle), 4, axis) @ Matrix.Translation(-at)
                moved[f"{name}.{side}"] = M.copy()
        shift = np.zeros_like(self.co)
        for bone, M in moved.items():
            idx, w = self.mhw[bone]; R = np.array(M)
            np.add.at(shift, idx, (self.co[idx] @ R[:3, :3].T + R[:3, 3] - self.co[idx]) * w[:, None])
        self.co += shift
        self.hands[side.lower()] = dict(grip=knuckle - f * 1.2 + n * 3.1, f=f, g=g)

    # ------------------------------------------------------------ parts
    def object(self, name, co, faces, uvs, W, mats, mat_index=None, smooth=True):
        me = bpy.data.meshes.new(name); me.from_pydata(co.tolist(), [], [list(dict.fromkeys(map(int, f))) for f in faces])
        layer = me.uv_layers.new(name="UVMap")
        flat = [uv for f, u in zip(faces, uvs) for i, uv in enumerate(u) if f[i] not in f[:i]]
        layer.data.foreach_set("uv", np.array(flat, np.float32).ravel())
        for m in mats: me.materials.append(material(m))
        if mat_index is not None: me.polygons.foreach_set("material_index", mat_index)
        me.polygons.foreach_set("use_smooth", [smooth] * len(me.polygons))
        o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o)
        for b, bone in enumerate(self.bones):
            ids = np.nonzero(W[:, b] > .004)[0]
            if len(ids):
                vg = o.vertex_groups.new(name=bone)
                for i in ids: vg.add([int(i)], float(W[i, b]), "REPLACE")
        return o

    def subset(self, mask):
        used = np.unique(self.faces[mask]); remap = np.full(len(self.co), -1); remap[used] = np.arange(len(used))
        return used, [[int(remap[v]) for v in f] for f in self.faces[mask].tolist()], self.uv[self.fuv[mask]]

    def normals(self):
        a, b, c, d = (self.co[self.faces[:, i]] for i in range(4))
        fn = np.cross(c - a, d - b); n = np.zeros_like(self.co)
        for i in range(4): np.add.at(n, self.faces[:, i], fn)
        return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)

    def shell(self, name, verts, offset, smooth, mats, cuts=(), paint=None, relax=None, tile=12, wrinkle=0.0, thick=.5):
        """A garment: the chosen part of the skin, pushed outwards, relaxed and wrinkled.
        cuts are (point, normal, where, trim): straight hems (trim) or seams for paint to follow."""
        mask = verts[self.faces].all(1); used, faces, uvs = self.subset(mask)
        o = self.object(name, (self.co + self.normals() * offset[:, None])[used], faces, uvs * tile, self.W[used], mats)
        bm = bmesh.new(); bm.from_mesh(o.data)
        for point, normal, where, trim in cuts:
            faces = [f for f in bm.faces if where(f.calc_center_median())]
            geom = faces + list({e for f in faces for e in f.edges}) + list({v for f in faces for v in f.verts})
            bmesh.ops.bisect_plane(bm, geom=geom, dist=.02, plane_co=point, plane_no=normal, clear_inner=trim)
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
        if paint:
            for f in bm.faces: f.material_index = paint(f.calc_center_median())
        for _ in range(60 if relax else 0):
            bmesh.ops.smooth_vert(bm, verts=[v for v in bm.verts if not v.is_boundary and relax(v.co)], factor=.5, use_axis_x=True, use_axis_z=True)
        for _ in range(smooth):
            bmesh.ops.smooth_vert(bm, verts=[v for v in bm.verts if not v.is_boundary], factor=.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
        for _ in range(3):  # even out the hem
            new = {}
            for v in bm.verts:
                if v.is_boundary:
                    near = [e.other_vert(v).co for e in v.link_edges if e.is_boundary]
                    new[v] = v.co * .5 + sum(near, V()) * (.5 / len(near))
            for v, c in new.items(): v.co = c
        bm.to_mesh(o.data); bm.free()
        s = o.modifiers.new("s", "SOLIDIFY"); s.thickness = thick; s.offset = -1; s.use_rim_only = True
        d = o.modifiers.new("d", "SUBSURF"); d.levels = 1; d.uv_smooth = "PRESERVE_CORNERS"
        bpy.context.view_layer.objects.active = o
        for m in ("s", "d"): bpy.ops.object.modifier_apply(modifier=m)
        me = o.data
        if wrinkle:
            for v in me.vertices:
                p = v.co
                fold = noise.noise(V((p.x * .09, p.y * .09, p.z * .30))) + .5 * noise.noise(V((p.x * .2, p.y * .2, p.z * .5)) + V((7, 3, 1)))
                v.co = p + v.normal * wrinkle * fold
        me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
        return o

    def fitted(self, folder, name, mat):
        """A MakeHuman accessory (.mhclo) wrapped onto the current body."""
        path = os.path.join(self.mh, folder, name, name); scale = [1, 1, 1]; rows = []; reading = False
        for line in open(path + ".mhclo"):
            t = line.split()
            if not t: continue
            if t[0][1:] == "_scale":
                axis = "xyz".index(t[0][0]); scale[axis] = abs(self.src[int(t[1]), axis] - self.src[int(t[2]), axis]) / float(t[3])
            elif t[0] == "verts": reading = True
            elif reading and t[0].isdigit(): rows.append([float(x) for x in t] if len(t) >= 9 else [float(t[0])] * 3 + [1, 0, 0, 0, 0, 0])
            elif reading: break
        R = np.array(rows); idx = R[:, :3].astype(int); w = R[:, 3:6]
        co = self.to_ours((self.src[idx] * w[..., None]).sum(1) + R[:, 6:9] * scale)
        W = np.clip((self.W[idx] * w[..., None]).sum(1), 0, None); W /= np.maximum(W.sum(1, keepdims=True), 1e-9)
        z = np.load(path + ".npz")
        return self.object(name, co, z["fvert"].tolist(), z["texco"][z["fuvs"]], W, [mat])

    # ------------------------------------------------------------ anime parts
    def grid(self, name, P, W, mat, uv=None, closed=True):
        """Smooth surface through rows of points. W: {bone: weight array} or one bone name."""
        P = np.asarray(P, float); rows, cols = P.shape[:2]
        span = cols if closed else cols - 1
        faces = [(i * cols + k, i * cols + (k + 1) % cols, (i + 1) * cols + (k + 1) % cols, (i + 1) * cols + k) for i in range(rows - 1) for k in range(span)]
        if uv is None: uv = np.stack(np.meshgrid(np.arange(cols + 1) / span, np.arange(rows) / (rows - 1)), 2)
        elif uv.shape[1] == cols: uv = np.concatenate([uv, uv[:, :1]], 1)
        uvs = [(uv[i, k], uv[i, k + 1], uv[i + 1, k + 1], uv[i + 1, k]) for i in range(rows - 1) for k in range(span)]
        full = np.zeros((rows * cols, len(self.bones)))
        for bone, w in ({W: 1.0} if isinstance(W, str) else W).items(): full[:, self.bones.index(bone)] = np.broadcast_to(w, (rows, cols)).ravel()
        return self.object(name, P.reshape(-1, 3), faces, uvs, full, [mat])

    def tidy(self, o):
        bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(o.data); bm.free(); return o

    def head_point(self, h, phi, out=0.0):
        """Anime head surface. h: cm above the chin, phi: 0 = front, +90 deg = her left."""
        cx, w, f, b = (np.interp(h, SLICE_H, col) for col in SLICES)
        c, s = np.cos(phi), np.sin(phi)
        x = cx + np.where(c > 0, f, b) * c; y = w * s
        x = x + .75 * np.exp(-((h - 7.0) / .8) ** 2 - (y / .75) ** 2) * (c > 0)              # tiny nose
        x = x - .35 * np.exp(-((h - 10.2) / 2.4) ** 2 - ((np.abs(y) - 3.9) / 2.2) ** 2) * (c > 0)  # soft eye sockets
        n = np.stack([c * w, s * np.where(c > 0, f, b), (h - 12) * .62], -1); n /= np.linalg.norm(n, axis=-1, keepdims=True) + 1e-9
        return np.stack([x + self.hx, y, h + self.chin], -1) + n * np.asarray(out)[..., None]

    def lock(self, name, path, half, thick, W, mat="Hair", v=(0, 1), facing=None):
        """One strand of hair: a lens-shaped tube along a smooth path, ending in a point."""
        path = np.asarray(path, float); n = len(path); t = np.linspace(0, 1, 17)
        k = np.linspace(0, 1, n); pts = np.stack([smooth(k, path[:, a], t) for a in range(3)], 1)
        d = np.gradient(pts, axis=0); d /= np.linalg.norm(d, axis=1, keepdims=True)
        out = pts - np.array([self.hx - .5, 0, 0]) if facing is None else np.broadcast_to(facing, pts.shape).astype(float)
        out = out * [1, 1, 0] + [1e-4, 0, 0]
        out[:, 2] = np.clip((pts[:, 2] - self.chin - 12) * .8, 0, 9)
        side = np.cross(d, out); side /= np.linalg.norm(side, axis=1, keepdims=True); up = np.cross(side, d)
        width = half * np.minimum(1, .45 + 2.4 * t) * np.clip((1 - t) / .42, 0, 1) ** .62 + .02
        a = np.linspace(0, 2 * np.pi, 7)[:-1]
        P = pts[:, None] + side[:, None] * (np.cos(a) * width[:, None])[..., None] + up[:, None] * (np.sin(a) * thick * (width / half)[:, None])[..., None]
        uv = np.stack(np.broadcast_arrays((np.cos(a) * .5 + .5)[None] * .3 + (crc32(name.encode()) % 7) * .1, (v[0] + (v[1] - v[0]) * t)[:, None]), 2)
        if callable(W): W = W(P)
        return self.tidy(self.grid(name, P, W, mat, uv))

    def hair(self):
        parts = []; deg = np.radians; H = lambda h, p, o: self.head_point(np.array(float(h)), np.array(deg(p)), o)
        phi = deg(np.linspace(0, 360, 49)[:-1]); a = np.abs((np.degrees(phi) + 180) % 360 - 180)
        line = np.interp(a, [0, 40, 62, 80, 110, 180], [17.5, 16.5, 12, 8, 4.5, 3.5])
        rows = np.linspace(0, 1, 18)[:, None]; h = line + (23.45 - line) * rows ** .8
        parts.append(self.tidy(self.grid("Cap", self.head_point(h, np.broadcast_to(phi, h.shape), .75), "head", "Hair",
                     np.stack([np.broadcast_to(phi / 2 / np.pi * 3, h.shape), .30 - .30 * (h - 3) / 21], 2))))
        falling = lambda P: chain_weights("hair", HAIR, P, "head", self)
        rng = np.random.default_rng(11)
        for layer, (count, out, low, half) in enumerate(((15, 2.3, 80, 3.9), (13, 1.3, 88, 3.9))):   # long back hair
            for i in range(count):
                p = 78 + 204 * (i + .5 * layer) / (count - 1 + layer * .5); s = np.sin(deg(p)); c = np.cos(deg(p))
                tip = low + 5 * rng.uniform(-1, 1) + 9 * abs(s); wave = rng.uniform(.6, 1.6) * (1 if i % 2 else -1)
                path = [H(22.6, p, out * .6), H(20, p, out), H(15.5, p, out + .3), H(10, p, out + .3)]
                x0, y0, _ = path[-1]; back = min(x0, -10.5 + 1.0 * layer - 1.5 * abs(c))
                for u in (.18, .4, .6, .8, 1.0):
                    q = min(u * 3.2, 1)
                    path.append((x0 + (back - x0) * q - 3.5 * u * u, y0 * (1 + .22 * u) + wave * np.sin(u * 7), self.chin + 9 - (self.chin + 9 - tip) * u))
                parts.append(self.lock(f"Back{layer}{i}", path, half * rng.uniform(.9, 1.1), 1.0, falling))
        for k in (1, -1):  # face-framing locks down to the chest
            for j, (p, low, half) in enumerate(((60, 118, 1.9), (70, 108, 2.3), (52, 141, 1.25))):
                x0, y0, _ = H(9, p * k, 1.6)
                front = 12.5 - 2.0 * j if j < 2 else x0
                path = [H(22.3, p * k * .8, .9), H(19, p * k * .95, 1.6), H(14, p * k, 1.9), (x0, y0, self.chin + 9)]
                for u in (.3, .6, 1.0): path.append((x0 + (front - x0) * u ** .8, y0 * (1 + .12 * u) + .7 * k * np.sin(u * 5), self.chin + 9 - (self.chin + 9 - low) * u))
                parts.append(self.lock(f"Side{k}{j}", path, half, .8, falling))
        for i, (p, tip, half) in enumerate(((-46, 9.2, 1.7), (-34, 11.6, 1.9), (-21, 12.6, 1.9), (-8, 11.9, 1.9), (5, 13.0, 1.7), (17, 12.0, 1.9), (30, 12.2, 1.9), (44, 9.4, 1.7))):
            bend = 5 * (-1) ** i
            path = [H(22.9, p * .7, .8), H(21, p * .85, 1.5), H(18, p, 1.9), H((18 + tip) / 2, p + bend * .5, 1.6), H(tip, p + bend, .9)]
            parts.append(self.lock(f"Bang{i}", path, half, .55, "head", v=(0, .42)))
        top = H(23.3, 180, .5)  # the little strand that never lies flat
        parts.append(self.lock("Ahoge", [top, top + [1, .5, 4], top + [4.5, 1.2, 6.2], top + [8, 1.5, 4.2]], .5, .28, "head", v=(0, .3)))
        return parts

    def bow(self, at, size, yaw, bone, mat, tails=1.0, gem=True):
        """Ribbon bow. It faces +X before being turned by yaw degrees."""
        parts = []; at = np.array(at, float); c, s = np.cos(np.radians(yaw)), np.sin(np.radians(yaw))
        place = lambda P: P @ np.array([[c, s, 0], [-s, c, 0], [0, 0, 1]]) + at
        a, b = np.meshgrid(np.linspace(0, 2 * np.pi, 17)[:-1], np.linspace(0, 1, 11))
        for k in (1, -1):
            open_ = .22 + .78 * np.sin(np.clip(b, 0, 1) * np.pi * .62) ** 1.2; end = np.sqrt(np.clip(1 - np.clip((b - .75) / .25, 0, 1) ** 2, 0, 1)) * .97 + .03
            P = np.stack([np.cos(a) * size * .26 * open_ * end + .1 * size, k * size * b * (1 + .06 * np.sin(a)), np.sin(a) * size * .55 * open_ * end * (1 + .06 * np.cos(a * 5)) + size * .16 * b], 2)
            parts.append(self.tidy(self.grid("Bow", place(P), bone, mat)))
            if tails:
                t = np.linspace(0, 1, 9)[:, None]; w = np.array([-1, 0, 1, 1, 0, -1]); th = np.array([0, 0, 0, 1, 1, 1])
                P = np.stack(np.broadcast_arrays(.12 * size * np.sin(t * 5) + .06 * size * th, k * size * (.12 + .5 * t) + w * size * (.10 + .14 * t), -size * tails * t - .12 * size * t * (1 - abs(w)) * -1.6), 2)
                parts.append(self.tidy(self.grid("Tail", place(P), bone, mat)))
        parts.append(self.ball(at + place(np.array([[.16 * size, 0, 0]]))[0] - at, size * np.array([.17, .17, .19]), bone, "Gold" if gem else mat))
        return parts

    def ball(self, at, size, bone, mat, n=10):
        a, b = np.meshgrid(np.linspace(0, 2 * np.pi, n + 1)[:-1], np.linspace(.02, np.pi - .02, n))
        return self.tidy(self.grid("Ball", np.stack([np.sin(b) * np.cos(a), np.sin(b) * np.sin(a), np.cos(b)], 2) * size + np.array(at), bone, mat))

    def around(self, p, q, rows, W, mat, pleats=0, depth=0.0, n=64):
        """Surface around the axis p->q; rows are (position along the axis, radius, ruffle)."""
        p, q = np.array(p), np.array(q); d = q - p; u = d / np.linalg.norm(d)
        e = np.cross(u, [1, 0, 0]); e /= np.linalg.norm(e); f = np.cross(u, e)
        a = np.linspace(0, 2 * np.pi, n + 1)[:-1]
        P = [p + d * t + ((r * (1 + ruff * depth * np.cos(a * pleats)))[:, None]) * (np.cos(a)[:, None] * e + np.sin(a)[:, None] * f) for t, r, ruff in rows]
        return self.tidy(self.grid("Around", P, W(np.array(P)) if callable(W) else W, mat))

    def skirt(self, rows, mat, pleats, depth, phase=0.0, n=144):
        """rows: (height, x radius, y radius, ruffle)."""
        a = np.linspace(0, 2 * np.pi, n + 1)[:-1]; P = []
        for z, rx, ry, ruff in rows:
            k = 1 + ruff * depth * np.cos(a * pleats + phase)
            P.append(np.stack([self.waist[0] + rx * k * np.cos(a), ry * k * np.sin(a), np.full(n, z) + ruff * depth * 6 * np.sin(a * pleats + phase)], 1))
        P = np.array(P); uv = np.stack(np.broadcast_arrays(np.linspace(0, 1, n)[None], np.linspace(0, 1, len(rows))[:, None]), 2)
        return self.tidy(self.grid("Skirt", P, chain_weights("skirt", SKIRT, P, "pelvis", self), mat, uv))

    def dress(self, torso):
        parts = []; S = self.shell; W = self.waist
        body = lambda p: abs(p.y) < 21; up = V((0, 0, 1)); neck = self.joint("neck01").z - .5
        near = lambda p: abs(p.y) < 6 and p.x > 0
        cuts = [(V((0, 0, W[2] - 2)), up, body, True), (V((0, 0, neck)), -up, body, True), (V((0, 0, W[2] + 3)), up, body, False)]
        cuts += [(V((0, y, 0)), V((0, 1, 0)), near, False) for y in (-3.6, -3.0, 3.0, 3.6)]
        for side, k in (("L", 1), ("R", -1)):
            p, q = self.joint(f"upperarm01.{side}"), self.joint(f"lowerarm01.{side}"); d = (q - p).normalized()
            cuts.append((p.lerp(q, .34), -d, lambda c, k=k: c.y * k > 13, True))
        def paint(p):
            if p.z < W[2] + 3: return 1
            y = abs(p.y)
            return 0 if p.x < 0 or y > 3.6 else (2 if y < 3.0 else 3)
        parts.append(S("Bodice", torso, np.full(len(self.co), 1.0), 16, ["Dress", "Sash", "White", "Gold"], cuts, paint,
                       relax=lambda p: abs(p.y) < 15 and p.x > 2 and 104 < p.z < neck - 6, tile=1, wrinkle=.12))
        # three layers: teal skirt with a gold line, white ruffle, petticoat
        w, hem = W[2], 54.0; rx, ry = W[1] - .6, W[3] + .1
        def rows(z0, z1, grow, ruff, n=9, tuck=0):
            return [(z0 + (z1 - z0) * t, rx - tuck + grow * t ** .72, ry - tuck + (grow - 3) * t ** .72, ruff * min(1, t * 2.2)) for t in np.linspace(0, 1, n)]
        parts += [self.skirt(rows(w, hem + 7, 24, 1), "Dress", 20, .055), self.skirt([(z, a + .25, b + .25, r) for z, a, b, r in rows(w, hem + 7, 24, 1)[-2:]], "Gold", 20, .055),
                  self.skirt(rows(w - 3, hem, 22, 1, tuck=1.6), "White", 36, .05, .8), self.skirt(rows(w - 3, hem + 3, 17.6, 1, tuck=1.6), "White", 28, .07, 2)]
        # collar and puff sleeves
        n = self.joint("neck01"); m = self.joint("neck03"); axis = (np.array(n) - [0, 0, 1], np.array(n) + (np.array(m) - np.array(n)))
        both = lambda P: {"chest": 1.0}
        r0 = 7.0
        parts += [self.around(*axis, [(.10, r0 + 4.2, 1), (.24, r0 + 2.2, .6), (.42, r0 - .1, 0), (.55, r0 - .6, 0)], both, "White", 14, .05),
                  self.around(*axis, [(.50, r0 - .75, 0), (.56, r0 - .35, 0), (.86, r0 - 1.0, 0), (.92, r0 - 1.35, 0)], {"chest": .55, "head": .45}, "Sash")]
        for side, s in (("L", "_l"), ("R", "_r")):
            p, q = self.joint(f"upperarm01.{side}"), self.joint(f"lowerarm01.{side}")
            top = lambda P: (lambda t: {"chest": 1 - t, "upperarm" + s: t})(np.clip(np.linspace(.35, 1.6, len(P)), 0, 1)[:, None])
            parts += [self.around(p, q, [(-.10, 4.6, 0), (-.02, 7.2, .6), (.12, 9.0, 1), (.28, 9.2, 1), (.42, 7.6, .8), (.50, 5.0, .2)], top, "Dress", 14, .05),
                      self.around(p, q, [(.48, 5.0, 0), (.50, 5.3, 0), (.545, 5.3, 0), (.565, 5.0, 0)], "upperarm" + s, "Gold"),
                      self.around(p, q, [(.54, 4.9, 0), (.60, 6.0, .7), (.66, 7.2, 1)], "upperarm" + s, "White", 16, .08)]
            e, h = self.joint(f"lowerarm01.{side}"), self.joint(f"wrist.{side}")
            parts += [self.around(e, h, [(.62, 5.6, 1), (.69, 4.5, .4), (.73, 3.7, 0), (.84, 3.2, 0), (.86, 2.9, 0)], "forearm" + s, "White", 14, .08),
                      self.around(e, h, [(.72, 3.7, 0), (.73, 4.0, 0), (.77, 3.8, 0), (.78, 3.4, 0)], "forearm" + s, "Sash")]
        parts += self.bow((self.front(neck - 6) + 1.6, 0, neck - 5.5), 6.2, 0, "chest", "Sash", 1.25)
        parts += self.bow((-W[1] - 1.0, 0, w + 2), 11.5, 180, "pelvis", "Sash", 1.9, gem=False)
        return parts

    def front(self, z):
        near = (np.abs(self.co[:BODY, 2] - z) < 1.5) & (np.abs(self.co[:BODY, 1]) < 3); return self.co[:BODY][near, 0].max()

    def build(self):
        c, B = self.co, self.bones.index
        def along(a, b, side):  # 0 at joint a, 1 at joint b
            p, q = np.array(self.joint(f"{a}.{side}")), np.array(self.joint(f"{b}.{side}")); d = q - p
            return (c - p) @ d / (d @ d)
        group = lambda *names: sum(self.W[:, B(n)] for n in names)
        limb = lambda a, b: np.where(c[:, 1] < 0, along(a, b, "R"), along(a, b, "L"))
        upper, thigh, shin = limb("upperarm01", "lowerarm01"), limb("upperleg01", "lowerleg01"), limb("lowerleg01", "foot")
        arms = group("upperarm_l", "upperarm_r", "forearm_l", "forearm_r", "hand_l", "hand_r")
        legs = group("thigh_l", "thigh_r", "shin_l", "shin_r", "foot_l", "foot_r"); z = c[:, 2]
        self.hx, self.chin = self.joint("neck03").x + 1.2, HEIGHT - 22.6
        band = (np.abs(z[:BODY] - 105) < 1.5) & (arms[:BODY] < .2); ring = c[:BODY][band]
        self.waist = (ring[:, 0].mean(), np.ptp(ring[:, 0]) / 2 + 1.0, 105.0, np.ptp(ring[:, 1]) / 2 + 1.0)

        torso = (z > 98) & (z < self.chin - 1) & ((arms < .5) | (upper < .46))
        shorts = (z < 107) & (z > 50) & (arms < .3) & (thigh < .42)
        boots = (legs > .5) & (shin > .40) & (shin < 1.02)
        socks = (legs > .3) & (thigh > .40) & (shin < .62)
        bare = (arms > .5) & (upper > .36)  # only her arms show skin; everything else is covered or modelled below
        gone = ~bare[self.faces].all(1)
        used, faces, uvs = self.subset(~gone)
        parts = [self.object("Skin", c[used], faces, uvs * 0 + .01, self.W[used], ["Skin"])]
        half = {"L": lambda p: p.y > 0, "R": lambda p: p.y < 0}; cut_socks, cut_boots = [], []
        for side in "LR":
            hip, knee, foot = (self.joint(f"{b}.{side}") for b in ("upperleg01", "lowerleg01", "foot"))
            cut_boots.append((knee.lerp(foot, .46), (foot - knee).normalized(), half[side], True))
        parts += [self.shell("Shorts", shorts, np.full(len(c), .5), 8, ["White"]),
                  self.shell("Socks", socks, np.full(len(c), .35), 4, ["White"]),
                  self.shell("Boots", boots, np.full(len(c), 1.0), 10, ["Boot"], cut_boots, wrinkle=.15),
                  self.fitted("clothes", "shoes03", "Boot")]
        for side, s in (("L", "_l"), ("R", "_r")):
            knee, foot = self.joint(f"lowerleg01.{side}"), self.joint(f"foot.{side}")
            parts += [self.around(knee, foot, [(.36, 8.4, 1), (.42, 7.4, .6), (.48, 6.9, 0)], "shin" + s, "White", 16, .07)]
            parts += self.bow(np.array(knee.lerp(foot, .52)) + [6.0, 0, 0], 3.0, 0, "shin" + s, "Sash", 1.1)
        # head, neck, face
        h = np.concatenate([np.linspace(0, 2, 9), np.linspace(2, 16, 57)[1:], np.linspace(16, 23.5, 16)[1:]])[:, None]
        phi = np.radians(np.linspace(-180, 180, 97)[:-1]); hh, pp = np.broadcast_arrays(h, phi)
        P = self.head_point(hh, pp); front = np.cos(pp) > .05
        uv = np.stack([np.where(front, P[..., 1] / 20 + .5, .02), np.where(front, (hh + 1) / 25, .02)], 2)
        n0, n1 = np.array(self.joint("neck01")), np.array([self.hx - 1.6, 0, self.chin + 7])
        parts += [self.tidy(self.grid("Head", P, "head", "Face", uv)),
                  self.around(n0, n1, [(.05, 5.6, 0), (.3, 4.7, 0), (.6, 4.5, 0), (1, 4.6, 0)], {"chest": np.linspace(.7, 0, 4)[:, None], "head": np.linspace(.3, 1, 4)[:, None]}, "Skin", n=24)]
        for k in (1, -1):
            e = self.head_point(np.array(8.6), np.array(np.radians(88 * k)), .3); parts.append(self.ball(e, (1.3, .8, 2.3), "head", "Skin"))
            t = self.head_point(np.array(19.0), np.array(np.radians(74 * k)), 2.4); parts += self.bow(t, 5.4, 74 * k, "head", "Sash", 1.7)
        return self.outline(parts + self.dress(torso) + self.hair())

    def outline(self, parts, width=.16):
        """Anime ink line: a slightly larger inside-out copy that only shows around the edges."""
        copies = []
        for o in parts:
            if o.name.startswith(("Head", "Shorts", "Ball")): continue  # hidden or too small to need ink
            q = o.copy(); q.data = o.data.copy(); bpy.context.scene.collection.objects.link(q)
            normals = [v.normal.copy() for v in q.data.vertices]
            for v, n in zip(q.data.vertices, normals): v.co += n * width
            q.data.flip_normals(); q.data.materials.clear(); q.data.materials.append(material("Ink"))
            q.data.polygons.foreach_set("material_index", [0] * len(q.data.polygons)); copies.append(q)
        return parts + copies

    def joints(self):
        J = lambda b, e="head": tuple(self.joint(b + ".L", e))
        mid = lambda b: (self.joint(b).x, 0, self.joint(b).z)
        hip = J("upperleg01")
        return dict(hip=hip, knee=J("lowerleg01"), ankle=J("foot"), toe=J("foot", "tail"), shoulder=J("upperarm01"), elbow=J("lowerarm01"),
                    wrist=J("wrist"), fist=tuple(self.hands["l"]["grip"]), pelvis=(hip[0], 0, hip[2] + 4), chest=mid("spine03"),
                    neck=mid("neck02"), crown=(mid("head")[0], 0, HEIGHT))
