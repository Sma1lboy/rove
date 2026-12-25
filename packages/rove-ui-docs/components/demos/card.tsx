import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { AvatarGroup } from "@sma1lboy/rove-ui/display/avatar.tsx"
import { Badge } from "@sma1lboy/rove-ui/display/badge.tsx"
import { Card, CardFooter, CardTitle } from "@sma1lboy/rove-ui/display/card.tsx"

export default function CardDemo() {
  return (
    <div className="w-full max-w-sm rounded-overlay bg-canvas p-4">
      <Card>
        <CardTitle title="Faster cold start" note="perf/cold-start · 3 files changed">
          <Badge tone="success" live>
            Running
          </Badge>
        </CardTitle>
        <p className="m-0 leading-body text-muted-foreground">
          Loads the theme before the first paint and moves the session list off the main thread.
        </p>
        <CardFooter>
          <AvatarGroup
            size="sm"
            label="Reviewers"
            people={[
              { name: "Ada Lovelace", tone: "primary" },
              { name: "Lin Chen", tone: "info" },
              { name: "Sam Ortiz", tone: "success" },
            ]}
          />
          <span className="flex items-center gap-1.5">
            <Button size="sm" tone="raised">
              Open
            </Button>
            <Button size="sm" tone="primary">
              Merge
            </Button>
          </span>
        </CardFooter>
      </Card>
    </div>
  )
}
