import { Chip } from "@sma1lboy/rove-ui/chip.tsx"

export default function ChipOwnColour() {
  return (
    <>
      <Chip className="bg-primary text-primary-foreground">new</Chip>
      <Chip plain className="text-muted-foreground">
        2 min ago
      </Chip>
    </>
  )
}
