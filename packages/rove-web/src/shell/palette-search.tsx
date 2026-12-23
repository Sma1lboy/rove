import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { useEffect, useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { isBot } from "../bots/bots.ts"
import { t } from "../i18n/index.ts"
import { compactAge } from "../inbox/inbox.ts"
import { type Hit, type HitState, type Reply, hitSearch, searchSaid } from "../lib/search-hits.ts"
import type { AppModel } from "../model.ts"
import * as s from "../ui/shell/search.ts"
import { StatusGlyph } from "../ui/status/status-orb.tsx"

export function useConversationHits(model: AppModel, query: string, repo: string | null = null): HitState {
  const [state, setState] = useState<HitState>({ kind: "idle" })
  useEffect(() => {
    const search = hitSearch(
      (q) => searchSaid((args) => model.client.request<Reply>("sessions.search", { ...args }), q, repo),
      setState,
    )
    search.run(query)
    return search.stop
  }, [model, query, repo])
  return state
}

function marked(text: string, needle: string) {
  const parts: (string | { readonly hit: string; readonly at: number })[] = []
  const lower = text.toLowerCase()
  const n = needle.toLowerCase()
  let from = 0
  for (let at = lower.indexOf(n); n && at >= 0; at = lower.indexOf(n, at + n.length)) {
    if (at > from) parts.push(text.slice(from, at))
    parts.push({ hit: text.slice(at, at + n.length), at })
    from = at + n.length
  }
  parts.push(text.slice(from))
  return parts.map((p) =>
    typeof p === "string" ? (
      p
    ) : (
      <mark key={p.at} className={s.SEARCH_MARK}>
        {p.hit}
      </mark>
    ),
  )
}

export function SectionHead({ children }: { children: string }) {
  return <h3 className={s.SEARCH_HEAD}>{children}</h3>
}

export function Note({ children, error }: { children: string; error?: boolean }) {
  return <div className={s.SEARCH_NOTE}>{error ? <ErrorLine>{children}</ErrorLine> : children}</div>
}

export function TaskEntry(props: {
  id?: string
  task: TaskRow
  repo: string
  selected: boolean
  onHover: () => void
  onOpen: () => void
}) {
  const { task } = props
  const pr = task.pr ?? task.sessionPrs?.[0]
  return (
    <Button
      variant="row"
      id={props.id}
      className={s.searchRowClass(props.selected)}
      onMouseEnter={props.onHover}
      onClick={props.onOpen}
    >
      <span className={s.SEARCH_ROW_HEAD}>
        <span className={s.SEARCH_ROW_TITLE}>{task.label}</span>
        <span className={s.SEARCH_ROW_META}>
          {pr?.number === undefined ? "" : `#${pr.number} · `}
          {props.repo}
        </span>
        {!task.archived && !isBot(task) && <StatusGlyph status={task.rowStatus} />}
      </span>
    </Button>
  )
}

export const hitPlace = (task: TaskRow | undefined, workspace?: string): string =>
  [workspace, task?.archived && t("sessions.archived")].filter(Boolean).join(" · ")

export function HitEntry(props: {
  id?: string
  hit: Hit
  place: string
  query: string
  selected: boolean
  onHover: () => void
  onOpen: () => void
}) {
  const { hit } = props
  return (
    <Button
      variant="row"
      id={props.id}
      className={s.searchRowClass(props.selected)}
      onMouseEnter={props.onHover}
      onClick={props.onOpen}
    >
      <span className={s.SEARCH_ROW_HEAD}>
        <span className={s.SEARCH_ROW_TITLE}>{hit.title}</span>
        <span className={s.SEARCH_ROW_META}>
          {t(hit.role === "user" ? "search.you" : "search.agent")} · {compactAge(Date.now() - Date.parse(hit.at))}
        </span>
      </span>
      {props.place && <span className={`${s.SEARCH_ROW_META} truncate`}>{props.place}</span>}
      <span className={s.SEARCH_SNIPPET}>{marked(hit.snippet, props.query)}</span>
    </Button>
  )
}
