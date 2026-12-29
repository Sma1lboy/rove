import type { Automation, AutomationRun } from "@sma1lboy/rove-core/automations/automation-run-core.ts"
import type { Dispatch, SetStateAction } from "react"
import type { TasksPayload } from "rove-bridge/protocol"
import { t } from "../i18n/index.ts"
import { ahead, lastReply, remember } from "../lib/remembered.ts"
import type { AppModel } from "../model.ts"
import { errorMessage, fill, mergeRepos, type useCopy, usePageKeys } from "../mods/pages-kit.ts"
import { dialog, page, toast } from "../ui.ts"
import { ConfirmDialog } from "../ui/controls/dialogs.tsx"
import { RoutineComposer, routineCreateArgs } from "./routine-composer.tsx"
import type { RoutinesReply } from "./routines-data.ts"

export function useRoutineActions(args: {
  model: AppModel
  auto: ReturnType<typeof useCopy>["auto"]
  payload: TasksPayload | null
  taskRepos: readonly string[]
  focusRepo: string | null | undefined
  reply: RoutinesReply | null
  selected: Automation | undefined
  busy: string | null
  setBusy: Dispatch<SetStateAction<string | null>>
  setNotice: (text: string | null) => void
  reload: () => void
  select: (routine: Automation) => void
}) {
  const { model, auto, payload, taskRepos, focusRepo, reply, selected, busy, setBusy, setNotice, reload } = args
  const c = model.client

  const openRun = (taskId: string, tabId?: string) => {
    const live =
      payload?.tasks.some((task) => task.id === taskId && !task.deleting) ||
      payload?.archived?.some((task) => task.id === taskId)
    if (!live) {
      toast(t("usage.removedTask"), "info")
      return
    }
    const known = model.tabs.get()[taskId]?.some((tab) => tab.id === tabId)
    page.set(null)
    model.select(taskId, known ? (tabId ?? null) : null)
  }

  const fail = (template: string, name: string, err: unknown) =>
    toast(fill(template, { name, error: errorMessage(err) }), "error")

  const toggleEnabled = async (next?: boolean) => {
    if (!selected) return
    const { id, name } = selected
    const nextEnabled = next ?? !selected.enabled
    try {
      await ahead<RoutinesReply, unknown>(
        c,
        "routine.list",
        undefined,
        (now) => ({
          ...now,
          automations: now.automations.map((a) => (a.id === id ? { ...a, enabled: nextEnabled } : a)),
        }),
        () => c.request("routine.setEnabled", { id, enabled: nextEnabled }),
      )
    } catch (err) {
      fail(nextEnabled ? auto.enableFailed : auto.disableFailed, name, err)
      throw err
    }
  }

  const runNow = async () => {
    if (!selected || busy) return
    const key = `run:${selected.id}`
    setBusy(key)
    setNotice(fill(auto.running, { name: selected.name }))
    try {
      /* act-ok: 3 run button has busy and notice */
      const res = await c.request<{ status: string }>("routine.runNow", { id: selected.id })
      setNotice(
        fill(auto.ranWith, {
          name: selected.name,
          status: (auto.runStatus as Record<string, string>)[res.status] ?? res.status,
        }),
      )
      reload()
    } catch (err) {
      setNotice(null)
      fail(auto.runFailed, selected.name, err)
    } finally {
      setBusy((now) => (now === key ? null : now))
    }
  }

  const createRoutine = async () => {
    if (busy) return
    const saved = await c
      .request<{ repos: string[] }>("repos.list")
      .then((res) => res.repos)
      .catch((): string[] => [])
    const repos = mergeRepos(saved, taskRepos)
    dialog.set(
      <RoutineComposer
        model={model}
        repos={repos}
        tasks={(payload?.tasks ?? [])
          .filter((task) => !task.deleting)
          .map((task) => ({ id: task.id, title: task.label, repo: task.repo }))}
        defaultRepo={focusRepo}
        onSubmit={async (draft, engine) => {
          setBusy("new")
          try {
            const made = await c.request<{ automation?: Automation }>(
              /* act-ok: 3 composer has busy */
              "routine.create",
              routineCreateArgs(draft, engine),
            )
            if (made.automation) {
              const listed = lastReply<RoutinesReply>(c, "routine.list") ?? reply
              if (listed && !listed.automations.some((row) => row.id === made.automation?.id))
                remember(c, "routine.list", undefined, {
                  ...listed,
                  automations: [...listed.automations, made.automation],
                })
              args.select(made.automation)
            }
            reload()
          } catch (err) {
            throw new Error(fill(auto.createFailed, { error: errorMessage(err) }))
          } finally {
            setBusy((now) => (now === "new" ? null : now))
          }
        }}
      />,
    )
  }

  const editRoutine = (startAt?: "name" | "schedule") => {
    if (!selected || (busy !== null && !busy.startsWith("run:")) || selected.script) return
    const routine = selected
    const key = `edit:${routine.id}`
    dialog.set(
      <RoutineComposer
        model={model}
        startAt={startAt}
        repos={[]}
        tasks={[]}
        editing={routine}
        onSubmit={async (draft) => {
          setBusy(key)
          try {
            /* act-ok: 3 edit form has busy */
            await c.request("routine.update", {
              id: routine.id,
              name: draft.name,
              prompt: draft.prompt,
              ...(draft.schedule === routine.schedule || !routine.schedule ? {} : { schedule: draft.schedule }),
            })
            reload()
          } catch (err) {
            throw new Error(fill(t("pages.routineUpdateFailed"), { name: routine.name, error: errorMessage(err) }))
          } finally {
            setBusy((now) => (now === key ? null : now))
          }
        }}
      />,
    )
  }

  const requestDelete = () => {
    if (!selected || (busy !== null && !busy.startsWith("run:"))) return
    const routine = selected
    const key = `delete:${routine.id}`
    dialog.set(
      <ConfirmDialog
        title={auto.deleteTitle}
        body={fill(auto.deleteBody, { name: routine.name })}
        confirmLabel={auto.deleteButton}
        onConfirm={async () => {
          setBusy(key)
          try {
            await c.request("routine.delete", { id: routine.id })
            reload()
          } catch (err) {
            fail(auto.deleteFailed, routine.name, err)
          } finally {
            setBusy((now) => (now === key ? null : now))
          }
        }}
      />,
    )
  }

  const saveEngine = async (fields: Record<string, unknown>) => {
    if (!selected) return
    const key = `engine:${selected.id}`
    setBusy(key)
    try {
      /* act-ok: 3 engine dialog has busy */
      const { automation } = await c.request<{ automation: Automation }>("routine.setEngine", {
        id: selected.id,
        ...fields,
      })
      if (reply)
        remember(c, "routine.list", undefined, {
          ...reply,
          automations: reply.automations.map((a) => (a.id === selected.id ? automation : a)),
        })
      reload()
    } finally {
      setBusy((now) => (now === key ? null : now))
    }
  }

  const reorderEngine = async (fields: Record<string, unknown>) => {
    if (!selected) return
    const id = selected.id
    const change = (now: RoutinesReply): RoutinesReply => ({
      ...now,
      automations: now.automations.map((a) =>
        a.id === id
          ? {
              ...a,
              vendor: fields.engine as Automation["vendor"],
              model: typeof fields.model === "string" && fields.model ? fields.model : undefined,
              modelEffort: typeof fields.effort === "string" && fields.effort ? fields.effort : undefined,
              ...(typeof fields.engineFallback === "string" ? { engineFallback: fields.engineFallback } : {}),
            }
          : a,
      ),
    })
    await ahead<RoutinesReply, unknown>(
      c,
      "routine.list",
      undefined,
      change,
      /* act-ok: 1 reorder moves the rows at once */
      () => c.request("routine.setEngine", { id, ...fields }),
    )
  }

  return { openRun, toggleEnabled, runNow, createRoutine, editRoutine, requestDelete, saveEngine, reorderEngine }
}

export function useRoutineKeys(args: {
  rowCount: number
  at: number
  runs: readonly AutomationRun[]
  latestRunNoTask: string
  setCursor: (index: number) => void
  setNotice: (text: string | null) => void
  reload: () => void
  createRoutine: () => Promise<void>
  toggleEnabled: (next?: boolean) => Promise<void>
  runNow: () => Promise<void>
  requestDelete: () => void
  openRun: (taskId: string, tabId?: string) => void
}) {
  const {
    rowCount,
    at,
    runs,
    latestRunNoTask,
    setCursor,
    setNotice,
    reload,
    createRoutine,
    toggleEnabled,
    runNow,
    requestDelete,
    openRun,
  } = args
  usePageKeys((e) => {
    if (e.ctrlKey) {
      if (e.key !== "c") return false
      page.set(null)
      return true
    }
    switch (e.key) {
      case "Escape":
      case "q":
        page.set(null)
        return true
      case "j":
      case "ArrowDown":
        setCursor(Math.min(rowCount - 1, at + 1))
        return true
      case "k":
      case "ArrowUp":
        setCursor(Math.max(0, at - 1))
        return true
      case "n":
        void createRoutine()
        return true
      case "r":
        reload()
        return true
      case "e":
        void toggleEnabled().catch(() => {})
        return true
      case "s":
        void runNow()
        return true
      case "d":
        requestDelete()
        return true
      case "Enter": {
        if (e.target instanceof Element && e.target.closest("[data-run-link]")) return false
        const taskId = runs[0]?.taskId
        if (taskId) openRun(taskId, runs[0]?.tabId)
        else if (runs.length > 0) setNotice(latestRunNoTask)
        return true
      }
      default:
        return false
    }
  })
}
