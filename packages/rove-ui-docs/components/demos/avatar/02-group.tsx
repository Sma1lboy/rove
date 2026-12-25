import { AvatarGroup } from "@sma1lboy/rove-ui/display/avatar.tsx"

const PEOPLE = [
  { name: "Ada Lovelace", tone: "primary" },
  { name: "Lin Chen", tone: "info" },
  { name: "Sam Ortiz", tone: "success" },
  { name: "Mo Farah", tone: "warning" },
  { name: "Grace Hopper", tone: "danger" },
  { name: "Alan Kay" },
] as const

export default function AvatarGroupDemo() {
  return (
    <div className="flex flex-col items-center gap-4">
      <AvatarGroup label="On this session" people={PEOPLE} max={4} />
      <AvatarGroup label="On this session" people={PEOPLE.slice(0, 3)} size="lg" />
      <AvatarGroup label="On this session" people={PEOPLE} max={6} size="xs" />
    </div>
  )
}
