import { execFileSync, spawn } from "node:child_process"
import { copyFile, mkdir, readFile, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { BrowserContext, Page } from "@playwright/test"
import { PHONE, WIDE, address, check, dir, editor, home, shoot, until, visit, walk } from "./docs/stand.ts"
import { api, rove, worktree } from "./tour/seed.ts"

const FAR = "written on the far computer"
let outside = ""
let work = ""
let shared = ""

interface Answer {
  readonly ms: number
  readonly ok: boolean
  readonly said: string
}

async function ask(op: string, args: Record<string, unknown>, limit = 60_000): Promise<Answer> {
  const token = new URL(address()).hash.match(/token=([^&]+)/)?.[1] ?? (await readFile(join(home.home, ".rove", "web-token"), "utf8")).trim()
  const ws = new WebSocket(`ws://${new URL(address()).host}/ws`, ["rove.v1", `rove.bearer.${token}`])
  const from = Date.now()
  let batches = ""
  try {
    return await new Promise<Answer>((resolve) => {
      const done = (ok: boolean, said: string) => resolve({ ms: Date.now() - from, ok, said: (batches + said).slice(0, 420) })
      const timer = setTimeout(() => done(false, `NO REPLY in ${limit} ms`), limit)
      ws.onerror = () => done(false, "socket error")
      ws.onmessage = (ev) => {
        const frame = JSON.parse(String(ev.data))
        if (frame.id !== 2) {
          if (frame.ev === "op.progress") batches += JSON.stringify(frame)
          return
        }
        clearTimeout(timer)
        done(frame.ok === true, JSON.stringify(frame.ok ? frame.result : frame.error))
      }
      ws.onopen = () => {
        ws.send(JSON.stringify({ id: 1, op: "hello", args: {} }))
        ws.send(JSON.stringify({ id: 2, op, args }))
      }
    })
  } finally {
    ws.close()
  }
}

const text = (said: string) => {
  const b64 = /"base64":"([^"]*)"/.exec(said)?.[1]
  return b64 ? `${said} => ${Buffer.from(b64, "base64").toString("utf8").slice(0, 80)}` : said
}

async function matrix(state: string, taskId: string): Promise<void> {
  const calls: [string, Record<string, unknown>][] = [
    ["files.list", {}],
    ["files.find", { query: "guide" }],
    ["files.browse", { dir: outside }],
    ["files.search", { query: "far computer", search: "s1" }],
    ["files.search", { query: "far computer", search: "s2", dir: outside }],
    ["file.read", { path: "docs/guide.md" }],
    ["file.read", { path: join(outside, "notes.md") }],
    ["file.part", { path: "docs/guide.md" }],
    ["file.part", { path: join(outside, "notes.md") }],
    ["media.open", { path: "clip.webm" }],
    ["media.open", { path: join(outside, "clip.webm") }],
    ["diff.files", {}],
    ["doc.list", {}],
    ["doc.read", { name: "plan.md" }],
    ["doc.history", { name: "plan.md" }],
    ["doc.follows", { name: "plan.md" }],
    ["doc.exportPreview", { name: "plan.md", path: join(outside, "notes.md") }],
    ["doc.sharePreview", { name: "plan.md" }],
    ["doc.import", { path: join(outside, "notes.md"), name: `from-${state.replace(/\W/g, "")}.md` }],
  ]
  for (const [op, args] of calls) {
    const got = await ask(op, { taskId, ...args })
    console.log(`[${state}] ${op} ${args.path ?? args.dir ?? args.name ?? ""} ${got.ok ? "ok" : "ERR"} ${got.ms}ms ${text(got.said)}`)
    if (/HUB COPY/.test(text(got.said))) check(`${state}: ${op} reads the far computer`, false, got.said)
  }
  const plan = await ask("doc.read", { taskId, name: "plan.md" })
  const rev = /"rev":"([^"]+)"/.exec(plan.said)?.[1]
  const made = join(outside, `export-${state.replace(/\W/g, "")}.md`)
  const wrote = await ask("doc.export", { taskId, name: "plan.md", path: made, rev: rev ?? "none" })
  console.log(`[${state}] doc.export ${made} ${wrote.ok ? "ok" : "ERR"} ${wrote.ms}ms ${wrote.said}; on far disk: ${(await readFile(made, "utf8").catch(() => "nothing")).slice(0, 40)}`)
}

const media = (page: Page) =>
  page.evaluate(() => {
    const el = [...document.querySelectorAll<HTMLMediaElement>("video, audio")].find((one) => one.offsetParent)
    return el ? { ready: el.readyState, duration: el.duration, error: el.error?.message ?? null, at: el.currentTime } : null
  })

const file = (page: Page, name: string) => page.locator("section[data-kind='files']").getByText(name, { exact: true }).filter({ visible: true }).first()

async function panel(page: Page): Promise<string> {
  return (await page.locator("body").innerText()).replace(/\s+/g, " ").slice(-900)
}

async function previews(context: BrowserContext, A: string, phone = false): Promise<void> {
  const name = phone ? "phone" : "desktop"
  const back = async () => {
    if (!phone) return
    await page.getByRole("button", { name: "Fix login redirect loop", exact: true }).filter({ visible: true }).first().click()
  }
  const page = await visit(context, A, phone)
  await page.getByText("deck: project docs").filter({ visible: true }).waitFor()
  check(`${name}: the documents say which computer they are on`, true)
  await file(page, "diagram.md").click()
  await page.locator('[data-md-diagram="drawn"]').filter({ visible: true }).first().waitFor()
  check(`${name}: a Mermaid diagram in a far file is drawn`, true)
  await shoot(page, `far-mermaid-${name}`)
  await back()
  await file(page, "clip.webm").click()
  if (phone)
    await page.locator("video").filter({ visible: true }).first().evaluate((el: HTMLVideoElement) => el.play())
  check(`${name}: a far video knows its length`, await until(async () => ((await media(page))?.ready ?? 0) > 0), await media(page))
  await page.evaluate(() => {
    const el = [...document.querySelectorAll<HTMLMediaElement>("video")].find((one) => one.offsetParent)
    if (el) el.currentTime = el.duration / 2
  })
  check(`${name}: and can jump to the middle`, await until(async () => ((await media(page))?.at ?? 0) > 0.2), await media(page))
  await shoot(page, `far-video-${name}`)
}

const PICTURE = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="

async function same(context: BrowserContext, A: string, B: string): Promise<void> {
  const path = join(shared, "same.txt")
  const hub = `/srv/hub${path}`
  const before = await readFile(hub, "utf8")
  check("both computers have a file at this path, with other words in it", before.includes("HUB COPY") && (await readFile(path, "utf8")).includes(FAR), before)
  const opened = await ask("task.openCheckout", { repo: shared, title: "Same folder here" })
  check("a session here uses the same folder path", opened.ok, opened.said)
  const page = await visit(context, B)
  await page.getByText("Same folder here").filter({ visible: true }).first().waitFor()
  await file(page, "package.json").click()
  const place = page.getByRole("textbox", { name: "Address" }).filter({ visible: true })
  await place.click()
  await place.press("ControlOrMeta+a")
  await page.keyboard.insertText(path)
  await place.press("Enter")
  await page.getByText(FAR).or(page.getByText("HUB COPY")).filter({ visible: true }).first().waitFor()
  check("the tab shows the far computer's file", (await panel(page)).includes(FAR), await panel(page))
  await page.getByRole("button", { name: "Edit", exact: true }).filter({ visible: true }).click()
  await editor(page).click()
  await page.keyboard.press("ControlOrMeta+End")
  await page.keyboard.type("typed in the tab")
  const saved = await until(async () => (await readFile(path, "utf8")).includes("typed in the tab"), 15_000)
  check("an edit in the tab is saved on the far computer", saved, await readFile(path, "utf8"))
  check("and the file of the same path here is untouched", (await readFile(hub, "utf8")) === before, await readFile(hub, "utf8"))
  await shoot(page, "same-path-desktop")

  const shots = join(home.home, ".rove/attachments")
  const shot = join(shots, "attach-20261223-far.png")
  const there = Buffer.from(PICTURE, "base64")
  for (const [at, bytes] of [
    [shots, there],
    [`/srv/hub${shots}`, Buffer.concat([there, Buffer.from("HUB COPY")])],
  ] as const) {
    await mkdir(at, { recursive: true })
    await writeFile(join(at, "attach-20261223-far.png"), bytes)
  }
  const got = await ask("attachment.get", { taskId: A, path: shot })
  check("a picture attached to a far session is read from the far computer", got.said === JSON.stringify({ base64: PICTURE }), got.said)
}

const sh = (cmd: string, env = process.env) => {
  try {
    return execFileSync("bash", ["-c", cmd], { encoding: "utf8", env }).trim()
  } catch (err) {
    return `failed: ${String(err).slice(0, 200)}`
  }
}
const relays = () => sh("pgrep -f 'daemon relay' | tr '\\n' ' '")
const daemonPid = () => sh(`cat ${home.home}/.rove/daemon.pid | tr -dc '0-9 \\n' | head -1`)

async function look(context: BrowserContext, A: string, state: string, phone: boolean): Promise<void> {
  const page = await visit(context, A, phone).catch(() => null)
  if (!page) {
    console.log(`[${state}] ${phone ? "phone" : "desktop"}: the session row never came`)
    const only = context.pages().at(-1)
    if (only) await shoot(only, `${state}-norow-${phone ? "phone" : "desktop"}`)
    return
  }
  await page.waitForTimeout(6000)
  await shoot(page, `${state}-files-${phone ? "phone" : "desktop"}`)
  console.log(`[${state}] page: ${await panel(page)}`)
}

async function types(page: Page, name: string): Promise<boolean> {
  const made = join(work, name)
  await page.locator("[data-stream]").filter({ visible: true }).first().click({ timeout: 60_000 })
  return until(async () => {
    await page.keyboard.type(`touch ${name}`)
    await page.keyboard.press("Enter")
    await page.waitForTimeout(1500)
    return (await readFile(made, "utf8").catch(() => null)) !== null
  }, 30_000)
}

async function shell(context: BrowserContext, A: string): Promise<void> {
  const { childTaskId } = api(home, ["tab-new", "--task-id", A, "--kind", "shell"]) as { childTaskId: string }
  const tabs = () => JSON.stringify((api(home, ["get-task", "--task-id", childTaskId]) as { task: unknown }).task).includes(childTaskId)
  const alive = () => (api(home, ["pty-list"]) as { sessions: { key: string; alive: boolean; pid: number }[] }).sessions.find((one) => one.key.startsWith(childTaskId))
  const page = await visit(context, childTaskId)
  check("a shell on the far computer takes input", await types(page, "typed-before.txt"))
  const before = alive()
  for (const held of [4_000, 25_000]) {
    await writeFile("/srv/ctl/down", "")
    sh("pkill -f 'daemon relay'")
    await page.waitForTimeout(held)
    await shoot(page, `shell-away-${held}`)
    console.log(`[shell] ${held} ms away: ${await panel(page)}`)
    await rm("/srv/ctl/down", { force: true })
    check(`after ${held} ms away it takes input again by itself`, await types(page, `typed-after-${held}.txt`), await panel(page))
    const after = alive()
    check(`after ${held} ms away the shell is still the same one`, tabs() && after?.alive === true && after.pid === before?.pid, { before, after })
    await shoot(page, `shell-back-${held}`)
  }
}

async function openThen(context: BrowserContext, A: string, state: string, phone: boolean, act: () => Promise<void> | void, undo: () => Promise<void> | void): Promise<void> {
  const lost: string[] = []
  context.on("page", (opened) =>
    opened.on("websocket", (ws) => {
      const ops = new Map<number, string>()
      ws.on("framesent", ({ payload }) => {
        const frame = JSON.parse(String(payload))
        ops.set(frame.id, `${frame.op} ${JSON.stringify(frame.args ?? {}).slice(0, 120)}`)
      })
      ws.on("framereceived", ({ payload }) => {
        const frame = String(payload).startsWith("{") ? JSON.parse(String(payload)) : {}
        if (frame.ok === false) lost.push(`${ops.get(frame.id)} => ${frame.error?.code}`)
      })
    }),
  )
  const page = await visit(context, A, phone)
  page.on("pageerror", (err) => console.log(`[${state}] PAGE ERROR ${err.message} after ${JSON.stringify(lost.slice(-6))}`))
  await file(page, "diagram.md").waitFor()
  let opened = false
  try {
    await act()
    const from = Date.now()
    opened = await file(page, "big.txt")
      .click({ timeout: 3000 })
      .then(
        () => true,
        () => false,
      )
    const said = await until(async () => /did not answer|not answering|unreachable|lost|too old|offline|Retry|not allow|refus/i.test(await panel(page)), 60_000)
    check(`${state}: the page says why within a minute`, said, await panel(page))
    console.log(`[${state}] page after ${Date.now() - from} ms: ${await panel(page)}`)
    await shoot(page, `${state}-open-${phone ? "phone" : "desktop"}`)
  } finally {
    await undo()
  }
  const again = Date.now()
  const back = await until(async () => {
    if ((await panel(page)).includes(FAR)) return true
    if (!opened)
      await file(page, "big.txt")
        .click({ timeout: 1000 })
        .catch(() => {})
    return false
  }, 60_000)
  check(`${state}: the file shows once the computer is back${opened ? ", by itself" : ""}`, back, await panel(page))
  const attached = await until(async () => !(await page.locator("body").innerText()).includes("Could not open this session"), 30_000)
  check(`${state}: the session is open again by itself`, attached)
  console.log(`[${state}] back in ${Date.now() - again} ms`)
  await shoot(page, `${state}-back-${phone ? "phone" : "desktop"}`)
}

async function kept(context: BrowserContext, A: string): Promise<void> {
  const page = await visit(context, A)
  const disk = () => readFile(join(work, "draft.txt"), "utf8")
  const put = async (words: string) => {
    await editor(page).click()
    await page.keyboard.press("ControlOrMeta+End")
    await page.keyboard.insertText(words)
    return editor(page).innerText()
  }
  await file(page, "draft.txt").click()
  await page.getByRole("button", { name: "Edit", exact: true }).filter({ visible: true }).click()
  await put("before the cut. ")
  check("an edit is saved on the far computer", await until(async () => (await disk()).includes("before the cut."), 15_000), await disk())
  await writeFile("/srv/ctl/down", "")
  sh("pkill -f 'daemon relay'")
  try {
    const typed = await put("during the cut. ")
    check("the editor took the words typed as the link went down", typed.includes("during the cut."), typed)
    check("the page says the computer is away", await until(async () => /deck is unreachable/.test(await panel(page)), 40_000), await panel(page))
    await shoot(page, "kept-away")
  } finally {
    await rm("/srv/ctl/down", { force: true })
  }
  const saved = await until(async () => (await disk()).includes("during the cut."), 60_000)
  await shoot(page, "kept-back")
  check("words typed as the link went down reach the far file once it is back", saved, { disk: await disk(), page: await panel(page) })
}

async function states(context: BrowserContext, A: string): Promise<void> {
  await matrix("up", A)

  rove(home, ["machine", "inbound", "deny", "terminals"])
  await matrix("denied", A)
  await look(context, A, "denied", false)
  rove(home, ["machine", "inbound", "allow", "terminals"])

  await openThen(
    context,
    A,
    "cut",
    false,
    async () => {
      await writeFile("/srv/ctl/down", "")
      console.log(`relays: ${relays()} ${sh("pkill -f 'daemon relay'; sleep 0.5; pgrep -fc 'daemon relay'")}`)
    },
    () => rm("/srv/ctl/down", { force: true }),
  )
  await writeFile("/srv/ctl/down", "")
  sh("pkill -f 'daemon relay'")
  try {
    await matrix("down", A)
    await look(context, A, "down", false)
  } finally {
    await rm("/srv/ctl/down", { force: true })
  }
  await until(async () => (await ask("files.list", { taskId: A })).ok, 60_000)

  await openThen(
    context,
    A,
    "frozen",
    false,
    () => void console.log(`stop ${daemonPid()} ${sh(`kill -STOP ${daemonPid()}`)}`),
    () => void sh(`kill -CONT ${daemonPid()}`),
  )

  sh(`kill -STOP ${daemonPid()}`)
  try {
    await Promise.all([
      ask("file.read", { taskId: A, path: "docs/guide.md" }, 90_000),
      ask("doc.read", { taskId: A, name: "plan.md" }, 90_000),
      ask("files.search", { taskId: A, query: "far computer", search: "s3" }, 90_000),
    ]).then((all) => all.forEach((got) => console.log(`[frozen] ${got.ms}ms ${got.said}`)))
  } finally {
    sh(`kill -CONT ${daemonPid()}`)
  }

  const restarting = spawn("/srv/farbin/rove", ["daemon", "restart"], { env: home.env, stdio: "ignore" })
  await matrix("restarting", A)
  restarting.unref()
  await matrix("restarted", A)
}

async function frozenPhone(context: BrowserContext, A: string): Promise<void> {
  await openThen(
    context,
    A,
    "frozen",
    true,
    () => void sh(`kill -STOP ${daemonPid()}`),
    () => void sh(`kill -CONT ${daemonPid()}`),
  )
}

async function diffs(context: BrowserContext, A: string): Promise<void> {
  const page = await visit(context, A)
  const diff = page.locator("section[data-kind='diff']").filter({ visible: true })
  const show = async (name: string) => {
    await file(page, name).click({ button: "right" })
    await page.getByRole("menuitem", { name: /^Open diff/ }).click()
  }
  const says = (words: string, ms: number) => until(async () => (await diff.innerText()).includes(words), ms)
  await show("one.txt")
  check("the changes of a far file show", await says("ALPHA", 15_000), await panel(page))
  sh(`kill -STOP ${daemonPid()}`)
  try {
    await show("two.txt")
    check("a diff the far computer does not send says so", await says("deck", 45_000), await diff.innerText())
    await show("one.txt")
    check("a diff read before is still there", await says("ALPHA", 3_000), await diff.innerText())
    await show("two.txt")
    check("and never stands under another file's name", await until(async () => !(await diff.innerText()).includes("ALPHA"), 45_000), await diff.innerText())
    await show("one.txt")
    await page.waitForTimeout(30_000)
    check("a diff read before stays when asking again fails", await says("ALPHA", 100), await diff.innerText())
    await shoot(page, "diffs-away")
    await show("two.txt")
  } finally {
    sh(`kill -CONT ${daemonPid()}`)
  }
  check("the other diff shows by itself once the computer is back", await says("BRAVO", 60_000), await diff.innerText())
}

async function changed(context: BrowserContext, A: string, phone = false): Promise<void> {
  const pages: [string, Page][] = []
  const said = (page: Page) => page.locator("body").innerText()
  const names = ["edition.md", "edition.txt", "edition.csv"]
  const edition = (n: number) =>
    Promise.all(names.map((name) => writeFile(join(work, name), name.endsWith("csv") ? `name,count\nEdition ${n},${n}\n` : `Edition ${n}\n${"\n".repeat(n)}`)))
  await edition(1)
  for (const name of names) {
    const page = await visit(context, A, phone)
    await file(page, name).click()
    check(`${name}: shows as it is`, await until(async () => (await said(page)).includes("Edition 1"), 30_000), await panel(page))
    pages.push([name, page])
  }
  sh(`kill -STOP ${daemonPid()}`)
  try {
    await edition(2)
    await Bun.sleep(45_000)
    for (const [name, page] of pages) check(`${name}: what was read stays while the computer hangs`, (await said(page)).includes("Edition 1"), await panel(page))
  } finally {
    sh(`kill -CONT ${daemonPid()}`)
  }
  for (const [name, page] of pages) {
    const fresh = await until(async () => /Edition 2/.test(await said(page)) && !(await said(page)).includes("Edition 1"), 60_000)
    check(`${name}: what changed meanwhile shows once the computer is back`, fresh, await panel(page))
    await shoot(page, `changed-${name}-${phone ? "phone" : "desktop"}`)
  }
}

async function old(context: BrowserContext, A: string): Promise<void> {
  const prefix = process.env.ROVE_OLD
  if (!prefix) return
  await copyFile("/srv/farbin/rove", "/srv/ctl/rove-new")
  await writeFile("/srv/farbin/rove", `#!/bin/bash\nexec ${prefix}/bin/rove "$@"\n`)
  console.log(`old: stop ${daemonPid()} ${sh("bash /srv/ctl/rove-new daemon stop 2>&1", home.env)}`)
  spawn("bash", ["-c", "nohup /srv/farbin/rove daemon start >/tmp/out/old-daemon.log 2>&1 &"], { env: home.env, stdio: "ignore" })
  sh("pkill -f 'daemon relay'")
  await Bun.sleep(5000)
  const running = sh("/srv/farbin/rove daemon status 2>&1", home.env)
  console.log(`old: ${running}`)
  check("the far daemon is the old one", sh(`tr '\\0' ' ' < /proc/${daemonPid()}/cmdline`).includes(prefix), sh(`tr '\\0' ' ' < /proc/${daemonPid()}/cmdline`))
  await until(async () => (await ask("files.list", { taskId: A })).ok, 60_000)
  await matrix("old", A)
  for (const [op, args] of [
    ["files.browse", { dir: outside }],
    ["file.read", { path: join(outside, "notes.md") }],
    ["doc.list", {}],
  ] as const) {
    const got = await ask(op, { taskId: A, ...args })
    check(`old: ${op} says the far Rove is too old`, got.said.includes("MACHINE_VERSION_SKEW"), got.said)
  }
  await look(context, A, "old", false)
}

async function oldPhone(context: BrowserContext, A: string): Promise<void> {
  if (process.env.ROVE_OLD) await look(context, A, "old", true)
}

await walk(
  [
    ["previews", WIDE, (context, A) => previews(context, A)],
    ["previews-phone", PHONE, (context, A) => previews(context, A, true)],
    ["same", WIDE, same],
    ["kept", WIDE, kept],
    ["shell", WIDE, shell],
    ["states", WIDE, states],
    ["diffs", WIDE, diffs],
    ["changed", WIDE, (context, A) => changed(context, A)],
    ["changed-phone", PHONE, (context, A) => changed(context, A, true)],
    ["frozen-phone", PHONE, frozenPhone],
    ["old", WIDE, old],
    ["old-phone", PHONE, oldPhone],
  ],
  {
    prepare: async (root, A) => {
      work = await worktree(home, A)
      outside = join(root, "elsewhere")
      await mkdir(join(work, "docs"), { recursive: true })
      await mkdir(outside, { recursive: true })
      await writeFile(join(work, "docs/guide.md"), `# Guide\n\n${FAR}\n`)
      await writeFile(join(work, "diagram.md"), "# Flow\n\n```mermaid\nflowchart LR\n  A[Far] --> B[Hub]\n```\n")
      await writeFile(join(work, "draft.txt"), `${FAR}\n`)
      await writeFile(join(work, "big.txt"), `${FAR}\n`.repeat(2000))
      for (const name of ["edition.md", "edition.txt", "edition.csv"]) await writeFile(join(work, name), "")
      await writeFile(join(work, "one.txt"), "ALPHA\n")
      await writeFile(join(work, "two.txt"), "BRAVO\n")
      shared = join(root, "shared")
      await mkdir(shared)
      await writeFile(join(shared, "same.txt"), `${FAR}\n`)
      api(home, ["add", "--repo", shared, "--no-parent", "--title", "Same folder there", "--command", "bash --norc --noprofile -i", "--start"])
      execFileSync("git", ["init", "-q", shared])
      await writeFile(join(outside, "notes.md"), `secret ${FAR}\n`)
      for (const at of [work, outside]) await copyFile(join(import.meta.dirname, "fixtures/clip.webm"), join(at, "clip.webm"))
      await mkdir(dir, { recursive: true })
      await writeFile(join(dir, "plan.md"), `# Plan\n\n${FAR}\n`)
    },
  },
)
