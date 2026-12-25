import { Breadcrumb } from "@sma1lboy/rove-ui/display/breadcrumb.tsx"

const none = () => {}

export default function BreadcrumbShortDemo() {
  return (
    <Breadcrumb
      items={[
        { label: "Settings", onSelect: none },
        { label: "Engines", onSelect: none },
        { label: "Claude Code" },
      ]}
    />
  )
}
