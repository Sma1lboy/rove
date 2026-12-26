/** @jsxImportSource @opentui/react */

import { TextAttributes } from "@opentui/core"
import { listLocalBranches } from "@sma1lboy/rove-core/worktree/git-snapshot.ts"
import { useMemo, useState } from "react"
import {
  type PickerWindow,
  clampCursor,
  filterBranches,
  pickerVisibleRows,
  stripNewlines,
  windowAround,
} from "../../tui/component/new-task-dialog/state"
import { useTheme } from "../context/theme"
import { useT } from "../i18n"
import { useBindings } from "../lib/keymap"
import { useTerminalSize } from "../lib/use-terminal-size"
import { type DialogContext, showDialog, useDialog, useDialogPaddingX } from "../ui/dialog"
import { DialogField, DialogSection } from "../ui/dialog-parts"
import { INPUT_SCROLL } from "../ui/input-scroll"
import { PickerList } from "./new-task-dialog/picker-list"

export function BranchPickerDialogView(props: {
  currentBranch: string
  repo: string
  host?: string
  error?: string
  onSubmit: (value: string) => void
  onCancel: () => void
}) {
  const dialog = useDialog()
  const { theme } = useTheme()
  const t = useT()
  const padX = useDialogPaddingX()

  const [value, setValue] = useState(props.currentBranch)
  const [cursor, setCursor] = useState(-1)

  const branches = useMemo(() => (props.host ? [] : listLocalBranches(props.repo)), [props.repo, props.host])
  const filtered = useMemo(() => filterBranches(branches, value), [branches, value])
  const window: PickerWindow = windowAround(filtered, cursor, pickerVisibleRows(useTerminalSize().height))

  function move(delta: 1 | -1): void {
    if (filtered.length === 0) return
    setCursor((c) => clampCursor(c + delta, filtered.length))
  }

  function commit(name: string): void {
    const next = name.trim()
    if (!next) return
    props.onSubmit(next)
    dialog.clear()
  }

  const rows = window.items.map((name, i) => ({
    key: `${window.start + i}:${name}`,
    body: name,
    accent: value.trim() === name,
  }))

  useBindings(() => ({
    bindings: [
      { key: "up", cmd: () => move(-1) },
      { key: "down", cmd: () => move(1) },
    ],
  }))

  return (
    <box paddingLeft={padX} paddingRight={padX} gap={1}>
      <box flexDirection="row" justifyContent="space-between">
        <text attributes={TextAttributes.BOLD} fg={theme.text}>
          {t("tasks.reBranch.title")}
        </text>
        <text fg={theme.textMuted} onMouseUp={() => props.onCancel()}>
          esc
        </text>
      </box>
      <DialogSection label={t("tasks.reBranch.fieldLabel")} focused={true}>
        <DialogField focused={true}>
          <input
            {...INPUT_SCROLL}
            value={value}
            placeholder={props.currentBranch}
            focused={true}
            onInput={(v: string) => {
              setValue(stripNewlines(v))
              setCursor(-1)
            }}
            onSubmit={() => commit(filtered[cursor] ?? value)}
          />
        </DialogField>
      </DialogSection>
      {props.error ? (
        <text fg={theme.error} wrapMode="word">
          ※ {props.error}
        </text>
      ) : null}
      {filtered.length === 0 ? (
        <box gap={0} paddingBottom={1}>
          <text fg={theme.textMuted} wrapMode="none">
            {props.host
              ? t("tasks.reBranch.hintThere", { host: props.host })
              : t(branches.length === 0 ? "tasks.reBranch.hintNoBranches" : "tasks.reBranch.hintNoMatch")}
          </text>
        </box>
      ) : (
        <PickerList
          window={window}
          cursor={cursor}
          rows={rows}
          onPick={(absoluteIndex) => commit(filtered[absoluteIndex] ?? value)}
          paddingBottom={1}
        />
      )}
      <box paddingBottom={1}>
        <text fg={theme.textMuted}>{t("tasks.reBranch.footer")}</text>
      </box>
    </box>
  )
}

function show(
  dialog: DialogContext,
  opts: { currentBranch: string; repo: string; host?: string; error?: string },
): Promise<string | undefined> {
  return showDialog<string>(dialog, (resolve) => (
    <BranchPickerDialogView
      currentBranch={opts.currentBranch}
      repo={opts.repo}
      host={opts.host}
      error={opts.error}
      onSubmit={(v) => resolve(v)}
      onCancel={() => resolve(undefined)}
    />
  ))
}

export const BranchPickerDialog = {
  show,
}
