import { Rating } from "@sma1lboy/rove-ui/forms/rating.tsx"
import { useState } from "react"

export default function RatingDemo() {
  const [value, setValue] = useState<number | null>(4)
  return <Rating label="How did this session go" value={value} onChange={setValue} clearable />
}
