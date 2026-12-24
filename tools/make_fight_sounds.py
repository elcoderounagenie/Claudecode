"""Designs the fight sounds with the sound-effects skill (synthesis only, no licences) and puts them in Game/Art/Audio.

Run:  python tools/make_fight_sounds.py <folder of the sound-effects skill> <new work folder>     (Python 3.10+ with NumPy)
tools/make_sounds.py still makes the music, win and lose sounds.
"""
import glob, os, re, shutil, subprocess, sys
SKILL, WORK = sys.argv[1], sys.argv[2]
sys.path.insert(0, os.path.join(SKILL, "scripts"))
from sfxkit import call, crack, decay, fm, lp, hp, bp, modal, noise, rumble, save, sound, swell, thump, tone, whoosh

NAMES = {}
def add(name, layers, chain=None, category="impact", variants=1, vary=None, **extra):
    sid = re.sub(r"(?<!^)(?=[A-Z])", "_", name[2:]).lower(); NAMES[sid] = name
    return sound(sid, category, name, layers, chain, variants=variants, vary=vary or {"pitch_cents": 90, "time_pct": 6, "gain_db": 1.5}, crackle=True, **extra)

room = lambda size, decay_s, mix: {"room": {"size": size, "decay": decay_s, "mix": mix}}
def gravel(start, length, gain, top=3800):  # loose stones: short knocks, thinning out
    out = []
    for i in range(9):
        t = start + length * (i / 9) ** 1.5 + .013 * (i * 7 % 5)
        out.append(modal(t, .10, 330 + (i * 397 % 900), 5, 5, .75, gain - i * 1.6 - (i * 5 % 4)))
    return out + [noise(start, length, "pink", decay(length, .01), bp(top * .5, .8), gain - 5)]
ring = lambda start, hz, length, gain: modal(start, length, hz, 95, 7, .85, gain, 12)
shimmer = lambda start, length, hz, gain: [fm(start, length, hz, 1.41, [[0, 2.2, "db"], [length, .2]], swell(length, .6), gain), fm(start, length, hz * 1.503, 1.41, [[0, 1.6, "db"], [length, .15]], swell(length, .7), gain - 5)]

SOUNDS = [
    # Lyra
    add("S_Swing", [whoosh(0, .26, 500, 2600, 0, 1.6), whoosh(.02, .20, 2400, 7000, -11, 2.4, "white"), tone(.05, .18, [[0, 1900], [.18, 1300]], "sine", swell(.18), -27)], variants=3, trim_db=-7),
    add("S_SwingHeavy", [whoosh(0, .62, 160, 1500, 0, 1.3, peak=.78), whoosh(.18, .42, 1200, 5200, -9, 2, "white", peak=.7), tone(.1, .5, [[0, 60], [.5, 95]], "sine", swell(.5), -8)], trim_db=-5, variants=2),
    add("S_Dash", [whoosh(0, .34, 300, 3200, 0, 1.1, peak=.28), noise(0, .3, "white", decay(.3, .02), hp(3500), -16), thump(0, 130, 60, .16, -9)], variants=2, trim_db=-6),
    add("S_Jump", [whoosh(0, .22, 350, 1500, 0, 1.2, peak=.3), thump(0, 150, 80, .10, -5)], variants=2, trim_db=-11),
    add("S_DoubleJump", [whoosh(0, .3, 500, 3000, 0, 1.3, peak=.35), *shimmer(0, .4, 740, -15), thump(0, 170, 90, .1, -8)], category="magic", trim_db=-9),
    add("S_Land", [thump(0, 120, 55, .16, 0), *gravel(.005, .16, -17), noise(0, .12, "brown", decay(.12), lp(900), -6)], variants=2, trim_db=-9),
    add("S_Step", [thump(0, 170, 90, .06, -4), noise(0, .07, "pink", decay(.07, .002), bp(1500, .8), -7), noise(.03, .07, "pink", decay(.07, .01), bp(3200, 1), -15)], variants=3, trim_db=-18),
    add("S_LyraHurt", [thump(0, 190, 70, .22, 0), crack(0, -7, 1800), noise(0, .14, "pink", decay(.14), bp(900, .8), -7), ring(.0, 1250, .3, -24)], variants=2, trim_db=-5),
    add("S_Crescent", [whoosh(0, .5, 400, 4200, 0, 1.4, peak=.35), *shimmer(.05, .8, 587, -9), ring(.10, 880, .9, -17), noise(.12, .7, "white", decay(.7, .05), bp([[0, 6500], [.7, 1800]], 1.6), -15), tone(.05, .5, [[0, 160], [.5, 60]], "sine", decay(.5, .02), -6)], room(1.4, 1.1, .2), "magic", trim_db=-3),
    add("S_Harvest", [tone(0, 2.0, [[0, 73.4], [.5, 146.8], [2.0, 73.4]], "saw", swell(2.0, .35), -13, lp([[0, 300], [.6, 2200], [2.0, 250]])), *[whoosh(.30 + i * .22, .34, 300 + 60 * i, 3000 + 500 * i, -2, 1.4) for i in range(5)],
                      *shimmer(.2, 1.7, 440, -11), *[ring(.42 + i * .22, hz, .9, -18) for i, hz in enumerate((587, 740, 880, 1175, 1480))], thump(.32, 160, 45, .5, -2), thump(1.32, 150, 38, .8, 0), rumble(1.3, 140, .8, -8)], room(2, 1.8, .25), "magic", trim_db=0),
    add("S_Ready", [ring(0, 1175, .5, -4), ring(.07, 1760, .6, -7), noise(0, .2, "white", decay(.2, .02), hp(7000), -26)], room(1, .7, .15), "ui", trim_db=-14),
    # blade on stone
    add("S_Hit", [crack(0, 0, 3000), thump(0, 210, 75, .20, 0), ring(.001, 1480, .45, -13), ring(.002, 2230, .3, -18), modal(0, .16, 420, 7, 6, .8, -5), *gravel(.02, .3, -17)], variants=3, trim_db=-3),
    # Stone Maw
    add("S_MawStep", [thump(0, 85, 34, .42, 0), rumble(0, 170, .45, -5), modal(.005, .2, 190, 5, 6, .5, -9), *gravel(.03, .35, -16)], variants=3, trim_db=-8),
    add("S_MawSwing", [whoosh(0, .62, 90, 900, 0, 1, "brown", .65), whoosh(.1, .5, 500, 2100, -9, 1.2, peak=.6), *gravel(.1, .4, -22)], variants=2, trim_db=-5),
    add("S_MawHurt", [call("maw", "hurt", 0, 0), thump(0, 130, 45, .3, -5), *gravel(.02, .4, -16)], variants=2, trim_db=-5),
    add("S_Slam", [crack(0, -2, 1600, .014), thump(0, 120, 30, .95, 2), rumble(0, 230, 1.5, -2), noise(0, .5, "brown", decay(.5, .004), lp([[0, 3800], [.5, 300]]), 0), modal(0, .3, 140, 5, 8, .7, -5), *gravel(.08, 1.1, -10)], room(1.8, 1.2, .16), variants=2, trim_db=0),
    add("S_MawCharge", [tone(0, 1.2, [[0, 42], [1.2, 74]], "saw", swell(1.2), -3, lp([[0, 160], [1.2, 900]]), tremolo={"rate_hz": 31, "depth": .6}), rumble(0, 160, 1.2, -5, .5), noise(.2, 1.0, "pink", swell(1.0), bp([[0, 500], [1.0, 1700]], 1), -14)], trim_db=-6),
    add("S_Spike", [crack(0, -3, 2400), thump(0, 150, 48, .35, 0), modal(0, .25, 260, 6, 8, .85, -3), whoosh(0, .22, 400, 2600, -9, 1.2, peak=.3), *gravel(.03, .5, -11)], variants=3, trim_db=-4),
    add("S_RockLift", [rumble(0, 190, 1.1, 0, .35), noise(0, 1.0, "brown", swell(1.0, .4), bp(420, .7), -3, ), *gravel(.05, .5, -10), *gravel(.55, .5, -12)], trim_db=-6),
    add("S_RockThrow", [whoosh(0, .7, 80, 850, 0, .9, "brown", .35), call("maw", "attack", 0, -7)], trim_db=-4),
    add("S_Explosion", [crack(0, 0, 2200, .012), thump(0, 135, 28, 1.1, 2), noise(0, 1.1, "brown", decay(1.1, .004), lp([[0, 6500], [.25, 1300], [1.1, 180]]), 2), noise(0, .35, "pink", decay(.35, .002), bp(900, .7), -4), rumble(.05, 150, 2, -3), *gravel(.18, 1.2, -13)], room(2.2, 1.6, .18), "scifi", variants=2, trim_db=0),
    add("S_MawRoar", [call("maw", "alert", 0, 2), tone(0, 2.3, [[0, 48], [.4, 68], [1.6, 60], [2.3, 36]], "saw", [[0, 0], [.18, 1], [1.7, .85], [2.3, 0]], -1, lp([[0, 350], [.4, 1500], [2.3, 260]]), {"rate_hz": 5.3, "depth_cents": 60}, {"rate_hz": 37, "depth": .65}),
                      noise(0, 2.3, "pink", [[0, 0], [.2, 1], [1.7, .7], [2.3, 0]], bp([[0, 380], [.4, 1050], [2.3, 300]], .9), 0), rumble(0, 130, 2.6, -1, .15)], {**room(2.6, 2.4, .26), "saturation": {"drive": .45, "mix": .6}}, trim_db=0),
    add("S_FireFall", [noise(0, 1.1, "pink", swell(1.1, .9), bp([[0, 1700], [1.1, 420]], .8), 0), tone(0, 1.1, [[0, 520], [1.1, 170]], "sine", swell(1.1, .85), -15), noise(0, 1.1, "white", swell(1.1, .8), hp(4500), -20)], variants=2, trim_db=-9),
    add("S_MawDeath", [call("maw", "death", 0, 1), tone(0, 2.8, [[0, 74], [2.8, 26]], "saw", decay(2.8, .1), -3, lp([[0, 1100], [2.8, 120]]), None, {"rate_hz": 27, "depth": .6}), *gravel(.5, 1.6, -9), thump(1.05, 100, 27, 1.3, 1), rumble(1.0, 200, 2.4, -1), *gravel(1.2, 1.8, -9)], room(2.4, 2.2, .22), trim_db=0),
]
os.makedirs(WORK); project = os.path.join(WORK, "fight.json")
save(project, "Scythe fight", SOUNDS, voices={"maw": {"kind": "critter", "size": 2.5, "pitch": 58, "range": 9, "rate": 2.2}},
     flows=[{"name": "slam lands", "sounds": ["maw_swing", "slam"], "gap": -.1}, {"name": "light combo", "sounds": ["swing", "hit", "swing", "hit"], "gap": -.12}])
render = os.path.join(WORK, "render")
if subprocess.run([sys.executable, os.path.join(SKILL, "scripts", "sfx.py"), "render", project, "--output", render]).returncode: sys.exit(1)
AUDIO = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "Game", "Art", "Audio")
for sid, name in NAMES.items():
    files = sorted(f for f in glob.glob(os.path.join(render, "**", "*.wav"), recursive=True) if re.fullmatch(sid + r"([_-]?\d+)?\.wav", os.path.basename(f)))
    if not files: print("no file for", sid)
    for i, f in enumerate(files): shutil.copyfile(f, os.path.join(AUDIO, f"{name}{'' if i == 0 else f'_{i + 1}'}.wav"))
