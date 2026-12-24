import { writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { BrowserContext } from "@playwright/test"
import { WIDE, check, home, shoot, until, visit, walk } from "./docs/stand.ts"
import { line } from "./slow-line.ts"
import { worktree } from "./tour/seed.ts"

const ROW = '  "city": "城市里的人们写了很多字", "n": 1,\n'
const REST = ROW.repeat(Math.floor((49.9 * 1024 * 1024) / Buffer.byteLength(ROW)))
let work = ""

const two = async (context: BrowserContext, task: string) => {
  await writeFile(join(work, "one.txt"), `the first file\n${REST}`)
  await writeFile(join(work, "two.txt"), `the second file\n${REST}`)
  const page = await visit(context, task, false)
  let sockets = 0
  page.on("websocket", () => sockets++)
  const press = (name: string) => page.locator("section[data-kind='files']").getByText(name, { exact: true }).filter({ visible: true }).first().click()
  await page.waitForTimeout(1500)
  line.bytesPerMs = 1024
  const began = performance.now()
  const at = () => `${((performance.now() - began) / 1000).toFixed(1)} s`
  await press("one.txt")
  await page.waitForTimeout(300)
  await press("two.txt")
  const says = page.getByText("Too much is still loading").filter({ visible: true }).first()
  check("the second one says too much is still loading", await until(() => says.isVisible(), 30_000), (await page.locator("body").innerText()).slice(-500))
  console.log(`OPEN two: said so at ${at()}, reconnects ${sockets}`)
  await page.waitForTimeout(1000)
  await shoot(page, "two-big-waits")
  await page.waitForTimeout(75_000)
  await shoot(page, "two-big-later")
  await press("one.txt")
  check("the first one is there", await until(() => page.getByText("the first file").filter({ visible: true }).first().isVisible(), 90_000))
  console.log(`OPEN two: first shown at ${at()}, reconnects ${sockets}`)
  await press("two.txt")
  check("asked again later, the second one opens", await until(() => page.getByText("the second file").filter({ visible: true }).first().isVisible(), 120_000), (await page.locator("body").innerText()).slice(-500))
  console.log(`OPEN two: second shown at ${at()}, reconnects ${sockets}`)
  await shoot(page, "two-big-opened")
}

await walk([["two", WIDE, two]], {
  prepare: async (_, A) => {
    work = await worktree(home, A)
  },
})
