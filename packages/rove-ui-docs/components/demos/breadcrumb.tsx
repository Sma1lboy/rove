import { Breadcrumb } from "@sma1lboy/rove-ui/display/breadcrumb.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"

const none = () => {}

export default function BreadcrumbDemo() {
  return (
    <Breadcrumb
      label="File path"
      items={[
        { label: "rove", icon: <Icon name="folder" />, onSelect: none },
        { label: "packages", onSelect: none },
        { label: "rove-ui", onSelect: none },
        { label: "src", onSelect: none },
        { label: "display", onSelect: none },
        { label: "breadcrumb.tsx", icon: <Icon name="file" /> },
      ]}
    />
  )
}
