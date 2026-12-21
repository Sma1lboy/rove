import { en as automations } from "@sma1lboy/rove-core/i18n/messages/automations.ts"
import { en as common } from "@sma1lboy/rove-core/i18n/messages/common.ts"
import { en as doctor } from "@sma1lboy/rove-core/i18n/messages/doctor.ts"
import { en as files } from "@sma1lboy/rove-core/i18n/messages/files.ts"
import { en as help } from "@sma1lboy/rove-core/i18n/messages/help.ts"
import { en as kanban } from "@sma1lboy/rove-core/i18n/messages/kanban.ts"
import { en as keys } from "@sma1lboy/rove-core/i18n/messages/keys.ts"
import { en as newTask } from "@sma1lboy/rove-core/i18n/messages/newTask.ts"
import { en as onboarding } from "@sma1lboy/rove-core/i18n/messages/onboarding.ts"
import { en as quickTask } from "@sma1lboy/rove-core/i18n/messages/quickTask.ts"
import { en as coreSettings } from "@sma1lboy/rove-core/i18n/messages/settings.ts"
import { en as tasks } from "@sma1lboy/rove-core/i18n/messages/tasks.ts"
import { en as terminal } from "@sma1lboy/rove-core/i18n/messages/terminal.ts"
import { en as update } from "@sma1lboy/rove-core/i18n/messages/update.ts"
import { en as workItems } from "@sma1lboy/rove-core/i18n/messages/workItems.ts"
import { en as coreWorkspace } from "@sma1lboy/rove-core/i18n/messages/workspace.ts"
import { en as worktrees } from "@sma1lboy/rove-core/i18n/messages/worktrees.ts"
import { en as artifact } from "../artifact.ts"
import { en as bots } from "../bots.ts"
import { en as browserImport } from "../browser-import.ts"
import { en as chat } from "../chat.ts"
import { en as compare } from "../compare.ts"
import { en as context } from "../context.ts"
import { en as dialogs } from "../dialogs.ts"
import { en as guest } from "../guest.ts"
import { en as machines } from "../machines.ts"
import { en as mods } from "../mods.ts"
import { en as pairing } from "../pairing.ts"
import { en as panel } from "../panel.ts"
import { en as prompts } from "../prompts.ts"
import { en as rail } from "../rail.ts"
import { en as review } from "../review.ts"
import { en as runLog } from "../run-log.ts"
import { en as settings } from "../settings.ts"
import { en as snapshot } from "../snapshot.ts"
import { en as transcript } from "../transcript.ts"
import { en as usage } from "../usage.ts"
import { en as voice } from "../voice.ts"
import { en as workspace } from "../workspace.ts"

export const en = Object.assign(
  {},
  rail,
  workspace,
  dialogs,
  panel,
  settings,
  compare,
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
  snapshot,
) as typeof rail &
  typeof mods &
  typeof workspace &
  typeof dialogs &
  typeof panel &
  typeof settings &
  typeof compare &
  typeof prompts &
  typeof runLog &
  typeof usage &
  typeof transcript &
  typeof machines &
  typeof artifact &
  typeof review &
  typeof context &
  typeof voice &
  typeof pairing &
  typeof guest &
  typeof browserImport &
  typeof bots &
  typeof chat &
  typeof snapshot

export type WebCatalog = typeof en

export const tuiEn = {
  automations,
  common,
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
} as const

export type TuiCatalog = typeof tuiEn
export type CopyNamespace = keyof TuiCatalog
