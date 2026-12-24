import { readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { BrowserContext } from "@playwright/test"
import { ENGINE, conflict } from "./cross/page.ts"
import { WIDE, check, dir, mode, open, rich, visit, walk } from "./docs/stand.ts"

const TEXT = "# Plan\n\nFirst words.\n"
const CASES = [
  ["heading", TEXT.replace("Plan", "Plan of the agent"), "Plan of the agent"],
  ["same line", TEXT.replace("First words", "First agent words"), "First agent words"],
] as const

async function tries(context: BrowserContext, task: string): Promise<void> {
  const seen = { conflict: 0, kept: 0, lost: 0 }
  for (const [what, theirs, agent] of CASES)
    for (let i = 0; i < 12; i++) {
      const name = `kept-${what.replace(" ", "-")}-${i}.md`
      const path = join(dir, name)
      const mine = `x${i}y`
      await writeFile(path, TEXT)
      const page = await visit(context, task, false, false)
      await open(page, name)
      await mode(page, "Edit")
      await rich(page).getByText("First words.").click()
      await page.keyboard.press("End")
      await writeFile(path, theirs)
      await page.keyboard.type(mine)
      await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")))
      await Bun.sleep(5000)
      const disk = await readFile(path, "utf8")
      const shown = await rich(page).innerText()
      const bar = (await conflict(page).count()) > 0
      const lost = [
        ...(disk.includes(agent) ? [] : ["agent on disk"]),
        ...(shown.includes(mine) ? [] : ["mine in editor"]),
        ...(bar ? [] : [...(disk.includes(mine) ? [] : ["mine on disk"]), ...(shown.includes(agent) ? [] : ["agent in editor"])]),
      ]
      seen[lost.length ? "lost" : bar ? "conflict" : "kept"]++
      console.log(`· ${ENGINE} ${what} ${i}: ${bar ? "conflict" : "no conflict"}; disk ${JSON.stringify(disk)}; editor ${JSON.stringify(shown)}; lost ${lost.join(", ") || "nothing"}`)
      await page.close()
    }
  console.log(`TOTAL ${ENGINE} ${JSON.stringify(seen)}`)
  check("nothing was lost", seen.lost === 0, seen)
  check("both sides were merged at least once", seen.kept > 0, seen)
}

await walk([["kept", WIDE, tries]])
