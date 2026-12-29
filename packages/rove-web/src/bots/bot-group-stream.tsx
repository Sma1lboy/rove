import type { GroupMember, GroupTurn } from "@sma1lboy/rove-core/bots/group.ts"
import type { ReactNode } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { CHAT_DAY } from "../ui/chat/transcript.ts"
import {
  type GroupMsg,
  dayLine,
  joinsPrevious,
  judgeFailures,
  postedReactions,
  sameDay,
  turnMessages,
} from "./bot-group-messages.ts"
import { TookNote } from "./bot-group-offer.tsx"
import { JudgeNote, Row, type StreamActions, type StreamCounts, TurnNote } from "./bot-group-turn.tsx"

export type { StreamActions, StreamCounts }

export function GroupStream(props: {
  turns: readonly GroupTurn[]
  task: (id: string) => TaskRow | undefined
  locale: string
  act: StreamActions
  counts: StreamCounts
  members?: readonly GroupMember[]
  menu?: (m: GroupMsg) => void
  sending?: readonly GroupMsg[]
}) {
  const out: ReactNode[] = []
  let prev: GroupMsg | undefined
  let lastAt: number | undefined
  const posted = postedReactions(props.turns)
  for (const turn of props.turns) {
    for (const m of turnMessages(turn, posted.get(turn.seq))) {
      if (m.at && (!lastAt || !sameDay(lastAt, m.at))) {
        out.push(
          <p key={`day-${m.ref}`} className={CHAT_DAY} data-group-day="">
            {dayLine(m.at, props.locale)}
          </p>,
        )
        prev = undefined
      }
      if (m.at) lastAt = m.at
      out.push(
        <Row
          key={m.ref}
          m={m}
          head={!joinsPrevious(prev, m)}
          task={props.task}
          locale={props.locale}
          act={props.act}
          counts={props.counts}
          members={props.members}
        />,
      )
      prev = m
    }
    if (turn.took) {
      out.push(<TookNote key={`took-${turn.seq}`} turn={turn} view={props.act.boardItems} />)
      prev = undefined
    }
    if (judgeFailures(turn).size) {
      out.push(<JudgeNote key={`judge-${turn.seq}`} turn={turn} />)
      prev = undefined
    }
    const note = <TurnNote key={`end-${turn.seq}`} turn={turn} />
    if (turn.ended === "fuse" || turn.ended === "stopped") {
      out.push(note)
      prev = undefined
    }
  }
  for (const m of props.sending ?? []) {
    if (m.seq !== Number.MAX_SAFE_INTEGER && props.turns.some((turn) => !turn.author && turn.seq === m.seq)) continue
    out.push(
      <Row
        key={m.ref}
        m={m}
        head={!joinsPrevious(prev, m)}
        task={props.task}
        locale={props.locale}
        act={props.act}
        counts={props.counts}
        members={props.members}
      />,
    )
    prev = m
  }
  return <>{out}</>
}

export function quotedIndex(turns: readonly GroupTurn[]): Map<string, string[]> {
  const index = new Map<string, string[]>()
  for (const turn of turns)
    for (const m of turnMessages(turn)) if (m.quote) index.set(m.quote.ref, [...(index.get(m.quote.ref) ?? []), m.ref])
  return index
}
