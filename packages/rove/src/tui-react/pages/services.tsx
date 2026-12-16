/** @jsxImportSource @opentui/react */

import { type ReactNode, createContext, useContext } from "react"
import type { IssueChatStart } from "../workspace/hooks/use-issue-chat"

export interface PageServices {
  readonly startIssueChat: (request: IssueChatStart) => Promise<void>
}

const UNMOUNTED: PageServices = {
  startIssueChat: async () => {
    throw new Error("no workspace is mounted to start a session in")
  },
}

const PageServicesContext = createContext<PageServices>(UNMOUNTED)

export function PageServicesProvider(props: { value: PageServices; children: ReactNode }) {
  return <PageServicesContext.Provider value={props.value}>{props.children}</PageServicesContext.Provider>
}

export function usePageServices(): PageServices {
  return useContext(PageServicesContext)
}
