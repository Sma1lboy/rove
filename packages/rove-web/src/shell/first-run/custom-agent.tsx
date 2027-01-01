import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ACTIONS, DIALOG_BODY, INPUT } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { useRef, useState } from "react"
import { BridgeRequestError } from "../../bridge.ts"
import { t } from "../../i18n/index.ts"
import type { AppModel } from "../../model.ts"
import { engineIconsChanged, readIconFile } from "../../sessions/engine-icons.ts"
import { closeDialog, closeDialogWithoutRestore, dialog } from "../../ui.ts"
import { EngineIcon } from "../../ui/brand/engine-icon.tsx"
import { DialogShell } from "../../ui/controls/dialogs.tsx"
import { FIELD, FIELD_LABEL } from "../../ui/controls/form.ts"
import { FR_CUSTOM_ICON } from "../../ui/pages/first-run.ts"

const said = (err: unknown): string =>
  err instanceof BridgeRequestError && err.code === "NO_PROGRAM"
    ? t("firstRun.customMissing", { program: String(err.detail?.program ?? "") })
    : err instanceof Error
      ? err.message
      : String(err)

const firstWord = (command: string): string =>
  (
    command
      .trim()
      .match(/^"([^"]+)"|^'([^']+)'|^(\S+)/)
      ?.slice(1)
      .find(Boolean) ?? ""
  )
    .split(/[\\/]/)
    .at(-1)
    ?.replace(/\.[a-z0-9]+$/i, "") ?? ""

function CustomAgentDialog({
  model,
  onAdded,
  back,
}: { model: AppModel; onAdded: (id: string) => void; back?: () => void }) {
  const close = () => {
    closeDialog()
    back?.()
  }
  const [command, setCommand] = useState("")
  const [name, setName] = useState("")
  const [image, setImage] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const file = useRef<HTMLInputElement>(null)
  const shown = name.trim() || firstWord(command)
  const add = async () => {
    setBusy(true)
    setError(null)
    try {
      /* act-ok: 3 form has busy */
      const reply = await model.client.request<{ id?: string }>("engine.add", {
        command: command.trim(),
        ...(name.trim() ? { name: name.trim() } : {}),
        ...(image ? { image } : {}),
      })
      engineIconsChanged()
      if (reply?.id) closeDialogWithoutRestore()
      else closeDialog()
      back?.()
      if (reply?.id) onAdded(reply.id)
    } catch (err) {
      setError(said(err))
    } finally {
      setBusy(false)
    }
  }
  const pick = (picked: File | undefined) =>
    picked &&
    void readIconFile(picked)
      .then(setImage)
      .catch((err: unknown) => setError(said(err)))
  return (
    <DialogShell title={t("firstRun.customTitle")} onClose={busy ? () => {} : close}>
      <form
        className={DIALOG_BODY}
        data-field="custom-agent"
        onSubmit={(e) => {
          e.preventDefault()
          if (!busy && command.trim()) void add()
        }}
      >
        <label className={FIELD}>
          <span className={FIELD_LABEL}>{t("firstRun.customCommand")}</span>
          <input
            className={INPUT}
            // biome-ignore lint/a11y/noAutofocus: the dialog's first field
            autoFocus
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            placeholder={t("firstRun.customCommandHint")}
            value={command}
            onChange={(e) => {
              setCommand(e.target.value)
              setError(null)
            }}
          />
        </label>
        <label className={FIELD}>
          <span className={FIELD_LABEL}>{t("firstRun.customName")}</span>
          <input
            className={INPUT}
            spellCheck={false}
            placeholder={firstWord(command)}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <div className={FIELD}>
          <span className={FIELD_LABEL}>{t("firstRun.customIcon")}</span>
          <div className={FR_CUSTOM_ICON}>
            <EngineIcon
              icon={image ? { viewBox: "0 0 14 14", paths: [], image } : undefined}
              seed={shown || "?"}
              large
            />
            <Button variant="link" onClick={() => file.current?.click()}>
              {t(image ? "firstRun.customIconOther" : "firstRun.customIconPick")}
            </Button>
            {image && (
              <Button variant="link" onClick={() => setImage("")}>
                {t("firstRun.customIconNone")}
              </Button>
            )}
            <input ref={file} type="file" accept="image/*" hidden onChange={(e) => pick(e.target.files?.[0])} />
          </div>
        </div>
        <ErrorLine>{error}</ErrorLine>
        <div className={ACTIONS}>
          <Button onClick={close} disabled={busy}>
            {t("dialog.cancel")}
          </Button>
          <Button type="submit" tone="primary" busy={busy} disabled={!command.trim()}>
            {t("firstRun.customAdd")}
          </Button>
        </div>
      </form>
    </DialogShell>
  )
}

export function addCustomAgent(model: AppModel, onAdded: (id: string) => void, back?: () => void): void {
  dialog.set(<CustomAgentDialog model={model} onAdded={onAdded} back={back} />)
}
