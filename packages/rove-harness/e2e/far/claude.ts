import { chmod, copyFile, mkdir, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { home } from "../docs/stand.ts"
import { rove } from "../tour/seed.ts"

const CLAUDE = `#!/usr/bin/env python3
import base64, datetime, json, os, re, sys, tty
args = sys.argv[1:]
if "--version" in args:
    print("2.1.0 (Claude Code)")
    sys.exit(0)
sid = next((args[i + 1] for i, a in enumerate(args[:-1]) if a == "--session-id"), "none")
home = os.path.expanduser("~")
cwd = os.path.realpath(os.getcwd())
at = os.path.join(home, ".claude/projects", re.sub(r"[^A-Za-z0-9]", "-", cwd))
with open(os.path.join(home, "claude-args.jsonl"), "a") as out:
    out.write(json.dumps(args) + "\\n")
tty.setraw(0)
images, words, held = [], "", b""
def draw():
    line = "".join("[Image #%d] " % (i + 1) for i in range(len(images))) + words.split("\\n")[0]
    sys.stdout.write("\\x1b[?2004h\\r\\x1b[K\u276f " + line)
    sys.stdout.flush()
def submit():
    global images, words
    if not images and not words.strip():
        return
    with open(os.path.join(home, "claude-got.jsonl"), "a") as out:
        out.write(json.dumps({"text": words, "images": images}) + "\\n")
    marks = "".join("[Image #%d]" % (i + 1) for i in range(len(images)))
    content = [{"type": "text", "text": marks + words}]
    for path in images:
        data = base64.b64encode(open(path, "rb").read()).decode()
        content.append({"type": "image", "source": {"type": "base64", "media_type": "image/png", "data": data}})
    now = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")
    row = {"type": "user", "uuid": sid + "-0", "sessionId": sid, "cwd": cwd, "timestamp": now, "message": {"role": "user", "content": content}}
    os.makedirs(at, exist_ok=True)
    with open(os.path.join(at, sid + ".jsonl"), "a") as out:
        out.write(json.dumps(row) + "\\n")
    images, words = [], ""
draw()
while True:
    held += os.read(0, 65536)
    while held:
        if held.startswith(b"\\x1b[200~"):
            end = held.find(b"\\x1b[201~")
            if end < 0:
                break
            pasted = held[6:end].decode().replace("\\r", "\\n")
            held = held[end + 6:]
            if "/attachments/" in pasted and os.path.isfile(pasted.strip()):
                images.append(pasted.strip())
            else:
                words += pasted
        elif held[:1] == b"\\x1b":
            if len(held) < 6 and b"\\x1b[200~".startswith(held):
                break
            held = held[1:]
        elif held[:1] == b"\\r":
            held = held[1:]
            submit()
        else:
            words += held[:1].decode("latin1")
            held = held[1:]
    draw()
`

export async function standInClaude(): Promise<void> {
  const bin = join(home.home, ".local/bin")
  await mkdir(bin, { recursive: true })
  await writeFile(join(bin, "stand-in.py"), CLAUDE)
  await writeFile(join(bin, "claude"), `#!/bin/bash\nexec -a claude python3 ${join(bin, "stand-in.py")} "$@"\n`)
  await chmod(join(bin, "claude"), 0o755)
  const state = join(home.home, ".config/rove/state.json")
  const now = JSON.parse(await readFile(state, "utf8"))
  await writeFile(state, JSON.stringify({ ...now, "engineCommand.claude": join(bin, "claude") }))
  rove(home, ["daemon", "restart"])
}

export async function standInClaudeHere(): Promise<void> {
  for (const name of ["stand-in.py", "claude"]) {
    const path = join(home.home, ".local/bin", name)
    await copyFile(path, `/srv/hub${path}`)
  }
}
