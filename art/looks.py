"""Materials and textures. One table drives Blender, and Game/Art/materials.json drives Unreal."""
import json, os
import bpy
import numpy as np

ART = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "Game", "Art")
TEX = os.path.join(ART, "Textures")

# colour, roughness, metallic, glow; colour multiplies the texture when there is one
LOOKS = {
    # "flat" is how much of the colour glows by itself: it keeps anime shadows light
    "Skin": dict(color=(.93, .66, .56), rough=.8, flat=.30), "Face": dict(color=(1, 1, 1), rough=.8, base="T_Face.png", flat=.30),
    "Hair": dict(color=(1, 1, 1), rough=.5, base="T_Hair.png", flat=.28), "Ink": dict(color=(.035, .025, .05), rough=1, flat=.6, culled=True),
    "Dress": dict(color=(.03, .42, .47), rough=.75, flat=.22), "White": dict(color=(.86, .86, .90), rough=.8, flat=.22),
    "Sash": dict(color=(.035, .05, .16), rough=.6, flat=.22), "Gold": dict(color=(.85, .55, .16), rough=.35, metal=.6, flat=.15),
    "Boot": dict(color=(.03, .03, .055), rough=.4, flat=.15),
    "Metal": dict(color=(.55, .56, .58), rough=.28, metal=1),
    "Shaft": dict(color=(.016, .014, .022), rough=.32, metal=.35),
    "Blade": dict(color=(.42, .46, .50), rough=.22, metal=1),
    "Steel": dict(color=(.055, .045, .13), rough=.28, metal=.55, flat=.25),
    "Tide": dict(color=(.01, .17, .30), rough=.25, glow=.7), "Crystal": dict(color=(.02, .42, .55), rough=.15, glow=1.1),
    "Glow": dict(color=(.03, .75, .80), rough=.4, glow=6),
    "Edge": dict(color=(.02, .62, .55), rough=.25, glow=1.0),
    "Skirt": dict(color=(1, 1, 1), rough=.75, base="T_Skirt.png", flat=.22), "Panel": dict(color=(1, 1, 1), rough=.65, base="T_Panel.png", flat=.22),
    "Stone": dict(color=(1, 1, 1), rough=.88, base="T_Maw.jpg", normal="T_Maw_N.png", emissive="T_Maw_E.jpg", glow=5),
    "Rock": dict(color=(1, 1, 1), rough=.92, base="T_Rock.png", normal="T_Rock_N.png"),
}

def image(name, data=False):
    img = bpy.data.images.load(os.path.join(TEX, name), check_existing=True)
    img.colorspace_settings.name = "Non-Color" if data else "sRGB"
    return img

def material(name):
    m = bpy.data.materials.get(name)
    if m: return m
    L = LOOKS[name]
    m = bpy.data.materials.new(name); m.use_nodes = True
    N, link = m.node_tree.nodes, m.node_tree.links.new
    p = next(n for n in N if n.type == "BSDF_PRINCIPLED")
    p.inputs["Base Color"].default_value = (*L["color"], 1)
    p.inputs["Roughness"].default_value = L["rough"]; p.inputs["Metallic"].default_value = L.get("metal", 0)
    def tex(file, data=False):
        t = N.new("ShaderNodeTexImage"); t.image = image(file, data); return t
    if "base" in L:
        t = tex(L["base"]); mix = N.new("ShaderNodeMix"); mix.data_type = "RGBA"; mix.blend_type = "MULTIPLY"
        mix.inputs[0].default_value = 1; mix.inputs[7].default_value = (*L["color"], 1)
        link(t.outputs[0], mix.inputs[6]); link(mix.outputs[2], p.inputs["Base Color"])
    if "normal" in L:
        n = N.new("ShaderNodeNormalMap"); link(tex(L["normal"], True).outputs[0], n.inputs["Color"]); link(n.outputs[0], p.inputs["Normal"])
    if L.get("flat"):
        p.inputs["Emission Strength"].default_value = L["flat"]; p.inputs["Emission Color"].default_value = (*L["color"], 1)
        if "base" in L: link(mix.outputs[2], p.inputs["Emission Color"])
    if L.get("culled"):  # Unreal hides back faces by itself
        out = next(n for n in N if n.type == "OUTPUT_MATERIAL"); g = N.new("ShaderNodeNewGeometry"); x = N.new("ShaderNodeMixShader"); c = N.new("ShaderNodeBsdfTransparent")
        ray = N.new("ShaderNodeLightPath"); any_ = N.new("ShaderNodeMath"); any_.operation = "MAXIMUM"
        link(g.outputs["Backfacing"], any_.inputs[0]); link(ray.outputs["Is Shadow Ray"], any_.inputs[1]); link(any_.outputs[0], x.inputs[0]); link(p.outputs[0], x.inputs[1]); link(c.outputs[0], x.inputs[2]); link(x.outputs[0], out.inputs["Surface"])
    if L.get("glow"):
        p.inputs["Emission Strength"].default_value = L["glow"]
        if "emissive" in L: link(tex(L["emissive"]).outputs[0], p.inputs["Emission Color"])
        else: p.inputs["Emission Color"].default_value = (*L["color"], 1)
    return m

def write_table():
    with open(os.path.join(ART, "materials.json"), "w") as f: json.dump(LOOKS, f, indent=1)

# ---------------------------------------------------------------- painted textures
def make_lyra_textures():
    from PIL import Image, ImageDraw, ImageFilter
    os.makedirs(TEX, exist_ok=True)
    S = 160  # pixels per cm while painting; the face texture covers y -10..10 and 25 cm of height
    X = lambda y: (y + 10) * S; Z = lambda h: (24 - h) * S
    img = Image.new("RGB", (20 * S, 25 * S), (248, 213, 198))
    def layer(draw, blur=0):
        nonlocal img
        a = Image.new("RGBA", img.size, (0, 0, 0, 0)); draw(ImageDraw.Draw(a))
        if blur:
            solid = Image.new("RGBA", img.size, a.getpixel(tuple(int(v) for v in blur[1])) [:3] + (0,)); m = a.getchannel("A").filter(ImageFilter.GaussianBlur(blur[0] * S)); solid.putalpha(m); a = solid
        img = Image.alpha_composite(img.convert("RGBA"), a).convert("RGB")
    ell = lambda d, y, h, ry, rh, c: d.ellipse([X(y - ry), Z(h + rh), X(y + ry), Z(h - rh)], fill=c)
    def stroke(d, pts, widths, c):
        """Smooth brush line with changing width."""
        t = np.linspace(0, 1, 160); k = np.linspace(0, 1, len(pts)); pts = np.array(pts, float)
        fit = lambda v: np.polyval(np.polyfit(k, v, min(3, len(pts) - 1)), t)
        for y, h, w in zip(fit(pts[:, 0]), fit(pts[:, 1]), np.interp(t, np.linspace(0, 1, len(widths)), widths)): ell(d, y, h, w / 2, w / 2, c)
    for k in (1, -1):
        e = lambda y: k * y  # y grows towards the outside of the face
        layer(lambda d: ell(d, e(5.3), 6.6, 1.5, .8, (255, 130, 140, 125)), (.55, (X(e(5.3)), Z(6.6))))
        # eye white, clipped iris
        t = np.linspace(0, np.pi, 60)
        lid = [(e(3.95 - 2.25 * np.cos(a)), 10.0 + 2.35 * np.sin(a) ** .8) for a in t]; low = [(e(3.95 + 2.1 * np.cos(a)), 10.0 - 2.2 * np.sin(a) ** .75) for a in t]
        shape = [(X(y), Z(h)) for y, h in lid + low]
        mask = Image.new("L", img.size, 0); ImageDraw.Draw(mask).polygon(shape, fill=255)
        eye = Image.new("RGB", img.size, (252, 252, 255)); d = ImageDraw.Draw(eye); cy, ch = e(3.85), 10.0
        ell(d, cy, ch, 1.86, 2.38, (14, 52, 76))
        for i in range(90):
            f = i / 89; y0 = ch + 2.2 - 4.4 * f; half = 1.70 * np.sqrt(max(1 - ((y0 - ch) / 2.22) ** 2, 0))
            top, bot = np.array((10, 66, 98)), np.array((110, 245, 232)); d.rectangle([X(cy - half), Z(y0), X(cy + half), Z(y0 - .052)], fill=tuple(int(v) for v in top + (bot - top) * f ** 1.25))
        ell(d, cy, ch + .1, .78, 1.12, (6, 26, 48)); ell(d, cy, ch - 1.45, .95, .42, (190, 255, 246))
        shade = Image.new("L", img.size, 0); ImageDraw.Draw(shade).polygon([(X(y), Z(h)) for y, h in lid] + [(X(e(6.1)), Z(11.2)), (X(e(1.8)), Z(11.3))], fill=95)
        eye.paste((60, 70, 120), mask=shade.filter(ImageFilter.GaussianBlur(.12 * S)))
        ell(d := ImageDraw.Draw(eye), cy + .62, ch + 1.15, .62, .78, (255, 255, 255)); ell(d, cy - .72, ch - .95, .30, .36, (255, 255, 255)); ell(d, cy + .85, ch - .35, .16, .18, (230, 255, 255))
        img.paste(eye, mask=mask)
        ink = (46, 34, 58, 255)
        def lines(d):
            stroke(d, [(e(1.65), 10.4), (e(2.5), 11.9), (e(3.9), 12.55), (e(5.4), 11.9), (e(6.35), 10.6)], [.12, .34, .46, .50, .30], ink)
            for a, b, c2 in (((5.7, 11.5), (6.5, 11.7), (7.0, 12.2)), ((6.1, 10.9), (6.8, 10.95), (7.25, 11.3)), ((4.9, 12.2), (5.5, 12.6), (5.8, 13.1))): stroke(d, [(e(a[0]), a[1]), (e(b[0]), b[1]), (e(c2[0]), c2[1])], [.34, .2, .03], ink)
            stroke(d, [(e(3.0), 7.95), (e(4.2), 7.72), (e(5.5), 8.35)], [.05, .12, .10], (120, 78, 92, 255))
            stroke(d, [(e(2.4), 12.9), (e(3.9), 13.45), (e(5.6), 12.95)], [.03, .08, .03], (196, 134, 128, 255))
            stroke(d, [(e(2.2), 14.5), (e(3.9), 15.2), (e(5.9), 14.5)], [.16, .26, .06], (150, 152, 178, 255))
        layer(lines)
    def mouth(d):
        d.polygon([(X(y), Z(h)) for y, h in [(-.95, 4.05), (-.5, 3.92), (0, 4.0), (.5, 3.92), (.95, 4.05), (.55, 3.35), (0, 3.1), (-.55, 3.35)]], fill=(206, 82, 92, 255)); ell(d, 0, 3.38, .42, .2, (246, 142, 146, 255))
        stroke(d, [(-1.15, 4.18), (-.55, 3.9), (0, 4.02)], [.06, .13, .11], (120, 50, 66, 255)); stroke(d, [(0, 4.02), (.55, 3.9), (1.15, 4.18)], [.11, .13, .06], (120, 50, 66, 255))
        ell(d, .1, 6.75, .13, .08, (226, 150, 138, 255))
    layer(mouth)
    img.resize((1640, 2048), Image.LANCZOS).save(os.path.join(TEX, "T_Face.png"))
    # hair: v = 0 root (bottom row) to 1 tip, streaks across u, shine band, tips fading to aqua
    h, w = 1024, 512; v = np.linspace(0, 1, h)[:, None]; u = np.linspace(0, 1, w)[None]
    rng = np.random.default_rng(5); streak = sum(rng.uniform(.3, 1) * np.sin(2 * np.pi * (f * u + rng.uniform())) for f in (3, 7, 13, 22, 37)) / 3
    mix = lambda a, b, t: np.array(a) * (1 - t[..., None]) + np.array(b) * t[..., None]
    rgb = mix((.80, .82, .93), (.90, .91, .98), np.clip(.5 + .5 * streak + 0 * v, 0, 1))
    rgb = mix(rgb, (.47, .85, .88), np.clip((v + 0 * u - .55) / .45, 0, 1) ** 1.3 * .85)
    ring = np.exp(-((v - .155 - .012 * np.sign(np.sin(u * 60)) - .008 * streak) / .022) ** 2); rgb = mix(rgb, (1, 1, 1), np.clip(ring * 1.1, 0, 1))
    rgb = rgb * (1 - .16 * np.exp(-v / .03) + 0 * u)[..., None]
    Image.fromarray((np.clip(rgb[::-1], 0, 1) * 255).astype(np.uint8)).save(os.path.join(TEX, "T_Hair.png"))

def save(name, rgb):
    """rgb rows run from v = 0 (bottom) to v = 1, values are what the eye sees (sRGB)."""
    h, w = rgb.shape[:2]; img = bpy.data.images.new(name, w, h); img.pixels.foreach_set(np.dstack([np.clip(rgb, 0, 1), np.ones((h, w))]).astype(np.float32).ravel())
    img.filepath_raw = os.path.join(TEX, name); img.file_format = "PNG"; img.save(); bpy.data.images.remove(img)

def make_cloth_textures():
    """Embroidery for the skirt (u around her, v down) and for the overskirt panels."""
    os.makedirs(TEX, exist_ok=True); gold = np.array((.93, .74, .36))
    def base(w, h, a, b):
        u, v = np.meshgrid((np.arange(w) + .5) / w, (np.arange(h) + .5) / h); weave = .02 * np.sin(u * w * 1.6) * np.sin(v * h * 1.6)
        return u, v, np.array(a) * (1 - v[..., None] ** 1.3) + np.array(b) * v[..., None] ** 1.3 + weave[..., None]
    def ink(rgb, d, width, c=gold, soft=.35):
        """Draws where the distance d (in width units) is small."""
        m = np.clip((width - np.abs(d)) / (width * soft), 0, 1)[..., None]; return rgb * (1 - m) + np.array(c) * m
    # skirt
    u, v, rgb = base(4096, 1024, (.20, .70, .74), (.06, .40, .50)); n = 20; x = (u * n) % 1 - .5; y = v
    for at, w in ((.70, .006), (.725, .003), (.945, .006)): rgb = ink(rgb, y - at, w)
    rgb = ink(rgb, y - (.835 + .07 * np.cos(x * 2 * np.pi)), .006); rgb = ink(rgb, y - (.835 - .07 * np.cos(x * 2 * np.pi)), .006)      # interlaced vine
    X, Y = x * .62, y - .835; rgb = ink(rgb, np.abs(X) + np.abs(Y) - .030, .006, (.75, 1, .95)); rgb = ink(rgb, np.hypot(np.abs(X) - .155, Y) - .022, .005)
    big = (u * n / 2) % 1 - .5; X, Y = big * 1.24, y - .56                                                                             # moons and stars above
    d = np.maximum(np.hypot(X, Y) - .062, .050 - np.hypot(X - .026, Y)); rgb = ink(rgb, np.maximum(d, 0), .005)
    X = np.abs(big) - .5; rgb = ink(rgb, np.sqrt(np.abs(X * 1.24)) + np.sqrt(np.abs(y - .50)) - .16, .02); rgb = ink(rgb, np.maximum(np.abs(X * 1.24) - .0018, 0) + 9 * np.maximum(np.abs(y - .28) - .2, 0), .0022)
    save("T_Skirt.png", rgb)
    # panel
    u, v, rgb = base(512, 1024, (.10, .13, .30), (.16, .10, .34)); x = (u - .5) * .9
    for k in (1, -1):
        rgb = ink(rgb, x * k - .13 * np.sin(v * 15) * np.exp(-((v - .5) / .45) ** 2), .007)
        for c in (.21, .42, .63): rgb = ink(rgb, np.hypot(x * k - .17, v - c) - .045 * (1.1 - v * .3), .006)
    for c, q in ((.105, .17), (.315, .2), (.525, .2), (.76, .26)): rgb = ink(rgb, np.maximum(np.sqrt(np.abs(x)) + np.sqrt(np.abs(v - c)) - q * 1.3, 0), .02, (.55, .95, .92) if q > .25 else gold)
    save("T_Panel.png", rgb)
