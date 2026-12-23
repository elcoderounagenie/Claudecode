"""Imports Game/Art/*.fbx into /Game/Characters when the editor starts.

Only missing assets are imported. To refresh after re-exporting from Blender, run in the
editor's Python console:  import scythe_import; scythe_import.import_all(True)
"""
import glob
import os
import unreal

ART = os.path.join(unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_dir()), "Art")
ROOT = "/Game/Characters"
LIB = unreal.EditorAssetLibrary


def import_fbx(path, target, asset_class, skeleton=None):
    """Imports one file into a scratch folder, then moves the asset we want to `target`."""
    folder, name = target.rsplit("/", 1)
    into = folder if asset_class is unreal.SkeletalMesh else f"{folder}/Import_{name}"
    ui = unreal.FbxImportUI()
    ui.automated_import_should_detect_type = False
    ui.import_as_skeletal = True
    ui.create_physics_asset = False
    ui.import_textures = False
    is_mesh = asset_class is unreal.SkeletalMesh
    ui.import_mesh = is_mesh
    ui.import_materials = is_mesh
    ui.import_animations = not is_mesh
    ui.mesh_type_to_import = unreal.FBXImportType.FBXIT_SKELETAL_MESH if is_mesh else unreal.FBXImportType.FBXIT_ANIMATION
    if skeleton:
        ui.skeleton = skeleton
    task = unreal.AssetImportTask()
    task.filename = path
    task.destination_path = into
    task.destination_name = name
    task.automated = True
    task.replace_existing = True
    task.save = False
    task.options = ui
    unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks([task])

    for found in LIB.list_assets(into, recursive=True):
        asset = LIB.load_asset(found)
        if isinstance(asset, asset_class) and (not is_mesh or asset.get_name() == name):
            if asset.get_path_name().split(".")[0] != target:
                if LIB.does_asset_exist(target):
                    LIB.delete_asset(target)
                LIB.rename_asset(asset.get_path_name().split(".")[0], target)
            if not is_mesh:
                LIB.delete_directory(into)
            return LIB.load_asset(target)
    unreal.log_error(f"Scythe import: no {asset_class.__name__} came out of {path}")
    return None


def import_all(force=False):
    # The classic FBX importer gives predictable asset names; Interchange renames things.
    console = unreal.SystemLibrary.execute_console_command
    console(None, "Interchange.FeatureFlags.Import.FBX 0")
    count = 0
    try:
        for mesh_file in sorted(glob.glob(os.path.join(ART, "SK_*.fbx"))):
            who = os.path.basename(mesh_file)[3:-4]
            target = f"{ROOT}/{who}/SK_{who}"
            if force or not LIB.does_asset_exist(target):
                mesh = import_fbx(mesh_file, target, unreal.SkeletalMesh)
                count += 1
            else:
                mesh = LIB.load_asset(target)
            if not mesh:
                continue
            for anim_file in sorted(glob.glob(os.path.join(ART, f"A_{who}_*.fbx"))):
                target = f"{ROOT}/{who}/{os.path.basename(anim_file)[:-4]}"
                if force or not LIB.does_asset_exist(target):
                    import_fbx(anim_file, target, unreal.AnimSequence, mesh.skeleton)
                    count += 1
    finally:
        console(None, "Interchange.FeatureFlags.Import.FBX 1")
    if count:
        LIB.save_directory(ROOT, only_if_is_dirty=False, recursive=True)
        unreal.log(f"Scythe import: {count} FBX files processed into {ROOT}")


def start():
    """Runs import_all once the asset registry is loaded; before that, existing assets look missing."""
    def tick(_delta):
        if unreal.AssetRegistryHelpers.get_asset_registry().is_loading_assets():
            return
        unreal.unregister_slate_post_tick_callback(handle)
        import_all()

    handle = unreal.register_slate_post_tick_callback(tick)
