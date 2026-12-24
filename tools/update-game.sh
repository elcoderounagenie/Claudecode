#!/bin/bash
# Compiles the code and imports the art after a change. Does not start the game, and runs at low priority so the Mac stays cool.
set -e
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
UE="${UE:-/Volumes/Storage/Epic Games/UE_5.8}"
LOG="$ROOT/Game/Saved/Logs/import-art.log"
nice -n 15 "$UE/Engine/Build/BatchFiles/Mac/Build.sh" ScytheEditor Mac Development "$ROOT/Game/Scythe.uproject" -waitmutex | grep -E 'error|Result:'
[ "$1" = "--code" ] && exit
nice -n 15 "$UE/Engine/Binaries/Mac/UnrealEditor-Cmd" "$ROOT/Game/Scythe.uproject" -run=pythonscript -script="$ROOT/tools/import_art.py" -unattended -nosplash -nullrhi -abslog="$LOG" > /dev/null 2>&1 || true
grep -E 'Scythe import' "$LOG" || { echo "Import failed, see $LOG"; exit 1; }
