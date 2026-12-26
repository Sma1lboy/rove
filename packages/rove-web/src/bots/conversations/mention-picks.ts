import type { TaskRow } from "rove-bridge/protocol"
import { t } from "../../i18n/index.ts"
import { projectNamer } from "../../rail/project-namer.ts"
import { activityTime, isNoProject } from "../../rail/rail.ts"
import { matchRank } from "../../transcript/chat-picker.ts"
import { refTitle } from "../../transcript/refs/session-refs.ts"
import { isBot, isConversation } from "../bots.ts"
import { mainChatOf } from "./conversations.ts"

const GROUPS = ["bot", "chat", "session"] as const
const SHOWN = 4
const FOUND = 6
const BY_NOTE = 3
const SCATTERED = 4

export interface MentionPick {
  readonly group: (typeof GROUPS)[number]
  readonly row: TaskRow
  readonly title: string
  readonly note: string
}

const busy = ({ rowStatus: status }: TaskRow): boolean =>
  status?.kind === "running" ||
  status?.kind === "needs-input" ||
  (status?.kind === "busy" && status.reason !== "deleting")

export function mentionPicks(rows: readonly TaskRow[], self: TaskRow, query: string): MentionPick[] {
  const main = mainChatOf(rows, self) ?? self
  const project = projectNamer(rows)
  const own = (row: TaskRow) => isConversation(row) && row.parentTaskId === main.id
  const noteOf = (row: TaskRow): string => {
    const at =
      isBot(row) || own(row)
        ? ""
        : isConversation(row)
          ? (mainChatOf(rows, row)?.label ?? "")
          : isNoProject(row)
            ? t("rail.noProject")
            : project(row)
    return [at, row.machine?.label].filter(Boolean).join(" · ")
  }
  const found = rows.flatMap((row) => {
    if (row.id === self.id || row.id === main.id) return []
    if (row.archived || row.deleting || row.routine || row.machine?.stale) return []
    const title = refTitle(row)
    const note = noteOf(row)
    const named = query === "" ? 0 : matchRank(query, title)
    const whole = named >= 0 && named < BY_NOTE
    const score = whole
      ? named
      : note.toLowerCase().includes(query.toLowerCase())
        ? BY_NOTE
        : named < 0
          ? -1
          : SCATTERED
    const group = isBot(row) ? ("bot" as const) : isConversation(row) ? ("chat" as const) : ("session" as const)
    return score < 0 ? [] : [{ group, row, title, note, score }]
  })
  found.sort(
    (a, b) =>
      a.score - b.score ||
      Number(busy(b.row)) - Number(busy(a.row)) ||
      Number(own(b.row)) - Number(own(a.row)) ||
      activityTime(b.row) - activityTime(a.row) ||
      b.row.id.localeCompare(a.row.id),
  )
  const seen = new Map<string, number>()
  const nameOf = (pick: MentionPick) => `${pick.group}\0${pick.title}\0${pick.note}`
  for (const pick of found) seen.set(nameOf(pick), (seen.get(nameOf(pick)) ?? 0) + 1)
  return GROUPS.flatMap((group) => {
    const all = found.filter((pick) => pick.group === group)
    const whole = all.filter((pick) => pick.score < SCATTERED)
    return (whole.length > 0 ? whole : all).slice(0, query === "" ? SHOWN : FOUND)
  }).map(({ score: _, ...pick }) =>
    (seen.get(nameOf(pick)) ?? 0) > 1 && pick.row.branch
      ? { ...pick, note: [pick.note, pick.row.branch].filter(Boolean).join(" · ") }
      : pick,
  )
}
