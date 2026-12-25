import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Segmented } from "@sma1lboy/rove-ui/segmented.tsx"
import { useState } from "react"
import { BotAvatar, BotPat } from "../bot-avatar.tsx"
import { BotHello } from "../bots/bot-hello.tsx"
import { BotLookPicker } from "../bots/bot-look.tsx"
import type { BotLook, BotPose } from "../bots/bots.ts"
import { BOT_AVATAR_INLINE, BOT_AVATAR_ROW } from "../ui/chat/bot.ts"
import { Named, Tile } from "./tile.tsx"

const POSES: readonly BotPose[] = ["idle", "working", "waiting", "done", "failed", "asleep"]
const LISTED = Array.from({ length: 30 }, (_, i) => ({ repo: `/bots/listed-${i}` }))
const OWN =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 8 8'%3E%3Ccircle cx='4' cy='4' r='4' fill='%23b8502f'/%3E%3C/svg%3E"

export function BotTiles() {
  const [action, setAction] = useState<BotPose>("idle")
  const [look, setLook] = useState<BotLook | null>(null)
  const [hello, setHello] = useState(0)
  return (
    <>
      <Tile name="BotAvatar, BotPat" from="bot-avatar.tsx" wide>
        <div className="flex w-full flex-col gap-2.5">
          <Segmented
            label="What the bot is doing"
            value={action}
            picks={POSES.map((value) => ({ value, label: value }))}
            onPick={(value) => setAction(value as BotPose)}
          />
          <div className="flex flex-wrap items-end gap-5">
            <Named name="from its id">
              <BotAvatar task={{ repo: "/bots/alfred" }} action={action} className="size-20" face={{ images: {} }} />
            </Named>
            <Named name="follows the pointer">
              <BotAvatar
                task={{ repo: "/bots/yuzu" }}
                action={action}
                className="size-20"
                face={{ images: {} }}
                followEyes
              />
            </Named>
            <Named name="its own look (pick below)">
              <BotAvatar
                task={{ repo: "/bots/alfred" }}
                action={action}
                className="size-20"
                face={{ images: {}, look: look ?? { character: "nexo" } }}
                followEyes
              />
            </Named>
            <Named name="a look saved before plush">
              <BotAvatar
                task={{ repo: "/bots/old" }}
                action={action}
                className="size-20"
                face={{ images: {}, look: { hair: "pony", color: "#ec7aa5", acc: ["crown"] } }}
              />
            </Named>
            <Named name="its own picture">
              <BotAvatar
                task={{ repo: "/bots/photo" }}
                action={action}
                className="size-20"
                face={{ images: { idle: OWN } }}
              />
            </Named>
            <Named name="pat it">
              <BotPat>
                <BotAvatar task={{ repo: "/bots/yuzu" }} action={action} className="size-20" face={{ images: {} }} />
              </BotPat>
            </Named>
            <Named name="in a line of text">
              <BotAvatar task={{ repo: "/bots/yuzu" }} className={BOT_AVATAR_INLINE} still />
            </Named>
          </div>
          <div className="flex flex-wrap gap-2" data-bot-list="">
            {LISTED.map((task) => (
              <BotAvatar key={task.repo} task={task} action={action} className={BOT_AVATAR_ROW} />
            ))}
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
