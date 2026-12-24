"""Imports Game/Art (FBX, textures, materials.json) into /Game/Characters when the editor starts.

Runs again by itself whenever the files in Game/Art change. To force it, use the editor's
Python console:  import scythe_import; scythe_import.import_all()
"""
import glob
import hashlib
import json
import os
import unreal

PROJECT = unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_dir())
ART = os.path.join(PROJECT, "Art")
STAMP = os.path.join(PROJECT, "Saved", "ScytheArt.txt")
ROOT = "/Game/Characters"
LIB = unreal.EditorAssetLibrary
MEL = unreal.MaterialEditingLibrary


def run_import(path, folder, name, options=None):
    task = unreal.AssetImportTask()
    task.filename = path
    task.destination_path = folder
    task.destination_name = name
    task.automated = True
    task.replace_existing = True
    task.save = False
    if options:
        task.options = options
    unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks([task])


def import_fbx(path, folder, name, skeleton=None):
    """Imports a mesh, or a clip when a skeleton is given, and makes sure it ends up called `name`."""
    is_mesh = skeleton is None
    asset_class = unreal.SkeletalMesh if is_mesh else unreal.AnimSequence
    ui = unreal.FbxImportUI()
    ui.automated_import_should_detect_type = False
    ui.import_as_skeletal = True
    ui.create_physics_asset = False
    ui.import_textures = False
    ui.import_materials = False
    ui.import_mesh = is_mesh
    ui.import_animations = not is_mesh
    ui.mesh_type_to_import = unreal.FBXImportType.FBXIT_SKELETAL_MESH if is_mesh else unreal.FBXImportType.FBXIT_ANIMATION
    if skeleton:
        ui.skeleton = skeleton
    into = folder if is_mesh else f"{folder}/Import_{name}"
    run_import(path, into, name, ui)

    target = f"{folder}/{name}"
    for found in LIB.list_assets(into, recursive=False):
        asset = LIB.load_asset(found)
        if isinstance(asset, asset_class):
            package = asset.get_path_name().split(".")[0]
            if package != target:
                LIB.rename_asset(package, target)
            if not is_mesh:
                LIB.delete_directory(into)
            return LIB.load_asset(target)
    unreal.log_error(f"Scythe import: no {asset_class.__name__} came out of {path}")
    return None


def import_texture(file):
    name = os.path.splitext(file)[0]
    run_import(os.path.join(ART, "Textures", file), f"{ROOT}/Textures", name)
    texture = LIB.load_asset(f"{ROOT}/Textures/{name}")
    if texture and name.endswith("_N"):
        texture.set_editor_property("srgb", False)
        texture.set_editor_property("compression_settings", unreal.TextureCompressionSettings.TC_NORMALMAP)
        texture.set_editor_property("flip_green_channel", True)  # Blender writes OpenGL normals
    if texture:
        texture.set_editor_property("max_texture_size", 2048)  # sharper than the screen can show, and a quarter of the memory
    return texture


def make_material(slot, look):
    """Builds the same look Blender uses. `flat` lets some colour glow so anime shadows stay light."""
    P = unreal.MaterialProperty
    material = unreal.AssetToolsHelpers.get_asset_tools().create_asset(
        f"M_{slot}", f"{ROOT}/Materials", unreal.Material, unreal.MaterialFactoryNew())
    material.set_editor_property("two_sided", not look.get("culled", False))
    node = lambda cls, y: MEL.create_material_expression(material, cls, -600, y)

    def number(value, prop, y):
        n = node(unreal.MaterialExpressionConstant, y)
        n.set_editor_property("r", value)
        MEL.connect_material_property(n, "", prop)

    def sample(file, y, normal=False):
        n = node(unreal.MaterialExpressionTextureSample, y)
        n.set_editor_property("texture", import_texture(file))
        if normal:
            n.set_editor_property("sampler_type", unreal.MaterialSamplerType.SAMPLERTYPE_NORMAL)
        return n

    def scaled(source, output, factor, y):
        n = MEL.create_material_expression(material, unreal.MaterialExpressionMultiply, -300, y)
        MEL.connect_material_expressions(source, output, n, "A")
        if "emissive" in look:  # the game turns this up when Stone Maw gets angry
            glow = node(unreal.MaterialExpressionScalarParameter, y + 200)
            glow.set_editor_property("parameter_name", "Glow")
            glow.set_editor_property("default_value", factor)
            MEL.connect_material_expressions(glow, "", n, "B")
        else:
            n.set_editor_property("const_b", factor)
        return n

    color = node(unreal.MaterialExpressionConstant3Vector, 0)
    color.set_editor_property("constant", unreal.LinearColor(*look["color"], 1.0))
    base, output = color, ""
    if "base" in look:
        base, output = sample(look["base"], 200), "RGB"
    MEL.connect_material_property(base, output, P.MP_BASE_COLOR)
    number(look["rough"], P.MP_ROUGHNESS, 400)
    number(look.get("metal", 0), P.MP_METALLIC, 500)
    if "normal" in look:
        MEL.connect_material_property(sample(look["normal"], 600, True), "RGB", P.MP_NORMAL)
    if "emissive" in look:
        base, output = sample(look["emissive"], 900), "RGB"
    glow = look.get("glow", look.get("flat", 0))
    if glow:
        MEL.connect_material_property(scaled(base, output, glow, 900), "", P.MP_EMISSIVE_COLOR)
    MEL.set_material_usage(material, unreal.MaterialUsage.MATUSAGE_SKELETAL_MESH)
    MEL.recompile_material(material)
    return material


def new_material(name, folder):
    return unreal.AssetToolsHelpers.get_asset_tools().create_asset(name, f"{ROOT}/{folder}", unreal.Material, unreal.MaterialFactoryNew())


def wire(material):
    """Short helpers for building a material graph: node(class, **properties) and link(a, output, b, input)."""
    count = [0]

    def node(cls, **properties):
        count[0] += 1
        n = MEL.create_material_expression(material, cls, -1400 + 220 * (count[0] % 6), 130 * count[0])
        for key, value in properties.items():
            n.set_editor_property(key, value)
        return n

    def link(a, output, b, socket):
        if not MEL.connect_material_expressions(a, output, b, socket):
            unreal.log_error(f"Scythe import: {material.get_name()}: could not connect {output or 'output'} to {socket or 'input'}")

    def math(cls, a, a_out, b, b_out):
        n = node(cls)
        link(a, a_out, n, "A")
        link(b, b_out, n, "B")
        return n
    return node, link, math


def import_effects():
    """The painted effect pictures and the two materials that show them: glowing (added to the picture) and smoke."""
    folder = f"{ROOT}/Fx"
    for path in sorted(glob.glob(os.path.join(ART, "Fx", "*.png"))):
        name = os.path.splitext(os.path.basename(path))[0]
        run_import(path, folder, name)
        texture = LIB.load_asset(f"{folder}/{name}")
        texture.set_editor_property("mip_gen_settings", unreal.TextureMipGenSettings.TMGS_NO_MIPMAPS)
        texture.set_editor_property("address_x", unreal.TextureAddress.TA_CLAMP)
        texture.set_editor_property("address_y", unreal.TextureAddress.TA_CLAMP)
        if name == "T_Fx_Slash":  # its channels are masks, which block compression would mix up
            texture.set_editor_property("compression_settings", unreal.TextureCompressionSettings.TC_EDITOR_ICON)
    P, E = unreal.MaterialProperty, unreal
    for name, soft in (("M_FxAdd", False), ("M_FxSoft", True)):
        material = new_material(name, "Fx")
        material.set_editor_property("blend_mode", unreal.BlendMode.BLEND_TRANSLUCENT if soft else unreal.BlendMode.BLEND_ADDITIVE)
        material.set_editor_property("shading_model", unreal.MaterialShadingModel.MSM_UNLIT)
        material.set_editor_property("two_sided", True)
        node, link, math = wire(material)
        # Cell: where the current frame starts (R, G) and how much of the picture it covers (B)
        cell = node(E.MaterialExpressionVectorParameter, parameter_name="Cell", default_value=unreal.LinearColor(0, 0, 1, 0))
        start = node(E.MaterialExpressionComponentMask, r=True, g=True, b=False, a=False)
        link(cell, "", start, "")
        uv = math(E.MaterialExpressionAdd, math(E.MaterialExpressionMultiply, node(E.MaterialExpressionTextureCoordinate), "", cell, "B"), "", start, "")
        picture = node(E.MaterialExpressionTextureSampleParameter2D, parameter_name="Tex", texture=LIB.load_asset(f"{folder}/T_Fx_Smoke"))
        link(uv, "", picture, "UVs")
        color = node(E.MaterialExpressionVectorParameter, parameter_name="Color", default_value=unreal.LinearColor(1, 1, 1, 1))
        fade = node(E.MaterialExpressionScalarParameter, parameter_name="Fade", default_value=1.0)
        # fades out where the sprite cuts into the floor or a body, so no hard edge shows
        depth = node(E.MaterialExpressionDepthFade)
        link(node(E.MaterialExpressionScalarParameter, parameter_name="Soft", default_value=35.0), "", depth, "FadeDistance")
        visible = math(E.MaterialExpressionMultiply, fade, "", depth, "")
        light = math(E.MaterialExpressionMultiply, picture, "RGB", color, "")
        if not soft:
            # Strike arcs (Arc = 1): red takes Color, green takes Rim, and only the part of the trail above Cut shows.
            rim = node(E.MaterialExpressionVectorParameter, parameter_name="Rim", default_value=unreal.LinearColor(0, 0, 0, 0))
            both = math(E.MaterialExpressionAdd, math(E.MaterialExpressionMultiply, picture, "R", color, ""), "", math(E.MaterialExpressionMultiply, picture, "G", rim, ""), "")
            over = math(E.MaterialExpressionSubtract, picture, "B", node(E.MaterialExpressionScalarParameter, parameter_name="Cut", default_value=0.0), "")
            sharp = node(E.MaterialExpressionMultiply, const_b=7.0)
            link(over, "", sharp, "A")
            shown = node(E.MaterialExpressionSaturate)
            link(sharp, "", shown, "")
            arc = math(E.MaterialExpressionMultiply, both, "", shown, "")
            pick = math(E.MaterialExpressionLinearInterpolate, light, "", arc, "")
            link(node(E.MaterialExpressionScalarParameter, parameter_name="Arc", default_value=0.0), "", pick, "Alpha")
            light = pick
        MEL.connect_material_property(light, "", P.MP_EMISSIVE_COLOR)
        opacity = math(E.MaterialExpressionMultiply, picture, "A", visible, "") if soft else visible
        MEL.connect_material_property(opacity, "", P.MP_OPACITY)
        MEL.recompile_material(material)


def make_ground(name, picture, size):
    """Stone for the courtyard, laid out by world position so that stretched shapes keep their scale."""
    P, E = unreal.MaterialProperty, unreal
    material = new_material(name, "Materials")
    node, link, math = wire(material)
    color = node(E.MaterialExpressionVectorParameter, parameter_name="Color", default_value=unreal.LinearColor(1, 1, 1, 1))
    textures = [import_texture(file + ".png") for file in (picture, picture + "_N")]
    if name == "M_Floor":
        flat = node(E.MaterialExpressionComponentMask, r=True, g=True, b=False, a=False)
        link(node(E.MaterialExpressionWorldPosition), "", flat, "")
        uv = node(E.MaterialExpressionMultiply, const_b=1.0 / size)
        link(flat, "", uv, "A")
        base, bumps = node(E.MaterialExpressionTextureSample, texture=textures[0]), node(E.MaterialExpressionTextureSample, texture=textures[1], sampler_type=E.MaterialSamplerType.SAMPLERTYPE_NORMAL)
        link(uv, "", base, "UVs")
        link(uv, "", bumps, "UVs")
        material.set_editor_property("tangent_space_normal", False)
        base_out, bumps_out = "RGB", "RGB"
    else:
        path = "/Engine/Functions/Engine_MaterialFunctions01/Texturing/"
        made = []
        for kind, texture in (("WorldAlignedTexture", textures[0]), ("WorldAlignedNormal", textures[1])):
            call = node(E.MaterialExpressionMaterialFunctionCall)
            call.set_material_function(unreal.load_object(None, f"{path}{kind}.{kind}"))
            link(node(E.MaterialExpressionTextureObject, texture=texture, sampler_type=E.MaterialSamplerType.SAMPLERTYPE_NORMAL if made else E.MaterialSamplerType.SAMPLERTYPE_COLOR), "", call, "TextureObject")
            link(node(E.MaterialExpressionConstant3Vector, constant=unreal.LinearColor(size, size, size, 0)), "", call, "TextureSize")
            made.append(call)
        (base, bumps), base_out, bumps_out = made, "XYZ Texture", "XYZ Texture"
    MEL.connect_material_property(math(E.MaterialExpressionMultiply, base, base_out, color, ""), "", P.MP_BASE_COLOR)
    if not MEL.connect_material_property(bumps, bumps_out, P.MP_NORMAL):
        unreal.log_error(f"Scythe import: {name}: no normal")
    rough = node(E.MaterialExpressionConstant, r=0.86)
    MEL.connect_material_property(rough, "", P.MP_ROUGHNESS)
    MEL.recompile_material(material)


def import_props(looks, made):
    for path in sorted(glob.glob(os.path.join(ART, "Props", "SM_*.fbx"))):
        name = os.path.splitext(os.path.basename(path))[0]
        ui = unreal.FbxImportUI()
        ui.automated_import_should_detect_type = False
        ui.import_as_skeletal = False
        ui.import_textures = False
        ui.import_materials = False
        ui.import_animations = False
        ui.mesh_type_to_import = unreal.FBXImportType.FBXIT_STATIC_MESH
        ui.static_mesh_import_data.set_editor_property("combine_meshes", True)
        run_import(path, f"{ROOT}/Props", name, ui)
        mesh = LIB.load_asset(f"{ROOT}/Props/{name}")
        if not mesh:
            unreal.log_error(f"Scythe import: {name} did not import")
            continue
        if "Rock" not in made:
            made["Rock"] = make_material("Rock", looks["Rock"])
        mesh.set_material(0, made["Rock"])


def dress(mesh, looks, made):
    slots = mesh.get_editor_property("materials")
    for index, slot in enumerate(slots):
        name = str(slot.get_editor_property("material_slot_name"))
        if name not in looks:
            unreal.log_warning(f"Scythe import: no look for material slot {name}")
            continue
        if name not in made:
            made[name] = make_material(name, looks[name])
        slot.set_editor_property("material_interface", made[name])
        slots[index] = slot  # iterating gives copies, so write the slot back
    mesh.set_editor_property("materials", slots)


def art_stamp():
    digest = hashlib.md5()
    for path in sorted(glob.glob(os.path.join(ART, "**", "*.*"), recursive=True)):
        digest.update(os.path.basename(path).encode())
        with open(path, "rb") as f:
            digest.update(f.read())
    return digest.hexdigest()


def import_audio():
    for file in sorted(glob.glob(os.path.join(ART, "Audio", "*.wav"))):
        name = os.path.splitext(os.path.basename(file))[0]
        run_import(file, f"{ROOT}/Audio", name)
        sound = LIB.load_asset(f"{ROOT}/Audio/{name}")
        if sound and name == "S_Music":
            sound.set_editor_property("looping", True)


def import_all():
    with open(os.path.join(ART, "materials.json")) as f:
        looks = json.load(f)
    # The classic FBX importer gives predictable asset names; Interchange renames things.
    console = unreal.SystemLibrary.execute_console_command
    console(None, "Interchange.FeatureFlags.Import.FBX 0")
    meshes, clips, made = 0, 0, {}
    try:
        for folder in ("Materials", "Textures", "Fx", "Props"):  # generated by this script, rebuilt every time
            if LIB.does_directory_exist(f"{ROOT}/{folder}"):
                LIB.delete_directory(f"{ROOT}/{folder}")
        for mesh_file in sorted(glob.glob(os.path.join(ART, "SK_*.fbx"))):
            who = os.path.basename(mesh_file)[3:-4]
            folder = f"{ROOT}/{who}"
            if LIB.does_directory_exist(folder):
                LIB.delete_directory(folder)
            mesh = import_fbx(mesh_file, folder, f"SK_{who}")
            if not mesh:
                continue
            meshes += 1
            # Lighter copies for when a model is small on the screen; ScytheAnimSet.cpp says from which size on.
            if not unreal.SkeletalMeshEditorSubsystem.regenerate_lod(mesh, 3):
                unreal.log_warning(f"Scythe import: no lighter copies of {who}")
            try:
                dress(mesh, looks, made)
            except Exception as error:  # a wrong colour should not stop the animations
                unreal.log_error(f"Scythe import: materials for {who} failed: {error}")
            for clip_file in sorted(glob.glob(os.path.join(ART, f"A_{who}_*.fbx"))):
                clips += bool(import_fbx(clip_file, folder, os.path.basename(clip_file)[:-4], mesh.skeleton))
        for step in (import_effects, lambda: import_props(looks, made), lambda: make_ground("M_Floor", "T_Floor", 640.0), lambda: make_ground("M_Wall", "T_Rock", 420.0)):
            try:
                step()
            except Exception as error:  # the fight still works without them
                unreal.log_error(f"Scythe import: effects or props failed: {error}")
    finally:
        console(None, "Interchange.FeatureFlags.Import.FBX 1")
    import_audio()
    LIB.save_directory(ROOT, only_if_is_dirty=False, recursive=True)
    unreal.log(f"Scythe import: {meshes} models, {clips} animations, {len(made)} materials")
    if meshes == 2 and clips == len(glob.glob(os.path.join(ART, "A_*.fbx"))):
        os.makedirs(os.path.dirname(STAMP), exist_ok=True)
        with open(STAMP, "w") as f:
            f.write(art_stamp())


def start():
    """Imports once the asset registry is loaded, if the art changed since the last import."""
    def tick(_delta):
        if unreal.AssetRegistryHelpers.get_asset_registry().is_loading_assets():
            return
        unreal.unregister_slate_post_tick_callback(handle)
        old = open(STAMP).read() if os.path.exists(STAMP) else ""
        if old != art_stamp() or not LIB.does_asset_exist(f"{ROOT}/Lyra/SK_Lyra"):
            import_all()

    handle = unreal.register_slate_post_tick_callback(tick)
