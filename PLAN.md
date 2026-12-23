# Game plan: anime heroine vs. monster (Unreal Engine + Blender)

## Scope (keep it this small)
One arena, one original adult anime-style heroine with a scythe, one monster boss.
Move, attack, dodge, two health bars, win/lose screen. Nothing else in v1.

## Token rules
- Goal: whole project within 10% of usage. The split below is a target, not a guarantee.
- One part = one new chat. Check usage before and after each part.
- No swarms or subagents. Use a smaller model (Sonnet) by default.
- Disable plugins/connectors you don't need: each one adds to every chat.
- Start each chat with: "Read PLAN.md, do Part N only, then update Progress. Be brief."
- Run the chats in Claude Code on your own computer (Unreal and Blender are there).

## Setup (MCPs)
- Unreal: Epic's built-in "Unreal MCP" plugin (UE 5.8, experimental).
- Blender: one Blender MCP server (official Blender Lab one, or community ahujasid/blender-mcp).
- Obsidian: no MCP needed, the vault is a folder of Markdown files.

## Parts
| # | Part | Done when | Budget |
|---|------|-----------|--------|
| 1 | Read vault, write 1-page design (docs/design.md); connect both MCPs | Both MCPs respond | 1% |
| 2 | Unreal Third Person template, arena, camera, controls, debug menu (Tab) | You can move in the arena, menu opens | 1.5% |
| 3 | Scythe combo, dodge, health for player | Attack hits a dummy | 1.5% |
| 4 | Monster: chase, attack, health, death; win/lose screen | Full fight works with placeholders | 2% |
| 5 | Models in Blender (reuse a free rigged base if license allows), export FBX | Both models move in Unreal | 2% |
| 6 | Effects, sound, bug fixes, package the build | Playable Mac .app | 1% |
| - | Reserve | | 1% |

If a part runs over budget, stop and simplify. Placeholders that play beat unfinished art.

## Progress
(each chat adds one line here)
- Part 1 (partly done): vault checked by keyword, design written in docs/design.md.
  Still open: confirm Blender and UE 5.8 are installed, check the graphics card, connect both MCPs.
- Part 1 (still open): cloud session has no Unreal/Blender/Xcode, so versions and MCPs are unchecked; run setup on the Mac.
- Part 1 (still open): added tools/setup-mac.sh (versions, uv, Blender add-on, claude mcp add); tested with stubs only, not yet run on the Mac.

Files for each chat: tasks/part-1.md ... tasks/part-6.md.
- Part 2 (code written, not yet built): C++ project in Game/ (courtyard, camera, WASD/mouse, Tab menu). Open Game/Scythe.uproject in UE 5.8, let it build, press Play.
- Part 3 (code written, not yet built): LyraCombat plugin in Game/Plugins (chosen over the first version, which is removed): scythe, 20/20/35 combo, heavy 50, dodge, health bar. Wired to Lyra's clips, the Tab menu and the Part 4 fight; see its README.
- Part 5 (assets done, not yet run in Unreal): anime Lyra (long hair, dress, scythe) and rocky Stone Maw with 15 clips from art/build_models.py; files in Game/Art are auto-imported on editor start. Mouse/Space play her clips, Stone Maw cycles his. Bones "scythe" and "scythe_tip" are for hit checks in Part 3; Part 4 should build on AStoneMaw.
- Part 4 (code written, not yet built): Stone Maw AI (paw 15, dash 20, slam 30, faster below 50%), boss bar, subtitles, closing gate, win/lose screens with Restart, two debug buttons. Parts 2, 3 and 5 are merged on this branch; the training dummy is no longer spawned.
- Part 6 (code written, not yet built): parts 2-5 merged on claude/quirky-franklin-ol5cqn; slash arc, slam dust, core glow, own sounds and music; tools/package-mac.sh builds the app.
