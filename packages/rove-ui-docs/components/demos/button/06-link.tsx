import { Button } from "@sma1lboy/rove-ui/button.tsx"

export default function ButtonLink() {
  return (
    <p className="m-0 max-w-xs text-center text-muted-foreground">
      This worktree has 3 files you have not committed. <Button variant="link">See the files</Button> or{" "}
      <Button variant="linkDanger">throw them away</Button>.
    </p>
  )
}
