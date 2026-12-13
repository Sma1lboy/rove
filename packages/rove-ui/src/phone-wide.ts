import { useSyncExternalStore } from "react"

const phoneWide = () => matchMedia("(max-width: 559px)")

export const isPhoneWide = (): boolean => phoneWide().matches

export const usePhoneWide = (): boolean =>
  useSyncExternalStore(
    (notify) => {
      const query = phoneWide()
      query.addEventListener("change", notify)
      return () => query.removeEventListener("change", notify)
    },
    isPhoneWide,
    () => false,
  )
