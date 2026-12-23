# Lyra Combat (Part 3)

Not compiled or tested yet: written without Unreal.

## Setup
1. `Plugins/LyraCombat` must sit next to the `.uproject` file (move it if the project is in a subfolder).
2. Install Xcode, open the project and accept the offer to build the plugin.
   If it cannot build, add any empty C++ class to the project first (Tools > New C++ Class).
3. Add `Lyra Combat` component to the player character (BP_ThirdPersonCharacter).
4. Drag `LyraTrainingDummy` (Plugins C++ classes) into the level, centre about 90 units above the floor.

If Part 2 has its own Tab menu, bind it to the component's `bGodMode` and `bShowHitZones`
and remove the Tab block in `ReadInput` and the debug text in `BuildHud`.

## Check
- LMB x3: dummy loses 20, 20, 35. RMB: 50.
- Space: dash along WASD, no damage during it.
- Tab, then 3: health bar drops by 10. With 1 (God mode) on, it does not.
- Tab, then 2: hit zones are drawn, red on hit, yellow on miss.
