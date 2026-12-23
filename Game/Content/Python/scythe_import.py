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
        for folder in ("Materials", "Textures"):  # generated by this script, rebuilt every time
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
            try:
                dress(mesh, looks, made)
            except Exception as error:  # a wrong colour should not stop the animations
                unreal.log_error(f"Scythe import: materials for {who} failed: {error}")
            for clip_file in sorted(glob.glob(os.path.join(ART, f"A_{who}_*.fbx"))):
                clips += bool(import_fbx(clip_file, folder, os.path.basename(clip_file)[:-4], mesh.skeleton))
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
