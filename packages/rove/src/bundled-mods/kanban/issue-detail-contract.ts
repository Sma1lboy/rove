import type { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import type { IssueChatPlacement } from "@sma1lboy/rove-core/state/issues/issue-chat.ts"
import type { EnginePick } from "@sma1lboy/rove-core/state/prefs/vendor-prefs.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/task.ts"
import type { Issue, IssueStatus } from "@sma1lboy/rove-daemon/daemon/stores/issues-store.ts"

export interface IssueDetailOptions {
  readonly issue: Issue
  readonly draftKey: string
  readonly mode?: "detail" | "create"
  readonly engines: readonly VendorId[]
  readonly defaultVendor: VendorId
  readonly engineLabel: (vendor: VendorId) => string
  readonly orchestrator?: RemoteOrchestrator | null
}

export interface IssueDraft {
  readonly title: string
  readonly body: string
  readonly status: IssueStatus
}

export interface IssueStart {
  readonly vendor: VendorId
  readonly pins: EnginePick
  readonly placement: IssueChatPlacement
  readonly jump: boolean
}

export type IssueDetailOutcome =
  | ({ kind: "start" } & IssueStart & IssueDraft)
  | ({ kind: "open"; taskId: string } & IssueDraft)
  | ({ kind: "unlink" } & IssueDraft)
  | ({ kind: "close" } & IssueDraft)
  | {
      kind: "create"
      title: string
      body: string
      start: IssueStart | null
    }
