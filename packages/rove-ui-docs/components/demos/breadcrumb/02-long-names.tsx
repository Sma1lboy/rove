import { Breadcrumb } from "@sma1lboy/rove-ui/display/breadcrumb.tsx"

const none = () => {}

export default function BreadcrumbLongDemo() {
  return (
    <div className="w-full max-w-xs">
      <Breadcrumb
        items={[
          { label: "工作区", onSelect: none },
          { label: "一个名字特别特别长的中文项目文件夹", onSelect: none },
          { label: "read-theme-before-first-paint-and-move-the-list.ts" },
        ]}
      />
    </div>
  )
}
