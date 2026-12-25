import { Avatar } from "@sma1lboy/rove-ui/display/avatar.tsx"

export default function AvatarFallbackDemo() {
  return (
    <div className="flex items-center gap-3">
      <Avatar name="Ada Lovelace" src="/missing.png" size="lg" />
      <Avatar name="madonna" size="lg" />
      <Avatar name="王小明" size="lg" />
      <Avatar name="Jean-Luc Picard" size="lg" status="offline" statusLabel="offline since Monday" />
    </div>
  )
}
