import base64, gzip, pathlib, re, sys

src, out, label = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2]), sys.argv[3]
assets = src / "assets"
b64 = lambda b: base64.b64encode(b).decode()
gz = lambda b: b64(gzip.compress(b, 9))

css = "".join(p.read_text() for p in sorted(assets.glob("*.css")))
def font(m):
    block = m.group(0)
    keep = re.search(r"url\(\.?/?([\w./-]*(?:jetbrains-mono-latin-\d+-normal|symbols-nerd-font-mono)-[\w-]+\.woff2)\)", block)
    if not keep:
        return ""
    data = (assets / pathlib.Path(keep.group(1)).name).read_bytes()
    return re.sub(r"src:[^;}]+", f"src:url(data:font/woff2;base64,{b64(data)})format('woff2')", block)
css = re.sub(r"@font-face\{[^}]*\}", font, css)

js_files = sorted(assets.glob("*.js"))
main = max(js_files, key=lambda p: p.stat().st_size)
blobs = {}  # asset name -> (mime, gz b64)
MIME = {".js": "text/javascript", ".wasm": "application/wasm", ".wav": "audio/wav", ".png": "image/png", ".webp": "image/webp"}
ref = re.compile(r"new URL\(`([\w.-]+)`,\s*import\.meta\.url\)")
def rewrite(text):
    def sub(m):
        name = m.group(1)
        p = assets / name
        if p.suffix not in MIME:
            return "new URL(`data:,`)"
        if name not in blobs:
            blobs[name] = None
            body = rewrite(p.read_text()).encode() if p.suffix == ".js" else p.read_bytes()
            blobs[name] = (MIME[p.suffix], gz(body))
        return f"new URL(globalThis.__A[`{name}`])"
    return ref.sub(sub, text)
code = rewrite(main.read_text())
left = set(re.findall(r"import\.meta\.url", code))
table = ",".join(f'"{k}":["{v[0]}","{v[1]}"]' for k, v in blobs.items())
page = f"""<!doctype html><html lang="en"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content">
<meta name="referrer" content="no-referrer"><title>rove · {label}</title><style>{css}</style></head><body><div id="root"></div>
<script type="module">
const un = async (mime, text) => URL.createObjectURL(new Blob([await new Response(new Blob([Uint8Array.from(atob(text), (c) => c.charCodeAt(0))]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer()], {{ type: mime }}))
const T = {{{table}}}
globalThis.__A = {{}}
for (const k in T) globalThis.__A[k] = await un(...T[k])
await import(await un("text/javascript", "{gz(code.encode())}"))
</script></body></html>"""
out.write_text(page)
print(label, main.name, len(code) // 1024, "KB js;", "assets:", list(blobs), "; import.meta.url left:", bool(left), "; out", len(page) // 1024, "KB")
