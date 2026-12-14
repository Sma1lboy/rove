import { Mark } from "@sma1lboy/rove-ui/glyph.tsx"

export default function IconsSize() {
  return (
    <>
      <span className="inline-flex items-center gap-1 text-meta">
        <Mark is="check" /> meta
      </span>
      <span className="inline-flex items-center gap-1 text-body">
        <Mark is="check" /> body
      </span>
      <span className="inline-flex items-center gap-1 text-title">
        <Mark is="check" /> title
      </span>
    </>
  )
}
