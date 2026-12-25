import type { BotListRow } from "@sma1lboy/rove-api/cli/api/runtime/bot-rows.ts"
import { charWidth, displayWidth, padEndCells } from "@sma1lboy/rove-core/lib/pure/display/display-width.ts"
import { relativeAge } from "@sma1lboy/rove-core/lib/pure/display/relative-time.ts"
import { truncateEndCells } from "@sma1lboy/rove-core/lib/pure/display/truncate.ts"

const MIN_DESCRIPTION = 16

export function botTable(bots: readonly BotListRow[], columns?: number, now = Date.now()): string {
  const rows = bots.map((bot) => [
    bot.id,
    bot.name,
    bot.paused ? "paused" : "active",
    bot.taskId ?? "no session",
    bot.state ?? "-",
    bot.lastActiveAt ? relativeAge(Date.parse(bot.lastActiveAt), now) : "-",
  ])
  const widths = (rows[0] ?? []).map((_, i) => Math.max(...rows.map((row) => displayWidth(row[i] ?? ""))))
  const room = columns
    ? Math.max(MIN_DESCRIPTION, columns - widths.reduce((sum, width) => sum + width + 2, 0))
    : Number.POSITIVE_INFINITY
  return rows
    .map((row, i) =>
      [
        ...row.map((cell, at) => padEndCells(cell, widths[at] ?? 0)),
        truncateEndCells(bots[i]?.description ?? "", room, charWidth),
      ]
        .join("  ")
        .trimEnd(),
    )
    .join("\n")
}
