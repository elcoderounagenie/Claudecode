"""Flying rock and the boss's stone spike.   Run:  Blender -b --factory-startup -P art/fx_props.py"""
import math, os, random
import bpy, bmesh
from mathutils import Vector as V, noise

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "Game", "Art", "Props")

def hull(bm, points):
    new = [bm.verts.new(p) for p in points]; r = bmesh.ops.convex_hull(bm, input=new); bmesh.ops.delete(bm, geom=[v for v in new if v.is_valid and not v.link_faces], context="VERTS")

def finish(name, bm, voxel, faces, rough):
    me = bpy.data.meshes.new(name); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o); bpy.context.view_layer.objects.active = o
    for s in bpy.context.scene.objects: s.select_set(s == o)
    r = o.modifiers.new("r", "REMESH"); r.mode = "VOXEL"; r.voxel_size = voxel; bpy.ops.object.modifier_apply(modifier="r")
    for v in me.vertices:
        d, _ = noise.voronoi(v.co * .035); v.co += v.normal * rough * (min((d[1] - d[0]) * 5, 1) ** .5 - .8 + 1.2 * noise.fractal(v.co * .05, 1, 2, 5))
    d = o.modifiers.new("d", "DECIMATE"); d.ratio = min(1, faces / (len(me.polygons) * 2)); bpy.ops.object.modifier_apply(modifier="d")
    bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT"); bpy.ops.uv.cube_project(cube_size=130); bpy.ops.object.mode_set(mode="OBJECT")
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(38)); me.materials.append(bpy.data.materials.new("Rock"))
    bpy.ops.export_scene.fbx(filepath=os.path.join(OUT, name + ".fbx"), use_selection=True, object_types={"MESH"}, mesh_smooth_type="FACE", bake_anim=False); print(name, len(me.polygons))

bpy.ops.wm.read_factory_settings(use_empty=True); os.makedirs(OUT, exist_ok=True)
sc = bpy.context.scene; sc.unit_settings.system = "METRIC"; sc.unit_settings.scale_length = .01
rnd = random.Random(4); ball = lambda n: [V((math.cos(i * 2.4) * math.sqrt(1 - z * z), math.sin(i * 2.4) * math.sqrt(1 - z * z), z)) for i in range(n) for z in [1 - 2 * (i + .5) / n]]
bm = bmesh.new(); hull(bm, [p * 46 * rnd.uniform(.82, 1.12) for p in ball(15)]); finish("SM_Rock", bm, 2.4, 900, 4)
bm = bmesh.new()
for x, y, h, w, lean in ((0, 0, 300, 34, (14, 6)), (22, 14, 190, 24, (30, 16)), (-24, 10, 165, 22, (-28, 14)), (4, -26, 215, 23, (6, -34)), (-14, -18, 120, 20, (-30, -24)), (30, -14, 105, 19, (36, -18))):
    ring = lambda z, r, n=7: [V((x + lean[0] * z / h + math.cos(i * 6.283 / n + z) * r * rnd.uniform(.8, 1.15), y + lean[1] * z / h + math.sin(i * 6.283 / n + z) * r * rnd.uniform(.8, 1.15), z)) for i in range(n)]
    hull(bm, ring(-25, w) + ring(h * .45, w * .78) + ring(h * .82, w * .32) + [V((x + lean[0], y + lean[1], h))])
finish("SM_Spike", bm, 3.2, 3000, 3.2)
