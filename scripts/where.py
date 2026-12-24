import os, re, sys

top, maps = sys.argv[1:3]
places = []
for line in open(maps) if os.path.exists(maps) else []:
    span, mode, *path = line.split()
    low, high = (int(x, 16) for x in span.split("-"))
    places.append((low, high, mode, path[0] if path else "no file"))
bases = {}
for low, _, _, path in places:
    bases[path] = min(low, bases.get(path, low))


def where(at):
    found = {f"{mode} {os.path.basename(path)}+{at - bases[path]:#x}" for low, high, mode, path in places if low <= at < high}
    return " or ".join(sorted(found)) or "nothing seen there"


text = open(top).read()
rip = re.search(r"^rip\s+(0x[0-9a-f]+)", text, re.M)
print("jumped to:", rip and f"{rip[1]}: {where(int(rip[1], 16))}")
words = [int(w, 16) for line in text.splitlines() if line.startswith("0x") for w in line.split(":", 1)[1].split()]
code = [(i, w) for i, w in enumerate(words) if any(low <= w < high and "x" in mode for low, high, mode, _ in places)]
for i, w in code[:12]:
    print(f"on the stack, word {i}: {w:#x}: {where(w)}")
