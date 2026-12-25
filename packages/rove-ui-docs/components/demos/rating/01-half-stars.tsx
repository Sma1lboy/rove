import { Rating } from "@sma1lboy/rove-ui/forms/rating.tsx"
import { useState } from "react"

export default function RatingHalfStars() {
  const [value, setValue] = useState<number | null>(3.5)
  return (
    <div className="flex flex-col items-start gap-3">
      <Rating label="Answer quality" value={value} onChange={setValue} half showValue />
      <Rating label="Rating is off" value={3} onChange={() => {}} disabled />
    </div>
  )
}
