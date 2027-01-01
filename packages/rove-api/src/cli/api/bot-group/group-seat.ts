import { liveGroupRuns } from "@sma1lboy/rove-core/bots/group-run-record.ts"
import type { GroupMember } from "@sma1lboy/rove-core/bots/group.ts"
import { isGroupTab } from "@sma1lboy/rove-core/engine/session/group-tab.ts"
import type { VerbContext } from "../verbs/types.ts"
import { groupSelf, selfDeps } from "./group-self.ts"

export interface GroupSeat {
  readonly groupId: string
  readonly me: GroupMember
  readonly thread?: string
}

const mayBeInGroup = (): boolean =>
  process.env.ROVE_TASK_ID ? isGroupTab(process.env.ROVE_TAB_ID) : liveGroupRuns().length > 0

export async function groupSeat(ctx: VerbContext): Promise<GroupSeat | null> {
  if (!ctx.caller.cli || ctx.args.str("task-id") || !mayBeInGroup()) return null
  const self = await selfDeps.self(ctx)
  if (!self?.group) return null
  const { group, me } = await groupSelf(ctx)
  return { groupId: group.id, me, ...(self.group.thread && { thread: self.group.thread }) }
}
