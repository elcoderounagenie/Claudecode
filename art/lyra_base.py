"""Lyra's body, face, hair and dress read back from lyra_base.fbx, so MakeHuman's data is not needed to build her."""
import math, os
import bpy, bmesh
from mathutils import Matrix, Vector as V
from looks import material

HERE = os.path.dirname(os.path.abspath(__file__))
SCYTHE_REST = V((0, -60, 100))
HOLD = dict(r=16, l=-20)  # where READY holds the shaft in lyra_base_pose.fbx

def load(name):
    before = set(bpy.data.objects); bpy.ops.import_scene.fbx(filepath=os.path.join(HERE, name))
    new = [o for o in bpy.data.objects if o not in before]
    return next(o for o in new if o.type == "ARMATURE"), [o for o in new if o.type == "MESH"]

class Lyra:
    def __init__(self):
        bpy.ops.wm.read_factory_settings(use_empty=True)
        base, _ = load("lyra_base.fbx"); B = base.data.bones
        rig, _ = load("lyra_base_pose.fbx")  # a clip has no rest pose of its own, so the rest comes from the model
        self.unit = 1 if B["head"].head_local.z > 50 else 100  # file units -> cm
        self.at = {b.name: b.head_local * self.unit for b in B}; self.dir = {b.name: (b.tail_local - b.head_local).normalized() for b in B}
        bpy.context.scene.frame_set(int(rig.animation_data.action.frame_range[0])); bpy.context.view_layer.update()
        def D(b):
            M = rig.pose.bones[b].matrix @ B[b].matrix_local.inverted(); M = M.copy(); M.translation *= self.unit; return M
        self.hands = {}
        for s in "lr":  # undo the grip: where the shaft sits in the fist, and which way fingers and thumb point
            inv = D(f"hand_{s}").inverted(); wrist = self.at[f"hand_{s}"]
            grip = inv @ (D("scythe") @ (SCYTHE_REST + V((0, 0, HOLD[s]))))
            g = (inv.to_3x3() @ (D("scythe").to_3x3() @ V((0, 0, 1)))).normalized()
            d = grip - wrist; d -= g * d.dot(g); a = math.asin(min(.9, 3.1 / d.length))
            f = min((Matrix.Rotation(k * a, 3, g) @ d.normalized() for k in (1, -1)), key=lambda f: (d - f * d.dot(f)).z)
            self.hands[s] = dict(grip=grip, f=f, g=g)

    def joints(self):
        A, T = self.at, lambda b, n: tuple(self.at[b] + self.dir[b] * n)
        return dict(hip=tuple(A["thigh_l"]), knee=tuple(A["shin_l"]), ankle=tuple(A["foot_l"]), toe=T("foot_l", 14), shoulder=tuple(A["upperarm_l"]),
                    elbow=tuple(A["forearm_l"]), wrist=tuple(A["hand_l"]), fist=tuple(self.hands["l"]["grip"]), pelvis=tuple(A["pelvis"]),
                    chest=tuple(A["chest"]), neck=tuple(A["head"]), crown=T("head", 22))

    def build(self):
        rig, (o,) = load("lyra_base.fbx"); o.modifiers.clear(); o.parent = None; o.matrix_world = Matrix.Identity(4)
        bpy.data.objects.remove(rig)
        me = o.data; me.transform(Matrix.Scale(self.unit if max(v.co.z for v in me.vertices) < 10 else 1, 4))
        bm = bmesh.new(); bm.from_mesh(me); layer = bm.verts.layers.deform.active; g = o.vertex_groups["scythe"].index
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if v[layer].get(g, 0) > .5], context="VERTS"); bm.to_mesh(me); bm.free()
        o.vertex_groups.remove(o.vertex_groups["scythe"])
        names = [m.name.split(".")[0] for m in me.materials]; index = [p.material_index for p in me.polygons]
        for m in list(me.materials): bpy.data.materials.remove(m)
        me.materials.clear()
        if "Overlay" not in names: names.append("Skirt")
        for n in names: me.materials.append(material(n))
        dress, skirt = names.index("Dress"), names.index("Skirt")   # the skirt gets its own embroidered material
        me.polygons.foreach_set("material_index", [skirt if i == dress and p.center.z < 107 and abs(p.center.y) < 34 else i for i, p in zip(index, me.polygons)])
        o.name = "Body"; return [o]
