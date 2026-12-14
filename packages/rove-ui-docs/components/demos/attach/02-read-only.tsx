import { AttachThumbs } from "@sma1lboy/rove-ui/attach.tsx"

export default function AttachReadOnly() {
  return (
    <AttachThumbs
      items={[
        { id: "a", name: "auth.test.ts" },
        { id: "b", name: "README" },
      ]}
    />
  )
}
