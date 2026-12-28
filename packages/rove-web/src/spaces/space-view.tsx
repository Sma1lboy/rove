import { t, useLocale } from "../i18n/index.ts"
import { pageKeys } from "../keys/page-keys.ts"
import type { AppModel } from "../model.ts"
import { useStore } from "../store.ts"
import { dialog, page, spaceFocus, spaceSession } from "../ui.ts"
import { SectionPending } from "../ui/controls/stale.tsx"
import { Page, PageEmpty } from "../ui/shell/page-frame.tsx"
import { OpenSpace } from "./open-space.tsx"
import { ShareSpaceDialog } from "./share-dialog.tsx"
import { spacesOf } from "./space-list.ts"
import { SpaceTool } from "./space-tool.tsx"
import { SpaceVersions } from "./space-versions.tsx"

export function SpaceView({ model }: { model: AppModel }) {
  useLocale()
  const { client } = model
  const focus = useStore(spaceFocus)
  const session = useStore(spaceSession) ?? undefined
  const spaces = useStore(spacesOf(client))
  const info = spaces?.find(({ space }) => space === focus)
  const openSession = (id: string): void => {
    page.set(null)
    model.select(id)
  }
  if (info)
    return (
      <Page
        key={`${info.space} ${session}`}
        title={info.title}
        fill
        wide
        bleed
        tools={
          <>
            <SpaceVersions client={client} info={info} />
            <SpaceTool
              icon="share"
              label={t("spaces.share.title")}
              text={t("spaces.share.button")}
              onClick={() => dialog.set(<ShareSpaceDialog client={client} space={info.space} />)}
            />
          </>
        }
      >
        <OpenSpace client={client} info={info} session={session} keys={pageKeys(model)} onSession={openSession} />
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
