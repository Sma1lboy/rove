import { randomBytes } from "node:crypto"
import { chmod, mkdir, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { crc32, deflateSync } from "node:zlib"
import type { Page } from "@playwright/test"
import { zeroNext, zeroed } from "../zero-next.ts"
import { say } from "./fixture.ts"
import { type Run, bridgeCall, chat, chatCount, chatShows, must, pageUrl, row, taskApi, until } from "./harness.ts"
import { A, type Scenario, openChat, sendOnce } from "./steps.ts"

const cut = (run: Run, what: string) =>
  run.step(`the bridge's send gave 0 for ${what}`, async () => must(await until(async () => zeroed() === 1), `${zeroed()} times`))

const scenario = (name: string, relay: boolean, body: Scenario["body"]): Scenario => ({
  id: `zero-${name}${relay ? "-relay" : ""}`,
  viewport: "desktop",
  engine: "chromium",
  ci: false,
  relay,
  body,
})

const sending = async (run: Run): Promise<void> => {
  await openChat(run, A)
  for (let i = 1; i <= 3; i++) {
    zeroNext("op tab.send")
    await sendOnce(run, A, `zero send ${i} ${Date.now()}`)
    await cut(run, "tab.send")
    await run.step("nothing in the chat says it was not sent", async () => {
      const said = await run.page.locator("body").innerText()
      must(!/not sent|may not have|not delivered|couldn't send|could not send/i.test(said), said.slice(-400).replace(/\s+/g, " "))
    })
  }
}

const reading = async (run: Run): Promise<void> => {
  const { page, w } = run
  await openChat(run, A)
  for (let round = 1; round <= 3; round++) {
    zeroNext("event transcript.update")
    const words = Array.from({ length: 8 }, (_, i) => `zero round ${round} line ${i} end`)
    for (const line of words) {
      await say(chat(w, A), "assistant", line)
      await Bun.sleep(250)
    }
    await cut(run, "a chat update")
    for (const line of words)
      await run.step(`"${line}" is there once`, async () => {
        await chatShows(page, line)
        const n = await chatCount(page, line)
        must(n === 1, `${n} times`)
      })
  }
}

const SCRIPT = `#!/bin/bash
printf '\\033[?25l'
until [ -e "$1" ]; do sleep 0.1; done
for i in $(seq 1 110); do printf 'row %04d of the numbered output\\r\\n' "$i"; sleep 0.06; done
sleep 600
`

const terminal = async (run: Run): Promise<void> => {
  const { page, w } = run
  if (!w.bridge.url.includes("code=")) await bridgeCall(w, "prefs.set", { key: "sessionWave", value: false })
  const script = join(w.a.home.root, "numbers.sh")
  await writeFile(script, SCRIPT)
  await chmod(script, 0o755)
  const mark = Date.now()
  const go = `/tmp/walk-go-${mark}`
  const title = `Numbers ${mark}`
  taskApi(w, ["add", "--repo", w.a.repo, "--no-parent", "--title", title, "--command", `bash ${script} ${go}`, "--start"])
  const screen = (on: Page) => on.locator(".gespenst, .xterm").filter({ visible: true }).first()
  await run.step("open the numbers", async () => {
    await row(page, title).click()
    await screen(page).waitFor()
    await page.waitForTimeout(3000)
  })
  await writeFile(go, "")
  await page.waitForTimeout(2500)
  zeroNext("event term.data")
  await cut(run, "terminal output")
  await page.waitForTimeout(16_000)
  const other = await page.context().newPage()
  await run.step("a fresh page on the same terminal", async () => {
    await other.goto(pageUrl(w))
    await row(other, title).click()
    await screen(other).waitFor()
    await other.waitForTimeout(3000)
  })
  for (const back of [0, 600, 1200])
    await run.step(`${back} px back, both pages show the same rows`, async () => {
      const shots: Buffer[] = []
      for (const [i, on] of [page, other].entries()) {
        await on.bringToFront()
        await screen(on).hover()
        if (back) await on.mouse.wheel(0, -600)
        await on.mouse.move(5, 5)
        await on.waitForTimeout(800)
        const box = (await screen(on).boundingBox())!
        shots.push(await on.screenshot({ clip: { ...box, width: 600 }, path: join(w.out, `zero-terminal-${back}-${i ? "fresh" : "kept"}.png`) }))
      }
      must((shots[0] as Buffer).equals(shots[1] as Buffer), "the pictures differ")
    }, 30_000)
  await other.close()
}

const noise = (width: number, height: number): Buffer => {
  const part = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data])
    const [size, sum] = [Buffer.alloc(4), Buffer.alloc(4)]
    size.writeUInt32BE(data.length)
    sum.writeUInt32BE(crc32(body) >>> 0)
    return Buffer.concat([size, body, sum])
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(width, 0)
  head.writeUInt32BE(height, 4)
  head.set([8, 2, 0, 0, 0], 8)
  const rows = Array.from({ length: height }, () => Buffer.concat([Buffer.alloc(1), randomBytes(width * 3)]))
  return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), part("IHDR", head), part("IDAT", deflateSync(Buffer.concat(rows))), part("IEND", Buffer.alloc(0))])
}

const picture = async (run: Run): Promise<void> => {
  const { page, w } = run
  const kept = join(w.a.home.home, ".rove/attachments")
  await mkdir(kept, { recursive: true })
  const put = async (name: string, width: number, height: number) => {
    await writeFile(join(kept, name), noise(width, height))
    await say(chat(w, A), "user", `Look at ${name}\n\nimages[0]: ${join(kept, name)}`)
  }
  const ready = () => page.locator('[data-image-state="ready"] img').filter({ visible: true }).count()
  const failed = page.locator('[data-image-state="failed"]').filter({ visible: true })
  const looks = async (name: string) => {
    await page.waitForTimeout(800)
    await page.screenshot({ path: join(w.out, `zero-image-${name}.png`) })
  }
  await openChat(run, A)
  let sockets = 0
  page.on("websocket", () => sockets++)
  zeroNext("op attachment.get", 3)
  await put("attach-20261224-aa11-big.png", 1200, 900)
  await run.step("cut off three times", async () => must(await until(async () => zeroed() === 3, 25_000), `${zeroed()} times`), 30_000)
  await run.step("the picture says it could not be loaded", async () => must(await until(async () => (await failed.count()) === 1), "nothing said"))
  await looks("failed")
  const was = sockets
  await put("attach-20261224-aa12-small.png", 60, 40)
  await put("attach-20261224-aa13-big-too.png", 1200, 800)
  await run.step("a small and another large picture load", async () => must(await until(async () => (await ready()) === 2), `${await ready()} loaded`))
  await failed.getByRole("button").click()
  await looks("after-retry")
  console.log(`OPEN picture: after Retry failed ${await failed.count()}, ready ${await ready()}, reconnects ${sockets}`)
  await run.step("no connection was lost since", async () => must(sockets === was, `${was} then ${sockets}`))
  await page.reload()
  await openChat(run, A)
  await run.step("after a reload all three show", async () => must(await until(async () => (await ready()) === 3), `${await ready()} loaded`))
  await looks("reloaded")
}

export const ZERO: readonly Scenario[] = [false, true].flatMap((relay) => [
  scenario("send", relay, sending),
  scenario("chat", relay, reading),
  scenario("terminal", relay, terminal),
  scenario("image", relay, picture),
])
