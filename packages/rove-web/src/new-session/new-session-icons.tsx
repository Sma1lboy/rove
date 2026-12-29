import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { CLIP } from "@sma1lboy/rove-ui/popover-recipes.ts"

export const FolderIcon = () => <Icon name="folder" narrow="lg" />

export const BranchIcon = () => <Icon name="git-branch" narrow="lg" />

export const WorktreeIcon = () => <Icon name="git-fork" narrow="lg" />

export const branchLabel = (name: string) => (
  <>
    <BranchIcon />
    <span className={CLIP}>{name}</span>
  </>
)
