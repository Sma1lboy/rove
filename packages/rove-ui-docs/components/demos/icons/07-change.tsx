import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { useState } from "react"

export default function IconsChange() {
  const [copied, setCopied] = useState(false)
  return (
    <Button onClick={() => setCopied(!copied)}>
      <Icon name={copied ? "check" : "copy"} />
      {copied ? "Copied" : "Copy branch name"}
    </Button>
  )
}
