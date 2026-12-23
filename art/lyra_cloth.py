"""Swinging hair and skirt: chains of points simulated while baking, one bone per segment."""
import math
import numpy as np
from mathutils import Matrix, Vector as V

def _skirt(i, n=12):
    a = 2 * math.pi * i / n; c, s = math.cos(a), math.sin(a)
    return [(9 * c, 12 * s, 103), (21 * c, 22 * s, 80), (31 * c, 31 * s, 54)]

SKIRT = [_skirt(i) for i in range(12)]
HAIR = [[(-9.5, y, 153), (-11, y * 1.1, 135), (-12.5, y * 1.2, 117), (-14, y * 1.25, 99), (-15, y * 1.3, 80)] for y in (-9, -3, 3, 9)]
HAIR += [[(5.5, y, 156), (9, y * 1.1, 140), (12, y * 1.15, 124), (12.5, y * 1.15, 107)] for y in (-8.2, 8.2)]

def add_joints(j):
    for name, chains, parent in (("hair", HAIR, "head"), ("skirt", SKIRT, "pelvis")):
        for c, pts in enumerate(chains):
            for k in range(len(pts) - 1): j[f"{name}{c}_{k}"] = (pts[k], pts[k + 1], parent if k == 0 else f"{name}{c}_{k - 1}")

def chain_weights(name, chains, P, parent, body):
    """Weights for a rows x cols grid of points: blended between the two nearest chains and along their length."""
    P = np.asarray(P); shape = P.shape[:-1]; out = {parent: np.zeros(shape)}
    if name == "skirt":
        a = np.arctan2(P[..., 1], P[..., 0]) / (2 * math.pi) * len(chains) % len(chains); i = np.floor(a).astype(int) % len(chains); f = a - np.floor(a)
        share = [np.where(i == c, 1 - f, 0) + np.where((i + 1) % len(chains) == c, f, 0) for c in range(len(chains))]
    else:
        mid = P.mean(axis=1, keepdims=True)  # a whole strand moves together
        d = []
        for pts in chains:
            q = np.array(pts); z = np.clip(mid[..., 2], q[-1, 2], q[0, 2])
            at = np.stack([np.interp(-z, -q[:, 2], q[:, n]) for n in (0, 1)], -1); d.append(np.linalg.norm(mid[..., :2] - at, axis=-1))
        d = np.array(d).mean(axis=1, keepdims=True); w = 1 / (d + .5) ** 4; w /= w.sum(0); share = [np.broadcast_to(x, shape) for x in w]
    for c, pts in enumerate(chains):
        z = [p[2] for p in pts]; t = np.interp(-P[..., 2], [-v for v in z], range(len(z)))
        start = np.clip((z[0] + 3 - P[..., 2]) / 8, 0, 1)
        out[parent] = out[parent] + share[c] * (1 - start)
        t = np.clip(t - .5, 0, len(z) - 2); k0 = np.floor(t).astype(int); f = t - k0
        for k in range(len(z) - 1): out[f"{name}{c}_{k}"] = share[c] * start * (np.where(k0 == k, 1 - f, 0) + np.where(k0 + 1 == k, f, 0))
    return out

class Cloth:
    STEPS = 5
    def __init__(self, solver):
        self.s = solver; self.time = 0.0; self.chains = []
        for name, chains, parent in (("hair", HAIR, "head"), ("skirt", SKIRT, "pelvis")):
            for c, pts in enumerate(chains):
                rest = [V(p) for p in pts]
                self.chains.append(dict(name=f"{name}{c}", skirt=name == "skirt", parent=parent, rest=rest, p=None))

    def targets(self, ch, D):
        """Where the points want to be: half following the body, half hanging straight down."""
        M = D[ch["parent"]]; R = M.to_3x3(); fwd = R @ V((1, 0, 0))
        level = Matrix.Rotation(math.atan2(fwd.y, fwd.x), 3, "Z"); hang = .35 if ch["skirt"] else .8
        root = M @ ch["rest"][0]; out = [root]
        for a, b in zip(ch["rest"], ch["rest"][1:]):
            d = b - a; out.append(out[-1] + ((R @ d) * (1 - hang) + (level @ d) * hang).normalized() * d.length)
        return out

    def solids(self, D):
        at = lambda b, j=None: D[b] @ self.s.h(j or b)
        body = [(at("pelvis"), at("chest"), 12.5), (at("chest"), at("chest", "head") - (at("chest", "head") - at("chest")) * .25, 12.5)]
        shoulders = [(at("upperarm_l"), at("upperarm_r"), 7.5)]
        legs = []
        for s in "lr":
            hip, knee, foot = at(f"thigh_{s}"), at(f"shin_{s}"), at(f"foot_{s}")
            legs += [(hip.lerp(knee, t), 12 + 3 * t) for t in (.45, .6, .75, .9, 1.0)] + [(knee.lerp(foot, t), 13) for t in (.15, .3, .45)]
        skull = D["head"] @ (self.s.h("head") + V((2, 0, 14)))
        return body + shoulders + [(skull, skull + V((0, 0, .1)), 11.5)], legs

    def step(self, D, wind, freedom=1.0):
        """freedom 1..0 limits how far points may drift; it closes at the end of a clip."""
        body, legs = self.solids(D); dt = 1 / 30 / self.STEPS
        for ch in self.chains:
            goal = self.targets(ch, D)
            if ch["p"] is None: ch["p"] = [g.copy() for g in goal]; ch["v"] = [V() for _ in goal]
            if ch["skirt"]: ch["out"] = (D["pelvis"].to_3x3() @ (ch["rest"][-1] - V((0, 0, ch["rest"][-1].z)))).normalized()
            ch["from"], ch["goal"] = ch.get("goal", goal), goal
        for n in range(self.STEPS):
            self.time += dt; u = (n + 1) / self.STEPS
            for i, ch in enumerate(self.chains):
                p, v = ch["p"], ch["v"]; p[0] = ch["from"][0].lerp(ch["goal"][0], u); last = len(p) - 1
                stiff = 170 if ch["skirt"] else 95
                for k in range(1, last + 1):
                    want = ch["from"][k].lerp(ch["goal"][k], u); t = k / last
                    gust = V((-1, .25 * math.sin(self.time * 9 + i), .18 + .12 * math.sin(self.time * 13 + i * 1.7 + k))) * wind * (1500 if ch["skirt"] else 2300) * t
                    old = p[k].copy()
                    v[k] = (v[k] + ((want - p[k]) * stiff + gust) * dt) * math.exp(-9 * dt); p[k] = p[k] + v[k] * dt
                    drift = p[k] - want; most = (32 if ch["skirt"] else 34) * t * freedom + .01
                    if drift.length > most: p[k] = want + drift.normalized() * most
                    if ch["skirt"]:  # the cloth slides outwards over a leg, never sideways around it
                        out = ch["out"]
                        for t2 in ((.5, 1) if k > 1 else (1,)):
                            m = p[k - 1].lerp(p[k], t2); push = 0
                            for c, r in legs:
                                ahead = (c - m).dot(out); side = (c - m).length_squared - ahead * ahead
                                if side < r * r: push = max(push, ahead + math.sqrt(r * r - side))
                            p[k] = p[k] + out * (push / t2)
                    else:
                        for a, b, r in body:
                            ab = b - a; q = a + ab * max(0, min(1, (p[k] - a).dot(ab) / ab.length_squared)); d = p[k] - q
                            if d.length < r: p[k] = q + d.normalized() * r
                    d = p[k] - p[k - 1]; p[k] = p[k - 1] + d.normalized() * (ch["rest"][k] - ch["rest"][k - 1]).length
                    v[k] = (p[k] - old) / dt
                    if v[k].length > 900: v[k] = v[k].normalized() * 900
        for ch in self.chains:
            R = D[ch["parent"]].to_3x3()
            for k in range(len(ch["rest"]) - 1):
                a, b = ch["rest"][k], ch["rest"][k + 1]
                R = (R @ (b - a)).rotation_difference(ch["p"][k + 1] - ch["p"][k]).to_matrix() @ R
                D[f"{ch['name']}_{k}"] = Matrix.Translation(ch["p"][k]) @ R.to_4x4() @ Matrix.Translation(-a)
