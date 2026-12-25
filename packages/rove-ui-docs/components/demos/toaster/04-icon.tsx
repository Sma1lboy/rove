import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { Toaster, showToast } from "@sma1lboy/rove-ui/toaster.tsx"

export default function ToasterIcon() {
  return (
    <>
      <Button
        onClick={() =>
          showToast(
            { id: Date.now(), tone: "info", text: "fix/refund-rounding merged into main" },
            { icon: <Icon name="git-merge" size="md" /> },
          )
        }
      >
        With your own icon
      </Button>
      <Toaster />
    </>
  )
}
