import { relativeAge } from "@sma1lboy/rove-core/lib/pure/display/relative-time.ts"
import { truncateEnd } from "@sma1lboy/rove-core/lib/pure/display/truncate.ts"
import type { RecentTaskEvent } from "../client/remote-orchestrator"

export const EVENT_FEED_LIMIT = 12

const FRAGMENT_MAX = 40

export interface EventRow {
  readonly key: string
  readonly age: string
  readonly kind: string
  readonly tail: string
}

function str(value: unknown): string {
  return typeof value === "string" ? value : ""
}

export function detailFragment(event: RecentTaskEvent): string {
  const detail = event.detail
  if (!detail) return ""
  const tool = detail.tool as { name?: unknown } | undefined
  const compact = detail.compact as { trigger?: unknown } | undefined
  const subagent = detail.subagent as { type?: unknown } | undefined
  const fragment = str(tool?.name) || str(compact?.trigger) || str(subagent?.type) || str(detail.note)
  return truncateEnd(fragment, FRAGMENT_MAX)
}

export function eventRows(
  events: readonly RecentTaskEvent[],
  nowMs: number,
  limit: number = EVENT_FEED_LIMIT,
): readonly EventRow[] {
  return events
    .slice(-limit)
    .reverse()
    .map((event, index) => {
      const tail = [detailFragment(event), str(event.vendor)].filter((part) => part.length > 0)
      return {
        key: `${event.at}:${index}`,
        age: relativeAge(event.at, nowMs),
        kind: event.kind,
        tail: tail.join(" · "),
      }
    })
}
