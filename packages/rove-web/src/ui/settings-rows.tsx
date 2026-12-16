import { Choice as BaseChoice, TextRow as BaseTextRow } from "@sma1lboy/rove-ui/settings-rows.tsx"
import type { ComponentProps } from "react"
import { useNarrow } from "../shell/layout.ts"
import { menu } from "../ui.ts"

export { fitsJoined, Group, IntRow, type Pick, ReadOnlyRow, Row, Toggle } from "@sma1lboy/rove-ui/settings-rows.tsx"

export const Choice = <T extends string | number>(
  props: Omit<ComponentProps<typeof BaseChoice<T>>, "narrow" | "openMenu">,
) => <BaseChoice {...props} narrow={useNarrow()} openMenu={menu.set} />

export const TextRow = (props: Omit<ComponentProps<typeof BaseTextRow>, "openMenu">) => (
  <BaseTextRow {...props} openMenu={menu.set} />
)
