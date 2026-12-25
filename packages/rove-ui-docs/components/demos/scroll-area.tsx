import { ScrollArea } from "@sma1lboy/rove-ui/display/scroll-area.tsx"

const TAGS = Array.from({ length: 40 }, (_, i) => `v1.4.${40 - i}`)

export default function ScrollAreaDemo() {
  return (
    <ScrollArea label="Releases" className="h-56 w-full max-w-56 rounded-overlay bg-canvas" contentClassName="p-2">
      <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
        {TAGS.map((tag) => (
          <li key={tag} className="rounded-item px-2.5 py-1.5 font-mono text-meta hover:bg-accent">
            {tag}
          </li>
        ))}
      </ul>
    </ScrollArea>
  )
}
