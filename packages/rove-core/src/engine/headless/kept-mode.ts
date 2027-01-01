import { mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs"
import { dirname, isAbsolute, join, relative, sep } from "node:path"
import { routineDir } from "@sma1lboy/rove-daemon/daemon/automations/routine-dir.ts"
import { isDirectlyIn, isSessionFolder } from "@sma1lboy/rove-daemon/daemon/worktree/session-folder.ts"
import { botsDir } from "../../bots/store.ts"
import { HEADLESS_MODES, type HeadlessMode, type HeadlessSession, headlessBase } from "./live.ts"

export const headlessModePath = (taskId: string, tabId: string, homeDir?: string): string =>
  `${headlessBase(taskId, tabId, homeDir)}.mode`

const real = (path: string): string => {
  try {
    return realpathSync(path)
  } catch {
    return path
  }
}
export const isBotHome = (cwd: string, bots = botsDir()): boolean => real(dirname(cwd)) === real(bots)

export function isBotWork(path: string, bots = botsDir()): boolean {
  const [bot, work, ...rest] = relative(real(bots), real(path)).split(sep)
  return !!bot && bot !== ".." && !isAbsolute(bot) && work === "work" && rest.length > 0
}

export const isRoveFolder = (path: string): boolean =>
  isBotWork(path) || isSessionFolder(path) || isDirectlyIn(routineDir(""), path)

export function keepMode(path: string, mode: HeadlessMode, unconfirmed = false): void {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(`${path}.tmp`, unconfirmed ? `${mode}?` : mode)
  renameSync(`${path}.tmp`, path)
}

export function keptMode(path: string): HeadlessMode | "unreadable" | null {
  let kept: string
  try {
    kept = readFileSync(path, "utf8").trim()
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "ENOENT" ? null : "unreadable"
  }
  return HEADLESS_MODES.find((mode) => mode === kept) ?? "unreadable"
}

export function chosenMode(path: string, botHome: string): HeadlessMode | "unreadable" | null {
  const kept = keptMode(path)
  if (kept !== null) return kept
  let record: string
  try {
    record = readFileSync(join(botHome, "bot.json"), "utf8")
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "ENOENT" ? null : "unreadable"
  }
  try {
    return (JSON.parse(record) as { startMode?: unknown } | null)?.startMode === "default" ? "default" : null
  } catch {
    return "unreadable"
  }
}

export function modeToRestore(
  kept: HeadlessMode | "unreadable" | null,
  started: HeadlessMode | null,
  modes: readonly HeadlessMode[],
): HeadlessMode | "refuse" | null {
  if (started !== "bypassPermissions" || kept === null || kept === started) return null
  if (kept !== "unreadable" && modes.includes(kept)) return kept
  return modes.includes("default") ? "default" : "refuse"
}

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err))

export async function restoreKeptMode(
  path: string,
  botHome: string,
  session: Pick<HeadlessSession, "mode" | "setMode" | "close">,
  modes: readonly HeadlessMode[],
  name: string,
  say: (text: string) => void,
): Promise<HeadlessMode | null> {
  const chosen = chosenMode(path, botHome)
  const back = modeToRestore(chosen, session.mode ?? null, modes)
  if (!back) return null
  const giveUp = (why: string): never => {
    say(`\x1b[31mThis bot was set to ask before acting, and that could not be restored: ${why}\x1b[0m\n`)
    say("Not starting without permission prompts. Send a message to try again.\n")
    session.close()
    process.exit(1)
  }
  if (back === "refuse") return giveUp(`${name} has no mode that asks first`)
  if (back !== chosen) say("The permission mode chosen for this bot could not be used; asking before each step.\n")
  return session.setMode(back).then(
    () => back,
    (err) =>
      back === "default" || !modes.includes("default")
        ? giveUp(errorText(err))
        : session.setMode("default").then(
            () => "default" as const,
            (again) => giveUp(errorText(again)),
          ),
  )
}
