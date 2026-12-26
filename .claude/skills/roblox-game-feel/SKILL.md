---
name: roblox-game-feel
description: Design or review player feedback in Roblox games. Use for Luau game feel, hit feedback, camera movement, UI animation, sound cues, VFX, and reward presentation. Use it when an action feels unclear, flat, distracting, or uncomfortable.
---

# Roblox game feel

Finish the sentence “After I ___, I should know ___.” Identify where the player is looking and what they must do next. Keep that area readable throughout the effect.

## Work with the available context

Use the project files or excerpts the user provides. In a chat without project access, ask for the relevant event handler only if it would change the advice. A design review can start from a description of the action. This skill is self-contained and requires no external downloads at runtime.

## Trace the action

For an existing project, follow the input through the local response, the authoritative result, the visible outcome, and cleanup. Find the event and the code that owns each stage. Distinguish observed behavior from assumptions. If the user wants design advice only, give a concrete recommendation without editing their project.

Immediate feedback can acknowledge an input. Reserve claims of success for the system that decides the outcome. If confirmation is delayed, interrupted, or denied, make sure the UI can return to a truthful state.

## Choose a cue that answers the question

| Player question | First cue | Optional reinforcement | Check |
| --- | --- | --- | --- |
| Did the button register? | Compress its visible face | Spring back with a quiet click | Keep the hit area fixed and cancel on drag-out |
| Did my attack connect? | Mark the contact point | Match the sound to the material | A miss and a blocked hit should read differently |
| Was that a critical hit? | Give the marker a distinct shape | Use a stronger accent and clearer number | Keep the next target visible |
| Did I land safely? | Settle the character pose on contact | Add local dust and a surface sound | Avoid camera motion on routine steps |
| Where did my item go? | Highlight the receiving slot | Move an icon toward it and pulse on arrival | Inventory stays correct if animation is skipped |
| What did I unlock? | Show the name and new capability | Add a short reveal for a first discovery | Repeat rewards have a quick path to the result |
| What hurt me? | Indicate direction and health change | Use an edge accent or a distinct sound | The hazard stays visible with effects enabled |

## Tune the response

- **Timing.** Align the audible impact with visible contact. Separate anticipation, impact and recovery. Let the player act again as soon as the mechanics allow.
- **Intensity.** Start small for frequent actions. Save stronger contrast for meaningful changes. When a result is unclear, try better placement or timing before adding layers.
- **Motion.** Pick the object that should appear to react. Prefer local motion for routine events. Use a single owner for camera offsets and field of view. Smooth motion with elapsed time so frame rate does not set the duration.
- **Sound and particles.** Cap overlapping voices and bursts. Keep important alerts audible during repeated input. Merge repeated numbers for the same target when they begin to obscure it.
- **Interruption.** Cancel stale tweens and delayed callbacks. Release temporary instances and event connections. Restore camera, UI and audio on respawn, scene change, menu closure and cancellation. Avoid restoring stale state over a newer effect.
- **Comfort.** Provide reduced motion, reduced flashes and sound controls. Pair colors with shape or text. Keep outcomes understandable in silence.

Derive tuning from the project's action cadence, target devices and player needs. When proposing settings, label them as starting points and explain what would justify changing them. Do not infer dopamine levels or player enjoyment from a script.

## Verify the change

Compare the same action with the effect enabled, reduced and absent. Try rapid repeats, a rejected action and an interruption during recovery. Check touch, keyboard and controller where supported. Ask a tester what changed and what they can do next.

When giving recommendations, include the trigger, the player's question, the proposed sequence and a failure check. For implementation work, report which paths changed, what was tested and what still needs a Studio playtest.
