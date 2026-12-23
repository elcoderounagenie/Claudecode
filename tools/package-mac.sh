#!/bin/sh
# Builds the Mac app (Shipping, so the Tab debug menu is gone) into Game/Dist.
# Open the project in the editor once first, so models and sounds are imported and saved.
set -e
UE="${UE_ROOT:-/Users/Shared/Epic Games/UE_5.8}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
if [ ! -f "$ROOT/Game/Content/Characters/Lyra/SK_Lyra.uasset" ]; then
    echo "Models are not imported yet: open Game/Scythe.uproject in Unreal once, then run this again." >&2
    exit 1
fi
"$UE/Engine/Build/BatchFiles/RunUAT.sh" BuildCookRun \
    -project="$ROOT/Game/Scythe.uproject" -noP4 -platform=Mac -clientconfig=Shipping \
    -build -cook -stage -pak -archive -archivedirectory="$ROOT/Game/Dist"
echo "Done. The app is in $ROOT/Game/Dist"
