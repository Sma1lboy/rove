import { BotAvatar } from "./bot-avatar.tsx"
import { ACCS, type BotLook, HAIRS, HAIR_COLORS } from "./bots.ts"
import { t } from "./i18n/index.ts"
import { BOT_HEAD, BOT_LOOK, BOT_LOOK_ON, BOT_LOOK_ROW, botLookPart, botLookSwatch } from "./ui/bot.ts"
import { Button } from "./ui/button.tsx"

const NOBODY = { repo: "" }
export const FIRST_LOOK: BotLook = { hair: "short", color: HAIR_COLORS[0] }

export function BotLookPicker(props: { look: BotLook | null; onChange: (look: BotLook | null) => void }) {
  const { look, onChange } = props
  const acc = look?.acc ?? []
  const part = (id: string, on: boolean, next: BotLook, show: BotLook) => (
    <Button
      variant="row"
      key={id}
      className={botLookPart(on)}
      aria-label={t(`bots.part_${id}`)}
      title={t(`bots.part_${id}`)}
      aria-pressed={on}
      onClick={() => onChange(next)}
    >
      <BotAvatar task={NOBODY} className="block size-full" face={{ images: {}, look: show }} />
    </Button>
  )
  return (
    <div className={BOT_LOOK}>
      <div className={BOT_LOOK_ROW}>
        <Button aria-pressed={!look} className={look ? "" : BOT_LOOK_ON} onClick={() => onChange(null)}>
          {t("bots.faceBuiltin")}
        </Button>
        <Button aria-pressed={!!look} className={look ? BOT_LOOK_ON : ""} onClick={() => onChange(look ?? FIRST_LOOK)}>
          {t("bots.faceCustom")}
        </Button>
      </div>
      {look && (
        <>
          <h4 className={BOT_HEAD}>{t("bots.hair")}</h4>
          <div className={BOT_LOOK_ROW}>
            {part("none", !look.hair, { ...look, hair: undefined }, {})}
            {HAIRS.map((hair) => part(hair, look.hair === hair, { ...look, hair }, { hair, color: look.color }))}
          </div>
          <h4 className={BOT_HEAD}>{t("bots.hairColor")}</h4>
          <div className={BOT_LOOK_ROW}>
            {HAIR_COLORS.map((color) => (
              <Button
                variant="row"
                key={color}
                className={botLookSwatch(look.color === color)}
                style={{ backgroundColor: color }}
                aria-label={color}
                aria-pressed={look.color === color}
                onClick={() => onChange({ ...look, color })}
              />
            ))}
          </div>
          <h4 className={BOT_HEAD}>{t("bots.acc")}</h4>
          <div className={BOT_LOOK_ROW}>
            {ACCS.map((id) =>
              part(
                id,
                acc.includes(id),
                { ...look, acc: acc.includes(id) ? acc.filter((a) => a !== id) : [...acc, id] },
                { acc: [id] },
              ),
            )}
          </div>
        </>
      )}
    </div>
  )
}
