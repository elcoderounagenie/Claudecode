# Unreal runs this file when the editor starts.
import unreal
import scythe_import

# With -game there is no editor, and the import's asset calls would crash.
playing = "-game" in unreal.SystemLibrary.get_command_line().lower().split()
if not playing and not unreal.SystemLibrary.is_unattended():
    scythe_import.start()
