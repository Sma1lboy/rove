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
  const opened = page.getByText("the second file").filter({ visible: true }).first()
  const either = await until(async () => (await says.isVisible()) || (await opened.isVisible()), 150_000)
  console.log(`OPEN ${WEB} two: ${(await opened.isVisible()) ? "opened by itself" : either ? "said too much is loading" : "NOTHING SAID"} at ${at()}, reconnects ${sockets}`)
  await page.waitForTimeout(1000)
  await shoot(page, `two-big-${WEB}-first`)
  for (let was = -1; was !== line.passed; await page.waitForTimeout(3000)) {
    was = line.passed
    await page.waitForTimeout(3000)
    if (performance.now() - began > 240_000) break
  }
  console.log(`OPEN ${WEB} two: line quiet at ${at()}, reconnects ${sockets}`)
  const again = performance.now()
  const took = () => `${((performance.now() - again) / 1000).toFixed(1)} s`
  if (!(await opened.isVisible())) await press("two.txt")
  let how = "a click in the tree"
  if (!(await until(() => opened.isVisible(), 80_000))) {
    how = "the reload button"
    await page.getByRole("button", { name: /^Reload|^Refresh/ }).filter({ visible: true }).first().click()
    await until(() => opened.isVisible(), 80_000)
  }
  console.log(`OPEN ${WEB} two: ${(await opened.isVisible()) ? "came" : "DID NOT COME"} ${took()} after asking again with ${how}, reconnects ${sockets}`)
  await shoot(page, `two-big-${WEB}-again`)
  check(`${WEB}: the second one opens when asked again`, await opened.isVisible(), (await page.locator("body").innerText()).slice(-300))
}

await walk([["two", WIDE, two]], {
  prepare: async (_, A) => {
    work = await worktree(home, A)
  },
})
