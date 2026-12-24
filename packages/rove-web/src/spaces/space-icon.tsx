import type { SpaceInfo } from "@sma1lboy/rove-mod-sdk/contract"
import { Icon, type IconSize, isIconName } from "@sma1lboy/rove-ui/icon.tsx"

const SIZES: Partial<Record<IconSize, string>> = { md: "size-4", lg: "size-5.5" }

export function SpaceIcon({ icon, size = "md" }: { icon: SpaceInfo["icon"]; size?: "md" | "lg" }) {
  if (icon && "svg" in icon) {
    const mask = `url("data:image/svg+xml,${encodeURIComponent(icon.svg)}") center / contain no-repeat`
    return <span aria-hidden className={`inline-block flex-none bg-current ${SIZES[size]}`} style={{ mask }} />
  }
  return <Icon name={icon && isIconName(icon.name) ? icon.name : "planet"} size={size} />
}
