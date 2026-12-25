import { Pagination } from "@sma1lboy/rove-ui/display/pagination.tsx"
import { useState } from "react"

export default function PaginationCompactDemo() {
  const [page, setPage] = useState(3)
  return <Pagination label="Sessions" page={page} pages={12} onPage={setPage} compact />
}
