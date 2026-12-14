import { Mark } from "@sma1lboy/rove-ui/glyph.tsx"

export default function IconsColour() {
  return (
    <span className="inline-flex items-center gap-3 text-title">
      <Mark is="check" className="text-success" />
      <Mark is="alert" className="text-warning" />
      <Mark is="close" className="text-destructive" />
      <Mark is="star" className="text-primary" />
    </span>
  )
}
