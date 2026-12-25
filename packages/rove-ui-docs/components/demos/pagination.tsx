import { Pagination } from "@sma1lboy/rove-ui/display/pagination.tsx"
import { useState } from "react"

export default function PaginationDemo() {
  const [page, setPage] = useState(1)
  return <Pagination label="Sessions" page={page} pages={12} onPage={setPage} />
}
