import { zh as automations } from "@sma1lboy/rove-core/i18n/messages/automations.ts"
import { zh as common } from "@sma1lboy/rove-core/i18n/messages/common.ts"
import { zh as connectors } from "@sma1lboy/rove-core/i18n/messages/connectors.ts"
import { zh as doctor } from "@sma1lboy/rove-core/i18n/messages/doctor.ts"
import { zh as files } from "@sma1lboy/rove-core/i18n/messages/files.ts"
import { zh as help } from "@sma1lboy/rove-core/i18n/messages/help.ts"
import { zh as kanban } from "@sma1lboy/rove-core/i18n/messages/kanban.ts"
import { zh as keys } from "@sma1lboy/rove-core/i18n/messages/keys.ts"
import { zh as newTask } from "@sma1lboy/rove-core/i18n/messages/newTask.ts"
import { zh as onboarding } from "@sma1lboy/rove-core/i18n/messages/onboarding.ts"
import { zh as quickTask } from "@sma1lboy/rove-core/i18n/messages/quickTask.ts"
import { zh as coreSettings } from "@sma1lboy/rove-core/i18n/messages/settings.ts"
import { zh as tasks } from "@sma1lboy/rove-core/i18n/messages/tasks.ts"
import { zh as terminal } from "@sma1lboy/rove-core/i18n/messages/terminal.ts"
import { zh as update } from "@sma1lboy/rove-core/i18n/messages/update.ts"
import { zh as workItems } from "@sma1lboy/rove-core/i18n/messages/workItems.ts"
import { zh as coreWorkspace } from "@sma1lboy/rove-core/i18n/messages/workspace.ts"
import { zh as worktrees } from "@sma1lboy/rove-core/i18n/messages/worktrees.ts"
import { zh as artifact } from "../artifact.ts"
import { zh as bots } from "../bots.ts"
import { zh as browserImport } from "../browser-import.ts"
import { zh as chat } from "../chat.ts"
import { zh as rewind } from "../chat/rewind.ts"
import { zh as compare } from "../compare.ts"
import { zh as context } from "../context.ts"
import { zh as dialogs } from "../dialogs.ts"
import { zh as enginePick } from "../engines/engine-pick.ts"
import { zh as firstRun } from "../engines/first-run.ts"
import { zh as guest } from "../guest.ts"
import { zh as land } from "../land.ts"
import { zh as machines } from "../machines.ts"
import { zh as mods } from "../mods.ts"
import { zh as pairing } from "../pairing.ts"
import { zh as panel } from "../panel.ts"
import { zh as docNotes } from "../panel/doc-notes.ts"
import { zh as docs } from "../panel/docs.ts"
import { zh as rich } from "../panel/rich.ts"
import { zh as prompts } from "../prompts.ts"
import { zh as rail } from "../rail.ts"
import { zh as review } from "../review.ts"
import { zh as runLog } from "../run-log.ts"
import { zh as settings } from "../settings.ts"
import { zh as setUp } from "../settings/set-up.ts"
import { zh as snapshot } from "../snapshot.ts"
import { zh as spaces } from "../spaces/space-page.ts"
import { zh as transcript } from "../transcript.ts"
import { zh as unsaved } from "../unsaved.ts"
import { zh as usage } from "../usage.ts"
import { zh as voice } from "../voice.ts"
import { zh as workspace } from "../workspace.ts"
import type { TuiCatalog, WebCatalog } from "./en.ts"

export const zh: WebCatalog = Object.assign(
  {},
  rail,
  workspace,
  dialogs,
  panel,
  settings,
  compare,
  enginePick,
  firstRun,
  docNotes,
  docs,
  rich,
  land,
  rewind,
  unsaved,
  prompts,
  runLog,
  usage,
  transcript,
  machines,
  artifact,
  review,
  context,
  voice,
  mods,
  pairing,
  guest,
  browserImport,
  bots,
  chat,
  setUp,
  snapshot,
  spaces,
)

export const tuiZh: TuiCatalog = {
  automations,
  common,
  connectors,
  doctor,
  files,
  help,
  kanban,
  keys,
  newTask,
  onboarding,
  quickTask,
  settings: coreSettings,
  tasks,
  terminal,
  update,
  workItems,
  workspace: coreWorkspace,
  worktrees,
}
