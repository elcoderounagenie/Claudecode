#!/bin/bash
# Part 1 setup on the Mac: checks versions, installs uv and the Blender add-on,
# connects Blender to Claude Code. Safe to run again.
# Usage: bash tools/setup-mac.sh
set -u
export DISABLE_TELEMETRY=true
export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PROJECT="$ROOT/MonsterFight"
BLENDER="${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}"
UNREAL_DIR="${UNREAL_DIR:-/Users/Shared/Epic Games}"
problems=0
ok()   { echo "  OK    $*"; }
todo() { echo "  TODO  $*"; problems=$((problems + 1)); }

[ "$(uname -s)" = Darwin ] || { echo "Run this on the Mac."; exit 1; }

echo "1. Versions"
ok "macOS $(sw_vers -productVersion), $(sysctl -n machdep.cpu.brand_string)"
if xcode="$(xcodebuild -version 2>/dev/null)"; then ok "$(echo "$xcode" | head -1)"
else todo "Install Xcode from the App Store and open it once."; fi
unreal="$(ls -d "$UNREAL_DIR"/UE_* 2>/dev/null)"
case "$unreal" in
  *UE_5.8*) ok "Unreal Engine 5.8" ;;
  "") todo "Unreal not found in $UNREAL_DIR. Install 5.8 in Epic Games Launcher." ;;
  *) todo "Unreal 5.8 is needed. Found: $unreal" ;;
esac

echo "2. uv"
if ! command -v uvx >/dev/null; then
  if command -v brew >/dev/null; then brew install uv
  else curl -LsSf https://astral.sh/uv/install.sh | sh; fi
fi
if command -v uvx >/dev/null; then ok "$(uvx --version)"; else todo "Install uv."; fi

echo "3. Blender add-on"
if [ ! -x "$BLENDER" ]; then
  todo "Blender not found. Install it from blender.org into Applications."
elif pgrep -x Blender >/dev/null; then
  todo "Close Blender and run this script again."
elif command -v uvx >/dev/null; then
  ok "$("$BLENDER" --version | head -1)"
  addons="$("$BLENDER" --background --python-expr \
    "import bpy; print('ADDONS=' + bpy.utils.user_resource('SCRIPTS', path='addons', create=True))" \
    2>/dev/null | sed -n 's/^ADDONS=//p')"
  if [ -n "$addons" ] &&
     BLENDERMCP_ADDONS_DIR="$addons" uvx mcp-for-blender install-addon &&
     "$BLENDER" --background --python-exit-code 1 --python-expr \
       "import bpy; bpy.ops.preferences.addon_enable(module='blender_mcp'); assert 'blender_mcp' in bpy.context.preferences.addons; bpy.ops.wm.save_userpref()" >/dev/null
  then ok "Add-on installed and enabled"
  else todo "Add-on was not installed, see the messages above."; fi
fi

echo "4. Claude Code"
if ! command -v claude >/dev/null; then
  todo "The claude command was not found. Install Claude Code."
elif [ ! -f "$PROJECT/MonsterFight.uproject" ]; then
  todo "Create the Unreal project MonsterFight (Games, Third Person, Blueprint) in $ROOT, then run this again."
else
  cd "$PROJECT" || exit 1
  if claude mcp get blender >/dev/null 2>&1; then ok "Blender is already added"
  elif claude mcp add blender -e DISABLE_TELEMETRY=true -- uvx blender-mcp; then ok "Blender added"
  else todo "Could not add Blender to Claude Code."; fi
  if [ -f .mcp.json ]; then ok "Unreal config found (.mcp.json)"
  else todo "In Unreal: enable the Unreal MCP plugin, restart the editor, generate the Claude Code config."; fi
fi

echo
if [ "$problems" -eq 0 ]; then
  echo "Done. Open Unreal and Blender, run 'claude' in $PROJECT and type /mcp."
else
  echo "$problems step(s) left, see TODO above. Then run this script again."; exit 1
fi
