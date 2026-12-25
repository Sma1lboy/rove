import { Alert } from "@sma1lboy/rove-ui/display/alert.tsx"

export default function AlertToneDemo() {
  return (
    <div className="flex w-full max-w-md flex-col gap-2">
      <Alert title="Sessions keep running when you close this tab" />
      <Alert tone="info" title="A new version is ready">
        Restart Rove to get it.
      </Alert>
      <Alert tone="success" title="Merged into main" />
      <Alert tone="warning" title="Two files have conflicts" />
      <Alert tone="danger" title="The push was rejected">
        Someone pushed to this branch first. Pull, then push again.
      </Alert>
    </div>
  )
}
