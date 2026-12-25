import { Rating } from "@sma1lboy/rove-ui/forms/rating.tsx"

export default function RatingReadOnly() {
  return (
    <div className="flex flex-col gap-2">
      <Rating label="Average from 214 sessions" value={4.3} size="sm" showValue />
      <Rating label="Average from 12 sessions" value={2.5} size="sm" showValue />
      <Rating label="Not rated" value={null} size="sm" showValue />
      <Rating label="Rating is off" value={3} onChange={() => {}} size="sm" disabled />
    </div>
  )
}
