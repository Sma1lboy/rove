import { Mark } from "@sma1lboy/rove-ui/glyph.tsx"
import type { TaskRow } from "rove-bridge/protocol"
import { useEveryRow, useRow } from "../../lib/every-row.ts"
import type { AppModel } from "../../model.ts"
import { SessionPill } from "../../ui/chat/session-pill.tsx"
import { StatusGlyph } from "../../ui/status/status-orb.tsx"
import { type SessionRef, refParts, refRow } from "./session-refs.ts"

export function LivePill({ model, task }: { model: AppModel; task: TaskRow }) {
  const now = useRow(model, task.id) ?? task
  return <SessionPill task={now} onOpen={(id) => model.select(id)} variant="mention" />
}

function Ref({ model, to }: { model: AppModel; to: SessionRef }) {
  const row = refRow(useEveryRow(model), to.href)
  return row ? <LivePill model={model} task={row} /> : to.title
}

export function RefText({ model, text }: { model: AppModel; text: string }) {
  return refParts(text).map((part, i) =>
    // biome-ignore lint/suspicious/noArrayIndexKey: a part is its place in the text
    typeof part === "string" ? part : <Ref key={i} model={model} to={part} />,
  )
}

export function RefStatus({ model, href }: { model: AppModel; href: string }) {
  const row = refRow(useEveryRow(model), href)
  return row ? <StatusGlyph status={row.rowStatus} /> : <Mark is="at" />
}
