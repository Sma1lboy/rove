"use client"
import { DEMOS } from "@/components/demos.generated"
import { CONTROL_THUMBS } from "./controls"
import { OVERLAY_THUMBS } from "./overlays"
import { REST_THUMBS } from "./rest"
import { ROW_THUMBS } from "./rows"

const THUMBS = { ...CONTROL_THUMBS, ...OVERLAY_THUMBS, ...ROW_THUMBS, ...REST_THUMBS }

export function Thumb({ name, className = "" }: { name: string; className?: string }) {
  const Demo = DEMOS[name]
  return (
    <div
      inert
      aria-hidden="true"
      className={`flex items-center justify-center overflow-hidden text-body text-foreground ${className}`}
    >
      {THUMBS[name] ?? (Demo && <Demo />)}
    </div>
  )
}
