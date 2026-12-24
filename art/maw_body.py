"""Turns Stone Maw's rough block-out into cracked rock with baked textures."""
import os
import bpy, bmesh
from mathutils import Vector as V, noise
from looks import TEX, material

CORE = V((84, 0, 306))
KIND = {"Stone": "rock", "Magma": "magma", "Horn": "horn", "Core": "core"}

def part(model, bone, kind):
    ids = set(model.groups[bone]); names = [KIND[s] for s in model.slots]
    faces = [f for f, m in zip(model.faces, model.mats) if f[0] in ids and names[m] == kind]
    if not faces: return None
    used = sorted({i for f in faces for i in f}); at = {v: i for i, v in enumerate(used)}
    me = bpy.data.meshes.new(bone); me.from_pydata([model.verts[i] for i in used], [], [[at[i] for i in f] for f in faces])
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(f"{bone}_{kind}", me); bpy.context.scene.collection.objects.link(o)
    bpy.context.view_layer.objects.active = o
    r = o.modifiers.new("r", "REMESH"); r.mode = "VOXEL"; r.voxel_size = {"rock": 2.3, "magma": 3, "horn": 1.3, "core": 1.5}[kind]
    s = o.modifiers.new("s", "SMOOTH"); s.iterations = {"rock": 2, "magma": 5, "horn": 2, "core": 5}[kind]
    for m in ("r", "s"): bpy.ops.object.modifier_apply(modifier=m)
    if kind == "rock":
        cavity = me.attributes.new("cavity", "FLOAT", "POINT"); seen = []
        for v in me.vertices:  # chiselled faces with cracks cut into them
            p = v.co.copy(); warp = p * .021 + noise.noise_vector(p * .03) * .3
            d, _ = noise.voronoi(warp); edge = min((d[1] - d[0]) * 6, 1)
            chip = 0
            for scale, high in ((.026, 6), (.07, 1.8)):  # flat facets, each tilted its own way
                q = p * scale + V((5, 1, 2)); at = noise.voronoi(q)[1][0]; chip += (q - at).dot(noise.cell_vector(at * 7.3) * 2 - V((1, 1, 1))) * high
            chip *= .6 if bone in ("head", "jaw") else 1  # the face has to stay readable
            v.co = p + v.normal * (3.5 * edge ** .5 - 3.5 + chip + 1.2 * noise.fractal(p * .04, 1, 2, 4) + .5 * noise.ridged_multi_fractal(p * .09, 1, 2, 4, 1, 2) - .5)
            seen.append(max(0, 1 - edge / .5))
        cavity.data.foreach_set("value", seen)
    elif kind == "horn":
        for v in me.vertices: v.co += v.normal * (.7 * noise.noise(V((v.co.x * .05, v.co.y * .05, v.co.z * .12))) + .5 * noise.fractal(v.co * .15, 1, 2, 3))
    else:
        for v in me.vertices: v.co += v.normal * 3 * noise.fractal(v.co * .06, 1, 2, 3)
    d = o.modifiers.new("d", "DECIMATE"); d.ratio = min(1, {"rock": {"chest": 17000, "head": 12000}.get(bone, 6400), "horn": 9000 if bone == "head" else 1800, "core": 900, "magma": 3000 if bone == "chest" else 1300}[kind] / max(len(me.polygons) * 2, 1))
    bpy.ops.object.modifier_apply(modifier="d")
    bpy.ops.object.select_all(action="DESELECT"); o.select_set(True)
    if kind == "rock": bpy.ops.object.shade_smooth_by_angle(angle=.55)  # chipped edges stay sharp
    else: me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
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
    if kind in ("rock", "horn"):  # dirt in the corners
        ao = N.new("ShaderNodeAmbientOcclusion"); ao.samples = 6; ao.inputs["Distance"].default_value = 26; dirt = ramp(ao.outputs["AO"], (.15, .22), (.85, 1))
        edge = N.new("ShaderNodeNewGeometry"); worn = ramp(edge.outputs["Pointiness"], (.505, 0), (.56, 1))
    if kind == "rock":
        big, mid, fine = nz(.02), nz(.07, 12), nz(.3, 14)
        col = ramp(big, (.32, (.050, .047, .048)), (.5, (.105, .097, .092)), (.68, (.185, .165, .145)))
        col = mix("MULTIPLY", col, ramp(mid, (.3, .45), (.7, 1.35))); col = mix("MULTIPLY", col, ramp(fine, (.32, .55), (.68, 1.25)))
        lay = N.new("ShaderNodeTexWave"); lay.bands_direction = "Z"; lay.inputs["Scale"].default_value = .022; lay.inputs["Distortion"].default_value = 9; lay.inputs["Detail"].default_value = 5; lay.inputs["Detail Scale"].default_value = .03
        link(pos.outputs["Position"], lay.inputs["Vector"]); col = mix("MULTIPLY", col, ramp(lay.outputs["Fac"], (.2, .72), (.7, 1.12)))          # bedding layers
        col = mix("MIX", col, (.30, .275, .245), math("MULTIPLY", worn, .55))                                                         # pale worn edges
        up = N.new("ShaderNodeSeparateXYZ"); link(pos.outputs["Normal"], up.inputs[0])
        ash = math("MULTIPLY", ramp(up.outputs[2], (.45, 0), (.9, 1)), ramp(nz(.05, 9), (.42, 0), (.6, .75)))
        col = mix("MIX", col, (.24, .225, .21), ash); col = mix("MULTIPLY", col, dirt)
        cav = N.new("ShaderNodeAttribute"); cav.attribute_name = "cavity"; crack = cav.outputs["Fac"]
        col = mix("MULTIPLY", col, ramp(crack, (.2, 1), (.9, .16))); link(col, p.inputs["Base Color"])
        # heat only in the deepest cracks, fading away from the core
        dist = N.new("ShaderNodeVectorMath"); dist.operation = "DISTANCE"; dist.inputs[1].default_value = CORE; link(pos.outputs["Position"], dist.inputs[0])
        wob = N.new("ShaderNodeTexNoise"); wob.inputs["Scale"].default_value = .05; wob.inputs["Detail"].default_value = 8; link(pos.outputs["Position"], wob.inputs["Vector"])
        w = N.new("ShaderNodeVectorMath"); w.operation = "MULTIPLY_ADD"; w.inputs[1].default_value = (30, 30, 30); link(wob.outputs[1], w.inputs[0]); link(pos.outputs["Position"], w.inputs[2])
        vein = N.new("ShaderNodeTexVoronoi"); vein.feature = "DISTANCE_TO_EDGE"; vein.inputs["Scale"].default_value = .03; link(w.outputs[0], vein.inputs["Vector"])
        near = ramp(math("DIVIDE", dist.outputs["Value"], 300), (.1, 1), (.8, .2)); heat = math("MULTIPLY", math("MULTIPLY", ramp(vein.outputs["Distance"], (.003, 1), (.028, 0)), near), ramp(nz(.035, 5), (.47, 0), (.62, 1)))
        link(ramp(heat, (0, (0, 0, 0)), (.35, (.30, .018, 0)), (1, (1, .24, .03))), p.inputs["Emission Color"])
        link(math("ADD", math("MULTIPLY", fine, 1.3), math("MULTIPLY", mid, 1.8)), bump.inputs["Height"]); bump.inputs["Distance"].default_value = 3
    elif kind == "magma":  # cooling crust floating on lava
        cr = N.new("ShaderNodeTexVoronoi"); cr.feature = "DISTANCE_TO_EDGE"; cr.inputs["Scale"].default_value = .075; wob = N.new("ShaderNodeTexNoise"); wob.inputs["Scale"].default_value = .06; wob.inputs["Detail"].default_value = 7; link(pos.outputs["Position"], wob.inputs["Vector"])
        w = N.new("ShaderNodeVectorMath"); w.operation = "MULTIPLY_ADD"; w.inputs[1].default_value = (24, 24, 24); link(wob.outputs[1], w.inputs[0]); link(pos.outputs["Position"], w.inputs[2]); link(w.outputs[0], cr.inputs["Vector"])
        crust = ramp(cr.outputs["Distance"], (.01, 0), (.11, 1)); n = nz(.03, 6)
        dist = N.new("ShaderNodeVectorMath"); dist.operation = "DISTANCE"; dist.inputs[1].default_value = CORE; link(pos.outputs["Position"], dist.inputs[0])
        heat = math("MULTIPLY", math("SUBTRACT", 1, crust), math("MULTIPLY", ramp(n, (.3, .25), (.65, 1)), ramp(math("DIVIDE", dist.outputs["Value"], 330), (.1, 1), (.8, .16))))
        link(ramp(heat, (0, (.012, .001, 0)), (.3, (.32, .02, 0)), (.65, (1, .17, .01)), (1, (1, .5, .12))), p.inputs["Emission Color"])
        p.inputs["Base Color"].default_value = (.022, .017, .016, 1); link(crust, bump.inputs["Height"]); bump.inputs["Distance"].default_value = 4
    elif kind == "horn":
        n = nz(.18, 12); col = mix("MIX", ramp(n, (.3, (.030, .024, .020)), (.55, (.115, .090, .066)), (.75, (.23, .19, .14))), (.42, .36, .27), math("MULTIPLY", worn, .6)); link(mix("MULTIPLY", col, dirt), p.inputs["Base Color"])
        link(n, bump.inputs["Height"]); bump.inputs["Distance"].default_value = 2; p.inputs["Emission Color"].default_value = (0, 0, 0, 1)
    else:
        n = nz(.07, 8); link(ramp(n, (.35, (.35, .02, 0)), (.5, (1, .22, .02)), (.68, (1, .72, .28))), p.inputs["Emission Color"])
        p.inputs["Base Color"].default_value = (.05, .01, 0, 1); link(n, bump.inputs["Height"]); bump.inputs["Distance"].default_value = 3
    p.inputs["Emission Strength"].default_value = 1
    return m

def build(model, size=4096):
    parts = [o for bone in model.groups for kind in ("rock", "magma", "horn", "core") if (o := part(model, bone, kind))]
    for o in bpy.context.scene.objects: o.select_set(o in parts)
    bpy.context.view_layer.objects.active = parts[0]; bpy.ops.object.join(); o = bpy.context.object
    bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=.002); bpy.ops.object.mode_set(mode="OBJECT")
    sc = bpy.context.scene; sc.render.engine = "CYCLES"; sc.cycles.samples = 6; sc.render.bake.margin = 6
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
