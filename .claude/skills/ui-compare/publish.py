import hashlib, json, os, pathlib, re, subprocess, sys

PAGE_CAP = 4_000_000
PIECE, PARTS_FILE = 3_300_000, 3_500_000

out, template, steps = (pathlib.Path(arg) for arg in sys.argv[1:4])
title = sys.argv[4]
share = os.environ.get("SHARE") or str(pathlib.Path.home() / ".local/bin/brand-studio-share")


def publish(name, html, *args):
    path = out / name
    path.write_text(html)
    if path.stat().st_size > PAGE_CAP:
        sys.exit(f"{name} is {path.stat().st_size} bytes, over the share server's {PAGE_CAP}")
    done = subprocess.run([share, str(path), *args], check=True, stdout=subprocess.PIPE, text=True)
    return done.stdout.strip()


pages = {side: (out / f"{side}.html").read_text() for side in ("before", "after")}
blobs = {side: set(re.findall(r"[A-Za-z0-9+/=]{5000,}", page)) for side, page in pages.items()}
names, files, needs = {}, [], {"before": [], "after": []}


def pack(group, sides):
    if not group:
        return
    start, size = len(files), 0
    files.append({})
    for blob in sorted(group, key=lambda b: (-len(b), b)):
        names[blob] = ""
        for at in range(0, len(blob), PIECE):
            piece = blob[at : at + PIECE]
            name = "@@" + hashlib.sha1(piece.encode()).hexdigest()[:12] + "@@"
            if size + len(piece) > PARTS_FILE:
                files.append({})
                size = 0
            files[-1][name] = piece
            size += len(piece)
            names[blob] += name
    for side in sides:
        needs[side] += range(start, len(files))


pack(blobs["before"] & blobs["after"], ("before", "after"))
pack(blobs["before"] - blobs["after"], ("before",))
pack(blobs["after"] - blobs["before"], ("after",))

HEAD = '<!doctype html><meta charset="utf-8"><title>rove-web parts</title>'
parts = [
    publish(f"parts{i}.html", f'{HEAD}<script type="application/json" id="parts">{json.dumps(chunk)}</script>', "--title", "rove-web parts")
    for i, chunk in enumerate(files)
]

LOADER = """</script><script>
(async () => {
  const read = async (url) => JSON.parse(new DOMParser().parseFromString(await (await fetch(url)).text(), "text/html").getElementById("parts").textContent)
  const parts = Object.assign({}, ...(await Promise.all(URLS.map(read))))
  const html = JSON.parse(document.getElementById("page").textContent).replace(/@@[0-9a-f]{12}@@/g, (name) => parts[name])
  document.open(); document.write(html); document.close()
})()
</script>"""

urls = {}
for side, page in pages.items():
    for blob in sorted(blobs[side], key=len, reverse=True):
        page = page.replace(blob, names[blob])
    held = json.dumps(page).replace("<", "\\u003c")
    loader = LOADER.replace("URLS", json.dumps([parts[i] for i in needs[side]]))
    urls[side] = publish(
        f"{side}.small.html",
        f'<!doctype html><meta charset="utf-8"><title>rove-web {side}</title><script type="application/json" id="page">{held}{loader}',
        "--title",
        f"rove-web {side}",
    )

compare = template.read_text()
for key, value in {"__STEPS_JS__": steps.read_text(), "__TITLE__": title, "__B__": urls["before"], "__A__": urls["after"]}.items():
    compare = compare.replace(key, value)
series = os.environ.get("SERIES")
round_args = ["--series", series, "--round", os.environ.get("ROUND") or "1"] if series else []
print(publish("compare.html", compare, "--title", title, *round_args))
