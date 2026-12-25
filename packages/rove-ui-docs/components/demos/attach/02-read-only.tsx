import { AttachThumbs } from "@sma1lboy/rove-ui/attach.tsx"

export default function AttachReadOnly() {
  return (
    <div className="rounded-panel border-hairline border-border/60 bg-panel p-edge-2">
      <AttachThumbs
        items={[
          { id: "a", name: "auth.test.ts" },
          { id: "b", name: "README" },
        ]}
      />
    </div>
  )
}
