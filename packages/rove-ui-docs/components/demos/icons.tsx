import { Chevron } from "@sma1lboy/rove-ui/chevron.tsx"
import { Mark } from "@sma1lboy/rove-ui/glyph.tsx"

export default function IconsDemo() {
  return (
    <span className="inline-flex items-center gap-3 text-title">
      <Chevron />
      <Chevron right />
      <Mark is="check" />
      <Mark is="close" />
      <Mark is="more" />
      <Mark is="plus" />
      <Mark is="pin" />
      <Mark is="star" />
      <Mark is="clock" />
      <Mark is="retry" />
      <Mark is="file" />
    </span>
  )
}
