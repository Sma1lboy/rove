import { CardHead } from "@sma1lboy/rove-ui/card-head.tsx"
import { IconBrandGithub } from "@tabler/icons-react"

export default function CardHeadMark() {
  return (
    <div className="w-full max-w-md rounded-md border border-border bg-card p-3">
      <CardHead
        mark={<IconBrandGithub className="size-5 flex-none" aria-hidden="true" />}
        name="GitHub"
        note="Clone, push and open pull requests from any session."
      />
    </div>
  )
}
