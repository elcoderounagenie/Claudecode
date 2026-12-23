# Unreal runs this file when the editor starts.
import unreal
import scythe_import

if not unreal.SystemLibrary.is_unattended():
    scythe_import.start()
