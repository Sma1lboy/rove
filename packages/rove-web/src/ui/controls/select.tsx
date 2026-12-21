import { Select as Base } from "@sma1lboy/rove-ui/select.tsx"
import type { ComponentProps } from "react"
import { isNarrow } from "../../shell/layout.ts"
import { menu } from "../../ui.ts"

export const Select = <T extends string | number>(
  props: Omit<ComponentProps<typeof Base<T>>, "openMenu" | "narrow">,
) => <Base {...props} openMenu={menu.set} narrow={isNarrow} />
