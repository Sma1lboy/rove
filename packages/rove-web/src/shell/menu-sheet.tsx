import { MenuSheet as Base } from "@sma1lboy/rove-ui/menu-sheet.tsx"
import { t } from "../i18n/index.ts"
import { type MenuState, menu } from "../ui.ts"

export const MenuSheet = ({ state }: { state: MenuState }) => (
  <Base state={state} onClose={() => menu.set(null)} moreLabel={t("menu.more")} cancelLabel={t("menu.cancel")} />
)
