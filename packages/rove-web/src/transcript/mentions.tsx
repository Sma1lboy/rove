import { parseFileQuery } from "@sma1lboy/rove-core/lib/pure/files/file-query.ts"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Mark } from "@sma1lboy/rove-ui/glyph.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import type { ReactNode } from "react"
import type { GateRow, TaskRow, TasksPayload } from "rove-bridge/protocol"
import { botById } from "../bots/bots.ts"
import { fileHome } from "../browser/file-home.ts"
import { placeOf } from "../browser/file-jump.ts"
import { openLinkedFile } from "../docs/doc-links.tsx"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { prEntries, prRepo } from "../review/pr-chip.tsx"
import { followLinkTo } from "../shell/nav-history.ts"
import { openClaimDialog } from "../shell/open-actions.ts"
import { toast } from "../ui.ts"
import { SessionPill } from "../ui/chat/session-pill.tsx"
import { writeClipboard } from "../ui/controls/copy-button.tsx"
import { PR_LIST_GLYPH } from "../ui/rail/rail.ts"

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
      const { text, line, column } = parseFileQuery(id)
      const path = text.startsWith("/") ? text : `/${text}`
      const home = fileHome(path, rows?.tasks ?? [], taskId)
      const label = path.split("/").pop() || path
      const at = taskId ?? home?.task.id
      if (!at) {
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
            followLinkTo(model, at)
            openLinkedFile(model, at, path, placeOf(line, column))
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
