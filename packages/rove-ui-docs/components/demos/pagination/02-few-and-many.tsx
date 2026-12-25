import { Pagination } from "@sma1lboy/rove-ui/display/pagination.tsx"
import { useState } from "react"

export default function PaginationRangeDemo() {
  const [few, setFew] = useState(2)
  const [many, setMany] = useState(480)
  return (
    <div className="flex flex-col items-center gap-3">
      <Pagination label="Branches" page={few} pages={4} onPage={setFew} />
      <Pagination label="Commits" page={many} pages={1200} onPage={setMany} around={2} />
    </div>
  )
}
