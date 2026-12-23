# Lyra Combat (Part 3)

Not compiled or tested yet: written without Unreal.

`AScytheCharacter` creates the component itself, so no setup in the editor is needed.
The Tab menu (`AScythePlayerController`) switches `bGodMode` and `bShowHitZones`.

## Check
- LMB x3: Stone Maw loses 20, 20, 35. RMB: 50.
- Space: dash along WASD (forward if no key is held), no damage during it.
- Tab > Hurt player (10): health drops by 10. With invincibility on, it does not.
- Tab > Toggle hit zones: drawn on each attack, red on hit, yellow on miss.

`LyraTrainingDummy` is not spawned; drag it into a level to use it.
