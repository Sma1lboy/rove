import type { ReactNode } from "react"
import type { GateRow, TaskRow, TasksPayload } from "rove-bridge/protocol"
import { botById } from "../bots/bots.ts"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { openFile } from "../panels/panel-state.ts"
import { prEntries, prRepo } from "../review/pr-chip.tsx"
import { followLinkTo } from "../shell/nav-history.ts"
import { openClaimDialog } from "../shell/open-actions.ts"
import { toast } from "../ui.ts"
import { Button } from "../ui/button.tsx"
import { writeClipboard } from "../ui/copy-button.tsx"
import { Mark } from "../ui/glyph.tsx"
import { Icon } from "../ui/icon.tsx"
import { PR_LIST_GLYPH } from "../ui/rail.ts"
import { SessionPill } from "../ui/session-pill.tsx"

export interface MentionScope {
  readonly rows: TasksPayload | null
  readonly model: AppModel
  readonly taskId?: string
}

interface MentionKind {
  readonly render: (id: string, scope: MentionScope) => ReactNode | null
}

const ROVE_HREF = /^rove:\/\/([a-z]+)\/(.+)$/
const GITHUB_PR = /^https:\/\/github\.com\/([^/\s]+\/[^/\s]+)\/pull\/(\d+)\/?$/

export function mentionOf(href: string): { readonly kind: string; readonly id: string } | null {
  const pr = GITHUB_PR.exec(href)
  if (pr) return { kind: "pr", id: `${pr[1]}/${pr[2]}` }
  const rove = ROVE_HREF.exec(href)
  if (!rove?.[1] || !rove[2]) return null
  try {
    return { kind: rove[1], id: decodeURIComponent(rove[2]) }
  } catch {
    return null
  }
}

function Badge(props: { kind: string; title: string; onClick: () => void; lead: ReactNode; label: string }) {
  return (
    <Button variant="mention" hit="tight" title={props.title} data-mention={props.kind} onClick={props.onClick}>
      {props.lead}
      <span className="max-w-48 truncate">{props.label}</span>
    </Button>
  )
}

const sessionPill = (task: TaskRow | undefined, model: AppModel): ReactNode =>
  task ? <SessionPill task={task} onOpen={(id) => model.select(id)} variant="mention" /> : null

const seenGates = new Map<string, GateRow>()

function fileHome(path: string, tasks: readonly TaskRow[], here?: string): { task: TaskRow; rel: string } | null {
  const under = (task: TaskRow) => {
    const root = (task.workspace ?? task.repo).replace(/\/$/, "")
    return path.startsWith(`${root}/`) ? path.slice(root.length + 1) : null
  }
  const current = tasks.find((task) => task.id === here)
  const rel = current && under(current)
  if (current && rel) return { task: current, rel }
  let best: { task: TaskRow; rel: string } | null = null
  for (const task of tasks) {
    const rel = under(task)
    if (rel && (!best || rel.length < best.rel.length)) best = { task, rel }
  }
  return best
}

async function copyPath(path: string): Promise<void> {
  if (await writeClipboard(path)) toast(t("menu.copied", { text: path }))
  else toast(t("menu.copyFailed"), "error")
}

const MENTIONS: Readonly<Record<string, MentionKind>> = {
  session: {
    render: (id, { rows, model }) =>
      sessionPill(
        rows?.tasks.find((task) => task.id === id),
        model,
      ),
  },
  bot: { render: (id, { rows, model }) => sessionPill(botById(rows?.tasks ?? [], id), model) },
  pr: {
    render: (id, { rows }) => {
      const at = id.lastIndexOf("/")
      const repo = id.slice(0, at).toLowerCase()
      const number = Number(id.slice(at + 1))
      const hit = prEntries(rows?.tasks ?? []).find(
        (entry) => entry.pr.number === number && prRepo(entry.pr.url)?.toLowerCase() === repo,
      )
      if (!hit?.pr.url) return null
      const url = hit.pr.url
      return (
        <Badge
          kind="pr"
          title={`${t(`rail.pr.state.${hit.mark.state}`)} · ${hit.pr.title ?? hit.task.label}`}
          onClick={() => window.open(url, "_blank", "noopener")}
          lead={
            <span className={`${PR_LIST_GLYPH} ${hit.mark.tone}`}>
              <Mark is={hit.mark.glyph} />
            </span>
          }
          label={`#${number} ${hit.pr.title ?? hit.task.label}`}
        />
      )
    },
  },
  file: {
    render: (id, { rows, model, taskId }) => {
      const path = id.startsWith("/") ? id : `/${id}`
      const home = fileHome(path, rows?.tasks ?? [], taskId)
      const label = path.split("/").pop() || path
      if (!home) {
        return (
          <Badge
            kind="file"
            title={t("transcript.mentionFileElsewhere", { path })}
            onClick={() => void copyPath(path)}
            lead={<Mark is="file" />}
            label={label}
          />
        )
      }
      return (
        <Badge
          kind="file"
          title={path}
          onClick={() => {
            followLinkTo(model, home.task.id)
            openFile(home.task.id, home.rel)
          }}
          lead={<Mark is="file" />}
          label={label}
        />
      )
    },
  },
  gate: {
    render: (id, { rows, model }) => {
      const live = rows?.gates.find((gate) => gate.id === id)
      if (live) seenGates.set(id, live)
      const gate = live ?? seenGates.get(id)
      if (!gate) return null
      const open = live?.status === "open"
      return (
        <Badge
          kind="gate"
          title={open ? t("transcript.mentionGateOpen") : t("transcript.mentionGateAnswered")}
          onClick={() => model.select(gate.taskId, gate.tabId)}
          lead={<Mark is={open ? "question" : "check"} className={open ? "text-warning" : "text-subtle"} />}
          label={gate.question}
        />
      )
    },
  },
  inbox: {
    render: (id, { model, taskId }) => {
      const channel = id.split(".")[0] ?? id
      return (
        <Badge
          kind="inbox"
          title={t("settings.connectors.inboxClaim", { name: channel })}
          onClick={() => openClaimDialog(model, id, taskId)}
          lead={<Icon name="inbox" size="xs" />}
          label={t("settings.connectors.inboxClaim", { name: channel })}
        />
      )
    },
  },
}

export function renderMention(href: string, scope: MentionScope): ReactNode | null {
  const hit = mentionOf(href)
  return hit && Object.hasOwn(MENTIONS, hit.kind) ? (MENTIONS[hit.kind]?.render(hit.id, scope) ?? null) : null
}
