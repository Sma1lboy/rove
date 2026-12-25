import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Avatar } from "@sma1lboy/rove-ui/display/avatar.tsx"
import { Skeleton, SkeletonText } from "@sma1lboy/rove-ui/display/skeleton.tsx"
import { useState } from "react"

export default function SkeletonSwapDemo() {
  const [ready, setReady] = useState(false)
  return (
    <div className="flex w-full max-w-xs flex-col gap-4">
      <div aria-busy={!ready} className="flex min-h-10 items-start gap-2.5">
        {ready ? (
          <>
            <Avatar name="Ada Lovelace" tone="primary" />
            <span className="flex min-w-0 flex-col motion-safe:animate-fade-in">
              <span className="font-medium">Ada Lovelace</span>
              <span className="text-meta text-muted-foreground">Reviewing the login redirect</span>
            </span>
          </>
        ) : (
          <>
            <Skeleton circle className="size-8" />
            <SkeletonText lines={2} />
          </>
        )}
      </div>
      <Button className="self-start" onClick={() => setReady(!ready)}>
        {ready ? "Load again" : "Finish loading"}
      </Button>
    </div>
  )
}
