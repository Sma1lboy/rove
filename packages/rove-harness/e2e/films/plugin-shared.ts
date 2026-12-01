
import { writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { Page } from "@playwright/test"
import { clickText, look, press } from "../hero-capture.ts"
import { HERO_HOME } from "../hero-env.ts"
import { heroApi } from "../hero-fixture.ts"
import type { Film } from "../film/film.ts"

export const STORY_TITLE = "Retry rate limits with backoff"
export const BOARD_TASK_TITLE = "Cache discovery documents"

export const GIF_WIDTH = 640

export async function resetTakeState(): Promise<void> {
  const { sessions = [] }: { sessions?: { key: string; pid?: number; alive?: boolean }[] } = heroApi(["pty-list"])
  for (const session of sessions) {
    if (!session.key.includes("::leaf-") || !session.alive || !session.pid) continue
    try {
      process.kill(session.pid, "SIGTERM")
      console.log(`[film:plugins] closed stale pane ${session.key}`)
    } catch {
    }
  }
  for (const plugin of ["examples.hello-events", "examples.turn-notify", "examples.settings-demo", "examples.task-board"]) {
    const dir = join(HERO_HOME, ".rove", "plugins", plugin)
    await writeFile(join(dir, "log.jsonl"), "").catch(() => {})
    await writeFile(join(dir, "state", "events.jsonl"), "").catch(() => {})
  }
  await writeFile(
    join(HERO_HOME, ".rove", "plugins", "examples.settings-demo", "config", ".env"),
    "EX_DEMO_NAME=Orbit\nEX_DEMO_THEME=dark\nEX_DEMO_NOTIFY=1\n",
  ).catch(() => {})

  const { tasks = [] }: { tasks?: { id: string; title: string }[] } = heroApi(["list"])
  for (const task of tasks) {
    if (task.title !== BOARD_TASK_TITLE) continue
    try {
      heroApi(["delete", "--task-id", task.id, "--force"])
      console.log(`[film:plugins] dropped leftover task ${task.id}`)
    } catch {
    }
  }
}

export async function openPluginsSection(page: Page): Promise<void> {
  await clickText(page, "Plugins")
  await page.waitForTimeout(800)
  await press(page, "l")
}

export async function openWorkspace(page: Page): Promise<void> {
  await clickText(page, "▎main")
  await look(page, "Claude Code", 30_000)
  await page.waitForTimeout(4_000)
}

export async function pickBackwards(page: Page, steps: number): Promise<void> {
  for (let step = 0; step < steps; step += 1) {
    await press(page, "left")
    await page.waitForTimeout(500)
  }
}

export function pluginFilm(spec: {
  readonly name: string
  readonly rate: number
  readonly storyboard: Film["take"]
}): Film {
  return {
    name: spec.name,
    async take(page, cue, session) {
      await resetTakeState()
      await cue("open")
      await spec.storyboard(page, cue, session)
      await cue("end")
    },
    afterTake: resetTakeState,
    cut: [{ from: "open", to: "end", rate: spec.rate }],
    out: { gif: `docs/assets/plugins/${spec.name}.gif`, gifWidth: GIF_WIDTH },
  }
}
