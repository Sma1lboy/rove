import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { GlassButton } from "@sma1lboy/rove-ui/phone.tsx"
import { iconButton } from "@sma1lboy/rove-ui/recipes.ts"
import type { TaskRow } from "rove-bridge/protocol"
import { t, useLocale } from "../../i18n/index.ts"
import type { AppModel } from "../../model.ts"
import { useStore } from "../../store.ts"
import { type MenuItem, menu, openMenu } from "../../ui.ts"
import { spacesOf } from "../space-list.ts"
import { pinItems } from "./pin-menu.ts"
import { pins } from "./pins.ts"

export function PinButton(props: { model: AppModel; task: TaskRow; narrow?: boolean; also?: readonly MenuItem[] }) {
  const { model, task, narrow, also = [] } = props
  useLocale()
  useStore(spacesOf(model.client))
  const pinned = task.id in useStore(pins)
  if (pinItems(model, task).length === 0) return null
  const label = t("spaces.pin.menu")
  if (narrow)
    return (
      <GlassButton
        kind="spaces"
        label={label}
        onClick={() => menu.set({ x: 0, y: 0, items: [...also, ...pinItems(model, task)], fromKeyboard: true })}
      >
        <Icon name="more" size="lg" />
      </GlassButton>
    )
  return (
    <Button
      variant="row"
      className={iconButton({ on: pinned })}
      title={label}
      aria-label={label}
      aria-haspopup="menu"
      data-spaces-open=""
      onClick={(e) => openMenu(e, pinItems(model, task))}
    >
      <Icon name="more" size="md" />
    </Button>
  )
}
