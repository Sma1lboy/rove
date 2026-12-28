import { mkdirSync, writeFileSync } from "node:fs"
import { readFile, readdir } from "node:fs/promises"
import { join, resolve } from "node:path"
import type { BrowserContext, Page } from "@playwright/test"
import { say, until } from "./spaces/people.ts"
import { check, engine, out, step, walk } from "./spaces/stage.ts"
import { type Home, api } from "./tour/seed.ts"

const TITLE = "Plan the refund flow"
const STAND_IN = resolve(import.meta.dirname, "away/claude.mjs")
const ASKED = "Does this cover partial refunds?"
const SENT = "Please add a test for partial refunds"
let task = ""

async function written(home: Home): Promise<string> {
  const projects = join(home.home, ".claude/projects")
  const all = await readdir(projects, { recursive: true }).catch(() => [] as string[])
  const logs = all.filter((name) => name.endsWith(".jsonl")).map((name) => readFile(join(projects, name), "utf8"))
  return (await Promise.all(logs)).join("\n")
}

async function look(opened: BrowserContext[], make: () => Promise<BrowserContext>, name: string): Promise<Page> {
  const context = await make()
  opened.push(context)
  context.setDefaultTimeout(20_000)
  const page = await context.newPage()
  page.on("close", () => void page.video()?.saveAs(join(out, `${name}.webm`)).catch(() => {}))
  return page
}

await walk(
  async ({ home, browser, via }, url) => {
    for (const phone of [false, true]) {
      const at = `${engine}, owner on a ${phone ? "phone" : "desktop"}`
      await step(at, async (opened) => {
        const film = { recordVideo: { dir: out, size: phone ? { width: 390, height: 844 } : { width: 1200, height: 800 } } }
        const mine = phone
          ? { viewport: { width: 390, height: 844 }, hasTouch: true, ...film }
          : { viewport: { width: 1200, height: 800 }, ...film }
        const theirs = { viewport: { width: 900, height: 800 }, recordVideo: { dir: out, size: { width: 900, height: 800 } } }
        const grant = engine === "chromium" ? { permissions: ["clipboard-read", "clipboard-write"] } : {}
        const tag = phone ? "phone" : "desktop"
        const owner = await look(opened, () => browser.newContext({ ...mine, ...grant }), `owner-${tag}`)
        const press = (sel: string) => {
          const el = owner.locator(sel).filter({ visible: true }).first()
          return phone ? el.tap() : el.click()
        }
        await owner.goto(url)
        await press(phone ? `[data-row='${task}']` : `[data-rail-body] [data-row='${task}']`)
        await press(phone ? "[data-nav=share]" : "[data-share-open]")

        await press('[data-share-go="watch"]')
        const copied = await owner
          .locator('[data-share-go="watch"][data-copied]')
          .waitFor({ timeout: 8_000 })
          .then(
            () => true,
            () => false,
          )
        await check(`${at}: one press makes the Watch link and copies it`, copied)
        const watchLink = via(await owner.locator('[data-share-created="watch"] input').inputValue())

        const guest = await look(opened, () => browser.newContext(theirs), `watcher-${tag}`)
        await guest.goto(watchLink)
        await guest.getByText(TITLE).first().waitFor()
        await check(`${at}: the watcher sees the session`, true)
        await guest.getByPlaceholder(say("guest.askPlaceholder")).fill(ASKED)
        await guest.getByPlaceholder(say("guest.namePlaceholder")).fill("Mina")
        await guest.getByRole("button", { name: say("guest.send"), exact: true }).click()
        await owner.waitForTimeout(1500)
        await check(`${at}: what a watcher writes does not reach the agent by itself`, !(await written(home)).includes(ASKED))

        await press('[data-role="work"]')
        const offered = await owner
          .locator("[data-share-risk]")
          .waitFor({ timeout: 8_000 })
          .then(
            () => true,
            () => false,
          )
        await check(`${at}: Work together is offered, with the warning about running commands`, offered, await owner.locator("dialog").innerText())
        await owner.locator("[data-participant-name]").fill("Sam")
        await press('[data-share-go="work"]')
        const samLink = via(await owner.locator('[data-share-created="work"] input').inputValue())
        const row = owner.locator("[data-share-row]").filter({ hasText: "Sam" })
        await check(`${at}: Sam is listed as soon as the link is made`, await until(async () => (await row.count()) === 1, 5_000))

        const sam = await look(opened, () => browser.newContext(theirs), `sam-${tag}`)
        await sam.goto(samLink)
        await sam.locator("[data-participant-view]").waitFor()
        const shown = `${await guest.locator("body").innerText()}\n${await sam.locator("body").innerText()}`
        await check(`${at}: neither visitor is shown the script that started the engine`, !shown.includes("rove-launch-"), shown.slice(0, 600))
        await sam.locator("[data-participant-input]").fill(SENT)
        await sam.locator("[data-participant-send]").click()
        const arrived = await until(async () => (await written(home)).includes(SENT), 20_000)
        const text = await written(home)
        await check(`${at}: Sam's message reaches the agent`, arrived)
        await check(`${at}: the agent is told it came from Sam, not the owner`, /ROVE PARTICIPANT[^\n]*Sam/.test(text), text.slice(-600))
        await sam.waitForTimeout(1200)

        await row.getByRole("button", { name: say("share.remove"), exact: true }).click()
        await owner.getByRole("button", { name: say("share.remove"), exact: true }).last().click()
        const out$ = await until(() => sam.getByText(say("participant.ended"), { exact: true }).isVisible(), 8_000)
        await check(`${at}: removing Sam shuts Sam out at once`, out$)
        await check(`${at}: Sam leaves the list`, await until(async () => (await row.count()) === 0, 5_000))

        const stop = { name: say("share.stop"), exact: true }
        await owner.locator('[data-share-row="watch"]').getByRole("button", stop).click()
        await owner.getByRole("button", stop).last().click()
        const ended = await until(() => guest.getByText(say("guest.ended"), { exact: true }).isVisible(), 8_000)
        await check(`${at}: stopping the Watch link shuts the watcher out`, ended)
        await owner.waitForTimeout(1200)
      })
    }
  },
  (home) => {
    const repo = join(home.root, "acme-api")
    const bin = join(home.root, "stand-in-bin")
    mkdirSync(bin, { recursive: true })
    const claude = join(bin, "claude")
    writeFileSync(claude, `#!/bin/sh\nROVE_STAND_IN_BOX=1 exec node ${JSON.stringify(STAND_IN)} "$@"\n`, { mode: 0o755 })
    const made = api(home, ["add", "--repo", repo, "--no-parent", "--title", TITLE, "--worktree-name", "share", "--command", claude, "--start"])
    task = (made as { taskId: string }).taskId
  },
)
