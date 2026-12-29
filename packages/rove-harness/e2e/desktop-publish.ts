import { type ChildProcess, execFile, spawn } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { png } from "./combined/samples.ts"
import { startPublishSite } from "./publish/site.ts"
import { expect, matching } from "./steps.ts"

const MODES = ["front", "back", "window-hidden"] as const
const packages = resolve(import.meta.dir, "../..")
const electron = createRequire(join(packages, "rove-desktop/package.json"))("electron") as unknown as string
const root = mkdtempSync(join(tmpdir(), "rove-publish-"))

const built = await Bun.build({
  entrypoints: [join(import.meta.dir, "publish/host.ts")],
  outdir: root,
  naming: "host.cjs",
  target: "node",
  format: "cjs",
  external: ["electron"],
})
if (!built.success) throw new AggregateError(built.logs, "the host did not build")

const zip = Buffer.concat([Buffer.from("PK\x03\x04"), Buffer.from("fake package")])
const files = {
  "bad.zip": Buffer.from("nope"),
  "demo-reader.zip": zip,
  "wrong.png": png(64),
  "icon.png": png(128),
  "shot.png": png(1280, 800),
}
for (const [name, bytes] of Object.entries(files)) writeFileSync(join(root, name), bytes)

interface Step {
  readonly action: string
  readonly [key: string]: unknown
}
interface Ran {
  readonly ok: boolean
  readonly error?: string
  readonly value?: unknown
  readonly opened?: readonly { readonly id: string }[]
}
interface Node {
  readonly ref: string
  readonly role: string
  readonly name: string
}

const EDGES = `<!doctype html><title>Edges</title>
<a id="plain" href="/opened" target="_blank">plain</a>
<button id="late" onclick="w = window.open('about:blank'); setTimeout(() => (w.location = '/opened'), 50)">late</button>
<button id="ask" onclick="window.open('/asks')">ask</button>
<button id="many" onclick="for (let i = 0; i < 9; i++) window.open('/opened?' + i)">many</button>
<button id="local" onclick="this.textContent = window.open('file:///etc/hosts') ? 'opened' : 'refused'">local</button>
<input id="hidden" type="file" multiple hidden onchange="names.textContent = [...this.files].map((f) => f.name)"><p id="names"></p>
<select id="native"><option value="">none</option><option value="t">Tools</option></select>
<button id="off" disabled>off</button><input id="number" type="number"><div id="plaintext">text</div>
<form onsubmit="event.preventDefault(); names.textContent = 'sent'"><input id="field"></form>
<div id="stuck" role="checkbox" aria-checked="false">stuck</div>
<iframe src="/frame"></iframe><div id="gap"></div><button id="moves" onclick="this.textContent = 'moved once ' + (++hits)">moves</button><button id="decoy" onclick="names.textContent = 'wrong button'">decoy</button>
<script>var hits = 0; moves.addEventListener("mousemove", () => (gap.style.height = "60px"), { once: true });
addEventListener("message", (e) => (names.textContent = e.data))</script>`
const LAYOUT = `JSON.stringify([innerWidth, innerHeight, scrollX, scrollY, document.documentElement.scrollWidth, document.documentElement.scrollHeight, document.visibilityState, document.querySelectorAll("*").length, [...document.querySelectorAll("body *")].map((el) => { const r = el.getBoundingClientRect(); return [r.x, r.y, r.width, r.height] })])`
const FRAME = `<!doctype html><style>button { position: fixed; inset: 0 }</style>
<button onclick="n = 1 + (window.n || 0); parent.postMessage('frame pressed ' + n, '*')">inside</button>`
const ASKS = `<!doctype html><button id="allow" onclick="opener.postMessage('allowed', '*'); window.close()">Allow</button>`

async function publish(mode: (typeof MODES)[number]): Promise<void> {
  const site = await startPublishSite()
  const edges = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: ({ url }) => {
      const { pathname } = new URL(url)
      const body = pathname === "/" ? EDGES : pathname === "/asks" ? ASKS : pathname === "/frame" ? FRAME : "<!doctype html>opened page"
      return new Response(body, { headers: { "content-type": "text/html" } })
    },
  })
  const data = join(root, mode)
  mkdirSync(data)
  const socket = join(data, "browser.sock")
  const flags = process.platform === "linux" ? ["--no-sandbox"] : []
  const host: ChildProcess = spawn(electron, [...flags, join(root, "host.cjs")], {
    env: { ...process.env, PUBLISH_MODE: mode, PUBLISH_DATA: data, PUBLISH_SOCKET: socket },
    stdio: ["pipe", "pipe", "inherit"],
  })

  const web = (...args: string[]) =>
    new Promise<any>((done, fail) => {
      const cli = join(packages, "rove/src/cli/rove.ts")
      const env = { ...process.env, ROVE_DESKTOP_BROWSER_SOCKET_PATH: socket, ROVE_TASK_ID: "task" }
      const argv = ["--conditions=browser", cli, "api", "web", ...args]
      execFile("bun", argv, { env, cwd: root, maxBuffer: 1e8 }, (err, out) => {
        try {
          const said = JSON.parse(out)
          if (said.error) fail(new Error(`web ${args[0]}: ${said.error.message}`))
          else done(said)
        } catch {
          fail(err ?? new Error(out))
        }
      })
    })
  const run = async (...steps: Step[]): Promise<Ran> => {
    const said = await web("batch", JSON.stringify(steps))
    const last = said.results.at(-1)
    return { ok: said.ok, error: last?.error, value: last?.value, opened: said.opened }
  }
  const must = async (...steps: Step[]): Promise<Ran> => {
    const ran = await run(...steps)
    if (!ran.ok) throw new Error(`${mode}: ${JSON.stringify(steps)}: ${ran.error}`)
    return ran
  }
  const find = async (role: string, name: string): Promise<string> => {
    const { nodes } = (await web("snap", "--max-nodes", "1000")) as { nodes: Node[] }
    const hit = nodes.findLast((n) => n.role === role && n.name.startsWith(name))
    if (!hit) throw new Error(`${mode}: no ${role} "${name}" in ${nodes.map((n) => `${n.role} ${n.name}`).join(" | ")}`)
    return hit.ref
  }
  const click = async (role: string, name: string) => must({ action: "click", ref: await find(role, name) })
  const sees = (text: string) => must({ action: "wait", text, timeout: 6000 })
  const upload = async (name: string, file: string) =>
    must({ action: "upload", ref: await find("button", name), files: [file] })
  const page = async (expr: string) => (await must({ action: "eval", expr })).value
  const signIn = async (password: string) =>
    must({ action: "fill", selector: "#secret", value: password }, { action: "press", key: "Enter", selector: "#secret" })
  const submit = async () => {
    await click("button", "Submit for review")
    await click("button", "Submit For Review")
    await click("button", "Submit for review")
    await sees("Update your sign-in")
  }

  try {
    await new Promise<void>((ready, fail) => {
      host.stdout?.on("data", (chunk) => String(chunk).includes("host ready") && ready())
      host.once("exit", (code) => fail(new Error(`the host exited with ${code}`)))
    })
    const hidden = mode === "front" ? [] : ["--background"]
    await web("nav", site.store, ...hidden)
    const desk = (await web("tab", "list")).tabs[0]
    expect(desk.visible, "the tab is on screen only in front").toBe(mode === "front")

    await sees("Verify it")
    await click("button", "Next")
    await click("button", "Try another way")
    await click("link", "Enter your password")
    await signIn("correct-horse")
    await sees("Not now")
    await click("StaticText", "Not now")
    await sees("Nothing here yet")

    await click("button", "New item")
    const plain = await run({ action: "click", ref: await find("button", "Select file") })
    expect(plain.error, "a click that asks for a file says so").toContain("upload")
    const lost = await run({ action: "upload", ref: await find("button", "Select file"), files: ["missing.zip"] })
    expect(lost.error).toContain("missing.zip")
    await upload("Select file", "bad.zip")
    await sees("not a ZIP")
    await upload("Select file", "demo-reader.zip")
    await sees("Package uploaded")
    expect(site.state.item?.package.sha256).toBe(createHash("sha256").update(zip).digest("hex"))

    await must({ action: "fill", selector: "#desc", value: "Read pages in two languages." })
    const picked = await run({ action: "select", selector: "#cat", value: "tools" })
    expect(picked.ok, "select on a drawn dropdown does not claim success").toBe(false)
    await click("combobox", "Category")
    await click("option", "Tools")
    expect(await page("document.querySelector('#cat').textContent")).toBe("Tools")
    await upload("Add store icon", "wrong.png")
    await sees("Use a 128×128 PNG")
    await upload("Add store icon", "icon.png")
    await sees("✓ icon.png")
    await upload("Add screenshots", "shot.png")
    await sees("✓ shot.png")

    await click("link", "Privacy")
    await must(
      { action: "fill", selector: "#purpose", value: "Translate." },
      { action: "fill", selector: "#policy", value: "https://example.test/privacy" },
    )
    const box = (key: string, checked = true) => ({ action: "check", selector: `[data-k=${key}]`, checked })
    await must(box("content"), box("content"), box("auth"), box("auth", false), box("no-sale"), box("no-other-use"))
    expect((await run({ action: "check", selector: "h1" })).ok, "a heading cannot be checked").toBe(false)
    await click("button", "Save draft")
    await sees("Item saved")
    expect(site.state.privacy.data).toEqual(["content"])
    expect(site.state.missing).toEqual([])

    await submit()
    const first = await click("button", "Update sign-in")
    expect(first.opened?.length, "the reply names the new tab").toBe(1)
    await sees("Choose an account")
    await web("tab", "close")
    expect((await web("tab", "list")).activeTabId, "closing the window goes back to the page").toBe(desk.id)
    expect(site.state.item?.status).toBe("draft")

    await click("button", "Update sign-in")
    await sees("Choose an account")
    const both = (await web("tab", "list")).tabs
    expect(both.length).toBe(2)
    expect(both.find((tab: { id: string }) => tab.id !== desk.id).visible).toBe(mode === "front")
    await click("link", "dev@shelf.test")
    await signIn("correct-horse")
    await sees("Your item has been submitted.")

    const left = await web("tab", "list")
    expect(left.tabs.map((tab: { id: string }) => tab.id)).toEqual([desk.id])
    expect(left.tabs[0].visible).toBe(mode === "front")
    expect(site.state.item?.status).toBe("pending")
    expect(site.state.listing.en.description).toBe("Read pages in two languages.")
    expect(site.state.events).not.toContain("page:popup-lost-opener")
    expect(site.state.events.slice(-2)).toEqual(["signin:popup:dev@shelf.test", "submit:done"])

    await web("nav", edges.url.href, ...hidden)
    const wrong = async (step: Step, why: string) => expect((await run(step)).error, JSON.stringify(step)).toContain(why)
    const only = async () => {
      for (const tab of (await web("tab", "list")).tabs) if (tab.id !== desk.id) await web("tab", "close", tab.id)
    }
    await must({ action: "click", selector: "#plain" })
    await expect(async () => expect((await web("tab", "list")).tabs.length).toBe(2)).toPass({ timeout: 6000 })
    await sees("opened page")
    await only()
    await must({ action: "click", selector: "#late" })
    await sees("opened page")
    await only()
    await must({ action: "click", selector: "#ask" })
    await must({ action: "wait", selector: "#allow" }, { action: "click", selector: "#allow" })
    await sees("allowed")
    expect((await must({ action: "click", selector: "#many" })).opened?.length, "a page cannot open tabs without end").toBe(5)
    await only()
    await must({ action: "click", selector: "#local" })
    await sees("refused")
    await must({ action: "upload", selector: "#hidden", files: ["icon.png", "shot.png"] })
    await sees("icon.png,shot.png")
    await must({ action: "select", selector: "#native", value: "Tools" })
    expect(await page("native.value")).toBe("t")
    await must({ action: "type", selector: "#field", text: "typed" }, { action: "press", key: "Enter" })
    await sees("sent")
    await must({ action: "click", selector: "#moves" })
    await sees("moved once 1")
    expect(await page("names.textContent"), "a click that would miss lands on nothing else").toBe("sent")
    await must({ action: "click", selector: "iframe" }, { action: "wait", ms: 400 })
    expect(await page("names.textContent"), "an iframe is pressed once").toBe("frame pressed 1")
    await wrong({ action: "select", selector: "#native", value: "Games" }, "no option")
    await wrong({ action: "click", selector: "#off" }, "disabled")
    await wrong({ action: "fill", selector: "#number", value: "abc" }, "does not accept")
    await wrong({ action: "type", selector: "#plaintext", text: "lost" }, "cannot take focus")
    await wrong({ action: "check", selector: "#stuck" }, "left it false")

    const presence = async () => {
      const said = join(data, "presence.json")
      writeFileSync(join(data, "presence.ask"), "")
      await expect(async () => expect(existsSync(said)).toBe(true)).toPass({ timeout: 6000 })
      const info = JSON.parse(readFileSync(said, "utf8"))
      rmSync(said)
      return info as { hud: object | null; cursor: boolean; drawn: { cursor: boolean; hud: boolean } }
    }
    const layout = async () => (await web("eval", "--expr", LAYOUT, "--force")).value
    const names = async () =>
      ((await web("snap", "--max-nodes", "1000")).nodes as Node[]).map((n) => `${n.role} ${n.name}`).join(" | ")
    const shot = async (name: string) => {
      if (mode === "front") await web("screenshot", "--out", join(data, name))
      return mode === "front" ? readFileSync(join(data, name)) : Buffer.alloc(0)
    }
    await must({ action: "click", selector: "#moves" })
    const during = await presence()
    expect(during.cursor && during.drawn.cursor, "the agent's pointer is drawn only on a tab that is on screen").toBe(mode === "front")
    expect(during.hud !== null && during.drawn.hud, "and so is what it is doing").toBe(mode === "front")
    const [laidOut, named, pictured] = [await layout(), await names(), await shot("with.png")]
    expect((await presence()).hud !== null, "it stayed up while the page was read").toBe(mode === "front")
    await web("handoff", "--owner", "human")
    await expect(async () => expect(await presence()).toMatchObject({ hud: null, cursor: false })).toPass({ timeout: 6000 })
    expect(await layout(), "showing it moved nothing in the page").toBe(laidOut)
    expect(await names(), "snap reads the same page with or without it").toBe(named)
    expect(named).not.toContain("Take control")
    expect((await shot("without.png")).equals(pictured), "a screenshot has the page only").toBe(true)
    await expect(run({ action: "upload", selector: "#hidden", files: ["icon.png"] })).rejects.toThrow("human currently has control")
    console.log(`ok ${mode}`)
  } catch (err) {
    console.error(`${mode}: the site went through ${site.state.events.join(", ") || "nothing"}`)
    throw err
  } finally {
    host.removeAllListeners("exit")
    host.kill()
    site.close()
    edges.stop(true)
  }
}

let failed = 0
for (const mode of matching(MODES, process.argv[2], (one, asked) => one === asked)) {
  await publish(mode).catch((err) => {
    failed++
    console.error(err)
  })
}
rmSync(root, { recursive: true, force: true })
process.exit(failed ? 1 : 0)
