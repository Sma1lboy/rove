import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { useRef } from "react"
import { t } from "../../i18n/index.ts"
import type { AppModel } from "../../model.ts"
import { engineIconsChanged, readIconFile } from "../../sessions/engine-icons.ts"
import { dialog, toast } from "../../ui.ts"
import { TextDialog } from "../../ui/controls/dialogs.tsx"

const said = (err: unknown): string => (err instanceof Error ? err.message : String(err))

export function addCustomAgent(model: AppModel, onAdded: (id: string) => void): void {
  const command = (name: string) =>
    dialog.set(
      <TextDialog
        title={t("firstRun.customCommand", { name })}
        placeholder={t("firstRun.customCommandHint")}
        submitLabel={t("firstRun.customAdd")}
        onSubmit={async (line) => {
          const reply = await model.client.request<{ id?: string }>("engine.add", { name, command: line })
          engineIconsChanged()
          if (reply?.id) onAdded(reply.id)
        }}
      />,
    )
  dialog.set(
    <TextDialog
      title={t("firstRun.customName")}
      submitLabel={t("firstRun.customNext")}
      onSubmit={async (name) => {
        setTimeout(() => command(name), 0)
      }}
    />,
  )
}

export function CustomIcon({ model, id }: { model: AppModel; id: string }) {
  const input = useRef<HTMLInputElement>(null)
  const pick = (file: File | undefined) =>
    file &&
    void readIconFile(file)
      /* act-ok: 3 the icon in the row changes when the save lands */
      .then((image) => model.client.request("engine.setIcon", { id, image }))
      .then(engineIconsChanged)
      .catch((err: unknown) => toast(said(err), "error"))
  return (
    <>
      <Button variant="link" data-field="first-run-icon" onClick={() => input.current?.click()}>
        {t("firstRun.customIcon")}
      </Button>
      <input ref={input} type="file" accept="image/*" hidden onChange={(ev) => pick(ev.target.files?.[0])} />
    </>
  )
}
