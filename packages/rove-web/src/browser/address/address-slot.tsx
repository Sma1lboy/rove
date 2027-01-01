import { NavButton } from "@sma1lboy/rove-ui/phone.tsx"
import { t } from "../../i18n/index.ts"
import { createStore } from "../../store.ts"
import { PHONE_ADDRESS, PHONE_ADDRESS_NAME } from "../../ui/shell/panel.ts"

export const addressSlot = createStore<HTMLElement | null>(null)
export const addressEdit = createStore<{ readonly cancel: () => void } | null>(null)

const hold = (el: HTMLElement | null): void => addressSlot.set(el)

export function AddressSlot({ name }: { name: string | undefined }) {
  return (
    <>
      <span ref={hold} className={PHONE_ADDRESS} data-address-slot="" />
      <span className={PHONE_ADDRESS_NAME}>{name}</span>
    </>
  )
}

export function AddressCancel({ cancel }: { cancel: () => void }) {
  return (
    <span className="contents" onMouseDown={(e) => e.preventDefault()}>
      <NavButton kind="close" label={t("dialog.cancel")} onClick={cancel} />
    </span>
  )
}
