import { Accordion } from "@sma1lboy/rove-ui/display/accordion.tsx"
import { Badge } from "@sma1lboy/rove-ui/display/badge.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"

export default function AccordionMultipleDemo() {
  return (
    <div className="w-full max-w-sm">
      <Accordion
        multiple
        defaultValue={["checks", "review"]}
        items={[
          {
            id: "checks",
            icon: <Icon name="list-check" size="md" />,
            title: "Checks",
            note: "240 passed, 1 failed",
            content: <Badge tone="danger">unit-gate failed on src/main.tsx</Badge>,
          },
          {
            id: "review",
            icon: <Icon name="eye" size="md" />,
            title: "Review",
            note: "Waiting for Ada",
            content: "One reviewer has to approve before this can merge.",
          },
          {
            id: "deploy",
            icon: <Icon name="rocket" size="md" />,
            title: "Deploy",
            note: "Not available until it merges",
            disabled: true,
            content: null,
          },
        ]}
      />
    </div>
  )
}
