import type { GroupHandoff, GroupMember } from "@sma1lboy/rove-core/bots/group.ts"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { DIALOG_BODY, INPUT } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { Segmented } from "@sma1lboy/rove-ui/segmented.tsx"
import { useEffect, useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { BridgeRequestError } from "../bridge.ts"
import { t } from "../i18n/index.ts"
import { useRemembered } from "../lib/remembered.ts"
import type { AppModel } from "../model.ts"
import { mergeRepos, projectLabel, useTaskRepos } from "../mods/pages-kit.ts"
import { useStore } from "../store.ts"
import { toast } from "../ui.ts"
import { DialogActions, DialogShell, useSubmit } from "../ui/controls/dialogs.tsx"
import { FIELD, FIELD_LABEL } from "../ui/controls/form.ts"
import { Select } from "../ui/controls/select.tsx"
import { SectionPending } from "../ui/controls/stale.tsx"
import { HINT, INSET_BOX } from "../ui/controls/text.ts"
import { pinned, sessionLabels } from "./bot-group-handoff-pick.ts"

export const places = (all: readonly GroupHandoff[]) => all.flatMap(({ to }) => (to.kind === "issue" ? [to.repo] : []))

export type SentNames = ReadonlyMap<string, string>

export const sentWhere = (to: GroupHandoff["to"], all: readonly string[] = [], names?: SentNames) =>
  to.kind === "issue"
    ? t("bots.handCard", { repo: projectLabel(to.repo, all), issue: to.issue })
    : (names?.get(to.task) ?? to.name)

export function sentNames(rows: readonly TaskRow[], repos: readonly string[], sent: readonly GroupHandoff[]) {
  const spot = (s: TaskRow) => (s.connector === "bot" ? "" : projectLabel(s.repo, repos))
  const out = new Map(sessionLabels(rows.filter((s) => !s.archived).map((s) => ({ ...s, place: spot(s) }))))
  for (const { to } of sent) {
    if (to.kind !== "session" || out.has(to.task)) continue
    const twin =
      rows.some((s) => s.title === to.name) ||
      sent.some((o) => o.to.kind === "session" && o.to.task !== to.task && o.to.name === to.name)
    out.set(to.task, twin ? `${to.name} · …${to.task.slice(-4)}` : to.name)
  }
  return out
}

const FRESH_MS = 10_000

function Sent(props: { h: GroupHandoff; where: string; open: (h: GroupHandoff) => void }) {
  const { h } = props
  // biome-ignore lint/correctness/useExhaustiveDependencies: a chip that just appeared shows itself once
  useEffect(() => {
    if (Date.now() - h.at < FRESH_MS)
      document.querySelector(`[data-sent="${CSS.escape(h.id)}"]`)?.scrollIntoView({ block: "nearest" })
  }, [])
  return (
    <Button
      variant="link"
      hit="tight"
      className="text-left touch:py-2"
      data-sent={h.id}
      title={h.to.kind === "issue" ? h.to.repo : t("bots.handOpen")}
      onClick={() => props.open(h)}
    >
      {t("bots.handDone", { where: props.where })}
    </Button>
  )
}

export function SentLinks({
  sent,
  open,
  all = sent,
  names,
}: {
  sent: readonly GroupHandoff[]
  open: (h: GroupHandoff) => void
  all?: readonly GroupHandoff[]
  names?: SentNames
}) {
  return sent.map((h) => <Sent key={h.id} h={h} where={sentWhere(h.to, places(all), names)} open={open} />)
}

export interface HandSource {
  readonly from?: string
  readonly item?: string
  readonly text: string
}

function HandOffDialog(props: {
  model: AppModel
  id: string
  source: HandSource
  members: readonly GroupMember[]
  done: () => void
}) {
  const { model, source } = props
  const kanban = useStore(model.installedMods).has("kanban")
  const saved = useRemembered<{ repos: string[] }>(model, "repos.list", {})
  const repos = mergeRepos(saved.value?.repos ?? [], useTaskRepos(model))
  const members = new Set(props.members.map((m) => m.taskId))
  const sessions = (useStore(model.tasks)?.tasks ?? [])
    .filter((task) => !task.archived && (task.connector !== "bot" || members.has(task.id)))
    .sort((a, b) => Number(members.has(b.id)) - Number(members.has(a.id)))
  const [to, setTo] = useState<"issue" | "session">(kanban ? "issue" : "session")
  const [repo, setRepo] = useState<string | null>(null)
  const [task, setTask] = useState<string | null>(null)
  const listed = saved.value !== undefined || saved.failed
  const firstRepo = listed ? repos[0] : undefined
  const firstTask = sessions[0]?.id
  useEffect(() => {
    if (repo === null && firstRepo) setRepo(firstRepo)
  }, [repo, firstRepo])
  useEffect(() => {
    if (task === null && firstTask) setTask(firstTask)
  }, [task, firstTask])
  const [title, setTitle] = useState(() => source.text.split("\n")[0]?.replace(/\s+/g, " ").trim().slice(0, 120) ?? "")
  const { busy, error, submit } = useSubmit()
  const { place, gone } =
    to === "issue"
      ? pinned(repo, repos)
      : pinned(
          task,
          sessions.map((s) => s.id),
        )
  const blocked =
    to === "issue" ? (!kanban ? "bots.handNoKanban" : listed && !repos.length ? "bots.handNoWorkspace" : null) : null
  const empty = to === "session" && !sessions.length ? "bots.handNoSession" : blocked
  const ask = place && {
    id: props.id,
    ...(source.item ? { item: source.item } : { from: source.from }),
    to,
    ...(to === "issue" ? { repo: place } : { task: place }),
  }
  const shown = useRemembered<{ text: string }>(model, "bots.handOff", ask ? { ...ask, dry: true } : null)
  const text = empty ? source.text : !ask || shown.stale ? undefined : shown.value?.text
  const spot = (s: TaskRow) => (s.connector === "bot" ? "" : projectLabel(s.repo, repos))
  const names = sessionLabels(sessions.map((s) => ({ ...s, place: spot(s) })))
  const row = sessions.find((s) => s.id === place)
  const where =
    to === "issue"
      ? place
      : row && [row.title, spot(row), row.branch, `…${row.id.slice(-6)}`].filter(Boolean).join(" · ")
  const choose = gone ? [{ value: "", label: t("bots.handChoose") }] : []
  return (
    <DialogShell title={t("bots.handTitle")}>
      <form
        className={`${DIALOG_BODY} [&>*]:shrink-0`}
        data-hand-off=""
        onSubmit={(e) => {
          e.preventDefault()
          if (!ask || empty || !text) return
          void submit(async () => {
            const { handoff, same } = await model.client
              .request<{ handoff: GroupHandoff; same?: boolean }>("bots.handOff", {
                ...ask,
                seen: text,
                ...(to === "issue" && { title: title.trim() }),
              })
              .catch((err: unknown) => {
                const code = err instanceof BridgeRequestError ? err.code : ""
                if (code === "CHANGED") shown.reload()
                if (code === "CHANGED" || code === "NOT_FOUND")
                  throw new Error(t(code === "CHANGED" ? "bots.handChanged" : "bots.handGone"))
                throw err
              })
            toast(t(same ? "bots.handSame" : "bots.handDone", { where: sentWhere(handoff.to, repos) }))
            props.done()
          })
        }}
      >
        <Segmented
          label={t("bots.handTitle")}
          value={to}
          picks={[
            { value: "issue", label: t("bots.handKanban") },
            { value: "session", label: t("bots.handSession") },
          ]}
          onPick={setTo}
        />
        {empty ? (
          <p className={HINT} data-hand-empty="">
            {t(empty)}
          </p>
        ) : to === "issue" ? (
          <>
            <div className={FIELD}>
              <span className={FIELD_LABEL}>{t("bots.handWorkspace")}</span>
              <Select
                label={t("bots.handWorkspace")}
                value={place ?? ""}
                picks={[...choose, ...repos.map((r) => ({ value: r, label: projectLabel(r, repos) }))]}
                onPick={(next) => next && setRepo(next)}
              />
            </div>
            <label className={FIELD}>
              <span className={FIELD_LABEL}>{t("bots.handCardTitle")}</span>
              <input
                className={INPUT}
                value={title}
                maxLength={120}
                required
                onChange={(e) => setTitle(e.currentTarget.value)}
              />
            </label>
          </>
        ) : (
          <div className={FIELD}>
            <span className={FIELD_LABEL}>{t("bots.handSessionPick")}</span>
            <Select
              label={t("bots.handSessionPick")}
              value={place ?? ""}
              picks={[
                ...choose,
                ...sessions.map((s) => ({
                  value: s.id,
                  label: members.has(s.id)
                    ? t("bots.handMember", { name: names.get(s.id) ?? s.title })
                    : (names.get(s.id) ?? s.title),
                })),
              ]}
              onPick={(next) => next && setTask(next)}
            />
          </div>
        )}
        {!empty && gone && (
          <ErrorLine>
            <span data-hand-gone="">{t("bots.handGone")}</span>
          </ErrorLine>
        )}
        {!empty && where && (
          <p className={`${HINT} break-all`} data-hand-where="">
            {t("bots.handWhere", { where })}
          </p>
        )}
        {(empty || ask) && (
          <div className={INSET_BOX} data-hand-text="">
            <p className={HINT}>{t("bots.handCarries")}</p>
            {text === undefined ? (
              <SectionPending {...shown} onRetry={shown.reload} rows={2} />
            ) : (
              <p className="max-h-40 overflow-y-auto whitespace-pre-wrap break-words text-body text-foreground">
                {text}
              </p>
            )}
          </div>
        )}
        {!empty && <p className={HINT}>{t(to === "issue" ? "bots.handIssueHint" : "bots.handSessionHint")}</p>}
        <ErrorLine>{error}</ErrorLine>
        <DialogActions busy={busy} disabled={!!empty || !text} submitLabel={t("bots.handSend")} />
      </form>
    </DialogShell>
  )
}

export const handOffDialog = (props: Parameters<typeof HandOffDialog>[0]) => <HandOffDialog {...props} />
