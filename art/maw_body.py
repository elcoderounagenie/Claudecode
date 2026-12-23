"""Turns Stone Maw's rough block-out into cracked rock with baked textures."""
import os
import bpy, bmesh
from mathutils import Vector as V, noise
from looks import TEX, material

CORE = V((84, 0, 306))
KIND = {"Stone": "rock", "StoneDark": "rock", "Horn": "horn", "Core": "core"}

def part(model, bone, kind):
    ids = set(model.groups[bone]); names = [KIND[s] for s in model.slots]
    faces = [f for f, m in zip(model.faces, model.mats) if f[0] in ids and names[m] == kind]
    if not faces: return None
    used = sorted({i for f in faces for i in f}); at = {v: i for i, v in enumerate(used)}
    me = bpy.data.meshes.new(bone); me.from_pydata([model.verts[i] for i in used], [], [[at[i] for i in f] for f in faces])
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(f"{bone}_{kind}", me); bpy.context.scene.collection.objects.link(o)
    bpy.context.view_layer.objects.active = o
    r = o.modifiers.new("r", "REMESH"); r.mode = "VOXEL"; r.voxel_size = 3.2 if kind == "rock" else 1.8
    s = o.modifiers.new("s", "SMOOTH"); s.iterations = 3 if kind == "rock" else 6
    for m in ("r", "s"): bpy.ops.object.modifier_apply(modifier=m)
    if kind == "rock":
        for v in me.vertices:  # chiselled plates split by deep cracks
            p = v.co.copy()
            warp = p * .018 + noise.noise_vector(p * .02) * .35
            d, _ = noise.voronoi(warp); edge = min((d[1] - d[0]) * 5, 1)
            d2, _ = noise.voronoi(p * .05 + V((5, 1, 2))); edge2 = min((d2[1] - d2[0]) * 4, 1)
            v.co = p + v.normal * (7 * edge ** .5 - 5 + 2.4 * edge2 ** .5 + 5 * noise.fractal(p * .025, 1, 2, 4) + 1.2 * noise.fractal(p * .12, 1, 2, 3))
    elif kind == "horn":
        for v in me.vertices: v.co += v.normal * (.7 * noise.noise(V((v.co.x * .05, v.co.y * .05, v.co.z * .35))) + .5 * noise.fractal(v.co * .15, 1, 2, 3))
    else:
        for v in me.vertices: v.co += v.normal * 3 * noise.fractal(v.co * .06, 1, 2, 3)
    d = o.modifiers.new("d", "DECIMATE"); d.ratio = min(1, {"rock": 4200, "horn": 1500, "core": 700}[kind] / max(len(me.polygons) * 2, 1))
    bpy.ops.object.modifier_apply(modifier="d")
    me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
    me.materials.append(recipe(kind))
    o.vertex_groups.new(name=bone).add(range(len(me.vertices)), 1.0, "REPLACE")
    return o

def recipe(kind):
    """Procedural look that gets baked into the texture atlas."""
    m = bpy.data.materials.get("bake_" + kind)
    if m: return m
    m = bpy.data.materials.new("bake_" + kind); m.use_nodes = True
    N, link = m.node_tree.nodes, m.node_tree.links.new
    p = next(n for n in N if n.type == "BSDF_PRINCIPLED")
    pos = N.new("ShaderNodeNewGeometry")
    def nz(scale, detail=10):
        n = N.new("ShaderNodeTexNoise"); n.inputs["Scale"].default_value = scale; n.inputs["Detail"].default_value = detail
        n.inputs["Roughness"].default_value = .65; link(pos.outputs["Position"], n.inputs["Vector"]); return n.outputs[0]
    def ramp(src, *stops):
        r = N.new("ShaderNodeValToRGB"); e = r.color_ramp.elements
        while len(e) < len(stops): e.new(.5)
        for el, (at, c) in zip(e, stops): el.position = at; el.color = (*c, 1) if hasattr(c, "__len__") else (c, c, c, 1)
        link(src, r.inputs[0]); return r.outputs[0]
    def mix(mode, a, b, f=1.0):
        x = N.new("ShaderNodeMix"); x.data_type = "RGBA"; x.blend_type = mode
        link(f, x.inputs[0]) if hasattr(f, "node") else setattr(x.inputs[0], "default_value", f)
        link(a, x.inputs[6]); link(b, x.inputs[7]) if hasattr(b, "node") else setattr(x.inputs[7], "default_value", (*b, 1)); return x.outputs[2]
    def math(op, a, b):
        x = N.new("ShaderNodeMath"); x.operation = op
        for s, v in zip(x.inputs, (a, b)): link(v, s) if hasattr(v, "node") else setattr(s, "default_value", v)
        return x.outputs[0]
    bump = N.new("ShaderNodeBump"); link(bump.outputs[0], p.inputs["Normal"])
    if kind == "rock":
        big, fine = nz(.02), nz(.22, 14)
        cr = N.new("ShaderNodeTexVoronoi"); cr.feature = "DISTANCE_TO_EDGE"; cr.inputs["Scale"].default_value = .035
        wob = N.new("ShaderNodeTexNoise"); wob.inputs["Scale"].default_value = .05; wob.inputs["Detail"].default_value = 6; link(pos.outputs["Position"], wob.inputs["Vector"])
        w = N.new("ShaderNodeVectorMath"); w.operation = "MULTIPLY_ADD"; w.inputs[1].default_value = (28, 28, 28)
        link(wob.outputs[1], w.inputs[0]); link(pos.outputs["Position"], w.inputs[2]); link(w.outputs[0], cr.inputs["Vector"])
        crack = ramp(cr.outputs["Distance"], (0, 0), (.05, 1))
        col = ramp(big, (.3, (.060, .054, .050)), (.5, (.135, .122, .110)), (.7, (.215, .190, .165)))
        col = mix("MULTIPLY", col, ramp(fine, (.3, .35), (.7, 1.25)))
        up = N.new("ShaderNodeSeparateXYZ"); link(pos.outputs["Normal"], up.inputs[0])
        moss = math("MULTIPLY", ramp(up.outputs[2], (.35, 0), (.8, 1)), ramp(nz(.035, 8), (.48, 0), (.60, .8)))
        col = mix("MIX", col, (.050, .062, .022), moss); col = mix("MULTIPLY", col, ramp(crack, (0, .25), (1, 1)))
        link(col, p.inputs["Base Color"])
        # molten light in the cracks, fading away from the core
        dist = N.new("ShaderNodeVectorMath"); dist.operation = "DISTANCE"; dist.inputs[1].default_value = CORE; link(pos.outputs["Position"], dist.inputs[0])
        heat = math("MULTIPLY", ramp(cr.outputs["Distance"], (0, 1), (.022, 0)), ramp(math("DIVIDE", dist.outputs["Value"], 215), (.15, 1), (.8, 0)))
        link(mix("MULTIPLY", ramp(heat, (0, (0, 0, 0)), (.5, (.55, .05, 0)), (1, (1, .32, .04))), ramp(big, (.35, .3), (.6, 1))), p.inputs["Emission Color"])
        link(math("ADD", math("MULTIPLY", fine, 1.6), math("MULTIPLY", crack, 1.4)), bump.inputs["Height"]); bump.inputs["Distance"].default_value = 3
    elif kind == "horn":
        n = nz(.18, 12); link(ramp(n, (.3, (.045, .035, .026)), (.55, (.20, .155, .105)), (.75, (.36, .30, .22))), p.inputs["Base Color"])
        link(n, bump.inputs["Height"]); bump.inputs["Distance"].default_value = 2; p.inputs["Emission Color"].default_value = (0, 0, 0, 1)
    else:
        n = nz(.07, 8); link(ramp(n, (.35, (.35, .02, 0)), (.5, (1, .22, .02)), (.68, (1, .72, .28))), p.inputs["Emission Color"])
        p.inputs["Base Color"].default_value = (.05, .01, 0, 1); link(n, bump.inputs["Height"]); bump.inputs["Distance"].default_value = 3
    p.inputs["Emission Strength"].default_value = 1
    return m

def build(model, size=2048):
    parts = [o for bone in model.groups for kind in ("rock", "horn", "core") if (o := part(model, bone, kind))]
    for o in bpy.context.scene.objects: o.select_set(o in parts)
    bpy.context.view_layer.objects.active = parts[0]; bpy.ops.object.join(); o = bpy.context.object
    bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=.002); bpy.ops.object.mode_set(mode="OBJECT")
    sc = bpy.context.scene; sc.render.engine = "CYCLES"; sc.cycles.samples = 4; sc.render.bake.margin = 6
    sc.render.bake.use_pass_direct = sc.render.bake.use_pass_indirect = False; sc.render.bake.use_pass_color = True
    os.makedirs(TEX, exist_ok=True)
    for kind, file in (("DIFFUSE", "T_Maw.jpg"), ("NORMAL", "T_Maw_N.png"), ("EMIT", "T_Maw_E.jpg")):
        img = bpy.data.images.new(file, size, size); img.colorspace_settings.name = "Non-Color" if kind == "NORMAL" else "sRGB"
        for m in o.data.materials:
            n = m.node_tree.nodes.new("ShaderNodeTexImage"); n.image = img; m.node_tree.nodes.active = n
        bpy.ops.object.bake(type=kind)
        img.filepath_raw = os.path.join(TEX, file); img.file_format = "JPEG" if file.endswith("jpg") else "PNG"; img.save()
        bpy.data.images.remove(img)
    o.data.materials.clear(); o.data.materials.append(material("Stone"))
    o.data.polygons.foreach_set("material_index", [0] * len(o.data.polygons))
    return o
