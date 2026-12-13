import { Chip } from "@sma1lboy/rove-ui/chip.tsx"

export default function ChipDemo() {
  return (
    <>
      <Chip>main</Chip>
      <Chip tone="primary">claude</Chip>
      <Chip tone="success">merged</Chip>
      <Chip tone="warning">behind 3</Chip>
      <Chip tone="danger">conflict</Chip>
    </>
  )
}
