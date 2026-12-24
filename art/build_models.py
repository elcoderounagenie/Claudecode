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
import lyra_base, lyra_detail, scythe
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

    def rock(self, bone, mat, centre, size, seed, turn=(0, 0, 0), n=16):
        """Chipped boulder: the convex hull of a few points on a squarish ellipsoid."""
        rnd = random.Random(seed); bm = bmesh.new(); R = Euler([math.radians(a) for a in turn]).to_matrix()
        for i in range(n):  # evenly spread directions, then jittered
            z = 1 - 2 * (i + .5) / n; a = i * 2.399963 + rnd.uniform(-.35, .35); r = math.sqrt(1 - z * z)
            d = V((r * math.cos(a), r * math.sin(a), z)); d /= max(abs(c) for c in d) ** .55
            bm.verts.new(V(centre) + R @ V(c * s * rnd.uniform(.86, 1.08) for c, s in zip(d, size)))
        bmesh.ops.convex_hull(bm, input=bm.verts); bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
        bm.verts.index_update(); self.add(bone, mat, [v.co.copy() for v in bm.verts], [[v.index for v in f.verts] for f in bm.faces]); bm.free()

    def plates(self, bone, mat, a, b, ra, rb, rows, around, size, seed, start=0.0):
        """Rows of rock plates wrapped around the line a-b, with gaps that show what is inside."""
        a, b = V(a), V(b); axis = (b - a).normalized(); side = axis.cross(V((0, 1, 0))).normalized(); up = side.cross(axis); rnd = random.Random(seed)
        for i in range(rows):
            t = (i + .5) / rows; r = ra + (rb - ra) * t
            for k in range(around):
                g = start + 2 * math.pi * (k + .5 * (i % 2)) / around + rnd.uniform(-.12, .12); out = side * math.cos(g) + up * math.sin(g)
                s = rnd.uniform(.82, 1.18); c = a.lerp(b, t) + out * r + axis * rnd.uniform(-5, 5)
                x = (out - axis * .2).normalized(); z = (axis + out * .2).normalized()  # the lower edge stands off, like scales
                q = Matrix((x, z.cross(x), z)).transposed().to_euler()
                self.rock(bone, mat, c, (size[0] * s, size[1] * s, size[2] * rnd.uniform(.9, 1.15)), seed * 100 + i * 10 + k, [math.degrees(v) for v in q])

    def horn(self, bone, points, radius, ridges=16, n=14):
        """Smooth ridged horn along a cubic curve through four control points."""
        p = [V(q) for q in points]; N = ridges * 4; pts, rad = [], []
        for i in range(N + 1):
            t = i / N; s = 1 - t
            pts.append(p[0] * s**3 + p[1] * 3 * s * s * t + p[2] * 3 * s * t * t + p[3] * t**3)
            rad.append(max(radius * s ** .75 * (1 + .09 * abs(math.sin(math.pi * i / 4)) * (1 - t * .6)), .8))
        self.tube(bone, "Horn", pts, rad, n)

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
    m = Model(); scythe.scythe(m, SCYTHE_REST); armour = Model(); cloth = lyra_detail.outfit(armour, body, LYRA)
    return [body, m.build("Scythe")] + lyra_detail.inked(armour.build("Armour")) + [q for o in cloth for q in (lyra_detail.inked(o) if o.name.startswith("Panel") else [o])]

def maw_mesh():
    """Molten body inside, chipped rock plates outside."""
    m = Model(); rk = lambda bone, c, size, seed, turn=(0, 0, 0), mat="Stone": m.rock(bone, mat, c, size, seed, turn)
    # molten inside
    m.ball("pelvis", "Magma", (0, 0, 205), (50, 66, 44), 2); m.ball("chest", "Magma", (0, 0, 262), (54, 70, 48), 2)
    m.ball("chest", "Magma", (8, 0, 330), (72, 100, 66), 2); m.ball("head", "Magma", (100, 0, 404), (38, 36, 27), 2)
    m.ball("chest", "Core", (74, 0, 314), (14, 19, 25), 2)
    for i in range(7):  # broken rim around the core
        g = 2 * math.pi * i / 7 + .2; rk("chest", (82, 31 * math.cos(g), 314 + 37 * math.sin(g)), (13, 9, 17 + i % 3 * 3), 340 + i, (90 - math.degrees(g) + 90, 0, 0))
    # belly and hips: small plates; chest and back: big slabs
    for i, (x, z, w) in enumerate(((56, 232, 20), (62, 258, 22))):
        for k in (-1, 1): rk("chest", (x, 25 * k, z), (15, w, 13), 20 + i * 2 + k, (0, -10, 18 * k))
    rk("pelvis", (46, 0, 200), (22, 34, 26), 31, (0, 14, 0)); rk("pelvis", (-44, 0, 206), (24, 54, 30), 32)
    for k in (1, -1):
        rk("pelvis", (8, 66 * k, 206), (44, 24, 30), 33 + k, (12 * k, 0, 0))
        rk("chest", (66, 58 * k, 342), (30, 42, 32), 40 + k, (8 * k, -16, 22 * k)); rk("chest", (68, 46 * k, 290), (22, 27, 21), 43 + k, (0, 10, 26 * k))   # pectorals, ribs
        rk("chest", (18, 92 * k, 290), (44, 20, 34), 46 + k, (-14 * k, 0, 0)); rk("chest", (14, 78 * k, 250), (36, 17, 20), 49 + k, (-10 * k, 0, 0))
        rk("chest", (-2, 74 * k, 396), (56, 48, 30), 52 + k, (-18 * k, 8, 0)); rk("chest", (-60, 52 * k, 350), (30, 52, 50), 55 + k, (0, 8, -16 * k))      # shoulders, back
        rk("chest", (-48, 40 * k, 282), (26, 40, 32), 58 + k)
    rk("chest", (70, 0, 356), (22, 20, 17), 61, (0, -20, 0)); rk("chest", (-34, 0, 408), (54, 44, 32), 62, (0, 14, 0)); rk("chest", (30, 0, 398), (30, 48, 24), 63)
    for i, (x, z, r, l) in enumerate(((-84, 292, 13, 44), (-92, 336, 18, 68), (-84, 380, 21, 84), (-58, 420, 18, 66))):   # crystal-like spines
        for y, f in ((0, 1), (34, .62), (-36, .68)):
            d = V((-1, y * .012, .45 + i * .22)).normalized(); c = V((x, y, z)); m.tube("chest", "Horn", [c, c + d * l * f * .55, c + d * l * f], [r * f, r * f * .72, .8], 6)
    # skull
    rk("head", (102, 0, 436), (44, 38, 17), 70, (0, 8, 0)); rk("head", (146, 0, 404), (16, 13, 19), 71, (0, -18, 0)); rk("head", (78, 0, 410), (30, 44, 32), 72)
    rk("head", (147, 0, 389), (13, 25, 8), 73); rk("jaw", (126, 0, 354), (35, 31, 11), 74, (0, -8, 0)); rk("jaw", (152, 0, 357), (13, 19, 13), 75)
    for k in (1, -1):
        rk("head", (138, 20 * k, 429), (21, 21, 9), 76 + k, (16 * k, 22, -14 * k))                       # frowning brow
        rk("head", (132, 32 * k, 398), (21, 13, 14), 79 + k, (0, 0, -16 * k)); rk("jaw", (104, 34 * k, 364), (28, 11, 17), 82 + k, (0, -14, 0))
        m.ball("head", "Core", (144, 18.5 * k, 414), (8, 9, 5), 2)
        m.horn("head", [(92, 14 * k, 428), (74, 104 * k, 440), (92, 146 * k, 506), (164, 118 * k, 540)], 21)
        m.horn("head", [(84, 38 * k, 420), (56, 80 * k, 412), (60, 98 * k, 392), (100, 92 * k, 372)], 11, 9, 10)
        m.tube("jaw", "Horn", [(150, 17 * k, 362), (160, 20 * k, 380), (158, 19 * k, 400)], [6.5, 4.5, .8], 8)
        for i in range(4):
            x, y = 150 - i * 12, (7 + i * 8) * k
            m.tube("head", "Horn", [(x, y, 390), (x + 3, y, 380), (x + 2, y, 371 + i % 2 * 4)], [4.6, 3, .6], 6)
            if i: m.tube("jaw", "Horn", [(x, y, 362), (x + 2, y, 372), (x + 2, y, 380 - i % 2 * 4)], [4.4, 2.8, .6], 6)
    # limbs; a little different left and right
    for s, k in (("l", 1), ("r", -1)):
        q = 100 if k > 0 else 140; P = lambda x, y, z: (x, y * k, z)
        m.tube(f"upperarm_{s}", "Magma", [P(14, 126, 372), P(6, 146, 300), P(0, 158, 245)], [36, 27, 25], 12)
        rk(f"upperarm_{s}", P(8, 146, 396), (64, 56, 42), q, (-24 * k, 0, 0)); rk(f"upperarm_{s}", P(8, 170, 362), (48, 26, 38), q + 1, (-14 * k, 0, 0))
        for i, (x, y, z, h) in enumerate(((-26, 150, 436, 34), (12, 172, 430, 27), (38, 146, 428, 20))): rk(f"upperarm_{s}", P(x, y, z), (12, 13, h), q + 30 + i, (-26 * k, -14, 20 * i))   # shards on the shoulder
        m.plates(f"upperarm_{s}", "Stone", P(8, 140, 338), P(0, 158, 252), 27, 25, 2, 4, (13, 23, 29), q + 2)
        m.ball(f"forearm_{s}", "Magma", P(0, 158, 245), 27, 2); m.tube(f"forearm_{s}", "Magma", [P(0, 158, 245), P(8, 164, 180), P(18, 168, 118)], [27, 38, 32], 12)
        rk(f"forearm_{s}", P(-24, 162, 248), (22, 26, 26), q + 3); m.plates(f"forearm_{s}", "Stone", P(3, 160, 226), P(17, 168, 124), 34, 40, 2, 5, (17, 28, 34), q + 4)
        for i in range(3): m.tube(f"forearm_{s}", "Horn", [P(-24 + i * 5, 176, 214 - i * 34), P(-50 + i * 5, 196, 226 - i * 34), P(-66 + i * 5, 204, 246 - i * 34)], [12, 8, .8], 7)
        rk(f"hand_{s}", P(20, 170, 98), (42, 38, 26), q + 5); rk(f"hand_{s}", P(26, 142, 80), (18, 13, 18), q + 6)
        for i in range(3):
            y = 148 + i * 23; rk(f"hand_{s}", P(48, y, 74), (15, 11, 20), q + 7 + i, (0, 18, 0)); m.tube(f"hand_{s}", "Horn", [P(56, y, 62), P(70, y, 44), P(62, y, 22)], [9.5, 7, .8], 8)
        m.tube(f"thigh_{s}", "Magma", [P(0, 56, 196), P(8, 62, 146), P(12, 66, 100)], [41, 34, 28], 12)
        m.plates(f"thigh_{s}", "Stone", P(2, 57, 186), P(12, 66, 112), 39, 30, 2, 4, (16, 31, 28), q + 10, .3)
        m.ball(f"shin_{s}", "Magma", P(12, 66, 100), 28, 2); m.tube(f"shin_{s}", "Magma", [P(12, 66, 100), P(2, 68, 60), P(-4, 70, 20)], [28, 33, 34], 12)
        rk(f"shin_{s}", P(38, 66, 104), (18, 25, 24), q + 11); m.plates(f"shin_{s}", "Stone", P(8, 67, 86), P(-3, 70, 28), 31, 38, 2, 4, (15, 30, 24), q + 12)
        rk(f"foot_{s}", P(8, 71, 20), (48, 40, 20), q + 13)
        for i in range(3): rk(f"foot_{s}", P(56, 47 + i * 24, 12), (22, 12, 13), q + 14 + i); m.tube(f"foot_{s}", "Horn", [P(70, 47 + i * 24, 12), P(84, 47 + i * 24, 9), P(94, 47 + i * 24, 2)], [7, 5, .8], 7)
    for bone in ("head", "jaw"):  # a bigger head reads better from the player's height
        for i in m.groups[bone]: m.verts[i] = V((78, 0, 392)) + (V(m.verts[i]) - V((78, 0, 392))) * 1.22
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
        ends = [SCYTHE_REST + V(p) for p in scythe.ENDS]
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
            D["scythe"] = D["chest"] @ local if c.get("air", (0,))[0] > .5 else self.above_floor(D["chest"] @ local)  # no floor in a jump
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

def airborne(anim):
    """Spins and flips: as far as `carry` says, the feet turn with the pelvis instead of staying where they are."""
    length, at = anim
    wrap = lambda a: (a + 180) % 360 - 180
    def out(t):
        c = at(t); w = c["carry"][0]; hip = V(LYRA["pelvis"][0]); turn = c["pelvis_r"]
        body = place(hip, hip + V(c["pelvis"]), rot(turn))
        for s in "lr":
            home = V(LYRA[f"foot_{s}"][0]); off = V(c[f"foot_{s}"]); pitch, yaw = c[f"foot_{s}_r"]
            c[f"foot_{s}"] = list(off.lerp(body @ (home + off) - home, w))
            c[f"foot_{s}_r"] = [pitch + w * wrap(turn[1]), yaw + w * wrap(turn[2])]
        return c
    return length, out

L_AIR = {**L_READY, "air": (1,), "carry": (0,)}
FALL = dict(pelvis=(0, 0, 0), pelvis_r=(0, 8, -12), chest_r=(0, 2, -8), head_r=(0, 6, 18), scythe=(28, 3, 120), shaft=(-0.02, -0.76, 0.65), blade=(0.9, 0.1, -0.3),
            foot_l=(16, 4, 20), foot_r=(-22, -5, 24), foot_l_r=(28, 5), foot_r_r=(52, -20))

def swing(centre, direction, blade, **more): return dict(scythe=centre, shaft=direction, blade=blade, **more)

def travel(t, dist, t0, t1):
    """How far the game has carried her at frame t. The same eased burst as StartMotion in LyraCombatComponent.cpp."""
    u = max(0, min(1, (t - t0) / (t1 - t0)))
    return dist * (.6 * u + .8 * u * u if u < .5 else 1 - .6 * (1 - u) - .8 * (1 - u) ** 2)

def lunge(anim, dist, burst, hold, **steps):
    """An attack that travels. The body moves as a chain: hips lead, chest and arms follow, the scythe comes last and the
    free hand later still; the head stays on the target. steps: per foot (from, to, lift-off, plant) with positions along
    the ground, so a planted foot stays where it is while the game moves her. After `hold` the key poses take over."""
    length, at = anim
    lead = dict(pelvis=1.6, pelvis_r=1.6, chest_r=.8, hand_l=-1.5)
    def out(t):
        ramp = min(1, t / 3); c = dict(at(t))
        for k, n in lead.items(): c[k] = at(max(0, min(length, t + n * ramp)))[k]
        c["head_r"] = [c["head_r"][0], c["head_r"][1], -74 * math.sin(math.radians(c["pelvis_r"][2] + c["chest_r"][2]))]
        for s, (x0, x1, t0, t1) in steps.items():
            foot = list(c[f"foot_{s}"]); turn = list(c[f"foot_{s}_r"])
            if t <= hold:
                u = max(0, min(1, (t - t0) / (t1 - t0))); up = math.sin(math.pi * u)
                foot[0] = x0 + (x1 - x0) * u * u * (3 - 2 * u) - travel(t, dist, *burst)
                foot[2] += 15 * up; turn[0] += 38 * math.sin(math.pi * min(1, u * 1.35)) if u < .74 else -14 * math.sin(math.pi * (u - .74) / .26)
            else: foot[2] += 4 * math.sin(math.pi * (t - hold) / (length - hold))
            c[f"foot_{s}"], c[f"foot_{s}_r"] = foot, turn
        return c
    return length, out

# Follow-throughs of the first two light attacks; the next one starts from there, so a combo flows without a jump.
WIDE_L = dict(foot_l=(48, 9, 0), foot_r=(-32, -12, 2), foot_l_r=(0, 8), foot_r_r=(12, -45))
END1 = swing((21, 6, 115), (0.75, 0.66, -0.05), (-0.62, 0.78, 0), chest_r=(3, 12, 56), pelvis_r=(0, 8, 42), head_r=(0, -8, -66), pelvis=(23, 0, -27), **WIDE_L)
END2 = swing((26, -10, 119), (0.55, -0.83, 0.12), (-0.83, -0.55, 0), chest_r=(-3, 9, -56), pelvis_r=(0, 7, -42), head_r=(0, -6, 70), pelvis=(23, 0, -25),
             foot_l=(-30, 11, 2), foot_r=(44, -9, 0), foot_l_r=(12, 45), foot_r_r=(0, -8))

LYRA_ANIMS = {
    # alive while she waits: breathes, shifts her weight, looks round, brushes back her hair, rolls her shoulders
    "Idle": keyed(L_BACK, (0, {}),
        (20, dict(pelvis=(0, 3, -1), pelvis_r=(2, -1, 3), chest_r=(-2, -4, 3), head_r=(1, 3, 6), hand_l=(8, 5, 5), hand_r=(8, -5, 5))),
        (42, dict(pelvis=(0, 6.5, -4), pelvis_r=(5, 0, 8), chest_r=(-6, 4, 2), head_r=(5, 2, 20), foot_r=(7, -5, 0), foot_r_r=(12, -14), hand_l=(3, 6, 2), hand_r=(11, -4, 2))),
        (62, dict(pelvis_r=(5, -1, 7), chest_r=(-6, -3, 0), head_r=(4, -4, 24), hand_r=(10, -5, 4))),
        (78, dict(chest_r=(-5, -4, -8), head_r=(-9, 5, -4), hand_r=(27, 12, 62), hand_l=(5, 6, 3))),
        (90, dict(chest_r=(-4, -6, -12), head_r=(-13, 2, -16), hand_r=(13, -7, 76))),
        (102, dict(chest_r=(-3, -4, -10), head_r=(-6, -3, -12), hand_r=(6, -26, 56))),
        (120, dict(pelvis=(0, 0, -2), pelvis_r=(0, 0, 0), chest_r=(0, 3, 0), head_r=(0, 3, 0), hand_r=(8, -5, 4), hand_l=(8, 5, 4), foot_r=(2, -2, 0), foot_r_r=(4, -6))),
        (144, dict(pelvis=(0, -6, -4), pelvis_r=(-5, 0, -7), chest_r=(6, -4, -4), head_r=(-4, -2, -24), foot_l=(7, 5, 0), foot_l_r=(12, 14), foot_r=(0, 0, 0), foot_r_r=(0, 0), hand_l=(11, 4, 2), hand_r=(3, -6, 2))),
        (166, dict(pelvis_r=(-5, 0, -6), chest_r=(5, 5, 0), head_r=(-2, 6, -8))),
        (190, {k: L_BACK[k] for k in ("pelvis", "pelvis_r", "chest_r", "head_r", "hand_l", "hand_r", "foot_l", "foot_l_r")})),
    "Run": run_cycle(L_BACK, 18, 34, 26, 6, 18, 17),
    # springy guard: rocks from foot to foot, the scythe circles slowly
    "CombatIdle": keyed(L_READY, (0, {}),
        (12, dict(pelvis=(5, 3, -13), pelvis_r=(3, 6, -9), chest_r=(-1, 11, -3), head_r=(0, -10, 13), scythe=(32, 4, 107), shaft=(0.10, -0.76, 0.63), blade=(0.9, 0.18, -0.2))),
        (26, dict(pelvis=(2, 2, -6), pelvis_r=(1, 3, -11), chest_r=(-3, 4, -9), head_r=(1, -4, 19), scythe=(30, 3, 114), shaft=(0.05, -0.66, 0.74))),
        (40, dict(pelvis=(-5, -3, -12), pelvis_r=(-3, 5, -17), chest_r=(1, 10, -15), head_r=(0, -9, 29), scythe=(28, 0, 109), shaft=(-0.13, -0.68, 0.71), blade=(0.9, 0.02, -0.38))),
        (54, dict(pelvis=(-2, -2, -6), pelvis_r=(-1, 3, -14), chest_r=(2, 4, -10), head_r=(0, -5, 21), scythe=(29, 1, 114), shaft=(-0.08, -0.72, 0.69))),
        (64, {k: L_READY[k] for k in ("pelvis", "pelvis_r", "chest_r", "head_r", "scythe", "shaft", "blade")})),
    "CombatRun": lyra_combat_run(),
    # 1: wide sweep right to left with a long left step (120 cm). All three: slow wind-up, 2-3 fast frames, long held follow-through
    "Attack1": lunge(keyed(L_READY, (0, {}),
        (4, swing((13, -20, 123), (-0.1, -1, 0.18), (0.95, -0.1, 0.1), chest_r=(0, 6, -56), pelvis_r=(0, 6, -40), pelvis=(-8, 0, -22), foot_l=(18, 8, 0), foot_r=(-18, -10, 0), foot_r_r=(0, -45))),
        (7, dict(chest_r=(0, 8, -61), pelvis_r=(0, 6, -44), pelvis=(-8, 0, -27))),
        (9, swing((34, -6, 118), (0.9, -0.42, 0.0), (0.42, 0.9, 0), chest_r=(0, 14, 4), pelvis_r=(0, 10, 6), pelvis=(16, 0, -17), **WIDE_L)),
        (11, END1), (14, dict(chest_r=(6, 13, 63), pelvis_r=(0, 8, 46), pelvis=(25, 0, -31))), (18, END1), (24, READY)),
        120, (2.7, 9), 18, l=(18, 168, 2, 8), r=(-18, 88, 4, 9.5)),
    # 2: backhand left to right, the right leg steps through (150 cm); starts where 1 ends
    "Attack2": lunge(keyed({**L_READY, **END1}, (0, {}),
        (4, swing((19, 9, 122), (0.35, 0.92, 0.12), (0.9, -0.35, 0), chest_r=(0, 6, 60), pelvis_r=(0, 6, 44), pelvis=(8, 0, -26))),
        (7, dict(chest_r=(0, 8, 63), pelvis=(0, 0, -28))),
        (9, swing((34, 2, 120), (0.97, 0.1, 0.08), (0.1, -0.97, 0), chest_r=(0, 13, 4), pelvis_r=(0, 9, 2), pelvis=(16, 0, -16), foot_l=(-24, 11, 0), foot_r=(44, -9, 0), foot_l_r=(12, 35), foot_r_r=(0, -5))),
        (11, END2), (14, dict(chest_r=(-6, 10, -62), pelvis_r=(0, 7, -46), pelvis=(25, 0, -29))), (18, END2), (24, READY)),
        150, (2.7, 9), 18, l=(48, 120, 4, 10), r=(-32, 194, 2, 8.5)),
    # 3: finisher, a full turn at arm's length across 220 cm that ends with her back half to the target; starts where 2 ends
    "Attack3": airborne(lunge(keyed({**L_READY, **END2, "carry": (0,), "grip": (1, 1)}, (0, {}),
        (4, swing((16, -18, 122), (0.0, -1, 0.1), (0.95, 0.0, 0), chest_r=(0, 12, -60), pelvis_r=(0, 8, -56), pelvis=(8, 0, -31))),
        (7, dict(carry=(0,), chest_r=(0, 14, -62), pelvis_r=(0, 8, -40), pelvis=(4, 0, -28))),
        (9, swing((34, -8, 118), (0.88, -0.48, 0), (0.48, 0.88, 0), carry=(1,), grip=(1, 0), hand_l=(-8, 24, 30), chest_r=(0, 10, -10), pelvis_r=(0, 8, 90), pelvis=(6, 0, -5), foot_l=(16, 5, 6), foot_r=(-18, -6, 6))),
        (11, dict(carry=(1,), pelvis_r=(0, 8, 235), chest_r=(0, 12, 10), pelvis=(10, 0, -8))),
        (13, swing((30, -4, 115), (0.88, 0.2, -0.05), (-0.2, 0.88, 0), carry=(0,), pelvis_r=(0, 9, 375), chest_r=(2, 14, 34), pelvis=(18, 0, -20), foot_l=(48, 9, 0), foot_r=(-32, -12, 2), foot_l_r=(0, 10), foot_r_r=(12, -45))),
        (16, swing((24, 0, 114), (0.85, 0.5, -0.08), (-0.5, 0.85, 0), chest_r=(3, 14, 48), pelvis_r=(0, 9, 401), pelvis=(23, 0, -30))),
        (19, dict(chest_r=(6, 16, 57), pelvis_r=(0, 9, 407), pelvis=(25, 0, -33))), (24, dict(chest_r=(3, 14, 52), pelvis=(22, 0, -30))),
        (31, {**READY, "grip": (1, 1), "hand_l": (0, 0, 0), "pelvis_r": (0, 4, 348)})),
        220, (3.2, 11.7), 24, l=(-30, 268, 2, 12.5), r=(44, 188, 4, 14))),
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
    # E: wound up low on the right, then thrown across and up with a long step (100 cm); the wave leaves at frame 11
    "Crescent": lunge(keyed(L_READY, (0, {}),
        (5, swing((13, -20, 120), (-0.08, -1, 0.08), (0.95, -0.08, 0.1), chest_r=(0, 10, -56), pelvis_r=(0, 8, -42), pelvis=(-8, 0, -27), foot_l=(18, 8, 0), foot_r=(-18, -11, 0), foot_r_r=(0, -45))),
        (9, dict(chest_r=(0, 12, -62), pelvis_r=(0, 8, -46), pelvis=(-6, 0, -31))),
        (11, swing((34, -6, 120), (0.88, -0.45, 0.1), (0.45, 0.88, 0), chest_r=(0, 12, 4), pelvis_r=(0, 9, 6), pelvis=(18, 0, -19), foot_l=(52, 9, 0), foot_r=(-32, -12, 2), foot_r_r=(14, -45))),
        (13, swing((21, 6, 121), (0.7, 0.66, 0.3), (-0.64, 0.75, 0.1), chest_r=(4, 2, 56), pelvis_r=(0, 4, 42), pelvis=(26, 0, -23))),
        (16, dict(chest_r=(7, 0, 63), pelvis_r=(0, 4, 46), pelvis=(28, 0, -28))), (20, dict(chest_r=(4, 2, 58), pelvis=(26, 0, -25))), (26, READY)),
        100, (3.6, 11), 20, l=(18, 152, 2, 10), r=(-18, 68, 6, 11.5)),
    # R: leaps (12), three turns in the air, then the scythe comes down with her (39); the game lifts and drops her
    "Harvest": airborne(keyed({**L_AIR, "air": (0,), "grip": (1, 1)}, (0, {}),
        (6, swing((16, -18, 122), (0.0, -1, 0.1), (0.95, 0.0, 0), chest_r=(0, 14, -56), pelvis_r=(0, 8, -46), head_r=(0, -10, 72), pelvis=(-4, 0, -34), foot_l=(28, 9, 0), foot_r=(-30, -12, 0), foot_r_r=(0, -45))),
        (9, dict(chest_r=(0, 16, -60), pelvis=(-6, 0, -36))),
        (12, swing((34, -8, 118), (0.88, -0.48, 0), (0.48, 0.88, 0), air=(1,), carry=(1,), grip=(1, 0), hand_l=(-8, 24, 30), chest_r=(0, 8, 0), pelvis_r=(0, 8, 60), head_r=(0, -4, 10), pelvis=(0, 0, 2),
             foot_l=(22, 4, 20), foot_r=(-24, -5, 28), foot_l_r=(30, 0), foot_r_r=(60, 0))),
        (20, dict(pelvis_r=(8, 4, 420), chest_r=(0, 6, 10))), (28, dict(pelvis_r=(-6, 4, 800), chest_r=(0, 4, 0))),
        (34, swing((14, -4, 146), (-0.55, -0.15, 0.85), (0.8, 0, 0.55), hold=(4, -30), grip=(1, 1), hand_l=(0, 0, 0), chest_r=(0, -24, -10), pelvis_r=(0, -8, 1070), head_r=(0, 14, 12), foot_l=(24, 3, 30), foot_r=(-26, -4, 30))),
        (37, swing((31, 0, 134), (0.8, 0, 0.6), (0.6, 0, -0.8), carry=(0.3,), chest_r=(0, 8, 0), pelvis_r=(0, 8, 1078), pelvis=(8, 0, -14), foot_l=(38, 6, 10), foot_r=(-30, -8, 10))),
        (39, swing((30, 0, 116), (0.91, 0, 0.42), (0.42, 0, -0.91), air=(0,), carry=(0,), chest_r=(0, 30, 0), pelvis_r=(0, 14, 1080), head_r=(0, -30, 0), pelvis=(14, 0, -34),
             foot_l=(46, 8, 0), foot_r=(-32, -10, 3), foot_l_r=(0, 5), foot_r_r=(18, -30))),
        (41, dict(chest_r=(0, 36, 0), pelvis=(16, 0, -39))), (47, dict(chest_r=(0, 32, 0), pelvis=(14, 0, -35))), (54, {**READY, "grip": (1, 1), "pelvis_r": (0, 4, 1068)}))),
    # the first frame is already the push-off, so the jump answers at once
    "Jump": airborne(keyed({**L_AIR, "pelvis": (2, 0, -15), "chest_r": (0, 15, -8)}, (0, {}),
        (4, {**FALL, "pelvis": (3, 0, 4), "pelvis_r": (0, 8, -12), "chest_r": (0, -5, -8), "head_r": (0, -14, 18), "foot_l": (-4, 2, 7), "foot_r": (-18, -4, 10), "foot_l_r": (50, 5), "foot_r_r": (60, -25)}),
        (9, dict(foot_l=(26, 4, 36), foot_l_r=(18, 5), foot_r=(-24, -5, 18), foot_r_r=(58, -20), chest_r=(0, 4, -8), head_r=(0, -4, 18))), (16, FALL))),
    "Fall": airborne(keyed({**L_AIR, **FALL}, (0, {}), (8, dict(foot_l=(13, 4, 23), foot_r=(-19, -5, 21), chest_r=(2, 4, -6), scythe=(28, 3, 122), shaft=(-0.04, -0.74, 0.67))),
        (17, dict(foot_l=(18, 4, 18), foot_r=(-24, -5, 26), chest_r=(-2, 1, -10), scythe=(28, 3, 119), shaft=(0.0, -0.78, 0.63))), (24, FALL))),
    "Land": keyed({**L_READY, "pelvis": (0, 0, -10), "head_r": (0, 4, 18)}, (0, {}),
        (3, dict(pelvis=(4, 0, -36), pelvis_r=(0, 12, -10), chest_r=(0, 26, -4), head_r=(0, -20, 14), foot_l=(24, 6, 0), foot_r=(-26, -8, 5), foot_r_r=(26, -35))),
        (6, dict(pelvis=(4, 0, -32), chest_r=(0, 22, -6))), (14, READY)),
    # a tucked forward flip
    "DoubleJump": airborne(keyed({**L_AIR, **FALL}, (0, {}),
        (3, dict(carry=(1,), pelvis_r=(0, 62, -8), chest_r=(0, 28, -6), head_r=(0, 24, 10), foot_l=(20, 2, 40), foot_r=(10, -2, 44), foot_l_r=(25, 0), foot_r_r=(35, 0))),
        (8, dict(pelvis_r=(0, 215, -6), chest_r=(0, 34, -4))), (12, dict(pelvis_r=(0, 335, -8), chest_r=(0, 16, -6), foot_l=(18, 3, 30), foot_r=(-6, -4, 32))),
        (18, {**FALL, "carry": (0,), "pelvis_r": (0, 368, -12)}))),
}

for name, speed in (("Run", 1), ("CombatRun", 1), ("Idle", .1), ("CombatIdle", .1), ("Dodge", .8), ("Victory", .15), ("Fall", .3), ("Harvest", .2), ("Crescent", .2)): LYRA_ANIMS[name] = (*LYRA_ANIMS[name], speed)
LOOPS = [LYRA_ANIMS[n] for n in ("Idle", "Run", "CombatIdle", "CombatRun", "Fall")]

# ---------------------------------------------------------------- Stone Maw animations
M = {**BASE, "pelvis": (0, 0, -14), "chest_r": (0, 10, 0), "head_r": (0, -8, 0), "hand_l": (30, 0, 25), "hand_r": (30, 0, 25),
     "foot_l": (10, 6, 0), "foot_r": (-10, -6, 0)}

def maw_walk():
    n, legs = run_cycle(M, 36, 55, 34, 10, 12, 45)
    def at(t):
        c = legs(t); s = math.sin(2 * math.pi * t / n)
        # rolls his weight over the foot he stands on, the shoulders follow late
        late = math.sin(2 * math.pi * t / n - .6)
        c["pelvis"][1] += 20 * s; c["pelvis_r"][0] = -7 * s; c["chest_r"][0] = -7 * late; c["head_r"][0] += 8 * late
        for k in ("foot_l_r", "foot_r_r"): c[k][0] *= 0.4
        return c
    return n, at

MAW_ANIMS = {
    # sways heavily from leg to leg, arms hanging and swinging after him
    "Idle": keyed(M, (0, {}),
        (28, dict(pelvis=(0, 26, -22), pelvis_r=(-6, 0, 6), chest_r=(-7, 14, 8), head_r=(7, -8, -10), jaw=(6,), hand_l=(18, 14, 14), hand_r=(48, 22, 22))),
        (52, dict(pelvis=(6, 6, -10), pelvis_r=(-1, 0, 1), chest_r=(-3, 4, 3), head_r=(3, -10, -4), jaw=(12,), hand_l=(34, 8, 26), hand_r=(38, 6, 26))),
        (80, dict(pelvis=(0, -26, -22), pelvis_r=(6, 0, -6), chest_r=(7, 14, -8), head_r=(-7, -8, 10), jaw=(6,), hand_l=(48, -22, 22), hand_r=(18, -14, 14))),
        (104, {k: M[k] for k in ("pelvis", "pelvis_r", "chest_r", "head_r", "jaw", "hand_l", "hand_r")})),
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
    # one fist driven into the ground: spikes run out from it
    "Spikes": keyed(M, (0, {}),
        (20, dict(hand_r=(30, -30, 400), hand_l=(60, 20, 60), chest_r=(-8, -16, -26), pelvis_r=(0, -6, -8), head_r=(0, 4, 26), pelvis=(-22, 0, -6), jaw=(24,))),
        (27, dict(chest_r=(-10, -21, -30), pelvis=(-26, 0, -2))),
        (31, dict(hand_r=(165, 45, -30), chest_r=(6, 38, 18), pelvis_r=(0, 20, 6), head_r=(0, -40, -14), pelvis=(14, 0, -74), jaw=(10,), foot_l=(46, 8, 0))),
        (46, dict(chest_r=(6, 40, 20))), (62, M)),
    # digs both hands in, lifts a boulder over its head and throws it
    "Throw": keyed(M, (0, {}),
        (14, dict(hand_l=(120, -70, -20), hand_r=(120, 70, -20), chest_r=(0, 40, 0), pelvis_r=(0, 18, 0), head_r=(0, -30, 0), pelvis=(4, 0, -70))),
        (20, dict(hand_l=(116, -76, -14), hand_r=(116, 76, -14), chest_r=(0, 42, 0))),
        (36, dict(hand_l=(20, -74, 440), hand_r=(20, 74, 440), chest_r=(0, -18, 0), pelvis_r=(0, -8, 0), head_r=(0, 8, 0), pelvis=(-26, 0, 0), jaw=(26,), foot_r=(-44, -8, 0))),
        (42, dict(chest_r=(0, -25, 0), pelvis=(-32, 0, -2))),
        (47, dict(hand_l=(220, -60, 270), hand_r=(220, 60, 270), chest_r=(0, 26, 0), pelvis_r=(0, 12, 0), head_r=(0, -24, 0), pelvis=(34, 0, -24), jaw=(8,), foot_r=(34, -6, 0), foot_l=(-14, 6, 0))),
        (54, dict(chest_r=(0, 34, 0), hand_l=(210, -50, 120), hand_r=(210, 50, 120))), (72, M)),
    # hunches, then throws its arms wide and roars
    "Roar": keyed(M, (0, {}),
        (18, dict(hand_l=(110, -60, 130), hand_r=(110, 60, 130), chest_r=(0, 36, 0), pelvis_r=(0, 12, 0), head_r=(0, 16, 0), pelvis=(6, 0, -52))),
        (27, dict(hand_l=(10, 130, 210), hand_r=(10, -130, 210), chest_r=(0, -24, 0), pelvis_r=(0, -6, 0), head_r=(0, -18, 0), pelvis=(-10, 0, 0), jaw=(40,), foot_l=(24, 16, 0), foot_r=(-24, -16, 0))),
        *[(27 + i * 5, dict(head_r=(5 * (-1) ** i, -20, 7 * (-1) ** i), chest_r=(1.5 * (-1) ** i, -26, 0), jaw=(40 - 5 * (i % 2),))) for i in range(1, 9)], (84, M)),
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
    shots = (("front", (1, .35, .1), (0, 0, 90), 190, 760, 900), ("back", (-1, .5, .15), (0, 0, 90), 190, 760, 900), ("scythe", (.05, -1, .05), (10, -60, 108), 235, 760, 900), ("bust", (1, .45, .1), (0, 4, 128), 88, 760, 900))
    if name == "StoneMaw": shots = (("front", (1, .5, .08), (10, 0, 265), 580, 760, 900), ("back", (-1, .6, .2), (0, 0, 265), 580, 760, 900), ("bust", (1, .4, .02), (80, 0, 385), 270, 760, 900))
    for tag, view, at, size, w, h in shots:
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
            if "--clips" in sys.argv and anim not in sys.argv: continue
            solver = Solver(j); bake(rig, solver, data)
            export(os.path.join(OUT, f"A_{name}_{anim}.fbx"), {rig}, True)
            print(f"  {anim}: {data[0]} frames, worst limb over-reach {solver.miss:.1f} cm")
            if out: preview(f"{name}_{anim}", data[0], size, out)

main()
