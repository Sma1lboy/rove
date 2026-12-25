import { resolve } from "node:path"
import { chromium } from "@playwright/test"

const WEB = resolve(import.meta.dirname, "../../rove-web")
const LIST_FPS = 24
const SECONDS = 3
const server = Bun.spawn(["bunx", "vite", "dev", "--port", "5537", "--strictPort"], { cwd: WEB, stdout: "pipe", stderr: "ignore" })
let origin = ""
let seen = ""
for await (const chunk of server.stdout) {
  seen += new TextDecoder().decode(chunk).replace(/\x1b\[[0-9;]*m/g, "")
  origin = /Local:\s+(http:\/\/\S+?)\/?\s/.exec(seen)?.[1] ?? ""
  if (origin) break
}
if (!origin) throw new Error(`vite did not start:\n${seen}`)

type Fiber = { child: Fiber | null; sibling: Fiber | null; alternate: Fiber | null; flags: number; type: unknown; stateNode: unknown }
function countAvatarDraws(): void {
  const drawn = { commits: 0, avatars: 0 }
  const listed = (fiber: Fiber): boolean => {
    let host = fiber.child
    while (host && !(host.stateNode instanceof Element)) host = host.child
    return !!(host?.stateNode as Element | undefined)?.closest("[data-bot-list]")
  }
  const walk = (fiber: Fiber): number => {
    let found = 0
    for (let c = fiber.child; c; c = c.sibling) {
      if (c.flags & 1 && typeof c.type === "function" && c.type.name === "Avatar" && listed(c)) found++
      if (!c.alternate || c.child !== c.alternate.child) found += walk(c)
    }
    return found
  }
  Reflect.set(window, "__avatarDraws", drawn)
  Reflect.set(window, "__REACT_DEVTOOLS_GLOBAL_HOOK__", {
    supportsFiber: true,
    renderers: new Map(),
    inject: () => 1,
    onCommitFiberUnmount() {},
    onPostCommitFiberRoot() {},
    checkDCE() {},
    onCommitFiberRoot: (_: unknown, root: { current: Fiber }) => {
      const found = walk(root.current)
      drawn.avatars += found
      if (found) drawn.commits++
    },
  })
}

const browser = await chromium.launch()
const failures: string[] = []
const expect = (name: string, ok: boolean, detail: unknown): void => {
  console.log(`${ok ? "ok  " : "FAIL"} ${name} ${JSON.stringify(detail)}`)
  if (!ok) failures.push(name)
}
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(15_000)
  await page.addInitScript(countAvatarDraws)
  await page.goto(`${origin}/gallery.html`)
  const list = page.locator("[data-bot-list]")
  await list.scrollIntoViewIfNeeded()
  const listed = await list.locator("[data-bot-pose]").count()
  expect("the gallery lists a sidebar's worth of avatars", listed >= 30, { listed })
  await page.waitForFunction(
    (n) => document.querySelectorAll("[data-bot-list] image[href^='data:']").length >= n,
    listed,
  )
  const read = () => page.evaluate(() => ({ ...(Reflect.get(window, "__avatarDraws") as { commits: number; avatars: number }) }))
  const over = async (): Promise<{ commits: number; avatars: number }> => {
    const from = await read()
    await page.waitForTimeout(SECONDS * 1000)
    const to = await read()
    return { commits: (to.commits - from.commits) / SECONDS, avatars: (to.avatars - from.avatars) / SECONDS }
  }
  const pick = async (pose: string): Promise<void> => {
    await page.getByLabel("What the bot is doing").getByText(pose, { exact: true }).click()
    await page.mouse.move(5, 5)
    await page.waitForTimeout(2500)
  }
  await page.mouse.move(5, 5)
  await page.waitForTimeout(2500)
  const cdp = await page.context().newCDPSession(page)
  await cdp.send("Performance.enable")
  const busy = async (): Promise<number> =>
    (await cdp.send("Performance.getMetrics")).metrics.find((m) => m.name === "TaskDuration")?.value ?? 0
  for (const pose of ["idle", "waiting", "done", "failed", "asleep", "working"]) {
    await pick(pose)
    const before = await busy()
    const live = await over()
    const cpu = Math.round(((await busy()) - before) * (100 / SECONDS))
    if (pose === "idle" || pose === "asleep") expect(`${pose} avatars in a list draw nothing once settled`, live.commits === 0, { ...live, cpu: `${cpu}%` })
    else expect(`${pose} avatars in a list stay alive, no faster than the list frame rate`, live.commits > 0 && live.commits <= LIST_FPS * 1.25, { ...live, cpu: `${cpu}%` })
  }
  await page.evaluate(() => document.querySelector<HTMLElement>("[data-bot-list]")?.style.setProperty("display", "none"))
  await page.waitForTimeout(600)
  const hidden = await over()
  expect("avatars nobody can see draw nothing", hidden.commits === 0, hidden)
  const calm = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" })
  calm.setDefaultTimeout(15_000)
  await calm.addInitScript(countAvatarDraws)
  await calm.goto(`${origin}/gallery.html`)
  await calm.locator("[data-bot-list]").scrollIntoViewIfNeeded()
  await calm.getByLabel("What the bot is doing").getByText("working", { exact: true }).click()
  await calm.waitForTimeout(3000)
  const from = await calm.evaluate(() => (Reflect.get(window, "__avatarDraws") as { commits: number }).commits)
  await calm.waitForTimeout(SECONDS * 1000)
  const to = await calm.evaluate(() => (Reflect.get(window, "__avatarDraws") as { commits: number }).commits)
  expect("with reduced motion a working avatar holds one frame", to === from, { commits: (to - from) / SECONDS })
} finally {
  await browser.close()
  server.kill()
}
if (failures.length) {
  console.error(`${failures.length} failed`)
  process.exit(1)
}
