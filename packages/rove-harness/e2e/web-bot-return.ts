import type { BrowserContextOptions, Page } from "@playwright/test"
import { engine, isChromium, skipped } from "./browser.ts"
import { step } from "./steps.ts"
import { openWebSite } from "./web-site.ts"

const STEP_MS = 10_000
const GROUP = "Release planning"
const GROUP_DRAFT = "half-written to the group"
const BOT_DRAFT = "half-written to Yuzu"

const site = await openWebSite(process.env.ROVE_BOT_RETURN_URL)
const origin = site.origin

const failures: string[] = []
const shots = process.env.ROVE_BOT_RETURN_SHOTS

type Scene = (page: Page, check: (ok: boolean, what: string) => void) => Promise<void>
const phone = (run: Scene, name: string) => scene(run, name, { viewport: { width: 390, height: 844 }, hasTouch: true })
const desktop = (run: Scene, name: string) => scene(run, name, { viewport: { width: 1440, height: 900 } })

async function scene(run: Scene, name: string, view: BrowserContextOptions) {
  const context = await browser.newContext(view)
  const page = await context.newPage()
  page.setDefaultTimeout(STEP_MS)
  await page.goto(`${origin}/demo.html?bots`)
  await page.getByText("payments-api").first().waitFor()
  try {
    await run(page, (ok, what) => {
      step()
      if (!ok) failures.push(`${name}: ${what}`)
    })
  } catch (err) {
    failures.push(`${name}: ${err instanceof Error ? err.message.split("\n")[0] : String(err)}`)
  }
  await context.close()
}

const list = (page: Page) => page.locator("[data-rail-body]")
const groupChat = (page: Page) => page.locator("[data-group-chat]")
const groupField = (page: Page) => page.locator("[data-group-chat] [data-bot] textarea")
const botField = (page: Page) => page.locator('[data-tp-part="transcript"] textarea')
const recent = (page: Page) => page.locator("[data-recent]")
const row = (page: Page, name: string) => page.getByRole("button", { name }).filter({ visible: true }).first()
const back = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true }).filter({ visible: true }).first()
const title = (page: Page, name: string) => page.getByText(name, { exact: true }).filter({ visible: true }).first()
const shown = (target: ReturnType<typeof list>) =>
  target
    .first()
    .waitFor({ state: "visible" })
    .then(
      () => true,
      () => false,
    )
const hidden = (target: ReturnType<typeof list>) =>
  target
    .first()
    .waitFor({ state: "hidden" })
    .then(
      () => true,
      () => false,
    )
async function reload(page: Page, shot?: string) {
  await page.reload()
  await page.locator("[data-rail-body], [data-group-chat]").first().waitFor({ state: "attached" })
  if (shots && shot) {
    await page.waitForTimeout(400)
    await page.screenshot({ path: `${shots}/${shot}.png` })
  }
}

const browser = await engine.launch()
try {
  await phone(async (page, check) => {
    await row(page, GROUP).click()
    await groupField(page).fill(GROUP_DRAFT)
    await reload(page, "group-reloaded")
    check(await shown(groupChat(page)), "reloading while in the group left the group")
    check(
      (await groupField(page)
        .inputValue()
        .catch(() => "")) === GROUP_DRAFT,
      "reloading while in the group lost the draft",
    )

    await back(page, "Back to the list").click()
    check(await shown(list(page)), "Back did not return to the list")
    check(
      ((await recent(page).textContent()) ?? "").includes(GROUP),
      "after leaving the group, Recent names something else",
    )
    await reload(page, "list-reloaded")
    check(await shown(list(page)), "reloading on the list opened a chat nobody asked for")
    check(
      ((await recent(page).textContent()) ?? "").includes(GROUP),
      "after a reload on the list, Recent names something else",
    )
    await recent(page).click()
    check(await shown(groupChat(page)), "Recent did not open the group it names")
    check(
      (await groupField(page)
        .inputValue()
        .catch(() => "")) === GROUP_DRAFT,
      "Recent opened the group without its draft",
    )
  }, "group")

  await phone(async (page, check) => {
    await row(page, "Yuzu").click()
    await botField(page).fill(BOT_DRAFT)
    await reload(page, "bot-reloaded")
    check(await hidden(list(page)), "reloading while in a bot's chat went back to the list")
    check(await shown(title(page, "Yuzu")), "reloading while in a bot's chat opened another chat")
    check(
      (await botField(page)
        .inputValue()
        .catch(() => "")) === BOT_DRAFT,
      "reloading while in a bot's chat lost the draft",
    )

    await back(page, "Sessions").click()
    await row(page, GROUP).click()
    await shown(groupChat(page))
    await back(page, "Back to the list").click()
    check(
      ((await recent(page).textContent()) ?? "").includes(GROUP),
      "after a bot then a group, Recent still names the bot",
    )
    await row(page, "Yuzu").click()
    await back(page, "Sessions").click()
    check(
      ((await recent(page).textContent()) ?? "").includes("Yuzu"),
      "after a group then a bot, Recent still names the group",
    )
    await recent(page).click()
    check(await shown(title(page, "Yuzu")), "Recent did not open the bot it names")
    check(
      (await botField(page)
        .inputValue()
        .catch(() => "")) === BOT_DRAFT,
      "Recent opened the bot without its draft",
    )
  }, "single bot")

  await phone(async (page, check) => {
    await row(page, GROUP).click()
    await groupField(page).fill(GROUP_DRAFT)
    await page.evaluate(() => {
      Reflect.get(window, "__roveDemo").answer("bots.groupDelete", { id: "brief" })
      window.dispatchEvent(new Event("focus"))
    })
    const kept = page.locator("[data-gone-draft]")
    check(await shown(kept), "a group dissolved elsewhere hid the unsent draft with no way to copy it")
    check(((await kept.textContent()) ?? "").includes(GROUP_DRAFT), "the unsent draft shown is not what was typed")
    check(
      !(await page.locator("[data-group-chat] [data-msg]").count()),
      "a dissolved group still shows its old messages",
    )
    await back(page, "Back to the list").click()
    check(await shown(list(page)), "Back from a dissolved group did not return to the list")
    check(
      !(
        (await recent(page)
          .textContent()
          .catch(() => "")) ?? ""
      ).includes(GROUP),
      "Recent still names a dissolved group",
    )
  }, "dissolved group")

  await phone(async (page, check) => {
    await row(page, GROUP).click()
    await groupField(page).fill(GROUP_DRAFT)
    const messages = page.locator("[data-group-chat] [data-msg]")
    const had = await messages.count()
    await page.evaluate(() => {
      Reflect.get(window, "__roveDemo").load.set("fail")
      window.dispatchEvent(new Event("focus"))
    })
    check(
      await shown(page.locator("[data-group-chat]").getByRole("button", { name: "Retry" })),
      "a read that failed offered no retry",
    )
    check(
      (await messages.count()) === had && had > 0,
      "a read that failed took the messages away as if the group were dissolved",
    )
    check(!(await page.locator("[data-gone-draft]").count()), "a read that failed was treated as a dissolved group")
    await page.evaluate(() => Reflect.get(window, "__roveDemo").load.set("live"))
    await page.locator("[data-group-chat]").getByRole("button", { name: "Retry" }).click()
    check(
      (await groupField(page)
        .inputValue()
        .catch(() => "")) === GROUP_DRAFT,
      "the draft was lost after a failed read recovered",
    )
  }, "failed read")

  await phone(async (page, check) => {
    await page.evaluate(() => {
      const gone = JSON.stringify({ taskId: "B-GONE", tabId: "tab-1" })
      for (const box of [sessionStorage, localStorage]) box.setItem("rove.web.selection", gone)
      sessionStorage.setItem("rove.web.phoneChat", "bot:B-GONE")
    })
    await reload(page)
    check(await shown(list(page)), "a bot that is gone did not fall back to the list")
    check(!(await recent(page).count()), "Recent names a bot that is gone")
  }, "bot gone")

  await phone(async (page, check) => {
    await row(page, "Add retry backoff").click()
    await hidden(list(page))
    await reload(page)
    check(await hidden(list(page)), "reloading in an ordinary session went back to the list")
    check(await shown(title(page, "Add retry backoff")), "reloading in an ordinary session opened another one")
    await page.locator("[data-nav=back]").filter({ visible: true }).first().click()
    await shown(list(page))
    check(((await recent(page).textContent()) ?? "").includes("Add retry backoff"), "Recent lost the ordinary session")
  }, "ordinary session")

  await desktop(async (page, check) => {
    const session = (at: Page, id: string) => at.locator(`[data-rail-body] [data-row="${id}"]`)
    const isOn = (at: Page, id: string) => shown(session(at, id).and(at.locator(".bg-selected")))
    await session(page, "T-WORK").click()
    const other = await page.context().newPage()
    other.setDefaultTimeout(STEP_MS)
    await other.goto(`${origin}/demo.html?bots`)
    check(await isOn(other, "T-WORK"), "a new browser tab did not open on the last session used")
    await session(other, "T-IDLE").click()
    await reload(page)
    check(await isOn(page, "T-WORK"), "a reload moved this browser tab to the session opened in another one")
    await reload(other)
    check(await isOn(other, "T-IDLE"), "a reload moved the other browser tab off its session")
  }, "two browser tabs")

  await phone(async (page, check) => {
    const head = page.locator("[data-bot-head]").filter({ visible: true })
    const setAlfred = (status: { kind: string; state: string } | null, gates: boolean) =>
      page.evaluate(
        ([status, gates]) => {
          const demo = Reflect.get(globalThis, "__roveDemo")
          const now = demo.answer("tasks.subscribe")
          const quiet = { kind: "idle", state: "turn_complete", since: Date.now() }
          const tasks = now.tasks.map((task: { id: string }) =>
            task.id === "B-ALFRED" && status
              ? { ...task, rowStatus: { ...status, since: Date.now() } }
              : task.id === "B-W3" && !gates
                ? { ...task, rowStatus: quiet }
                : task,
          )
          demo.put("tasks.subscribe", { ...now, tasks, gates: gates ? now.gates : [] })
          demo.push("tasks", demo.answer("tasks.subscribe"))
        },
        [status, gates] as const,
      )
    const becomes = (mood: string, pose = mood) =>
      page
        .waitForFunction(
          ({ mood, pose }) => {
            const face = document.querySelector("[data-bot-head]")
            const drawn = face?.querySelector("[data-bot-pose]")?.getAttribute("data-bot-pose")
            return face?.getAttribute("data-mood") === mood && drawn === pose
          },
          { mood, pose },
        )
        .then(
          () => true,
          () => false,
        )
    await row(page, "Alfred").click()
    check(await shown(head), "a bot's chat on a phone has no face in its top bar")
    await hidden(list(page))
    await page.evaluate(() =>
      Promise.all(
        document
          .getAnimations()
          .filter((a) => a.effect?.getComputedTiming().iterations !== Number.POSITIVE_INFINITY)
          .map((a) => a.finished.catch(() => {})),
      ),
    )
    check(((await head.textContent()) ?? "").includes("Alfred"), "the top bar's face is not named after the bot on screen")
    check(await becomes("waiting"), "the top bar's face is not waiting while the bot has an open question")
    const box = await head.boundingBox()
    const face = await head.locator("img, [aria-hidden]").first().boundingBox()
    check(!!face && face.width >= 44, "the top bar's face is smaller than a button")
    const shape = await head.evaluate((el) => {
      const [disc, name] = [...el.children].map((c) => c.getBoundingClientRect())
      const look = getComputedStyle(el)
      return {
        disc: disc ? [disc.width, disc.height] : [0, 0],
        round: !!el.children[0] && Number.parseFloat(getComputedStyle(el.children[0]).borderTopLeftRadius) >= (disc?.width ?? 0) / 2,
        overlap: disc && name ? disc.bottom - name.top : -1,
        bare: look.backgroundColor === "rgba(0, 0, 0, 0)" && look.boxShadow === "none" && look.borderTopWidth === "0px",
      }
    })
    check(
      shape.round && shape.disc[0] === shape.disc[1] && shape.disc[0] >= 56,
      `the top bar's face is not a round disc of at least 56px (${shape.disc.join("x")})`,
    )
    check(shape.overlap > 0 && shape.overlap <= 6, `the bot's name is not its own pill just under the face (${shape.overlap}px)`)
    check(shape.bare, "the face and name still sit on one shared card")
    const discOnTop = await head.evaluate((el) => {
      const [disc, name] = [...el.children]
      const d = disc?.getBoundingClientRect()
      if (!disc || !name || !d) return false
      const hit = document.elementFromPoint(d.left + d.width / 2, d.bottom - 2)
      return !!hit && disc.contains(hit) && !name.contains(hit)
    })
    check(discOnTop, "the name pill is drawn over the face where they overlap instead of tucked under it")
    check(!!box && Math.abs(box.x + box.width / 2 - 195) <= 2, `the top bar's face is not centred (${JSON.stringify(box)})`)
    const thread = page.locator('[data-tp-part="transcript-thread"]').filter({ visible: true }).first()
    const threadBox = await thread.boundingBox()
    check(!!threadBox && threadBox.y <= 0.5, "the chat stops below the top bar instead of running to the top of the phone")
    const gap = await page.evaluate(() => {
      const back = document.querySelector("[data-phone-top] [data-nav=back]")?.getBoundingClientRect()
      const face = document.querySelector("[data-bot-head]")?.getBoundingClientRect()
      if (!back || !face) return null
      const hit = document.elementFromPoint((back.right + face.left) / 2, face.top + face.height / 2)
      return !!hit?.closest('[data-tp-part="transcript-thread"]')
    })
    check(gap === true, "the space between the top bar's buttons does not reach the chat under it")
    await thread.evaluate((el) => {
      el.scrollTop = 0
    })
    const first = await thread.evaluate((el) => el.querySelector("[data-tp-part=transcript-thread] > div > *:not(:empty)")?.getBoundingClientRect().top ?? null)
    check(
      first !== null && !!box && first >= box.y + box.height,
      "at the top of the chat the first message is still under the bot's face",
    )
    const fade = await page.evaluate(() => {
      const top = document.querySelector("[data-phone-top]")
      const look = top && getComputedStyle(top, "::before")
      return look && look.content !== "none" ? { height: Number.parseFloat(look.height), paint: look.backgroundImage } : null
    })
    check(!!fade?.paint.startsWith("linear-gradient"), "what scrolls under the bot's face and name does not fade out")
    check(
      !!fade && !!box && fade.height - 24 >= box.y + box.height && first !== null && first >= fade.height - 0.5,
      `the fade ends above the bot's name, or the first message starts inside it (${JSON.stringify({ fade, first, box })})`,
    )
    if (isChromium(page)) {
      const cdp = await page.context().newCDPSession(page)
      await cdp.send("Emulation.setSafeAreaInsetsOverride" as never, { insets: { top: 47, bottom: 34 } } as never)
      const notched = page.waitForFunction(
        () => (document.querySelector("[data-bot-head]")?.getBoundingClientRect().top ?? 0) >= 47,
      )
      check(await notched.then(() => true, () => false), "under a notch the bot's face sits behind the status bar")
      check(
        (await thread.boundingBox().then((b) => b?.y ?? 99)) <= 0.5,
        "under a notch the chat no longer runs behind the status bar",
      )
      await cdp.send("Emulation.setSafeAreaInsetsOverride" as never, { insets: {} } as never)
    } else skipped("the bot's face and chat under a notch", "only Chromium can pretend to have one")
    check(!(await page.locator('[data-nav="bot"]').count()), "the old Bot button is still next to the face")
    await setAlfred({ kind: "running", state: "running" }, false)
    check(await becomes("working"), "the top bar's face did not start working when the bot did")
    await setAlfred({ kind: "idle", state: "turn_complete" }, false)
    check(await becomes("idle"), "the top bar's face did not settle when the bot went quiet")
    await setAlfred({ kind: "needs-input", state: "permission_needed" }, false)
    check(await becomes("waiting"), "the top bar's face did not wait when the bot asked for permission")
    const text = (await page.locator("[data-bot-head]").first().getAttribute("aria-label")) ?? ""
    check(!/\b(agent|idle|done)\b/i.test(text), `the top bar's face is labelled "${text}"`)
    await head.locator(":scope > span").nth(1).click()
    check(await shown(page.locator("[data-bot-panel]")), "tapping the name did not open the bot's panel")
    await page.keyboard.press("Escape")
    check(await hidden(page.locator("[data-bot-panel]")), "the bot's panel did not close")
    await head.locator(":scope > span").first().click()
    check(await shown(page.locator("[data-bot-panel]")), "tapping the face did not open the bot's panel")
    await page.keyboard.press("Escape")
    check(await hidden(page.locator("[data-bot-panel]")), "the bot's panel did not close")
    await back(page, "Sessions").click()
    await row(page, "Yuzu").click()
    check(((await head.textContent()) ?? "").includes("Yuzu"), "switching bots kept the last bot's face in the top bar")
    check(await becomes("idle", "asleep"), "the face of a bot that has been quiet for hours is not asleep")
    await back(page, "Sessions").click()
    await row(page, "Add retry backoff").click()
    await hidden(list(page))
    check(!(await page.locator("[data-bot-head]").count()), "an ordinary session got a bot face in its top bar")
  }, "bot head")

  const wide = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  wide.setDefaultTimeout(STEP_MS)
  await wide.goto(`${origin}/demo.html?bots`)
  await wide.getByText("payments-api").first().waitFor()
  await row(wide, GROUP).click()
  await groupField(wide).fill(GROUP_DRAFT)
  await wide.reload()
  if (
    !(await shown(groupChat(wide))) ||
    (await groupField(wide)
      .inputValue()
      .catch(() => "")) !== GROUP_DRAFT
  )
    failures.push("desktop: reloading in a group lost the group or its draft")
  if (await recent(wide).count()) failures.push("desktop: a Recent row showed up in the sidebar")
  await row(wide, "Alfred").click()
  if (await wide.locator("[data-bot-head]").count()) failures.push("desktop: a bot's chat got the phone's top-bar face")
  if (shots) await wide.screenshot({ path: `${shots}/desktop-group-reloaded.png` })
  await wide.close()
} finally {
  await browser.close()
  site.close()
}
if (failures.length) {
  console.error(failures.join("\n"))
  process.exit(1)
}
console.log(
  "bot return on a phone: a reload inside a group or a bot's chat stays there with the draft; after leaving by hand a reload stays on the list and Recent names and opens the last chat, group or bot; a dissolved group shows the unsent draft, none of its old messages, and leaves Recent; a read that fails keeps the messages and offers a retry; a bot that is gone falls back to the list; a reload in an ordinary session stays in it; a bot's chat shows that bot's face in a round disc centred in the top bar with its name in a pill under it, acting out its state and opening its panel; the desktop keeps the group and has no Recent row; two browser tabs each keep their own session through a reload, and a new one opens on the last session used",
)
