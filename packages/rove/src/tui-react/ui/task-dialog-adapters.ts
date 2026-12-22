import type { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import {
  getLastEnginePick,
  resolvePreferredVendor,
  setLastActiveVendor,
  setLastEnginePick,
} from "@sma1lboy/rove-core/state/prefs/vendor-prefs.ts"
import type { Task, VendorId } from "@sma1lboy/rove-core/types/task.ts"
import { isDeleteBranchOnTaskDeleteEnabled } from "../../state/task-delete-branch.ts"
import { openTaskEngine } from "../../tui/lib/open-task-engine"
import type { ChildrenPrompt, ConfirmPrompt, TextPromptOpts } from "../../tui/lib/task-actions"
import type { CreateTaskContext } from "../../tui/lib/task-create-flow"
import { RenameTaskDialog } from "../component/rename-task-dialog"
import type { DialogContext } from "./dialog"
import { DialogChoice } from "./dialog-choice"
import { DialogConfirm } from "./dialog-confirm"

function taskDialogAdapters(dialog: DialogContext): {
  confirm: (p: ConfirmPrompt) => Promise<boolean>
  pickChildren: (p: ChildrenPrompt) => Promise<"promote" | "cascade" | undefined>
  promptText: (initial: string, opts?: TextPromptOpts) => Promise<string | undefined>
} {
  return {
    confirm: async (p) =>
      (await DialogConfirm.show(dialog, p.title, p.body, p.cancelLabel, p.confirmLabel, { danger: p.danger })) === true,
    pickChildren: (p) =>
      DialogChoice.show<"promote" | "cascade">(dialog, {
        title: p.title,
        message: p.body,
        options: [
          { value: "promote", label: p.promoteLabel },
          { value: "cascade", label: p.cascadeLabel, danger: true },
          { value: undefined, label: p.cancelLabel },
        ],
        initial: 0,
      }),
    promptText: (initial, opts) => RenameTaskDialog.show(dialog, initial, opts),
  }
}

const vendorPrefAdapters = {
  lastVendor: (): VendorId | undefined => resolvePreferredVendor(),
  rememberVendor: (vendor: VendorId): void => setLastActiveVendor(vendor),
  recallPick: getLastEnginePick,
  rememberPick: setLastEnginePick,
} as const

export interface BaseCreateTaskContextDeps {
  readonly orch: RemoteOrchestrator | null
  readonly tasks: () => readonly Task[]
  readonly dialog: DialogContext
  readonly promptNewTask: CreateTaskContext["promptNewTask"]
  readonly notifyError: (message: string) => void
  readonly notifyInfo: (message: string) => void
  readonly selectedId: () => string | null
  readonly setSelectedId: (id: string | null) => void
  readonly logPrefix: string
  readonly enterTask: (id: string) => Promise<void>
}

export function buildBaseCreateTaskContext(deps: BaseCreateTaskContextDeps): CreateTaskContext {
  return {
    orch: deps.orch,
    tasks: () => deps.tasks(),
    ...taskDialogAdapters(deps.dialog),
    promptNewTask: deps.promptNewTask,
    ...vendorPrefAdapters,
    logger: console,
    logPrefix: deps.logPrefix,
    notifyError: deps.notifyError,
    notifyInfo: deps.notifyInfo,
    updateActiveTask: true,
    deleteBranchOnDelete: isDeleteBranchOnTaskDeleteEnabled,
    selectTask: (id) => deps.setSelectedId(id),
    enterTask: (id) => deps.enterTask(id),
    ...(deps.orch ? { openEngine: openTaskEngine } : {}),
  }
}
