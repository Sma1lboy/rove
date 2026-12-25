import { EVENT_FEED_LIMIT, eventRows } from "@sma1lboy/rove-client/lib/issue-events-core.ts"
import { sidebarProjectLabel } from "@sma1lboy/rove-client/sidebar/groups.ts"
import { availableEngineIds } from "@sma1lboy/rove-core/engine/routing/account-detect.ts"
import { engineDisplayName } from "@sma1lboy/rove-core/engine/session/interactive-command.ts"
import { registerMessages, t } from "@sma1lboy/rove-core/i18n/index.ts"
import { asAttachmentPaths, captureClipboardAttachment } from "@sma1lboy/rove-core/lib/node/attachments.ts"
import { isNarrowWidth } from "@sma1lboy/rove-core/lib/pure/display/narrow-mode.ts"
import { relativeAge } from "@sma1lboy/rove-core/lib/pure/display/relative-time.ts"
import { truncateEnd } from "@sma1lboy/rove-core/lib/pure/display/truncate.ts"
import { errorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import {
  applyBoardAttention,
  buildIssueBoard,
  moveBoardSelection,
} from "@sma1lboy/rove-core/state/issues/issue-board.ts"
import { ISSUE_CHAT_PLACEMENTS, withImagePlaceholders } from "@sma1lboy/rove-core/state/issues/issue-chat.ts"
import { getLastEnginePick } from "@sma1lboy/rove-core/state/prefs/vendor-prefs.ts"
import { isRemoteRepoKey } from "@sma1lboy/rove-core/state/repos/remote-repos.ts"
import { getSavedRepos } from "@sma1lboy/rove-core/state/repos/repos.ts"
import { ISSUE_STATUSES } from "@sma1lboy/rove-daemon/daemon/stores/issues-store.ts"
import { pathIdentity, samePath } from "@sma1lboy/rove-daemon/path-identity.ts"
import { sentDraft } from "../../state/drafts"
import { clampCursor, stripNewlines } from "../../tui/component/new-task-dialog/state"
import { taskGroupIn, taskGroupLabel, taskGroupTone } from "../../tui/panes/sidebar/task-group-view"
import { EffortSection, useEnginePins } from "../component/engine-pick/engine-pins"
import { FailureHint } from "../component/failure-hint"
import { ModelSection } from "../component/model-field"
import { useNotifications } from "../context/notifications"
import { useTheme } from "../context/theme"
import { useT } from "../i18n"
import { pageCloseBindings, useBindings } from "../lib/keymap"
import { lazyPage } from "../lib/lazy-page"
import { useCursorFollow } from "../lib/use-cursor-follow"
import { useFormDraft } from "../lib/use-form-draft"
import { useGlobalMouseDown } from "../lib/use-global-mouse-down"
import { usePromptPaste } from "../lib/use-prompt-paste"
import { useTerminalSize } from "../lib/use-terminal-size"
import { ContextMenu } from "../ui/context-menu"
import { showDialog, useDialog, useDialogPaddingX } from "../ui/dialog"
import { DialogBody } from "../ui/dialog-body"
import { DialogConfirm } from "../ui/dialog-confirm"
import {
  ChipButton,
  ChipRow,
  DialogField,
  DialogFooter,
  DialogHeader,
  DialogLabel,
  DialogSection,
} from "../ui/dialog-parts"
import { FRAME } from "../ui/frame"
import { resolveRowSelectionChrome } from "../ui/row-selection-chrome"
import { quickForkDefaultVendor } from "../workspace/handoff/quick-fork"
import { usePageServices } from "./services"

export const PAGE_HOST_API_VERSION = 1

export const pageHost = {
  apiVersion: PAGE_HOST_API_VERSION,
  i18n: { useT, t, registerMessages },
  theme: { useTheme },
  keymap: { useBindings, pageCloseBindings },
  notifications: { useNotifications },
  dialog: {
    useDialog,
    showDialog,
    useDialogPaddingX,
    DialogBody,
    DialogConfirm,
    ChipButton,
    ChipRow,
    DialogField,
    DialogFooter,
    DialogHeader,
    DialogLabel,
    DialogSection,
  },
  ui: { ContextMenu, FRAME, FailureHint, resolveRowSelectionChrome, lazyPage },
  layout: { useTerminalSize, useCursorFollow, useGlobalMouseDown, isNarrowWidth },
  text: { errorMessage, relativeAge, truncateEnd, stripNewlines, clampCursor },
  paths: { samePath, pathIdentity },
  projects: { getSavedRepos, isRemoteRepoKey, sidebarProjectLabel },
  tasks: { taskGroupIn, taskGroupLabel, taskGroupTone },
  engines: {
    availableEngineIds,
    engineDisplayName,
    quickForkDefaultVendor,
    getLastEnginePick,
    useEnginePins,
    ModelSection,
    EffortSection,
  },
  drafts: { useFormDraft, sentDraft },
  attachments: { asAttachmentPaths, captureClipboardAttachment, usePromptPaste },
  issues: {
    ISSUE_STATUSES,
    ISSUE_CHAT_PLACEMENTS,
    withImagePlaceholders,
    board: { buildIssueBoard, applyBoardAttention, moveBoardSelection },
    events: { eventRows, EVENT_FEED_LIMIT },
    useStartChat: () => usePageServices().startIssueChat,
  },
} as const

export type PageHost = typeof pageHost
