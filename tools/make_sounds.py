"""Writes the game's sounds into Game/Art/Audio. They are generated here, so no outside licences apply."""
import math, os, random, struct, wave

OUT = os.path.join(os.path.dirname(__file__), "..", "Game", "Art", "Audio")
RATE = 22050
random.seed(1)


def save(name, seconds, voice):
    n = int(seconds * RATE)
    data = b"".join(struct.pack("<h", int(32000 * max(-1, min(1, voice(i / RATE, i / n))))) for i in range(n))
    with wave.open(os.path.join(OUT, name + ".wav"), "wb") as f:
        f.setnchannels(1)
        f.setsampwidth(2)
        f.setframerate(RATE)
        f.writeframes(data)


def tone(freq, t):
    return math.sin(2 * math.pi * freq * t)


noise = lambda: random.uniform(-1, 1)
save("S_Swing", 0.25, lambda t, p: 0.25 * noise() * math.sin(math.pi * p) ** 3)
save("S_Hit", 0.25, lambda t, p: (0.4 * tone(160 - 200 * t, t) + 0.2 * noise()) * (1 - p) ** 3)
save("S_Slam", 0.9, lambda t, p: (0.6 * tone(55, t) + 0.25 * noise() * (1 - p)) * (1 - p) ** 2)
notes = lambda seq: lambda t, p: 0.3 * tone(seq[min(int(p * len(seq)), len(seq) - 1)], t) * (1 - (p * len(seq)) % 1)
save("S_Win", 1.2, notes([392, 494, 587, 784]))
save("S_Lose", 1.4, notes([330, 262, 220, 165]))

BASS = [110, 110, 131, 98]  # two seconds each, looped by the engine


def music(t, p):
    root = BASS[int(t / 2) % 4]
    beat = (t * 4) % 1
    pluck = tone(root * [2, 3, 4, 3][int(t * 4) % 4], t) * (1 - beat) ** 2
    drum = tone(60, t) * max(0, 1 - ((t * 2) % 1) * 6)
    return 0.12 * tone(root, t) + 0.08 * pluck + 0.2 * drum


save("S_Music", 8.0, music)
