import type { SpaceInfo } from "@sma1lboy/rove-mod-sdk/contract"
import { t, useLocale } from "../i18n/index.ts"
import { pageKeys } from "../keys/page-keys.ts"
import type { AppModel } from "../model.ts"
import { isNarrow } from "../shell/layout.ts"
import { useStore } from "../store.ts"
import { type MenuItem, dialog, page, spaceFocus, spaceSession } from "../ui.ts"
import { SectionPending } from "../ui/controls/stale.tsx"
import { Page, PageEmpty } from "../ui/shell/page-frame.tsx"
import { OpenSpace } from "./open-space.tsx"
import { goesAboveChat } from "./pinned/pin-menu.ts"
import { spaceMenu } from "./pinned/space-menu.tsx"
import { ShareSpaceDialog } from "./share-dialog.tsx"
import { spacesOf } from "./space-list.ts"
import { SpaceMore, SpaceTool } from "./space-tool.tsx"
import { SpaceVersions, openVersions } from "./space-versions.tsx"

function pageMenu(model: AppModel, info: SpaceInfo): MenuItem[] {
  const { client } = model
  const versions = { label: t("spaces.versions.name"), section: "open", run: () => openVersions({ client, info }) }
  const items = spaceMenu(model, info)
  if (!isNarrow()) return items
  const at = goesAboveChat(info) ? 1 : 0
  return [...items.slice(0, at), versions, ...items.slice(at)]
}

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
            <SpaceMore label={t("spaces.pin.more")} items={() => pageMenu(model, info)} />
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
