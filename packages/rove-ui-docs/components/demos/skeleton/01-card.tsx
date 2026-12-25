import { Card, CardFooter, CardInset } from "@sma1lboy/rove-ui/display/card.tsx"
import { Skeleton, SkeletonText } from "@sma1lboy/rove-ui/display/skeleton.tsx"

export default function SkeletonCardDemo() {
  return (
    <div className="w-full max-w-xs rounded-overlay bg-canvas p-4">
      <Card aria-busy="true" aria-label="Loading">
        <CardInset plain>
          <Skeleton round="none" className="h-28 w-full" />
        </CardInset>
        <SkeletonText lines={3} />
        <CardFooter>
          <Skeleton round="pill" className="h-3 w-20" />
          <Skeleton round="pill" className="h-6 w-16" />
        </CardFooter>
      </Card>
    </div>
  )
}
