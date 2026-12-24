import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { t, useLocale } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { useStore } from "../store.ts"
import { dialog, page, spaceFocus } from "../ui.ts"
import { SectionPending } from "../ui/controls/stale.tsx"
import { Page, PageEmpty } from "../ui/shell/page-frame.tsx"
import { OpenSpace } from "./open-space.tsx"
import { ShareSpaceDialog } from "./share-dialog.tsx"
import { spacesOf } from "./space-list.ts"
import { holdSpace } from "./space-live.ts"

export function SpaceView({ model }: { model: AppModel }) {
  useLocale()
  const { client } = model
  const focus = useStore(spaceFocus)
  const spaces = useStore(spacesOf(client))
  const info = spaces?.find(({ space }) => space === focus)
  const openSession = (id: string): void => {
    page.set(null)
    model.select(id)
  }
  const share = (space: string): void => {
    const { live, release } = holdSpace(client, space)
    dialog.set(<ShareSpaceDialog client={client} space={space} sessions={live.sessionTitles} />)
    release()
  }
  if (info)
    return (
      <Page
        key={info.space}
        title={info.title}
        fill
        wide
        bleed
        tools={<Button onClick={() => share(info.space)}>{t("spaces.share.button")}</Button>}
      >
        <OpenSpace client={client} info={info} onSession={openSession} />
      </Page>
    )
  return (
    <Page title={t("spaces.name")} fill>
      {spaces === null ? (
        <SectionPending failed={false} onRetry={() => {}} />
      ) : (
        <PageEmpty>{t("spaces.gone")}</PageEmpty>
      )}
    </Page>
  )
}
