import { Avatar } from "@sma1lboy/rove-ui/display/avatar.tsx"

const SIZES = ["xs", "sm", "md", "lg", "xl"] as const

export default function AvatarSizesDemo() {
  return (
    <div className="flex flex-col items-center gap-4">
      <div className="flex items-end gap-3">
        {SIZES.map((size) => (
          <Avatar key={size} name="Sam Ortiz" size={size} tone="success" status="online" />
        ))}
      </div>
      <div className="flex items-end gap-3">
        {SIZES.map((size) => (
          <Avatar key={size} name="Build bot" size={size} square status="busy" />
        ))}
      </div>
    </div>
  )
}
