/** @jsxImportSource @opentui/react */

import { DEFAULT_TASK_VENDOR } from "@sma1lboy/rove-core/types/task.ts"
import { ALL_VENDORS, type VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { useState } from "react"
import { useT } from "../i18n"
import { useBindings } from "../lib/keymap"
import { type DialogContext, showDialog, useDialog, useDialogPaddingX } from "../ui/dialog"
import { ChipRow, DialogFooter, DialogHeader, DialogSection } from "../ui/dialog-parts"

export function ContinueEngineDialogView(props: {
  availableVendors: readonly VendorId[]
  defaultVendor: VendorId
  onSubmit: (vendor: VendorId) => void
  onCancel: () => void
}) {
  const dialog = useDialog()
  const t = useT()
  const padX = useDialogPaddingX()
  const vendors = props.availableVendors.length > 0 ? props.availableVendors : ALL_VENDORS
  const fallback = vendors.includes(props.defaultVendor) ? props.defaultVendor : (vendors[0] ?? DEFAULT_TASK_VENDOR)
  const [pick, setPick] = useState<VendorId>(fallback)

  function commit(picked: VendorId): void {
    props.onSubmit(picked)
    dialog.clear()
  }

  const cycle = (dir: 1 | -1) =>
    setPick((cur) => vendors[(vendors.indexOf(cur) + dir + vendors.length) % vendors.length] ?? cur)

  useBindings(() => ({
    bindings: [
      { key: "left", cmd: () => cycle(-1) },
      { key: "right", cmd: () => cycle(1) },
      { key: "h", cmd: () => cycle(-1) },
      { key: "l", cmd: () => cycle(1) },
      { key: "return", cmd: () => commit(pick) },
    ],
  }))

  return (
    <box paddingLeft={padX} paddingRight={padX} gap={0}>
      <DialogHeader
        title={t("terminal.engineExit.continueIn")}
        onClose={() => {
          props.onCancel()
          dialog.clear()
        }}
      />
      <box gap={1} paddingTop={1}>
        <DialogSection label={t("terminal.tab.engineLabel")} focused={true} hint="←/→">
          <ChipRow choices={vendors} selected={pick} onPick={(v) => commit(v)} />
        </DialogSection>
        <DialogFooter>{t("terminal.tab.chooseEngineHint")}</DialogFooter>
      </box>
    </box>
  )
}

function show(
  dialog: DialogContext,
  availableVendors: readonly VendorId[],
  defaultVendor: VendorId,
): Promise<VendorId | undefined> {
  return showDialog<VendorId>(dialog, (resolve) => (
    <ContinueEngineDialogView
      availableVendors={availableVendors}
      defaultVendor={defaultVendor}
      onSubmit={(v) => resolve(v)}
      onCancel={() => resolve(undefined)}
    />
  ))
}

export const ContinueEngineDialog = {
  show,
}
