#!/bin/zsh
# Double-click to play Scythe without opening the editor.
G="${0:A:h}"
exec "/Volumes/Storage/Epic Games/UE_5.8/Engine/Binaries/Mac/UnrealEditor.app/Contents/MacOS/UnrealEditor" "$G/Scythe.uproject" -game -windowed -ResX=1280 -ResY=720 -abslog="$G/Saved/play.log" >/dev/null 2>&1
