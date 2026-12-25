import { Skeleton, SkeletonText } from "@sma1lboy/rove-ui/display/skeleton.tsx"

export default function SkeletonDemo() {
  return (
    <div aria-busy="true" aria-label="Loading sessions" className="flex w-full max-w-xs flex-col gap-4">
      {[0, 1].map((row) => (
        <div key={row} className="flex items-start gap-2.5">
          <Skeleton circle className="size-8" />
          <SkeletonText lines={2} />
        </div>
      ))}
    </div>
  )
}
