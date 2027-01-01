import { deriveTitleFromPrompt } from "@sma1lboy/rove-core/orchestrator/title.ts"
import { useState } from "react"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { closeDialogWithoutRestore, settingsAt, toast } from "../ui.ts"
import { type StartInput, spawnArgs } from "./new-session.ts"

export const SHELL = ":shell"

interface EngineChoice {
  readonly engines: ReadonlyArray<{ readonly id: string; readonly name: string }>
  readonly engine: string
  readonly setEngine: (id: string) => void
}

export function useShellPick<C extends EngineChoice>(choice: C, offered: boolean): { on: boolean; choice: C } {
  const [picked, setPicked] = useState(false)
  const on = offered && picked
  if (!offered) return { on, choice }
  return {
    on,
    choice: {
      ...choice,
      engines: [...choice.engines, { id: SHELL, name: t("newSession.shell") }],
      engine: on ? SHELL : choice.engine,
      setEngine: (id: string) => {
        setPicked(id === SHELL)
        if (id !== SHELL) choice.setEngine(id)
      },
    },
  }
}

type Request = <T>(op: string, args?: Record<string, unknown>) => Promise<T>

export type ShellPlace = null | string | { readonly repos: StartInput["repos"]; readonly branch: string }

export async function startShell(
  request: Request,
  place: ShellPlace,
  command: string,
  named?: string,
): Promise<string | undefined> {
  const line = command.trim()
  if (/[\r\n]/.test(line)) throw new Error(t("newSession.shellOneLine"))
  const run = line ? { type: line } : {}
  const title = named ? named : line ? deriveTitleFromPrompt(line) : t("newSession.shell")
  if (place !== null && typeof place === "object") {
    const args = spawnArgs({ repos: place.repos, branch: place.branch, engine: "", prompt: "" })
    /* act-ok: 3 starting shell shows busy */
    const res = await request<{ taskIds: string[] }>("task.spawn", { ...args, title, shell: true, ...run })
    return res.taskIds[0]
  }
  const { taskId } =
    place === null
      ? await request<{ taskId: string }>("task.openScratch", { shell: true, ...(line ? { title } : {}) }) // act-ok: 3 starting shell shows busy
      : await request<{ taskId: string }>("task.openCheckout", { repo: place, title }) // act-ok: 3 starting shell shows busy
  /* act-ok: 3 starting shell shows busy */
  await request("tab.new", { taskId, kind: "shell", own: true, ...run })
  return taskId
}

export async function fixShell(
  request: Request,
  act: Request,
  command: string,
  under?: string,
): Promise<string | undefined> {
  if (!under) return startShell(request, null, command)
  const line = command.trim()
  /* act-ok: 3 starting shell shows busy */
  const { taskId } = await request<{ taskId?: string }>("tab.new", { taskId: under, kind: "shell", type: line })
  if (taskId) await act("task.rename", { taskId, title: deriveTitleFromPrompt(line) })
  return taskId ?? under
}

export function runInShell(model: AppModel, command: string, under?: string): void {
  void fixShell(
    (op, args) => model.client.request(op, args),
    (op, args) => model.act(op, args ?? {}),
    command,
    under,
  )
    .then((id) => {
      if (!id) return
      closeDialogWithoutRestore()
      settingsAt.set(null)
      model.selectWhenListed(id)
    })
    .catch((err) => toast(err instanceof Error ? err.message : String(err), "error"))
}
