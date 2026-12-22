import type { BotGroup, GroupHandoff } from "@sma1lboy/rove-core/bots/group.ts"
import { buildIssueBoard } from "@sma1lboy/rove-core/state/issues/issue-board.ts"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { DIALOG_BODY } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { Fact, Facts } from "@sma1lboy/rove-ui/facts.tsx"
import type { TaskRow } from "rove-bridge/protocol"
import { t } from "../i18n/index.ts"
import type { Board } from "../kanban/kanban-parts.tsx"
import { useRemembered } from "../lib/remembered.ts"
import { clock } from "../lib/when.ts"
import type { AppModel } from "../model.ts"
import { projectLabel, useCopy, useTaskRepos } from "../mods/pages-kit.ts"
import { enterWorkspace, openPage } from "../shell/layout.ts"
import { useStore } from "../store.ts"
import { closeDialog, groupAt, kanbanFocus, toast } from "../ui.ts"
import { DialogShell } from "../ui/controls/dialogs.tsx"
import { SectionPending } from "../ui/controls/stale.tsx"
import { HINT } from "../ui/controls/text.ts"
import { type SentNames, places, sentWhere } from "./bot-group-handoff.tsx"
import { dayLine } from "./bot-group-messages.ts"
import { openGroup } from "./bot-groups.ts"

const BACK_MS = 20_000

type Now = { readonly gone: string } | { readonly state: string; readonly title?: string } | null

function sessionNow(rows: readonly TaskRow[] | null | undefined, id: string, labels: Record<string, string>): Now {
  if (!rows) return null
  const row = rows.find((task) => task.id === id)
  if (!row) return { gone: t("bots.followNoSession") }
  if (row.archived) return { state: t("bots.followArchived"), title: row.title }
  return { state: labels[row.group] ?? t("bots.followUnknown"), title: row.title }
}

function FollowUp(props: {
  model: AppModel
  group: BotGroup
  h: GroupHandoff
  all: readonly GroupHandoff[]
  names: SentNames
  locale: string
}) {
  const { model, group, h } = props
  const { to } = h
  const copy = useCopy()
  const payload = useStore(model.tasks)
  const rows = payload && [...payload.tasks, ...(payload.archived ?? []).map((task) => ({ ...task, archived: true }))]
  const kanban = useStore(model.installedMods).has("kanban")
  const repos = useTaskRepos(model)
  const target = to.kind === "session" ? rows?.find((task) => task.id === to.task) : undefined
  const read = useRemembered<Board>(model, "issue.list", to.kind === "issue" && kanban ? { repo: to.repo } : null)
  const states: Record<string, string> = {
    "waiting-on-you": copy.group.waitingOnYou,
    landing: copy.group.landing,
    "ready-for-review": copy.group.readyForReview,
    working: copy.group.working,
    idle: t("bots.followIdle"),
  }
  const lanes: Record<string, string> = {
    backlog: copy.kanban.column.backlog,
    in_progress: copy.kanban.column.inProgress,
    parked: copy.kanban.column.parked,
    done: copy.kanban.column.done,
  }
  let now: Now = null
  if (to.kind === "session") now = sessionNow(rows, to.task, states)
  else if (!kanban) now = { gone: t("bots.handNoKanban") }
  else if (read.value && !read.stale && !read.failed) {
    const card = read.value.issues.find((issue) => issue.id === to.issue)
    const lane = card && buildIssueBoard(read.value.issues).find((col) => col.issues.some((x) => x.id === card.id))
    const worker = card?.taskId ? sessionNow(rows, card.taskId, states) : null
    now = !card
      ? { gone: t("bots.followNoCard", { issue: to.issue }) }
      : {
          state:
            worker && "state" in worker
              ? t("bots.followLinked", { lane: lanes[lane?.key ?? ""] ?? card.status, state: worker.state })
              : (lanes[lane?.key ?? ""] ?? card.status),
          title: card.title,
        }
  }
  const where =
    to.kind === "issue"
      ? `${to.repo} #${to.issue}`
      : [
          to.name,
          target && target.connector !== "bot" && projectLabel(target.repo, repos),
          target?.branch,
          `…${to.task.slice(-6)}`,
        ]
          .filter(Boolean)
          .join(" · ")
  const title = now && "title" in now ? now.title : undefined
  const named = title && title !== (to.kind === "issue" ? to.title : to.name) ? title : null
  const open = () => {
    closeDialog()
    if (to.kind === "issue") {
      kanbanFocus.set({ repo: to.repo, issue: to.issue })
      openPage("kanban")
    } else {
      model.select(to.task)
      enterWorkspace()
    }
    toast(
      t("bots.followOpened", {
        where: sentWhere(to, places(props.all), props.names),
      }),
      "info",
      {
        label: t("bots.followBack", { name: group.name }),
        run: () => {
          groupAt.set({ group: group.id, ...(h.item ? { item: h.item } : { from: h.from }) })
          openGroup(group.id)
        },
      },
      BACK_MS,
    )
  }
  return (
    <DialogShell title={t("bots.followTitle")}>
      <div className={`${DIALOG_BODY} [&>*]:shrink-0`} data-follow-up={h.id}>
        <Facts>
          <Fact term={t("bots.followTo")}>
            <span data-follow-where="">{where}</span>
          </Fact>
          <Fact term={t("bots.followAt")}>{`${dayLine(h.at, props.locale)} ${clock(h.at)}`}</Fact>
          {now && "state" in now && (
            <Fact term={t("bots.followNow")}>
              <span data-follow-state="">{now.state}</span>
            </Fact>
          )}
          {named && (
            <Fact term={t("bots.followNamed")}>
              <span data-follow-title="">{named}</span>
            </Fact>
          )}
        </Facts>
        {!now && <SectionPending {...read} onRetry={read.reload} rows={1} />}
        {now && "gone" in now && (
          <ErrorLine>
            <span data-follow-gone="">{now.gone}</span>
          </ErrorLine>
        )}
        <p className={HINT}>{t("bots.followNote")}</p>
        <div className="flex justify-end gap-2">
          <Button onClick={closeDialog}>{t("bots.followClose")}</Button>
          <Button tone="primary" disabled={!now || "gone" in now} data-follow-open="" onClick={open}>
            {t(to.kind === "issue" ? "bots.followOpenCard" : "bots.followOpenSession")}
          </Button>
        </div>
      </div>
    </DialogShell>
  )
}

export const followUpDialog = (props: Parameters<typeof FollowUp>[0]) => <FollowUp {...props} />
