import type { UserConfig } from "vite"

type RenderBuiltUrl = NonNullable<NonNullable<UserConfig["experimental"]>["renderBuiltUrl"]>

export const relayClientUrl: RenderBuiltUrl = (file, { hostType }) =>
  hostType === "js" ? { runtime: `new URL(${JSON.stringify(`/relay-client/${file}`)},location.href).href` } : undefined
