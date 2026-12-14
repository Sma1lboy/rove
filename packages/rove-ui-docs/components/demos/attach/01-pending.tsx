import { AttachThumbs } from "@sma1lboy/rove-ui/attach.tsx"

export default function AttachPending() {
  return (
    <AttachThumbs
      items={[
        { id: "done", name: "schema.sql", size: 4096 },
        { id: "up", name: "recording.mov", pending: true },
      ]}
      onRemove={() => {}}
    />
  )
}
