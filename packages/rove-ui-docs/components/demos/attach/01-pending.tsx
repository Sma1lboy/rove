import { AttachThumbs } from "@sma1lboy/rove-ui/attach.tsx"

export default function AttachPending() {
  return (
    <div className="rounded-panel border-hairline border-border/60 bg-panel p-edge-2">
      <AttachThumbs
        items={[
          { id: "done", name: "schema.sql", size: 4096 },
          { id: "up", name: "recording.mov", pending: true },
        ]}
        onRemove={() => {}}
      />
    </div>
  )
}
