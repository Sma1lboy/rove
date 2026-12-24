import { writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { BrowserContext } from "@playwright/test"
import { WIDE, check, home, shoot, until, visit, walk } from "./docs/stand.ts"
import { line } from "./slow-line.ts"
import { worktree } from "./tour/seed.ts"

const WEB = process.env.OPEN_WEB ?? "?"
const ROW = '  "city": "城市里的人们写了很多字", "n": 1,\n'
const REST = ROW.repeat(Math.floor((49.9 * 1024 * 1024) / Buffer.byteLength(ROW)))
let work = ""

const behind = async (context: BrowserContext, task: string) => {
  await writeFile(join(work, "one.txt"), `the first file\n${REST}`)
  await writeFile(join(work, "two.txt"), "the second file\n")
  const page = await visit(context, task, false)
  let sockets = 0
  page.on("websocket", () => sockets++)
  await page.waitForTimeout(1500)
  line.bytesPerMs = 1024
  const began = performance.now()
  const at = () => `${((performance.now() - began) / 1000).toFixed(1)} s`
  await page.locator("section[data-kind='files']").getByText("one.txt", { exact: true }).filter({ visible: true }).first().click()
  await page.waitForTimeout(300)
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await page.keyboard.press("Control+a")
  await page.keyboard.press("g")
  await page.locator('input[aria-label="Open a file"]').fill("two.txt")
  const found = page.getByRole("dialog").getByText("two.txt").filter({ visible: true }).first()
  const came = await until(() => found.isVisible(), 180_000)
  console.log(`OPEN ${WEB} list behind 50 MB at 1 MB/s: ${came ? "came" : "DID NOT COME"} at ${at()}, reconnects ${sockets}`)
  await shoot(page, `list-behind-${WEB}`)
  check(`${WEB}: the list of files comes`, came)
}

await walk([["behind", WIDE, behind]], {
  prepare: async (_, A) => {
    work = await worktree(home, A)
  },
})
