if (!new URLSearchParams(location.search).has("bots")) history.replaceState(null, "", `${location.pathname}?bots`)
const { demoTransport } = await import("../demo/transport.ts")
Reflect.set(globalThis, "__roveRelay", demoTransport)
void import("./mount.tsx")
export {}
