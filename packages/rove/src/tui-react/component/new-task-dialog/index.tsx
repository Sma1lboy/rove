/** @jsxImportSource @opentui/react */

import type { NewTaskDialogOptions, NewTaskInput } from "../../../tui/component/new-task-dialog/state"
import { NewTaskDialogView } from "./dialog"

export type { NewTaskDialogOptions } from "../../../tui/component/new-task-dialog/state"

const FORM_WIDTH = 100

export interface NewTaskPageProps {
  readonly defaultRepo: string
  readonly savedRepos: readonly string[]
  readonly options?: NewTaskDialogOptions
  readonly focused: boolean
  readonly onDone: (value: NewTaskInput | undefined) => void
}

export function NewTaskPage(props: NewTaskPageProps) {
  const { options } = props
  return (
    <box flexGrow={1} paddingTop={1} alignItems="center" overflow="hidden">
      <box width={FORM_WIDTH} maxWidth="100%" flexGrow={1} flexShrink={1} overflow="hidden">
        <NewTaskDialogView
          defaultRepo={props.defaultRepo}
          savedRepos={props.savedRepos}
          defaultCloneParent={options?.defaultCloneParent}
          defaultVendor={options?.defaultVendor}
          availableVendors={options?.availableVendors}
          discoverAdoptable={options?.discoverAdoptable}
          mainRepos={options?.mainRepos}
          initialBaseRef={options?.initialBaseRef}
          recallPick={options?.recallPick}
          focused={props.focused}
          onSubmit={(value) => props.onDone(value)}
          onCancel={() => props.onDone(undefined)}
        />
      </box>
    </box>
  )
}
