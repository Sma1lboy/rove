import { Button } from "@sma1lboy/rove-ui/button.tsx"

const SIZES = [
  ["sm", "Small", "24px"],
  ["md", "Medium", "28px"],
  ["lg", "Large", "32px"],
  ["xl", "Extra large", "40px"],
] as const

export default function ButtonSize() {
  return (
    <ul className="m-0 flex list-none flex-wrap items-end justify-center gap-x-5 gap-y-6 p-0">
      {SIZES.map(([size, label, height]) => (
        <li key={size} className="flex flex-col items-center gap-2.5">
          <Button size={size}>{label}</Button>
          <span className="font-mono text-meta text-subtle-foreground">
            {size} {height}
          </span>
        </li>
      ))}
    </ul>
  )
}
