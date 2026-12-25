import { Chevron } from "@sma1lboy/rove-ui/chevron.tsx"
import { Mark } from "@sma1lboy/rove-ui/glyph.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"

export default function IconsDemo() {
  return (
    <ul className="m-0 flex w-full max-w-xs list-none flex-col gap-0.5 rounded-panel border border-border/60 bg-panel p-2.5">
      <li className="flex items-center gap-2 rounded-item bg-selected px-2.5 py-2">
        <Icon name="git-branch" className="text-muted-foreground" />
        <span className="flex-1">main</span>
        <Mark is="check" />
      </li>
      <li className="flex items-center gap-2 rounded-item px-2.5 py-2">
        <Icon name="git-branch" className="text-muted-foreground" />
        develop
      </li>
      <li className="flex items-center gap-2 rounded-item px-2.5 py-2 text-muted-foreground">
        <Icon name="folder" />
        <span className="flex-1">Other folders</span>
        <Chevron right />
      </li>
    </ul>
  )
}
