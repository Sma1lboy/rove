import { useMemo } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { BotAvatar } from "../../bot-avatar.tsx"
import { everyRow } from "../../lib/every-row.ts"
import type { AppModel } from "../../model.ts"
import { prefsStore } from "../../settings/prefs.ts"
import type { PickerItem } from "../../transcript/chat-picker.ts"
import { RefStatus } from "../../transcript/refs/ref-text.tsx"
import { refHref, refLink } from "../../transcript/refs/session-refs.ts"
import { withoutFarBots } from "../members/far-bots.ts"
import { mentionPicks } from "./mention-picks.ts"

const NONE: readonly PickerItem[] = []

export function useMentionItems(
  model: AppModel,
  self: TaskRow | undefined,
  query: string | null,
): readonly PickerItem[] {
  const id = self?.id
  return useMemo(() => {
    const rows = everyRow(model)
    const now = rows.find((row) => row.id === id)
    if (!now || query === null) return NONE
    const main = now.parentTaskId ?? now.id
    const near = new Set(withoutFarBots(rows))
    const listed = prefsStore.get().prefs.railFarBots
      ? rows
      : rows.filter((row) => near.has(row) || row.id === main || row.parentTaskId === main)
    return mentionPicks(listed, now, query).map(({ group, row, title, note }) => {
      const ref = { title, href: refHref(row, rows) }
      const status = <RefStatus key="status" model={model} href={ref.href} />
      return {
        key: `${group}:${row.id}`,
        group,
        name: title,
        note,
        ref,
        insert: `${refLink(ref)} `,
        lead: group === "bot" ? <BotAvatar task={row} className="block size-5 flex-none object-contain" /> : status,
        ...(group === "bot" && { trail: status }),
      }
    })
  }, [model, id, query])
}
