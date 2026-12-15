import type { GroupHandoff, GroupMember } from "@sma1lboy/rove-core/bots/group.ts"
import { useState } from "react"
import { t } from "./i18n/index.ts"
import { enterWorkspace, openPage } from "./layout.ts"
import type { AppModel } from "./model.ts"
import { mergeRepos, useTaskRepos } from "./pages-kit.ts"
import { useRemembered } from "./remembered.ts"
import { useStore } from "./store.ts"
import { toast } from "./ui.ts"
import { Button } from "./ui/button.tsx"
import { DialogActions, DialogShell, useSubmit } from "./ui/dialogs.tsx"
import { ErrorLine } from "./ui/error-line.tsx"
import { FIELD, FIELD_LABEL } from "./ui/form.ts"
import { DIALOG_BODY } from "./ui/overlay.ts"
import { Segmented } from "./ui/segmented.tsx"
import { Select } from "./ui/select.tsx"
import { SectionPending } from "./ui/stale.tsx"
import { HINT, INPUT, INSET_BOX } from "./ui/text.ts"

const folder = (repo: string) => repo.replace(/\/+$/, "").split("/").pop() || repo

export const sentWhere = (to: GroupHandoff["to"]) =>
  to.kind === "issue" ? t("bots.handCard", { repo: folder(to.repo), issue: to.issue }) : to.name

export function openSent(model: AppModel, { to }: GroupHandoff): void {
  if (to.kind === "session") {
    model.select(to.task)
    enterWorkspace()
  } else if (model.installedMods.get().has("kanban")) openPage("kanban")
  else toast(t("bots.handNoKanban"))
}

export function SentLinks({ sent, open }: { sent: readonly GroupHandoff[]; open: (h: GroupHandoff) => void }) {
  return sent.map((h) => (
    <Button key={h.id} variant="link" data-sent={h.id} title={t("bots.handOpen")} onClick={() => open(h)}>
      {t("bots.handDone", { where: sentWhere(h.to) })}
    </Button>
  ))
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
  const [repo, setRepo] = useState("")
  const [task, setTask] = useState("")
  const [title, setTitle] = useState(() => source.text.split("\n")[0]?.replace(/\s+/g, " ").trim().slice(0, 120) ?? "")
  const { busy, error, submit } = useSubmit()
  const place = to === "issue" ? repo || repos[0] : task || sessions[0]?.id
  const blocked =
    to === "issue" ? (!kanban ? "bots.handNoKanban" : !repos.length ? "bots.handNoWorkspace" : null) : null
  const empty = to === "session" && !sessions.length ? "bots.handNoSession" : blocked
  const ask = {
    id: props.id,
    ...(source.item ? { item: source.item } : { from: source.from }),
    to,
    ...(to === "issue" ? { repo: place } : { task: place }),
  }
  const shown = useRemembered<{ text: string }>(model, "bots.handOff", { ...ask, dry: true }, { cue: empty ?? "" })
  const text = empty ? source.text : shown.stale ? undefined : shown.value?.text
  return (
    <DialogShell title={t("bots.handTitle")}>
      <form
        className={DIALOG_BODY}
        data-hand-off=""
        onSubmit={(e) => {
          e.preventDefault()
          if (!place || empty || !text) return
          void submit(async () => {
            const { handoff, same } = await model.client.request<{ handoff: GroupHandoff; same?: boolean }>(
              "bots.handOff",
              { ...ask, ...(to === "issue" && { title: title.trim() }) },
            )
            toast(t(same ? "bots.handSame" : "bots.handDone", { where: sentWhere(handoff.to) }))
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
                picks={repos.map((r) => ({ value: r, label: folder(r) }))}
                onPick={setRepo}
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
              picks={sessions.map((s) => ({
                value: s.id,
                label: members.has(s.id) ? t("bots.handMember", { name: s.title }) : s.title,
              }))}
              onPick={setTask}
            />
          </div>
        )}
        <div className={INSET_BOX} data-hand-text="">
          <p className={HINT}>{t("bots.handCarries")}</p>
          {text === undefined ? (
            <SectionPending {...shown} onRetry={shown.reload} rows={2} />
          ) : (
            <p className="max-h-40 overflow-y-auto whitespace-pre-wrap break-words text-body text-foreground">{text}</p>
          )}
        </div>
        {!empty && <p className={HINT}>{t(to === "issue" ? "bots.handIssueHint" : "bots.handSessionHint")}</p>}
        <ErrorLine>{error}</ErrorLine>
        <DialogActions busy={busy || !!empty || !text} submitLabel={t("bots.handSend")} />
      </form>
    </DialogShell>
  )
}

export const handOffDialog = (props: Parameters<typeof HandOffDialog>[0]) => <HandOffDialog {...props} />
