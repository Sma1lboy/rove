import type { TaskRow } from "rove-bridge/protocol"
import type { AppModel } from "../model.ts"

export const leftToBot = (task: Pick<TaskRow, "inboxBot">, tabs: readonly unknown[] | undefined): boolean =>
  task.inboxBot === true && !tabs?.length

export const isInboxGroup = (model: AppModel, repo: string): boolean =>
  model.tasks.get()?.tasks.some((task) => task.connector === "inbox" && task.repo === repo) === true
