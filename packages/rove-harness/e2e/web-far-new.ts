import { chmod, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { BrowserContext, Page } from "@playwright/test"
import { PHONE, WIDE, address, check, home, pick, shoot, until, walk } from "./docs/stand.ts"
import { api, rove } from "./tour/seed.ts"

const PICTURE = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAKAAAABaCAIAAACwpMoFAAAAoklEQVR42u3RAQ0AAAjDsLtEClpxgw9oMgVrpkuHiwWABViABViABViAAQuwAAuwAAuwAAMWYAEWYAEWYAEWYMACLMACLMACLMCABViABViABViAAQuwAAuwAAuwAAswYAEWYAEWYAEWYMACLMACLMACLMCAXQAswAIswAIswAIMWIAFWIAFWIAFGLAAC7AAC7AAC7AAAxZgARZgARZgAf7VAvK99yXPjyelAAAAAElFTkSuQmCC",
  "base64",
)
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

const shots = () => join(home.home, ".rove/attachments")
const tasks = () => (api(home, ["list"]) as { tasks: { id: string }[] }).tasks.map((task) => task.id)
const thumb = (page: Page) => page.getByRole("button", { name: /shot\.png/ }).filter({ visible: true })
const choose = async (page: Page, field: string, name: string | RegExp) => {
  await page.locator(`[data-field="${field}"]`).filter({ visible: true }).click()
  await page.getByRole("option", { name }).filter({ visible: true }).click()
  await page.getByRole("option").filter({ visible: true }).first().waitFor({ state: "hidden" })
}

async function started(context: BrowserContext, A: string, phone: boolean): Promise<void> {
  const name = phone ? "phone" : "desktop"
  const before = new Set(tasks())
  const page = await context.newPage()
  page.setDefaultTimeout(15_000)
  await page.goto(address())
  await page.locator(`[data-row='${A}']`).filter({ visible: true }).first().waitFor()
  await page.getByText("New session", { exact: true }).or(page.getByRole("button", { name: "New session" })).filter({ visible: true }).first().click()
  await page.locator("textarea").filter({ visible: true }).first().fill(`Match this picture (${name})`)
  if (!(await page.locator('[data-field="machine"]').filter({ visible: true }).count())) await page.getByRole("button", { name: "Advanced" }).click()
  await choose(page, "machine", "This machine")
  if (phone) {
    const chosen = page.waitForEvent("filechooser")
    await page.locator('[data-tp-part="composer-attach"]').filter({ visible: true }).click()
    await page.getByRole("dialog").getByText(/photo|file/i).first().click()
    await (await chosen).setFiles({ name: "shot.png", mimeType: "image/png", buffer: PICTURE })
  } else await page.locator('input[type="file"]').first().setInputFiles({ name: "shot.png", mimeType: "image/png", buffer: PICTURE })
  await thumb(page).first().waitFor()
  await choose(page, "machine", /deck/)
  await choose(page, "agent-place", "Everything there")
  check(`${name}: a picture added before picking the other computer is still there`, await until(async () => (await thumb(page).count()) > 0, 3_000))
  await choose(page, "repo", /acme-api/)
  await page.waitForTimeout(600)
  await shoot(page, `new-far-${name}`)
  const start = page.getByRole("button", { name: "Start session" }).filter({ visible: true })

  await writeFile("/srv/ctl/down", "")
  Bun.spawnSync(["pkill", "-f", "daemon relay"])
  try {
    await start.click()
    check(`${name}: a picture that cannot be copied is an error, not a message without it`, await until(async () => /deck|unreachable|copy/i.test(await page.locator('[data-field="start-error"]').innerText().catch(() => "")), 60_000), await page.locator("body").innerText())
    check(`${name}: and stays in the form`, (await thumb(page).count()) > 0)
    await shoot(page, `new-far-failed-${name}`)
  } finally {
    await rm("/srv/ctl/down", { force: true })
  }
  await until(async () => {
    if (await start.isEnabled().catch(() => false)) await start.click({ timeout: 1000 }).catch(() => {})
    await page.waitForTimeout(3000)
    return tasks().some((id) => !before.has(id))
  }, 90_000)
  const made = tasks().filter((id) => !before.has(id))
  check(`${name}: one session starts on the other computer`, made.length === 1, made)
  const id = made[0] as string
  const sent = async () => (await readFile(join(home.home, "claude-got.jsonl"), "utf8").catch(() => "")).split("\n").find((line) => line.includes(`(${name})`)) ?? ""
  await until(async () => (await sent()) !== "", 30_000)
  const got = JSON.parse((await sent()) || '{"images":[]}') as { images: string[] }
  const there = await readFile(got.images[0] ?? "").catch(() => Buffer.alloc(0))
  check(`${name}: the agent there is given a picture that computer has`, there.equals(PICTURE), { got, has: await readdir(shots()).catch(() => []) })
  await context.addInitScript((tab) => localStorage.setItem("rove.web.phoneView", JSON.stringify({ [tab]: "chat" })), `${id}::tab-1`)
  const chat = await context.newPage()
  await chat.goto(address())
  await pick(chat, id, phone)
  if (!phone) await chat.getByRole("button", { name: /^Chat/ }).filter({ visible: true }).first().click()
  const shown = chat.locator('[data-image-state="ready"] img').filter({ visible: true }).first()
  check(`${name}: the chat shows the picture`, await until(async () => (await shown.evaluate((img: HTMLImageElement) => img.naturalWidth).catch(() => 0)) === 160, 30_000), (await chat.locator("body").innerText()).slice(-600))
  await shoot(chat, `new-far-chat-${name}`)
}

await walk(
  [
    ["desktop", WIDE, (context, A) => started(context, A, false)],
    ["phone", PHONE, (context, A) => started(context, A, true)],
  ],
  {
    prepare: async () => {
      const bin = join(home.home, ".local/bin")
      await mkdir(bin, { recursive: true })
      await writeFile(join(bin, "stand-in.py"), CLAUDE)
      await writeFile(join(bin, "claude"), `#!/bin/bash\nexec -a claude python3 ${join(bin, "stand-in.py")} "$@"\n`)
      await chmod(join(bin, "claude"), 0o755)
      const state = join(home.home, ".config/rove/state.json")
      const now = JSON.parse(await readFile(state, "utf8"))
      await writeFile(state, JSON.stringify({ ...now, "engineCommand.claude": join(bin, "claude") }))
      rove(home, ["daemon", "restart"])
    },
  },
)
