import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Chip } from "@sma1lboy/rove-ui/chip.tsx"
import { errorText } from "@sma1lboy/rove-ui/dialog.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { Stale } from "@sma1lboy/rove-ui/stale.tsx"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { tuiCopy, useLocale } from "../i18n/index.ts"
import { compactAge } from "../inbox/inbox.ts"
import { recall, replyAge, requestRemembered } from "../lib/remembered.ts"
import { requestErrorText } from "../lib/request-error.ts"
import type { AppModel } from "../model.ts"
import { dialog, page, toast } from "../ui.ts"
import { ConfirmDialog } from "../ui/controls/dialogs.tsx"
import { SectionPending } from "../ui/controls/stale.tsx"
import { Page, PageEmpty } from "../ui/shell/page-frame.tsx"
import {
  PG_GROUP_LABEL,
  PG_GROW,
  PG_LIST,
  PG_ROW_LINE,
  PG_ROW_SUB,
  PG_ROW_WHEN,
  PG_SUB,
  pgRowActionsClass,
  pgRowClass,
  pgRowNameClass,
} from "../ui/shell/page.ts"
import { landFlow } from "./task-flows.tsx"

interface WorktreeRow {
  readonly path: string
  readonly branch: string
  readonly dirty: boolean | null
  readonly roveManaged: boolean
  readonly createdAtMs: number
  readonly branchOnRemote: boolean | null
  readonly verdict: string
  readonly verdictReason: string
  readonly taskId?: string
}

interface Project {
  readonly repo: string
  readonly worktrees: readonly WorktreeRow[]
}

function fill(text: string, params: Record<string, string | number>): string {
  return text.replace(/\{(\w+)\}/g, (m, k: string) => String(params[k] ?? m))
}

const WORKTREES_FRESH_MS = 15_000

export function WorktreesView({ model }: { model: AppModel }) {
  useLocale()
  const w = tuiCopy("worktrees")
  const c = model.client
  const [initial] = useState(() => {
    const net = recall<{ projects: Project[] }>(c, "worktrees.list", { network: true })
    if (net.value !== undefined) {
      const age = replyAge(c, "worktrees.list", { network: true })
      return { projects: net.value.projects, stale: net.kept || age === null || age >= WORKTREES_FRESH_MS }
    }
    const local = recall<{ projects: Project[] }>(c, "worktrees.list", { network: false })
    if (local.value !== undefined) return { projects: local.value.projects, stale: true }
    return { projects: null, stale: false }
  })
  const [projects, setProjects] = useState<readonly Project[] | null>(initial.projects)
  const [stale, setStale] = useState(initial.stale)
  const [removing, setRemoving] = useState<readonly string[]>([])
  const [loadError, setLoadError] = useState<string | null>(null)
  const [cursor, setCursor] = useState(0)
  const [tick, setTick] = useState(0)
  const host = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let live = true
    const forced = tick > 0
    const stop = c.onOpen(() => {
      let full = false
      const freshOpts = forced ? undefined : { freshMs: WORKTREES_FRESH_MS }
      const load = (network: boolean) =>
        requestRemembered<{ projects: Project[] }>(c, "worktrees.list", { network }, freshOpts)
          .then((r) => {
            if (!live || (!network && full)) return
            if (network) full = true
            setLoadError(null)
            setProjects(r.projects)
            setStale(false)
            if (network) {
              const listed = new Set(r.projects.flatMap((p) => p.worktrees.map((x) => x.path)))
              setRemoving((paths) => paths.filter((p) => listed.has(p)))
            }
          })
          .catch((err: unknown) => {
            if (!live) return
            setStale(false)
            setLoadError(requestErrorText(err))
          })
      const netAge = forced ? null : replyAge(c, "worktrees.list", { network: true })
      if (netAge !== null && netAge < WORKTREES_FRESH_MS) {
        void load(true)
      } else {
        void load(false)
        void load(true)
      }
    })
    return () => {
      live = false
      stop()
    }
  }, [c, tick])
  useEffect(() => host.current?.focus(), [])

  const visible = useMemo(() => {
    if (!projects) return []
    if (removing.length === 0) return projects
    const dropped = new Set(removing)
    return projects.map((p) => ({
      ...p,
      worktrees: p.worktrees.filter((x) => !dropped.has(x.path)),
    }))
  }, [projects, removing])
  const rows = useMemo(() => visible.flatMap((p) => p.worktrees), [visible])
  const at = Math.min(cursor, Math.max(0, rows.length - 1))
  useEffect(() => {
    host.current?.querySelector(`[data-row="${at}"]`)?.scrollIntoView({ block: "nearest" })
  }, [at])
  const refetch = useCallback(() => setTick((n) => n + 1), [])

  const remove = async (row: WorktreeRow, force: boolean): Promise<void> => {
    setRemoving((paths) => [...paths, row.path])
    try {
      const res = await c.request<{ residue?: { path: string; reason: string } }>("worktrees.remove", {
        path: row.path,
        force,
      })
      if (res.residue) toast(fill(w.delete.residue, res.residue))
      refetch()
    } catch (err) {
      setRemoving((paths) => paths.filter((p) => p !== row.path))
      throw err
    }
  }

  const requestDelete = (row: WorktreeRow) =>
    dialog.set(
      <ConfirmDialog
        title={w.delete.confirmTitle}
        body={fill(w.delete.confirmBody, { branch: row.branch || row.path })}
        confirmLabel={w.delete.button}
        onConfirm={() => remove(row, false)}
        escalate={{
          when: (err) => Boolean(err && typeof err === "object" && "code" in err && err.code === "DIRTY_WORKTREE"),
          title: w.delete.forceTitle,
          body: (err) =>
            `${fill(w.delete.forceBody, { branch: row.branch || row.path })}\n\n${fill(w.delete.forceReason, { reason: errorText(err) })}`,
          label: w.delete.button,
          run: () => remove(row, true),
        }}
      />,
    )

  const requestLand = (row: WorktreeRow) => {
    if (!row.taskId) {
      toast(w.land.noTask, "error")
      return
    }
    void landFlow(model, { id: row.taskId, title: row.branch, branch: row.branch }, refetch)
  }

  const onKey = (e: React.KeyboardEvent) => {
    if (e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === "c" && !window.getSelection()?.toString()) {
      e.preventDefault()
      return page.set(null)
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return
    const row = rows[at]
    if (e.key === "j" || e.key === "ArrowDown") setCursor(Math.min(rows.length - 1, at + 1))
    else if (e.key === "k" || e.key === "ArrowUp") setCursor(Math.max(0, at - 1))
    else if (e.key === "d" && row) requestDelete(row)
    else if (e.key === "l" && row) requestLand(row)
    else if (e.key === "q" || e.key === "Escape") page.set(null)
    else return
    e.preventDefault()
  }

  let base = 0
  return (
    <Page title={w.title} rootRef={host} onKeyDown={onKey}>
      {(projects === null || loadError !== null) && (
        <SectionPending failed={loadError !== null} error={loadError ?? ""} rows={6} row="h-11" onRetry={refetch} />
      )}
      {projects !== null && visible.length === 0 ? (
        <PageEmpty>{w.noProjects}</PageEmpty>
      ) : (
        <Stale stale={stale} className="flex flex-col gap-4">
          {visible.map((project) => {
            const start = base
            base += project.worktrees.length
            return (
              <section key={project.repo}>
                <h2 className={PG_GROUP_LABEL}>
                  <span className="min-w-0 truncate select-text">{project.repo}</span>
                </h2>
                {project.worktrees.length === 0 && <p className={`${PG_SUB} px-2 narrow:px-4`}>{w.noWorktrees}</p>}
                <div className={PG_LIST}>
                  {project.worktrees.map((row, i) => {
                    const n = start + i
                    return (
                      // biome-ignore lint/a11y/useKeyWithClickEvents: the page's keys (j/k) move the cursor
                      <div
                        key={row.path}
                        data-row={n}
                        className={`group/row ${pgRowClass(n === at)}`}
                        onClick={() => setCursor(n)}
                      >
                        <div className={`${PG_ROW_LINE} min-h-6 w-narrow:flex-wrap`}>
                          <span
                            className={`${pgRowNameClass(false)} font-mono select-text`}
                            title={row.branch || undefined}
                          >
                            {row.branch || w.row.detached}
                          </span>
                          <span className={`${PG_ROW_WHEN} w-narrow:order-last w-narrow:w-full w-narrow:flex-wrap`}>
                            {row.roveManaged && <Chip>{w.badge.roveManaged}</Chip>}
                            {row.dirty === true && <Chip tone="warning">{w.badge.dirty}</Chip>}
                            {row.dirty === null && <Chip>{w.badge.dirtyUnknown}</Chip>}
                            <Chip
                              tone={
                                row.branchOnRemote === true
                                  ? "success"
                                  : row.branchOnRemote === false
                                    ? "warning"
                                    : undefined
                              }
                            >
                              {row.branchOnRemote === true
                                ? w.badge.remoteOn
                                : row.branchOnRemote === false
                                  ? w.badge.remoteOff
                                  : w.badge.remoteUnknown}
                            </Chip>
                            {row.verdictReason !== "dirty" && row.verdictReason !== "fresh" && (
                              <Chip
                                tone={
                                  row.verdict === "merged" ? "success" : row.verdict === "stale" ? "warning" : "primary"
                                }
                              >
                                {(w.verdict as Record<string, string>)[row.verdictReason] ?? row.verdictReason}
                              </Chip>
                            )}
                          </span>
                          <span className={pgRowActionsClass(n === at)}>
                            {row.taskId && (
                              <Button
                                variant="icon"
                                aria-label={w.land.button}
                                title={w.land.button}
                                onClick={() => requestLand(row)}
                              >
                                <Icon name="git-merge" />
                              </Button>
                            )}
                            <Button
                              variant="icon"
                              aria-label={w.delete.button}
                              title={w.delete.button}
                              onClick={() => requestDelete(row)}
                            >
                              <Icon name="delete" />
                            </Button>
                          </span>
                        </div>
                        <div className={PG_ROW_SUB}>
                          <span className={`${PG_GROW} font-mono select-text`}>{row.path}</span>
                          {row.createdAtMs > 0 && (
                            <span className="flex-none">
                              {fill(w.row.created, { age: compactAge(Date.now() - row.createdAtMs) })}
                            </span>
                          )}
                        </div>
                      </div>
                    )
                  })}
                </div>
              </section>
            )
          })}
        </Stale>
      )}
    </Page>
  )
}
