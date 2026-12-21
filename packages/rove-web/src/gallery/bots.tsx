import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Segmented } from "@sma1lboy/rove-ui/segmented.tsx"
import { useState } from "react"
import { BotAvatar, BotPat } from "../bot-avatar.tsx"
import { BotHello } from "../bots/bot-hello.tsx"
import { BotLookPicker } from "../bots/bot-look.tsx"
import type { BotAction, BotLook } from "../bots/bots.ts"
import { Named, Tile } from "./tile.tsx"

const ACTIONS: readonly BotAction[] = ["idle", "working", "waiting", "done"]

export function BotTiles() {
  const [action, setAction] = useState<BotAction>("idle")
  const [look, setLook] = useState<BotLook | null>(null)
  const [hello, setHello] = useState(0)
  return (
    <>
      <Tile name="BotAvatar, BotPat" from="bot-avatar.tsx" wide>
        <div className="flex w-full flex-col gap-2.5">
          <Segmented
            label="What the bot is doing"
            value={action}
            picks={ACTIONS.map((value) => ({ value, label: value }))}
            onPick={(value) => setAction(value as BotAction)}
          />
          <div className="flex flex-wrap items-end gap-5">
            <Named name="built-in 1">
              <BotAvatar
                task={{ repo: "/bots/alfred", id: "g-1" }}
                action={action}
                className="size-20"
                face={{ images: {} }}
              />
            </Named>
            <Named name="built-in 2">
              <BotAvatar
                task={{ repo: "/bots/yuzu", id: "g-2" }}
                action={action}
                className="size-20"
                face={{ images: {} }}
              />
            </Named>
            <Named name="follows the pointer">
              <BotAvatar
                task={{ repo: "/bots/alfred", id: "g-1" }}
                action={action}
                className="size-20"
                face={{ images: {} }}
                followEyes
              />
            </Named>
            <Named name="its own look (pick below)">
              <BotAvatar
                task={{ repo: "/bots/alfred", id: "g-3" }}
                action={action}
                className="size-20"
                face={{ images: {}, look: look ?? { hair: "helmet" } }}
                followEyes
              />
            </Named>
            <Named name="pat it">
              <BotPat>
                <BotAvatar
                  task={{ repo: "/bots/yuzu", id: "g-2" }}
                  action={action}
                  className="size-20"
                  face={{ images: {} }}
                />
              </BotPat>
            </Named>
            <Named name="not loaded yet">
              <BotAvatar task={{ repo: "/bots/new", id: "g-4" }} action={action} className="size-20" />
            </Named>
          </div>
        </div>
      </Tile>
      <Tile name="BotLookPicker" from="bot-look.tsx">
        <BotLookPicker look={look} onChange={setLook} />
      </Tile>
      <Tile name="BotHello" from="bot-hello.tsx">
        <div className="flex w-full flex-col gap-2">
          <Button className="self-start" onClick={() => setHello(hello + 1)}>
            Type it again
          </Button>
          <BotHello key={hello} name="Mochi Bot" typed={hello > 0} />
        </div>
      </Tile>
    </>
  )
}
