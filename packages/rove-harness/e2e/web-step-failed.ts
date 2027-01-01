import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { engine, whereStopped } from "./browser.ts"
import { step } from "./steps.ts"
import { api, seedHome, stopHome } from "./tour/seed.ts"
import { startBridge, stopBridge } from "./tour/shoot.ts"

const failures: string[] = []
const check = (what: string, ok: boolean, saw: unknown = ""): void => {
  step()
  console.log(`${ok ? "✓" : "✗"} ${engine.name()}: ${what}${ok ? "" : `: ${JSON.stringify(saw)}`}`)
  if (!ok) failures.push(what)
}

function watchRed(): void {
  const seen: string[] = []
  Reflect.set(window, "__red", seen)
  const look = () => {
    const probe = document.createElement("i")
    probe.style.color = "var(--destructive)"
    document.body.append(probe)
    const red = getComputedStyle(probe).color
    probe.remove()
    for (const el of document.querySelectorAll('[data-tp-part="transcript-thread"] span'))
      if (el.childElementCount === 0 && /失败|没成功/.test(el.textContent ?? "") && el.getClientRects().length > 0) {
        const said = `${el.textContent}${getComputedStyle(el).color === red ? " red" : ""}`
        if (!seen.includes(said)) seen.push(said)
      }
    requestAnimationFrame(look)
  }
  look()
}

const roveDir = resolve(import.meta.dirname, "../../rove")
const version = JSON.parse(readFileSync(join(roveDir, "package.json"), "utf8")).version
const root = realpathSync(mkdtempSync(join(tmpdir(), "step-failed-")))
const home = await seedHome("empty", root, roveDir, version)
writeFileSync(join(home.home, ".config/rove/state.json"), JSON.stringify({ "app.lastRunVersion": version, welcomed: true, skillHintSeen: "1" }))
writeFileSync(join(home.home, ".stand-ins/claude"), `#!/bin/bash\nexec node "${join(import.meta.dirname, "away/breaks.mjs")}" "$@"\n`, { mode: 0o755 })
const bridge = await startBridge(home)
const browser = await engine.launch()
try {
  for (const width of [1440, 390]) {
    const name = width === 390 ? "阿手" : "阿福"
    const { taskId } = api(home, ["bot-create", "--name", name, "--hello", "你好"]) as { taskId: string }
    const context = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: "dark", locale: "zh-CN", hasTouch: width === 390 })
    await context.addInitScript(() => localStorage.setItem("rove.web.locale", "zh"))
    const page = await context.newPage()
    page.setDefaultTimeout(20_000)
    const shot = async (label: string) => {
      if (process.env.ROVE_SHOTS) await page.screenshot({ path: join(process.env.ROVE_SHOTS, `${engine.name()}-${width}-${label}.png`) })
    }
    const seen = () => page.evaluate(() => (Reflect.get(window, "__red") as string[]).splice(0))
    const folds = page.locator('[data-tp-part="tools-summary"]').filter({ visible: true })
    try {
      await page.goto(bridge.url)
      await page.getByRole("button", { name }).filter({ visible: true }).first().click()
      await page.locator("textarea").filter({ visible: true }).first().waitFor()
      await page.evaluate(watchRed)
      for (const [ask, answer, steps] of [
        ["登录改成验证码", "54 个测试全过", "a step in the middle"],
        ["最后看一眼谁在用", "没有别的地方用到它", "the last step, then the agent's words"],
      ] as const) {
        api(home, ["send", "--task-id", taskId, "--prompt", ask])
        await page.getByText(answer).filter({ visible: true }).first().waitFor()
        await page.waitForTimeout(1500)
        const words = await seen()
        check(`${width}: ${steps}: grey in every frame, and it says so`, words.join() === "没成功", words)
        const head = await folds.last().innerText()
        check(`${width}: ${steps}: the head of the group counts no failure`, /2 次工具调用/.test(head) && !/失败/.test(head), head)
      }
      await folds.first().click()
      const missed = page.locator('[data-tp-part="tool-line"]').filter({ hasText: "没成功", visible: true }).first()
      await missed.click()
      await page.getByText("No such file or directory").filter({ visible: true }).first().waitFor()
      check(`${width}: the opened step shows the exit code and the output`, await page.getByText("Exit code 1").filter({ visible: true }).count() === 1)
      await page.waitForTimeout(600)
      await shot("missed")
      await folds.first().click()
      await seen()
      api(home, ["send", "--task-id", taskId, "--prompt", "发布到预览"])
      await folds.filter({ hasText: "1 次失败" }).waitFor()
      await folds.last().click()
      await page.waitForTimeout(600)
      const words = await seen()
      check(`${width}: a step that stopped the work is red, in its row and in the head`, words.includes("失败 red") && words.includes("1 次失败 red"), words)
      await shot("stopped")
    } catch (err) {
      await shot("trouble")
      check(`${width}: the walk finished`, false, whereStopped(err))
    }
    await context.close()
  }
} finally {
  await browser.close()
  await stopBridge(bridge)
  stopHome(home)
  rmSync(root, { recursive: true, force: true })
}
if (failures.length) console.error(`\n${failures.length} failed:\n${failures.join("\n")}`)
process.exit(failures.length ? 1 : 0)
