import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Icon, type IconName } from "@sma1lboy/rove-ui/icon.tsx"
import { t } from "../i18n/index.ts"
import { FIND_HIT } from "../ui/controls/editor.ts"

export interface SourceTools {
  readonly canUndo: boolean
  readonly canRedo: boolean
  readonly undo: () => void
  readonly redo: () => void
  readonly find: () => void
}

export function EditorTools({ tools, reading = false }: { tools: SourceTools | null; reading?: boolean }) {
  const tool = (icon: IconName, label: string, off: boolean, run?: () => void) => (
    <Button variant="icon" className={FIND_HIT} aria-label={label} title={label} disabled={off} onClick={run}>
      <Icon name={icon} />
    </Button>
  )
  return (
    <span
      className="ml-auto hidden flex-none items-center gap-0.5 w-narrow:flex touch:flex"
      role="toolbar"
      aria-label={t("docs.edit")}
      onMouseDown={(e) => e.preventDefault()}
    >
      {!reading && tool("undo", t("rich.undo"), !tools?.canUndo, tools?.undo)}
      {!reading && tool("forward", t("rich.redo"), !tools?.canRedo, tools?.redo)}
      {tool("search", t("editor.findReplace"), !tools, tools?.find)}
    </span>
  )
}
