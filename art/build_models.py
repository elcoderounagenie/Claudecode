"""Builds Lyra (with her scythe) and Stone Maw, animates them and exports FBX to Game/Art.

Run:  Blender -b --factory-startup -P art/build_models.py -- --only Lyra
Lyra's body then comes from art/lyra_base.fbx. To rebuild that body itself: pip install bpy pillow; MAKEHUMAN_DATA=<folder> python art/build_models.py
The data folder comes from Ubuntu's makehuman-data 1.1.1 package (see docs/credits.md).
Add  --only Lyra  (or StoneMaw) to build one of them, and  --preview DIR  to also render one contact image per animation.
Units are centimetres. X = forward, Y = character's left, Z = up.
"""
import math, os, random, sys
import bpy, bmesh
from mathutils import Euler, Matrix, Vector as V

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import looks
from looks import material
import lyra_base, lyra_detail
import lyra_cloth

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "Game", "Art")
FPS = 30

# ---------------------------------------------------------------- geometry
class Model:
    """One mesh; every part follows exactly one bone."""
    def __init__(self):
        self.verts, self.faces, self.mats, self.groups = [], [], [], {}
        self.slots = []

    def add(self, bone, mat, verts, faces):
        base = len(self.verts)
        self.verts += [tuple(v) for v in verts]
        self.groups.setdefault(bone, []).extend(range(base, len(self.verts)))
        if mat not in self.slots: self.slots.append(mat)
        for f in faces:
            self.faces.append([base + i for i in f])
            self.mats.append(self.slots.index(mat))

    def tube(self, bone, mat, points, radii, n=8, flat=1.0):
        """Closed tube through points. flat squeezes it front to back (vertical tubes)."""
        verts, faces = [], []
        for i, (p, r) in enumerate(zip(points, radii)):
            p = V(p)
            d = (V(points[min(i + 1, len(points) - 1)]) - V(points[max(i - 1, 0)])).normalized()
            side = d.cross(V((1, 0, 0)) if abs(d.x) < 0.9 else V((0, 0, 1))).normalized()
            up = side.cross(d)
            for k in range(n):
                a = 2 * math.pi * (k + 0.5) / n
                verts.append(p + side * math.cos(a) * r + up * math.sin(a) * r * flat)
        for i in range(len(points) - 1):
            for k in range(n):
                a, b = i * n + k, i * n + (k + 1) % n
                faces.append((a, b, b + n, a + n))
        faces += [tuple(range(n)), tuple(range(len(verts) - n, len(verts)))]
        self.add(bone, mat, verts, faces)

    def ball(self, bone, mat, centre, size, detail=1, jitter=0.0, seed=0):
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=detail, radius=1)
        rnd = random.Random(seed)
        size = V(size) if hasattr(size, "__len__") else V((size,) * 3)
        verts = [V(centre) + V(c * s for c, s in zip(v.co * (1 + rnd.uniform(-jitter, jitter)), size)) for v in bm.verts]
        faces = [[v.index for v in f.verts] for f in bm.faces]
        bm.free()
        self.add(bone, mat, verts, faces)

    def slab(self, bone, mat, outline, y, half):
        """Flat plate in the XZ plane, extruded along Y."""
        n = len(outline)
        verts = [V((x, y + s * half, z)) for s in (-1, 1) for x, z in outline]
        faces = [(i, i + 1, i + 2 + n - 1, i + n) for i in range(n - 1)] + [(n - 1, 0, n, 2 * n - 1)]
        self.add(bone, mat, verts, faces + [tuple(range(n)), tuple(range(n, 2 * n))])

    def build(self, name):
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(self.verts, [], self.faces)
        for s in self.slots: mesh.materials.append(material(s))
        mesh.polygons.foreach_set("material_index", self.mats)
        bm = bmesh.new(); bm.from_mesh(mesh)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(mesh); bm.free()
        uv = mesh.uv_layers.new(name="UVMap")
        for loop in mesh.loops:
            c = mesh.vertices[loop.vertex_index].co; uv.data[loop.index].uv = ((c.x + c.y) * .06, c.z * .06)
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.scene.collection.objects.link(obj)
        for bone, ids in self.groups.items():
            obj.vertex_groups.new(name=bone).add(ids, 1.0, "REPLACE")
        bpy.context.view_layer.objects.active = obj; obj.select_set(True)
        bpy.ops.object.shade_smooth_by_angle(angle=math.radians(35))
        return obj

def assemble(name, parts, rig):
    """Joins the parts into one skinned mesh."""
    for o in bpy.context.scene.objects: o.select_set(o in parts)
    bpy.context.view_layer.objects.active = parts[0]
    if len(parts) > 1: bpy.ops.object.join()
    obj = parts[0]; obj.name = obj.data.name = name
    t = obj.modifiers.new("t", "TRIANGULATE"); t.keep_custom_normals = True
    bpy.ops.object.modifier_apply(modifier="t")
    obj.parent = rig
    obj.modifiers.new("Armature", "ARMATURE").object = rig
    return obj

# ---------------------------------------------------------------- rigs
def joints(hip, knee, ankle, toe, shoulder, elbow, wrist, fist, pelvis, chest, neck, crown):
    j = dict(root=((0, 0, 0), (0, 0, 12), None), pelvis=(pelvis, chest, "root"),
             chest=(chest, neck, "pelvis"), head=(neck, crown, "chest"))
    for s, k in (("l", 1), ("r", -1)):
        f = lambda p: (p[0], p[1] * k, p[2])
        j.update({f"thigh_{s}": (f(hip), f(knee), "pelvis"), f"shin_{s}": (f(knee), f(ankle), f"thigh_{s}"),
                  f"foot_{s}": (f(ankle), f(toe), f"shin_{s}"), f"upperarm_{s}": (f(shoulder), f(elbow), "chest"),
                  f"forearm_{s}": (f(elbow), f(wrist), f"upperarm_{s}"), f"hand_{s}": (f(wrist), f(fist), f"forearm_{s}")})
    return j

if "MAKEHUMAN_DATA" in os.environ:
    from lyra_body import Lyra
    looks.make_lyra_textures(); BODY = Lyra(os.environ["MAKEHUMAN_DATA"])
else: BODY = lyra_base.Lyra()
LYRA = joints(**BODY.joints())
SCYTHE_REST = V((0, -60, 100))  # parked beside her in the rest pose
LYRA["scythe"] = (tuple(SCYTHE_REST), tuple(SCYTHE_REST + V((0, 0, 20))), "root")
LYRA["scythe_tip"] = (tuple(SCYTHE_REST + V((80, 0, 40))), tuple(SCYTHE_REST + V((80, 0, 50))), "scythe")
lyra_cloth.add_joints(LYRA)

MAW = joints(hip=(0, 58, 185), knee=(12, 66, 100), ankle=(-4, 70, 26), toe=(45, 72, 8), shoulder=(15, 125, 372),
             elbow=(0, 158, 245), wrist=(18, 168, 120), fist=(22, 170, 70), pelvis=(0, 0, 200), chest=(0, 0, 240),
             neck=(62, 0, 385), crown=(110, 0, 440))
MAW["jaw"] = ((85, 0, 375), (145, 0, 352), "head")

def make_rig(j):
    arm = bpy.data.armatures.new("Armature")
    rig = bpy.data.objects.new("Armature", arm)
    bpy.context.scene.collection.objects.link(rig)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode="EDIT")
    for name, (head, tail, parent) in j.items():
        b = arm.edit_bones.new(name); b.head, b.tail = head, tail
        if parent: b.parent = arm.edit_bones[parent]
    bpy.ops.object.mode_set(mode="OBJECT")
    return rig

def lyra_mesh():
    looks.make_cloth_textures(); parts = BODY.build(); body = parts[0]
    if len(parts) > 1:
        for o in bpy.context.scene.objects: o.select_set(o in parts)
        bpy.context.view_layer.objects.active = body; bpy.ops.object.join()
    m = Model(); lyra_detail.scythe(m, SCYTHE_REST); armour = Model(); cloth = lyra_detail.outfit(armour, body, LYRA)
    return [body, m.build("Scythe")] + lyra_detail.inked(armour.build("Armour")) + [q for o in cloth for q in (lyra_detail.inked(o) if o.name.startswith("Panel") else [o])]

def maw_mesh():
    m = Model()
    m.ball("pelvis", "StoneDark", (0, 0, 200), (62, 78, 50), 2, .10, 1)
    m.ball("chest", "Stone", (0, 0, 312), (92, 128, 98), 2, .09, 2)
    m.ball("chest", "StoneDark", (-38, 0, 372), (72, 104, 54), 2, .12, 3)
    m.ball("chest", "StoneDark", (62, 0, 306), (36, 50, 48), 1, .06, 4)
    m.ball("chest", "Core", (84, 0, 306), (24, 33, 33), 1)
    for i in range(5):  # back spikes
        z = 290 + i * 32
        m.tube("chest", "Horn", [(-70 + i * 8, 0, z), (-118 + i * 14, 0, z + 34 + i * 5)], [19, 1], 5)
    m.ball("head", "Stone", (104, 0, 412), (56, 54, 40), 2, .08, 5)
    m.ball("head", "StoneDark", (134, 0, 428), (30, 48, 13), 1, .08, 6)     # brow
    m.ball("jaw", "StoneDark", (122, 0, 364), (46, 46, 17), 1, .06, 7)
    m.ball("head", "Core", (112, 0, 384), (36, 34, 12), 1)                  # glowing throat
    for k in (1, -1):
        m.ball("head", "Core", (151, 23 * k, 413), (8, 10, 6))
        m.tube("head", "Horn", [(96, 40 * k, 432), (86, 86 * k, 452), (112, 112 * k, 486), (150, 104 * k, 512)], [21, 17, 11, 1], 6)
        for i in range(3):
            m.tube("head", "Horn", [(150 - i * 14, (12 + i * 12) * k, 394), (152 - i * 14, (12 + i * 12) * k, 374)], [6, .5], 4)
            m.tube("jaw", "Horn", [(152 - i * 14, (6 + i * 12) * k, 368), (154 - i * 14, (6 + i * 12) * k, 390)], [6, .5], 4)
    for s, k in (("l", 1), ("r", -1)):
        P = lambda *pts: [(x, y * k, z) for x, y, z in pts]
        m.ball(f"upperarm_{s}", "StoneDark", (12, 130 * k, 376), (58, 52, 54), 1, .12, 8)
        m.tube(f"upperarm_{s}", "Stone", P((12, 128, 365), (0, 158, 245)), [40, 33], 7)
        m.ball(f"forearm_{s}", "StoneDark", (0, 158 * k, 245), 38, 1, .10, 9)
        m.tube(f"forearm_{s}", "Stone", P((0, 158, 245), (8, 164, 180), (18, 168, 118)), [34, 48, 40], 7)
        m.tube(f"forearm_{s}", "Core", P((5, 162, 204), (7, 163, 196)), [46.5, 48], 7)
        m.ball(f"hand_{s}", "StoneDark", (22, 170 * k, 88), (50, 44, 46), 1, .08, 10)
        for i in range(3):
            y = (146 + i * 24) * k
            m.tube(f"hand_{s}", "Horn", [(52, y, 84), (72, y, 58), (66, y, 34)], [13, 10, 1], 5)
        m.tube(f"thigh_{s}", "Stone", P((0, 56, 196), (12, 66, 100)), [48, 36], 7)
        m.ball(f"shin_{s}", "StoneDark", (14, 66 * k, 102), 38, 1, .10, 11)
        m.tube(f"shin_{s}", "Stone", P((12, 66, 100), (-4, 70, 22)), [35, 41], 7)
        m.ball(f"foot_{s}", "StoneDark", (18, 71 * k, 20), (58, 44, 21), 1, .06, 12)
    import maw_body
    return [maw_body.build(m)]

# ---------------------------------------------------------------- posing
def rot(e):  # (roll right, pitch forward, yaw left) in degrees
    return Euler([math.radians(a) for a in e], "XYZ").to_matrix()

def frame(direction, pole):
    d = V(direction).normalized()
    h = d.cross(V(pole)).normalized()
    return Matrix((d, h, d.cross(h))).transposed()

def place(rest, new, r):
    return Matrix.Translation(new) @ r.to_4x4() @ Matrix.Translation(-V(rest))

class Solver:
    """Turns a small set of controls into one rigid transform per bone."""
    def __init__(self, j): self.j, self.miss = j, 0.0
    def h(self, b): return V(self.j[b][0])

    def home(self, s, k):
        """Where a hanging hand is. Lyra's rest pose has her arms out, Stone Maw's does not."""
        if "jaw" in self.j: return self.h(f"hand_{s}")
        a, b, c = (self.h(f"{n}_{s}") for n in ("upperarm", "forearm", "hand"))
        return a + V((4, 15 * k, -.94 * ((b - a).length + (c - b).length)))

    def grip(self, D, s, hand, pole, target, shaft):
        """Wraps the hand around the shaft, then finds the wrist and the arm behind it."""
        H = BODY.hands[s]; f0, g0 = H["f"], H["g"]
        rest = Matrix((f0, g0, f0.cross(g0))).transposed()
        wrist = target - (target - D["chest"] @ self.h(f"upperarm_{s}")).normalized() * 9
        for _ in range(6):
            self.limb(D, f"upperarm_{s}", f"forearm_{s}", f"hand_{s}", "chest", wrist, pole, (-1, 0, 0))
            carried = D[f"forearm_{s}"].to_3x3()
            f = carried @ f0; f = (f - shaft * f.dot(shaft)).normalized()
            turn = (Matrix((f, shaft, f.cross(shaft))).transposed() @ rest.transposed() @ carried.transposed()).to_quaternion()
            if turn.w < 0: turn.negate()
            if turn.angle > 1.05: turn = Matrix.Rotation(1.05, 3, turn.axis).to_quaternion()   # wrists only bend so far
            R = turn.to_matrix() @ carried
            wrist = wrist.lerp(target - R @ (H["grip"] - self.h(f"hand_{s}")), .7)
        return R

    def limb(self, D, upper, lower, end, parent, target, pole, rest_pole):
        a0, b0, c0 = self.h(upper), self.h(lower), self.h(end)
        a = D[parent] @ a0
        l1, l2 = (b0 - a0).length, (c0 - b0).length
        d = target - a
        dist = max(min(d.length, (l1 + l2) * 0.998), abs(l1 - l2) * 1.05)
        self.miss = max(self.miss, abs(d.length - dist)); self.last = abs(d.length - dist)
        n = d.normalized()
        bend = (pole - n * pole.dot(n)).normalized()
        x = (l1 * l1 - l2 * l2 + dist * dist) / (2 * dist)
        b = a + n * x + bend * math.sqrt(max(l1 * l1 - x * x, 0))
        c = a + n * dist
        # bend itself (never parallel to a segment) keeps a stable hinge axis
        hinge = n.cross(bend)
        def seg(p0, p1, q0, q1):
            r0 = (p1 - p0).normalized(); hr = (c0 - a0).cross(V(rest_pole)); hr = (hr - r0 * hr.dot(r0)).normalized()
            r1 = (q1 - q0).normalized(); hn = (hinge - r1 * hinge.dot(r1)).normalized()
            R0 = Matrix((r0, hr, r0.cross(hr))).transposed(); R1 = Matrix((r1, hn, r1.cross(hn))).transposed()
            return place(p0, q0, R1 @ R0.transposed())
        D[upper], D[lower] = seg(a0, b0, a, b), seg(b0, c0, b, c)
        return c

    def above_floor(self, D):
        """Lifts the scythe just enough that no end of it is under the floor."""
        ends = [SCYTHE_REST + V(p) for p in lyra_detail.ENDS]
        return Matrix.Translation((0, 0, max(0, 1 - min((D @ p).z for p in ends)))) @ D

    def solve(self, c):
        D = {"root": Matrix.Identity(4)}
        D["pelvis"] = place(self.h("pelvis"), self.h("pelvis") + V(c["pelvis"]), rot(c["pelvis_r"]))
        D["chest"] = D["pelvis"] @ place(self.h("chest"), self.h("chest"), rot(c["chest_r"]))
        D["head"] = D["chest"] @ place(self.h("head"), self.h("head"), rot(c["head_r"]))
        if "jaw" in self.j:
            D["jaw"] = D["head"] @ place(self.h("jaw"), self.h("jaw"), rot((0, c["jaw"][0], 0)))
        grips = {}
        if "scythe" in self.j:  # position and axes are given in chest space
            z = V(c["shaft"]).normalized(); x = V(c["blade"]); x = (x - z * x.dot(z)).normalized()
            local = place(SCYTHE_REST, V(c["scythe"]), Matrix((x, z.cross(x), z)).transposed())
            D["scythe"] = self.above_floor(D["chest"] @ local)
            D["scythe_tip"] = D["scythe"]
            for s, along, w in (("r", c["hold"][0], c["grip"][0]), ("l", c["hold"][1], c["grip"][-1])):
                grips[s] = (min(max(w, 0), 1), D["scythe"] @ (SCYTHE_REST + V((0, 0, along))))
        for s, k in (("l", 1), ("r", -1)):
            foot = self.h(f"foot_{s}") + V(c[f"foot_{s}"])
            hip_yaw = D["pelvis"].to_3x3() @ V((1, 0.12 * k, 0))
            ankle = self.limb(D, f"thigh_{s}", f"shin_{s}", f"foot_{s}", "pelvis", foot, hip_yaw, (1, 0, 0))
            D[f"foot_{s}"] = place(self.h(f"foot_{s}"), ankle, rot((0, c[f"foot_{s}_r"][0], c[f"foot_{s}_r"][1])))
            hand = D["chest"] @ (self.home(s, k) + V(c[f"hand_{s}"]))
            if "jaw" in self.j: hand.z = max(hand.z, 75)  # stone fists rest on the floor
            pole = D["chest"].to_3x3() @ V((-1, 0.7 * k, -0.6))
            R = None
            if s in grips and grips[s][0] > .001:
                R = self.grip(D, s, hand, pole, grips[s][1], (D["scythe"].to_3x3() @ V((0, 0, 1))).normalized())
                free, hand = hand, grips[s][1] - R @ (BODY.hands[s]["grip"] - self.h(f"hand_{s}")); hand = free.lerp(hand, grips[s][0])
            wrist = self.limb(D, f"upperarm_{s}", f"forearm_{s}", f"hand_{s}", "chest", hand, pole, (-1, 0, 0))
            D[f"hand_{s}"] = place(self.h(f"hand_{s}"), wrist, D[f"forearm_{s}"].to_3x3().to_quaternion().slerp(R.to_quaternion(), grips[s][0]).to_matrix() if R else D[f"forearm_{s}"].to_3x3())
        return D


BASE = dict(pelvis=(0, 0, 0), pelvis_r=(0, 0, 0), chest_r=(0, 0, 0), head_r=(0, 0, 0), jaw=(0,),
            foot_l=(0, 0, 0), foot_r=(0, 0, 0), foot_l_r=(0, 0), foot_r_r=(0, 0), hand_l=(0, 0, 0), hand_r=(0, 0, 0))

def sample(keys, t):
    """Smooth, overshoot-free interpolation between key poses."""
    times = [k[0] for k in keys]
    i = max(0, min(len(keys) - 2, sum(1 for x in times if x <= t) - 1))
    h = times[i + 1] - times[i]; u = (t - times[i]) / h
    out = {}
    for name in keys[0][1]:
        vals = []
        for n in range(len(keys[0][1][name])):
            y = lambda k: keys[k][1][name][n]
            def slope(k):
                if k == 0 or k == len(keys) - 1: return 0
                a = (y(k) - y(k - 1)) / (times[k] - times[k - 1]); b = (y(k + 1) - y(k)) / (times[k + 1] - times[k])
                return 0 if a * b <= 0 else 2 * a * b / (a + b)
            u2, u3 = u * u, u * u * u
            vals.append((2*u3 - 3*u2 + 1) * y(i) + (u3 - 2*u2 + u) * h * slope(i) + (3*u2 - 2*u3) * y(i + 1) + (u3 - u2) * h * slope(i + 1))
        out[name] = vals
    return out

def keyed(base, *keys):
    """Each key changes only what it names; everything else carries over."""
    full, cur = [], dict(base)
    for t, change in keys:
        cur = {**cur, **change}; full.append((t, cur))
    return full[-1][0], lambda t: sample(full, t)

# ---------------------------------------------------------------- Lyra animations
BACK = dict(scythe=(-17, 2, 122), shaft=(-0.05, -0.62, 0.78), blade=(0, 0.78, 0.62), grip=(0,), hold=(14, -30),
            hand_l=(6, 2, 2), hand_r=(6, -2, 2))
READY = dict(scythe=(30, 2, 112), shaft=(-0.02, -0.70, 0.71), blade=(0.9, 0.1, -0.3), grip=(1,), hold=(16, -20),
             pelvis=(0, 0, -7), pelvis_r=(0, 4, -12), chest_r=(0, 6, -8), head_r=(0, -6, 18),
             foot_l=(18, 2, 0), foot_r=(-18, -4, 0), foot_l_r=(0, 5), foot_r_r=(0, -35))
L_BACK, L_READY = {**BASE, **BACK}, {**BASE, **READY}

def run_cycle(base, length, stride, lift, bob, lean, arms):
    """One full stride. Feet are on the ground for half of it."""
    def at(t):
        c = {k: list(v) for k, v in base.items()}
        p = 2 * math.pi * t / length
        for s, off in (("l", 0.0), ("r", math.pi)):
            q = (p + off) % (2 * math.pi)
            if q < math.pi: x, z, pitch = stride * math.cos(q), 0, 22 * max(0, (q / math.pi - 0.6) / 0.4)
            else:
                x, z = stride * math.cos(q), lift * math.sin(q - math.pi) ** 1.0
                pitch = 22 + 38 * math.sin((q - math.pi)) if q < 1.5 * math.pi else 60 * (1 - (q - 1.5 * math.pi) / (0.5 * math.pi)) - 0
            c[f"foot_{s}"] = [x - stride * 0.25, 0, z + pitch * 0.12]
            c[f"foot_{s}_r"] = [pitch, 0]
            swing = -math.cos(p + off)
            c[f"hand_{s}"] = [base[f"hand_{s}"][i] + d for i, d in enumerate((arms * (0.35 + swing), 0, arms * (0.55 + 0.35 * swing)))]
        c["pelvis"] = [0, 0, base["pelvis"][2] - bob * (1 + math.cos(2 * p)) / 2 - bob * 0.6]
        c["pelvis_r"] = [0, lean * 0.4, -9 * math.cos(p)]
        c["chest_r"] = [0, lean * 0.6, 16 * math.cos(p)]
        c["head_r"] = [0, -lean * 0.8, -7 * math.cos(p)]
        return c
    return length, at

def lyra_combat_run():
    n, legs = run_cycle(L_BACK, 18, 34, 26, 6, 18, 0)
    def at(t):
        c = legs(t)
        for k in ("scythe", "shaft", "blade", "grip", "hold"): c[k] = list(READY[k])
        c["scythe"][2] += 2 * math.cos(4 * math.pi * t / n)
        c["chest_r"][2] *= 0.35
        return c
    return n, at

def swing(centre, direction, blade, **more): return dict(scythe=centre, shaft=direction, blade=blade, **more)

LYRA_ANIMS = {
    "Idle": keyed(L_BACK, (0, {}), (28, dict(pelvis=(0, 2.4, -1.6), pelvis_r=(2.5, 0, 3), chest_r=(-3, 2, 2), head_r=(3, 2, 10), hand_l=(7, 4, 3), hand_r=(5, -3, 3))),
                  (50, dict(pelvis=(0, 1.6, -.6), chest_r=(-2, 0, -2), head_r=(-2, -3, -12))), (74, dict(pelvis=(0, -2.0, -1.6), pelvis_r=(-2.5, 0, -3), chest_r=(3, 2, -2), head_r=(-4, 1, -4), hand_l=(5, 3, 3), hand_r=(7, -4, 4))),
                  (100, {k: L_BACK[k] for k in ("pelvis", "pelvis_r", "chest_r", "head_r", "hand_l", "hand_r")})),
    "Run": run_cycle(L_BACK, 18, 34, 26, 6, 18, 17),
    "CombatIdle": keyed(L_READY, (0, {}), (16, dict(pelvis=(2, 1, -9.5), chest_r=(1, 9, -6), head_r=(0, -8, 16), scythe=(30, 3, 110), shaft=(0.03, -0.72, 0.69))),
                        (32, dict(pelvis=(-1, -1, -8), chest_r=(-1, 6, -11), head_r=(0, -6, 21), scythe=(29, 1, 113), shaft=(-0.06, -0.68, 0.73))),
                        (48, {k: L_READY[k] for k in ("pelvis", "chest_r", "head_r", "scythe", "shaft")})),
    "CombatRun": lyra_combat_run(),
    # 1: sweep right to left
    "Attack1": keyed(L_READY, (0, {}),
        (5, swing((16, -20, 122), (0.05, -1, 0.15), (0.9, 0.1, 0.1), chest_r=(0, 4, -48), pelvis_r=(0, 4, -28), head_r=(0, -4, 60))),
        (8, swing((30, -10, 118), (0.75, -0.7, 0.0), (0.6, 0.8, 0), chest_r=(0, 12, -5), pelvis_r=(0, 8, 0), head_r=(0, -8, 5), foot_r=(6, -4, 0), foot_l=(32, 4, 0), pelvis=(14, 0, -16))),
        (11, swing((22, 2, 114), (0.8, 0.6, -0.05), (-0.5, 0.85, 0), chest_r=(0, 10, 42), pelvis_r=(0, 6, 22), head_r=(0, -6, -45), pelvis=(19, 0, -17))),
        (13, dict(chest_r=(4, 11, 56), pelvis_r=(0, 6, 27))), (16, dict(chest_r=(2, 8, 50), pelvis=(16, 0, -14))), (24, READY)),
    # 2: sweep back left to right
    "Attack2": keyed(L_READY, (0, {}),
        (5, swing((20, 9, 122), (0.45, 0.85, 0.15), (0.85, -0.5, 0), chest_r=(0, 4, 48), pelvis_r=(0, 4, 20), head_r=(0, -4, -45), foot_r=(4, -4, 0), pelvis=(-4, 0, -11))),
        (8, swing((30, 4, 120), (0.95, 0.15, 0.1), (0.15, -0.95, 0), chest_r=(0, 12, 8), pelvis_r=(0, 8, 0), head_r=(0, -8, -8), pelvis=(15, 0, -15), foot_r=(26, -6, 0))),
        (11, swing((28, -8, 118), (0.6, -0.8, 0.12), (-0.8, -0.6, 0), chest_r=(0, 8, -46), pelvis_r=(0, 6, -28), head_r=(0, -6, 60))),
        (13, dict(chest_r=(-4, 9, -56), pelvis_r=(0, 6, -33))), (16, dict(chest_r=(-2, 6, -50), pelvis=(12, 0, -13))), (24, READY)),
    # 3: full spin
    "Attack3": keyed(L_READY, (0, {}),
        (6, swing((18, -18, 124), (0.2, -0.95, 0.1), (0.95, 0.2, 0), chest_r=(0, 4, -45), pelvis_r=(0, 4, -40), head_r=(0, -4, 50), pelvis=(0, 0, -14))),
        (10, swing((29, -4, 118), (0.9, -0.4, 0), (0.4, 0.9, 0), chest_r=(0, 8, 0), pelvis_r=(0, 6, 110), head_r=(0, -4, 20), pelvis=(8, 0, 6), foot_l=(-4, -14, 14), foot_r=(8, 14, 16), foot_l_r=(20, 110), foot_r_r=(20, 110))),
        (14, dict(pelvis_r=(0, 6, 250), chest_r=(0, 10, 20), foot_l=(-6, -20, 12), foot_r=(6, 20, 10), foot_l_r=(20, 250), foot_r_r=(20, 250))),
        (18, swing((21, 2, 112), (0.85, 0.5, -0.15), (-0.5, 0.85, 0), pelvis_r=(0, 8, 375), chest_r=(0, 14, 38), head_r=(0, -8, -35), pelvis=(8, 0, -18), foot_l=(24, 4, 0), foot_r=(-22, -6, 0), foot_l_r=(0, 365), foot_r_r=(0, 325))),
        (20, dict(chest_r=(5, 18, 47), pelvis=(12, 0, -24))), (25, dict(chest_r=(0, 12, 43), pelvis=(8, 0, -17))),
        (32, {**READY, "pelvis_r": (0, 4, 348), "foot_l_r": (0, 365), "foot_r_r": (0, 325)})),
    # right button: slow overhead chop
    "Heavy": keyed(L_READY, (0, {}),
        (16, swing((14, -4, 146), (-0.55, -0.15, 0.85), (0.8, 0, 0.55), hold=(4, -30), chest_r=(0, -18, -10), pelvis_r=(0, -6, -10), head_r=(0, 12, 14), pelvis=(-8, 0, -3), foot_l=(10, 2, 8), foot_l_r=(-10, 5))),
        (22, dict(chest_r=(0, -26, -12), pelvis=(-14, 0, -2), foot_r_r=(12, -35))),
        (25, swing((31, 0, 138), (0.75, 0, 0.66), (0.66, 0, -0.75), chest_r=(0, 8, 0), pelvis_r=(0, 8, 0), head_r=(0, -4, 0), pelvis=(8, 0, -8), foot_l=(28, 2, 0), foot_l_r=(0, 5))),
        (28, swing((30, 0, 116), (0.91, 0, 0.42), (0.42, 0, -0.91), chest_r=(0, 30, 0), pelvis_r=(0, 14, 0), head_r=(0, -28, 0), pelvis=(14, 0, -24), foot_r_r=(18, -20), foot_r=(-20, -4, 3))),
        (30, dict(chest_r=(0, 38, 0), pelvis=(17, 0, -30))), (33, dict(chest_r=(0, 32, 0), pelvis=(14, 0, -25))), (38, dict(chest_r=(0, 34, 0))), (50, READY)),
    # knocked back for a moment
    "Hurt": keyed(L_READY, (0, {}), (3, dict(pelvis=(-13, 0, -13), pelvis_r=(0, -10, -4), chest_r=(6, -20, 14), head_r=(4, 18, -10), foot_r=(-30, -6, 0), scythe=(27, 4, 108))),
        (6, dict(chest_r=(3, 14, 4), head_r=(0, 12, 0), pelvis=(-10, 0, -18))), (14, READY)),
    # drops to her knees and sinks against the scythe
    "Death": keyed(L_READY, (0, {}), (6, dict(pelvis=(-10, 0, -12), pelvis_r=(0, -8, 0), chest_r=(5, -18, 8), head_r=(0, 20, 0))),
        (20, swing((33, -6, 116), (0.10, -0.12, 0.99), (0.9, -0.4, 0.0), hold=(20, 4), pelvis=(-4, 0, -43), pelvis_r=(0, 6, 0), chest_r=(0, 14, 0), head_r=(0, 16, 0), foot_l=(-34, 2, 6), foot_r=(-38, -2, 6), foot_l_r=(75, 0), foot_r_r=(75, 0))),
        (26, dict(pelvis=(-4, 0, -46), chest_r=(0, 24, 0), head_r=(0, 24, 0))), (44, dict(chest_r=(4, 27, 6), head_r=(6, 28, 6), pelvis=(-6, 0, -47))), (60, dict(chest_r=(4, 26, 6)))),
    # plants the scythe beside her and looks up
    "Victory": keyed({**L_READY, "grip": (1, 1)}, (0, {}),
        (12, swing((26, -8, 132), (0.1, -0.5, 0.86), (0.9, 0.2, 0.0), pelvis=(0, 0, -10), chest_r=(0, -8, -14), head_r=(0, 4, 10))),
        (24, swing((18, -40, 100), (0.0, -0.05, 1), (0.75, -0.65, 0), hold=(26, 4), grip=(1, 0), pelvis=(0, 3, -2), pelvis_r=(3, 0, 6), chest_r=(-3, -2, 4), head_r=(0, -2, -4), foot_l=(6, 3, 0), foot_r=(-4, -3, 0), foot_r_r=(0, -20), hand_l=(10, 6, 14))),
        (40, dict(head_r=(4, -10, 8), chest_r=(-3, -5, 4))), (70, dict(chest_r=(-2, -2, 3), head_r=(3, -7, 6)))),
    # low forward dash; the game moves her
    "Dodge": keyed(L_READY, (0, {}),
        (5, swing((16, -4, 116), (-0.55, -0.45, 0.7), (-0.5, 0.2, 0.3), pelvis=(10, 0, -27), pelvis_r=(0, 24, 10), chest_r=(0, 30, 12), head_r=(0, -42, -18), foot_l=(46, 2, 4), foot_r=(-48, -4, 12), foot_l_r=(-8, 0), foot_r_r=(55, 0))),
        (11, dict(pelvis=(14, 0, -30), foot_l=(42, 2, 0), foot_l_r=(0, 0))), (18, READY)),
}

for name, speed in (("Run", 1), ("CombatRun", 1), ("Idle", .1), ("CombatIdle", .1), ("Dodge", .8), ("Victory", .15)): LYRA_ANIMS[name] = (*LYRA_ANIMS[name], speed)
LOOPS = [LYRA_ANIMS[n] for n in ("Idle", "Run", "CombatIdle", "CombatRun")]

# ---------------------------------------------------------------- Stone Maw animations
M = {**BASE, "pelvis": (0, 0, -14), "chest_r": (0, 10, 0), "head_r": (0, -8, 0), "hand_l": (30, 0, 25), "hand_r": (30, 0, 25),
     "foot_l": (10, 6, 0), "foot_r": (-10, -6, 0)}

def maw_walk():
    n, legs = run_cycle(M, 36, 55, 34, 10, 12, 45)
    def at(t):
        c = legs(t); s = math.sin(2 * math.pi * t / n)
        c["pelvis_r"][0] = 4 * s; c["chest_r"][0] = -3 * s
        for k in ("foot_l_r", "foot_r_r"): c[k][0] *= 0.4
        return c
    return n, at

MAW_ANIMS = {
    "Idle": keyed(M, (0, {}), (45, dict(pelvis=(0, 0, -20), chest_r=(0, 14, 0), jaw=(8,), hand_l=(34, 0, 18), hand_r=(34, 0, 18))),
                  (90, {k: M[k] for k in ("pelvis", "chest_r", "jaw", "hand_l", "hand_r")})),
    "Walk": maw_walk(),
    "PawStrike": keyed(M, (0, {}),
        (18, dict(hand_r=(-40, -90, 250), chest_r=(6, 0, -42), pelvis_r=(0, 0, -14), head_r=(0, -4, 44), jaw=(22,), pelvis=(-20, 0, -14))),
        (22, dict(hand_r=(150, -30, 150), chest_r=(0, 16, 0), pelvis_r=(0, 6, 0), head_r=(0, -10, 0), pelvis=(20, 0, -26))),
        (26, dict(hand_r=(175, 170, 30), chest_r=(-4, 24, 42), pelvis_r=(0, 8, 14), head_r=(0, -14, -36), jaw=(8,), pelvis=(32, 0, -36), foot_r=(30, -6, 0))),
        (33, dict(chest_r=(-4, 26, 46))), (48, M)),
    # long wind-up so the player can read it
    "GroundSlam": keyed(M, (0, {}),
        (24, dict(hand_l=(60, -70, 420), hand_r=(60, 70, 420), chest_r=(0, -20, 0), pelvis_r=(0, -8, 0), head_r=(0, 8, 0), pelvis=(-24, 0, 0), jaw=(30,))),
        (40, dict(chest_r=(0, -26, 0), pelvis=(-30, 0, 4))),
        (45, dict(hand_l=(190, -95, -20), hand_r=(190, 95, -20), chest_r=(0, 40, 0), pelvis_r=(0, 22, 0), head_r=(0, -40, 0), pelvis=(10, 0, -72), jaw=(12,))),
        (58, dict(chest_r=(0, 42, 0))), (75, M)),
    # crouch, then a horns-first charge; the game moves it
    "Dash": keyed(M, (0, {}),
        (20, dict(pelvis=(-45, 0, -62), pelvis_r=(0, 18, 0), chest_r=(0, 22, 0), head_r=(0, 0, 0), hand_l=(80, 20, 40), hand_r=(80, -20, 40), foot_r=(-50, -10, 0), jaw=(20,))),
        (25, dict(pelvis=(60, 0, -40), pelvis_r=(0, 32, 0), chest_r=(0, 26, 0), head_r=(0, 4, 0), hand_l=(-130, 30, 60), hand_r=(-130, -30, 60), foot_l=(90, 6, 20), foot_r=(-90, -10, 14), foot_r_r=(30, 0))),
        (32, dict(foot_l=(-60, 6, 14), foot_r=(100, -6, 20), foot_l_r=(30, 0), foot_r_r=(0, 0))),
        (39, dict(foot_l=(90, 6, 10), foot_r=(-60, -6, 8), foot_l_r=(0, 0))), (54, {**M, "foot_r_r": (0, 0)})),
    "Death": keyed(M, (0, {}),
        (12, dict(chest_r=(8, -22, 12), head_r=(0, -20, 0), pelvis=(-30, 0, -10), jaw=(35,), hand_l=(-20, 60, 160), hand_r=(-20, -60, 120))),
        (32, dict(pelvis=(10, 0, -112), pelvis_r=(0, 12, 0), chest_r=(0, 24, 0), head_r=(0, 10, 0), hand_l=(80, 20, 60), hand_r=(80, -20, 60), foot_l=(-70, 14, 4), foot_r=(-80, -14, 4), foot_l_r=(55, 0), foot_r_r=(55, 0))),
        (50, dict(pelvis=(40, 0, -128), pelvis_r=(6, 42, 0), chest_r=(4, 34, 6), head_r=(0, 6, 10), jaw=(15,), hand_l=(170, 40, 160), hand_r=(120, -60, 150))),
        (70, dict(jaw=(24,)))),
}

# ---------------------------------------------------------------- export
def bake(rig, solver, anim):
    length, at = anim[:2]
    rig.animation_data_clear()
    rest = {b.name: b.matrix_local.copy() for b in rig.data.bones}
    prev = {}; poses = [solver.solve(at(f)) for f in range(length + 1)]
    if "scythe" in solver.j:
        cloth = lyra_cloth.Cloth(solver); loop = anim in LOOPS; wind = anim[2] if len(anim) > 2 else 0
        for D in (poses[:-1] * (3 if length < 30 else 1) if loop else poses[:1] * 20): cloth.step(dict(D), wind if loop else 0)
        for f, D in enumerate(poses): cloth.step(D, wind, 1 if loop else min(1, (length - f) / 9))
        if loop:  # close the loop exactly
            for b in solver.j:
                if b.startswith(("hair", "skirt")): poses[-1][b] = poses[0][b]
    for f, D in enumerate(poses):
        for pb in rig.pose.bones:
            up = D[pb.parent.name] if pb.parent else Matrix.Identity(4)
            loc, q, _ = (rest[pb.name].inverted() @ up.inverted() @ D[pb.name] @ rest[pb.name]).decompose()
            if pb.name in prev: q.make_compatible(prev[pb.name])
            prev[pb.name] = q.copy()
            pb.location, pb.rotation_quaternion = loc, q
            pb.keyframe_insert("location", frame=f); pb.keyframe_insert("rotation_quaternion", frame=f)
    bpy.context.scene.frame_start, bpy.context.scene.frame_end = 0, length

def export(path, objs, anim):
    for o in bpy.context.scene.objects: o.select_set(o in objs)
    bpy.ops.export_scene.fbx(filepath=path, use_selection=True, object_types={"ARMATURE", "MESH"}, add_leaf_bones=False,
        mesh_smooth_type="FACE", bake_anim=anim, bake_anim_use_all_actions=False, bake_anim_use_nla_strips=False,
        bake_anim_simplify_factor=0.0)

def preview(name, length, size, out):
    """Side-by-side Cycles frames, joined into one image."""
    import numpy as np
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"; sc.cycles.samples = 12; sc.cycles.use_denoising = False
    sc.render.resolution_x = sc.render.resolution_y = 260
    if not sc.camera:
        cam = bpy.data.objects.new("Cam", bpy.data.cameras.new("Cam")); sc.collection.objects.link(cam); sc.camera = cam
        sun = bpy.data.objects.new("Sun", bpy.data.lights.new("Sun", "SUN")); sc.collection.objects.link(sun)
        sun.data.energy = 3.5; sun.rotation_euler = (0.7, 0.5, 0.3)
        sc.world = sc.world or bpy.data.worlds.new("W"); sc.world.color = (0.35, 0.35, 0.4)
    cam = sc.camera; cam.data.type = "ORTHO"; cam.data.ortho_scale = size * 1.55; cam.data.clip_end = 1e5
    target = V((size * 0.1, 0, size * 0.5)); view = V((1, 0.75, 0.3)).normalized()
    cam.location = target + view * size * 5; cam.rotation_euler = view.to_track_quat("Z", "Y").to_euler()
    strip = []
    for i in range(6):
        sc.frame_set(round(length * i / 5)); sc.render.filepath = os.path.join(out, "_f.png")
        bpy.ops.render.render(write_still=True)
        img = bpy.data.images.load(sc.render.filepath, check_existing=False)
        strip.append(np.array(img.pixels[:]).reshape(260, 260, 4)); bpy.data.images.remove(img)
    img = bpy.data.images.new("strip", 260 * 6, 260); img.pixels = np.concatenate(strip, 1).ravel().tolist()
    img.filepath_raw = os.path.join(out, name + ".png"); img.file_format = "PNG"; img.save()

def portrait(name, out):
    """Three large views of the rest pose, to judge the model itself."""
    sc = bpy.context.scene; sc.render.engine = "CYCLES"; sc.cycles.samples = 24; sc.cycles.use_denoising = False
    sc.world = bpy.data.worlds.new("W"); sc.world.color = (.35, .36, .42); sc.view_settings.view_transform = "Standard"
    cam = bpy.data.objects.new("Cam", bpy.data.cameras.new("Cam")); sc.collection.objects.link(cam); sc.camera = cam; cam.data.type = "ORTHO"; cam.data.clip_end = 1e5
    sun = bpy.data.objects.new("Sun", bpy.data.lights.new("Sun", "SUN")); sc.collection.objects.link(sun); sun.data.energy = 2.4; sun.rotation_euler = (.5, .6, .2)
    for tag, view, at, size, w, h in (("front", (1, .35, .1), (0, 0, 90), 190, 760, 900), ("back", (-1, .5, .15), (0, 0, 90), 190, 760, 900), ("scythe", (.05, -1, .05), (10, -60, 108), 235, 760, 900), ("bust", (1, .45, .1), (0, 4, 128), 88, 760, 900)):
        sc.render.resolution_x, sc.render.resolution_y = w, h; view = V(view).normalized(); cam.data.ortho_scale = size; cam.location = V(at) + view * 900; cam.rotation_euler = view.to_track_quat("Z", "Y").to_euler()
        sc.render.filepath = os.path.join(out, f"{name}_{tag}.png"); bpy.ops.render.render(write_still=True)

def main():
    out = sys.argv[sys.argv.index("--preview") + 1] if "--preview" in sys.argv else None
    os.makedirs(OUT, exist_ok=True); looks.write_table()
    for name, j, mesh, anims, size in (("Lyra", LYRA, lyra_mesh, LYRA_ANIMS, 190), ("StoneMaw", MAW, maw_mesh, MAW_ANIMS, 540)):
        if "--only" in sys.argv and name not in sys.argv: continue
        bpy.ops.wm.read_factory_settings(use_empty=True)
        sc = bpy.context.scene
        sc.unit_settings.system = "METRIC"; sc.unit_settings.scale_length = 0.01; sc.render.fps = FPS
        rig = make_rig(j); body = assemble(name, mesh(), rig)
        print(name, "triangles:", len(body.data.polygons))
        if "--portrait" in sys.argv: portrait(name, sys.argv[sys.argv.index("--portrait") + 1]); continue
        export(os.path.join(OUT, f"SK_{name}.fbx"), {rig, body}, False)
        for anim, data in anims.items():
            solver = Solver(j); bake(rig, solver, data)
            export(os.path.join(OUT, f"A_{name}_{anim}.fbx"), {rig}, True)
            print(f"  {anim}: {data[0]} frames, worst limb over-reach {solver.miss:.1f} cm")
            if out: preview(f"{name}_{anim}", data[0], size, out)

main()
