
import { readFileSync, writeFileSync } from "node:fs"
import type { Page } from "@playwright/test"
import { clickText, look, press } from "../hero-capture.ts"
import { HERO_CLI, HERO_CONFIG, HERO_REPO, HERO_ROOT, heroEnv } from "../hero-env.ts"
import { forbidLiteral } from "../film/take.ts"
import type { Film } from "../film/film.ts"
import { join } from "node:path"

const DRY_RUN = process.env.ROUTING_DRY_RUN === "1"

const PROMPT = "token refresh gets slower the longer the process runs — find out where the time goes"
const SIBLINGS = 4

const COMMAND = `rove api add --repo . --count ${SIBLINGS} --tier auto --prompt '${PROMPT}' | jq '{tierAuto, count}'`

const SIBLING_ROW = "token-refresh-gets"

function seedRouting(): void {
  const path = join(HERO_CONFIG, "rove", "state.json")
  const state: Record<string, unknown> = JSON.parse(readFileSync(path, "utf8"))
  Object.assign(state, {
    "autoRouting.classifier": "jev",
    "autoRouting.classifierThreshold": 0.5,
    "autoRouting.swift.engine": "claude",
    "autoRouting.swift.model": "haiku",
    "autoRouting.standard.engine": "claude",
    "autoRouting.standard.model": "haiku",
  })
  state.lastActiveVendor = undefined
  state.defaultVendor = "claude"
  const custom = new Set(Array.isArray(state.customEngineIds) ? state.customEngineIds : [])
  if (DRY_RUN) {
    custom.add("standin")
    Object.assign(state, {
      customEngineIds: [...custom],
      "engineName.standin": "Stand-in",
      "engineCommand.standin": "sh -c 'echo stand-in engine: no model, no quota; exec cat'",
      "autoRouting.deep.engine": "standin",
      "autoRouting.deep.model": "",
    })
  } else {
    custom.delete("standin")
    state.customEngineIds = [...custom]
    delete state["engineName.standin"]
    delete state["engineCommand.standin"]
    Object.assign(state, { "autoRouting.deep.engine": "claude", "autoRouting.deep.model": "sonnet" })
  }
  writeFileSync(path, `${JSON.stringify(state, null, 2)}\n`)
}

async function heroApiAsync(argv: readonly string[]): Promise<Record<string, unknown>> {
  const child = Bun.spawn(["bun", HERO_CLI, "api", ...argv], {
    cwd: HERO_REPO,
    env: heroEnv(),
    stdout: "pipe",
    stderr: "pipe",
  })
  const [out, err] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()])
  await child.exited
  try {
    return JSON.parse(out)
  } catch {
    throw new Error(`rove api ${argv[0]} did not return JSON: ${out.slice(0, 400)}${err.slice(0, 400)}`)
  }
}

function guardTheKey(): void {
  const key = heroEnv().TYPESAFE_API_KEY?.trim()
  if (!key) {
    throw new Error(
      "no TYPESAFE_API_KEY for the classifier — export it, or store it with Settings → Auto routing → API key " +
        "(it lands in ~/.rove/secrets.json, which hero-env.ts reads). The take needs a real verdict.",
    )
  }
  forbidLiteral(key)
}

type Listed = { tasks?: { id: string; worktreePath?: string }[] }

async function closeShellTabs(): Promise<void> {
  const listed: Listed = await heroApiAsync(["list"])
  for (const { id } of listed.tasks ?? []) {
    const got: { tabs?: { id: string; kind: string }[] } = await heroApiAsync(["get-task", "--task-id", id])
    for (const tab of got.tabs ?? []) {
      if (tab.kind === "engine") continue
      await heroApiAsync(["tab-close", "--task-id", id, "--tab", tab.id])
    }
  }
}

async function taskIds(): Promise<Set<string>> {
  const listed: Listed = await heroApiAsync(["list"])
  return new Set((listed.tasks ?? []).map((task) => task.id))
}

async function describeSiblings(before: Set<string>): Promise<string[]> {
  const created = [...(await taskIds())].filter((id) => !before.has(id))
  for (const id of created) {
    const got: { task?: { worktreePath?: string; tier?: string; model?: string; command?: string } } =
      await heroApiAsync(["get-task", "--task-id", id])
    const path = got.task?.worktreePath
    if (path && !path.startsWith(HERO_ROOT)) {
      throw new Error(`task ${id} put its worktree at ${path}, outside the fixture root ${HERO_ROOT}`)
    }
    console.log(
      `[film:auto-routing]   ${id} tier=${got.task?.tier ?? "-"} engine=${got.task?.command ?? "-"} model=${got.task?.model ?? "-"}`,
    )
  }
  return created
}

async function mustSee(page: Page, needles: readonly string[], timeout: number): Promise<void> {
  const deadline = Date.now() + timeout
  while (Date.now() < deadline) {
    const text = (await page.getByTestId("opentui-buffer").textContent()) ?? ""
    if (needles.some((needle) => text.includes(needle))) return
    await page.waitForTimeout(500)
  }
  throw new Error(`precondition failed: none of ${JSON.stringify(needles)} appeared — refusing to type into this pane`)
}

async function shellPrompts(): Promise<string[]> {
  const listed: Listed = await heroApiAsync(["list"])
  return (listed.tasks ?? [])
    .map((task) => task.worktreePath?.split("/").pop())
    .filter((name): name is string => Boolean(name))
    .map((name) => `${name} $ `)
}

async function openSibling(page: Page, nth: number): Promise<void> {
  try {
    await clickText(page, SIBLING_ROW, 0, { nth })
  } catch {
    console.error(`[film:auto-routing] sibling row ${nth} not on screen — beat skipped`)
  }
}

let PROMPTS: readonly string[] = []
let tasksBefore = new Set<string>()

export async function prepareAutoRouting(): Promise<void> {
  guardTheKey()
  seedRouting()
  await closeShellTabs()
  PROMPTS = await shellPrompts()
  tasksBefore = await taskIds()
}

async function removeSiblings(): Promise<void> {
  const created = await describeSiblings(tasksBefore)
  for (const id of created) {
    try {
      await heroApiAsync(["delete", "--task-id", id])
    } catch (error) {
      console.error(`[film:auto-routing] could not remove ${id}: ${String(error)}`)
    }
  }
  await closeShellTabs()
  console.log(`[film:auto-routing] removed ${created.length} sibling(s) and the shell tab — fixture restored`)
}

async function storyboard(page: Page, cue: Parameters<Film["take"]>[1]): Promise<void> {
  await press(page, "esc")
  await page.waitForTimeout(1_500)
  await cue("open")

  await press(page, "ctrl+a", ",")
  await look(page, "Settings", 10_000)
  await clickText(page, "Auto routing")
  await mustSee(page, ["Choose with"], 10_000)
  await page.waitForTimeout(12_000)
  await press(page, "esc")
  await page.waitForTimeout(1_200)

  await clickText(page, "▎main")
  await press(page, "enter")
  await page.waitForTimeout(1_500)
  await press(page, "ctrl+e")
  await mustSee(page, ["New conversation"], 10_000)
  await press(page, "left", "left")
  await press(page, "enter")
  await mustSee(page, PROMPTS, 15_000)
  await page.waitForTimeout(1_000)

  await page.keyboard.insertText(COMMAND)
  await mustSee(page, ["'{tierAuto, count}'"], 10_000)
  await page.waitForTimeout(3_000)
  await press(page, "enter")
  await look(page, "auto → ", 120_000)
  await page.waitForTimeout(12_000)

  await openSibling(page, 0)
  await look(page, DRY_RUN ? "stand-in engine" : "Sonnet", 30_000)
  await page.waitForTimeout(10_000)

  await openSibling(page, 1)
  await look(page, DRY_RUN ? "stand-in engine" : "Sonnet", 30_000)
  await page.waitForTimeout(8_000)
  await cue("end")
}

export const autoRouting: Film = {
  name: "auto-routing",
  async take(page, cue) {
    try {
      await storyboard(page, cue)
    } catch (error) {
      await removeSiblings()
      throw error
    }
  },
  afterTake: removeSiblings,
  cut: [{ from: "open", to: "end", rate: 3 }],
  out: { mp4: "docs/assets/auto-routing.mp4", gif: "docs/assets/auto-routing.gif" },
}
