import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { errorText } from "@sma1lboy/rove-ui/dialog.tsx"
import { useRef } from "react"
import { t } from "../../i18n/index.ts"
import { readIconFile } from "../../sessions/engine-icons.ts"
import { toast } from "../../ui.ts"
import { EngineIcon, type EngineIconData } from "../../ui/brand/engine-icon.tsx"

export function IconPicker(props: {
  id: string
  icon: EngineIconData | undefined
  setIcon: (id: string, image: string) => Promise<unknown>
}) {
  const input = useRef<HTMLInputElement>(null)
  const save = (image: string) => {
    void props.setIcon(props.id, image).catch(() => {})
  }
  const pick = (file: File | undefined) =>
    file &&
    void readIconFile(file)
      .then(save)
      .catch((err) => toast(errorText(err), "error"))
  return (
    <>
      {props.icon?.image ? <EngineIcon icon={props.icon} /> : null}
      <Button variant="link" onClick={() => input.current?.click()}>
        {t("settings.engines.icon")}
      </Button>
      <input ref={input} type="file" accept="image/*" hidden onChange={(ev) => pick(ev.target.files?.[0])} />
      {props.icon?.image ? (
        <Button variant="link" onClick={() => save("")}>
          {t("settings.engines.iconReset")}
        </Button>
      ) : null}
    </>
  )
}
