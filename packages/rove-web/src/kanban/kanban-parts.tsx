import type { IssueBoardColumn } from "@sma1lboy/rove-core/state/issue-board.ts"
import { useEffect, useState } from "react"
import { t } from "../i18n/index.ts"
import { recall, remember } from "../lib/remembered.ts"
import type { AppModel } from "../model.ts"
import { errorMessage, mergeRepos, useTaskRepos } from "../mods/pages-kit.ts"
import { useEngineChoice } from "../sessions/task-dialogs.tsx"
import { useStore } from "../store.ts"
import { kanbanFocus, toast } from "../ui.ts"
import {
  KB_CARD_BADGE,
  KB_CARD_BODY,
  KB_CARD_FOOT,
  KB_CARD_HEAD,
  KB_CARD_ID,
  kbCardClass,
  kbCardTitleClass,
} from "../ui/kanban.ts"
import type { EngineOption, Issue } from "./kanban-drawer.tsx"

export interface Board {
  readonly repoRoot: string
  readonly nextId: number
  readonly issues: readonly Issue[]
  readonly readError?: string
}

export const TONE: Record<string, string> = {
  "waiting-on-you": "text-error",
  landing: "text-success",
  "ready-for-review": "text-ink",
  working: "text-primary",
}

export function useEngines(model: AppModel): { engines: readonly EngineOption[]; defaultEngine: string } {
  const { engines, engine } = useEngineChoice(model)
  return { engines, defaultEngine: engine }
}

export function useBoards(model: AppModel, tick: number) {
  const taskRepos = useTaskRepos(model)
  const repoKey = taskRepos.join("\n")
  const [kept] = useState(() => recall<readonly Board[]>(model, "kanban.boards"))
  const [boards, setBoards] = useState<readonly Board[] | null>(kept.value ?? null)
  const [stale, setStale] = useState(kept.value !== undefined)
  // biome-ignore lint/correctness/useExhaustiveDependencies: tick is a trigger; the body reads taskRepos through repoKey
  useEffect(() => {
    let live = true
    const c = model.client
    const repos = (op: string) =>
      c
        .request<{ repos: string[] }>(op)
        .then((res) => res.repos)
        .catch((): string[] => [])
    void Promise.all([repos("repos.list"), repos("issue.repos")])
      .then(([saved, stored]) => mergeRepos(saved, taskRepos, stored))
      .then((all) =>
        Promise.all(
          all.map((repo) =>
            c
              .request<Board>("issue.list", { repo })
              .catch(
                (err: unknown): Board => ({ repoRoot: repo, nextId: 1, issues: [], readError: errorMessage(err) }),
              ),
          ),
        ),
      )
      .then((results) => {
        const sorted = remember(
          model,
          "kanban.boards",
          undefined,
          [...results].sort((a, b) => a.repoRoot.localeCompare(b.repoRoot)),
        )
        if (!live) return
        setBoards(sorted)
        setStale(false)
      })
    return () => {
      live = false
    }
  }, [model, tick, repoKey])
  return { boards, stale }
}

export function Card(props: {
  issue: Issue
  column: IssueBoardColumn["key"]
  selected: boolean
  badge: { label: string; tone: string } | null
  onSelect: () => void
  onOpen: () => void
  onMenu: (x: number, y: number) => void
}) {
  const { issue } = props
  const body = issue.body.trim()
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: the page's keys (arrows, Enter) drive the cards
    <div
      data-issue={issue.id}
      className={kbCardClass({ selected: props.selected, attention: props.badge?.tone === "text-error" })}
      onClick={() => (props.selected ? props.onOpen() : props.onSelect())}
      onContextMenu={(e) => {
        e.preventDefault()
        props.onMenu(e.clientX, e.clientY)
      }}
    >
      <div className={KB_CARD_HEAD}>
        <span className={kbCardTitleClass(props.column === "done")}>{issue.title}</span>
        <span className={KB_CARD_ID}>#{issue.id}</span>
      </div>
      {body !== "" && <div className={KB_CARD_BODY}>{body}</div>}
      <div className={KB_CARD_FOOT}>
        <span>{issue.created}</span>
        {props.badge && <span className={`${KB_CARD_BADGE} ${props.badge.tone}`}>{props.badge.label}</span>}
      </div>
    </div>
  )
}

const plain = (path: string) => path.replace(/^\/private\//, "/")

export function useCardFocus(
  boards: readonly Board[] | null,
  shown: string | undefined,
  show: (repo: string) => void,
  open: (issue: Issue) => void,
) {
  const focus = useStore(kanbanFocus)
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the asked card or the shown board changes
  useEffect(() => {
    if (!focus || !boards) return
    const target = boards.find((b) => plain(b.repoRoot) === plain(focus.repo))
    if (target && target.repoRoot !== shown) return show(target.repoRoot)
    kanbanFocus.set(null)
    const issue = target?.issues.find((entry) => entry.id === focus.issue)
    if (issue) open(issue)
    else toast(t("bots.followNoCard", { issue: focus.issue }), "error")
  }, [focus, boards === null, shown])
}
