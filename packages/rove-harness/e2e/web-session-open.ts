import type { Locator, Page } from "@playwright/test"
import { expect } from "./steps.ts"

export async function sessionTitle(page: Page, origin: string) {
  await page.goto(`${origin}/demo.html?bots`)
  await page.getByText("Retry failed charges").first().tap()
  const items = page.locator("[role=menuitem]")
  await page.getByRole("button", { name: "Retry failed charges", exact: true }).tap()
  await expect(items).toHaveText(["Pin", "Archive", "More"])
  await page.getByRole("button", { name: "Cancel" }).tap()
  await expect(items).toHaveCount(0)
  await page.locator("[data-nav=view]").tap()
  await page.getByRole("button", { name: "Chat", exact: true }).tap()
  await page.getByRole("button", { name: "Retry failed charges", exact: true }).tap()
  await expect(items).toHaveText(["Pin", "Archive", "More"])
  return "phone: a session's title opens its menu, Archive included, over the terminal and over Chat"
}

export async function kanbanCard(page: Page, origin: string) {
  await page.goto(`${origin}/demo.html?bots`)
  await page.getByText("Retry failed charges").first().waitFor()
  await page.evaluate(() => {
    const created = new Date().toISOString()
    const issues = ["First card", "Second card"].map((title, i) => ({
      id: i + 1,
      title,
      body: "",
      status: "open",
      created,
    }))
    Reflect.get(window, "__roveDemo").put("issue.list", { repoRoot: "/demo", nextId: 3, issues })
  })
  await page.getByRole("button", { name: /^More/ }).tap()
  await page.getByRole("button", { name: "Kanban", exact: true }).tap()
  await page.locator("[data-issue]").filter({ hasText: "Second card" }).first().tap()
  await expect(page.getByRole("dialog", { name: "#2", exact: true }).getByRole("textbox").first()).toBeInViewport()
  return "phone: one tap opens a Kanban card, at its title"
}

export async function formsNameTheGap(page: Page, origin: string) {
  const phone = (page.viewportSize()?.width ?? 0) < 560
  const hit = (name: string | RegExp) => {
    const button = page.getByRole("button", { name, exact: true }).last()
    return phone ? button.tap() : button.click()
  }
  const told = async (text: string) => {
    const note = page.getByRole("dialog").getByRole("alert").filter({ hasText: text })
    await expect(note).toBeInViewport({ ratio: 1 })
    const [box, buttons] = await Promise.all([note.boundingBox(), page.locator("dialog[open] .actions").boundingBox()])
    expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(buttons?.y ?? 0)
  }
  await page.goto(`${origin}/demo.html?bots`)
  await page.getByText("Retry failed charges").first().waitFor()
  for (const [where, open, send, text] of [
    ["Routines", "New routine", "Create", "Give it a name."],
    ["Kanban", "New issue", "Save", "Give it a title."],
  ] as const) {
    if (phone) await hit(/^More/)
    await hit(new RegExp(`^${where}`))
    await hit(open)
    await hit(send)
    await told(text)
    await page.keyboard.press("Escape")
    await expect(page.getByRole("dialog")).toHaveCount(0)
  }
  return `${phone ? "phone" : "desktop"}: New routine and New issue say which field is empty, in view above their buttons`
}

export async function kanbanCardClick(page: Page, origin: string) {
  await page.goto(`${origin}/demo.html?bots`)
  await page.getByText("Retry failed charges").first().waitFor()
  await page.getByRole("button", { name: "Kanban", exact: true }).click()
  const card = page.locator("[data-issue]").first()
  const id = await card.getAttribute("data-issue")
  await card.click()
  await expect(page.getByRole("dialog", { name: `#${id}`, exact: true })).toBeVisible()
  return "desktop: one click opens a Kanban card"
}

export async function routineResultBlocks(page: Page, origin: string) {
  await page.goto(`${origin}/demo.html?bots`)
  await page.getByText("Retry failed charges").first().waitFor()
  await page.evaluate(() => {
    const demo = Reflect.get(window, "__roveDemo")
    const runs = demo.answer("routine.runs", { id: "r-ok" }).runs
    runs[0].response.text = "## Audit\n\n41 packages checked.\n\nNothing is urgent.\n\n- express 4 to 5,\n  a major bump\n- zod 3.23 to 3.25"
    demo.put("routine.runs", { runs })
  })
  await page.getByRole("button", { name: /^Routines/ }).click()
  await page.getByText("nightly dependency audit").first().click()
  const box = async (text: string) => {
    const at = await page.getByText(text).last().boundingBox()
    if (!at) throw new Error(`${text} is not drawn`)
    return at
  }
  const first = await box("41 packages checked.")
  const second = await box("Nothing is urgent.")
  expect(second.y - (first.y + first.height)).toBeGreaterThanOrEqual(6)
  const wrapped = await box("express 4 to 5, a major bump")
  const short = await box("zod 3.23 to 3.25")
  expect(wrapped.height).toBe(short.height)
  return "desktop: a routine's reported result keeps the gap between its paragraphs, and a list item typed on two lines reads as one"
}

export async function routineNoReport(page: Page, origin: string) {
  const phone = (page.viewportSize()?.width ?? 0) < 560
  const said = "It never reported back, and its session is no longer working."
  await page.goto(`${origin}/demo.html?bots`)
  await page.getByText("Retry failed charges").first().waitFor()
  if (phone) await page.getByRole("button", { name: /^More/ }).tap()
  await page.getByRole("button", { name: /^Routines/ }).click()
  await expect(page.getByText("2 of 8 need you")).toBeVisible()
  const row = page.getByText("weekly changelog digest").first()
  if (phone) await row.tap()
  else await row.click()
  const note = page.locator("[data-routine-failure]")
  await expect(note).toContainText(said)
  await expect(note).toBeInViewport({ ratio: 1 })
  await page.getByRole("button", { name: "Open session" }).click()
  await page.waitForFunction(() => JSON.parse(localStorage.getItem("rove.web.selection") ?? "{}").taskId === "T-WORK")
  return `${phone ? "phone" : "desktop"}: a routine whose run never reported back is listed under Needs you, says so in plain words, and opens that session`
}

export async function routinePausedByHand(page: Page, origin: string) {
  const phone = (page.viewportSize()?.width ?? 0) < 560
  const open = async (failuresInARow: number, needing: string, group: string) => {
    await page.goto(`${origin}/demo.html?bots`)
    await page.getByText("Retry failed charges").first().waitFor()
    await page.evaluate((count) => {
      const demo = Reflect.get(window, "__roveDemo")
      const list = demo.answer("routine.list")
      const reason = "engine binary not found on PATH"
      const at = new Date(Date.now() - 48 * 24 * 3600_000).toISOString()
      const paused = list.automations.find((row: { id: string }) => row.id === "r-off")
      paused.failureStreak = { count, repeats: count, reason, runNumber: 9, retryAt: at }
      list.lastRunStatus["r-off"] = "skipped_unavailable"
      list.lastFailure["r-off"] = { at, reason }
      demo.put("routine.list", list)
    }, failuresInARow)
    if (phone) await page.getByRole("button", { name: /^More/ }).tap()
    await page.getByRole("button", { name: /^Routines/ }).click()
    await expect(page.getByText(`${needing} of 8 need you`)).toBeVisible()
    if (phone) await expect(page.getByRole("button", { name: `More, ${needing}`, exact: true })).toBeVisible()
    else {
      const section = page.locator("section", { has: page.getByRole("heading", { name: new RegExp(`^${group}`) }) })
      await expect(section.getByText("stale branch sweep")).toBeVisible()
    }
  }
  await open(3, "2", "Paused")
  await open(4, "3", "Needs you")
  return `${phone ? "phone" : "desktop"}: a routine the person paused stays under Paused and out of the count after a failure, and one Rove paused after 4 failures in a row is under Needs you`
}

export async function routineCreatedIsSelected(page: Page, origin: string) {
  const phone = (page.viewportSize()?.width ?? 0) < 560
  const hit = (target: Locator) => (phone ? target.tap() : target.click())
  await page.goto(`${origin}/demo.html?bots`)
  await page.getByText("Retry failed charges").first().waitFor()
  await page.evaluate(() => {
    const demo = Reflect.get(window, "__roveDemo")
    const tasks = demo.answer("tasks.subscribe")
    const like = tasks.tasks.find((task: { id: string }) => task.id === "T-IDLE")
    const loose = { kind: "dir", noProject: true, repo: "/home/demo/.rove/sessions/draft" }
    tasks.tasks.push({ ...like, id: "T-LOOSE", label: "Draft the release notes", ...loose })
    demo.put("tasks.subscribe", tasks)
    demo.push("tasks", tasks)
  })
  await hit(page.getByText("Draft the release notes").first())
  if (phone) await page.locator("[data-nav=back]").tap()
  if (phone) await page.getByRole("button", { name: /^More/ }).tap()
  await hit(page.getByRole("button", { name: /^Routines/ }))
  await page.getByText("stale branch sweep").first().waitFor()
  await hit(page.getByRole("button", { name: "New routine" }).last())
  const form = page.getByRole("dialog", { name: "New routine" })
  await expect(form.getByRole("radio", { name: "Ungrouped" })).toBeChecked()
  await form.getByPlaceholder("weekday dependency audit").fill("License audit")
  await form.locator("textarea").fill("List every dependency whose license changed this week.")
  await hit(form.getByRole("button", { name: "Create", exact: true }))
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await expect(page.getByText("License audit").first()).toBeVisible()
  if (!phone) {
    await expect(page.getByRole("heading", { name: "License audit", level: 2 })).toBeVisible()
    await expect(page.locator("dialog")).toHaveCount(0)
    await expect(page.getByText("List every dependency whose license changed this week.")).toBeVisible()
  }
  return `${phone ? "phone" : "desktop"}: New routine starts on No folder when the session in view has none, and the routine it makes is listed${phone ? "" : " and selected, so Run now runs it"}`
}

export async function routineRunSaysWhy(page: Page, origin: string) {
  const phone = (page.viewportSize()?.width ?? 0) < 560
  const hit = (target: Locator) => (phone ? target.tap() : target.click())
  const why = "The engine hit an error before it reported back. Not logged in · Please run /login"
  await page.goto(`${origin}/demo.html?bots`)
  await page.getByText("Retry failed charges").first().waitFor()
  await page.evaluate(() => {
    const demo = Reflect.get(window, "__roveDemo")
    const at = new Date(Date.now() - 6 * 60_000).toISOString()
    const reason = "turn-failed: Not logged in · Please run /login"
    const list = demo.answer("routine.list")
    list.lastRunStatus["r-miss"] = "dispatched"
    list.lastFailure["r-miss"] = { at, reason, cause: "turn-failed", taskId: "T-WORK", tabId: "tab-1" }
    demo.put("routine.list", list)
    const run = {
      id: "run-unreported",
      automationId: "r-miss",
      runNumber: 7,
      scheduledFor: at,
      at,
      status: "dispatched",
      trigger: "manual",
      taskId: "T-WORK",
      tabId: "tab-1",
      engine: "claude",
      deliveryId: "d-7",
      deliveryStatus: "missing",
      deliveryMissing: { cause: "turn-failed", reason },
    }
    demo.put("routine.runs", { runs: [run] })
  })
  if (phone) await page.getByRole("button", { name: /^More/ }).tap()
  await hit(page.getByRole("button", { name: /^Routines/ }))
  await hit(page.getByText("weekly changelog digest").first())
  await expect(page.locator("[data-routine-failure]")).toContainText(why)
  const row = page.locator("[data-run-link]").first()
  await expect(row).toContainText(phone ? "#7 failed" : "failed, tab-1")
  await expect(page.getByText("Sent to a session")).toHaveCount(0)
  if (phone) await expect(row).toContainText(why)
  else {
    await expect(page.locator("[data-run-why]")).toHaveText(why)
    await page.getByRole("radio", { name: "Failed", exact: true }).click()
    await expect(page.locator("[data-run-why]")).toHaveText(why)
    await page.getByRole("radio", { name: "Started", exact: true }).click()
    await expect(page.locator("[data-run-link]")).toHaveCount(0)
  }
  return `${phone ? "phone" : "desktop"}: a run that never reported back reads failed with the reason the list gives${phone ? "" : ", and is found under Failed, not Started"}`
}

export async function archivedPick(page: Page, origin: string) {
  await page.goto(`${origin}/demo.html?bots`)
  await page.getByText("Retry failed charges").first().waitFor()
  await page.keyboard.press("ControlOrMeta+k")
  await page.getByRole("dialog").locator("input").fill("Spike a ledger")
  await page.getByRole("dialog").getByRole("button", { name: /Spike a ledger rewrite/ }).click()
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await expect(page.getByRole("button", { name: "Unarchive", exact: true })).toBeVisible()
  return "palette: picking an archived session opens it still archived, with Unarchive on it"
}
