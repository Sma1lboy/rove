import { relativeAge } from "@sma1lboy/rove-core/lib/pure/display/relative-time.ts"
import { markWords } from "@sma1lboy/rove-core/lib/pure/display/search-words.ts"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { useEffect, useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { isBot } from "../bots/bots.ts"
import { t } from "../i18n/index.ts"
import { compactAge } from "../inbox/inbox.ts"
import {
  DEBOUNCE_MS,
  type Elsewhere,
  type Hit,
  type HitState,
  type Reply,
  hitSearch,
  searchSaid,
} from "../lib/search-hits.ts"
import type { AppModel } from "../model.ts"
import { changedAt } from "../sessions/sessions-data.ts"
import * as s from "../ui/shell/search.ts"
import { StatusGlyph } from "../ui/status/status-orb.tsx"

export function useConversationHits(model: AppModel, query: string, repo: string | null = null): HitState {
  const [state, setState] = useState<HitState>({ kind: "idle" })
  useEffect(() => {
    const search = hitSearch(
      (q) => searchSaid((args) => model.client.request<Reply>("sessions.search", { ...args }), q, repo),
      setState,
      DEBOUNCE_MS,
      (q) => searchSaid((args) => model.client.request<Elsewhere>("sessions.searchElsewhere", { ...args }), q, repo),
    )
    search.run(query)
    return search.stop
  }, [model, query, repo])
  return state
}

function marked(text: string, query: string) {
  return markWords(text, query).map((part, i) =>
    i % 2 === 0 ? (
      part
    ) : (
      // biome-ignore lint/suspicious/noArrayIndexKey: parts are positional
      <mark key={i} className={s.SEARCH_MARK}>
        {part}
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

export function SaidNotes({ said, none, unread }: { said: HitState; none: boolean; unread: number }) {
  if (said.kind === "idle") return null
  if (said.kind === "failed") return <Note error>{said.message}</Note>
  if (said.kind === "searching") return <Note>{t("search.searching")}</Note>
  const { reply, waiting, query } = said
  const missed = (reply.notSearched ?? []).map(({ machine, reason }) =>
    t(reason === "too-old" ? "search.tooOld" : "search.noAnswer", { machine }),
  )
  return (
    <>
      {waiting ? <Note>{t("search.searching")}</Note> : none && <Note>{t("search.none", { query })}</Note>}
      {reply.truncated && <Note>{t("search.truncated")}</Note>}
      {unread > 0 && <Note>{t("search.skipped", { count: unread })}</Note>}
      {missed.length > 0 && <Note>{t("search.notSearched", { machines: missed.join(", ") })}</Note>}
    </>
  )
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
  const changed = changedAt(task)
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
          {Number.isFinite(changed) && ` · ${relativeAge(changed)}`}
        </span>
        {!task.archived && !isBot(task) && <StatusGlyph status={task.rowStatus} />}
      </span>
    </Button>
  )
}

export const hitPlace = (hit: Hit, task: TaskRow | undefined, workspace?: string): string =>
  [task?.machine?.label ?? hit.machine, workspace, task?.archived && t("sessions.archived")].filter(Boolean).join(" · ")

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
  const place = [props.place, hit.sessionId && t("transcript.earlier")].filter(Boolean).join(" · ")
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
          {hit.from || t(hit.from === "" ? "search.guest" : hit.role === "user" ? "search.you" : "search.agent")} ·{" "}
          {compactAge(Date.now() - Date.parse(hit.at))}
        </span>
      </span>
      {place && <span className={`${s.SEARCH_ROW_META} truncate`}>{place}</span>}
      <span className={s.SEARCH_SNIPPET}>{marked(hit.snippet, props.query)}</span>
    </Button>
  )
}
