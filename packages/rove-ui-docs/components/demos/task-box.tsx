import { TaskBox } from "@sma1lboy/rove-ui/task-box.tsx"

export default function TaskBoxDemo() {
  return (
    <ul className="m-0 flex list-none flex-col gap-1 pl-5">
      <li>
        <TaskBox done />
        Round half up
      </li>
      <li>
        <TaskBox done />
        Keep the customer's currency
      </li>
      <li>
        <TaskBox done={false} />
        Add a test for partial refunds
      </li>
    </ul>
  )
}
