import type { UserConfig } from "vite"

type RenderBuiltUrl = NonNullable<NonNullable<UserConfig["experimental"]>["renderBuiltUrl"]>

export const relayClientUrl: RenderBuiltUrl = (file, { hostType }) =>
  hostType === "js"
    ? {
        runtime: /\.(?:js|wasm)$/.test(file)
          ? `new URL(${JSON.stringify(`/relay-client/${file}`)},location.href).href`
          : `globalThis.__roveFile(${JSON.stringify(`/relay-client/${file}`)})`,
      }
    : undefined
